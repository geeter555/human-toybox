import { getAppSettings } from './audio.js';

/**
 * 【A1】必殺・相殺・王手フィニッシュ・崩壊専用の軽量WebGLポストエフェクト層
 * - 通常フレームは display:none（GPU負荷0%・60fps完全維持）
 * - クライマックス瞬間だけ Canvas2D フレームをテクスチャ転送し、GLSLで
 *   ① 2D衝撃波ゆがみ（Shockwave Distortion）
 *   ② RGB色収差（Chromatic Aberration）
 *   ③ Inigo Quilez コサイン虹色プリズム＋コミック網点ビネット
 *   を同時描画する！
 */

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 1.0 - (a_pos.y * 0.5 + 0.5));
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
uniform sampler2D u_tex;
uniform vec2 u_center;
uniform vec2 u_resolution;
uniform float u_progress;
uniform float u_strength;
uniform float u_chroma;
uniform float u_rainbow;
varying vec2 v_uv;

vec3 cosinePalette(float t) {
  vec3 a = vec3(0.55, 0.55, 0.55);
  vec3 b = vec3(0.45, 0.45, 0.45);
  vec3 c = vec3(1.0, 1.0, 1.0);
  vec3 d = vec3(0.00, 0.33, 0.67);
  return a + b * cos(6.28318 * (c * t + d));
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 diff = uv - u_center;
  vec2 diffAspect = vec2(diff.x * aspect, diff.y);
  float dist = length(diffAspect);

  // 1. 2D 衝撃波ゆがみ（Shockwave Distortion）
  float ringRadius = u_progress * 0.92;
  float ringWidth = 0.14 + u_progress * 0.06;
  float edge = abs(dist - ringRadius);
  float ringMask = smoothstep(ringWidth, 0.0, edge);
  float fade = (1.0 - u_progress);
  float waveAmp = sin((1.0 - edge / max(0.001, ringWidth)) * 3.14159) * ringMask * u_strength * fade;

  vec2 dir = dist > 0.0001 ? normalize(diff) : vec2(0.0);
  vec2 warpedUv = clamp(uv - dir * waveAmp * 0.048, 0.001, 0.999);

  // 2. RGB色収差（Chromatic Aberration）
  float ca = u_chroma * (fade * 0.65 + ringMask * 0.85) * 0.011;
  vec2 caOffset = dir * ca;
  float r = texture2D(u_tex, clamp(warpedUv + caOffset, 0.001, 0.999)).r;
  float g = texture2D(u_tex, warpedUv).g;
  float b = texture2D(u_tex, clamp(warpedUv - caOffset, 0.001, 0.999)).b;
  vec3 col = vec3(r, g, b);

  // 3. 衝撃波エッジの虹色ホログラム・プリズム輝き（Inigo Quilez Cosine Palette）
  if (u_rainbow > 0.01) {
    vec3 prism = cosinePalette(dist * 3.2 - u_progress * 2.4);
    col = mix(col, col + prism * 0.52, ringMask * fade * u_rainbow * 0.72);
  }

  // 4. 画面外縁のコミック網点（Ben-Day Halftone）インパクトビネット
  float vig = smoothstep(0.42, 0.95, length((uv - 0.5) * vec2(aspect, 1.0)));
  vec2 cell = fract(gl_FragCoord.xy / 9.0) - 0.5;
  float dotMask = smoothstep(0.36, 0.24, length(cell));
  col = mix(col, col * vec3(1.08, 0.96, 1.12) + vec3(0.06, 0.02, 0.08), vig * dotMask * fade * u_strength * 0.32);

  gl_FragColor = vec4(col, 1.0);
}
`;

class BattleShaderFX {
  constructor() {
    this.canvas = null;
    this.gl = null;
    this.prog = null;
    this.tex = null;
    this.uniforms = {};
    this.effect = null;
    this.failed = false;
  }

  ensureInit(sourceCanvas) {
    if (this.failed || !sourceCanvas || !sourceCanvas.parentElement) return false;
    if (this.gl && this.canvas) return true;

    try {
      const parent = sourceCanvas.parentElement;
      let fxCanvas = parent.querySelector('#battle-fx-webgl');
      if (!fxCanvas) {
        fxCanvas = document.createElement('canvas');
        fxCanvas.id = 'battle-fx-webgl';
        fxCanvas.className = 'battle-fx-webgl';
        fxCanvas.setAttribute('aria-hidden', 'true');
        sourceCanvas.insertAdjacentElement('afterend', fxCanvas);
      }
      const gl = fxCanvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        premultipliedAlpha: false
      });
      if (!gl) {
        this.failed = true;
        return false;
      }

      const compile = (type, src) => {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          gl.deleteShader(sh);
          return null;
        }
        return sh;
      };
      const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
      if (!vs || !fs) {
        this.failed = true;
        return false;
      }

      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        this.failed = true;
        return false;
      }

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      const locPos = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(locPos);
      gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      this.canvas = fxCanvas;
      this.gl = gl;
      this.prog = prog;
      this.tex = tex;
      this.uniforms = {
        tex: gl.getUniformLocation(prog, 'u_tex'),
        center: gl.getUniformLocation(prog, 'u_center'),
        resolution: gl.getUniformLocation(prog, 'u_resolution'),
        progress: gl.getUniformLocation(prog, 'u_progress'),
        strength: gl.getUniformLocation(prog, 'u_strength'),
        chroma: gl.getUniformLocation(prog, 'u_chroma'),
        rainbow: gl.getUniformLocation(prog, 'u_rainbow')
      };
      fxCanvas.style.display = 'none';
      return true;
    } catch (_) {
      this.failed = true;
      return false;
    }
  }

  /**
   * 衝撃波ゆがみ＋色収差を発動する（normX/normY は 0..1 の画面正規化座標）
   */
  triggerShockwave({ normX = 0.5, normY = 0.5, strength = 1.0, chroma = 1.0, rainbow = 0.85, durationMs = 420 } = {}) {
    if (getAppSettings().reduceFlash) return;
    this.effect = {
      normX: Math.max(0.05, Math.min(0.95, normX)),
      normY: Math.max(0.05, Math.min(0.95, normY)),
      strength,
      chroma,
      rainbow,
      born: performance.now(),
      dur: durationMs
    };
  }

  clear() {
    this.effect = null;
    if (this.canvas) {
      this.canvas.style.display = 'none';
    }
  }

  /**
   * 2DバトルCanvasの描画完了直後に呼ぶ。演出中のみWebGLフレームを重ね、終了時は完全非表示！
   */
  renderFrom2D(sourceCanvas, now = performance.now()) {
    if (!this.effect || getAppSettings().reduceFlash) {
      if (this.canvas && this.canvas.style.display !== 'none') {
        this.canvas.style.display = 'none';
      }
      this.effect = null;
      return;
    }

    const elapsed = now - this.effect.born;
    if (elapsed < 0 || elapsed >= this.effect.dur) {
      this.clear();
      return;
    }

    if (!this.ensureInit(sourceCanvas)) return;
    const gl = this.gl;
    const fxCanvas = this.canvas;
    const sw = sourceCanvas.width || 0;
    const sh = sourceCanvas.height || 0;
    if (sw <= 0 || sh <= 0) return;

    // パフォーマンス保護：スマホでも60fpsを維持するため内部解像度は最大960pxにクランプ
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const tw = Math.max(64, Math.round(sw * scale));
    const th = Math.max(64, Math.round(sh * scale));
    if (fxCanvas.width !== tw || fxCanvas.height !== th) {
      fxCanvas.width = tw;
      fxCanvas.height = th;
    }
    if (fxCanvas.style.display !== 'block') {
      fxCanvas.style.display = 'block';
    }

    const t = Math.max(0, Math.min(1, elapsed / this.effect.dur));
    const eased = 1 - Math.pow(1 - t, 2.4);

    gl.viewport(0, 0, tw, th);
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

    gl.uniform1i(this.uniforms.tex, 0);
    gl.uniform2f(this.uniforms.center, this.effect.normX, this.effect.normY);
    gl.uniform2f(this.uniforms.resolution, tw, th);
    gl.uniform1f(this.uniforms.progress, eased);
    gl.uniform1f(this.uniforms.strength, this.effect.strength);
    gl.uniform1f(this.uniforms.chroma, this.effect.chroma);
    gl.uniform1f(this.uniforms.rainbow, this.effect.rainbow);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}

export const battleShaderFX = new BattleShaderFX();
