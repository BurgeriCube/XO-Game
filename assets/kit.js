/* ==========================================================================
   XO ARENA — UI kit page controller
   Builds §02 the screen gallery, §03 the desktop layout, §04 light mode,
   §05 the micro-interaction replays and §07 the token tables — all from the
   same renderer the real app uses, so the kit can never drift from the app.
   ========================================================================== */

(function () {
  'use strict';

  var S = window.XOScreens;
  var G = window.XOGame;

  /* ---- §02 gallery: every screen and state, in flow order ---------------- */

  var GALLERY = [
    ['01', 'Splash', 'logo + tagline', 'splash', ''],
    ['02', 'Login', 'default', 'login', ''],
    ['02', 'Login', 'focused', 'login', 'focused'],
    ['02', 'Login', 'error', 'login', 'error'],
    ['02', 'Login', 'loading', 'login', 'loading'],
    ['03', 'OTP', 'กรอกอยู่', 'otp', ''],
    ['03', 'OTP', 'รหัสผิด', 'otp', 'error'],
    ['04', 'Setup profile', 'ครั้งแรก', 'setup', ''],
    ['05', 'Lobby', 'home', 'lobby', ''],
    ['06', 'Join room', 'default', 'join', ''],
    ['06', 'Join room', 'ไม่พบห้อง', 'join', 'notfound'],
    ['06', 'Join room', 'ห้องเต็ม', 'join', 'full'],
    ['07', 'Waiting room', 'รอคู่แข่ง', 'waiting', ''],
    ['08', 'Matchmaking', 'กำลังจับคู่', 'matchmaking', ''],
    ['09', 'Game board', 'ตาคุณ', 'game', ''],
    ['09', 'Game board', 'คู่แข่งกำลังคิด', 'game', 'game-thinking'],
    ['09', 'Game board', 'หมดเวลา', 'game', 'game-timeout'],
    ['E1', 'Edge', 'คู่แข่งหลุด + countdown', 'game', 'game-disconnect'],
    ['E2', 'Edge', 'reconnecting banner', 'game', 'game-reconnect'],
    ['10', 'Result', 'ชนะ', 'game', 'win'],
    ['10', 'Result', 'แพ้', 'game', 'lose'],
    ['10', 'Result', 'เสมอ', 'game', 'draw'],
    ['10', 'Result', 'รอคู่แข่งตอบรับ rematch', 'game', 'rematch'],
    ['E3', 'Edge', 'ชนะ by forfeit', 'forfeit', ''],
    ['11', 'Profile', 'สถิติ + 10 เกมล่าสุด', 'stats', ''],
    ['E4', 'Edge', 'ประวัติว่าง', 'stats', 'empty'],
    ['12', 'Leaderboard', 'top 20', 'leaderboard', ''],
    ['E5', 'Edge', 'leaderboard ว่าง', 'leaderboard', 'empty']
  ];

  function phone(screen, variant) {
    var el = document.createElement('div');
    el.className = 'phone';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = S.render(S.seed(screen, variant));
    return el;
  }

  function buildGallery() {
    var host = document.getElementById('gallery');
    var frag = document.createDocumentFragment();

    GALLERY.forEach(function (g) {
      var edge = g[0][0] === 'E';
      var item = document.createElement('div');
      item.className = 'gallery__item';
      item.innerHTML =
        '<div class="gallery__label">' +
          '<span class="gallery__tag' + (edge ? ' gallery__tag--edge' : '') + '">' + g[0] + '</span>' +
          '<span class="gallery__title">' + S.esc(g[1]) + '</span>' +
          '<span class="gallery__sub">' + S.esc(g[2]) + '</span>' +
        '</div>';
      var frame = document.createElement('div');
      frame.className = 'gallery__frame';
      frame.appendChild(phone(g[3], g[4]));
      item.appendChild(frame);
      frag.appendChild(item);
    });

    host.appendChild(frag);

    var screens = {}, edges = 0;
    GALLERY.forEach(function (g) {
      if (g[0][0] === 'E') edges++; else screens[g[0]] = true;
    });
    document.getElementById('count-screens').textContent = Object.keys(screens).length + ' หน้าจอ';
    document.getElementById('count-edges').textContent = edges + ' edge case';
    document.getElementById('count-states').textContent = GALLERY.length + ' states รวม';
  }

  /* ---- §03 desktop 1440×900 --------------------------------------------- */

  function buildDesktop() {
    var s = S.seed('game', '');
    s.moves = [
      { n: 1, sym: 'X', cell: 'A1', at: 4 },
      { n: 2, sym: 'O', cell: 'B1', at: 9 },
      { n: 3, sym: 'X', cell: 'B2', at: 15 },
      { n: 4, sym: 'O', cell: 'C3', at: 22 }
    ];
    s.board = ['X', 'O', '', '', 'X', '', 'O', '', ''];
    s.drawn = { 0: true, 1: true, 4: true, 6: true };

    var mine = 'X';
    function bar(who) {
      var isMe = who === 'me';
      var sym = isMe ? mine : 'O';
      var active = isMe;
      var color = sym === 'X' ? 'var(--x)' : 'var(--o)';
      return '<div class="playerbar ' + (active ? 'is-active-x' : '') + '">' +
        '<div class="playerbar__row"><div class="playerbar__avatar">' +
          S.timerRing(72, 4, color, active ? 0.57 : 0, !active) +
          (isMe ? S.avatar(0, '', 'N') : '<div class="avatar avatar--o">K</div>') +
        '</div><div><div class="playerbar__name"><span>' + (isMe ? 'Nara.exe' : 'KittyMaster') + '</span>' +
        '<span class="badge badge--' + sym.toLowerCase() + '">' + sym + '</span></div>' +
        '<div class="playerbar__status th" style="color:' + (active ? color : 'var(--text-dim)') + '">' +
        (isMe ? 'ตาคุณ · เหลือ 0:17' : 'รอตา · เรต 1198') + '</div></div></div>' +
        '<div class="playerbar__wins"><b style="color:' + color + '">1</b>' +
        '<span class="th">เกมที่ชนะ</span></div></div>';
    }

    document.getElementById('desk-preview').innerHTML =
      '<div class="desk">' +
        '<div class="desk__head"><span class="wordmark">XO <em>ARENA</em></span>' +
          '<span class="desk__sep"></span><span class="desk__label th">ห้อง</span>' +
          '<span class="desk__code">KX72QM</span>' +
          '<span class="desk__rules th">Best of 3 · 30 วิ/ตา</span>' +
          '<button class="btn btn--danger btn--sm th" style="height:38px">ออกจากเกม</button></div>' +
        '<div class="desk__body">' +
          '<div class="desk__col">' + bar('me') +
            '<div class="desk__panel"><h3 class="th">ปฏิกิริยา</h3><div class="emoji-row">' +
              S.EMOJIS.map(function (e) { return '<button>' + e + '</button>'; }).join('') +
            '</div></div></div>' +
          '<div class="desk__center">' + S.turnBar(s) +
            '<div class="board-wrap"><div class="board">' + S.boardCells(s, { size: 76 }) + '</div></div>' +
            '<div class="desk__hint th">เซลล์ที่ hover จะแสดง ghost mark สีจางของสัญลักษณ์คุณ</div></div>' +
          '<div class="desk__col">' + bar('opp') +
            '<div class="desk__panel" style="flex:1"><h3 class="th">ประวัติการเดิน</h3><div class="movelog">' +
              s.moves.map(function (m) {
                return '<div class="movelog__row"><i>' + m.n + '</i><b class="' + m.sym + '">' + m.sym + '</b>' +
                  '<b>' + m.cell + '</b><time>' + S.clockText(m.at) + '</time></div>';
              }).join('') +
            '</div></div></div>' +
        '</div>' +
      '</div>';
  }

  /* ---- §04 light mode ---------------------------------------------------- */

  function buildLight() {
    var host = document.getElementById('light-row');
    [['lobby', ''], ['game', '']].forEach(function (pair) {
      var frame = document.createElement('div');
      frame.className = 'gallery__frame';
      frame.appendChild(phone(pair[0], pair[1]));
      host.appendChild(frame);
    });
  }

  /* ---- §05 micro-interactions -------------------------------------------- */

  function replayDraw() {
    var stage = document.getElementById('demo-draw');
    stage.innerHTML =
      '<div class="micro__cell">' + S.mark('X', { size: 74, animate: true }) + '</div>' +
      '<div class="micro__cell">' + S.mark('O', { size: 74, animate: true }) + '</div>';
  }

  function replayWin() {
    var stage = document.getElementById('demo-win');
    stage.innerHTML =
      '<div style="position:relative;display:flex;gap:9px">' +
        '<div class="micro__cell micro__cell--win">' + S.mark('X', { size: 46 }) + '</div>' +
        '<div class="micro__cell micro__cell--win">' + S.mark('X', { size: 46 }) + '</div>' +
        '<div class="micro__cell micro__cell--win">' + S.mark('X', { size: 46 }) + '</div>' +
        '<div class="micro__winline"></div>' +
      '</div>';
  }

  /* ---- §07 tokens --------------------------------------------------------- */

  var SWATCHES = [
    ['bg/base', '#0A0E1B'], ['bg/deep', '#06090F'], ['surface', '#131A2B'], ['surface/sunken', '#101725'],
    ['line', '#1E2740'], ['text', '#E8ECF8'], ['text/muted', '#9FB0CE'], ['text/dim', '#7C87A6'],
    ['x/cyan', '#2DE2F0'], ['x/blue', '#4C7DF0'], ['o/coral', '#FF7A59'], ['o/amber', '#FFB020'],
    ['win', '#4ADE80'], ['lose', '#FF4D6D'], ['light/bg', '#F4F5F8'], ['light/x', '#0B8496']
  ];
  var SPACES = [4, 8, 12, 16, 20, 24, 32];
  var RADII = [[11, 'sm'], [16, 'md'], [22, 'lg'], [32, 'xl']];

  function buildTokens() {
    document.getElementById('swatches').innerHTML = SWATCHES.map(function (s) {
      return '<div><div class="swatch__chip" style="background:' + s[1] + '"></div>' +
        '<div class="swatch__name">' + s[0] + '</div>' +
        '<div class="swatch__hex">' + s[1] + '</div></div>';
    }).join('');

    document.getElementById('spaces').innerHTML = SPACES.map(function (n) {
      return '<div><i style="width:' + n + 'px"></i><span>' + n + '</span></div>';
    }).join('');

    document.getElementById('radii').innerHTML = RADII.map(function (r) {
      return '<div><i style="border-radius:' + r[0] + 'px"></i><span>' + r[0] + ' ' + r[1] + '</span></div>';
    }).join('');

    document.getElementById('glows').innerHTML =
      '<div><i style="box-shadow:var(--glow-x)"></i><span>glow/x</span></div>' +
      '<div><i style="box-shadow:var(--glow-o)"></i><span>glow/o</span></div>' +
      '<div><i style="box-shadow:var(--elev-modal)"></i><span>elev/modal</span></div>';
  }

  /* ---- theme -------------------------------------------------------------- */

  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem('xo-arena/theme'); } catch (e) {}
    apply(saved || 'dark');
    document.querySelector('.theme-toggle').addEventListener('click', function () {
      apply(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
    });
    function apply(t) {
      document.documentElement.setAttribute('data-theme', t);
      try { localStorage.setItem('xo-arena/theme', t); } catch (e) {}
      document.querySelector('.theme-toggle').textContent = t === 'light' ? '🌙 Dark' : '☀︎ Light';
    }
  }

  /* ---- boot ---------------------------------------------------------------- */

  function boot() {
    buildGallery();
    buildDesktop();
    buildLight();
    buildTokens();
    replayDraw();
    replayWin();
    initTheme();
    document.getElementById('replay-draw').addEventListener('click', replayDraw);
    document.getElementById('replay-win').addEventListener('click', replayWin);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
