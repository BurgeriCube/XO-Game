/* ==========================================================================
   XO ARENA — network layer
   Everything that talks to Supabase lives here, so app.js never sees an SDK
   call and screens.js never learns that a server exists.

   `XONet.enabled` is false when assets/config.js is blank; the app then keeps
   using its local opponent. Nothing else in the codebase changes.

   The server owns the rules. This module only asks and reports — it never
   decides whether a move is legal or who won.
   ========================================================================== */

(function (root) {
  'use strict';

  var CFG = root.XO_CONFIG || {};
  var SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';

  var net = {
    enabled: !!(CFG.supabaseUrl && CFG.supabaseAnonKey),
    client: null,
    user: null,
    profile: null
  };

  function loadSdk() {
    if (root.supabase) return Promise.resolve(root.supabase);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = SDK_URL;
      s.onload = function () { resolve(root.supabase); };
      s.onerror = function () { reject(new Error('sdk_unreachable')); };
      document.head.appendChild(s);
    });
  }

  /**
   * Normalise a Supabase error into a single machine-readable string.
   *
   * The two sources disagree about where that string lives:
   *   · our SQL functions `raise exception 'room_full'` — PostgREST reports
   *     code P0001 and puts the useful part in `message`
   *   · GoTrue reports code `over_email_send_rate_limit` and puts prose in
   *     `message` ("email rate limit exceeded")
   * So: trust `code` unless it is the generic Postgres raise.
   */
  function unwrap(res) {
    if (!res.error) return res.data;

    var raw = res.error.message || 'request_failed';
    var code = res.error.code;
    var name = (!code || code === 'P0001') ? raw.trim() : code;

    var err = new Error(name);
    err.code = code;
    err.detail = raw;
    throw err;
  }

  /* ---- lifecycle -------------------------------------------------------- */

  net.init = function () {
    if (!net.enabled) return Promise.resolve(false);
    return loadSdk().then(function (sdk) {
      net.client = sdk.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: true }
      });
      return net.client.auth.getSession();
    }).then(function (res) {
      net.user = res.data.session ? res.data.session.user : null;
      return !!net.user;
    }).catch(function (e) {
      // A blocked CDN or an unreachable project must not take the game down.
      console.warn('[xo] online mode unavailable:', e.message);
      net.enabled = false;
      return false;
    });
  };

  /* ---- auth ------------------------------------------------------------- */

  /**
   * Fires on sign-in/sign-out, including the one that happens when the user
   * arrives back from clicking the link in the email. supabase-js parses the
   * tokens out of the URL itself; we just need to hear about it.
   */
  net.onAuthChange = function (cb) {
    if (!net.client) return;
    net.client.auth.onAuthStateChange(function (event, session) {
      net.user = session ? session.user : null;
      cb(event, net.user);
    });
  };

  net.sendOtp = function (email) {
    return net.client.auth.signInWithOtp({
      email: email,
      options: {
        shouldCreateUser: true,
        // Used only when the email carries a link rather than a code — which
        // is what Supabase's built-in SMTP sends, since its default templates
        // cannot be edited without custom SMTP.
        emailRedirectTo: location.origin + location.pathname
      }
    }).then(unwrap);
  };

  net.verifyOtp = function (email, token) {
    return net.client.auth.verifyOtp({ email: email, token: token, type: 'email' })
      .then(unwrap)
      .then(function (data) { net.user = data.user; return data.user; });
  };

  net.signOut = function () {
    net.profile = null;
    net.user = null;
    return net.client.auth.signOut();
  };

  /* ---- profile ---------------------------------------------------------- */

  net.loadProfile = function () {
    if (!net.user) return Promise.resolve(null);
    return net.client.from('profiles').select('*').eq('id', net.user.id).single()
      .then(unwrap)
      .then(function (p) { net.profile = p; return p; });
  };

  net.saveProfile = function (patch) {
    return net.client.from('profiles')
      .update({ display_name: patch.name, avatar: patch.avatar, symbol_pref: patch.sym })
      .eq('id', net.user.id).select().single()
      .then(unwrap)
      .then(function (p) { net.profile = p; return p; });
  };

  /* ---- rooms ------------------------------------------------------------ */

  function rpc(name, args) {
    return net.client.rpc(name, args || {}).then(unwrap);
  }

  net.createRoom = function (opts) {
    return rpc('create_room', {
      p_turn_seconds: opts.turnSeconds, p_best_of: opts.bestOf, p_symbol: opts.symbol
    });
  };

  net.joinRoom     = function (code)   { return rpc('join_room', { p_code: code }); };
  net.startSeries  = function (roomId) { return rpc('start_series', { p_room: roomId }); };
  net.nextGame     = function (roomId) { return rpc('next_game', { p_room: roomId }); };

  net.playMove     = function (gameId, cell) { return rpc('play_move', { p_game: gameId, p_cell: cell }); };
  net.claimTimeout = function (gameId) { return rpc('claim_timeout', { p_game: gameId }); };
  net.surrender    = function (gameId) { return rpc('surrender', { p_game: gameId }); };
  net.claimForfeit = function (gameId) { return rpc('claim_forfeit', { p_game: gameId }); };

  net.enqueue      = function () { return rpc('enqueue_quickmatch'); };
  net.dequeue      = function () { return rpc('dequeue_quickmatch'); };
  net.activeRoom   = function () { return rpc('my_active_room'); };
  net.heartbeat    = function () { return rpc('heartbeat'); };
  net.history      = function () { return rpc('my_history'); };

  net.seriesGames = function (roomId) {
    return net.client.from('games').select('series_no, game_no, winner')
      .eq('room_id', roomId)
      .order('series_no', { ascending: true }).order('game_no', { ascending: true })
      .then(unwrap);
  };

  net.currentGame = function (roomId) {
    return net.client.from('games').select('*')
      .eq('room_id', roomId).order('game_no', { ascending: false }).limit(1)
      .then(unwrap).then(function (rows) { return rows[0] || null; });
  };

  net.profileOf = function (id) {
    if (!id) return Promise.resolve(null);
    return net.client.from('profiles').select('display_name, avatar, rating').eq('id', id).single()
      .then(unwrap).catch(function () { return null; });
  };

  net.leaderboard = function () {
    return net.client.from('leaderboard').select('*').limit(20).then(unwrap);
  };

  /* ---- realtime --------------------------------------------------------- */

  /**
   * Watch one room. `onGame` fires on every server-side board change — it is
   * the only path by which the board ever updates in online mode.
   * `onGone` fires when the opponent's presence drops.
   * Returns a function that tears the subscription down.
   */
  net.watchRoom = function (roomId, handlers) {
    var ch = net.client.channel('room:' + roomId, {
      config: { presence: { key: net.user ? net.user.id : 'anon' } }
    });

    ch.on('postgres_changes',
      { event: '*', schema: 'public', table: 'games', filter: 'room_id=eq.' + roomId },
      function (payload) { if (handlers.onGame) handlers.onGame(payload.new); });

    ch.on('postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'rooms', filter: 'id=eq.' + roomId },
      function (payload) { if (handlers.onRoom) handlers.onRoom(payload.new); });

    ch.on('presence', { event: 'leave' }, function (e) {
      if (handlers.onGone && e.key !== (net.user && net.user.id)) handlers.onGone(e.key);
    });
    ch.on('presence', { event: 'join' }, function (e) {
      if (handlers.onBack && e.key !== (net.user && net.user.id)) handlers.onBack(e.key);
    });

    ch.subscribe(function (status) {
      if (status === 'SUBSCRIBED') ch.track({ at: new Date().toISOString() });
      if (handlers.onStatus) handlers.onStatus(status);
    });

    return function () { net.client.removeChannel(ch); };
  };

  root.XONet = net;
})(typeof window !== 'undefined' ? window : globalThis);
