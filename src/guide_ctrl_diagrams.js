// HUMAN TOYBOX 遊び方ガイド：デバイス別コールアウト図解SVG生成モジュール（viewBox 680x310・全15図解 0px重なり＆0px見切れ保証）

function callout(points, label, tx, ty, align = 'start', accent = '#ffe047', subLabel = '') {
  const pts = points.map(([x, y]) => `${x},${y}`).join(' ');
  const [sx, sy] = points[0];
  const anchor = align === 'end' ? 'end' : (align === 'middle' ? 'middle' : 'start');
  const sub = subLabel
    ? `<text x="${tx}" y="${ty + 17}" text-anchor="${anchor}" fill="#cbd5e1" font-size="11.5" font-weight="800" font-family="'M PLUS Rounded 1c', sans-serif">${subLabel}</text>`
    : '';
  return `
    <polyline points="${pts}" fill="none" stroke="${accent}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${sx}" cy="${sy}" r="4.5" fill="${accent}" stroke="#0f172a" stroke-width="1.8"/>
    <text x="${tx}" y="${ty}" text-anchor="${anchor}" fill="#ffffff" font-size="13.5" font-weight="900" font-family="'M PLUS Rounded 1c', sans-serif">${label}</text>
    ${sub}
  `;
}

function phoneFrameVertical(innerSvg) {
  return `
    <rect x="248" y="24" width="184" height="262" rx="24" fill="#1e293b" stroke="#64748b" stroke-width="3.5"/>
    <rect x="258" y="38" width="164" height="234" rx="14" fill="#0f172a" stroke="#334155" stroke-width="1.5"/>
    <rect x="316" y="29" width="48" height="4" rx="2" fill="#475569"/>
    ${innerSvg}
  `;
}

function phoneFrameLandscape(innerSvg) {
  return `
    <rect x="190" y="64" width="300" height="174" rx="22" fill="#1e293b" stroke="#64748b" stroke-width="3.5"/>
    <rect x="206" y="75" width="268" height="152" rx="12" fill="#0f172a" stroke="#334155" stroke-width="1.5"/>
    <rect x="196" y="131" width="4" height="40" rx="2" fill="#475569"/>
    ${innerSvg}
  `;
}

function mouseBase({ leftHi = false, rightHi = false, wheelHi = false, dragArrow = false }) {
  return `
    <g>
      <rect x="282" y="52" width="116" height="196" rx="56" fill="#1e293b" stroke="#94a3b8" stroke-width="3.5"/>
      <path d="M 284 116 L 284 106 A 54 54 0 0 1 338 54 L 338 132 L 284 132 Z" fill="${leftHi ? '#38bdf8' : '#334155'}" stroke="#94a3b8" stroke-width="2"/>
      <path d="M 342 54 A 54 54 0 0 1 396 106 L 396 132 L 342 132 Z" fill="${rightHi ? '#a855f7' : '#334155'}" stroke="#94a3b8" stroke-width="2"/>
      <rect x="331" y="74" width="18" height="38" rx="9" fill="${wheelHi ? '#ffe047' : '#475569'}" stroke="#0f172a" stroke-width="2.5"/>
      <line x1="284" y1="132" x2="396" y2="132" stroke="#94a3b8" stroke-width="2"/>
      ${dragArrow ? `
        <path d="M 258 172 L 234 172 M 234 172 L 244 164 M 234 172 L 244 180" stroke="#ff5c8a" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 422 172 L 446 172 M 446 172 L 436 164 M 446 172 L 436 180" stroke="#ff5c8a" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      ` : ''}
    </g>
  `;
}

function keyCap(x, y, w, h, label, color = '#334155', textCol = '#cbd5e1', active = false) {
  return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="${color}" stroke="${active ? '#ffffff' : '#475569'}" stroke-width="${active ? 2.5 : 1.5}"/>
    <text x="${x + w / 2}" y="${y + h / 2 + 5}" text-anchor="middle" fill="${textCol}" font-size="${label.length > 4 ? 11 : 13}" font-weight="900" font-family="'Lilita One', 'M PLUS Rounded 1c', sans-serif">${label}</text>
  `;
}

function keyboardShell(keysSvg) {
  return `
    <rect x="116" y="82" width="448" height="158" rx="16" fill="#1e293b" stroke="#64748b" stroke-width="3"/>
    ${keysSvg}
  `;
}

export function renderControlCalloutSvg(gameId, devKey) {
  let content = '';

  // ================= GAME 01 おはじきスマッシュ =================
  if (gameId === 'ohajiki') {
    if (devKey === 'touch') {
      content = phoneFrameVertical(`
        <circle cx="340" cy="142" r="62" fill="#e6cfa5" stroke="#38bdf8" stroke-width="7"/>
        <circle cx="340" cy="142" r="14" fill="#38bdf8" stroke="#0f172a" stroke-width="2.5"/>
        <line x1="340" y1="142" x2="382" y2="182" stroke="#ff477e" stroke-width="4" stroke-dasharray="5 4"/>
        <circle cx="384" cy="184" r="10" fill="#ffffff" stroke="#ff477e" stroke-width="3"/>
        <line x1="340" y1="142" x2="302" y2="104" stroke="#ffe047" stroke-width="4.5" stroke-linecap="round"/>
        <polygon points="298,100 311,103 302,113" fill="#ffe047"/>
        <rect x="356" y="222" width="54" height="34" rx="10" fill="#ff8c00" stroke="#ffe047" stroke-width="2.5"/>
        <text x="383" y="244" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="900">SP</text>
      `)
      + callout([[302, 104], [226, 86], [214, 86]], '発射方向（ガイド）', 208, 91, 'end', '#ffe047')
      + callout([[340, 148], [226, 162], [214, 162]], '元位置戻し＝キャンセル', 208, 167, 'end', '#38bdf8')
      + callout([[388, 184], [456, 166], [468, 166]], 'どこでも引っ張って離す', 474, 171, 'start', '#ff5c8a')
      + callout([[392, 240], [456, 240], [468, 240]], '必殺SP ON/OFF', 474, 245, 'start', '#ffab2e');
    } else if (devKey === 'mouse') {
      content = mouseBase({ leftHi: true, dragArrow: true })
      + callout([[308, 94], [230, 80], [214, 80]], '左ドラッグ→離す＝発射', 208, 85, 'end', '#38bdf8')
      + callout([[236, 172], [214, 198], [202, 198]], '元位置戻し＝キャンセル', 196, 203, 'end', '#ff5c8a')
      + callout([[380, 112], [452, 112], [466, 112]], '画面下SPクリック＝必殺', 472, 117, 'start', '#ffe047');
    } else {
      content = keyboardShell(`
        ${keyCap(140, 100, 44, 38, 'Q')} ${keyCap(190, 100, 44, 38, 'W')} ${keyCap(240, 100, 44, 38, 'E')} ${keyCap(290, 100, 44, 38, 'R')}
        ${keyCap(152, 144, 44, 38, 'A')} ${keyCap(202, 144, 44, 38, 'S')} ${keyCap(252, 144, 44, 38, 'D')} ${keyCap(302, 144, 44, 38, 'F')}
        ${keyCap(212, 190, 248, 38, 'SPACE', '#ffab2e', '#0f172a', true)}
        ${keyCap(410, 100, 132, 74, '発射はマウス', '#0f172a', '#38bdf8', true)}
      `)
      + callout([[336, 228], [336, 278], [362, 278]], '必殺SP ON/OFF 切替', 370, 283, 'start', '#ffe047')
      + callout([[476, 100], [476, 48], [442, 48]], '引っ張り発射はマウス左ドラッグ', 436, 53, 'end', '#38bdf8');
    }
  }

  // ================= GAME 02 ぐらぐらタワーバトル =================
  else if (gameId === 'bridge') {
    if (devKey === 'touch') {
      content = phoneFrameVertical(`
        <rect x="274" y="52" width="132" height="146" rx="8" fill="#bfe8ff"/>
        <circle cx="340" cy="100" r="14" fill="#38bdf8" stroke="#0f172a" stroke-width="2.5"/>
        <path d="M 302 100 L 320 100 M 360 100 L 378 100" stroke="#ff5c8a" stroke-width="3" stroke-linecap="round"/>
        <line x1="340" y1="116" x2="340" y2="180" stroke="#0284c7" stroke-width="2.5" stroke-dasharray="4 3"/>
        <rect x="306" y="180" width="68" height="10" rx="3" fill="#f59e0b" stroke="#0f172a" stroke-width="2"/>
        <rect x="370" y="156" width="32" height="36" rx="5" fill="#1e293b" stroke="#ffe047" stroke-width="2"/>
        <text x="386" y="178" text-anchor="middle" fill="#ffe047" font-size="9" font-weight="900">全体</text>
        <rect x="268" y="210" width="34" height="44" rx="8" fill="#8b5cf6" stroke="#fff" stroke-width="2"/>
        <text x="285" y="237" text-anchor="middle" fill="#fff" font-size="16" font-weight="900">↺</text>
        <rect x="308" y="210" width="64" height="44" rx="8" fill="#ff477e" stroke="#fff" stroke-width="2"/>
        <text x="340" y="237" text-anchor="middle" fill="#fff" font-size="13" font-weight="900">投下</text>
        <rect x="378" y="210" width="34" height="44" rx="8" fill="#8b5cf6" stroke="#fff" stroke-width="2"/>
        <text x="395" y="237" text-anchor="middle" fill="#fff" font-size="16" font-weight="900">↻</text>
      `)
      + callout([[304, 100], [226, 86], [214, 86]], '横ドラッグ＝位置調整', 208, 91, 'end', '#ff5c8a')
      + callout([[276, 232], [226, 232], [214, 232]], '↺・↻ / タップ＝15°回転', 208, 237, 'end', '#c084fc')
      + callout([[398, 172], [456, 152], [468, 152]], '全体図＝カメラ固定切替', 474, 157, 'start', '#ffe047')
      + callout([[340, 250], [456, 250], [468, 250]], 'ボタンで安全に投下', 474, 255, 'start', '#ff5c8a');
    } else if (devKey === 'mouse') {
      content = mouseBase({ leftHi: true, rightHi: true, wheelHi: true, dragArrow: true })
      + callout([[306, 92], [226, 74], [212, 74]], '左ドラッグ＝左右移動', 206, 79, 'end', '#38bdf8')
      + callout([[306, 116], [226, 144], [212, 144]], '左クリック＝15°回転', 206, 149, 'end', '#7dd3fc')
      + callout([[340, 82], [414, 46], [454, 46]], 'ホイール＝15°左右回転', 460, 51, 'start', '#ffe047')
      + callout([[374, 100], [450, 122], [462, 122]], '右クリック＝15°回転', 468, 127, 'start', '#c084fc')
      + callout([[360, 194], [450, 206], [462, 206]], '投下・全体図ボタン押下', 468, 211, 'start', '#ff5c8a');
    } else {
      content = keyboardShell(`
        ${keyCap(136, 98, 42, 38, 'Q', '#8b5cf6', '#fff', true)}
        ${keyCap(184, 98, 42, 38, 'W', '#8b5cf6', '#fff', true)}
        ${keyCap(232, 98, 42, 38, 'E', '#8b5cf6', '#fff', true)}
        ${keyCap(136, 142, 42, 38, 'A', '#0284c7', '#fff', true)}
        ${keyCap(184, 142, 42, 38, 'S', '#8b5cf6', '#fff', true)}
        ${keyCap(232, 142, 42, 38, 'D', '#0284c7', '#fff', true)}
        ${keyCap(156, 188, 42, 38, 'Z', '#f59e0b', '#0f172a', true)}
        ${keyCap(212, 188, 168, 38, 'SPACE', '#ff477e', '#fff', true)}
        ${keyCap(462, 116, 38, 34, '↑', '#8b5cf6', '#fff', true)}
        ${keyCap(420, 154, 38, 34, '←', '#0284c7', '#fff', true)}
        ${keyCap(462, 154, 38, 34, '↓', '#8b5cf6', '#fff', true)}
        ${keyCap(504, 154, 38, 34, '→', '#0284c7', '#fff', true)}
      `)
      + callout([[205, 98], [205, 44], [250, 44]], 'Q/E・W/S・↑↓＝15°回転', 258, 49, 'start', '#c084fc')
      + callout([[136, 161], [82, 161], [82, 278]], 'A/D・←→＝移動', 90, 283, 'start', '#38bdf8')
      + callout([[177, 226], [238, 278], [248, 278]], 'Z＝全体図', 254, 283, 'start', '#ffe047')
      + callout([[316, 226], [376, 278], [392, 278]], 'Space/Enter＝投下', 398, 283, 'start', '#ff5c8a');
    }
  }

  // ================= GAME 03 ぼこすかタイマンバトル =================
  else if (gameId === 'ragdoll') {
    if (devKey === 'touch') {
      content = phoneFrameLandscape(`
        <rect x="216" y="84" width="248" height="134" rx="8" fill="#1e3a5f"/>
        <rect x="224" y="90" width="96" height="9" rx="4" fill="#22c55e"/>
        <rect x="360" y="90" width="96" height="9" rx="4" fill="#ec4899"/>
        <circle cx="248" cy="184" r="22" fill="#0284c7" stroke="#ffffff" stroke-width="2.5"/>
        <text x="248" y="189" text-anchor="middle" fill="#fff" font-size="13" font-weight="900">守</text>
        <circle cx="386" cy="190" r="19" fill="#ffe047" stroke="#0f172a" stroke-width="2.5"/>
        <text x="386" y="195" text-anchor="middle" fill="#0f172a" font-size="13" font-weight="900">弱</text>
        <circle cx="434" cy="174" r="21" fill="#ff477e" stroke="#ffffff" stroke-width="2.5"/>
        <text x="434" y="179" text-anchor="middle" fill="#fff" font-size="13" font-weight="900">強</text>
        <circle cx="432" cy="128" r="17" fill="#a855f7" stroke="#ffe047" stroke-width="2.5"/>
        <text x="432" y="133" text-anchor="middle" fill="#fff" font-size="11.5" font-weight="900">SP</text>
      `)
      + callout([[228, 184], [172, 184], [164, 184]], '左手：持続ガード', 158, 184, 'end', '#38bdf8', '空中連打＝受身TECH!')
      + callout([[448, 124], [508, 96], [516, 96]], 'SP必殺技', 522, 101, 'start', '#c084fc')
      + callout([[454, 174], [508, 174], [516, 174]], '強キック', 522, 174, 'start', '#ff5c8a', '長押し離し＝強投げ')
      + callout([[386, 209], [386, 274], [420, 274]], '弱3連 / 長押しアッパー', 428, 279, 'start', '#ffe047');
    } else if (devKey === 'mouse') {
      content = mouseBase({ leftHi: true })
      + callout([[306, 94], [226, 94], [212, 94]], '左クリック＝弱・強・SP', 206, 99, 'end', '#38bdf8')
      + callout([[306, 122], [226, 174], [212, 174]], '左長押し＝持続ガード', 206, 174, 'end', '#ffe047', 'アッパー / 強投げ')
      + callout([[384, 152], [456, 152], [468, 152]], 'キーボード併用が最速', 474, 157, 'start', '#34d399');
    } else {
      content = keyboardShell(`
        ${keyCap(136, 98, 42, 38, 'Q', '#f59e0b', '#0f172a', true)}
        ${keyCap(184, 98, 42, 38, 'W')}
        ${keyCap(232, 98, 42, 38, 'E', '#ec4899', '#fff', true)}
        ${keyCap(136, 142, 42, 38, 'A', '#ffe047', '#0f172a', true)}
        ${keyCap(184, 142, 42, 38, 'S', '#ff477e', '#fff', true)}
        ${keyCap(232, 142, 42, 38, 'D', '#0284c7', '#fff', true)}
        ${keyCap(162, 188, 148, 38, 'SPACE', '#a855f7', '#fff', true)}
        ${keyCap(352, 98, 42, 38, 'U', '#f59e0b', '#0f172a', true)}
        ${keyCap(400, 98, 42, 38, 'I')}
        ${keyCap(448, 98, 42, 38, 'O', '#ec4899', '#fff', true)}
        ${keyCap(352, 142, 42, 38, 'J', '#ffe047', '#0f172a', true)}
        ${keyCap(400, 142, 42, 38, 'K', '#ff477e', '#fff', true)}
        ${keyCap(448, 142, 42, 38, 'L', '#0284c7', '#fff', true)}
        ${keyCap(496, 142, 56, 84, 'ENTER', '#a855f7', '#fff', true)}
      `)
      + callout([[157, 98], [157, 42], [196, 42]], 'Q/U＝アッパー', 202, 47, 'start', '#f59e0b')
      + callout([[469, 98], [469, 42], [434, 42]], 'E/O＝強投げ', 428, 47, 'end', '#ec4899')
      + callout([[157, 180], [92, 276], [108, 276]], 'A/J＝弱', 114, 281, 'start', '#ffe047')
      + callout([[205, 180], [210, 276], [220, 276]], 'S/K＝強', 226, 281, 'start', '#ff477e')
      + callout([[469, 180], [438, 276], [422, 276]], 'D/L＝ガード', 416, 281, 'end', '#38bdf8')
      + callout([[524, 226], [524, 276], [534, 276]], 'Space/Enter＝SP', 540, 281, 'start', '#c084fc');
    }
  }

  // ================= GAME 04 ドキドキしょうがいパニック =================
  else if (gameId === 'wallhole') {
    if (devKey === 'touch') {
      content = phoneFrameVertical(`
        <rect x="268" y="50" width="144" height="150" rx="8" fill="#38bdf8"/>
        <polygon points="302,106 378,106 402,200 278,200" fill="#f3cf98" stroke="#92400e" stroke-width="2"/>
        <circle cx="340" cy="148" r="14" fill="#ffe047" stroke="#0f172a" stroke-width="2.5"/>
        <path d="M 298 148 L 318 148 M 362 148 L 382 148" stroke="#ff477e" stroke-width="3" stroke-linecap="round"/>
        <circle cx="340" cy="112" r="10" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-dasharray="3 2"/>
        <rect x="268" y="212" width="32" height="42" rx="8" fill="#475569" stroke="#fff" stroke-width="2"/>
        <text x="284" y="238" text-anchor="middle" fill="#fff" font-size="14" font-weight="900">⇄</text>
        <rect x="332" y="212" width="36" height="42" rx="8" fill="#9333ea" stroke="#fff" stroke-width="2"/>
        <text x="350" y="238" text-anchor="middle" fill="#fff" font-size="15" font-weight="900">↺</text>
        <rect x="374" y="212" width="36" height="42" rx="8" fill="#9333ea" stroke="#fff" stroke-width="2"/>
        <text x="392" y="238" text-anchor="middle" fill="#fff" font-size="15" font-weight="900">↻</text>
      `)
      + callout([[302, 148], [226, 138], [214, 138]], '横ドラッグ＝レーン移動', 208, 143, 'end', '#ff5c8a')
      + callout([[348, 110], [456, 90], [468, 90]], '画面タップ＝ジャンプ', 474, 95, 'start', '#ffe047')
      + callout([[276, 234], [226, 234], [214, 234]], '左利き切替（⇄）', 208, 239, 'end', '#94a3b8')
      + callout([[404, 234], [456, 234], [468, 234]], '↺・↻＝45°左右回転', 474, 239, 'start', '#c084fc');
    } else if (devKey === 'mouse') {
      content = mouseBase({ leftHi: true, rightHi: true, wheelHi: true, dragArrow: true })
      + callout([[306, 90], [226, 74], [212, 74]], '左ドラッグ＝左右移動', 206, 79, 'end', '#38bdf8')
      + callout([[306, 120], [226, 148], [212, 148]], '左クリック＝ジャンプ', 206, 153, 'end', '#ffe047')
      + callout([[340, 80], [414, 46], [454, 46]], 'ホイール＝45°回転', 460, 51, 'start', '#ffe047')
      + callout([[374, 104], [450, 128], [462, 128]], '右クリック＝45°回転', 468, 133, 'start', '#c084fc');
    } else {
      content = keyboardShell(`
        ${keyCap(136, 98, 42, 38, 'Q', '#9333ea', '#fff', true)}
        ${keyCap(184, 98, 42, 38, 'W', '#ffe047', '#0f172a', true)}
        ${keyCap(232, 98, 42, 38, 'E', '#9333ea', '#fff', true)}
        ${keyCap(136, 142, 42, 38, 'A', '#0284c7', '#fff', true)}
        ${keyCap(184, 142, 42, 38, 'S')}
        ${keyCap(232, 142, 42, 38, 'D', '#0284c7', '#fff', true)}
        ${keyCap(156, 188, 40, 38, 'Z', '#9333ea', '#fff', true)}
        ${keyCap(202, 188, 40, 38, 'X', '#9333ea', '#fff', true)}
        ${keyCap(250, 188, 140, 38, 'SPACE', '#ffe047', '#0f172a', true)}
        ${keyCap(462, 116, 38, 34, '↑', '#ffe047', '#0f172a', true)}
        ${keyCap(420, 154, 38, 34, '←', '#0284c7', '#fff', true)}
        ${keyCap(462, 154, 38, 34, '↓')}
        ${keyCap(504, 154, 38, 34, '→', '#0284c7', '#fff', true)}
      `)
      + callout([[157, 98], [157, 44], [190, 44]], 'Q/E・Z/X＝45°回転', 196, 49, 'start', '#c084fc')
      + callout([[481, 116], [481, 44], [496, 44]], 'W・↑・Space＝ジャンプ', 502, 49, 'start', '#ffe047')
      + callout([[136, 161], [96, 161], [96, 278]], 'A/D・←→＝左右移動', 104, 283, 'start', '#38bdf8');
    }
  }

  // ================= GAME 05 ぞろぞろニセモノかくれんぼ =================
  else {
    if (devKey === 'touch') {
      content = phoneFrameVertical(`
        <rect x="296" y="48" width="88" height="34" rx="8" fill="#ffe047" stroke="#0f172a" stroke-width="2"/>
        <text x="340" y="70" text-anchor="middle" fill="#0f172a" font-size="11" font-weight="900">TARGET</text>
        <rect x="268" y="92" width="144" height="162" rx="8" fill="#fef3c7"/>
        <circle cx="300" cy="130" r="11" fill="#94a3b8"/>
        <circle cx="378" cy="138" r="11" fill="#94a3b8"/>
        <circle cx="308" cy="214" r="11" fill="#94a3b8"/>
        <circle cx="344" cy="172" r="16" fill="#ffe047" stroke="#ff2a6d" stroke-width="3.5"/>
        <path d="M 337 172 L 342 178 L 352 166" fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/>
      `)
      + callout([[384, 64], [456, 64], [468, 64]], 'お題と完全一致を確認', 474, 69, 'start', '#ffe047')
      + callout([[334, 172], [226, 172], [214, 172]], '本物1体を早押しタップ', 208, 177, 'end', '#ff5c8a')
      + callout([[382, 138], [456, 156], [468, 156]], 'ニセモノ誤タップ＝1秒停止', 474, 161, 'start', '#94a3b8');
    } else if (devKey === 'mouse') {
      content = mouseBase({ leftHi: true })
      + callout([[306, 94], [226, 94], [212, 94]], '左クリック＝本物1体を捕獲', 206, 99, 'end', '#38bdf8')
      + callout([[384, 154], [456, 154], [468, 154]], '誤クリック＝1秒お手つき', 474, 159, 'start', '#ff5c8a');
    } else {
      content = keyboardShell(`
        ${keyCap(186, 122, 308, 76, 'マウス左クリック専用', '#0f172a', '#ffe047', true)}
      `)
      + callout([[340, 122], [340, 48], [360, 48]], 'PCではマウスで本物をクリック！', 368, 53, 'start', '#38bdf8');
    }
  }

  return `<svg class="guide-v16-callout-svg" viewBox="0 0 680 310" role="img" aria-label="操作図解">${content}</svg>`;
}
