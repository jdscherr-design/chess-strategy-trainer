// Evaluation and search. Scores are centipawns from the side to move's view.
import { P, N, B, R, Q, K, SQUARES, WHITE, from, to, promo, isCapture, isEp, typeOf } from './chess.js';

export const VALUE = [0, 100, 320, 330, 500, 900, 20000];
export const MATE = 100000;
export const isMateScore = (s) => Math.abs(s) > MATE - 500;

// Piece-square tables, rank 8 at the top, seen from White.
const T = {
  [P]: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 22, 22, 0, 0, 0, 5, -3, -8, 2, 2, -8, -3, 5, 5, 8, 8, -22, -22, 8, 8, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [N]: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [B]: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 8, 0, 0, 0, 0, 8, -10, -20, -10, -12, -10, -10, -12, -10, -20],
  [R]: [0, 0, 0, 0, 0, 0, 0, 0, 10, 15, 15, 15, 15, 15, 15, 10, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -3, 0, 3, 7, 7, 5, 0, -3],
  [Q]: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, -5, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 2, 2, 0, 0, -10, -20, -10, -10, 0, -5, -10, -10, -20],
  [K]: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 15, 15, -5, -15, -15, -5, 15, 15, 18, 30, 10, -5, 0, 5, 32, 20],
};
const PAWN_END = [0, 0, 0, 0, 0, 0, 0, 0, 90, 90, 90, 90, 90, 90, 90, 90, 55, 55, 50, 45, 45, 50, 55, 55, 28, 25, 22, 18, 18, 22, 25, 28, 12, 10, 6, 5, 5, 6, 10, 12, 3, 3, 0, 0, 0, 0, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const KING_END = [-50, -35, -25, -20, -20, -25, -35, -50, -30, -15, -5, 0, 0, -5, -15, -30, -25, -5, 20, 28, 28, 20, -5, -25, -22, -5, 28, 38, 38, 28, -5, -22, -22, -8, 25, 35, 35, 25, -8, -22, -25, -8, 12, 20, 20, 12, -8, -25, -30, -20, -5, 0, 0, -5, -20, -30, -50, -35, -28, -28, -28, -28, -35, -50];

const MG = new Int16Array(16 * 128), EG = new Int16Array(16 * 128);
for (let t = P; t <= K; t++) {
  for (const sq of SQUARES) {
    const r = sq >> 4, f = sq & 7;
    for (let c = 0; c < 2; c++) {
      const i = (c === WHITE ? 7 - r : r) * 8 + f, k = ((t | (c << 3)) << 7) | sq;
      MG[k] = T[t][i];
      EG[k] = t === P ? PAWN_END[i] : t === K ? KING_END[i] : T[t][i];
    }
  }
}
const PHASE = [0, 0, 1, 1, 2, 4, 0];
const PASSED = [0, 5, 10, 20, 38, 65, 105, 0];

const pawnFiles = [new Int8Array(10), new Int8Array(10)];
const mostAdvanced = [new Int8Array(10), new Int8Array(10)]; // rear-most pawn, seen by the enemy
const pawnList = new Int16Array(16), rookList = new Int16Array(20);

export function evaluate(pos) {
  const b = pos.b;
  let mg = 0, eg = 0, phase = 0, nP = 0, nR = 0;
  let bishopsW = 0, bishopsB = 0;
  pawnFiles[0].fill(0); pawnFiles[1].fill(0);
  mostAdvanced[0].fill(9); mostAdvanced[1].fill(9);
  for (let i = 0; i < 64; i++) {
    const sq = SQUARES[i], p = b[sq];
    if (!p) continue;
    const t = p & 7, c = p >> 3, s = c ? -1 : 1, k = (p << 7) | sq;
    if (t !== K) { mg += s * VALUE[t]; eg += s * VALUE[t]; }
    mg += s * MG[k]; eg += s * EG[k];
    phase += PHASE[t];
    if (t === P) {
      const f = (sq & 7) + 1, rr = c ? 7 - (sq >> 4) : sq >> 4;
      pawnFiles[c][f]++;
      if (rr < mostAdvanced[c][f]) mostAdvanced[c][f] = rr;
      pawnList[nP++] = sq;
    } else if (t === R) rookList[nR++] = sq;
    else if (t === B) { if (c) bishopsB++; else bishopsW++; }
    // Light mobility: count open squares next to long-range pieces.
    if (t === B || t === Q || t === R) {
      let open = 0;
      const a = t === R ? 4 : 0, z = t === B ? 4 : 8;
      for (let j = a; j < z; j++) {
        const d = DIRS[j];
        let x = sq + d;
        while (!(x & 0x88) && !b[x]) { open++; x += d; }
      }
      const w = t === B ? 4 : t === R ? 2 : 1;
      mg += s * w * open; eg += s * w * open;
    }
  }
  for (let i = 0; i < nP; i++) {
    const sq = pawnList[i], c = b[sq] >> 3, s = c ? -1 : 1, f = (sq & 7) + 1, rr = c ? 7 - (sq >> 4) : sq >> 4;
    const own = pawnFiles[c], foe = mostAdvanced[c ^ 1];
    if (own[f] > 1) { mg -= s * 8; eg -= s * 14; }
    if (!own[f - 1] && !own[f + 1]) { mg -= s * 12; eg -= s * 15; }
    // Enemy pawns stand at 7 - (their relative rank) from our side.
    const ahead = (g) => foe[g] < 9 && 7 - foe[g] > rr;
    if (!ahead(f - 1) && !ahead(f) && !ahead(f + 1)) { mg += s * (PASSED[rr] >> 1); eg += s * PASSED[rr]; }
  }
  for (let i = 0; i < nR; i++) {
    const sq = rookList[i], c = b[sq] >> 3, s = c ? -1 : 1, f = (sq & 7) + 1;
    if (!pawnFiles[c][f]) { const v = pawnFiles[c ^ 1][f] ? 10 : 20; mg += s * v; eg += s * (v >> 1); }
  }
  if (bishopsW > 1) { mg += 30; eg += 45; }
  if (bishopsB > 1) { mg -= 30; eg -= 45; }
  for (let c = 0; c < 2; c++) {
    const k = pos.kings[c], s = c ? -1 : 1, up = c ? -16 : 16;
    for (let d = -1; d <= 1; d++) {
      const x = k + up + d;
      if (x & 0x88) continue;
      if (b[x] === (P | (c << 3))) mg += s * 10;
      else if (!pawnFiles[c][(x & 7) + 1]) mg -= s * 14;
    }
  }
  if (phase > 24) phase = 24;
  const score = Math.round((mg * phase + eg * (24 - phase)) / 24);
  return (pos.turn ? -score : score) + 8;
}
const DIRS = [17, 15, -17, -15, 16, 1, -16, -1];

// ---- Static exchange evaluation: material result of a capture sequence ----

function cheapestAttacker(pos, sq, side) {
  const b = pos.b, c = side << 3;
  const pd = side === WHITE ? -16 : 16;
  for (const d of [pd - 1, pd + 1]) if (!((sq + d) & 0x88) && b[sq + d] === (P | c)) return sq + d;
  for (const d of [33, 31, 18, 14, -33, -31, -18, -14]) if (!((sq + d) & 0x88) && b[sq + d] === (N | c)) return sq + d;
  let best = -1, bestType = 9;
  for (let i = 0; i < 8; i++) {
    const d = DIRS[i];
    let s = sq + d, step = 1;
    while (!(s & 0x88) && !b[s]) { s += d; step++; }
    if (s & 0x88 || b[s] >> 3 !== side) continue;
    const t = b[s] & 7;
    const hits = t === Q || (t === B && i < 4) || (t === R && i >= 4) || (t === K && step === 1);
    if (hits && t < bestType) { best = s; bestType = t; }
  }
  return best;
}

export function see(pos, m) {
  const b = pos.b, f = from(m), t = to(m), changed = [];
  let side = b[f] >> 3;
  const clear = (sq) => { changed.push(sq, b[sq]); b[sq] = 0; };
  const gain = [isEp(m) ? 100 : VALUE[b[t] & 7]];
  let onSquare = VALUE[b[f] & 7];
  if (promo(m)) { gain[0] += VALUE[promo(m)] - 100; onSquare = VALUE[promo(m)]; }
  if (isEp(m)) clear(t + (side === WHITE ? -16 : 16));
  clear(f);
  let d = 0;
  for (;;) {
    side ^= 1;
    const a = cheapestAttacker(pos, t, side);
    if (a < 0) break;
    d++;
    gain[d] = onSquare - gain[d - 1];
    onSquare = VALUE[b[a] & 7];
    clear(a);
  }
  while (d > 0) { gain[d - 1] = -Math.max(-gain[d - 1], gain[d]); d--; }
  for (let i = changed.length - 2; i >= 0; i -= 2) b[changed[i]] = changed[i + 1];
  return gain[0];
}

// ---- Search ----

const TT_SIZE = 1 << 19, TT_MASK = TT_SIZE - 1;
const EXACT = 1, LOWER = 2, UPPER = 3;
const MAX_PLY = 64;

export class Engine {
  constructor() {
    this.ttKey = new Int32Array(TT_SIZE);
    this.ttMove = new Int32Array(TT_SIZE);
    this.ttScore = new Int32Array(TT_SIZE);
    this.ttInfo = new Uint8Array(TT_SIZE); // depth << 2 | bound
    this.history = new Int32Array(16 * 128);
    this.killers = new Int32Array(MAX_PLY * 2);
  }

  order(pos, moves, ply, hashMove) {
    const b = pos.b, scores = new Int32Array(moves.length);
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (m === hashMove) scores[i] = 1e9;
      else if (isCapture(m) || promo(m)) {
        const victim = isEp(m) ? P : b[to(m)] & 7;
        scores[i] = 1e8 + VALUE[victim] * 16 - VALUE[b[from(m)] & 7] / 16 + (promo(m) === Q ? 9000 : 0);
        if (VALUE[victim] < VALUE[b[from(m)] & 7] && see(pos, m) < 0) scores[i] -= 1.5e8;
      } else if (m === this.killers[ply * 2]) scores[i] = 9e7;
      else if (m === this.killers[ply * 2 + 1]) scores[i] = 8e7;
      else scores[i] = Math.min(this.history[(b[from(m)] << 7) | to(m)], 7e7);
    }
    return scores;
  }

  // Selection sort step: bring the best remaining move to index i.
  pick(moves, scores, i) {
    let k = i;
    for (let j = i + 1; j < moves.length; j++) if (scores[j] > scores[k]) k = j;
    if (k !== i) {
      const m = moves[i], s = scores[i];
      moves[i] = moves[k]; scores[i] = scores[k];
      moves[k] = m; scores[k] = s;
    }
    return moves[i];
  }

  quiesce(pos, alpha, beta, ply) {
    if ((++this.nodes & 1023) === 0 && performance.now() > this.deadline) throw TIMEOUT;
    const check = pos.inCheck();
    let best = -MATE + ply;
    if (!check) {
      best = evaluate(pos);
      if (best >= beta || ply >= MAX_PLY - 1) return best;
      if (best > alpha) alpha = best;
    } else if (ply >= MAX_PLY - 1) return evaluate(pos);
    const moves = pos.pseudo(!check), scores = this.order(pos, moves, ply, 0);
    for (let i = 0; i < moves.length; i++) {
      const m = this.pick(moves, scores, i);
      if (!check && scores[i] < 0) break; // only losing captures remain
      if (!pos.make(m)) continue;
      const s = -this.quiesce(pos, -beta, -alpha, ply + 1);
      pos.unmake();
      if (s > best) {
        best = s;
        if (s > alpha) alpha = s;
        if (s >= beta) break;
      }
    }
    return best;
  }

  search(pos, depth, alpha, beta, ply, canNull) {
    if (pos.half >= 100 || pos.repeats() > 0 || (pos.half > 0 && pos.insufficient())) return 0;
    const check = pos.inCheck();
    if (check) depth++;
    if (depth <= 0 || ply >= MAX_PLY - 1) return this.quiesce(pos, alpha, beta, ply);
    if ((++this.nodes & 1023) === 0 && performance.now() > this.deadline) throw TIMEOUT;

    const slot = pos.h1 & TT_MASK;
    let hashMove = 0;
    if (this.ttKey[slot] === pos.h2 && this.ttInfo[slot]) {
      hashMove = this.ttMove[slot];
      const info = this.ttInfo[slot];
      if (info >> 2 >= depth) {
        let s = this.ttScore[slot];
        if (s > MATE - 500) s -= ply; else if (s < -MATE + 500) s += ply;
        const bound = info & 3;
        if (bound === EXACT || (bound === LOWER && s >= beta) || (bound === UPPER && s <= alpha)) return s;
      }
    }

    if (canNull && !check && depth >= 3 && beta < MATE - 500 && this.hasPieces(pos) && evaluate(pos) >= beta) {
      pos.makeNull();
      // On timeout the exception skips this undo; analyze() unwinds the whole stack.
      const s = -this.search(pos, depth - 3, -beta, -beta + 1, ply + 1, false);
      pos.unmakeNull();
      if (s >= beta && s < MATE - 500) return s;
    }

    const moves = pos.pseudo(), scores = this.order(pos, moves, ply, hashMove);
    const alpha0 = alpha;
    let best = -Infinity, bestMove = 0, played = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = this.pick(moves, scores, i);
      const quiet = !isCapture(m) && !promo(m);
      if (!pos.make(m)) continue;
      played++;
      let s;
      if (played === 1) s = -this.search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      else {
        const reduce = quiet && !check && depth >= 3 && played > 4 && !pos.inCheck() ? (played > 14 ? 2 : 1) : 0;
        s = -this.search(pos, depth - 1 - reduce, -alpha - 1, -alpha, ply + 1, true);
        if (s > alpha && (reduce || s < beta)) s = -this.search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      }
      pos.unmake();
      if (s > best) {
        best = s; bestMove = m;
        if (s > alpha) alpha = s;
        if (s >= beta) {
          if (quiet) {
            if (this.killers[ply * 2] !== m) { this.killers[ply * 2 + 1] = this.killers[ply * 2]; this.killers[ply * 2] = m; }
            this.history[(pos.b[from(m)] << 7) | to(m)] += depth * depth;
          }
          break;
        }
      }
    }
    if (!played) return check ? -MATE + ply : 0;
    let stored = best;
    if (stored > MATE - 500) stored += ply; else if (stored < -MATE + 500) stored -= ply;
    this.ttKey[slot] = pos.h2; this.ttMove[slot] = bestMove; this.ttScore[slot] = stored;
    this.ttInfo[slot] = (Math.min(depth, 63) << 2) | (best >= beta ? LOWER : best > alpha0 ? EXACT : UPPER);
    return best;
  }

  hasPieces(pos) {
    const c = pos.turn;
    for (let i = 0; i < 64; i++) {
      const p = pos.b[SQUARES[i]], t = p & 7;
      if (t > P && t < K && p >> 3 === c) return true;
    }
    return false;
  }

  // Scores every legal move. Moves more than `margin` behind the best get an
  // upper bound instead of an exact score. Returns moves sorted best first.
  analyze(pos, { ms = 800, maxDepth = 20, margin = 400 } = {}) {
    this.nodes = 0;
    this.history.fill(0); this.killers.fill(0);
    let roots = pos.legal().map((m) => ({ m, score: 0, reply: 0 }));
    const sp = pos.stack.length, start = performance.now();
    let depthDone = 0;
    for (let depth = 1; depth <= maxDepth; depth++) {
      // Depth 1 always finishes, so there is a score for every move.
      this.deadline = depth === 1 ? Infinity : start + ms;
      const next = [];
      let best = -Infinity;
      try {
        for (const root of roots) {
          pos.make(root.m);
          const floor = best === -Infinity ? -MATE * 2 : Math.max(best - margin, -MATE * 2);
          const score = -this.search(pos, depth - 1, -MATE * 2, -floor, 1, true);
          const slot = pos.h1 & TT_MASK;
          const reply = this.ttKey[slot] === pos.h2 ? this.ttMove[slot] : root.reply;
          pos.unmake();
          next.push({ m: root.m, score, reply });
          if (score > best) best = score;
        }
      } catch (e) {
        if (e !== TIMEOUT) throw e;
        while (pos.stack.length > sp) {
          if (pos.stack[pos.stack.length - 1].m) pos.unmake(); else pos.unmakeNull();
        }
        break;
      }
      roots = next.sort((x, y) => y.score - x.score);
      depthDone = depth;
      if (isMateScore(roots[0]?.score ?? 0) && MATE - Math.abs(roots[0].score) <= depth) break;
      if (performance.now() - start > ms * 0.6) break;
    }
    return { moves: roots, depth: depthDone, nodes: this.nodes };
  }
}
const TIMEOUT = new Error('search timeout');

export const materialOf = (pos, side) => {
  let v = 0;
  for (const sq of SQUARES) { const p = pos.b[sq]; if (p && p >> 3 === side && typeOf(p) !== K) v += VALUE[typeOf(p)]; }
  return v;
};
