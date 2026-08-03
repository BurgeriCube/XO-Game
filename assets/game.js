/* ==========================================================================
   XO ARENA — game engine
   Pure logic, no DOM. Encodes the rules stated in "XO Arena.dc.html" § 01
   ("สมมติฐานที่ตั้งไว้"):
     · X always moves first; the room owner picks their symbol.
     · Default 30s per turn, Best of 3.
     · Running out of time forfeits the TURN, not the game.
   ========================================================================== */

(function (root) {
  'use strict';

  var LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
  ];

  var RATING = { win: 18, lose: -14, draw: 2, forfeitWin: 6 };

  /** "A1" … "C3" — column letter, row number, matching the desktop move log. */
  function label(i) {
    return 'ABC'[i % 3] + (Math.floor(i / 3) + 1);
  }

  /**
   * @returns {{winner:'X'|'O'|'draw', line:number[]|null}|null}
   */
  function judge(board) {
    for (var n = 0; n < LINES.length; n++) {
      var l = LINES[n];
      if (board[l[0]] && board[l[0]] === board[l[1]] && board[l[0]] === board[l[2]]) {
        return { winner: board[l[0]], line: l };
      }
    }
    return board.every(Boolean) ? { winner: 'draw', line: null } : null;
  }

  function freeCells(board) {
    var out = [];
    for (var i = 0; i < 9; i++) if (!board[i]) out.push(i);
    return out;
  }

  /** Index that completes a line for `mark`, or -1. */
  function completing(board, mark) {
    for (var n = 0; n < LINES.length; n++) {
      var l = LINES[n];
      var vals = [board[l[0]], board[l[1]], board[l[2]]];
      var mine = vals.filter(function (v) { return v === mark; }).length;
      var gap = vals.indexOf('');
      if (mine === 2 && gap >= 0) return l[gap];
    }
    return -1;
  }

  /**
   * Opponent AI: win → block → centre → corner → random.
   * Deliberately not a perfect minimax — a solved opponent can never be beaten,
   * and the result screens in the design assume the player wins sometimes.
   * `slip` is the chance of skipping the tactical move (0 = sharp, 1 = random).
   */
  function aiMove(board, mark, slip) {
    var mine = mark || 'O';
    var theirs = mine === 'X' ? 'O' : 'X';
    var free = freeCells(board);
    if (!free.length) return -1;

    var sloppy = Math.random() < (slip == null ? 0.12 : slip);
    if (!sloppy) {
      var win = completing(board, mine);
      if (win >= 0) return win;
      var block = completing(board, theirs);
      if (block >= 0) return block;
      if (!board[4]) return 4;
      var corners = [0, 2, 6, 8].filter(function (i) { return !board[i]; });
      if (corners.length) return corners[(Math.random() * corners.length) | 0];
    }
    return free[(Math.random() * free.length) | 0];
  }

  /**
   * Geometry of the winning stroke as fractions of the board's side, so the
   * same numbers work at any board size. The board is always square, so a
   * fraction of the width is also a fraction of the height and the diagonal
   * length stays correct after rotation.
   */
  function winLine(line) {
    if (!line) return null;
    var col = function (i) { return (i % 3) / 3 + 1 / 6; };
    var row = function (i) { return Math.floor(i / 3) / 3 + 1 / 6; };
    var x1 = col(line[0]), y1 = row(line[0]);
    var x2 = col(line[2]), y2 = row(line[2]);
    return {
      left: (x1 + x2) / 2,
      top: (y1 + y2) / 2,
      length: Math.hypot(x2 - x1, y2 - y1) + 0.145,   // overhang past the end cells
      angle: Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI
    };
  }

  function emptyBoard() { return ['', '', '', '', '', '', '', '', '']; }

  /** How many games one side must take to close out a best-of-N series. */
  function seriesTarget(best) { return Math.floor(best / 2) + 1; }

  function roomCode() {
    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I/O/0/1 — spoken aloud
    var out = '';
    for (var i = 0; i < 6; i++) out += alphabet[(Math.random() * alphabet.length) | 0];
    return out;
  }

  root.XOGame = {
    LINES: LINES,
    RATING: RATING,
    label: label,
    judge: judge,
    freeCells: freeCells,
    aiMove: aiMove,
    winLine: winLine,
    emptyBoard: emptyBoard,
    seriesTarget: seriesTarget,
    roomCode: roomCode
  };
})(typeof window !== 'undefined' ? window : globalThis);
