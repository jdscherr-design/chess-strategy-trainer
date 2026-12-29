// node tests/run.mjs           runs every part side by side
// node tests/run.mjs <part>    runs one: rules, engine, facts, openings, or a strategy id
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Position, uci } from '../js/chess.js';
import { Engine, see, evaluate, isMateScore } from '../js/engine.js';
import * as coach from './coach.mjs';
import { STRATEGIES } from '../js/strategies.js';

let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${ok ? '' : extra}`); };
const eng = new Engine();
const play = (sans, fen) => { const p = new Position(fen); for (const s of sans.split(' ')) { const m = p.fromSan(s); if (!m) throw new Error(`illegal ${s} in ${sans}`); p.make(m); } return p; };

function rules() {
  // Known legal-move-tree sizes catch any mistake in the rules.
  const perft = (pos, d) => {
    if (!d) return 1;
    let n = 0;
    for (const m of pos.pseudo()) if (pos.make(m)) { n += perft(pos, d - 1); pos.unmake(); }
    return n;
  };
  for (const [fen, d, want] of [
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4, 197281],
    ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
    ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674624],
    ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422333],
    ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 4, 2103487],
  ]) {
    const pos = new Position(fen), before = `${pos.fen()}|${pos.h1}|${pos.h2}`, got = perft(pos, d);
    check(`perft ${d} = ${want}`, got === want, `got ${got}`);
    check('  board and hash restored', before === `${pos.fen()}|${pos.h1}|${pos.h2}`);
  }

  check('checkmate', play('f3 e5 g4 Qh4#').result()?.reason === 'checkmate');
  check('stalemate', new Position('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').result()?.reason === 'stalemate');
  check('threefold', play('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8').result()?.reason === 'threefold repetition');
  check('no early threefold', play('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1').result() === null);
  check('insufficient', new Position('8/8/4k3/8/8/3NK3/8/8 w - - 0 1').result()?.reason === 'insufficient material');
  {
    const p = new Position('r2qkb1r/ppp2ppp/2n5/3n4/8/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1'), q = new Position('r2qkb1r/ppp2ppp/2n5/3n4/8/5N2/PPPP1PPP/RNBQKB1R b KQkq - 0 1');
    check('evaluation is symmetric by turn', evaluate(p) - 8 === -(evaluate(q) - 8));
  }
  {
    const p = new Position('4k3/8/3p4/4p3/8/5N2/8/4K3 w - - 0 1');
    check('SEE: knight takes defended pawn', see(p, p.fromSan('Nxe5')) === 100 - 320);
    const q = new Position('4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1');
    check('SEE: free pawn', see(q, q.fromSan('Nxe5')) === 100);
  }
}

function engine() {
  {
    const p = new Position('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'), a = eng.analyze(p, { ms: 300 });
    check('finds mate in 1', p.san(a.moves[0].m) === 'Rd8#' && isMateScore(a.moves[0].score));
    const q = new Position('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1');
    check("finds scholar's mate", uci(eng.analyze(q, { ms: 300 }).moves[0].m) === 'h5f7');
    const k = new Position('2bqkbn1/2pppp2/np2N3/r3P1p1/p2N2B1/5Q2/PPPPKPP1/RNB2r2 w - - 0 1'), km = eng.analyze(k, { ms: 2500 });
    check('finds mate in 2-3', isMateScore(km.moves[0].score), k.san(km.moves[0].m) + ' ' + km.moves[0].score);
    const s = new Position(), t0 = performance.now(), r = eng.analyze(s, { ms: 1000 });
    console.log(`start: depth ${r.depth}, ${Math.round(r.nodes / (performance.now() - t0))}k nps; ${r.moves.slice(0, 6).map((x) => s.san(x.m) + ' ' + x.score).join(', ')}`);
    const mid = play('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O'), t1 = performance.now(), r2 = eng.analyze(mid, { ms: 1000 });
    console.log(`ruy: depth ${r2.depth}, ${Math.round(r2.nodes / (performance.now() - t1))}k nps; ${r2.moves.slice(0, 6).map((x) => mid.san(x.m) + ' ' + x.score).join(', ')}`);
    check('restores position after search', mid.fen().startsWith('r1bq1rk1/2p1bppp/p1np1n2/1p2p3/4P3/1BP2N2/PP1P1PPP/RNBQR1K1 w'));
  }

}

const parts = { rules, engine, facts: () => coach.facts(check, eng), openings: () => coach.openings(check, eng) };
for (const s of STRATEGIES) parts[s.id] = () => coach.games(check, eng, s);

const part = process.argv[2];
if (part) {
  parts[part]();
  process.exit(failed ? 1 : 0);
}
const queue = Object.keys(parts), broken = [];
const worker = async () => {
  for (let name; (name = queue.shift());) {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), name]);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const code = await new Promise((r) => child.on('close', r));
    console.log(`--- ${name}\n${out.trimEnd()}`);
    if (code) broken.push(name);
  }
};
await Promise.all(Array.from({ length: Math.max(2, Math.floor(availableParallelism() / 2)) }, worker));
console.log(broken.length ? `\nFAILED: ${broken.join(', ')}` : '\nall passed');
process.exit(broken.length ? 1 : 0);
