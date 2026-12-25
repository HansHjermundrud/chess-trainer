# Chess trainer

    npm install && npm start      # then open http://localhost:5180

- **Concept hunt**: a random concept each time. Solve the puzzle by trial and error, then pick the idea behind it.
- **Safe or blunder**: three moves, one is a real game blunder. The other two were checked with Stockfish.
- **Endgame lab**: play 12 key endings against best defence, with take-backs.
- **Your own mistakes**: finds the blunders in your rated rapid games on Lichess and lets you replay them. Results stay on your computer.
- **Second chance**: positions you missed come back after 1, 3 and 7 days.

Progress is stored in the browser (localStorage). The endgame lab sends positions (nothing else) to the
Lichess tablebase for exact answers and falls back to the local Stockfish when offline.

Rebuild the data: download https://database.lichess.org/lichess_db_puzzle.csv.zst to `raw/puzzles.csv.zst`
(about 300 MB, needs `zstd`), then `npm run data`. Tests: `npm test` (needs Google Chrome).

Sources: Lichess puzzle database (CC0), Stockfish and chessground (GPL-3.0), chess.js (BSD-2).

License: GPL-3.0-or-later (see `LICENSE`), because the app includes Stockfish and chessground. Details in `public/vendor/README.md`.
