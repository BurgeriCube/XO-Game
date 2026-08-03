/* ==========================================================================
   XO ARENA — application
   Wires the screen renderer to real state: routing, the game loop, the
   simulated opponent, persistence and the desktop (§ 03) layout.

   No backend. The opponent, matchmaking and room lookup are simulated
   locally — every seam where a socket would go is marked SIMULATED.
   ========================================================================== */

(function () {
  'use strict';

  var G = window.XOGame;
  var S = window.XOScreens;
  var N = window.XONet;

  var STORE_KEY = 'xo-arena/v1';
  var THEME_KEY = 'xo-arena/theme';

  /** True once Supabase is configured AND the player is signed in. */
  function online() { return N.enabled && !!N.user && state.mode === 'online'; }

  /* ---- demo room codes -------------------------------------------------- */
  var DEMO_FULL = 'FULL01';      // always answers "ห้องเต็มแล้ว"
  var DEMO_MISS = 'NOPE00';      // always answers "ไม่พบห้องนี้"

  /* ======================================================================
     State
     ====================================================================== */

  var state = {
    nav: 'splash',
    clock: '',
    live: true,
    theme: 'dark',

    // account
    name: '', email: '', avatar: 0, sym: 'X',
    stats: { w: 0, l: 0, d: 0, rating: 1240 },
    history: [],

    // auth
    emailState: 'idle', otp: '', otpError: false, otpTriesLeft: 3, resendIn: 0, expectedOtp: '',

    // rooms
    roomCode: '', code: '', joinError: '', opponentJoined: false,
    turnTime: 30, best: 3,

    // match
    board: G.emptyBoard(), drawn: {}, turn: 'X', winner: null, line: null,
    thinking: false, timedOut: false, tick: 30,
    me: 0, opp: 0, series: [], seriesOver: false, resultReason: null,
    moves: [], startedAt: 0,
    rematch: 'idle', rematchIn: 9,
    react: null, disconnect: false, disconnectIn: 24, reconnect: false,
    oppName: 'KittyMaster', oppRating: 1198,

    // misc
    searchFor: 0, tab: 'week', lbEmpty: false, online: '1,248',
    toasts: [],

    // online play — `mode` is 'online' against a real opponent, 'ai' otherwise
    mode: 'ai', roomId: null, gameId: null, deadline: null,
    ranks: null, offerAi: false
  };

  var unwatch = null;      // tears down the realtime subscription
  var forfeitAt = 0;       // when the opponent's grace period runs out

  var timers = {};
  var toastId = 0;

  /* ======================================================================
     Persistence
     ====================================================================== */

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      ['name', 'email', 'avatar', 'sym', 'turnTime', 'best'].forEach(function (k) {
        if (d[k] !== undefined) state[k] = d[k];
      });
      if (d.stats) state.stats = d.stats;
      if (d.history) state.history = d.history;
      if (d.name) state.nav = 'lobby';
    } catch (e) { /* first run, or storage disabled */ }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        name: state.name, email: state.email, avatar: state.avatar, sym: state.sym,
        turnTime: state.turnTime, best: state.best,
        stats: state.stats, history: state.history
      }));
    } catch (e) { /* storage disabled — session-only play still works */ }
  }

  /* ======================================================================
     Theme
     ====================================================================== */

  function initTheme() {
    // Dark-first by design; light is an opt-in variant, not an OS default.
    var saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
    setTheme(saved === 'light' ? 'light' : 'dark');
  }

  function setTheme(t) {
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#F4F5F8' : '#0A0E1B');
    try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
  }

  /* ======================================================================
     Render
     ====================================================================== */

  var stageEl, deskEl;

  function useDesktop() {
    return state.nav === 'game' &&
      window.matchMedia('(min-width:1080px) and (min-height:640px)').matches;
  }

  var lastNav = null;

  function render() {
    document.body.classList.toggle('is-desktop-game', useDesktop());
    document.body.classList.toggle('is-splash', state.nav === 'splash');
    var host = useDesktop() ? deskEl : stageEl;
    var entering = state.nav !== lastNav;
    lastNav = state.nav;

    host.classList.toggle('is-entering', entering);
    host.innerHTML = useDesktop() ? renderDesk() : S.render(state);
    paintToasts();
    // Everything currently on the board has now been animated once.
    for (var i = 0; i < 9; i++) if (state.board[i]) state.drawn[i] = true;
  }

  /* ---- § 03 Desktop layout ---------------------------------------------- */

  function renderDesk() {
    var mySym = state.sym || 'X';
    var oppSym = mySym === 'X' ? 'O' : 'X';
    var esc = S.esc;

    function bigBar(who) {
      var mine = who === 'me';
      var sym = mine ? mySym : oppSym;
      var active = !state.winner && state.turn === sym;
      var color = sym === 'X' ? 'var(--x)' : 'var(--o)';
      var progress = state.turnTime ? Math.max(0, state.tick) / state.turnTime : 1;
      var status = mine
        ? (active ? 'ตาคุณ · เหลือ ' + S.clockText(state.tick) : 'รอตา · เรต ' + state.stats.rating)
        : (state.thinking ? 'กำลังคิด…' : (active ? 'กำลังเดิน · เหลือ ' + S.clockText(state.tick) : 'รอตา · เรต ' + state.oppRating));

      return '<div class="playerbar ' + (active ? (sym === 'X' ? 'is-active-x' : 'is-active-o') : '') + '">' +
        '<div class="playerbar__row">' +
          '<div class="playerbar__avatar">' +
            S.timerRing(72, 4, color, active && state.turnTime ? progress : 0, !active) +
            (mine
              ? S.avatar(state.avatar, '', (state.name || 'N')[0].toUpperCase())
              : '<div class="avatar avatar--o">K</div>') +
          '</div>' +
          '<div><div class="playerbar__name"><span>' + esc(mine ? state.name : state.oppName) + '</span>' +
            '<span class="badge badge--' + sym.toLowerCase() + '">' + sym + '</span></div>' +
            '<div class="playerbar__status th" style="color:' + (active ? color : 'var(--text-dim)') + '">' +
              esc(status) + '</div></div>' +
        '</div>' +
        '<div class="playerbar__wins"><b style="color:' + color + '">' + (mine ? state.me : state.opp) + '</b>' +
          '<span class="th">เกมที่ชนะ</span></div></div>';
    }

    var log = state.moves.length
      ? '<div class="movelog">' + state.moves.slice(-8).map(function (m) {
          return '<div class="movelog__row"><i>' + m.n + '</i><b class="' + m.sym + '">' + m.sym + '</b>' +
            '<b>' + m.cell + '</b><time>' + S.clockText(m.at) + '</time></div>';
        }).join('') + '</div>'
      : '<div class="movelog__empty th">ยังไม่มีการเดินในเกมนี้</div>';

    return '<div class="desk__head">' +
        '<span class="wordmark">XO <em>ARENA</em></span>' +
        '<span class="desk__sep"></span>' +
        '<span class="desk__label th">ห้อง</span>' +
        '<span class="desk__code">' + esc(state.roomCode || 'QUICK') + '</span>' +
        '<span class="desk__rules th">Best of ' + state.best + ' · ' +
          (state.turnTime ? state.turnTime + ' วิ/ตา' : 'ไม่จำกัดเวลา') + '</span>' +
        '<button class="btn btn--danger btn--sm th" style="height:38px" data-act="go:lobby">ออกจากเกม</button>' +
      '</div>' +
      '<div class="desk__body">' +
        '<div class="desk__col">' + bigBar('me') +
          '<div class="desk__panel"><h3 class="th">ปฏิกิริยา</h3>' +
            '<div class="emoji-row">' + S.EMOJIS.map(function (e) {
              return '<button data-act="react:' + e + '" aria-label="ส่งอิโมจิ ' + e + '">' + e + '</button>';
            }).join('') + '</div></div>' +
          '<button class="btn btn--danger btn--push th" data-act="surrender">ยอมแพ้</button>' +
        '</div>' +
        '<div class="desk__center">' + S.turnBar(state) +
          '<div class="board-wrap' + (state.winner ? ' is-blurred' : '') + '">' +
            '<div class="board">' + S.boardCells(state) + '</div>' +
            S.winLineHtml(state) +
          '</div>' +
          '<div class="desk__hint th">เซลล์ที่ hover จะแสดง ghost mark สีจางของสัญลักษณ์คุณ</div>' +
        '</div>' +
        '<div class="desk__col">' + bigBar('opp') +
          '<div class="desk__panel" style="flex:1"><h3 class="th">ประวัติการเดิน</h3>' + log + '</div>' +
        '</div>' +
      '</div>' +
      (state.react ? '<div class="reaction" style="bottom:120px">' + esc(state.react) + '</div>' : '') +
      (state.winner ? deskResult() : '');
  }

  function deskResult() {
    // Reuse the phone result card, centred over the desktop board.
    var html = S.render(state);
    var tmp = document.createElement('div');
    tmp.innerHTML = html;
    var overlay = tmp.querySelector('.modal-host');
    if (!overlay) return '';
    overlay.querySelector('.modal').style.maxWidth = '420px';
    return overlay.outerHTML;
  }

  /* ---- toasts ----------------------------------------------------------- */

  function paintToasts() {
    var host = document.querySelector('[data-toasts]') ||
      (useDesktop() ? deskEl.appendChild(Object.assign(document.createElement('div'), { className: 'toast-host' })) : null);
    if (!host) return;
    host.setAttribute('data-toasts', '');
    host.innerHTML = state.toasts.map(function (t) {
      var icon = t.kind === 'warn'
        ? '<span class="spinner spinner--sm spinner--amber"></span>'
        : '<span class="toast__dot" style="background:' +
          (t.kind === 'error' ? 'var(--lose)' : 'var(--win)') + '"></span>';
      return '<div class="toast toast--' + t.kind + '">' + icon +
        '<span class="th">' + S.esc(t.text) + '</span></div>';
    }).join('');
  }

  function toast(kind, text, ms) {
    var id = ++toastId;
    state.toasts.push({ id: id, kind: kind, text: text });
    paintToasts();
    setTimeout(function () {
      state.toasts = state.toasts.filter(function (t) { return t.id !== id; });
      paintToasts();
    }, ms || 2600);
  }

  /* ======================================================================
     Navigation
     ====================================================================== */

  function go(nav) {
    clearTimeout(timers.match);
    clearTimeout(timers.ai);
    clearTimeout(timers.rematch);
    clearTimeout(timers.opponent);
    if (nav !== 'matchmaking') clearInterval(timers.poll);

    // Walking away from a room online means dropping the subscription and,
    // if we were queueing, our place in the queue.
    if (N.enabled && N.user) {
      if (state.nav === 'matchmaking' && nav !== 'matchmaking') N.dequeue().catch(function () {});
      if (['game', 'waiting'].indexOf(state.nav) >= 0 && ['game', 'waiting'].indexOf(nav) < 0) leaveRoom();
    }

    state.nav = nav;
    state.thinking = false;
    if (nav !== 'game') { state.react = null; state.disconnect = false; }
    if (nav === 'matchmaking') startMatchmaking();
    if (nav === 'otp') { state.resendIn = 45; state.otp = ''; state.otpError = false; }
    if (nav === 'join') { state.code = ''; state.joinError = ''; }
    if (nav === 'lobby') state.lbEmpty = false;
    if (nav === 'stats') refreshHistory();
    if (nav === 'leaderboard') refreshLeaderboard();
    render();
  }

  /* ======================================================================
     Auth
     Online: Supabase mails a real 6-digit code and the browser never learns
     what it is. Offline (SIMULATED): a local code shown in a toast.
     ====================================================================== */

  function applyProfile(p) {
    if (!p) return;
    if (p.display_name) state.name = p.display_name;
    if (p.avatar != null) state.avatar = p.avatar;
    if (p.symbol_pref) state.sym = p.symbol_pref;
    state.stats = {
      w: p.wins || 0, l: p.losses || 0, d: p.draws || 0,
      rating: p.rating || 1240
    };
    save();
  }

  function submitLogin() {
    var email = (state.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      state.emailState = 'error';
      return render();
    }
    state.emailState = 'loading';
    render();

    if (N.enabled) {
      return N.sendOtp(email).then(function () {
        state.emailState = 'idle';
        state.otpTriesLeft = 3;
        state.linkFallback = true;
        go('otp');
        toast('ok', 'ส่งอีเมลแล้ว — กรอกรหัส หรือกดลิงก์ในอีเมลก็ได้', 5000);
      }).catch(function (e) {
        state.emailState = 'idle';
        render();
        var why = {
          over_email_send_rate_limit: 'ขอรหัสถี่เกินไป — ระบบส่งอีเมลได้จำกัดต่อชั่วโมง รอสักครู่แล้วลองใหม่',
          email_address_invalid: 'อีเมลนี้ใช้ไม่ได้ ลองอีเมลอื่น',
          email_address_not_authorized: 'อีเมลนี้ยังไม่ได้รับอนุญาตให้สมัคร'
        }[e.message];
        toast('error', why || 'ส่งรหัสไม่สำเร็จ ลองใหม่อีกครั้ง', 5000);
      });
    }

    setTimeout(function () {                       // SIMULATED
      state.emailState = 'idle';
      state.expectedOtp = String(Math.floor(100000 + Math.random() * 900000));
      state.otpTriesLeft = 3;
      go('otp');
      toast('ok', 'รหัสทดสอบคือ ' + state.expectedOtp, 6000);
    }, 900);
  }

  function otpFailed() {
    state.otpTriesLeft = Math.max(0, state.otpTriesLeft - 1);
    state.otpError = true;
    state.otp = '';
    if (state.otpTriesLeft === 0) {
      toast('error', 'ลองผิดครบ 3 ครั้ง ขอรหัสใหม่อีกครั้ง');
      return go('login');
    }
    render();
  }

  function submitOtp() {
    var code = String(state.otp || '');
    if (code.length < 6) return;

    if (N.enabled) {
      return N.verifyOtp(state.email.trim(), code).then(function () {
        state.otpError = false;
        state.mode = 'online';
        return N.loadProfile();
      }).then(function (p) {
        applyProfile(p);
        go(p && p.display_name ? 'lobby' : 'setup');
        refreshHistory();
      }).catch(otpFailed);
    }

    if (code !== state.expectedOtp) return otpFailed();
    state.otpError = false;
    go(state.name ? 'lobby' : 'setup');
  }

  function submitProfile() {
    var name = (state.name || '').trim();
    if (!name) { toast('error', 'ตั้งชื่อที่แสดงก่อนเข้าสนาม'); return; }
    save();
    if (online()) {
      return N.saveProfile({ name: name, avatar: state.avatar, sym: state.sym })
        .then(function (p) { applyProfile(p); go('lobby'); })
        .catch(function () { toast('error', 'บันทึกโปรไฟล์ไม่สำเร็จ'); });
    }
    go('lobby');
  }

  function refreshLeaderboard() {
    if (!online()) { state.ranks = null; return; }
    N.leaderboard().then(function (rows) {
      state.ranks = (rows || []).map(function (r) {
        return { id: r.id, display_name: r.display_name, avatar: r.avatar, rating: r.rating,
                 me: r.id === N.user.id };
      });
      state.lbEmpty = state.ranks.length === 0;
      if (state.nav === 'leaderboard') render();
    }).catch(function () { /* fall back to the demo table */ });
  }

  function refreshHistory() {
    if (!online()) return;
    N.history().then(function (rows) {
      state.history = (rows || []).map(function (h) {
        return { r: h.result, opp: h.opponent, at: new Date(h.ended_at).getTime() };
      });
      restampHistory();
      if (state.nav === 'stats') render();
    }).catch(function () { /* history is nice-to-have */ });
  }

  /* ======================================================================
     Rooms  (SIMULATED — no lobby server)
     ====================================================================== */

  function enterRoom(room) {
    state.roomId = room.id;
    state.roomCode = room.code;
    state.turnTime = room.turn_seconds;
    state.best = room.best_of;
    state.isHost = room.host === N.user.id;
    state.sym = state.isHost ? room.host_symbol : (room.host_symbol === 'X' ? 'O' : 'X');
    state.opponentJoined = !!room.guest;
    watchRoom(room);
    return N.profileOf(room.host === N.user.id ? room.guest : room.host)
      .then(function (p) {
        if (p) { state.oppName = p.display_name || 'ผู้เล่น'; state.oppRating = p.rating; }
      });
  }

  function watchRoom(room) {
    if (unwatch) unwatch();
    unwatch = N.watchRoom(room.id, {
      onGame: function (g) { applyGame(g); },
      onRoom: function (r) {
        var joined = !!r.guest;
        if (joined && !state.opponentJoined) {
          state.opponentJoined = true;
          N.profileOf(r.host === N.user.id ? r.guest : r.host).then(function (p) {
            if (p) { state.oppName = p.display_name || 'ผู้เล่น'; state.oppRating = p.rating; }
            render();
            toast('ok', state.oppName + ' เข้าห้องแล้ว');
          });
        }
      },
      onGone: function () {
        if (state.nav !== 'game' || state.winner) return;
        state.disconnect = true;
        forfeitAt = Date.now() + 30000;
        render();
      },
      onBack: function () {
        state.disconnect = false;
        forfeitAt = 0;
        render();
      }
    });
  }

  function leaveRoom() {
    if (unwatch) { unwatch(); unwatch = null; }
    state.roomId = null;
    state.gameId = null;
    state.deadline = null;
    forfeitAt = 0;
  }

  function createRoom() {
    if (online()) {
      return N.createRoom({ turnSeconds: state.turnTime, bestOf: state.best, symbol: state.sym })
        .then(function (room) {
          state.opponentJoined = false;
          return enterRoom(room);
        })
        .then(function () { go('waiting'); })
        .catch(function () { toast('error', 'สร้างห้องไม่สำเร็จ'); });
    }

    state.roomCode = G.roomCode();                     // SIMULATED
    state.opponentJoined = false;
    go('waiting');
    timers.opponent = setTimeout(function () {
      if (state.nav !== 'waiting') return;
      state.opponentJoined = true;
      render();
      toast('ok', state.oppName + ' เข้าห้องแล้ว');
    }, 2600);
  }

  function submitJoin() {
    var code = String(state.code || '').toUpperCase();
    if (code.length < 6) { state.joinError = 'notfound'; return render(); }

    if (online()) {
      return N.joinRoom(code).then(function (room) {
        state.joinError = '';
        return enterRoom(room).then(function () { return N.currentGame(room.id); });
      }).then(function (g) {
        if (g && !g.winner) { applyGame(g); go('game'); }
        else go('waiting');
      }).catch(function (e) {
        state.joinError = e.message === 'room_full' ? 'full' : 'notfound';
        render();
      });
    }

    if (code === DEMO_FULL) { state.joinError = 'full'; return render(); }
    if (code === DEMO_MISS) { state.joinError = 'notfound'; return render(); }
    state.joinError = '';
    state.roomCode = code;
    state.opponentJoined = true;                        // SIMULATED: host is present
    go('waiting');
  }

  function startMatchmaking() {
    state.searchFor = 0;
    state.offerAi = false;

    if (online()) {
      return N.enqueue().then(function (room) {
        if (room) return matched(room);
        timers.poll = setInterval(pollForMatch, 2000);  // paired by someone else?
      }).catch(function () {
        toast('error', 'เข้าคิวไม่สำเร็จ');
        go('lobby');
      });
    }

    timers.match = setTimeout(function () {             // SIMULATED: opponent found
      if (state.nav !== 'matchmaking') return;
      state.roomCode = G.roomCode();
      startSeries();
    }, 2400);
  }

  function pollForMatch() {
    if (state.nav !== 'matchmaking') return clearInterval(timers.poll);
    N.activeRoom().then(function (room) {
      if (room && state.nav === 'matchmaking') matched(room);
    }).catch(function () { /* keep polling */ });
  }

  function matched(room) {
    clearInterval(timers.poll);
    state.me = 0; state.opp = 0; state.series = []; state.seriesOver = false;
    return enterRoom(room)
      .then(function () { return N.currentGame(room.id); })
      .then(function (g) {
        if (g) applyGame(g);
        go('game');
        toast('ok', 'เจอคู่แข่งแล้ว — ' + state.oppName);
      });
  }

  /** Escape hatch: matchmaking can wait forever if nobody is online. */
  function playAiInstead() {
    clearInterval(timers.poll);
    if (N.enabled && N.user) N.dequeue().catch(function () {});
    state.mode = 'ai';
    leaveRoom();
    startSeries();
  }

  function copyRoomCode() {
    var code = state.roomCode || '';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(
        function () { toast('ok', 'คัดลอกโค้ดห้องแล้ว'); },
        function () { toast('error', 'คัดลอกไม่สำเร็จ'); }
      );
    } else {
      toast('error', 'เบราว์เซอร์นี้คัดลอกอัตโนมัติไม่ได้ — โค้ดคือ ' + code);
    }
  }

  function shareLink() {
    var url = location.origin + location.pathname + '?room=' + encodeURIComponent(state.roomCode);
    if (navigator.share) {
      navigator.share({ title: 'XO Arena', text: 'มาเล่น XO กัน — โค้ดห้อง ' + state.roomCode, url: url })
        .catch(function () { /* user dismissed the sheet */ });
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('ok', 'คัดลอกลิงก์ห้องแล้ว'); });
    } else {
      toast('error', 'แชร์ไม่ได้บนเบราว์เซอร์นี้');
    }
  }

  /* ======================================================================
     Match loop
     ====================================================================== */

  /* ---- online: the server row is the single source of truth -------------- */

  /** Monotonic ordering so a late event for an older game cannot rewind us. */
  function gameSeq(g) { return g.series_no * 1000 + g.game_no; }

  function applyGame(g) {
    if (!g) return;
    if (state.gameId && g.id !== state.gameId && gameSeq(g) < (state.gameSeq || 0)) return;

    var fresh = g.id !== state.gameId;
    var board = g.board.split('').map(function (c) { return c === '-' ? '' : c; });

    if (fresh) {
      state.drawn = {};
      state.moves = [];
      state.startedAt = Date.parse(g.started_at);
      state.rematch = 'idle';
    } else {
      // Append whatever the server says appeared since our last snapshot.
      for (var i = 0; i < 9; i++) {
        if (board[i] && !state.board[i]) {
          state.moves.push({
            n: state.moves.length + 1, sym: board[i], cell: G.label(i),
            at: Math.round((Date.now() - state.startedAt) / 1000)
          });
        }
      }
    }

    state.gameId = g.id;
    state.gameSeq = gameSeq(g);
    state.board = board;
    state.turn = g.turn;
    state.winner = g.winner || null;
    state.line = g.win_line || null;
    state.resultReason = (g.end_reason === 'surrender' || g.end_reason === 'forfeit') ? 'forfeit' : null;
    state.thinking = false;
    state.timedOut = false;
    state.deadline = g.turn_deadline ? Date.parse(g.turn_deadline) : null;
    state.tick = state.deadline ? Math.max(0, Math.round((state.deadline - Date.now()) / 1000)) : 0;
    if (state.nav !== 'game') state.nav = 'game';

    if (g.winner) { state.disconnect = false; forfeitAt = 0; refreshSeries(); }
    render();
  }

  function refreshSeries() {
    if (!online() || !state.roomId) return;
    N.seriesGames(state.roomId).then(function (rows) {
      if (!rows || !rows.length) return;
      var current = rows[rows.length - 1].series_no;
      var me = 0, opp = 0, series = [];
      rows.forEach(function (g) {
        if (g.series_no !== current || !g.winner) return;
        if (g.winner === 'draw') { series.push('D'); }
        else if (g.winner === state.sym) { me++; series.push('W'); }
        else { opp++; series.push('L'); }
      });
      var target = G.seriesTarget(state.best);
      state.me = me; state.opp = opp; state.series = series;
      state.seriesOver = me >= target || opp >= target || series.length >= state.best;
      if (N.profile) applyProfile(N.profile);
      N.loadProfile().then(applyProfile).catch(function () {});
      render();
    }).catch(function () { /* score display only */ });
  }

  /* ---- offline: the local engine ---------------------------------------- */

  function startSeries() {
    if (online()) {
      return N.startSeries(state.roomId)
        .then(function (g) {
          state.me = 0; state.opp = 0; state.series = []; state.seriesOver = false;
          applyGame(g);
        })
        .catch(function (e) {
          toast('error', e.message === 'no_opponent' ? 'ยังไม่มีคู่แข่งในห้อง' : 'เริ่มเกมไม่สำเร็จ');
        });
    }
    state.me = 0; state.opp = 0; state.series = []; state.seriesOver = false;
    startGame();
  }

  function startGame() {
    state.board = G.emptyBoard();
    state.drawn = {};
    state.line = null;
    state.winner = null;
    state.turn = 'X';                       // X always moves first
    state.thinking = false;
    state.timedOut = false;
    state.resultReason = null;
    state.rematch = 'idle';
    state.moves = [];
    state.startedAt = Date.now();
    state.tick = state.turnTime || 0;
    state.nav = 'game';
    render();
    if (state.sym !== 'X') scheduleAi(600);  // the opponent holds X, so they open
  }

  function logMove(sym, i) {
    state.moves.push({
      n: state.moves.length + 1,
      sym: sym,
      cell: G.label(i),
      at: Math.round((Date.now() - state.startedAt) / 1000)
    });
  }

  function place(i, sym) {
    state.board[i] = sym;
    logMove(sym, i);
    var verdict = G.judge(state.board);
    if (verdict) { finishGame(verdict); return true; }
    return false;
  }

  function play(i) {
    if (state.winner || state.thinking) return;
    if (state.turn !== state.sym || state.board[i]) return;

    if (online()) {
      if (state.deadline && Date.now() > state.deadline) return;
      var before = state.board.slice();
      state.board[i] = state.sym;                    // optimistic; server confirms
      state.turn = state.sym === 'X' ? 'O' : 'X';
      render();
      return N.playMove(state.gameId, i).then(applyGame).catch(function (e) {
        state.board = before;
        state.turn = state.sym;
        render();
        if (e.message === 'turn_expired') toast('warn', 'หมดเวลาตานี้แล้ว');
        else if (e.message !== 'cell_taken' && e.message !== 'not_your_turn') {
          toast('error', 'เดินไม่สำเร็จ ลองใหม่');
        }
      });
    }

    state.timedOut = false;
    if (place(i, state.sym)) return;
    state.turn = state.sym === 'X' ? 'O' : 'X';
    state.thinking = true;
    state.tick = state.turnTime || 0;
    render();
    scheduleAi(700 + Math.random() * 800);
  }

  function scheduleAi(delay) {
    clearTimeout(timers.ai);
    timers.ai = setTimeout(aiTurn, delay);       // SIMULATED: the remote player
  }

  function aiTurn() {
    if (state.nav !== 'game' || state.winner) return;
    var oppSym = state.sym === 'X' ? 'O' : 'X';
    if (state.turn !== oppSym) return;
    var i = G.aiMove(state.board, oppSym, 0.12);
    if (i < 0) return;
    state.timedOut = false;
    if (place(i, oppSym)) return;
    state.turn = state.sym;
    state.thinking = false;
    state.tick = state.turnTime || 0;
    render();
  }

  /** Running out of time forfeits the turn, not the game (§ 01 assumptions). */
  function turnTimeout() {
    var oppSym = state.sym === 'X' ? 'O' : 'X';
    state.timedOut = true;
    state.tick = state.turnTime || 0;
    if (state.turn === state.sym) {
      state.turn = oppSym;
      state.thinking = true;
      render();
      scheduleAi(600);
    } else {
      state.turn = state.sym;
      state.thinking = false;
      render();
    }
  }

  function finishGame(verdict, reason) {
    var mySym = state.sym;
    state.winner = verdict.winner;
    state.line = verdict.line;
    state.thinking = false;
    state.timedOut = false;
    state.resultReason = reason || null;

    var outcome = verdict.winner === 'draw' ? 'D' : (verdict.winner === mySym ? 'W' : 'L');
    if (outcome === 'W') { state.me++; state.stats.w++; }
    else if (outcome === 'L') { state.opp++; state.stats.l++; }
    else { state.stats.d++; }

    state.series.push(outcome);
    state.stats.rating = Math.max(800, state.stats.rating + (
      outcome === 'D' ? G.RATING.draw
        : outcome === 'W' ? (reason === 'forfeit' ? G.RATING.forfeitWin : G.RATING.win)
        : G.RATING.lose
    ));

    state.history.unshift({ r: outcome, opp: state.oppName, at: Date.now(), t: 'เมื่อสักครู่' });
    state.history = state.history.slice(0, 10);
    restampHistory();

    var target = G.seriesTarget(state.best);
    state.seriesOver = state.me >= target || state.opp >= target || state.series.length >= state.best;

    save();
    render();
  }

  function restampHistory() {
    var now = Date.now();
    state.history.forEach(function (h) {
      if (!h.at) return;
      var mins = Math.floor((now - h.at) / 60000);
      h.t = mins < 1 ? 'เมื่อสักครู่'
        : mins < 60 ? mins + ' นาที'
        : mins < 60 * 24 ? Math.floor(mins / 60) + ' ชม.'
        : mins < 60 * 48 ? 'เมื่อวาน'
        : Math.floor(mins / 1440) + ' วัน';
    });
  }

  function surrender() {
    if (state.winner) return;
    if (online()) {
      return N.surrender(state.gameId).then(applyGame)
        .catch(function () { toast('error', 'ยอมแพ้ไม่สำเร็จ'); });
    }
    finishGame({ winner: state.sym === 'X' ? 'O' : 'X', line: null }, 'surrender');
  }

  function rematch() {
    if (online()) {
      // Whoever presses first opens the next game; the realtime INSERT pulls
      // the other player in, so no separate accept handshake is needed.
      state.rematch = 'pending';
      state.rematchIn = 9;
      render();
      return N.nextGame(state.roomId).then(applyGame).catch(function () {
        state.rematch = 'idle';
        render();
        toast('error', 'เริ่มเกมใหม่ไม่สำเร็จ');
      });
    }

    if (state.seriesOver) {                   // fresh series, no handshake needed
      startSeries();
      return;
    }
    state.rematch = 'pending';
    state.rematchIn = 9;
    render();
    timers.rematch = setTimeout(function () { // SIMULATED: opponent accepts
      if (state.rematch !== 'pending') return;
      startGame();
    }, 1800);
  }

  function react(emoji) {
    state.react = emoji;
    render();
    clearTimeout(timers.react);
    timers.react = setTimeout(function () { state.react = null; render(); }, 1500);
  }

  /* ======================================================================
     Clock
     ====================================================================== */

  function tick() {
    var now = new Date();
    state.clock = now.getHours() + ':' + String(now.getMinutes()).padStart(2, '0');
    var bar = document.querySelector('.statusbar span');
    if (bar) bar.textContent = state.clock;

    if (state.nav === 'matchmaking') {
      state.searchFor++;
      var mc = document.querySelector('[data-bind="matchclock"]');
      if (mc) mc.textContent = S.clockText(state.searchFor).padStart(5, '0');
      // Nobody may be online. Offer the practice opponent rather than spin.
      if (online() && state.searchFor === 12 && !state.offerAi) {
        state.offerAi = true;
        render();
      }
    }

    if (state.nav === 'otp' && state.resendIn > 0) {
      state.resendIn--;
      if (state.resendIn === 0) render();
      else {
        var r = document.querySelector('.resend b');
        if (r) r.textContent = S.clockText(state.resendIn).padStart(5, '0');
      }
    }

    if (state.nav === 'game' && state.rematch === 'pending' && state.rematchIn > 0) {
      state.rematchIn--;
    }

    if (online()) return tickOnline();

    if (state.nav === 'game' && state.turnTime && !state.winner) {
      state.tick--;
      if (state.tick <= 0) { turnTimeout(); return; }
      patchClock();
    }
  }

  var beats = 0, lastTimeoutClaim = 0;

  /**
   * Online, the clock belongs to the server: we render `turn_deadline` minus
   * now, and when it runs out we *ask* the server to advance the turn rather
   * than doing it ourselves.
   */
  function tickOnline() {
    if (++beats % 10 === 0) N.heartbeat().catch(function () {});
    if (state.nav !== 'game' || state.winner) return;

    if (state.deadline) {
      state.tick = Math.max(0, Math.round((state.deadline - Date.now()) / 1000));
      patchClock();
      if (state.tick <= 0 && Date.now() - lastTimeoutClaim > 3000) {
        lastTimeoutClaim = Date.now();
        N.claimTimeout(state.gameId).then(applyGame).catch(function () {});
      }
    }

    if (forfeitAt) {
      state.disconnectIn = Math.max(0, Math.round((forfeitAt - Date.now()) / 1000));
      var dc = document.querySelector('[data-bind="dcclock"]');
      if (dc) dc.textContent = S.clockText(state.disconnectIn).padStart(5, '0');
      if (Date.now() > forfeitAt) {
        forfeitAt = 0;
        N.claimForfeit(state.gameId)
          .then(function (g) { applyGame(g); go('forfeit'); })
          .catch(function () { state.disconnect = false; render(); });
      }
    }
  }

  /** Per-second update that must not re-run the mark-draw animations. */
  function patchClock() {
    var el = document.querySelector('[data-bind="clock"]');
    if (el) {
      el.textContent = S.clockText(state.tick);
      el.classList.toggle('is-low', state.tick <= 5);
    }
    document.querySelectorAll('[data-bind="ring"]').forEach(function (circle) {
      if (circle.getAttribute('opacity') !== '1') return;
      var c = parseFloat(circle.getAttribute('stroke-dasharray'));
      var p = Math.max(0, state.tick) / state.turnTime;
      circle.setAttribute('stroke-dashoffset', (c - c * p).toFixed(1));
    });
  }

  /* ======================================================================
     Events
     ====================================================================== */

  var ACTIONS = {
    'quick-match': function () { state.mode = N.enabled && N.user ? 'online' : 'ai'; go('matchmaking'); },
    'play-ai': playAiInstead,
    'create-room': createRoom,
    'copy-code': copyRoomCode,
    'share-link': shareLink,
    'start-game': startSeries,
    'resend-otp': function () {
      state.expectedOtp = String(Math.floor(100000 + Math.random() * 900000));
      state.resendIn = 45;
      state.otpError = false;
      render();
      toast('ok', 'รหัสทดสอบใหม่คือ ' + state.expectedOtp, 6000);
    },
    surrender: surrender,
    rematch: rematch,
    theme: function () {
      setTheme(state.theme === 'light' ? 'dark' : 'light');
      render();
    },
    logout: function () {
      try { localStorage.removeItem(STORE_KEY); } catch (e) {}
      leaveRoom();
      state.name = ''; state.email = ''; state.history = []; state.ranks = null;
      state.stats = { w: 0, l: 0, d: 0, rating: 1240 };
      if (N.enabled && N.user) N.signOut().catch(function () {});
      go('splash');
    }
  };

  function onClick(e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act.indexOf('submit:') === 0) return;      // handled by the form's submit

    var parts = act.split(':');
    var name = parts[0];
    var arg = parts.slice(1).join(':');

    if (ACTIONS[name]) { e.preventDefault(); return ACTIONS[name](); }

    switch (name) {
      case 'go': e.preventDefault(); return go(arg);
      case 'play': return play(parseInt(arg, 10));
      case 'react': return react(arg);
      case 'avatar': state.avatar = parseInt(arg, 10); save(); return render();
      case 'sym': state.sym = arg; save(); return render();
      case 'tpt': state.turnTime = parseInt(arg, 10); state.tick = state.turnTime; save(); return render();
      case 'best': state.best = parseInt(arg, 10); save(); return render();
      case 'tab': state.tab = arg; return render();
    }
  }

  function onSubmit(e) {
    var form = e.target.closest('[data-act^="submit:"]');
    if (!form) return;
    e.preventDefault();
    var what = form.getAttribute('data-act').split(':')[1];
    if (what === 'login') return submitLogin();
    if (what === 'otp') return submitOtp();
    if (what === 'profile') return submitProfile();
    if (what === 'join') return submitJoin();
  }

  /**
   * Typing must never trigger a full re-render — that would blow away focus
   * and the caret. Each field patches only the pixels it owns.
   */
  function onInput(e) {
    var el = e.target.closest('[data-in]');
    if (!el) return;
    var field = el.getAttribute('data-in');

    if (field === 'email') {
      state.email = el.value;
      if (state.emailState === 'error') {
        state.emailState = 'idle';
        el.closest('.field').classList.remove('is-error');
        var msg = el.closest('.field').nextElementSibling;
        if (msg && msg.classList.contains('error')) {
          msg.className = 'hint th';
          msg.textContent = 'ใช้อีเมลจริง เพื่อกู้บัญชีได้ภายหลัง';
        }
      }
      return;
    }

    if (field === 'name') {
      state.name = el.value.slice(0, 16);
      var count = el.parentElement.querySelector('.field__count');
      if (count) count.textContent = state.name.length + '/16';
      return;
    }

    if (field === 'otp' || field === 'code') {
      var clean = field === 'otp'
        ? el.value.replace(/\D/g, '').slice(0, 6)
        : el.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      el.value = clean;
      state[field] = clean;
      if (field === 'otp') state.otpError = false; else state.joinError = '';
      patchCodeBoxes(el, clean);
      if (clean.length === 6) (field === 'otp' ? submitOtp : submitJoin)();
    }
  }

  function patchCodeBoxes(input, value) {
    var wrap = input.closest('.codewrap');
    if (!wrap) return;
    var box = wrap.querySelector('.codebox');
    box.classList.remove('is-error', 'is-warn');
    var cells = box.children;
    for (var i = 0; i < cells.length; i++) {
      cells[i].textContent = value[i] || '';
      cells[i].classList.toggle('is-active', i === Math.min(value.length, 5));
    }
  }

  function onKey(e) {
    if (state.nav !== 'game' || state.winner) return;
    var i = '123456789'.indexOf(e.key);
    if (i >= 0) {
      // Numpad-style: 7-8-9 is the top row, matching how the board looks.
      var map = [6, 7, 8, 3, 4, 5, 0, 1, 2];
      play(map[i]);
    }
  }

  /* ======================================================================
     Boot
     ====================================================================== */

  function boot() {
    stageEl = document.querySelector('.stage');
    deskEl = document.querySelector('.desk');

    initTheme();
    load();
    restampHistory();

    var room = new URLSearchParams(location.search).get('room');
    var pendingRoom = room ? room.toUpperCase().slice(0, 6) : null;
    if (pendingRoom && state.name) {
      state.code = pendingRoom;
      state.nav = 'join';
    }

    // Online mode boots in the background; the offline game is playable the
    // whole time, so a slow or blocked Supabase never gates the first paint.
    N.init().then(function (signedIn) {
      if (!N.enabled) return;
      state.mode = 'online';

      // Clicking the link in the email lands back here with tokens in the URL;
      // the SDK consumes them and reports SIGNED_IN a moment later.
      N.onAuthChange(function (event) {
        if (event !== 'SIGNED_IN' || ['lobby', 'game', 'waiting'].indexOf(state.nav) >= 0) return;
        history.replaceState(null, '', location.pathname + location.search);
        N.loadProfile().then(function (p) {
          applyProfile(p);
          go(p && p.display_name ? 'lobby' : 'setup');
          refreshHistory();
        });
      });

      if (!signedIn) { state.nav = 'splash'; return render(); }
      return N.loadProfile().then(function (p) {
        applyProfile(p);
        state.nav = p && p.display_name ? (pendingRoom ? 'join' : 'lobby') : 'setup';
        if (pendingRoom) state.code = pendingRoom;
        render();
        refreshHistory();
      });
    }).catch(function (e) {
      console.warn('[xo] falling back to offline mode:', e.message);
      state.mode = 'ai';
    });

    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', function () { render(); });

    // SIMULATED reconnect banner — driven by the real browser online state.
    window.addEventListener('offline', function () { state.reconnect = true; render(); });
    window.addEventListener('online', function () { state.reconnect = false; render(); });

    tick();
    render();
    setInterval(tick, 1000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
