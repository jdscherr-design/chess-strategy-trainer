// The coach: works out what a move actually does on the board, scores how well
// that fits the chosen strategy, and writes the explanation. Every sentence
// here is tied to a check against the position; nothing is guessed.
import {
  P, N, B, R, Q, K, WHITE, SQUARES, DIAGONALS, STRAIGHTS, ALL_DIRS,
  Position, from, to, promo, isCapture, isEp, isCastle, fileOf, rankOf, relRank, sqName, uci,
} from './chess.js';
import { VALUE, MATE, isMateScore, see, evaluate, materialOf } from './engine.js';
import { STRATEGIES } from './strategies.js';

const NAME = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const CENTER = [0x33, 0x34, 0x43, 0x44]; // d4 e4 d5 e5
const SIDE = ['White', 'Black'];

const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const pawns = (cp) => { const v = Math.round(cp / 10) / 10; return `${v} pawn${v === 1 ? '' : 's'}`; };

// ---------- measurements ----------

const each = (pos, side, fn) => { for (const sq of SQUARES) { const p = pos.b[sq]; if (p && p >> 3 === side) fn(sq, p & 7); } };

function kingZone(pos, side) {
  const k = pos.kings[side], zone = [k];
  for (const d of ALL_DIRS) if (!((k + d) & 0x88)) zone.push(k + d);
  return zone;
}

// Pieces (not pawns or the king) of `by` that hit a square around the other king.
function kingAttackers(pos, by) {
  const zone = new Set(kingZone(pos, by ^ 1)), out = [];
  each(pos, by, (sq, t) => { if (t > P && t < K && pos.attacksFrom(sq).some((s) => zone.has(s))) out.push(sq); });
  return out;
}

function centerControl(pos, side) {
  let n = 0;
  each(pos, side, (sq) => {
    for (const s of pos.attacksFrom(sq)) if (CENTER.includes(s)) n++;
    if (CENTER.includes(sq) && (pos.b[sq] & 7) === P) n++;
  });
  return n;
}

// Squares pieces can go to that no enemy pawn covers.
function mobility(pos, side) {
  const guarded = new Set();
  each(pos, side ^ 1, (sq, t) => { if (t === P) pos.attacksFrom(sq).forEach((s) => guarded.add(s)); });
  let n = 0;
  each(pos, side, (sq, t) => { if (t > P && t < K) n += freeSquares(pos, sq, guarded); });
  return n;
}
const freeSquares = (pos, sq, guarded) =>
  pos.attacksFrom(sq).filter((s) => !(pos.b[s] && pos.b[s] >> 3 === pos.b[sq] >> 3) && !guarded?.has(s)).length;

// Enemy pieces `side` could win right now if it were their move.
function winnable(pos, side) {
  const out = new Map();
  const flip = pos.turn !== side;
  if (flip) pos.makeNull();
  for (const m of pos.legal(true)) {
    if (!isCapture(m) || isEp(m) || (pos.b[to(m)] & 7) === K) continue;
    const gain = see(pos, m);
    if (gain >= 80 && gain > (out.get(to(m))?.gain ?? 0)) out.set(to(m), { gain, by: from(m) });
  }
  if (flip) pos.unmakeNull();
  return out;
}

// A checkmate `side` could play right now if it were their move, as SAN.
function mateInOne(pos, side) {
  const flip = pos.turn !== side;
  if (flip && pos.inCheck()) return null;
  if (flip) pos.makeNull();
  let found = null;
  for (const m of pos.pseudo()) {
    if (!pos.make(m)) continue;
    const mate = pos.inCheck() && !pos.legal().length;
    pos.unmake();
    if (mate) { found = pos.san(m); break; }
  }
  if (flip) pos.unmakeNull();
  return found;
}

const pawnsOn = (pos, side, f) => {
  const out = [];
  if (f >= 0 && f < 8) for (let r = 0; r < 8; r++) if (pos.b[r * 16 + f] === (P | (side << 3))) out.push(r * 16 + f);
  return out;
};

function isPassed(pos, sq, side) {
  for (let f = fileOf(sq) - 1; f <= fileOf(sq) + 1; f++) {
    if (pawnsOn(pos, side ^ 1, f).some((s) => relRank(s, side) > relRank(sq, side))) return false;
  }
  return true;
}
const passedPawns = (pos, side) => SQUARES.filter((s) => pos.b[s] === (P | (side << 3)) && isPassed(pos, s, side));

const pawnGuards = (pos, sq, side) => {
  const back = side === WHITE ? -16 : 16;
  return [sq + back - 1, sq + back + 1].filter((s) => !(s & 0x88) && pos.b[s] === (P | (side << 3)));
};

// No enemy pawn can ever attack this square.
const unchaseable = (pos, sq, side) =>
  [-1, 1].every((d) => pawnsOn(pos, side ^ 1, fileOf(sq) + d).every((s) => relRank(s, side) <= relRank(sq, side)));

const pieceMaterial = (pos) => {
  let v = 0;
  for (const c of [0, 1]) each(pos, c, (_, t) => { if (t > P && t < K) v += VALUE[t]; });
  return v;
};

export function phaseOf(pos) {
  const v = pieceMaterial(pos);
  if (v <= 2700) return 'endgame';
  let home = 0;
  for (const c of [0, 1]) for (const f of [1, 2, 5, 6]) {
    const p = pos.b[(c ? 112 : 0) + f];
    if (p && p >> 3 === c && ((p & 7) === N || (p & 7) === B)) home++;
  }
  return home >= 3 && pos.full <= 14 ? 'opening' : 'middlegame';
}

export function tracker(pos, kind, me) {
  const them = me ^ 1;
  if (kind === 'center') return { label: 'Guards on the center squares', me: centerControl(pos, me), them: centerControl(pos, them) };
  if (kind === 'attack') return { label: 'Pieces aimed at the other king', me: kingAttackers(pos, me).length, them: kingAttackers(pos, them).length };
  if (kind === 'mobility') return { label: 'Safe squares for pieces', me: mobility(pos, me), them: mobility(pos, them) };
  if (kind === 'defense') return { label: 'Pieces aimed at the other king', me: kingAttackers(pos, me).length, them: kingAttackers(pos, them).length };
  return { label: 'Material, in pawns', me: materialOf(pos, me) / 100, them: materialOf(pos, them) / 100 };
}

// ---------- facts ----------

// Lists what move `m` does, as { id, text }. `voice` is 'you' when the mover
// is the learner, or the side's name when it is the CPU.
export function describe(pos, m, { voice = 'you', lastCapture = -1, score = null } = {}) {
  const us = pos.turn, them = us ^ 1, f = from(m), t = to(m), b = pos.b;
  const type = b[f] & 7, you = voice === 'you';
  const my = you ? 'your' : 'its', Their = you ? `${SIDE[them]}’s` : 'your', They = you ? SIDE[them] : 'you';
  const facts = [], add = (id, text) => facts.push({ id, text });
  const phase = phaseOf(pos), wasCheck = pos.inCheck();
  const last = promo(m) || type;

  // --- before the move
  const hangingBefore = wasCheck ? new Map() : winnable(pos, them);
  const threatsBefore = winnable(pos, us);
  const mateBefore = wasCheck ? null : mateInOne(pos, them);
  const centerBefore = centerControl(pos, us), theirMob = mobility(pos, them);
  const attackersBefore = kingAttackers(pos, us), defendBefore = kingAttackers(pos, them);
  const passedBefore = passedPawns(pos, us).length;
  const freeBefore = type > P && type < K ? freeSquares(pos, f) : 0;
  const materialLead = materialOf(pos, us) - materialOf(pos, them);
  const staticBefore = evaluate(pos);
  const bishopFree = [];
  each(pos, us, (sq, tt) => { if (tt === B && sq !== f) bishopFree.push([sq, freeSquares(pos, sq)]); });
  const victim = isEp(m) ? P : b[t] & 7, exchange = isCapture(m) ? see(pos, m) : 0;
  const zone = kingZone(pos, them), alreadyHit = new Set(type === P ? [] : pos.attacksFrom(f));
  const oldCenter = new Set(pos.attacksFrom(f).filter((s) => CENTER.includes(s)));

  pos.make(m);
  const legalReplies = pos.legal(), check = pos.inCheck();
  const recaptures = legalReplies.filter((r) => to(r) === t && isCapture(r));

  if (check && !legalReplies.length) {
    pos.unmake();
    return [{ id: 'mate', text: 'Checkmate.' }];
  }
  if (score !== null && score > MATE - 500) {
    const n = Math.ceil((MATE - score) / 2);
    add('mateIn', `Starts a forced checkmate in ${n}. There is no escape, even with best play.`);
  }
  if (promo(m)) add('wins', `Promotes the pawn to a ${NAME[promo(m)]}.`);

  if (mateBefore && !mateInOne(pos, them)) add('stopsMate', `Stops the threat of checkmate with ${mateBefore}.`);
  const mateNext = check ? null : mateInOne(pos, us);
  if (mateNext) add('mateThreat', `Threatens checkmate with ${mateNext}.`);

  // Captures
  const swapped = isCapture(m) && recaptures.length > 0; // the piece may not stay here
  if (isCapture(m)) {
    const what = `${Their} ${NAME[victim]} on ${sqName(t)}`;
    const paid = score === null || score >= staticBefore + 40;
    if (t === lastCapture) add('recapture', `Takes back on ${sqName(t)}${recaptures.length ? '' : ', and nothing can recapture'}.`);
    else if (exchange >= 80 && paid) add('wins', recaptures.length ? `Wins material by taking ${what}.` : `Takes ${what}, and nothing can take back.`);
    else if (exchange <= -80) add('sacrifice', `Gives up ${my} ${NAME[type]} for ${what}.`);
    else if (recaptures.length && victim === Q && type === Q) add('queenTrade', 'Offers to trade queens.');
    else if (recaptures.length) add(type === P && victim === P ? 'pawnTrade' : 'trade', type === victim ? `Trades ${NAME[type]}s on ${sqName(t)}.` : `Trades ${my} ${NAME[type]} for ${what}.`);
    else add('capture', `Takes ${what}.`);
    if (victim > P && recaptures.length && Math.abs(exchange) < 80) {
      if (materialLead >= 150) add('simplifyAhead', `${you ? 'You are' : `${SIDE[us]} is`} ahead by about ${pawns(materialLead)}, so even trades favor ${you ? 'you' : 'it'}.`);
      if (defendBefore.includes(t)) add('attackerTrade', `That ${NAME[victim]} was aimed at ${my} king.`);
      if (recaptures.every((r) => (pos.b[from(r)] & 7) === P && pawnsOn(pos, them, fileOf(t)).length)) add('damage', `Only a pawn can take back, which leaves ${They} with doubled pawns on the ${'abcdefgh'[fileOf(t)]}-file.`);
    }
  }

  if (isCastle(m)) add('castle', `Castles ${t > f ? 'kingside' : 'queenside'}: the king leaves the center and a rook joins the game.`);
  if (wasCheck && !isCastle(m)) add('evade', type === K ? 'Steps out of check.' : isCapture(m) ? 'Deals with the check by capturing.' : 'Blocks the check.');
  if (check) add('check', recaptures.length ? 'Gives check.' : `Gives check, and the ${NAME[last]} on ${sqName(t)} cannot be taken.`);

  // Safety: what was hanging and no longer is
  const hangingAfter = winnable(pos, them);
  if (hangingBefore.has(f) && !hangingAfter.has(t) && !isCapture(m)) add('saves', `Gets ${my} ${NAME[type]} out of danger. It was under attack on ${sqName(f)}.`);
  const rescued = [...hangingBefore.keys()].filter((s) => s !== f && s !== t && pos.b[s] >> 3 === us && !hangingAfter.has(s));
  if (rescued.length && !check) add('protects', `Protects ${list(rescued.map((s) => `${my} ${NAME[pos.b[s] & 7]} on ${sqName(s)}`))}, which ${rescued.length > 1 ? 'were' : 'was'} under attack.`);

  // Threats that did not exist before
  const threatsAfter = winnable(pos, us), safeHere = !hangingAfter.has(t);
  const fresh = [...threatsAfter].filter(([s]) => !threatsBefore.has(s) && pos.b[s] >> 3 === them);
  const direct = fresh.filter(([, v]) => v.by === t).map(([s]) => s);
  if (safeHere) {
    const nm = (s) => `${NAME[pos.b[s] & 7]} on ${sqName(s)}`;
    const kingHit = check && pos.attacksFrom(t).includes(pos.kings[them]);
    if (kingHit && direct.length) add('fork', `Attacks the king and the ${nm(direct[0])} at the same time.`);
    else if (direct.length > 1) add('fork', `Attacks ${list(direct.slice(0, 3).map((s) => `the ${nm(s)}`))} at the same time.`);
    else if (fresh.length) add('threat', `Threatens to win ${Their} ${nm(fresh[0][0])}.`);
  }

  // Pins along a line
  if (!swapped && safeHere && (last === B || last === R || last === Q)) {
    const dirs = last === B ? DIAGONALS : last === R ? STRAIGHTS : ALL_DIRS;
    for (const d of dirs) {
      let s = t + d, front = -1;
      while (!(s & 0x88)) {
        const p = pos.b[s];
        if (p) {
          if (p >> 3 !== them) break;
          if (front < 0) front = s;
          else {
            const a = pos.b[front] & 7, z = p & 7;
            if (a > P && a < z && (z === K || (z === Q && VALUE[last] < VALUE[Q]))) add('pin', `Pins ${Their} ${NAME[a]} on ${sqName(front)} to the ${NAME[z]}.`);
            break;
          }
        }
        s += d;
      }
    }
  }

  // Development and activity
  const homeRank = us === WHITE ? 0 : 7;
  if ((type === N || type === B) && rankOf(f) === homeRank && rankOf(t) !== homeRank) {
    const sees = pos.attacksFrom(t).filter((s) => CENTER.includes(s)).map(sqName);
    add('develop', `Develops the ${NAME[type]}${sees.length ? `, where it watches ${list(sees)}` : ' off the back rank'}.`);
  } else if (type > P && type < K && !isCapture(m)) {
    const now = freeSquares(pos, t);
    if (now >= freeBefore + 3 && !(phase === 'opening' && type >= R)) add('improve', `Makes ${my} ${NAME[type]} more active: it reaches ${now} squares instead of ${freeBefore}.`);
  }
  if (type === P) {
    if (CENTER.includes(t) && !isCapture(m)) add('centerPawn', `Puts a pawn on ${sqName(t)}, where it controls ${list(pos.attacksFrom(t).map(sqName))}.`);
    const hits = pos.attacksFrom(t).filter((s) => pos.b[s] === (P | (them << 3)));
    if (hits.length && !isCapture(m)) add('pawnBreak', `Challenges the pawn on ${list(hits.map(sqName))}.`);
    const backs = pos.attacksFrom(t).filter((s) => pos.b[s] === (P | (us << 3)) && relRank(s, us) >= 3);
    if (backs.length) add('supports', `Backs up ${my} pawn on ${list(backs.map(sqName))}.`);
    for (const [sq, before] of bishopFree) {
      if (freeSquares(pos, sq) >= before + 2) { add('opensLine', `Opens a diagonal for the ${sqName(sq)} bishop.`); break; }
    }
    if (relRank(t, us) >= 4 && !isCapture(m) && pawnGuards(pos, t, us).length && !CENTER.includes(t)) add('space', `Gains space on the ${fileOf(t) < 3 ? 'queenside' : fileOf(t) > 4 ? 'kingside' : 'center files'} with a protected pawn.`);
    const passedNow = passedPawns(pos, us);
    if (passedNow.length > passedBefore) add('passed', `Creates a passed pawn on ${list(passedNow.filter((s) => s === t).map(sqName)) || sqName(passedNow[0])}: no enemy pawn can stop it.`);
    else if (passedNow.includes(t) && !promo(m)) { const n = 7 - relRank(t, us); add('pushPassed', `Pushes the passed pawn. It is ${n} step${n > 1 ? 's' : ''} from promoting.`); }
    const foe = pos.kings[them], mine = pos.kings[us];
    if (relRank(foe, them) <= 1 && (fileOf(foe) >= 5 || fileOf(foe) <= 2) && Math.abs(fileOf(t) - fileOf(foe)) <= 1 && relRank(t, us) >= 3 && Math.abs(fileOf(mine) - fileOf(t)) > 1) add('pawnStorm', `Sends a pawn toward ${Their} castled king.`);
    const flight = us === WHITE ? 16 : -16;
    if (relRank(mine, us) === 0 && (fileOf(mine) >= 6 || fileOf(mine) <= 1) && Math.abs(fileOf(f) - fileOf(mine)) <= 1 && relRank(t, us) === 2 && f - mine !== flight * 2) add('luft', `Gives ${my} king an escape square on ${sqName(f)}.`);
  }

  // Rooks
  if ((type === R || type === Q) && fileOf(f) !== fileOf(t) && !pawnsOn(pos, us, fileOf(t)).length) {
    const open = !pawnsOn(pos, them, fileOf(t)).length;
    if (type === R) add('openFile', `Puts the rook on the ${open ? 'open' : 'half-open'} ${'abcdefgh'[fileOf(t)]}-file.`);
  }
  if (type === R) {
    const pp = passedPawns(pos, us).find((s) => fileOf(s) === fileOf(t) && relRank(s, us) > relRank(t, us) && fileOf(f) !== fileOf(t));
    if (pp !== undefined) add('rookBehind', `Places the rook behind the passed pawn on ${sqName(pp)}.`);
  }

  // Outposts, blockades
  if ((type === N || type === B) && relRank(t, us) >= 3 && relRank(t, us) <= 5 && pawnGuards(pos, t, us).length && unchaseable(pos, t, us)) add('outpost', `Settles on ${sqName(t)}, guarded by a pawn. No enemy pawn can ever chase it away.`);
  const inFront = t + (us === WHITE ? 16 : -16);
  if (type > P && !(inFront & 0x88) && pos.b[inFront] === (P | (them << 3)) && isPassed(pos, inFront, them) && relRank(inFront, them) >= 3) add('blockade', `Blocks ${Their} passed pawn on ${sqName(inFront)}.`);

  // The other king
  if (type > P && type < K && !swapped) {
    const aims = pos.attacksFrom(t).filter((s) => zone.includes(s) && !alreadyHit.has(s) && s !== pos.kings[them]);
    if (aims.length && !attackersBefore.includes(f)) add('kingAttack', `Points the ${NAME[type]} at ${list(aims.slice(0, 2).map(sqName))}, next to ${Their} king.`);
  }
  const defendAfter = kingAttackers(pos, them);
  if (defendAfter.length < defendBefore.length && type !== K && !facts.some((x) => x.id === 'attackerTrade')) add('defendKing', `Cuts down the enemy pieces aimed at ${my} king, from ${defendBefore.length} to ${defendAfter.length}.`);

  // Center and restriction
  if (type !== K && !swapped && !facts.some((x) => x.id === 'centerPawn' || x.id === 'develop') && centerControl(pos, us) > centerBefore) {
    const added = pos.attacksFrom(t).filter((s) => CENTER.includes(s) && !oldCenter.has(s)).map(sqName);
    if (added.length) add('centerGuard', `Adds a guard to ${list(added)}.`);
  }
  if (!isCapture(m) && !check) {
    const lost = theirMob - mobility(pos, them);
    if (lost >= 3) add('restrict', `Takes ${lost} safe squares away from ${Their} pieces.`);
  }
  if (type === K && phase === 'endgame' && !isCastle(m)) {
    const mid = (s) => Math.max(Math.abs(fileOf(s) - 3.5), Math.abs(rankOf(s) - 3.5));
    if (mid(t) < mid(f)) add('kingActive', 'Brings the king toward the center, where it becomes a fighting piece.');
  }
  // Left en prise on purpose?
  const loose = [...hangingAfter.keys()].filter((s) => pos.b[s] >> 3 === us && !(s === t && isCapture(m) && exchange > -80));
  if (loose.length) facts.loose = loose.map((s) => `${NAME[pos.b[s] & 7]} on ${sqName(s)}`);
  pos.unmake();
  return facts;
}

// Order for telling: urgent facts first, then whatever serves the strategy most.
const URGENT = { mate: 999, mateIn: 900, stopsMate: 800, mateThreat: 450, evade: 500, wins: 420, fork: 400, saves: 380, protects: 360, recapture: 300, queenTrade: 250, trade: 250, pawnTrade: 250, sacrifice: 250, capture: 250 };
const rankFacts = (facts, strategy) =>
  [...facts].sort((a, z) => (URGENT[z.id] ?? 0) + (strategy.weights[z.id] ?? 0) - (URGENT[a.id] ?? 0) - (strategy.weights[a.id] ?? 0));

const fitOf = (facts, strategy) => {
  const w = facts.map((x) => strategy.weights[x.id] ?? 0).sort((a, z) => z - a);
  // The main point counts in full, extras count for less.
  return w.reduce((sum, v, i) => sum + (v < 0 ? v : v / (i + 1)), 0);
};

const whyLine = (strategy, facts, them, turn, used = new Set()) => {
  if (facts.some((x) => ['mate', 'mateIn', 'evade', 'stopsMate'].includes(x.id))) return null;
  const unused = (id) => strategy.why[id].filter((x) => !used.has(x));
  const best = facts.filter((x) => strategy.why[x.id] && (strategy.weights[x.id] ?? 0) > 0 && unused(x.id).length)
    .sort((a, z) => strategy.weights[z.id] - strategy.weights[a.id])[0];
  if (!best) return null;
  const options = unused(best.id), line = options[turn % options.length];
  used.add(line);
  return { id: best.id, text: line.replace(/\{them\}(?= (has|to|needs|gets|finds|never|looks|can|is|overreached)\b)/g, SIDE[them]).replace(/\{them\}(?= (pieces|rooks|free)\b)/g, `${SIDE[them]}’s`).replace(/\{them\}/g, SIDE[them]) };
};

// ---------- opening book ----------

const parseLine = (text) => [...text.matchAll(/([^\s{}]+)(?:\s*\{([^}]*)\})?/g)].map((x) => ({ san: x[1], note: x[2] }));

function buildBook() {
  const notes = new Map(), replies = new Map();
  for (const s of STRATEGIES) {
    for (const [side, key] of [[0, 'w'], [1, 'b']]) {
      for (const [name, text] of s.book[key]) {
        const pos = new Position();
        for (const { san, note } of parseLine(text)) {
          const m = pos.fromSan(san);
          if (!m) throw new Error(`Bad book move ${san} in ${s.id} ${name}`);
          const at = pos.key();
          if (pos.turn === side) {
            if (!note) throw new Error(`Missing note for ${san} in ${s.id} ${name}`);
            const k = `${s.id}|${at}`;
            if (!notes.has(k)) notes.set(k, []);
            const entry = notes.get(k).find((e) => e.move === uci(m));
            if (entry) { if (!entry.names.includes(name)) entry.names.push(name); } else notes.get(k).push({ move: uci(m), note, names: [name] });
          } else {
            const k = `${s.id}|${key}|${at}`;
            if (!replies.has(k)) replies.set(k, []);
            replies.get(k).push(uci(m));
          }
          pos.make(m);
        }
      }
    }
  }
  return { notes, replies };
}
export const book = buildBook();

// ---------- choosing and writing ideas ----------

const lastCaptureOf = (pos) => { const u = pos.stack[pos.stack.length - 1]; return u?.captured ? to(u.m) : -1; };

function writeIdea(pos, root, strategy, best, turn, used, only) {
  const facts = root.facts, them = pos.turn ^ 1, sorted = rankFacts(facts, strategy);
  const why = whyLine(strategy, facts, them, turn, used);
  const loss = best.score - root.score;
  const does = [];
  if (root.note) does.push(root.note.note);
  const wanted = root.note ? 1 : 3;
  for (const x of sorted) {
    if (does.length >= wanted) break;
    does.push(x.text);
  }
  if (!does.length) does.push('A quiet move that keeps everything in place. It changes little, and it holds up when calculated.');
  if (facts.loose?.length && loss <= root.tolerance && !isMateScore(root.score)) does.push(`Your ${facts.loose[0]} can then be captured, which the calculation allows for.`);

  let kind = 'plan';
  const urgent = sorted.find((x) => ['mate', 'mateIn', 'stopsMate', 'mateThreat', 'wins', 'fork', 'saves', 'protects', 'evade', 'recapture'].includes(x.id));
  if (loss > root.tolerance) kind = 'costly';
  else if (!root.note && urgent && (!why || ['mate', 'mateIn', 'stopsMate', 'evade', 'saves', 'wins'].includes(urgent.id))) kind = 'tactic';
  else if (!root.note && root.fit < 18) kind = 'solid';

  let replySan = null;
  if (root.reply) {
    pos.make(root.m);
    if (pos.legal().includes(root.reply)) replySan = pos.san(root.reply);
    pos.unmake();
  }
  return {
    uci: uci(root.m), san: pos.san(root.m), from: sqName(from(root.m)), to: sqName(to(root.m)),
    kind, opening: root.note?.names.length === 1 ? root.note.names[0] : null,
    does, why: kind === 'costly' ? null : why?.text ?? null, reply: replySan,
    only, top: root === best, loss: isMateScore(best.score) || isMateScore(root.score) ? null : Math.max(0, loss),
    cost: kind === 'costly' ? costText(pos, root, best) : null,
  };
}

// Explains what goes wrong after a weaker move, using the engine's reply.
function costText(pos, root, best) {
  const them = SIDE[pos.turn ^ 1];
  if (root.score < -MATE + 500 && best.score > -MATE + 500) return `It allows ${them} a forced checkmate.`;
  if (best.score > MATE - 500 && root.score < MATE - 500) return 'It misses a forced checkmate.';
  let s = `It scores about ${pawns(best.score - root.score)} worse than the best move.`;
  if (isCapture(best.m) && see(pos, best.m) >= 150 && to(best.m) !== to(root.m)) return `${s} It passes up ${pos.san(best.m)}, which wins material.`;
  if (root.reply) {
    pos.make(root.m);
    if (pos.legal().includes(root.reply)) {
      const san = pos.san(root.reply);
      const facts = describe(pos, root.reply, { voice: them, lastCapture: lastCaptureOf(pos), score: -root.score });
      const main = facts.sort((a, z) => (URGENT[z.id] ?? 0) - (URGENT[a.id] ?? 0))[0];
      s += ` ${them}’s best answer is ${san}${main ? `, which ${main.text[0].toLowerCase()}${main.text.slice(1)}` : '.'}`;
    }
    pos.unmake();
  }
  return s;
}

const toleranceFor = (best) => 65 + Math.min(150, Math.max(0, Math.abs(best) - 300) / 4);

function prepare(pos, analysis, strategy) {
  const best = analysis.moves[0], tol = toleranceFor(best.score), lastCapture = lastCaptureOf(pos);
  const notes = book.notes.get(`${strategy.id}|${pos.key()}`) ?? [];
  for (const root of analysis.moves) {
    root.note = notes.find((n) => n.move === uci(root.m));
    root.tolerance = root.note ? Math.max(tol, 120) : tol;
    if (isMateScore(best.score)) root.tolerance = best.score > 0 ? 8 : tol;
  }
  return { best, lastCapture };
}

export function suggest(pos, analysis, strategy, count = 3) {
  if (!analysis.moves.length) return [];
  const { best, lastCapture } = prepare(pos, analysis, strategy), turn = pos.full;
  const factsFor = (root) => {
    root.facts ??= describe(pos, root.m, { lastCapture, score: root.score });
    root.fit = fitOf(root.facts, strategy) + (root.note ? 120 : 0);
    return root;
  };
  // Promoting to a lesser piece is only worth showing when it is the best move.
  const candidates = analysis.moves.filter((r) => r === best || !promo(r.m) || promo(r.m) === Q);
  const pool = candidates.filter((r) => best.score - r.score <= r.tolerance).slice(0, 24).map(factsFor);
  if (!pool.includes(best)) pool.push(factsFor(best));
  const picked = [];
  while (picked.length < count && pool.length) {
    const value = (r) => {
      let v = r.fit - (best.score - r.score) * 0.9;
      if (r.facts.some((x) => x.id === 'mate')) v += 9999;
      const main = rankFacts(r.facts, strategy)[0]?.id;
      for (const p of picked) {
        if (from(p.m) === from(r.m)) v -= 28;
        if (to(p.m) === to(r.m)) v -= 14;
        if (rankFacts(p.facts, strategy)[0]?.id === main) v -= 18;
      }
      return v;
    };
    pool.sort((a, z) => value(z) - value(a));
    picked.push(pool.shift());
  }
  // Always show the engine's favorite, even when it is off-plan.
  if (!picked.includes(best)) picked[picked.length - 1] = best;
  // In forcing positions, show a tempting alternative and why it falls short.
  for (const r of candidates) {
    if (picked.length >= Math.min(count, 2)) break;
    const close = best.score - r.score <= 350 || (best.score > MATE - 500 && r.score > 0);
    if (!picked.includes(r) && close) picked.push(factsFor(r));
  }
  const used = new Set(), only = picked.length === 1;
  return picked.map((r) => writeIdea(pos, r, strategy, best, turn, used, only));
}

// Feedback on the move the learner actually played.
export function judge(pos, analysis, strategy, m) {
  const { best, lastCapture } = prepare(pos, analysis, strategy);
  const root = analysis.moves.find((r) => r.m === m), loss = best.score - root.score;
  root.facts ??= describe(pos, m, { lastCapture, score: root.score });
  root.fit = fitOf(root.facts, strategy) + (root.note ? 120 : 0);
  const why = whyLine(strategy, root.facts, pos.turn ^ 1, pos.full);
  // Forced moves say nothing about the plan, so they count neither way (null).
  const is = (...ids) => root.facts.some((x) => ids.includes(x.id));
  const onPlan = is('mate', 'mateIn') ? true : is('evade', 'stopsMate') ? null : root.fit >= 24 && !!why;
  const facts = rankFacts(root.facts, strategy).slice(0, 2).map((x) => x.text).join(' ');
  let grade = 'good';
  if (root === best || loss <= root.tolerance) grade = 'good';
  else if (loss < 170) grade = 'loose';
  else grade = 'mistake';
  if (best.score > 600 && root.score > 500 && grade === 'mistake') grade = 'loose';
  const text = grade === 'good'
    ? [root.note?.note ?? facts, why && onPlan ? why.text : onPlan === false ? 'Sound, though it does not push your strategy forward.' : ''].filter(Boolean).join(' ')
    : `${costText(pos, root, best)} ${pos.san(best.m)} was stronger.`;
  return { grade, onPlan, san: pos.san(m), text };
}

// What the CPU's move does, told to the learner. Call before the move is made.
export function narrate(pos, m) {
  const facts = describe(pos, m, { voice: SIDE[pos.turn], lastCapture: lastCaptureOf(pos) });
  const importance = { mate: 99, mateThreat: 98, check: 60, fork: 90, threat: 80, wins: 85, sacrifice: 70, recapture: 65, pin: 50, castle: 45, queenTrade: 60, trade: 55, pawnTrade: 40, capture: 60, evade: 40, saves: 48, protects: 46, kingAttack: 42, passed: 44, pushPassed: 43, pawnBreak: 38, develop: 36, centerPawn: 36, outpost: 41, blockade: 39 };
  const top = facts.sort((a, z) => (importance[z.id] ?? 10) - (importance[a.id] ?? 10)).slice(0, 2).map((x) => x.text);
  return top.length ? top.join(' ') : 'A quiet move with no direct threat.';
}

// ---------- CPU opponent ----------

const LEVELS = {
  easy: { ms: 150, maxDepth: 2, noise: 130, margin: 350 },
  medium: { ms: 350, maxDepth: 4, noise: 45, margin: 250 },
  hard: { ms: 1100, maxDepth: 20, noise: 0, margin: 60 },
};

export function cpuMove(pos, engine, strategy, level, random = Math.random) {
  const key = pos.key(), learner = pos.turn === WHITE ? 'b' : 'w';
  // Prefer replies that keep the learner inside their strategy's openings.
  const own = book.replies.get(`${strategy.id}|${learner}|${key}`);
  const any = own ?? STRATEGIES.flatMap((s) => book.replies.get(`${s.id}|${learner}|${key}`) ?? []);
  const options = [...new Set(any)];
  if (options.length) return pos.fromUci(options[Math.floor(random() * options.length)]);
  const { ms, maxDepth, noise, margin } = LEVELS[level] ?? LEVELS.medium;
  const { moves } = engine.analyze(pos, { ms, maxDepth, margin });
  if (!noise || isMateScore(moves[0].score)) return moves[0].m;
  let pick = moves[0], top = -Infinity;
  for (const r of moves) {
    if (moves[0].score - r.score > margin * 0.9) continue;
    const v = r.score + (random() + random() - 1) * noise * 2;
    if (v > top) { top = v; pick = r; }
  }
  return pick.m;
}
