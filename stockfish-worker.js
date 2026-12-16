// stockfish-worker.js — عامل خلفي (Web Worker) للتحليل وحساب أفضل نقلة
const PIECE_VALUES = {
  p: 100,
  n: 320,
  b: 335,
  r: 500,
  q: 900,
  k: 20000
};

function isWhite(piece) {
  return piece && piece === piece.toUpperCase();
}

function evaluateBoard(board) {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const val = PIECE_VALUES[p.toLowerCase()] || 0;
      const centerBonus = (3.5 - Math.abs(3.5 - r)) * 5 + (3.5 - Math.abs(3.5 - c)) * 5;
      score += isWhite(p) ? (val + centerBonus) : -(val + centerBonus);
    }
  }
  return score;
}

function getPseudoMoves(board, r, c) {
  const p = board[r][c];
  if (!p) return [];
  const white = isWhite(p);
  const type = p.toLowerCase();
  const moves = [];

  const pushMove = (nr, nc) => {
    if (nr < 0 || nr > 7 || nc < 0 || nc > 7) return false;
    const target = board[nr][nc];
    if (!target) {
      moves.push({ from: { r, c }, to: { r: nr, c: nc } });
      return true;
    }
    if (isWhite(target) !== white) {
      moves.push({ from: { r, c }, to: { r: nr, c: nc } });
    }
    return false;
  };

  if (type === "p") {
    const dir = white ? -1 : 1;
    const startRow = white ? 6 : 1;
    if (r + dir >= 0 && r + dir <= 7 && !board[r + dir][c]) {
      moves.push({ from: { r, c }, to: { r: r + dir, c } });
      if (r === startRow && !board[r + 2 * dir][c]) {
        moves.push({ from: { r, c }, to: { r: r + 2 * dir, c } });
      }
    }
    for (const dc of [-1, 1]) {
      const nr = r + dir;
      const nc = c + dc;
      if (nr >= 0 && nr <= 7 && nc >= 0 && nc <= 7) {
        const t = board[nr][nc];
        if (t && isWhite(t) !== white) {
          moves.push({ from: { r, c }, to: { r: nr, c: nc } });
        }
      }
    }
  } else if (type === "n") {
    for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
      pushMove(r + dr, c + dc);
    }
  } else if (type === "k") {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr !== 0 || dc !== 0) pushMove(r + dr, c + dc);
      }
    }
  } else {
    const dirs = [];
    if (type === "r" || type === "q") dirs.push([-1,0],[1,0],[0,-1],[0,1]);
    if (type === "b" || type === "q") dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (pushMove(nr, nc)) {
        nr += dr;
        nc += dc;
      }
    }
  }
  return moves;
}

function applyMove(board, move) {
  const next = board.map(row => row.slice());
  let piece = next[move.from.r][move.from.c];
  if (piece === "P" && move.to.r === 0) piece = "Q";
  if (piece === "p" && move.to.r === 7) piece = "q";
  next[move.to.r][move.to.c] = piece;
  next[move.from.r][move.from.c] = "";
  return next;
}

self.onmessage = function (event) {
  const { id, board, forWhite = false, depth = 2 } = event.data || {};
  if (!board) return;

  const startTime = performance.now();
  let moves = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && isWhite(p) === forWhite) {
        moves = moves.concat(getPseudoMoves(board, r, c));
      }
    }
  }

  let bestMove = moves[0] || null;
  let bestScore = forWhite ? -Infinity : Infinity;

  for (const move of moves) {
    const nb1 = applyMove(board, move);
    let score = evaluateBoard(nb1);

    if (depth > 1) {
      let oppMoves = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = nb1[r][c];
          if (p && isWhite(p) !== forWhite) {
            oppMoves = oppMoves.concat(getPseudoMoves(nb1, r, c));
          }
        }
      }
      if (oppMoves.length) {
        let worstReply = forWhite ? Infinity : -Infinity;
        for (const reply of oppMoves.slice(0, 20)) {
          const nb2 = applyMove(nb1, reply);
          const ev2 = evaluateBoard(nb2);
          worstReply = forWhite ? Math.min(worstReply, ev2) : Math.max(worstReply, ev2);
        }
        score = worstReply;
      }
    }

    score += (Math.random() - 0.5) * 10;
    if (forWhite ? score > bestScore : score < bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  const elapsedMs = Math.round(performance.now() - startTime);
  self.postMessage({
    id,
    evalCp: Math.round(bestScore),
    evalPawn: (bestScore / 100).toFixed(2),
    bestMove,
    elapsedMs
  });
};
