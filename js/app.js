// Screens and game flow.
import { Position, uci, from, to, promo } from './chess.js';
import { STRATEGIES, byId } from './strategies.js';
import { phaseOf, tracker } from './coach.js';
import { Board, diagram, pieceSvg } from './board.js';

const app = document.getElementById('app'), live = document.getElementById('live');
const SIDE = ['White', 'Black'], SAVE = 'chess-strategy-trainer';
const LEVELS = [['easy', 'Relaxed', 'Misses things and leaves chances'], ['medium', 'Club', 'Solid, with some slips'], ['hard', 'Tough', 'Plays the best move it can find']];
const KINDS = { plan: 'On plan', solid: 'Solid, off plan', tactic: 'Tactical', costly: 'Tempting, but weaker' };
const GRADES = { good: 'Good move', loose: 'Playable, not ideal', mistake: 'Costly move' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const el = (sel, root = app) => root.querySelector(sel);

const store = {
  get() { try { return JSON.parse(localStorage.getItem(SAVE)); } catch { return null; } },
  set(v) { try { if (v) localStorage.setItem(SAVE, JSON.stringify(v)); else localStorage.removeItem(SAVE); } catch { /* private mode: play on without saving */ } },
};

// ---------- engine worker ----------

let worker, nextId = 1;
const waiting = new Map();
function ask(msg) {
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { waiting.get(data.id)?.resolve(data.out); waiting.delete(data.id); };
    worker.onerror = (e) => { for (const w of waiting.values()) w.reject(e); waiting.clear(); worker = null; };
  }
  return new Promise((resolve, reject) => { const id = nextId++; waiting.set(id, { resolve, reject }); worker.postMessage({ id, ...msg }); });
}

// ---------- home ----------

function home() {
  const saved = store.get(), s = saved && !saved.over && byId(saved.strategy);
  document.title = 'Chess Strategy Trainer';
  app.className = 'home';
  app.style.removeProperty('--accent');
  app.innerHTML = `
    <header class="intro">
      <h1>Pick a strategy. Learn it by playing it.</h1>
      <p>You play the computer. Before each of your moves it shows you a few options, one at a time, and explains the thinking behind them. Then you decide.</p>
      ${s ? `<a class="resume" href="#/play" style="--accent:${s.accent}"><b>Continue your game</b><span>${esc(s.name)}, playing ${SIDE[saved.side]}, move ${Math.floor(saved.moves.length / 2) + 1}</span></a>` : ''}
    </header>
    <nav class="cards" aria-label="Strategies">${STRATEGIES.map((x) => `
      <a class="card" href="#/${x.id}" style="--accent:${x.accent}">
        ${diagram(x.diagram, x.diagram.fen.includes(' b '))}
        <h2>${esc(x.name)}</h2>
        <p>${esc(x.blurb)}</p>
      </a>`).join('')}
    </nav>`;
}

// ---------- choose a side ----------

function setup(s) {
  document.title = `${s.name} · Chess Strategy Trainer`;
  app.className = 'setup';
  app.style.setProperty('--accent', s.accent);
  let level = store.get()?.level ?? 'easy';
  const openings = (k) => [...new Set(s.book[k].map(([n]) => n))].slice(0, 3).join(', ');
  app.innerHTML = `
    <a class="back" href="#/">All strategies</a>
    <div class="setup-grid">
      <div>${diagram(s.diagram, s.diagram.fen.includes(' b '))}</div>
      <div>
        <h1>${esc(s.name)}</h1>
        <p class="lead">${esc(s.blurb)}</p>
        <dl class="phases">
          <dt>Opening</dt><dd>${esc(s.plan.opening)}</dd>
          <dt>Middlegame</dt><dd>${esc(s.plan.middlegame)}</dd>
          <dt>Endgame</dt><dd>${esc(s.plan.endgame)}</dd>
        </dl>
        <fieldset class="levels"><legend>Computer strength</legend>
          ${LEVELS.map(([id, n, d]) => `<label><input type="radio" name="level" value="${id}" ${id === level ? 'checked' : ''}><span><b>${n}</b><small>${d}</small></span></label>`).join('')}
        </fieldset>
        <h2>Choose your color to start</h2>
        <div class="sides">${[0, 1].map((c) => `
          <button type="button" data-side="${c}">${pieceSvg(6 | (c << 3))}<span><b>Play ${SIDE[c]}</b><small>${esc(openings(c ? 'b' : 'w'))}</small></span></button>`).join('')}
        </div>
      </div>
    </div>`;
  app.querySelectorAll('[name=level]').forEach((r) => r.addEventListener('change', () => { level = r.value; }));
  app.querySelectorAll('[data-side]').forEach((b) => b.addEventListener('click', () => {
    store.set({ strategy: s.id, side: +b.dataset.side, level, moves: [], log: [] });
    location.hash = '#/play';
  }));
}

// ---------- game ----------

let game = null;

class Game {
  constructor(saved) {
    Object.assign(this, saved);
    this.s = byId(saved.strategy);
    this.pos = new Position();
    this.sans = [];
    this.ideas = [];
    this.shown = 0;
    this.focus = 0;
    this.seen = new Map(); // ideas already worked out, by move list
    this.run = 0;
    for (const u of this.moves) {
      const m = this.pos.fromUci(u);
      if (!m) throw new Error('saved game is damaged');
      this.sans.push(this.pos.san(m));
      this.pos.make(m);
    }
    this.screen();
    this.board.show(this.pos);
    this.next();
  }

  get myTurn() { return this.pos.turn === this.side; }
  save() { const { strategy, side, level, moves, log } = this; store.set({ strategy, side, level, moves, log, over: !!this.result }); }
  stop() { this.run++; removeEventListener('keydown', this.onKey); }

  screen() {
    document.title = `${this.s.name} · Chess Strategy Trainer`;
    app.className = 'play';
    app.style.setProperty('--accent', this.s.accent);
    app.innerHTML = `
      <section class="table">
        <div class="board"></div>
        <div class="under">
          <button type="button" data-do="back">Take back</button>
          <button type="button" data-do="flip">Flip board</button>
          <a href="#/">Leave game</a>
        </div>
      </section>
      <section class="coach" aria-label="Coach">
        <header><h1>${esc(this.s.name)}</h1><p class="goal"></p><div class="track"></div></header>
        <div class="talk"></div>
        <div class="turn"></div>
        <details class="moves" ${matchMedia('(min-width: 900px)').matches ? 'open' : ''}><summary>Moves</summary><ol></ol></details>
      </section>
      <dialog class="promo" aria-label="Promote to"></dialog>`;
    this.board = new Board(el('.board'), { flipped: this.side === 1, onMove: (a, b) => this.tryMove(a, b), onBlocked: () => this.blocked() });
    el('[data-do=back]').onclick = () => this.takeBack();
    el('[data-do=flip]').onclick = () => { this.board.flipped = !this.board.flipped; this.board.build(); this.board.show(this.pos); this.drawArrows(); };
    el('.turn').addEventListener('click', (e) => this.click(e));
    el('.turn').addEventListener('pointerover', (e) => this.point(e));
    el('.turn').addEventListener('focusin', (e) => this.point(e));
    el('.talk').addEventListener('click', (e) => { if (e.target.closest('[data-do=back]')) this.takeBack(); });
    this.onKey = (e) => {
      if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && this.phase === 'reveal') this.reveal(1);
    };
    addEventListener('keydown', this.onKey);
  }

  // Decide what happens now: game over, the learner's turn, or the CPU's.
  next() {
    this.status();
    this.result = this.pos.result();
    if (this.result) return this.finish();
    return this.myTurn ? this.coach() : this.cpu();
  }

  async coach() {
    const run = ++this.run, key = this.moves.join(' '), cached = this.seen.get(key);
    this.ideas = cached ?? [];
    this.board.lock(true);
    this.board.arrows([]);
    if (!cached) {
      this.phase = 'thinking';
      this.turn();
      try { this.ideas = await ask({ type: 'coach', moves: this.moves, strategy: this.strategy }); } catch { if (run === this.run) this.broken(); return; }
      if (run !== this.run) return;
      this.seen.set(key, this.ideas);
    }
    this.phase = 'reveal';
    this.shown = 0;
    this.reveal(cached ? this.ideas.length : 1);
  }

  reveal(n) {
    this.shown = Math.min(this.ideas.length, this.shown + n);
    this.focus = this.shown - 1;
    if (this.shown === this.ideas.length) { this.phase = 'choose'; this.board.lock(false); }
    this.turn();
    this.drawArrows();
    const x = this.ideas[this.focus];
    live.textContent = `Idea ${this.shown} of ${this.ideas.length}: ${x.san}. ${x.does.join(' ')} ${x.why ?? ''}`;
    if (this.shown > 1) el('.turn').querySelectorAll('.idea')[this.focus]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  drawArrows() {
    if (this.phase !== 'reveal' && this.phase !== 'choose') return this.board.arrows([]);
    const items = this.ideas.slice(0, this.shown).map((x, i) => ({ from: x.from, to: x.to, label: i + 1, on: i === this.focus }));
    this.board.arrows(items.sort((a, b) => a.on - b.on)); // the active arrow goes on top
  }

  point(e) {
    const c = e.target.closest('.idea');
    if (!c || +c.dataset.i === this.focus) return;
    this.focus = +c.dataset.i;
    el('.turn').querySelectorAll('.idea').forEach((x, i) => x.classList.toggle('on', i === this.focus));
    this.drawArrows();
  }

  click(e) {
    const b = e.target.closest('button'), c = e.target.closest('.idea');
    if (b?.dataset.do === 'next') this.reveal(1);
    else if (b?.dataset.do === 'all') this.reveal(9);
    else if (b?.dataset.play) this.play(this.pos.fromUci(b.dataset.play));
    else if (b?.dataset.do === 'again') { store.set({ strategy: this.strategy, side: this.side, level: this.level, moves: [], log: [] }); route(); }
    else if (b?.dataset.do === 'retry') this.next();
    else if (c) this.point(e);
  }

  blocked() {
    if (this.phase !== 'reveal') return;
    const n = el('[data-do=next]');
    n?.classList.remove('nudge'); void n?.offsetWidth; n?.classList.add('nudge');
    live.textContent = 'See the remaining ideas first, or skip them.';
  }

  async tryMove(a, b) {
    const options = this.pos.legal().filter((m) => from(m) === a && to(m) === b);
    if (options.length < 2) return this.play(options[0]);
    const d = el('.promo');
    d.innerHTML = [5, 4, 3, 2].map((t) => `<button type="button" value="${t}" aria-label="${['', '', 'Knight', 'Bishop', 'Rook', 'Queen'][t]}">${pieceSvg(t | (this.side << 3))}</button>`).join('');
    d.returnValue = '';
    d.onclick = (e) => { const x = e.target.closest('button'); d.close(x ? x.value : ''); };
    d.onclose = () => { if (d.returnValue) this.play(options.find((m) => promo(m) === +d.returnValue)); };
    d.showModal();
    return undefined;
  }

  async play(m) {
    if (!m || this.phase !== 'choose') return;
    const before = [...this.moves], u = uci(m), idea = this.ideas.findIndex((x) => x.uci === u);
    this.phase = 'cpu';
    this.push(m);
    const entry = { ply: before.length, san: this.sans.at(-1), idea: idea + 1 };
    this.log.push(entry);
    const verdict = ask({ type: 'judge', moves: before, move: u, strategy: this.strategy }); // queued ahead of the CPU's turn
    this.next();
    try { Object.assign(entry, await verdict); } catch { return; }
    if (this !== game || !this.log.includes(entry)) return;
    this.save();
    this.talk();
    if (this.result) this.turn();
  }

  push(m) {
    this.sans.push(this.pos.san(m));
    this.moves.push(uci(m));
    this.pos.make(m);
    this.board.lock(true);
    this.board.arrows([]);
    this.board.show(this.pos, m);
    this.save();
    this.list();
  }

  async cpu() {
    const run = ++this.run, start = performance.now();
    this.phase = 'cpu';
    this.board.lock(true);
    this.turn();
    let r;
    try { r = await ask({ type: 'cpu', moves: this.moves, strategy: this.strategy, level: this.level }); } catch { if (run === this.run) this.broken(); return; }
    await new Promise((ok) => setTimeout(ok, Math.max(0, 650 - (performance.now() - start))));
    if (run !== this.run) return;
    const m = this.pos.fromUci(r.uci);
    this.log.push({ ply: this.moves.length, cpu: true, san: r.san, text: r.text });
    this.push(m);
    this.talk();
    live.textContent = `${SIDE[this.side ^ 1]} played ${r.san}. ${r.text}`;
    this.next();
  }

  // Undo back to the learner's previous decision.
  takeBack() {
    const mine = this.moves.map((_, i) => i).filter((i) => i % 2 === this.side);
    if (!mine.length) return;
    const ply = mine.at(-1);
    this.run++;
    while (this.moves.length > ply) { this.moves.pop(); this.sans.pop(); this.pos.unmake(); }
    this.log = this.log.filter((x) => x.ply < ply);
    this.board.show(this.pos);
    this.save();
    this.list();
    this.next();
  }

  broken() {
    this.phase = 'error';
    el('.turn').innerHTML = '<p>The chess engine stopped. Your game is saved.</p><button type="button" class="main" data-do="retry">Try again</button>';
  }

  finish() {
    this.phase = 'over';
    this.save();
    this.board.lock(true);
    this.board.arrows([]);
    this.turn();
  }

  // --- panel ---

  status() {
    const phase = phaseOf(this.pos), t = tracker(this.pos, this.s.tracker, this.side);
    el('.goal').innerHTML = `<b>${phase[0].toUpperCase() + phase.slice(1)}.</b> ${esc(this.s.plan[phase])}`;
    const total = t.me + t.them || 1;
    el('.track').innerHTML = `<span>${esc(t.label)}</span><span class="nums">You ${t.me} · ${SIDE[this.side ^ 1]} ${t.them}</span><i style="--p:${Math.round((t.me / total) * 100)}%"></i>`;
    this.talk();
    this.list();
  }

  talk() {
    const mine = this.log.findLast((x) => !x.cpu), theirs = this.log.findLast((x) => x.cpu), box = el('.talk');
    const recent = (x) => x && x.ply >= this.moves.length - 2;
    let out = '';
    if (recent(mine)) out += `<div class="say ${mine.grade ?? ''}"><b>You played ${esc(mine.san)}</b>${mine.grade ? `<em>${GRADES[mine.grade]}</em><p>${esc(mine.text)}</p>${mine.grade === 'mistake' && !this.result ? '<button type="button" data-do="back">Take it back and try again</button>' : ''}` : ''}</div>`;
    if (recent(theirs) && theirs.ply > (mine?.ply ?? -1)) out += `<div class="say cpu"><b>${SIDE[this.side ^ 1]} played ${esc(theirs.san)}</b><p>${esc(theirs.text)}</p></div>`;
    box.innerHTML = out;
    el('[data-do=back]').disabled = !this.moves.some((_, i) => i % 2 === this.side);
  }

  turn() {
    const box = el('.turn'), n = this.ideas.length;
    if (this.phase === 'thinking') { box.innerHTML = '<p class="wait">Looking for ideas that fit your strategy</p>'; return; }
    if (this.phase === 'cpu') { box.innerHTML = `<p class="wait">${SIDE[this.side ^ 1]} is thinking</p>`; return; }
    if (this.phase === 'over') { box.innerHTML = this.summary(); return; }
    const cards = this.ideas.slice(0, this.shown).map((x, i) => `
      <article class="idea ${x.kind} ${i === this.focus ? 'on' : ''}" data-i="${i}">
        <header><span class="num">${i + 1}</span><h3>${esc(x.san)}</h3><span class="kind">${x.only && x.kind !== 'costly' ? 'Only good move' : KINDS[x.kind]}</span></header>
        ${x.opening ? `<p class="opening">${esc(x.opening)}</p>` : ''}
        <p>${esc(x.does.join(' '))}</p>
        ${x.why ? `<p class="why">${esc(x.why)}</p>` : ''}
        ${x.cost ? `<p class="cost">${esc(x.cost)}</p>` : ''}
        <footer><small>${[x.top ? 'Engine’s first choice' : '', x.reply && !x.cost ? `Likely reply: ${esc(x.reply)}` : ''].filter(Boolean).join(' · ')}</small>
        ${this.phase === 'choose' ? `<button type="button" data-play="${x.uci}">Play ${esc(x.san)}</button>` : ''}</footer>
      </article>`).join('');
    box.innerHTML = `<h2>${this.phase === 'choose' ? 'Your move' : 'Ideas for this move'}</h2>${
      this.phase === 'choose' ? `<p class="hint">Play ${n > 1 ? 'one of these' : 'this'}, or move any piece on the board.</p>` : ''}${cards}${
      this.phase === 'reveal' ? `<div class="more"><button type="button" class="main" data-do="next">Show idea ${this.shown + 1} of ${n}</button><button type="button" class="quiet" data-do="all">Skip to my move</button></div>` : ''}`;
  }

  summary() {
    const mine = this.log.filter((x) => !x.cpu && x.grade), free = mine.filter((x) => x.onPlan !== null), plan = free.filter((x) => x.onPlan).length, r = this.result;
    const bad = mine.filter((x) => x.grade === 'mistake');
    const title = r.winner === null ? `Draw by ${r.reason}` : r.winner === this.side ? 'You won by checkmate' : `${SIDE[r.winner]} won by checkmate`;
    return `<div class="over"><h2>${title}</h2>
      <p>${free.length ? `${plan} of the ${free.length} moves where you had a real choice served the strategy.` : ''}${bad.length ? ` ${bad.length === 1 ? 'One move was' : `${bad.length} moves were`} costly:` : mine.length ? ' None of them were costly.' : ''}</p>
      ${bad.length ? `<ul>${bad.slice(0, 5).map((x) => `<li><b>${Math.floor(x.ply / 2) + 1}${x.ply % 2 ? '...' : '.'} ${esc(x.san)}</b> ${esc(x.text)}</li>`).join('')}</ul>` : ''}
      <div class="more"><button type="button" class="main" data-do="again">Play this again</button><a href="#/">Choose another strategy</a></div></div>`;
  }

  list() {
    const ol = el('.moves ol');
    let out = '';
    for (let i = 0; i < this.sans.length; i += 2) out += `<li><span>${esc(this.sans[i])}</span><span>${esc(this.sans[i + 1] ?? '')}</span></li>`;
    ol.innerHTML = out;
    el('.moves').hidden = !out;
    ol.scrollTop = ol.scrollHeight;
  }
}

// ---------- routing ----------

function route() {
  game?.stop();
  game = null;
  const id = location.hash.replace(/^#\/?/, ''), s = byId(id);
  scrollTo(0, 0);
  if (id === 'play') {
    const saved = store.get();
    if (saved) {
      try { game = new Game(saved); return; } catch (e) { console.error(e); store.set(null); }
    }
    location.replace('#/');
    return;
  }
  if (s) setup(s); else home();
}
addEventListener('hashchange', route);
route();
