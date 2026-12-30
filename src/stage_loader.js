// =========================================================================
// Tiled (mapeditor.org) 互換 JSON ステージローダー（A3）
// =========================================================================
// Tiled 標準の map / properties / objectgroup 構造をそのまま読み込み、
// おはじきスマッシュ・ぐらぐらバランスタワーへ安全な設定オブジェクトを供給する。
// 新ステージを追加する際は JSON へマップを足すだけで物理パラメータ・配置を拡張可能。

import ohajikiStagesBundle from './stages/ohajiki_stages.json' with { type: 'json' };
import towerStagesBundle from './stages/tower_stages.json' with { type: 'json' };
import { getOhajikiPalette, getTowerPedestalPalette } from './palette.js';

export function readTiledProperties(propArray) {
  const out = {};
  if (!Array.isArray(propArray)) return out;
  for (const p of propArray) {
    if (p && typeof p.name === 'string') {
      out[p.name] = p.value;
    }
  }
  return out;
}

export function getTiledObjectLayer(mapJson, layerName) {
  if (!mapJson || !Array.isArray(mapJson.layers)) return [];
  const layer = mapJson.layers.find((l) => l && l.type === 'objectgroup' && l.name === layerName);
  return Array.isArray(layer?.objects) ? layer.objects : [];
}

export const DEFAULT_OHAJIKI_FINISH_ZOOM_PROFILE = {
  zeroBounce: { slowScale: 0.97, angleScale: 0.98, angleRad: 0.015, minExitSpd: 0.35, maxKoTimeMs: 2600 },
  oneBounce: { enabled: true, minStartSpd: 7.0, slowScale: 0.94, angleScale: 0.96, angleRad: 0.032, minExitSpd: 1.2, minAngleExitSpd: 0.9, maxKoTimeMs: 2300 },
  spPierce: { slowScale: 0.98, angleScale: 0.985, angleRad: 0.014, minExitSpd: 0.4, maxKoTimeMs: 2600 }
};

export function listOhajikiStageIds() {
  return Object.keys(ohajikiStagesBundle?.maps || { standard: true });
}

export function getOhajikiStageSpec(themeKey = 'standard') {
  const maps = ohajikiStagesBundle?.maps || {};
  const mapJson = maps[themeKey] || maps.standard;
  const props = readTiledProperties(mapJson?.properties);
  const spawns = getTiledObjectLayer(mapJson, 'spawns');
  const p1Obj = spawns.find((o) => o.name === 'p1_spawn');
  const p2Obj = spawns.find((o) => o.name === 'p2_spawn');
  const p1Props = readTiledProperties(p1Obj?.properties);
  const p2Props = readTiledProperties(p2Obj?.properties);
  const arenaObjs = getTiledObjectLayer(mapJson, 'arena');
  const arenaObj = arenaObjs.find((o) => o.name === 'arena_center') || arenaObjs[0];
  const arenaProps = readTiledProperties(arenaObj?.properties);

  const stageId = props.stageId || 'standard';
  const paletteKey = props.paletteKey || stageId;
  const rawFz = mapJson?.finishZoomProfile || {};
  const finishZoomProfile = {
    zeroBounce: { ...DEFAULT_OHAJIKI_FINISH_ZOOM_PROFILE.zeroBounce, ...(rawFz.zeroBounce || {}) },
    oneBounce: { ...DEFAULT_OHAJIKI_FINISH_ZOOM_PROFILE.oneBounce, ...(rawFz.oneBounce || {}) },
    spPierce: { ...DEFAULT_OHAJIKI_FINISH_ZOOM_PROFILE.spPierce, ...(rawFz.spPierce || {}) }
  };

  return {
    id: stageId,
    label: props.label || '標準土俵',
    surfaceTexture: props.surfaceTexture || 'dohyo',
    frictionAirMult: Number(props.frictionAirMult) || 1.0,
    restitutionMult: Number(props.restitutionMult) || 1.0,
    shotSpeedMult: Number(props.shotSpeedMult) || 1.0,
    spShotSpeedMult: Number(props.spShotSpeedMult) || 1.0,
    finishZoomProfile,
    palette: getOhajikiPalette(paletteKey),
    arena: {
      centerX: Number(arenaObj?.x) || 500,
      centerY: Number(arenaObj?.y) || 544,
      wallRadius: Number(arenaProps.wallRadius) || 426,
      ringOutRadius: Number(arenaProps.ringOutRadius) || 478
    },
    spawns: {
      p1: { x: Number(p1Obj?.x) || 500, y: Number(p1Obj?.y) || 744, r: Number(p1Props.safeRadius) || 108 },
      p2: { x: Number(p2Obj?.x) || 500, y: Number(p2Obj?.y) || 344, r: Number(p2Props.safeRadius) || 108 }
    },
    fixedGimmicks: getTiledObjectLayer(mapJson, 'gimmicks')
  };
}

export function listTowerStageIds() {
  return Object.keys(towerStagesBundle?.maps || { standard: true });
}

export function getTowerStageSpec(stageMode = 'standard') {
  const maps = towerStagesBundle?.maps || {};
  const mapJson = maps[stageMode] || maps.standard;
  const props = readTiledProperties(mapJson?.properties);
  const pedObjs = getTiledObjectLayer(mapJson, 'pedestal');
  const mainPed = pedObjs.find((o) => o.name === 'main_pedestal') || pedObjs[0] || {};
  const stageId = props.stageId || 'standard';

  const width = Number(mainPed.width) || 360;
  const height = Number(mainPed.height) || 34;
  const topY = Number(mainPed.y) || 560;
  const maxAngleDeg = Number(props.maxAngleDeg) || 25;

  return {
    id: stageId,
    label: props.label || '標準台座',
    dynamic: Boolean(props.dynamic),
    width,
    height,
    topY,
    friction: Number(props.friction) || 0.92,
    restitution: Number(props.restitution) || 0.0,
    density: Number(props.density) || 6.5,
    angularDamping: Number(props.angularDamping) || 4.8,
    maxAngleRad: (maxAngleDeg * Math.PI) / 180,
    edgeLipWidth: Number(props.edgeLipWidth) || 7.0,
    edgeLipHeight: Number(props.edgeLipHeight) || 5.5,
    palette: getTowerPedestalPalette(stageId)
  };
}
