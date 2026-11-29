// 3D-shaded chess pieces (inline SVG). Colours come from the gradients #pc-w / #pc-b defined once in index.html.
// Each piece stands on the tilted board by counter-rotating (see .p3 in styles.css).

const BASE = '<path d="M5 66 Q5 59 11 58 L29 58 Q35 59 35 66 Z"/><rect x="8" y="53" width="24" height="6" rx="3"/>';

const SHAPES = {
  p: '<path d="M13 54 C15 46 17 40 16 34 L24 34 C23 40 25 46 27 54 Z"/><rect x="12" y="30" width="16" height="5" rx="2.5"/><circle cx="20" cy="21" r="9"/>',
  r: '<path d="M12 54 C13 46 13 38 12 30 L28 30 C27 38 27 46 28 54 Z"/><path d="M9 31 L9 13 L14 13 L14 17 L17.5 17 L17.5 13 L22.5 13 L22.5 17 L26 17 L26 13 L31 13 L31 31 Z"/>',
  n: '<path d="M11 54 C11 44 14 40 17 35 C12 36 8 33 8 29 C8 25 13 21 16 17 L17 8 L21 13 C29 15 32 25 31 35 C30 44 29 48 29 54 Z"/>',
  b: '<path d="M13 54 C15 46 17 40 16 35 L24 35 C23 40 25 46 27 54 Z"/><rect x="11" y="31" width="18" height="5" rx="2.5"/><path d="M20 7 C27 14 28 23 25 31 L15 31 C12 23 13 14 20 7 Z"/><circle cx="20" cy="5" r="2.6"/>',
  q: '<path d="M12 54 C14 44 16 36 15 28 L25 28 C24 36 26 44 28 54 Z"/><rect x="10" y="24" width="20" height="5" rx="2.5"/><path d="M10 25 L7 10 L13 17 L16 7 L20 15 L24 7 L27 17 L33 10 L30 25 Z"/><circle cx="20" cy="4.5" r="2.6"/>',
  k: '<path d="M12 54 C14 44 16 36 15 28 L25 28 C24 36 26 44 28 54 Z"/><rect x="10" y="24" width="20" height="5" rx="2.5"/><path d="M12 25 C10 18 12 13 15 12 L25 12 C28 13 30 18 28 25 Z"/><rect x="18.5" y="0" width="3" height="12" rx="1"/><rect x="15" y="3.5" width="10" height="3" rx="1"/>',
};

export function pieceSVG(type, color) {
  const white = color === 'w';
  const fill = white ? 'url(#pc-w)' : 'url(#pc-b)';
  const stroke = white ? 'rgba(40,40,50,.35)' : 'rgba(255,255,255,.22)';
  const eye = type === 'n' ? '<circle cx="20" cy="21" r="1.5" fill="#000" opacity=".55"/>' : '';
  return `<svg class="p3" viewBox="0 0 40 72" aria-hidden="true"><ellipse cx="20" cy="67" rx="16" ry="3.5" fill="rgba(0,0,0,.5)"/>`
    + `<g fill="${fill}" stroke="${stroke}" stroke-width=".7">${BASE}${SHAPES[type]}</g>${eye}</svg>`;
}

// Dice cube: the front face shows the value; the other faces fill in the 3D look.
const PIPS = { 1: ['c'], 2: ['tl', 'br'], 3: ['tl', 'c', 'br'], 4: ['tl', 'tr', 'bl', 'br'], 5: ['tl', 'tr', 'c', 'bl', 'br'], 6: ['tl', 'tr', 'ml', 'mr', 'bl', 'br'] };
const face = (n, cls, accent) => `<div class="f ${cls}">${PIPS[n].map((p) => `<i class="pip ${p}${accent ? ' v' : ''}"></i>`).join('')}</div>`;

export function diceHTML(value) {
  const v = value >= 1 && value <= 6 ? value : 5;
  const others = [1, 2, 3, 4, 5, 6].filter((x) => x !== v);
  return face(v, 'f1', true) + face(others[0], 'f2') + face(others[1], 'f3') + face(others[2], 'f4') + face(others[3], 'f5') + face(others[4], 'f6');
}
