// Chess rules: board state, legal moves, SAN, FEN and draw detection.
// Squares use 0x88 indexing: sq = rank * 16 + file, with a1 = 0 and h8 = 119.

export const WHITE = 0, BLACK = 1;
export const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const LETTERS = ' PNBRQK  pnbrqk';
export const KNIGHT_DIRS = [33, 31, 18, 14, -33, -31, -18, -14];
export const DIAGONALS = [17, 15, -17, -15];
export const STRAIGHTS = [16, 1, -16, -1];
export const ALL_DIRS = [...DIAGONALS, ...STRAIGHTS];

const F_CAPTURE = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8;

export const fileOf = (sq) => sq & 7;
export const rankOf = (sq) => sq >> 4;
export const typeOf = (piece) => piece & 7;
export const colorOf = (piece) => piece >> 3;
export const sqName = (sq) => 'abcdefgh'[sq & 7] + ((sq >> 4) + 1);
export const parseSq = (name) => name.charCodeAt(0) - 97 + (name.charCodeAt(1) - 49) * 16;
// Rank as seen by one side: 0 is its own back rank, 7 is promotion.
export const relRank = (sq, side) => (side === WHITE ? sq >> 4 : 7 - (sq >> 4));

export const SQUARES = [];
for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) SQUARES.push(r * 16 + f);

// A move is one integer: from | to << 7 | promotion << 14 | flags << 17
export const from = (m) => m & 127;
export const to = (m) => (m >> 7) & 127;
export const promo = (m) => (m >> 14) & 7;
export const isCapture = (m) => ((m >> 17) & F_CAPTURE) !== 0;
export const isEp = (m) => ((m >> 17) & F_EP) !== 0;
export const isCastle = (m) => ((m >> 17) & F_CASTLE) !== 0;
const encode = (f, t, p, flags) => f | (t << 7) | (p << 14) | (flags << 17);
export const uci = (m) => sqName(from(m)) + sqName(to(m)) + (promo(m) ? ' nbrq'[promo(m) - 1] : '');

// Zobrist keys from a fixed seed, so hashes are the same on every run.
let seed = 0x9e3779b9;
const rand32 = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
};
const keys = (n) => Int32Array.from({ length: n }, rand32);
const Z1 = keys(16 * 128), Z2 = keys(16 * 128);
const ZC1 = keys(16), ZC2 = keys(16), ZE1 = keys(128), ZE2 = keys(128);
const ZT1 = rand32(), ZT2 = rand32();

const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0] = 13; CASTLE_MASK[4] = 12; CASTLE_MASK[7] = 14;
CASTLE_MASK[112] = 7; CASTLE_MASK[116] = 3; CASTLE_MASK[119] = 11;

export class Position {
  constructor(fen = START) { this.load(fen); }

  load(fen) {
    const [board, turn, castling, ep, half, full] = fen.split(' ');
    this.b = new Int8Array(128);
    this.kings = [-1, -1];
    this.h1 = 0; this.h2 = 0;
    this.stack = [];
    let r = 7, f = 0;
    for (const ch of board) {
      if (ch === '/') { r--; f = 0; } else if (ch >= '1' && ch <= '8') f += +ch;
      else this.put(r * 16 + f++, LETTERS.indexOf(ch));
    }
    this.turn = turn === 'b' ? BLACK : WHITE;
    if (this.turn) { this.h1 ^= ZT1; this.h2 ^= ZT2; }
    this.castle = 0;
    for (const ch of castling || '-') this.castle |= { K: 1, Q: 2, k: 4, q: 8 }[ch] || 0;
    this.h1 ^= ZC1[this.castle]; this.h2 ^= ZC2[this.castle];
    this.ep = -1;
    if (ep && ep !== '-') this.setEp(parseSq(ep));
    this.half = +(half || 0);
    this.full = +(full || 1);
  }

  put(sq, piece) {
    this.b[sq] = piece;
    this.h1 ^= Z1[(piece << 7) | sq]; this.h2 ^= Z2[(piece << 7) | sq];
    if ((piece & 7) === K) this.kings[piece >> 3] = sq;
  }

  lift(sq) {
    const piece = this.b[sq];
    this.b[sq] = 0;
    this.h1 ^= Z1[(piece << 7) | sq]; this.h2 ^= Z2[(piece << 7) | sq];
    return piece;
  }

  // Only record an en passant square when a pawn can use it, so that
  // repeated positions hash the same.
  setEp(sq) {
    if (this.ep >= 0) { this.h1 ^= ZE1[this.ep]; this.h2 ^= ZE2[this.ep]; }
    this.ep = -1;
    if (sq < 0) return;
    const taker = rankOf(sq) === 2 ? BLACK : WHITE;
    const back = taker === WHITE ? -16 : 16;
    for (const d of [back - 1, back + 1]) {
      const s = sq + d;
      if (!(s & 0x88) && this.b[s] === (P | (taker << 3))) this.ep = sq;
    }
    if (this.ep >= 0) { this.h1 ^= ZE1[sq]; this.h2 ^= ZE2[sq]; }
  }

  fen() {
    let out = '';
    for (let r = 7; r >= 0; r--) {
      let gap = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.b[r * 16 + f];
        if (!p) { gap++; continue; }
        if (gap) out += gap;
        gap = 0;
        out += LETTERS[p];
      }
      if (gap) out += gap;
      if (r) out += '/';
    }
    const c = ['K', 'Q', 'k', 'q'].filter((_, i) => this.castle & (1 << i)).join('') || '-';
    return `${out} ${this.turn ? 'b' : 'w'} ${c} ${this.ep >= 0 ? sqName(this.ep) : '-'} ${this.half} ${this.full}`;
  }

  // Position identity without the move counters.
  key() { return this.fen().split(' ').slice(0, 4).join(' '); }

  attacked(sq, by) {
    const b = this.b, c = by << 3;
    const pd = by === WHITE ? -16 : 16;
    let s = sq + pd - 1;
    if (!(s & 0x88) && b[s] === (P | c)) return true;
    s = sq + pd + 1;
    if (!(s & 0x88) && b[s] === (P | c)) return true;
    for (let i = 0; i < 8; i++) {
      s = sq + KNIGHT_DIRS[i];
      if (!(s & 0x88) && b[s] === (N | c)) return true;
    }
    for (let i = 0; i < 8; i++) {
      const d = ALL_DIRS[i], slider = i < 4 ? B : R;
      s = sq + d;
      if (!(s & 0x88) && b[s] === (K | c)) return true;
      while (!(s & 0x88)) {
        const p = b[s];
        if (p) {
          if (p >> 3 === by && ((p & 7) === slider || (p & 7) === Q)) return true;
          break;
        }
        s += d;
      }
    }
    return false;
  }

  inCheck(side = this.turn) { return this.attacked(this.kings[side], side ^ 1); }

  // Moves that obey piece movement but may leave the king in check.
  pseudo(capturesOnly = false) {
    const b = this.b, us = this.turn, out = [];
    const up = us === WHITE ? 16 : -16, startRank = us === WHITE ? 1 : 6, lastRank = us === WHITE ? 7 : 0;
    for (let i = 0; i < 64; i++) {
      const sq = SQUARES[i], p = b[sq];
      if (!p || p >> 3 !== us) continue;
      const t = p & 7;
      if (t === P) {
        const one = sq + up;
        const promoting = one >> 4 === lastRank;
        if (!b[one]) {
          if (promoting) {
            out.push(encode(sq, one, Q, 0));
            if (!capturesOnly) out.push(encode(sq, one, N, 0), encode(sq, one, R, 0), encode(sq, one, B, 0));
          } else if (!capturesOnly) {
            out.push(encode(sq, one, 0, 0));
            if (sq >> 4 === startRank && !b[one + up]) out.push(encode(sq, one + up, 0, F_DOUBLE));
          }
        }
        for (let d = -1; d <= 1; d += 2) {
          const s = one + d;
          if (s & 0x88) continue;
          if (b[s] && b[s] >> 3 !== us) {
            if (promoting) {
              for (const pr of [Q, N, R, B]) out.push(encode(sq, s, pr, F_CAPTURE));
            } else out.push(encode(sq, s, 0, F_CAPTURE));
          } else if (s === this.ep) out.push(encode(sq, s, 0, F_CAPTURE | F_EP));
        }
        continue;
      }
      const dirs = t === N ? KNIGHT_DIRS : t === B ? DIAGONALS : t === R ? STRAIGHTS : ALL_DIRS;
      const slides = t === B || t === R || t === Q;
      for (let j = 0; j < dirs.length; j++) {
        let s = sq + dirs[j];
        while (!(s & 0x88)) {
          if (b[s]) {
            if (b[s] >> 3 !== us) out.push(encode(sq, s, 0, F_CAPTURE));
            break;
          }
          if (!capturesOnly) out.push(encode(sq, s, 0, 0));
          if (!slides) break;
          s += dirs[j];
        }
      }
    }
    if (!capturesOnly) {
      const home = us === WHITE ? 4 : 116, rights = us === WHITE ? this.castle : this.castle >> 2, them = us ^ 1;
      if (rights & 3 && !this.attacked(home, them)) {
        if (rights & 1 && !b[home + 1] && !b[home + 2] && !this.attacked(home + 1, them)) out.push(encode(home, home + 2, 0, F_CASTLE));
        if (rights & 2 && !b[home - 1] && !b[home - 2] && !b[home - 3] && !this.attacked(home - 1, them)) out.push(encode(home, home - 2, 0, F_CASTLE));
      }
    }
    return out;
  }

  // Plays a pseudo-legal move. Returns false (and undoes it) if it was illegal.
  make(m) {
    const f = m & 127, t = (m >> 7) & 127, pr = (m >> 14) & 7, flags = m >> 17, us = this.turn;
    const undo = { m, captured: 0, castle: this.castle, ep: this.ep, half: this.half, h1: this.h1, h2: this.h2 };
    const capSq = flags & F_EP ? t + (us === WHITE ? -16 : 16) : t;
    if (flags & F_CAPTURE) undo.captured = this.lift(capSq);
    const piece = this.lift(f);
    this.put(t, pr ? pr | (us << 3) : piece);
    if (flags & F_CASTLE) {
      if (t > f) this.put(f + 1, this.lift(f + 3)); else this.put(f - 1, this.lift(f - 4));
    }
    this.h1 ^= ZC1[this.castle]; this.h2 ^= ZC2[this.castle];
    this.castle &= CASTLE_MASK[f] & CASTLE_MASK[t];
    this.h1 ^= ZC1[this.castle]; this.h2 ^= ZC2[this.castle];
    this.setEp(flags & F_DOUBLE ? (f + t) >> 1 : -1);
    this.half = flags & F_CAPTURE || (piece & 7) === P ? 0 : this.half + 1;
    if (us) this.full++;
    this.turn ^= 1;
    this.h1 ^= ZT1; this.h2 ^= ZT2;
    this.stack.push(undo);
    if (this.attacked(this.kings[us], us ^ 1)) { this.unmake(); return false; }
    return true;
  }

  unmake() {
    const u = this.stack.pop(), m = u.m;
    this.turn ^= 1;
    const us = this.turn, f = m & 127, t = (m >> 7) & 127, flags = m >> 17;
    if (us) this.full--;
    let piece = this.lift(t);
    if ((m >> 14) & 7) piece = P | (us << 3);
    this.put(f, piece);
    if (flags & F_CASTLE) {
      if (t > f) this.put(f + 3, this.lift(f + 1)); else this.put(f - 4, this.lift(f - 1));
    }
    if (flags & F_CAPTURE) this.put(flags & F_EP ? t + (us === WHITE ? -16 : 16) : t, u.captured);
    this.castle = u.castle; this.ep = u.ep; this.half = u.half; this.h1 = u.h1; this.h2 = u.h2;
  }

  // Passing the turn: used by the engine and to ask "what is threatened?"
  makeNull() {
    this.stack.push({ m: 0, ep: this.ep, half: this.half, h1: this.h1, h2: this.h2 });
    this.setEp(-1);
    this.half = 0;
    this.turn ^= 1;
    this.h1 ^= ZT1; this.h2 ^= ZT2;
  }

  unmakeNull() {
    const u = this.stack.pop();
    this.turn ^= 1;
    this.ep = u.ep; this.half = u.half; this.h1 = u.h1; this.h2 = u.h2;
  }

  legal(capturesOnly = false) {
    return this.pseudo(capturesOnly).filter((m) => {
      if (!this.make(m)) return false;
      this.unmake();
      return true;
    });
  }

  // How many times the current position has already occurred before now.
  repeats() {
    let n = 0;
    for (let i = this.stack.length - 2, left = this.half - 2; i >= 0 && left >= 0; i -= 2, left -= 2) {
      const u = this.stack[i];
      if (u.h1 === this.h1 && u.h2 === this.h2) n++;
    }
    return n;
  }

  insufficient() {
    const minors = [];
    for (const sq of SQUARES) {
      const t = this.b[sq] & 7;
      if (!t || t === K) continue;
      if (t !== N && t !== B) return false;
      minors.push({ t, shade: (rankOf(sq) + fileOf(sq)) & 1 });
    }
    if (minors.length <= 1) return true;
    return minors.every((x) => x.t === B && x.shade === minors[0].shade);
  }

  // null while the game goes on, otherwise { winner: 0 | 1 | null, reason }
  result() {
    if (!this.legal().length) {
      return this.inCheck() ? { winner: this.turn ^ 1, reason: 'checkmate' } : { winner: null, reason: 'stalemate' };
    }
    if (this.insufficient()) return { winner: null, reason: 'insufficient material' };
    if (this.half >= 100) return { winner: null, reason: 'the fifty-move rule' };
    if (this.repeats() >= 2) return { winner: null, reason: 'threefold repetition' };
    return null;
  }

  san(m) {
    const piece = this.b[from(m)] & 7;
    let s;
    if (isCastle(m)) s = to(m) > from(m) ? 'O-O' : 'O-O-O';
    else {
      const cap = isCapture(m) ? 'x' : '';
      if (piece === P) s = cap ? sqName(from(m))[0] + cap : '';
      else {
        s = LETTERS[piece];
        const rivals = this.legal().filter((o) => to(o) === to(m) && from(o) !== from(m) && (this.b[from(o)] & 7) === piece);
        if (rivals.length) {
          const name = sqName(from(m));
          if (rivals.every((o) => fileOf(from(o)) !== fileOf(from(m)))) s += name[0];
          else if (rivals.every((o) => rankOf(from(o)) !== rankOf(from(m)))) s += name[1];
          else s += name;
        }
        s += cap;
      }
      s += sqName(to(m));
      if (promo(m)) s += '=' + LETTERS[promo(m)];
    }
    this.make(m);
    if (this.inCheck()) s += this.legal().length ? '+' : '#';
    this.unmake();
    return s;
  }

  fromSan(text) {
    const strip = (x) => x.replace(/[+#!?]/g, '');
    return this.legal().find((m) => strip(this.san(m)) === strip(text)) || 0;
  }

  fromUci(text) { return this.legal().find((m) => uci(m) === text) || 0; }

  // Squares a piece on `sq` attacks right now (pawns: diagonals only).
  attacksFrom(sq) {
    const p = this.b[sq], t = p & 7, out = [];
    if (!t) return out;
    if (t === P) {
      const up = p >> 3 === WHITE ? 16 : -16;
      for (const d of [up - 1, up + 1]) if (!((sq + d) & 0x88)) out.push(sq + d);
      return out;
    }
    const dirs = t === N ? KNIGHT_DIRS : t === B ? DIAGONALS : t === R ? STRAIGHTS : ALL_DIRS;
    const slides = t === B || t === R || t === Q;
    for (const d of dirs) {
      let s = sq + d;
      while (!(s & 0x88)) {
        out.push(s);
        if (this.b[s] || !slides) break;
        s += d;
      }
    }
    return out;
  }
}
