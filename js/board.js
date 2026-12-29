// Drawing the board: piece artwork, small diagrams and the playable board.
import { Position, SQUARES, sqName, parseSq, fileOf, rankOf, from, to, isCastle } from './chess.js';

const BASE = 'M11 38.5h23v-3.2c0-1.6-1.2-2.8-2.8-2.8H13.8c-1.6 0-2.8 1.2-2.8 2.8z';
const SHAPES = [null,
  { body: 'M22.5 9a5.2 5.2 0 0 0-3.6 8.95c-2.3 1-3.9 3-3.9 5.05h4.1c-.4 4-2 6.8-5.1 9.5h17c-3.1-2.7-4.7-5.5-5.1-9.5H30c0-2.05-1.6-4.05-3.9-5.05A5.2 5.2 0 0 0 22.5 9z' },
  { body: 'M14 32.5c0-6.5 6.5-8.5 6.8-13.2-2 1.9-4.2 2.4-5.6 4-.9 1-1.6 1.9-2.9 1.6-1.9-.4-3-2.6-2.3-4.2 1.3-3 4-5 5-8.5.4-1.3 1.3-2.4 2.4-3.2L17 5.5l4 2.3c7.5-.3 12.5 5.2 12.5 14 0 4-.7 7.4-1.5 10.7z', line: 'M18.2 13.6v.2M25.5 12c2.6 2 4 5.2 4 9.6' },
  { body: 'M22.5 6.5a2.6 2.6 0 0 0-1.5 4.7c-4.5 2.8-7.5 7-7.5 11 0 3.3 1.8 5.6 4 6.9-.4 1.3-1.2 2.4-2.5 3.4h15c-1.3-1-2.1-2.1-2.5-3.4 2.2-1.3 4-3.6 4-6.9 0-4-3-8.2-7.5-11a2.6 2.6 0 0 0-1.5-4.7z', line: 'M22.5 16.4v8M18.8 20h7.4' },
  { body: 'M12 8.5h5V12h3.3V8.5h4.4V12H28V8.5h5V17l-3 3v12.5H15V20l-3-3z', line: 'M15.5 20.2h14' },
  { body: 'M9 13.2l5 19.3h17l5-19.3-6.5 7.6L28 10.2l-5.5 9.6-5.5-9.6-1.5 10.6zM9 9.6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM17 6.4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM28 6.4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM36 9.6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', line: 'M15.2 28.6h14.6' },
  { body: 'M21.2 4.5h2.6v2.4h2.4v2.5h-2.4v3.8c1.2.5 1.9 1.7 1.9 3.1 5-2.6 10.8.2 10.8 5.6 0 4.2-3 7.3-5.5 10.6H14c-2.5-3.3-5.5-6.4-5.5-10.6 0-5.4 5.8-8.2 10.8-5.6 0-1.4.7-2.6 1.9-3.1V9.4h-2.4V6.9h2.4z', line: 'M22.5 19.5v8.6M14.5 28.6h16' },
];
const NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

const shape = (piece) => {
  const s = SHAPES[piece & 7];
  return `<g class="${piece >> 3 ? 'pb' : 'pw'}"><path d="${s.body}"/><path d="${BASE}"/>${s.line ? `<path class="ln" d="${s.line}"/>` : ''}</g>`;
};
export const pieceSvg = (piece) => `<svg viewBox="0 0 45 45" aria-hidden="true">${shape(piece)}</svg>`;

// Arrow in a coordinate system where each square is 1 x 1.
function arrow(x1, y1, x2, y2, cls, label) {
  const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const tip = [x2 - ux * 0.08, y2 - uy * 0.08], neck = [x2 - ux * 0.42, y2 - uy * 0.42], a = [x1 + ux * 0.3, y1 + uy * 0.3];
  const p = (q, k) => `${(q[0] - uy * k).toFixed(3)} ${(q[1] + ux * k).toFixed(3)}`;
  return `<g class="arrow ${cls}"><path d="M${p(a, 0.075)}L${p(neck, 0.075)}L${p(neck, 0.22)}L${p(tip, 0)}L${p(neck, -0.22)}L${p(neck, -0.075)}L${p(a, -0.075)}Z"/>${
    label ? `<circle cx="${a[0]}" cy="${a[1]}" r=".2"/><text x="${a[0]}" y="${a[1] + 0.095}">${label}</text>` : ''}</g>`;
}

// A static picture of a position, used on the home and setup screens.
export function diagram({ fen, squares = [], arrows = [] }, flipped = false) {
  const pos = new Position(fen), xy = (sq) => (flipped ? [7 - fileOf(sq), rankOf(sq)] : [fileOf(sq), 7 - rankOf(sq)]);
  let out = '';
  for (const sq of SQUARES) {
    const [x, y] = xy(sq);
    out += `<rect class="${(fileOf(sq) + rankOf(sq)) % 2 ? 'sl' : 'sd'}" x="${x}" y="${y}" width="1.01" height="1.01"/>`;
  }
  for (const s of squares) { const [x, y] = xy(parseSq(s)); out += `<rect class="mark" x="${x}" y="${y}" width="1" height="1"/>`; }
  for (const sq of SQUARES) if (pos.b[sq]) { const [x, y] = xy(sq); out += `<g transform="translate(${x + 0.03} ${y + 0.02}) scale(.0209)">${shape(pos.b[sq])}</g>`; }
  for (const a of arrows) { const [x1, y1] = xy(parseSq(a.slice(0, 2))), [x2, y2] = xy(parseSq(a.slice(2))); out += arrow(x1 + 0.5, y1 + 0.5, x2 + 0.5, y2 + 0.5, 'on'); }
  return `<svg class="diagram" viewBox="0 0 8 8" aria-hidden="true">${out}</svg>`;
}

export class Board {
  // onMove(fromSq, toSq) is called for legal attempts; onBlocked when input is locked.
  constructor(el, { flipped, onMove, onBlocked }) {
    Object.assign(this, { el, flipped, onMove, onBlocked, locked: true, selected: -1, cursor: flipped ? 0x73 : 0x04, pos: null, targets: new Map() });
    el.innerHTML = '<div class="squares" role="grid" aria-label="Chess board"></div><div class="pieces"></div><svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg>';
    [this.sqLayer, this.pieceLayer, this.arrowLayer] = el.children;
    this.build();
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.drag(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', () => this.dropBack());
    el.addEventListener('keydown', (e) => this.key(e));
  }

  xy(sq) { return this.flipped ? [7 - fileOf(sq), rankOf(sq)] : [fileOf(sq), 7 - rankOf(sq)]; }

  build() {
    this.cells = new Map();
    this.sqLayer.innerHTML = '';
    for (let y = 0; y < 8; y++) {
      const row = document.createElement('div');
      row.setAttribute('role', 'row');
      for (let x = 0; x < 8; x++) {
        const sq = this.flipped ? y * 16 + 7 - x : (7 - y) * 16 + x;
        const c = document.createElement('div');
        c.className = `sq ${(fileOf(sq) + rankOf(sq)) % 2 ? 'sl' : 'sd'}`;
        c.setAttribute('role', 'gridcell');
        c.tabIndex = sq === this.cursor ? 0 : -1;
        if (y === 7) c.dataset.file = sqName(sq)[0];
        if (x === 0) c.dataset.rank = sqName(sq)[1];
        row.append(c);
        this.cells.set(sq, c);
      }
      this.sqLayer.append(row);
    }
  }

  // Show a position. When `move` is given, animate the pieces that moved.
  show(pos, move = 0) {
    this.pos = pos;
    this.selected = -1;
    this.pieceLayer.innerHTML = '';
    this.pieceEls = new Map();
    const u = pos.stack[pos.stack.length - 1];
    for (const sq of SQUARES) {
      const cell = this.cells.get(sq), p = pos.b[sq];
      cell.classList.toggle('last', !!u && (from(u.m) === sq || to(u.m) === sq));
      cell.classList.toggle('check', p === (6 | (pos.turn << 3)) && pos.inCheck());
      cell.setAttribute('aria-label', `${sqName(sq)}${p ? `, ${p >> 3 ? 'black' : 'white'} ${NAMES[p & 7]}` : ', empty'}`);
      if (!p) continue;
      const el = document.createElement('div'), [x, y] = this.xy(sq);
      el.className = 'piece';
      el.style.left = `${x * 12.5}%`;
      el.style.top = `${y * 12.5}%`;
      el.innerHTML = pieceSvg(p);
      this.pieceLayer.append(el);
      this.pieceEls.set(sq, el);
    }
    if (move && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const slides = [[from(move), to(move)]];
      if (isCastle(move)) slides.push(to(move) > from(move) ? [from(move) + 3, from(move) + 1] : [from(move) - 4, from(move) - 1]);
      for (const [a, b] of slides) {
        const [x1, y1] = this.xy(a), [x2, y2] = this.xy(b);
        this.pieceEls.get(b)?.animate([{ transform: `translate(${(x1 - x2) * 100}%, ${(y1 - y2) * 100}%)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.7,.3,1)' });
      }
    }
    this.paint();
  }

  lock(locked) { this.locked = locked; this.el.classList.toggle('open', !locked); if (locked) this.select(-1); }

  arrows(items) {
    this.arrowLayer.innerHTML = items.map(({ from: a, to: b, label, on }) => {
      const [x1, y1] = this.xy(parseSq(a)), [x2, y2] = this.xy(parseSq(b));
      return arrow(x1 + 0.5, y1 + 0.5, x2 + 0.5, y2 + 0.5, on ? 'on' : 'off', label);
    }).join('');
  }

  own(sq) { const p = this.pos?.b[sq]; return !!p && p >> 3 === this.pos.turn; }

  select(sq) {
    this.selected = sq;
    this.targets = new Map();
    if (sq >= 0) for (const m of this.pos.legal()) if (from(m) === sq) this.targets.set(to(m), m);
    this.paint();
  }

  paint() {
    for (const [sq, c] of this.cells) {
      c.classList.toggle('sel', sq === this.selected);
      c.classList.toggle('dot', this.selected >= 0 && this.targets.has(sq) && !this.pos.b[sq]);
      c.classList.toggle('ring', this.selected >= 0 && this.targets.has(sq) && !!this.pos.b[sq]);
    }
  }

  // Returns true if the click was used up (a move or a new selection).
  choose(sq) {
    if (this.locked) { this.onBlocked(); return false; }
    if (this.selected >= 0 && this.targets.has(sq)) {
      const a = this.selected;
      this.select(-1);
      this.onMove(a, sq);
      return true;
    }
    if (this.own(sq)) { this.select(sq); return true; }
    this.select(-1);
    return false;
  }

  squareAt(e) {
    const r = this.el.getBoundingClientRect(), x = Math.floor(((e.clientX - r.left) / r.width) * 8), y = Math.floor(((e.clientY - r.top) / r.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return -1;
    return this.flipped ? y * 16 + 7 - x : (7 - y) * 16 + x;
  }

  down(e) {
    if (e.button || !this.pos) return;
    const sq = this.squareAt(e);
    if (sq < 0) return;
    this.setCursor(sq, false);
    const again = sq === this.selected;
    if (!this.locked && this.own(sq)) {
      if (!again) this.select(sq);
      this.held = { sq, again, x: e.clientX, y: e.clientY, moved: false, el: this.pieceEls.get(sq) };
      this.el.setPointerCapture(e.pointerId);
    } else this.choose(sq);
  }

  drag(e) {
    const h = this.held;
    if (!h) return;
    const dx = e.clientX - h.x, dy = e.clientY - h.y;
    if (!h.moved && Math.hypot(dx, dy) < 5) return;
    h.moved = true;
    h.el.classList.add('held');
    h.el.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  up(e) {
    const h = this.held;
    if (!h) return;
    const sq = this.squareAt(e);
    this.dropBack();
    if (h.moved) { if (sq !== h.sq && this.targets.has(sq)) this.choose(sq); } else if (h.again) this.select(-1);
  }

  dropBack() {
    if (this.held) { this.held.el.classList.remove('held'); this.held.el.style.transform = ''; }
    this.held = null;
  }

  setCursor(sq, focus = true) {
    this.cells.get(this.cursor).tabIndex = -1;
    this.cursor = sq;
    const c = this.cells.get(sq);
    c.tabIndex = 0;
    if (focus) c.focus();
  }

  key(e) {
    const step = { ArrowUp: 16, ArrowDown: -16, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) {
      e.preventDefault();
      const s = this.cursor + (this.flipped ? -step : step);
      if (!(s & 0x88)) this.setCursor(s);
    } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); this.choose(this.cursor); } else if (e.key === 'Escape') this.select(-1);
  }
}
