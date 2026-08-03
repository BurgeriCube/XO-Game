/* ==========================================================================
   XO ARENA — screen renderer
   The code equivalent of the "XO Screen" design component. One function
   renders any of the 12 screens plus their variants, from a plain state
   object — exactly like the component's `screen` / `variant` / `live` props.

   `XOScreens.render(state)`  -> innerHTML for a .phone element
   `XOScreens.seed(id, v)`    -> a static state for screen `id`, variant `v`
                                 (used by the UI-kit gallery)
   ========================================================================== */

(function (root) {
  'use strict';

  var G = root.XOGame;

  /* ---- helpers ---------------------------------------------------------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cx() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) out.push(arguments[i]);
    return out.join(' ');
  }

  function when(cond, html) { return cond ? html : ''; }

  var AVATARS = [
    'linear-gradient(135deg,#2DE2F0,#4C7DF0)', 'linear-gradient(135deg,#FF7A59,#FFB020)',
    'linear-gradient(135deg,#A78BFA,#2DE2F0)', 'linear-gradient(135deg,#4ADE80,#2DE2F0)',
    'linear-gradient(135deg,#FFB020,#FF4D6D)', 'linear-gradient(135deg,#F472B6,#A78BFA)',
    'linear-gradient(135deg,#38BDF8,#A78BFA)', 'linear-gradient(135deg,#FDE68A,#4ADE80)',
    'linear-gradient(135deg,#FF7A59,#F472B6)', 'linear-gradient(135deg,#93C5FD,#2DE2F0)'
  ];
  var GLYPHS = ['◆', '●', '▲', '■', '✦', '◗', '◔', '⬟', '✕', '○'];
  var EMOJIS = ['🔥', '😎', '😭', '👏', '🤯'];

  /* ---- primitives ------------------------------------------------------- */

  /** The drawn X / O. Animates only the first time a cell is painted. */
  function mark(m, opts) {
    if (!m) return '';
    opts = opts || {};
    // Default to a share of the cell so the board can scale fluidly; the UI kit
    // passes an explicit pixel size for its fixed-size demo tiles.
    var size = opts.size == null ? '48%' : (typeof opts.size === 'number' ? opts.size + 'px' : opts.size);
    var color = m === 'X' ? 'var(--x)' : 'var(--o)';
    var glow = opts.glow ? ';filter:drop-shadow(0 0 12px ' + color + ')' : '';
    var fade = opts.ghost ? ';opacity:.22' : '';
    var base = 'width:' + size + ';height:' + size +
      ';stroke:' + color + ';stroke-width:6;stroke-linecap:round;fill:none' + glow + fade;
    var open = '<svg viewBox="0 0 48 48" aria-hidden="true" style="' + base + '">';

    if (m === 'X') {
      var xOff = opts.animate ? 46 : 0;
      var a1 = opts.animate ? 'animation:xoDraw .22s ease-out forwards' : '';
      var a2 = opts.animate ? 'animation:xoDraw .22s .16s ease-out forwards' : '';
      return open +
        '<line x1="8" y1="8" x2="40" y2="40" stroke-dasharray="46" stroke-dashoffset="' + xOff + '" style="' + a1 + '"/>' +
        '<line x1="40" y1="8" x2="8" y2="40" stroke-dasharray="46" stroke-dashoffset="' + xOff + '" style="' + a2 + '"/></svg>';
    }
    var oOff = opts.animate ? 101 : 0;
    var ao = opts.animate ? 'animation:xoDraw .34s ease-out forwards' : '';
    return open +
      '<circle cx="24" cy="24" r="16" transform="rotate(-90 24 24)" stroke-dasharray="101" stroke-dashoffset="' + oOff + '" style="' + ao + '"/></svg>';
  }

  /** Circular progress used for the per-turn timer around an avatar. */
  function timerRing(size, stroke, color, progress, dim) {
    var r = (size - stroke) / 2 - 1;
    var c = 2 * Math.PI * r;
    var offset = c - c * Math.max(0, Math.min(1, progress));
    var mid = size / 2;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
      '<circle cx="' + mid + '" cy="' + mid + '" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="' + stroke + '"/>' +
      '<circle cx="' + mid + '" cy="' + mid + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="' + stroke + '"' +
      ' stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '"' +
      ' transform="rotate(-90 ' + mid + ' ' + mid + ')" opacity="' + (dim ? '.15' : '1') + '" data-bind="ring"/></svg>';
  }

  function avatar(seed, cls, glyph) {
    var i = ((seed % AVATARS.length) + AVATARS.length) % AVATARS.length;
    return '<div class="' + cx('avatar', cls) + '" style="background:' + AVATARS[i] + '">' +
      esc(glyph == null ? GLYPHS[i] : glyph) + '</div>';
  }

  function backButton(to) {
    return '<button class="btn btn--icon" data-act="go:' + to + '" aria-label="ย้อนกลับ">‹</button>';
  }

  function topbar(title, back) {
    return '<div class="topbar">' + backButton(back) +
      '<span class="topbar__title">' + esc(title) + '</span>' +
      '<span class="topbar__spacer"></span></div>';
  }

  function clockText(seconds) {
    if (seconds == null) return '∞';
    var s = Math.max(0, seconds | 0);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  /* ======================================================================
     01 · Splash
     ====================================================================== */

  function splash() {
    var tiles = [
      ['', ''], ['o', 'O'], ['', ''],
      ['x', 'X'], ['hi', 'X'], ['', ''],
      ['o', 'O'], ['', ''], ['x', 'X']
    ];
    return '<div class="screen screen--center splash">' +
      '<div class="splash__glow-a"></div><div class="splash__glow-b"></div>' +
      '<div class="logo-grid">' + tiles.map(function (t) {
        return '<i class="' + t[0] + '">' + t[1] + '</i>';
      }).join('') + '</div>' +
      '<h1>XO <em>ARENA</em></h1>' +
      '<p class="th">เกม XO ออนไลน์ ตัวต่อตัว<br>หาคู่แข่งได้ในไม่กี่วินาที</p>' +
      '<button class="btn btn--primary btn--lg btn--cta" data-act="go:login">เริ่มเล่น</button>' +
      '<p class="splash__fine th">การเริ่มเล่นถือว่ายอมรับเงื่อนไขการใช้งาน</p>' +
      '</div>';
  }

  /* ======================================================================
     02 · Login
     ====================================================================== */

  function login(s) {
    var st = s.emailState || 'idle';
    var loading = st === 'loading';
    var error = st === 'error';
    return '<form class="screen screen--pad" data-act="submit:login" novalidate>' +
      backButton('splash') +
      '<h2 class="t-title th" style="margin:32px 0 8px">เข้าสู่ระบบ</h2>' +
      '<p class="t-body th" style="margin:0 0 32px">กรอกอีเมลของคุณ เราจะส่งรหัส 6 หลักไปให้</p>' +
      '<label class="t-overline th" for="xo-email">อีเมล</label>' +
      '<div class="' + cx('field', error && 'is-error', st === 'focused' && 'is-focused') + '" style="margin-top:10px">' +
        '<span class="field__icon"></span>' +
        // The "focused" variant is a static spec state, so it draws the caret
        // itself; the live field relies on the browser's own :focus-within.
        (st === 'focused'
          ? '<span class="t-mono" style="font-size:16px">' + esc(s.email || '') + '</span><span class="caret"></span>'
          : '<input id="xo-email" data-in="email" type="email" inputmode="email" autocomplete="email" ' +
            'spellcheck="false" placeholder="you@email.com" value="' + esc(s.email || '') + '">') +
      '</div>' +
      (error
        ? '<p class="error th">รูปแบบอีเมลไม่ถูกต้อง ลองใหม่อีกครั้ง</p>'
        : '<p class="hint th">ใช้อีเมลจริง เพื่อกู้บัญชีได้ภายหลัง</p>') +
      '<button class="btn btn--primary btn--lg btn--full btn--push" type="submit"' + (loading ? ' disabled' : '') + '>' +
        when(loading, '<span class="spinner"></span>') +
        (loading ? 'กำลังส่งรหัส…' : 'ส่งรหัสยืนยัน') +
      '</button></form>';
  }

  /* ======================================================================
     03 · OTP
     ====================================================================== */

  function otp(s) {
    var value = String(s.otp || '');
    var err = !!s.otpError;
    var boxes = '';
    for (var i = 0; i < 6; i++) {
      var active = !err && i === Math.min(value.length, 5);
      boxes += '<b class="' + (active ? 'is-active' : '') + '">' + esc(value[i] || '') + '</b>';
    }
    return '<form class="screen screen--pad" data-act="submit:otp" novalidate>' +
      backButton('login') +
      '<h2 class="t-title th" style="margin:32px 0 8px">ยืนยันรหัส</h2>' +
      '<p class="t-body th" style="margin:0 0 34px">ส่งรหัสไปที่ ' +
        '<span class="t-mono" style="color:var(--text);font-size:13px">' + esc(s.email || 'you@email.com') + '</span></p>' +
      '<div class="codewrap">' +
        '<div class="' + cx('codebox', err && 'is-error') + '">' + boxes + '</div>' +
        '<input data-in="otp" type="text" inputmode="numeric" autocomplete="one-time-code" ' +
          'maxlength="6" pattern="[0-9]*" aria-label="รหัสยืนยัน 6 หลัก" value="' + esc(value) + '">' +
      '</div>' +
      when(err, '<p class="error th">รหัสไม่ถูกต้อง เหลืออีก ' + (s.otpTriesLeft == null ? 2 : s.otpTriesLeft) + ' ครั้ง</p>') +
      when(s.linkFallback,
        '<p class="hint th" style="margin-top:16px">ถ้าอีเมลส่งมาเป็นลิงก์แทนตัวเลข ' +
        'กดลิงก์นั้นได้เลย ระบบจะพากลับมาเข้าสู่ระบบให้เอง</p>') +
      '<div class="resend th"><span>ยังไม่ได้รับรหัส?</span>' +
        (s.resendIn > 0
          ? '<span style="color:var(--text-faint)">ส่งใหม่ใน</span><b class="t-mono">' + clockText(s.resendIn).padStart(5, '0') + '</b>'
          : '<button type="button" data-act="resend-otp">ส่งรหัสใหม่</button>') +
      '</div>' +
      '<button class="btn btn--primary btn--lg btn--full btn--push" type="submit">ยืนยัน</button>' +
      '</form>';
  }

  /* ======================================================================
     04 · Setup profile
     ====================================================================== */

  function setup(s) {
    var name = s.name || '';
    var picks = AVATARS.map(function (bg, i) {
      return '<button type="button" data-act="avatar:' + i + '" aria-pressed="' + (i === s.avatar) + '"' +
        ' style="background:' + bg + '" aria-label="อวตารแบบที่ ' + (i + 1) + '">' + GLYPHS[i] + '</button>';
    }).join('');

    return '<form class="screen screen--pad" data-act="submit:profile" novalidate style="overflow:hidden">' +
      '<h2 class="t-title-sm th" style="margin:16px 0 6px">ตั้งค่าโปรไฟล์</h2>' +
      '<p class="t-body th" style="margin:0 0 24px">อีก 1 ขั้นตอนก่อนลงสนาม</p>' +
      '<label class="t-overline th" for="xo-name">ชื่อที่แสดง</label>' +
      '<div class="field field--text" style="margin-top:10px;height:56px">' +
        '<input id="xo-name" data-in="name" maxlength="16" autocomplete="nickname" placeholder="ตั้งชื่อของคุณ" value="' + esc(name) + '">' +
        '<span class="field__count">' + name.length + '/16</span>' +
      '</div>' +
      '<label class="t-overline th" style="margin-top:26px">เลือกอวตาร</label>' +
      '<div class="avatar-picker">' + picks + '</div>' +
      '<label class="t-overline th" style="margin-top:26px">สัญลักษณ์ที่ชอบ</label>' +
      '<div class="sym-picker">' +
        '<button type="button" class="sym-x" data-act="sym:X" aria-pressed="' + (s.sym === 'X') + '">' +
          '<span>X</span><small class="th">เดินก่อนเสมอ</small></button>' +
        '<button type="button" class="sym-o" data-act="sym:O" aria-pressed="' + (s.sym === 'O') + '">' +
          '<span>O</span><small class="th">รับมือก่อน</small></button>' +
      '</div>' +
      '<button class="btn btn--primary btn--lg btn--full btn--push" type="submit">เข้าสู่ Arena</button>' +
      '</form>';
  }

  /* ======================================================================
     05 · Lobby
     ====================================================================== */

  function lobby(s) {
    var st = s.stats || { w: 0, l: 0, d: 0 };
    var total = st.w + st.l + st.d;
    var rate = total ? Math.round(st.w / total * 100) : 0;

    return '<div class="screen screen--pad20" style="overflow:hidden">' +
      '<div class="lobby__head">' +
        avatar(s.avatar || 0, '', (s.name || 'N')[0].toUpperCase()) +
        '<div style="flex:1">' +
          '<div class="lobby__hello th">ยินดีต้อนรับกลับ</div>' +
          '<div class="lobby__name">' + esc(s.name || 'ผู้เล่น') + '</div>' +
        '</div>' +
        '<button class="btn btn--icon is-lg" data-act="go:leaderboard" aria-label="Leaderboard" ' +
          'style="display:flex;align-items:flex-end;justify-content:center;gap:2px;padding-bottom:13px">' +
          '<span style="width:3px;height:8px;background:var(--text-faint);border-radius:1px"></span>' +
          '<span style="width:3px;height:14px;background:var(--amber);border-radius:1px"></span>' +
          '<span style="width:3px;height:11px;background:var(--text-faint);border-radius:1px"></span>' +
        '</button>' +
        '<button class="btn btn--icon is-lg" data-act="go:stats" aria-label="โปรไฟล์">⌄</button>' +
      '</div>' +

      '<div class="card statcard">' +
        '<div class="ring">' + timerRing(62, 7, 'var(--x)', rate / 100) +
          '<div class="ring__label">' + rate + '<small>%</small></div></div>' +
        '<div class="statcard__nums">' +
          '<div><b class="n-win">' + st.w + '</b><span class="th">ชนะ</span></div>' +
          '<div><b class="n-lose">' + st.l + '</b><span class="th">แพ้</span></div>' +
          '<div><b class="n-draw">' + st.d + '</b><span class="th">เสมอ</span></div>' +
        '</div>' +
      '</div>' +

      '<button class="quickmatch" data-act="quick-match">' +
        '<div class="quickmatch__title th">Quick Match</div>' +
        '<div class="quickmatch__sub th">จับคู่อัตโนมัติกับผู้เล่นระดับใกล้กัน</div>' +
        '<div class="quickmatch__live th"><i></i>' + (s.online || '1,248') + ' คนออนไลน์</div>' +
      '</button>' +

      '<div class="tiles">' +
        '<button class="tile" data-act="create-room">' +
          '<div class="tile__icon tile__icon--o">+</div>' +
          '<div class="tile__title th">สร้างห้อง</div>' +
          '<div class="tile__sub th">แชร์โค้ดให้เพื่อน</div></button>' +
        '<button class="tile" data-act="go:join">' +
          '<div class="tile__icon tile__icon--a">#</div>' +
          '<div class="tile__title th">เข้าร่วม</div>' +
          '<div class="tile__sub th">ใส่โค้ด 6 ตัว</div></button>' +
      '</div>' +

      '<div class="footer-actions">' +
        '<button class="btn btn--outline btn--md th" data-act="go:leaderboard">Leaderboard</button>' +
        '<button class="btn btn--outline btn--md th" data-act="go:stats">โปรไฟล์</button>' +
      '</div></div>';
  }

  /* ======================================================================
     06 · Join room
     ====================================================================== */

  function join(s) {
    var value = String(s.code || '').toUpperCase();
    var err = s.joinError === 'notfound';
    var warn = s.joinError === 'full';
    var boxes = '';
    for (var i = 0; i < 6; i++) {
      var active = !err && !warn && i === Math.min(value.length, 5);
      boxes += '<b class="' + (active ? 'is-active' : '') + '">' + esc(value[i] || '') + '</b>';
    }
    return '<form class="screen screen--pad" data-act="submit:join" novalidate>' +
      backButton('lobby') +
      '<h2 class="t-title th" style="margin:32px 0 8px">เข้าร่วมห้อง</h2>' +
      '<p class="t-body th" style="margin:0 0 34px">ขอโค้ด 6 ตัวอักษรจากเพื่อนของคุณ</p>' +
      '<div class="codewrap">' +
        '<div class="' + cx('codebox', 'codebox--code', err && 'is-error', warn && 'is-warn') + '">' + boxes + '</div>' +
        '<input data-in="code" type="text" maxlength="6" autocapitalize="characters" autocomplete="off" ' +
          'spellcheck="false" aria-label="โค้ดห้อง 6 ตัวอักษร" value="' + esc(value) + '">' +
      '</div>' +
      when(err, '<div class="notice notice--error" style="margin-top:18px"><span class="notice__mark">!</span>' +
        '<div><div class="notice__title th">ไม่พบห้องนี้</div>' +
        '<div class="notice__body th">โค้ดอาจหมดอายุแล้ว ลองขอโค้ดใหม่</div></div></div>') +
      when(warn, '<div class="notice notice--warn" style="margin-top:18px"><span class="notice__mark">!</span>' +
        '<div><div class="notice__title th">ห้องเต็มแล้ว</div>' +
        '<div class="notice__body th">มีผู้เล่นครบ 2 คน ลอง Quick Match แทน</div></div></div>') +
      '<button class="btn btn--primary btn--lg btn--full btn--push" type="submit">เข้าร่วม</button>' +
      '</form>';
  }

  /* ======================================================================
     07 · Waiting room
     ====================================================================== */

  function waiting(s) {
    var code = s.roomCode || 'KX72QM';
    var opponentIn = !!s.opponentJoined;

    function seg(name, options, current) {
      return '<div class="segment' + (name === 'best' ? ' segment--ui' : '') + '">' + options.map(function (o) {
        return '<button type="button" data-act="' + name + ':' + o.v + '" aria-pressed="' +
          (o.v === current) + '">' + esc(o.label) + '</button>';
      }).join('') + '</div>';
    }

    return '<div class="screen screen--pad20" style="overflow:hidden">' +
      topbar('ห้องส่วนตัว', 'lobby') +
      '<div class="card card--lg roomcode" style="margin-top:22px">' +
        '<div class="roomcode__label th">Room code</div>' +
        '<div class="roomcode__value">' + esc(code.slice(0, 3)) + ' ' + esc(code.slice(3)) + '</div>' +
        '<div class="roomcode__actions">' +
          '<button class="btn btn--secondary btn--sm th" data-act="copy-code">คัดลอกโค้ด</button>' +
          '<button class="btn btn--tonal btn--sm th" data-act="share-link">แชร์ลิงก์</button>' +
        '</div>' +
      '</div>' +

      '<div class="versus">' +
        '<div class="versus__slot">' + avatar(s.avatar || 0, 'avatar--md', (s.name || 'N')[0].toUpperCase()) +
          '<div class="versus__name">' + esc(s.name || 'คุณ') + '</div>' +
          '<div class="versus__role th">เจ้าของห้อง · ' + esc(s.sym || 'X') + '</div></div>' +
        '<div class="versus__vs">VS</div>' +
        (opponentIn
          ? '<div class="versus__slot" style="border-color:rgba(255,122,89,.25)">' +
              avatar(1, 'avatar--md avatar--o', 'K') +
              '<div class="versus__name">KittyMaster</div>' +
              '<div class="versus__role th" style="color:var(--o)">พร้อมแล้ว · ' + (s.sym === 'X' ? 'O' : 'X') + '</div></div>'
          : '<div class="versus__slot versus__slot--empty">' +
              '<div class="avatar avatar--md avatar--skeleton" style="margin:0 auto"></div>' +
              '<div class="versus__skel-name"></div>' +
              '<div class="versus__waiting th">รอคู่แข่ง…</div></div>') +
      '</div>' +

      '<div style="margin-top:20px">' +
        '<div class="t-overline th">เวลาต่อตา</div>' +
        seg('tpt', [{ v: 10, label: '10s' }, { v: 30, label: '30s' }, { v: 0, label: 'ไม่จำกัด' }], s.turnTime) +
        '<div class="t-overline th" style="margin-top:18px">จำนวนเกม</div>' +
        seg('best', [{ v: 1, label: 'Best of 1' }, { v: 3, label: 'Best of 3' }, { v: 5, label: 'Best of 5' }], s.best) +
      '</div>' +

      // Only the room owner starts the match; the guest waits for them.
      (function () {
        var guest = s.isHost === false;
        var canStart = opponentIn && !guest;
        var label = !opponentIn ? 'รอผู้เล่นอีก 1 คน'
          : guest ? 'รอเจ้าของห้องเริ่มเกม' : 'เริ่มเกม';
        return '<button class="btn btn--primary btn--lg btn--full btn--push" data-act="start-game"' +
          (canStart ? '' : ' disabled') + '>' + label + '</button>';
      })() +
      '</div>';
  }

  /* ======================================================================
     08 · Matchmaking
     ====================================================================== */

  function matchmaking(s) {
    return '<div class="screen screen--center">' +
      '<div class="radar"><i></i><i></i><i></i>' +
        '<div class="radar__core">' + esc(s.sym || 'X') + '</div></div>' +
      '<h2 class="th" style="margin:44px 0 0;font:600 24px/1.2 var(--font-th)">กำลังหาคู่แข่ง</h2>' +
      '<p class="t-caption th" style="margin:10px 0 0">จับคู่กับผู้เล่นเรตติ้งใกล้เคียง ' +
        ((s.stats && s.stats.rating) || 1240) + ' ± 80</p>' +
      '<div class="matchclock" data-bind="matchclock">' + clockText(s.searchFor || 0).padStart(5, '0') + '</div>' +
      '<div class="dots"><i></i><i></i><i></i></div>' +
      when(s.offerAi,
        '<div class="matchhint th">ยังไม่มีคู่แข่งที่เรตใกล้กันตอนนี้</div>' +
        '<button class="btn btn--tonal btn--full th" style="margin-top:12px;height:50px;border-radius:17px" ' +
          'data-act="play-ai">ซ้อมกับ AI แทน</button>') +
      '<button class="btn btn--outline btn--full th" style="margin-top:' + (s.offerAi ? '10px' : '56px') +
        ';height:52px;border-radius:17px" data-act="go:lobby">ยกเลิกการค้นหา</button>' +
      '</div>';
  }

  /* ======================================================================
     09 · Game board  (+ 10 Result overlay, E1/E2 edge banners)
     ====================================================================== */

  function boardCells(s, opts) {
    opts = opts || {};
    var size = opts.size;
    var drawn = s.drawn || {};
    var myTurn = isMyTurn(s);
    var out = '';
    for (var i = 0; i < 9; i++) {
      var m = s.board[i];
      var isWin = s.line && s.line.indexOf(i) >= 0;
      var playable = !m && myTurn && !s.winner;
      var cls = cx('cell',
        playable && 'is-playable',
        isWin && (m === 'X' ? 'is-win-x' : 'is-win-o'));
      var inner = m
        ? mark(m, { size: size, glow: isWin, animate: !drawn[i] })
        : (playable ? '<span class="cell__ghost">' + mark(s.sym || 'X', { size: size, ghost: true }) + '</span>' : '');
      out += '<button class="' + cls + '" style="position:relative" ' +
        (playable ? 'data-act="play:' + i + '"' : 'disabled') +
        ' aria-label="ช่อง ' + G.label(i) + (m ? ' — ' + m : ' ว่าง') + '">' + inner + '</button>';
    }
    return out;
  }

  function isMyTurn(s) {
    return !s.winner && !s.thinking && s.turn === (s.sym || 'X');
  }

  function winLineHtml(s) {
    if (!s.line) return '';
    var g = G.winLine(s.line);
    var color = s.board[s.line[0]] === 'X' ? 'var(--x)' : 'var(--o)';
    return '<div class="winline" style="left:' + (g.left * 100).toFixed(3) + '%;top:' + (g.top * 100).toFixed(3) +
      '%;width:' + (g.length * 100).toFixed(3) + '%;background:' + color +
      ';box-shadow:0 0 22px ' + color + ';--a:' + g.angle.toFixed(2) + 'deg"></div>';
  }

  function playerBar(s, who) {
    var mine = who === 'me';
    var sym = mine ? (s.sym || 'X') : (s.sym === 'O' ? 'X' : 'O');
    var active = !s.winner && s.turn === sym;
    var color = sym === 'X' ? 'var(--x)' : 'var(--o)';
    var limit = s.turnTime || 0;
    var progress = limit ? Math.max(0, s.tick || 0) / limit : 1;

    var status;
    if (mine) {
      status = 'คุณ · เรต ' + ((s.stats && s.stats.rating) || 1240);
    } else if (s.disconnect) {
      status = 'หลุดการเชื่อมต่อ';
    } else if (s.thinking) {
      status = 'กำลังคิด…';
    } else {
      status = 'เรต ' + (s.oppRating || 1198);
    }

    var statusColor = (!mine && s.disconnect) ? 'var(--lose)'
      : (!mine && s.thinking) ? 'var(--o)' : 'var(--text-dim)';

    return '<div class="' + cx('playerbar', active && (sym === 'X' ? 'is-active-x' : 'is-active-o')) +
        '" data-bar="' + who + '">' +
      '<div class="playerbar__avatar">' +
        timerRing(46, 3, color, active && limit ? progress : 0, !active) +
        (mine
          ? avatar(s.avatar || 0, '', (s.name || 'N')[0].toUpperCase())
          : '<div class="avatar avatar--o" style="position:absolute;inset:6px;width:auto;height:auto;border-radius:13px;font-size:15px">K</div>') +
      '</div>' +
      '<div class="playerbar__main"><div class="playerbar__name">' +
        '<span>' + esc(mine ? (s.name || 'คุณ') : (s.oppName || 'KittyMaster')) + '</span>' +
        '<span class="badge badge--' + sym.toLowerCase() + '">' + sym + '</span></div>' +
        '<div class="playerbar__status th" style="color:' + statusColor + '">' + esc(status) + '</div></div>' +
      '<div class="playerbar__score"><b style="color:' + color + '">' + (mine ? s.me : s.opp) + '</b>' +
        '<span class="th">' + (mine ? 'Best of ' + s.best : 'เกมที่ชนะ') + '</span></div>' +
      '</div>';
  }

  function turnBar(s) {
    var myTurn = isMyTurn(s);
    var label, color;
    if (s.timedOut) { label = 'หมดเวลา — เสียตา'; color = 'var(--amber)'; }
    else if (s.thinking) { label = 'คู่แข่งกำลังคิด…'; color = 'var(--o)'; }
    else if (myTurn) { label = 'ตาคุณ'; color = 'var(--x)'; }
    else { label = 'รอคู่แข่ง'; color = 'var(--o)'; }

    var low = s.turnTime && s.tick <= 5;
    return '<div class="turnbar">' +
      '<span class="dot dot--pulse" style="background:' + color + '"></span>' +
      '<span class="turnbar__label th" style="color:' + color + '">' + label + '</span>' +
      '<span class="' + cx('turnbar__clock', low && 'is-low') + '" data-bind="clock">' +
        (s.turnTime ? clockText(s.tick) : '∞') + '</span></div>';
  }

  function seriesDots(s) {
    var best = s.best || 3;
    var out = '';
    for (var i = 0; i < best; i++) {
      var r = (s.series || [])[i];
      out += '<i class="' + (r ? r.toLowerCase() : '') + '"></i>';
    }
    return '<div class="series">' + out + '</div>';
  }

  function resultOverlay(s) {
    var w = s.winner;
    var byForfeit = s.resultReason === 'forfeit';
    var title = w === 'draw' ? 'เสมอ' : (w === (s.sym || 'X') ? 'คุณชนะ!' : 'คุณแพ้');
    var color = w === 'draw' ? 'var(--text-muted)' : (w === (s.sym || 'X') ? 'var(--win)' : 'var(--lose)');
    var icon = w === 'draw' ? '=' : (w === (s.sym || 'X') ? '★' : '✕');
    var iconBg = w === 'draw' ? 'rgba(124,135,166,.14)' : (w === (s.sym || 'X') ? 'var(--win-soft)' : 'var(--lose-soft)');
    var delta = w === 'draw' ? G.RATING.draw
      : (w === (s.sym || 'X') ? (byForfeit ? G.RATING.forfeitWin : G.RATING.win) : G.RATING.lose);
    var sub = w === 'draw' ? 'ไม่มีใครยอมใคร ลองอีกตาไหม'
      : (w === (s.sym || 'X')
        ? (byForfeit ? 'คู่แข่งยอมแพ้ เรตติ้ง +' + G.RATING.forfeitWin : 'อ่านเกมขาดมาก เรตติ้ง +' + G.RATING.win)
        : 'คู่แข่งอ่านเกมได้ เรตติ้ง −' + Math.abs(G.RATING.lose));
    var seriesOver = s.seriesOver;

    return '<div class="modal-host"><div class="modal">' +
      '<div class="result__icon" style="background:' + iconBg + ';color:' + color + '">' + icon + '</div>' +
      '<h3 class="result__title th" style="color:' + color + '">' + title + '</h3>' +
      '<p class="result__sub th">' + esc(sub) + '</p>' +
      '<div class="result__score">' +
        '<div><b style="color:var(--x)">' + s.me + '</b><span class="th">คุณ</span></div>' +
        '<span class="result__dash">–</span>' +
        '<div><b style="color:var(--o)">' + s.opp + '</b><span class="th">คู่แข่ง</span></div>' +
      '</div>' +
      seriesDots(s) +
      when(seriesOver, '<p class="result__sub th" style="margin:-10px 0 18px">' +
        (s.me > s.opp ? 'คุณชนะซีรีส์ Best of ' + s.best : 'คู่แข่งชนะซีรีส์ Best of ' + s.best) + '</p>') +
      (s.rematch === 'pending'
        ? '<div class="pending"><span class="spinner spinner--sm spinner--x"></span>' +
          '<span class="th">รอคู่แข่งตอบรับ… ' + clockText(s.rematchIn || 9).padStart(5, '0') + '</span></div>'
        : '<button class="btn btn--primary btn--full th" style="height:52px;border-radius:17px" data-act="rematch">' +
          (seriesOver ? 'เล่นซีรีส์ใหม่' : 'เล่นเกมต่อไป') + '</button>') +
      '<button class="btn btn--outline btn--full th" style="margin-top:10px;height:50px;border-radius:17px" ' +
        'data-act="go:lobby">กลับ Lobby</button>' +
      '<span class="sr-only">เรตติ้งเปลี่ยน ' + delta + '</span>' +
      '</div></div>';
  }

  function game(s) {
    return '<div class="screen game">' +
      when(s.reconnect, '<div class="banner banner--warn"><span class="spinner spinner--sm spinner--amber"></span>' +
        '<span class="th">กำลังเชื่อมต่อใหม่…</span></div>') +
      playerBar(s, 'opp') +
      when(s.disconnect, '<div class="banner banner--error">' +
        '<span class="th">คู่แข่งหลุดการเชื่อมต่อ</span>' +
        '<b data-bind="dcclock">' + clockText(s.disconnectIn || 24).padStart(5, '0') + '</b></div>') +
      turnBar(s) +
      '<div class="' + cx('board-wrap', s.winner && 'is-blurred') + '">' +
        '<div class="board">' + boardCells(s) + '</div>' +
        winLineHtml(s) +
      '</div>' +
      when(s.react, '<div class="reaction">' + esc(s.react) + '</div>') +
      playerBar(s, 'me') +
      '<div class="actionbar">' +
        '<div class="emoji-row">' + EMOJIS.map(function (e) {
          return '<button data-act="react:' + e + '" aria-label="ส่งอิโมจิ ' + e + '">' + e + '</button>';
        }).join('') + '</div>' +
        '<button class="btn btn--danger btn--sm th" data-act="surrender">ยอมแพ้</button>' +
      '</div>' +
      when(s.winner, resultOverlay(s)) +
      '</div>';
  }

  /* ======================================================================
     11 · Profile / stats
     ====================================================================== */

  function stats(s) {
    var st = s.stats || { w: 0, l: 0, d: 0, rating: 1240 };
    var total = st.w + st.l + st.d;
    var history = s.history || [];
    var bars = s.trend || [42, 55, 48, 63, 58, 71, 66, 68];
    var head = '<div class="screen screen--pad20" style="overflow:hidden">' +
      topbar('โปรไฟล์', 'lobby') +
      '<div class="profile__head">' + avatar(s.avatar || 0, 'avatar--lg', (s.name || 'N')[0].toUpperCase()) +
        '<div><div class="profile__name">' + esc(s.name || 'ผู้เล่น') + '</div>' +
        '<div class="profile__mail">' + esc(s.email || 'you@email.com') + '</div>' +
        '<div class="profile__badge"><span class="badge badge--rating">RATING ' + st.rating + '</span></div></div></div>' +
      '<div class="statgrid">' +
        '<div><b class="n-win">' + st.w + '</b><span class="th">ชนะ</span></div>' +
        '<div><b class="n-lose">' + st.l + '</b><span class="th">แพ้</span></div>' +
        '<div><b class="n-draw">' + st.d + '</b><span class="th">เสมอ</span></div>' +
        '<div><b style="color:var(--x)">' + (total ? Math.round(st.w / total * 100) + '%' : '—') + '</b>' +
          '<span class="th">win rate</span></div>' +
      '</div>';

    var settings =
      '<div class="settings">' +
        '<span class="th">ธีม</span>' +
        '<button class="btn btn--secondary btn--sm th" data-act="theme">' +
          (s.theme === 'light' ? '🌙 โหมดมืด' : '☀︎ โหมดสว่าง') + '</button>' +
      '</div>';

    if (!history.length) {
      return head +
        '<div class="empty"><div class="empty__icon">—</div>' +
        '<div class="empty__title th">ยังไม่มีประวัติการเล่น</div>' +
        '<div class="empty__body th">เกมแรกของคุณจะมาอยู่ตรงนี้ พร้อมผลการแข่งและคู่แข่ง</div>' +
        '<button class="btn btn--tonal th" style="height:46px;padding:0 24px;border-radius:15px" ' +
          'data-act="quick-match">เล่นเกมแรก</button></div>' + settings +
        '<button class="btn btn--full th" style="margin-top:12px;height:50px;border-radius:17px;' +
          'border:1px solid rgba(255,77,109,.25);color:var(--lose)" data-act="logout">ออกจากระบบ</button></div>';
    }

    return head +
      '<div class="card trend">' +
        '<div class="trend__head"><span class="th">Win rate 8 สัปดาห์</span>' +
          '<b class="t-mono">' + (s.trendDelta || '+12%') + '</b></div>' +
        '<div class="trend__bars">' + bars.map(function (h) {
          return '<i class="' + (h >= 66 ? 'hi' : '') + '" style="height:' + h + '%"></i>';
        }).join('') + '</div>' +
      '</div>' +
      '<div style="margin-top:16px" class="t-caption th">' + history.length + ' เกมล่าสุด</div>' +
      '<div class="history">' + history.map(function (h) {
        return '<div class="history__row"><span class="history__r ' + h.r + '">' + h.r + '</span>' +
          '<span class="history__opp">' + esc(h.opp) + '</span>' +
          '<span class="history__t">' + esc(h.t) + '</span></div>';
      }).join('') + '</div>' + settings +
      '<button class="btn btn--full th" style="margin-top:12px;height:50px;border-radius:17px;' +
        'border:1px solid rgba(255,77,109,.25);color:var(--lose)" data-act="logout">ออกจากระบบ</button></div>';
  }

  /* ======================================================================
     12 · Leaderboard
     ====================================================================== */

  var RANK_WEEK = [
    ['Grid_Ronin', 2480], ['ploy_88', 2310], ['mint.o', 2190], ['SomchaiX', 2044],
    ['—you—', 1980], ['anon_4412', 1877], ['KittyMaster', 1802], ['zeroSum', 1744], ['nine_lives', 1690]
  ];
  var RANK_ALL = [
    ['Grid_Ronin', 9820], ['mint.o', 9105], ['zeroSum', 8744], ['ploy_88', 8390],
    ['SomchaiX', 8012], ['—you—', 7740], ['KittyMaster', 7318], ['anon_4412', 7104], ['nine_lives', 6880]
  ];

  function leaderboard(s) {
    var head = '<div class="screen screen--pad20" style="overflow:hidden">' +
      topbar('Leaderboard', 'lobby') +
      '<div class="tabs" role="tablist">' +
        '<button role="tab" class="th" data-act="tab:week" aria-selected="' + (s.tab !== 'all') + '">สัปดาห์นี้</button>' +
        '<button role="tab" class="th" data-act="tab:all" aria-selected="' + (s.tab === 'all') + '">ตลอดกาล</button>' +
      '</div>';

    if (s.lbEmpty) {
      return head +
        '<div class="empty"><div class="empty__icon">—</div>' +
        '<div class="empty__title th">ยังไม่มีอันดับสัปดาห์นี้</div>' +
        '<div class="empty__body th">เล่นให้ครบ 3 เกมเพื่อเข้าสู่ตารางอันดับ</div>' +
        '<button class="btn btn--tonal th" style="height:46px;padding:0 24px;border-radius:15px" ' +
          'data-act="quick-match">เล่น Quick Match</button></div></div>';
    }

    // `s.ranks` is the live table when signed in; otherwise the demo data.
    var source = s.ranks || (s.tab === 'all' ? RANK_ALL : RANK_WEEK).map(function (r) {
      return { display_name: r[0] === '—you—' ? (s.name || 'คุณ') : r[0], rating: r[1], me: r[0] === '—you—' };
    });

    var rows = source.map(function (r, i) {
      var isMe = r.me != null ? r.me : (r.id && r.id === s.userId);
      var name = r.display_name || 'ผู้เล่น';
      return '<div class="' + cx('rank', isMe && 'is-me', i === 0 && 'is-first') + '">' +
        '<span class="rank__n">' + (i + 1) + '</span>' +
        avatar(r.avatar != null ? r.avatar : i, 'avatar--sm', name[0].toUpperCase()) +
        '<span class="rank__name">' + esc(name) + '</span>' +
        '<span class="rank__pts">' + r.rating + '</span></div>';
    }).join('');

    return head + '<div class="ranks">' + rows + '</div></div>';
  }

  /* ======================================================================
     Edge · win by forfeit
     ====================================================================== */

  function forfeit(s) {
    return '<div class="screen screen--center forfeit">' +
      '<div class="forfeit__icon">✓</div>' +
      '<h2 class="th">ชนะโดยปริยาย</h2>' +
      '<p class="th">' + esc(s.oppName || 'KittyMaster') + ' ออกจากเกมและไม่กลับมาภายใน 30 วินาที<br>' +
        'ระบบตัดสินให้คุณเป็นผู้ชนะ</p>' +
      '<div class="forfeit__rating th">เรตติ้ง +' + G.RATING.forfeitWin + ' (ลดลงจากปกติเมื่อชนะแบบ forfeit)</div>' +
      '<button class="btn btn--primary btn--lg th" data-act="go:lobby">กลับ Lobby</button>' +
      '</div>';
  }

  /* ======================================================================
     Composition
     ====================================================================== */

  var SCREENS = {
    splash: splash, login: login, otp: otp, setup: setup, lobby: lobby,
    join: join, waiting: waiting, matchmaking: matchmaking, game: game,
    stats: stats, leaderboard: leaderboard, forfeit: forfeit
  };

  /**
   * `s.chrome` draws the simulated iOS status bar and home indicator. The UI
   * kit turns it on because its frames are device specs; the real app is a
   * responsive web page and turns it off.
   */
  function render(s) {
    var fn = SCREENS[s.nav] || splash;
    return when(s.chrome,
        '<div class="statusbar">' +
          '<span>' + esc(s.clock || '9:41') + '</span>' +
          '<span class="statusbar__battery"><i></i><b></b></span>' +
        '</div>') +
      fn(s) +
      '<div class="toast-host" data-toasts></div>' +
      when(s.chrome, '<div class="homebar"><span></span></div>');
  }

  /* ======================================================================
     Static seeds — how the gallery in the UI kit reproduces every state
     without running the game loop.  Mirrors the SEED table in the design.
     ====================================================================== */

  var SEED_BOARDS = {
    game:                ['X', 'O', '', '', 'X', '', 'O', '', ''],
    'game-thinking':     ['X', 'O', 'X', '', 'O', '', '', '', ''],
    'game-timeout':      ['X', '', 'O', '', 'X', '', '', 'O', ''],
    'game-disconnect':   ['X', 'O', '', '', 'X', '', '', '', ''],
    'game-reconnect':    ['X', 'O', '', '', 'X', 'O', '', '', ''],
    win:                 ['X', 'O', 'X', 'O', 'X', 'O', '', '', 'X'],
    lose:                ['O', 'X', 'X', 'X', 'O', '', '', '', 'O'],
    draw:                ['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X'],
    rematch:             ['X', 'O', 'X', 'O', 'X', 'O', '', '', 'X']
  };
  var SEED_LINES = { win: [0, 4, 8], rematch: [0, 4, 8], lose: [0, 4, 8] };

  var DEMO_HISTORY = [
    { r: 'W', opp: 'KittyMaster', t: '2 นาที' }, { r: 'W', opp: 'ploy_88', t: '14 นาที' },
    { r: 'L', opp: 'Grid_Ronin', t: '1 ชม.' }, { r: 'D', opp: 'anon_4412', t: '3 ชม.' },
    { r: 'W', opp: 'SomchaiX', t: 'เมื่อวาน' }, { r: 'W', opp: 'mint.o', t: 'เมื่อวาน' }
  ];

  function seed(id, variant) {
    var v = variant || '';
    var board = SEED_BOARDS[v] || SEED_BOARDS[id] || G.emptyBoard();
    var line = SEED_LINES[v] || null;
    var isResult = ['win', 'lose', 'draw', 'rematch'].indexOf(v) >= 0;
    var winner = v === 'win' ? 'X' : v === 'lose' ? 'O' : v === 'draw' ? 'draw' : null;
    var drawn = {};
    for (var i = 0; i < 9; i++) if (board[i]) drawn[i] = true;

    return {
      nav: id,
      variant: v,
      live: false,
      chrome: true,
      board: board,
      drawn: drawn,
      line: line,
      winner: winner,
      turn: ['game-thinking', 'game-timeout'].indexOf(v) >= 0 ? 'O' : 'X',
      thinking: v === 'game-thinking',
      timedOut: v === 'game-timeout',
      disconnect: v === 'game-disconnect',
      disconnectIn: 24,
      reconnect: v === 'game-reconnect',
      tick: v === 'game-timeout' ? 0 : 17,
      turnTime: 30,
      me: v === 'win' ? 2 : 1,
      opp: v === 'lose' ? 2 : 1,
      series: v === 'win' ? ['W', 'L', 'W'] : v === 'lose' ? ['W', 'L', 'L'] : ['W', 'L'],
      seriesOver: v === 'win' || v === 'lose',
      best: 3,
      rematch: v === 'rematch' ? 'pending' : 'idle',
      rematchIn: 9,
      resultReason: null,
      react: null,
      name: 'Nara.exe',
      email: v === 'error' && id === 'login' ? 'nara@icube' : v === 'focused' ? 'nara@' : 'nara@icube.co.th',
      avatar: 0,
      sym: 'X',
      oppName: 'KittyMaster',
      oppRating: 1198,
      roomCode: 'KX72QM',
      opponentJoined: false,
      emailState: v === 'error' ? 'error' : v === 'loading' ? 'loading' : v === 'focused' ? 'focused' : 'idle',
      otp: v === 'error' ? '492715' : '4927',
      otpError: v === 'error',
      otpTriesLeft: 2,
      resendIn: 42,
      code: (v === 'notfound' || v === 'full') ? 'QQ4T9Z' : 'KX72Q',
      joinError: v === 'notfound' ? 'notfound' : v === 'full' ? 'full' : '',
      tab: 'week',
      lbEmpty: id === 'leaderboard' && v === 'empty',
      stats: v === 'empty'
        ? { w: 0, l: 0, d: 0, rating: 1000 }
        : { w: 34, l: 12, d: 4, rating: 1240 },
      history: v === 'empty' ? [] : DEMO_HISTORY,
      searchFor: 7,
      isResultVariant: isResult
    };
  }

  root.XOScreens = {
    render: render,
    seed: seed,
    mark: mark,
    avatar: avatar,
    timerRing: timerRing,
    boardCells: boardCells,
    winLineHtml: winLineHtml,
    playerBar: playerBar,
    turnBar: turnBar,
    isMyTurn: isMyTurn,
    clockText: clockText,
    esc: esc,
    AVATARS: AVATARS,
    GLYPHS: GLYPHS,
    EMOJIS: EMOJIS
  };
})(typeof window !== 'undefined' ? window : globalThis);
