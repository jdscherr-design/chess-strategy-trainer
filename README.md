# Chess Strategy Trainer

Pick one of five strategies, choose White or Black, and play the computer. Before each of your moves it reveals a few options one at a time and explains the reasoning. Then you play one of them, or any other legal move, and get feedback on your choice.

**Play it:** https://jdscherr-design.github.io/chess-strategy-trainer/

| Strategy | What it trains |
| --- | --- |
| Control the Center | Claiming and holding d4, e4, d5 and e5 |
| Attack the King | Bringing attackers, opening lines, pawn storms |
| Positional Squeeze | Space, outposts, restricting the other side |
| Defend and Counter | Safe king, no weaknesses, well-timed breaks |
| Simplify and Convert | Good trades, passed pawns, active king |

## How it works

Plain HTML, CSS and JavaScript. No build step, no dependencies, no server and no AI service.

- `js/chess.js`: the rules
- `js/engine.js`: evaluation and search
- `js/coach.js`: works out what a move does, scores how well it fits the strategy, writes the explanation
- `js/strategies.js`: the five strategies, their priorities, wording and annotated openings. Edit this to change what is taught.
- `js/worker.js`: runs the engine in the background
- `js/board.js`, `js/app.js`: board and screens

## Commands

Run locally, then open http://localhost:8000:

    python3 -m http.server 8000

Test:

    npm test

Publish changes (needs the GitHub CLI, signed in with `gh auth login`):

    npm run deploy -- "What changed"
