/**
 * HUMAN TOYBOX 共通 GPU 描画基盤 (PixiJS v8 / WebGL)
 *
 * 設計思想（全5ゲーム共通＆モバイルCapacitor安全設計）：
 * 1. 既存の <canvas id="battle-canvas"> を入力イベント＆2Dフォールバック用にそのまま保持しつつ、
 *    兄弟要素として専用の PixiJS v8 WebGL キャンバスを1枚マウント（WebGLコンテキストは常に1つだけ！）。
 * 2. 明示的な7層シーングラフ（背景→床→ギミック→キャラ下オーラ→キャラ→VFX→オーバーレイ／HUD）により、
 *    Nano Banana 実画像パーツを60fpsでキャラの前後どちらにも自在にサンドイッチ配置可能。
 * 3. スマホ（iOS WKWebView / Android WebView）での webglcontextlost 監視・バックグラウンド停止・
 *    画面離脱時の完全 destroy({ children: true, texture: false })（グローバルAssetsキャッシュ保護）を標準実装。
 * 4. Node.js 自動回帰テスト環境では安全にノーオペレーション化し、全60件以上のテストを100%高速維持。
 */

import {
  Application,
  Assets,
  Container,
  Sprite,
  Texture,
  CanvasSource,
  ColorMatrixFilter
} from 'pixi.js';
// CSP 厳格化（script-src から 'unsafe-eval' を完全撤去）のため PixiJS 公式 eval フリー同期ポリフィルを有効化
import 'pixi.js/unsafe-eval';

const IS_BROWSER =
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  typeof HTMLCanvasElement !== 'undefined';

/**
 * 汎用スプライトプール（60fpsループ内の new Sprite() によるモバイルGCスパイクをゼロ化！）
 */
export class PixiSpritePool {
  constructor(parentContainer) {
    this.parent = parentContainer;
    this.pool = [];
    this.cursor = 0;
  }

  beginFrame() {
    this.cursor = 0;
  }

  acquire(texture) {
    if (!texture || !this.parent) return null;
    let sp = this.pool[this.cursor];
    if (!sp) {
      sp = new Sprite(texture);
      sp.anchor.set(0.5);
      this.parent.addChild(sp);
      this.pool.push(sp);
    } else {
      if (sp.texture !== texture) sp.texture = texture;
      sp.visible = true;
      sp.blendMode = 'normal';
      sp.tint = 0xffffff;
      sp.alpha = 1;
      sp.rotation = 0;
      sp.scale.set(1, 1);
      sp.anchor.set(0.5);
    }
    this.cursor++;
    return sp;
  }

  endFrame() {
    for (let i = this.cursor; i < this.pool.length; i++) {
      this.pool[i].visible = false;
    }
  }

  destroy() {
    for (const sp of this.pool) {
      try { sp.destroy(); } catch (_) {}
    }
    this.pool = [];
    this.cursor = 0;
  }
}

/**
 * 全5ゲーム共通の PixiJS v8 ステージホスト
 */
export class PixiStageHost {
  constructor(anchorCanvas, opts = {}) {
    this.anchorCanvas = anchorCanvas;
    this.opts = opts;
    this.app = null;
    this.ready = false;
    this.destroyed = false;
    this.contextLost = false;
    this.textures = new Map();
    this.canvasBridges = new Map();
    this.pools = {};
    this.layers = null;
    this.worldRoot = null;
    this.pixiCanvas = null;
    this.flashFilter = null;
    this.flashUntil = 0;
    this._onContextLost = null;
    this._onContextRestored = null;
    this._onVisibilityChange = null;
    this._initPromise = null;

    if (IS_BROWSER && anchorCanvas?.parentElement) {
      this._initPromise = this._initAsync();
    }
  }

  async _initAsync() {
    try {
      const rect = this.anchorCanvas.getBoundingClientRect();
      const cssW = Math.max(280, Math.round(rect.width || this.anchorCanvas.width || 1000));
      const cssH = Math.max(280, Math.round(rect.height || this.anchorCanvas.height || 1000));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const isMobileHighDpr =
        dpr >= 2 &&
        Boolean(window.matchMedia?.('(pointer: coarse)')?.matches || (navigator.maxTouchPoints || 0) > 1);

      const app = new Application();
      await app.init({
        preference: 'webgl', // モバイルWebView安定性のためWebGLを明示選択
        width: cssW,
        height: cssH,
        resolution: dpr,
        autoDensity: true,
        antialias: !isMobileHighDpr, // 高DPRスマホはMSAA無効化でVRAM・GCスパイクを軽減
        backgroundAlpha: 0,
        preserveDrawingBuffer: true, // スクショ・GIF録画・実機QAを100%安定化
        powerPreference: 'high-performance'
      });

      if (this.destroyed) {
        try { app.destroy(true, { children: true, texture: true }); } catch (_) {}
        return;
      }

      // ゲームループ側の render() と完全同期させるため自動ティッカーは止める
      app.ticker.stop();
      this.app = app;
      this.pixiCanvas = app.canvas;
      this.pixiCanvas.className = 'pixi-battle-canvas';
      this.pixiCanvas.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;display:block;';

      const parent = this.anchorCanvas.parentElement;
      if (parent) {
        const posStyle = window.getComputedStyle(parent).position;
        if (posStyle === 'static') parent.style.position = 'relative';
        this.anchorCanvas.insertAdjacentElement('afterend', this.pixiCanvas);
      }

      // 7層シーングラフ構築（Canvas 2Dと0.000px完全一致するカメラズーム＆シェイク階層付き！）
      const stage = app.stage;
      const bgLayer = new Container();
      const viewContainer = new Container();
      const zoomContainer = new Container();
      const shakeContainer = new Container();
      const floorLayer = new Container();
      const gimmickLayer = new Container();
      const underActorLayer = new Container();
      const actorLayer = new Container();
      const vfxLayer = new Container();
      const overlayLayer = new Container();
      const hudLayer = new Container();

      shakeContainer.addChild(floorLayer, gimmickLayer, underActorLayer, actorLayer, vfxLayer);
      zoomContainer.addChild(shakeContainer);
      viewContainer.addChild(zoomContainer);
      stage.addChild(bgLayer, viewContainer, overlayLayer, hudLayer);

      this.worldRoot = viewContainer;
      this.camera = { viewContainer, zoomContainer, shakeContainer };
      this.layers = {
        bgLayer,
        floorLayer,
        gimmickLayer,
        underActorLayer,
        actorLayer,
        vfxLayer,
        overlayLayer,
        hudLayer
      };

      this.pools = {
        underActor: new PixiSpritePool(underActorLayer),
        actor: new PixiSpritePool(actorLayer),
        vfx: new PixiSpritePool(vfxLayer),
        overlay: new PixiSpritePool(overlayLayer)
      };

      // GPU ヒットフラッシュ／色強調用フィルタ（必要時のみ有効化して省電力維持）
      this.flashFilter = new ColorMatrixFilter();

      // スマホWebGLコンテキストロスト監視＆自動フォールバック保護
      this._onContextLost = (ev) => {
        ev.preventDefault();
        this.contextLost = true;
        if (this.pixiCanvas) this.pixiCanvas.style.display = 'none';
        if (this.anchorCanvas) this.anchorCanvas.style.opacity = '1';
      };
      this._onContextRestored = () => {
        this.contextLost = false;
        if (this.pixiCanvas) this.pixiCanvas.style.display = 'block';
      };
      this._onVisibilityChange = () => {
        if (!this.app) return;
        if (document.hidden) {
          this.app.ticker.stop();
        }
      };
      this.pixiCanvas.addEventListener('webglcontextlost', this._onContextLost, false);
      this.pixiCanvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
      document.addEventListener('visibilitychange', this._onVisibilityChange);

      this.ready = true;

      // 事前指定アセットがあれば並列プリロード
      if (this.opts.preloadAssets) {
        await this.preloadAssets(this.opts.preloadAssets);
      }
    } catch (err) {
      // WebGLが使えない端末では完全にCanvas 2Dへ無音フォールバック（真っ黒画面ゼロ！）
      console.warn('[PixiStageHost] WebGL init fallback to 2D:', err?.message || err);
      this.ready = false;
      this.contextLost = true;
      if (this.anchorCanvas) this.anchorCanvas.style.opacity = '1';
    }
  }

  async waitUntilReady() {
    if (this._initPromise) await this._initPromise;
    return this.ready && !this.destroyed && !this.contextLost;
  }

  async preloadAssets(assetMap) {
    if (!IS_BROWSER || this.destroyed) return;
    const entries = Object.entries(assetMap || {});
    await Promise.all(
      entries.map(async ([key, url]) => {
        if (!url || this.textures.has(key)) return;
        try {
          const tex = await Assets.load(url);
          if (!this.destroyed && tex) {
            this.textures.set(key, tex);
          }
        } catch (err) {
          console.warn(`[PixiStageHost] Failed to load texture ${key} (${url}):`, err?.message || err);
        }
      })
    );
  }

  getTexture(key) {
    return this.textures.get(key) || null;
  }

  /**
   * 既存の動的 Canvas 2D レイヤー（オフスクリーン盤面／HUD／カットイン等）を
   * ゼロコピーに近い GPU Texture として PixiJS シーングラフへ統合するブリッジ！
   */
  syncCanvasBridge(bridgeKey, sourceCanvas, targetLayer, zIndex = 0) {
    if (!this.ready || this.contextLost || !sourceCanvas || !targetLayer) return null;
    const cw = Math.max(1, sourceCanvas.width || 1);
    const ch = Math.max(1, sourceCanvas.height || 1);
    let bridge = this.canvasBridges.get(bridgeKey);
    if (!bridge) {
      const source = new CanvasSource({
        resource: sourceCanvas,
        resolution: 1,
        autoGenerateMipmaps: false
      });
      const texture = new Texture({ source });
      const sprite = new Sprite(texture);
      sprite.anchor.set(0, 0);
      sprite.zIndex = zIndex;
      targetLayer.addChild(sprite);
      bridge = { source, texture, sprite, canvas: sourceCanvas, w: cw, h: ch };
      this.canvasBridges.set(bridgeKey, bridge);
    } else if (bridge.w !== cw || bridge.h !== ch || bridge.canvas !== sourceCanvas) {
      // PixiJS v8: ウィンドウリサイズ・スマホ縦横切替時にTextureのframe/UVが旧寸法で固着しないよう安全に再生成！
      const oldTex = bridge.texture;
      const newSource = new CanvasSource({
        resource: sourceCanvas,
        resolution: 1,
        autoGenerateMipmaps: false
      });
      const newTex = new Texture({ source: newSource });
      bridge.sprite.texture = newTex;
      try { oldTex.source?.unload?.(); } catch (_) {}
      try { oldTex.destroy(true); } catch (_) {}
      bridge.source = newSource;
      bridge.texture = newTex;
      bridge.canvas = sourceCanvas;
      bridge.w = cw;
      bridge.h = ch;
    } else {
      bridge.source.update();
    }
    return bridge.sprite;
  }

  syncCameraTransform(layout, zoomState, shakeState, center = 500, arenaY = 544) {
    if (!this.camera) return;
    const { viewContainer, zoomContainer, shakeContainer } = this.camera;
    viewContainer.position.set(layout.viewOx || 0, layout.viewOy || 0);
    viewContainer.scale.set(layout.viewScale || 1, layout.viewScale || 1);

    if (zoomState && zoomState.active) {
      zoomContainer.position.set(center + (zoomState.vibeX || 0), arenaY + (zoomState.vibeY || 0));
      zoomContainer.scale.set(zoomState.zoomAmt || 1, zoomState.zoomAmt || 1);
      zoomContainer.pivot.set(zoomState.pivotX ?? center, zoomState.pivotY ?? arenaY);
    } else {
      zoomContainer.position.set(0, 0);
      zoomContainer.scale.set(1, 1);
      zoomContainer.pivot.set(0, 0);
    }

    if (shakeState && shakeState.active) {
      shakeContainer.position.set(center + (shakeState.x || 0), arenaY + (shakeState.y || 0));
      shakeContainer.rotation = shakeState.rot || 0;
      shakeContainer.pivot.set(center, arenaY);
    } else {
      shakeContainer.position.set(0, 0);
      shakeContainer.rotation = 0;
      shakeContainer.pivot.set(0, 0);
    }
  }

  syncSize(cssW, cssH, dpr) {
    if (!this.ready || !this.app || this.contextLost) return;
    const w = Math.max(280, Math.round(cssW));
    const h = Math.max(280, Math.round(cssH));
    const r = Math.min(dpr || 1, 2);
    if (
      Math.round(this.app.renderer.width / this.app.renderer.resolution) !== w ||
      Math.round(this.app.renderer.height / this.app.renderer.resolution) !== h ||
      Math.abs(this.app.renderer.resolution - r) > 0.01
    ) {
      this.app.renderer.resize(w, h, r);
      if (this.pixiCanvas) {
        this.pixiCanvas.style.width = '100%';
        this.pixiCanvas.style.height = '100%';
      }
    }
  }

  triggerImpactFlash(now, durationMs = 110, brightness = 1.28) {
    if (!this.flashFilter) return;
    this.flashUntil = Math.max(this.flashUntil, now + durationMs);
    this.flashFilter.reset();
    this.flashFilter.brightness(brightness, false);
  }

  beginFrame(now) {
    if (!this.ready || !this.app || this.contextLost) return false;
    for (const p of Object.values(this.pools)) p.beginFrame();
    if (this.worldRoot && this.flashFilter) {
      if (now < this.flashUntil) {
        if (!this.worldRoot.filters || this.worldRoot.filters.length === 0) {
          this.worldRoot.filters = [this.flashFilter];
        }
      } else if (this.worldRoot.filters && this.worldRoot.filters.length > 0) {
        this.worldRoot.filters = null;
      }
    }
    return true;
  }

  endAndRender() {
    if (!this.ready || !this.app || this.contextLost) return;
    for (const p of Object.values(this.pools)) p.endFrame();
    this.app.renderer.render(this.app.stage);
  }

  /**
   * 録画・スクショ用に現在の PixiJS WebGL キャンバスを返す（未準備時は anchorCanvas）
   */
  getOutputCanvas() {
    if (this.ready && !this.contextLost && this.pixiCanvas) {
      return this.pixiCanvas;
    }
    return this.anchorCanvas;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.ready = false;

    if (this.pixiCanvas) {
      if (this._onContextLost) this.pixiCanvas.removeEventListener('webglcontextlost', this._onContextLost);
      if (this._onContextRestored) this.pixiCanvas.removeEventListener('webglcontextrestored', this._onContextRestored);
    }
    if (this._onVisibilityChange && IS_BROWSER) {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }

    for (const p of Object.values(this.pools)) p.destroy();
    this.pools = {};

    for (const br of this.canvasBridges.values()) {
      try { br.sprite.destroy(); } catch (_) {}
      try { br.texture?.source?.unload?.(); } catch (_) {}
      try { br.texture.destroy(true); } catch (_) {}
    }
    this.canvasBridges.clear();
    this.textures.clear();

    if (this.app) {
      try {
        this.app.renderer?.textureGC?.run?.();
        this.app.renderer?.texture?.gc?.run?.();
      } catch (_) {}
      try {
        this.app.destroy(true, { children: true, texture: false });
      } catch (_) {}
      this.app = null;
    }
    if (this.pixiCanvas && this.pixiCanvas.parentElement) {
      try { this.pixiCanvas.parentElement.removeChild(this.pixiCanvas); } catch (_) {}
    }
    this.pixiCanvas = null;

    if (this.anchorCanvas) {
      this.anchorCanvas.style.opacity = '1';
    }
  }
}
