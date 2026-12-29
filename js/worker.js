// Runs the engine and coach off the main thread so the board stays smooth.
import { Position, uci } from './chess.js';
import { Engine } from './engine.js';
import { suggest, judge, narrate, cpuMove } from './coach.js';
import { byId } from './strategies.js';

const engine = new Engine();
let cache = { key: '', analysis: null };

const replay = (moves) => {
  const pos = new Position();
  for (const u of moves) pos.make(pos.fromUci(u));
  return pos;
};
const analyse = (pos, moves) => {
  const key = moves.join(' ');
  if (cache.key !== key || !cache.analysis) cache = { key, analysis: engine.analyze(pos, { ms: 900 }) };
  return cache.analysis;
};

self.onmessage = ({ data }) => {
  const { id, type, moves } = data, pos = replay(moves), strategy = byId(data.strategy);
  let out;
  if (type === 'coach') out = suggest(pos, analyse(pos, moves), strategy);
  else if (type === 'judge') out = judge(pos, analyse(pos, moves), strategy, pos.fromUci(data.move));
  else if (type === 'cpu') {
    const m = cpuMove(pos, engine, strategy, data.level);
    const san = pos.san(m), text = narrate(pos, m);
    out = { uci: uci(m), san, text };
  }
  self.postMessage({ id, out });
};
