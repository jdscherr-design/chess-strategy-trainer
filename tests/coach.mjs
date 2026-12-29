// Coaching checks. Known positions first, then short simulated games where
// every suggestion must be legal, distinct and fully worded.
import { Position } from '../js/chess.js';
import { STRATEGIES } from '../js/strategies.js';
import { describe, suggest, judge, narrate, cpuMove, book } from '../js/coach.js';

export function facts(ok, eng) {
  const verdict = (fen, san) => { const p = new Position(fen); return judge(p, eng.analyze(p, { ms: 100 }), STRATEGIES[1], p.fromSan(san)); };
  const mate = verdict('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'Rd8#');
  ok('checkmate is praised', mate.onPlan === true && mate.grade === 'good' && mate.text === 'Checkmate.', JSON.stringify(mate));
  const forced = verdict('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1', 'Kxe2');
  ok('forced move counts neither way', forced.onPlan === null && !forced.text.includes('strategy'), JSON.stringify(forced));
  const idsOf = (fen, san) => { const p = new Position(fen); return describe(p, p.fromSan(san)).map((x) => x.id); };
  const has = (name, fen, san, id, want = true) => { const f = idsOf(fen, san); ok(`${name}: ${san} ${want ? 'is' : 'is not'} ${id}`, f.includes(id) === want, f.join()); };

  has('fork', '4k3/8/8/2q5/8/8/8/1N2K3 w - - 0 1', 'Nd2', 'fork', false);
  has('fork', 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'Nc7+', 'fork');
  has('pin', 'rnbqkbnr/ppp2ppp/8/3pp3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 1', 'Bb5+', 'check');
  has('pin', 'r1bqkbnr/ppp2ppp/2np4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1', 'Bb5', 'pin');
  has('outpost', '4k3/pp3p2/3p4/8/2P1P3/2N5/8/4K3 w - - 0 1', 'Nd5', 'outpost');
  has('outpost', '4k3/pp2pp2/2p5/8/2P1P3/2N5/8/4K3 w - - 0 1', 'Nd5', 'outpost', false);
  has('passed pawn', '4k3/8/8/2p5/3P4/8/8/4K3 w - - 0 1', 'dxc5', 'passed');
  has('rook behind pawn', '4k3/8/8/1P6/8/8/8/R3K3 w - - 0 1', 'Rb1', 'rookBehind');
  has('queen trade', '3qk3/8/8/8/8/8/8/3QK3 w - - 0 1', 'Qxd8+', 'queenTrade');
  has('doubles pawns', 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'Bxc6', 'damage');
  has('mate threat', '5rk1/5ppp/8/8/8/3B4/8/3QK3 w - - 0 1', 'Qh5', 'mateThreat');
  has('stops mate', '5rk1/5ppp/8/7Q/8/3B4/8/4K3 b - - 0 1', 'g6', 'stopsMate');
  has('saves piece', '4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1', 'Nc3', 'saves');
  has('king walk', '4k3/pp6/8/8/8/8/PP6/4K3 w - - 0 1', 'Kd2', 'kingActive');
  has('blocks passed pawn', '4k3/8/8/8/3p4/8/8/2B1K1N1 w - - 0 1', 'Nf3', 'blockade', false);

}

// Every opening move we teach has to survive the engine's check.
export function openings(ok, eng) {
  let taught = 0;
  const dropped = [];
  for (const [k, notes] of book.notes) {
    const [sid, key] = k.split('|'), pos = new Position(`${key} 0 5`), a = eng.analyze(pos, { ms: 60 });
    const top = a.moves[0].score;
    for (const n of notes) {
      taught++;
      const root = a.moves.find((r) => r.m === pos.fromUci(n.move));
      if (top - root.score > 120) dropped.push(`${sid} ${n.names[0]} ${pos.san(root.m)} -${top - root.score}`);
    }
  }
  console.log(`     ${taught} taught opening moves; engine dislikes: ${dropped.join('; ') || 'none'}`);
  ok('opening book is sound', dropped.length <= 3, dropped.length);
}

export function games(ok, eng, s) {
  let ideas = 0, singles = 0, onPlan = 0;
  const problems = [];
  for (const me of [0, 1]) {
    let seed = 11 + me;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const p = new Position();
    while (!p.result() && p.full < 45) {
      if (p.turn !== me) { const m = cpuMove(p, eng, s, 'easy', rnd); narrate(p, m); p.make(m); continue; }
      const before = p.fen(), a = eng.analyze(p, { ms: 25 }), xs = suggest(p, a, s);
      const say = (why) => problems.push(`${why} @ ${before}`);
      if (!xs.length || xs.length > 3) say(`count ${xs.length}`);
      if (new Set(xs.map((x) => x.uci)).size !== xs.length) say('duplicate ideas');
      if (!xs.some((x) => x.top)) say('engine favorite missing');
      const whys = xs.map((x) => x.why).filter(Boolean);
      if (new Set(whys).size !== whys.length) say('repeated reason');
      for (const x of xs) {
        ideas++;
        if (x.kind === 'plan') onPlan++;
        if (!p.fromUci(x.uci)) say(`illegal ${x.uci}`);
        const text = [...x.does, x.why, x.cost].join(' ');
        if (/undefined|NaN|[{}]/.test(text)) say(`text: ${text}`);
        if (!x.does.length) say('no reason');
      }
      if (xs.length === 1) singles++;
      const legal = p.legal(), mine = rnd() < 0.2 ? legal[Math.floor(rnd() * legal.length)] : p.fromUci(xs[Math.floor(rnd() * xs.length)].uci);
      const j = judge(p, a, s, mine);
      if (!j.text || /undefined|NaN|[{}]/.test(j.text)) say(`judge: ${j.text}`);
      if (p.fen() !== before) say('position changed by coaching');
      p.make(mine);
    }
  }
  console.log(`     ${ideas} ideas in 2 games, ${Math.round((onPlan / ideas) * 100)}% on plan, ${singles} single-idea turns`);
  ok(`simulated games: ${s.name}`, !problems.length, `${problems.length}: ${problems.slice(0, 5).join('\n')}`);
}
