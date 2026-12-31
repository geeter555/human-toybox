// Zero-dependency ISO/IEC 18004 QR Code Generator (Byte Mode, ECC Level L, Versions 1..8)
// + One-Button Friend Invite & Room Auto-Join URL Helper

export const DEFAULT_PUBLIC_URL = 'https://human-toybox.pages.dev';

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsEncode(data, nsym) {
  let g = [1];
  for (let i = 0; i < nsym; i++) {
    const ng = new Array(g.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < g.length; j++) {
      ng[j] ^= g[j];
      ng[j + 1] ^= gfMul(g[j], factor);
    }
    g = ng;
  }
  const res = [...data, ...new Array(nsym).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 1; j < g.length; j++) {
        res[i + j] ^= gfMul(g[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// Version 1..8 ECC Level L: [dataCodewordsPerBlock, ecCodewordsPerBlock, numBlocks, alignmentCenters]
const V_SPECS = {
  1: [19, 7, 1, []],
  2: [34, 10, 1, [6, 18]],
  3: [55, 15, 1, [6, 22]],
  4: [80, 20, 1, [6, 26]],
  5: [108, 26, 1, [6, 30]],
  6: [68, 18, 2, [6, 34]],
  7: [78, 20, 2, [6, 22, 38]],
  8: [97, 24, 2, [6, 24, 42]]
};

// Precomputed 18-bit Version Info for Version 7 & 8
const VERSION_INFO_BITS = {
  7: 0x07C94,
  8: 0x085BC
};

export function makeQrMatrix(text) {
  const raw = new TextEncoder().encode(text);
  let ver = 0;
  for (let v = 1; v <= 8; v++) {
    const [dc, , nb] = V_SPECS[v];
    if (raw.length + 2 <= dc * nb) {
      ver = v;
      break;
    }
  }
  if (!ver) throw new Error('QR text too long');

  const [dc, ec, nb, align] = V_SPECS[ver];
  const totalDc = dc * nb;

  const bits = [0, 1, 0, 0];
  for (let i = 7; i >= 0; i--) bits.push((raw.length >> i) & 1);
  for (const b of raw) {
    for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  }
  const term = Math.min(4, totalDc * 8 - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let k = 0; k < 8; k++) val = (val << 1) | bits[i + k];
    dataCw.push(val);
  }
  const padBytes = [0xec, 0x11];
  let pIdx = 0;
  while (dataCw.length < totalDc) {
    dataCw.push(padBytes[pIdx % 2]);
    pIdx++;
  }

  const blocksD = [];
  const blocksE = [];
  for (let i = 0; i < nb; i++) {
    const bd = dataCw.slice(i * dc, (i + 1) * dc);
    blocksD.push(bd);
    blocksE.push(rsEncode(bd, ec));
  }

  const finalCw = [];
  for (let col = 0; col < dc; col++) {
    for (let b = 0; b < nb; b++) finalCw.push(blocksD[b][col]);
  }
  for (let col = 0; col < ec; col++) {
    for (let b = 0; b < nb; b++) finalCw.push(blocksE[b][col]);
  }

  const size = 17 + 4 * ver;
  const mat = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, val) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      mat[r][c] = val ? 1 : 0;
      isFunc[r][c] = 1;
    }
  };

  const placeFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc2 = -1; dc2 <= 7; dc2++) {
        const inside = dr >= 0 && dr <= 6 && dc2 >= 0 && dc2 <= 6;
        const on = inside && (dr === 0 || dr === 6 || dc2 === 0 || dc2 === 6 || (dr >= 2 && dr <= 4 && dc2 >= 2 && dc2 <= 4));
        setFunc(r0 + dr, c0 + dc2, on);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (const ar of align) {
    for (const ac of align) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc2 = -2; dc2 <= 2; dc2++) {
          setFunc(ar + dr, ac + dc2, Math.max(Math.abs(dr), Math.abs(dc2)) !== 1);
        }
      }
    }
  }

  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  setFunc(size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, false);
    if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, false);
  }

  if (ver >= 7 && VERSION_INFO_BITS[ver]) {
    const vbits = VERSION_INFO_BITS[ver];
    for (let i = 0; i < 18; i++) {
      const bit = (vbits >> i) & 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  const allBits = [];
  for (const cw of finalCw) {
    for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (!isFunc[r][c]) {
          let b = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
          if ((r + c) % 2 === 0) b ^= 1;
          mat[r][c] = b;
        }
      }
    }
    upward = !upward;
  }

  const fmtData = (0b01 << 3) | 0b000;
  let rem = fmtData << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  const fmt = ((fmtData << 10) | rem) ^ 0x5412;

  for (let i = 0; i < 6; i++) setFunc(8, i, (fmt >> (14 - i)) & 1);
  setFunc(8, 7, (fmt >> 8) & 1);
  setFunc(8, 8, (fmt >> 7) & 1);
  setFunc(7, 8, (fmt >> 6) & 1);
  for (let i = 0; i < 6; i++) setFunc(5 - i, 8, (fmt >> (5 - i)) & 1);

  for (let i = 0; i < 8; i++) setFunc(8, size - 1 - i, (fmt >> i) & 1);
  for (let i = 0; i < 7; i++) setFunc(size - 7 + i, 8, (fmt >> (14 - i)) & 1);

  return mat;
}

export function drawQrToCanvas(canvas, text) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  try {
    const mat = makeQrMatrix(text);
    const quiet = 4;
    const totalMods = mat.length + quiet * 2;
    const cell = w / totalMods;

    ctx.fillStyle = '#241848';
    for (let r = 0; r < mat.length; r++) {
      for (let c = 0; c < mat.length; c++) {
        if (mat[r][c]) {
          const px = Math.floor((c + quiet) * cell);
          const py = Math.floor((r + quiet) * cell);
          const pw = Math.ceil((c + quiet + 1) * cell) - px;
          const ph = Math.ceil((r + quiet + 1) * cell) - py;
          ctx.fillRect(px, py, pw, ph);
        }
      }
    }
  } catch (err) {
    console.warn('QR render error:', err);
  }
}

export function getPublicBaseUrl() {
  const host = window.location.hostname || '';
  const isLocal =
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.itch.zone') ||
    host.startsWith('192.168.') ||
    host.startsWith('10.') ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host);

  if (isLocal) {
    return DEFAULT_PUBLIC_URL;
  }
  const cleanPath = window.location.pathname.replace(/\/index\.html$/, '').replace(/\/+$/, '');
  return `${window.location.origin}${cleanPath}`;
}

export function buildInviteUrl(roomCode = null, gameMode = null, lang = null) {
  const base = getPublicBaseUrl();
  const params = new URLSearchParams();
  if (roomCode) params.set('room', String(roomCode));
  if (roomCode && gameMode) params.set('game', String(gameMode));
  const qs = params.toString();
  const langPrefix = lang === 'en' ? '/en' : '';
  return qs ? `${base}${langPrefix}/?${qs}` : `${base}${langPrefix}/`;
}

export async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

export function buildLineShareUrl(message, url) {
  const full = `${message}\n${url}`;
  return `https://line.me/R/share?text=${encodeURIComponent(full)}`;
}

export function isMobileSharePreferred() {
  const ua = navigator.userAgent || '';
  return typeof navigator.share === 'function' && /iPhone|iPad|iPod|Android/i.test(ua);
}

export function buildXShareUrl(message, url, lang = 'ja') {
  const hashtags = lang === 'en'
    ? 'HumanToybox,IndieGame,PartyGame,BrowserGame'
    : 'HUMANTOYBOX,ヒューマントイボックス,パーティゲーム';
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(message)}&url=${encodeURIComponent(url)}&hashtags=${encodeURIComponent(hashtags)}`;
}

export function buildDiscordCopyBlock(message, url) {
  return `${message}\n${url}`;
}
