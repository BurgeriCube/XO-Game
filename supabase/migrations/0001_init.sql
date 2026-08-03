-- ============================================================================
-- XO ARENA — schema, row level security and the authoritative game logic.
--
-- Every rule lives here, not in the browser. The client may only ask "play
-- cell N"; this file decides whether that is legal, who won, and when a turn
-- expired. A tampered client can do nothing a fair one could not.
--
-- Run once against a fresh Supabase project:
--   supabase db push          (or paste into the SQL editor)
-- ============================================================================

create extension if not exists pgcrypto;

-- ============================================================================
-- Tables
-- ============================================================================

create table if not exists profiles (
  id           uuid primary key references auth.users on delete cascade,
  display_name text        check (display_name is null
                                  or char_length(display_name) between 1 and 16),
  avatar       smallint    not null default 0 check (avatar between 0 and 9),
  symbol_pref  char(1)     not null default 'X' check (symbol_pref in ('X','O')),
  rating       int         not null default 1240 check (rating >= 800),
  wins         int         not null default 0,
  losses       int         not null default 0,
  draws        int         not null default 0,
  last_seen    timestamptz not null default now(),
  created_at   timestamptz not null default now()
);

comment on column profiles.display_name is
  'NULL means the account exists but has not finished the setup screen yet.';

create table if not exists rooms (
  id           uuid primary key default gen_random_uuid(),
  code         char(6)     not null unique,
  host         uuid        not null references profiles on delete cascade,
  guest        uuid        references profiles on delete set null,
  host_symbol  char(1)     not null default 'X' check (host_symbol in ('X','O')),
  turn_seconds int         not null default 30 check (turn_seconds in (0, 10, 30)),
  best_of      int         not null default 3  check (best_of in (1, 3, 5)),
  series_no    int         not null default 1,
  status       text        not null default 'waiting'
                           check (status in ('waiting','playing','done','abandoned')),
  is_quick     boolean     not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists rooms_host_idx  on rooms (host);
create index if not exists rooms_guest_idx on rooms (guest);

create table if not exists games (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid        not null references rooms on delete cascade,
  series_no     int         not null,
  game_no       int         not null,
  board         text        not null default '---------' check (char_length(board) = 9),
  turn          char(1)     not null default 'X' check (turn in ('X','O')),
  turn_deadline timestamptz,
  winner        text        check (winner in ('X','O','draw')),
  win_line      smallint[],
  end_reason    text        check (end_reason in ('line','draw','surrender','forfeit')),
  started_at    timestamptz not null default now(),
  ended_at      timestamptz,
  unique (room_id, series_no, game_no)
);

create index if not exists games_room_idx on games (room_id);

create table if not exists moves (
  game_id uuid        not null references games on delete cascade,
  seq     int         not null,
  player  uuid        not null references profiles on delete cascade,
  cell    smallint    not null check (cell between 0 and 8),
  symbol  char(1)     not null check (symbol in ('X','O')),
  at      timestamptz not null default now(),
  primary key (game_id, seq)
);

create table if not exists matchmaking_queue (
  user_id   uuid primary key references profiles on delete cascade,
  rating    int not null,
  joined_at timestamptz not null default now()
);

-- ============================================================================
-- New auth user -> bare profile. The setup screen fills in the rest.
-- ============================================================================

create or replace function handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- ============================================================================
-- Row level security
--
-- Reads are scoped to your own rooms. There are deliberately NO insert/update
-- policies on rooms, games or moves: all writes go through the SECURITY
-- DEFINER functions below, which is what makes the server authoritative.
-- ============================================================================

alter table profiles          enable row level security;
alter table rooms             enable row level security;
alter table games             enable row level security;
alter table moves             enable row level security;
alter table matchmaking_queue enable row level security;

drop policy if exists "profiles are public"     on profiles;
drop policy if exists "update own profile"      on profiles;
drop policy if exists "see rooms you are in"    on rooms;
drop policy if exists "see games in your rooms" on games;
drop policy if exists "see moves in your games" on moves;
drop policy if exists "see own queue row"       on matchmaking_queue;

create policy "profiles are public"       on profiles for select using (true);
create policy "update own profile"        on profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

create policy "see rooms you are in"      on rooms for select
  using (host = auth.uid() or guest = auth.uid());

create policy "see games in your rooms"   on games for select
  using (exists (select 1 from rooms r
                 where r.id = games.room_id
                   and (r.host = auth.uid() or r.guest = auth.uid())));

create policy "see moves in your games"   on moves for select
  using (exists (select 1 from games g join rooms r on r.id = g.room_id
                 where g.id = moves.game_id
                   and (r.host = auth.uid() or r.guest = auth.uid())));

create policy "see own queue row"         on matchmaking_queue for select
  using (user_id = auth.uid());

-- Realtime needs these in the publication; adding twice is an error, so guard.
do $$
begin
  begin alter publication supabase_realtime add table games; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table rooms; exception when duplicate_object then null; end;
end $$;

-- ============================================================================
-- Helpers
-- ============================================================================

-- Which symbol the caller plays in a room; NULL if they are not a player.
create or replace function xo_symbol_of(r rooms, uid uuid)
returns char(1) language sql immutable as $$
  select case
    when uid = r.host  then r.host_symbol
    when uid = r.guest then case when r.host_symbol = 'X' then 'O' else 'X' end
  end
$$;

-- Win detection. Returns ('X'|'O'|'draw', line) or nothing if still running.
-- win_line comes back 0-based so the browser can use it as-is.
create or replace function xo_judge(b text)
returns table (winner text, line smallint[]) language plpgsql immutable as $$
declare
  ls int[][] := array[[1,2,3],[4,5,6],[7,8,9],
                      [1,4,7],[2,5,8],[3,6,9],
                      [1,5,9],[3,5,7]];
  i int; a int; c int; d int; ch text;
begin
  for i in 1..8 loop
    a := ls[i][1]; c := ls[i][2]; d := ls[i][3];
    ch := substr(b, a, 1);
    if ch <> '-' and ch = substr(b, c, 1) and ch = substr(b, d, 1) then
      return query select ch, array[a - 1, c - 1, d - 1]::smallint[];
      return;
    end if;
  end loop;

  if position('-' in b) = 0 then
    return query select 'draw'::text, null::smallint[];
  end if;
end $$;

create or replace function xo_new_code()
returns char(6) language plpgsql as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- no I/O/0/1, said aloud
  candidate text;
begin
  loop
    candidate := '';
    for i in 1..6 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from rooms where code = candidate and status <> 'done');
  end loop;
  return candidate;
end $$;

-- Rating deltas, matching § 01 of the design.
create or replace function xo_rating_delta(outcome text, by_forfeit boolean)
returns int language sql immutable as $$
  select case outcome
    when 'draw' then 2
    when 'win'  then case when by_forfeit then 6 else 18 end
    else -14
  end
$$;

-- ============================================================================
-- Settlement: apply a finished game to both players' records, then decide
-- whether the series is over.
-- ============================================================================

create or replace function xo_settle(p_game uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  g games; r rooms;
  x_player uuid; o_player uuid;
  x_wins int; o_wins int; target int; played int;
  forfeit boolean;
begin
  select * into g from games where id = p_game;
  select * into r from rooms where id = g.room_id;
  if g.winner is null then return; end if;

  if r.host_symbol = 'X' then x_player := r.host; o_player := r.guest;
  else                       x_player := r.guest; o_player := r.host;
  end if;

  forfeit := g.end_reason in ('surrender', 'forfeit');

  if g.winner = 'draw' then
    update profiles set draws = draws + 1, rating = greatest(800, rating + xo_rating_delta('draw', false))
      where id in (x_player, o_player);
  else
    update profiles set wins = wins + 1,
      rating = greatest(800, rating + xo_rating_delta('win', forfeit))
      where id = case when g.winner = 'X' then x_player else o_player end;
    update profiles set losses = losses + 1,
      rating = greatest(800, rating + xo_rating_delta('loss', false))
      where id = case when g.winner = 'X' then o_player else x_player end;
  end if;

  select count(*) filter (where winner = 'X'), count(*) filter (where winner = 'O'), count(*)
    into x_wins, o_wins, played
    from games where room_id = r.id and series_no = r.series_no and winner is not null;

  target := r.best_of / 2 + 1;
  if x_wins >= target or o_wins >= target or played >= r.best_of then
    update rooms set status = 'done' where id = r.id;
  end if;
end $$;

-- ============================================================================
-- Room lifecycle
-- ============================================================================

create or replace function create_room(p_turn_seconds int, p_best_of int, p_symbol char(1))
returns rooms language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  insert into rooms (code, host, host_symbol, turn_seconds, best_of)
  values (xo_new_code(), auth.uid(), coalesce(p_symbol, 'X'),
          coalesce(p_turn_seconds, 30), coalesce(p_best_of, 3))
  returning * into r;
  return r;
end $$;

create or replace function join_room(p_code text)
returns rooms language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;

  select * into r from rooms
   where code = upper(p_code) and status in ('waiting','playing')
   order by created_at desc limit 1
   for update;

  if not found then raise exception 'room_not_found'; end if;
  if r.host = auth.uid() or r.guest = auth.uid() then return r; end if;
  if r.guest is not null then raise exception 'room_full'; end if;

  update rooms set guest = auth.uid() where id = r.id returning * into r;
  return r;
end $$;

-- Internal: open a fresh game row. Callers have already authorised the player.
create or replace function xo_open_game(p_room uuid, p_new_series boolean)
returns games language plpgsql security definer set search_path = public as $$
declare r rooms; g games; next_no int;
begin
  select * into r from rooms where id = p_room for update;
  if not found       then raise exception 'room_not_found'; end if;
  if r.guest is null then raise exception 'no_opponent'; end if;

  if p_new_series and exists (select 1 from games where room_id = r.id and series_no = r.series_no) then
    update rooms set series_no = r.series_no + 1 where id = r.id returning * into r;
  end if;

  -- Whoever gets here first creates the row; the other side reuses it.
  select * into g from games
   where room_id = r.id and series_no = r.series_no and winner is null
   order by game_no desc limit 1;
  if found then return g; end if;

  select coalesce(max(game_no), 0) + 1 into next_no
    from games where room_id = r.id and series_no = r.series_no;

  update rooms set status = 'playing' where id = r.id;

  insert into games (room_id, series_no, game_no, turn, turn_deadline)
  values (r.id, r.series_no, next_no, 'X',
          case when r.turn_seconds > 0 then now() + make_interval(secs => r.turn_seconds) end)
  returning * into g;
  return g;
end $$;

-- Host starts (or restarts) the series.
create or replace function start_series(p_room uuid)
returns games language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where id = p_room;
  if not found            then raise exception 'room_not_found'; end if;
  if r.host <> auth.uid() then raise exception 'not_host'; end if;
  return xo_open_game(p_room, true);
end $$;

-- ============================================================================
-- The move. Every check that matters happens here.
-- ============================================================================

create or replace function play_move(p_game uuid, p_cell smallint)
returns games language plpgsql security definer set search_path = public as $$
declare
  g games; r rooms; my_sym char(1); verdict record; nxt char(1); next_board text;
begin
  select * into g from games where id = p_game for update;
  if not found            then raise exception 'game_not_found'; end if;
  if g.winner is not null then raise exception 'game_over'; end if;

  select * into r from rooms where id = g.room_id;
  my_sym := xo_symbol_of(r, auth.uid());
  if my_sym is null                                       then raise exception 'not_a_player'; end if;
  if g.turn <> my_sym                                     then raise exception 'not_your_turn'; end if;
  if p_cell is null or p_cell < 0 or p_cell > 8           then raise exception 'bad_cell'; end if;
  if substr(g.board, p_cell + 1, 1) <> '-'                then raise exception 'cell_taken'; end if;
  if g.turn_deadline is not null and now() > g.turn_deadline
                                                          then raise exception 'turn_expired'; end if;

  next_board := overlay(g.board placing my_sym from p_cell + 1 for 1);

  insert into moves (game_id, seq, player, cell, symbol)
  values (p_game,
          (select coalesce(max(seq), 0) + 1 from moves where game_id = p_game),
          auth.uid(), p_cell, my_sym);

  select * into verdict from xo_judge(next_board);
  nxt := case when my_sym = 'X' then 'O' else 'X' end;

  if verdict.winner is not null then
    update games set board = next_board, winner = verdict.winner, win_line = verdict.line,
                     end_reason = case when verdict.winner = 'draw' then 'draw' else 'line' end,
                     turn_deadline = null, ended_at = now()
      where id = p_game returning * into g;
    perform xo_settle(p_game);
  else
    update games set board = next_board, turn = nxt,
                     turn_deadline = case when r.turn_seconds > 0
                                          then now() + make_interval(secs => r.turn_seconds) end
      where id = p_game returning * into g;
  end if;

  return g;
end $$;

-- Running out of time forfeits the TURN, not the game (§ 01). Either client
-- may call this; the server re-checks its own clock, so a stopped or fast
-- client clock changes nothing.
create or replace function claim_timeout(p_game uuid)
returns games language plpgsql security definer set search_path = public as $$
declare g games; r rooms;
begin
  select * into g from games where id = p_game for update;
  if not found            then raise exception 'game_not_found'; end if;
  if g.winner is not null then return g; end if;

  select * into r from rooms where id = g.room_id;
  if xo_symbol_of(r, auth.uid()) is null then raise exception 'not_a_player'; end if;
  if g.turn_deadline is null or now() <= g.turn_deadline then return g; end if;

  update games set turn = case when g.turn = 'X' then 'O' else 'X' end,
                   turn_deadline = now() + make_interval(secs => r.turn_seconds)
    where id = p_game returning * into g;
  return g;
end $$;

create or replace function surrender(p_game uuid)
returns games language plpgsql security definer set search_path = public as $$
declare g games; r rooms; my_sym char(1);
begin
  select * into g from games where id = p_game for update;
  if not found            then raise exception 'game_not_found'; end if;
  if g.winner is not null then return g; end if;

  select * into r from rooms where id = g.room_id;
  my_sym := xo_symbol_of(r, auth.uid());
  if my_sym is null then raise exception 'not_a_player'; end if;

  update games set winner = case when my_sym = 'X' then 'O' else 'X' end,
                   end_reason = 'surrender', turn_deadline = null, ended_at = now()
    where id = p_game returning * into g;
  perform xo_settle(p_game);
  return g;
end $$;

-- Opponent has been gone longer than the grace period -> win by forfeit.
create or replace function claim_forfeit(p_game uuid, p_grace_seconds int default 30)
returns games language plpgsql security definer set search_path = public as $$
declare g games; r rooms; my_sym char(1); them uuid; seen timestamptz;
begin
  select * into g from games where id = p_game for update;
  if not found            then raise exception 'game_not_found'; end if;
  if g.winner is not null then return g; end if;

  select * into r from rooms where id = g.room_id;
  my_sym := xo_symbol_of(r, auth.uid());
  if my_sym is null then raise exception 'not_a_player'; end if;

  them := case when auth.uid() = r.host then r.guest else r.host end;
  if them is null then raise exception 'no_opponent'; end if;

  select last_seen into seen from profiles where id = them;
  if now() - seen < make_interval(secs => greatest(p_grace_seconds, 15)) then
    raise exception 'opponent_still_here';
  end if;

  update games set winner = my_sym, end_reason = 'forfeit',
                   turn_deadline = null, ended_at = now()
    where id = p_game returning * into g;
  perform xo_settle(p_game);
  update rooms set status = 'abandoned' where id = r.id;
  return g;
end $$;

-- "เล่นเกมต่อไป" / "เล่นซีรีส์ใหม่". Either player may call it; if both do,
-- xo_open_game hands them the same row.
create or replace function next_game(p_room uuid)
returns games language plpgsql security definer set search_path = public as $$
declare r rooms; x_wins int; o_wins int; played int; target int;
begin
  select * into r from rooms where id = p_room;
  if not found                           then raise exception 'room_not_found'; end if;
  if xo_symbol_of(r, auth.uid()) is null then raise exception 'not_a_player'; end if;

  select count(*) filter (where winner = 'X'), count(*) filter (where winner = 'O'), count(*)
    into x_wins, o_wins, played
    from games where room_id = r.id and series_no = r.series_no and winner is not null;

  target := r.best_of / 2 + 1;
  return xo_open_game(p_room, x_wins >= target or o_wins >= target or played >= r.best_of);
end $$;

-- ============================================================================
-- Matchmaking — pairs on rating, atomically, without a queue worker.
-- ============================================================================

create or replace function enqueue_quickmatch(p_window int default 80)
returns rooms language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); my_rating int; opponent uuid; r rooms;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  select rating into my_rating from profiles where id = me;

  -- Lock the queue so two players cannot both claim the same opponent.
  perform pg_advisory_xact_lock(hashtext('xo_matchmaking'));

  select user_id into opponent from matchmaking_queue
   where user_id <> me and abs(rating - my_rating) <= p_window
   order by abs(rating - my_rating), joined_at
   limit 1;

  if opponent is null then
    insert into matchmaking_queue (user_id, rating) values (me, my_rating)
      on conflict (user_id) do update set rating = excluded.rating, joined_at = now();
    return null;
  end if;

  delete from matchmaking_queue where user_id in (me, opponent);

  insert into rooms (code, host, guest, host_symbol, turn_seconds, best_of, status, is_quick)
  values (xo_new_code(), opponent, me, 'X', 30, 3, 'playing', true)
  returning * into r;

  insert into games (room_id, series_no, game_no, turn, turn_deadline)
  values (r.id, 1, 1, 'X', now() + make_interval(secs => r.turn_seconds));

  return r;
end $$;

create or replace function dequeue_quickmatch()
returns void language sql security definer set search_path = public as $$
  delete from matchmaking_queue where user_id = auth.uid();
$$;

-- Polled while waiting: has anyone paired with me?
create or replace function my_active_room()
returns rooms language sql security definer set search_path = public as $$
  select * from rooms
   where (host = auth.uid() or guest = auth.uid())
     and status = 'playing'
   order by created_at desc
   limit 1;
$$;

-- ============================================================================
-- Presence heartbeat + leaderboard
-- ============================================================================

create or replace function heartbeat()
returns void language sql security definer set search_path = public as $$
  update profiles set last_seen = now() where id = auth.uid();
$$;

create or replace view leaderboard
with (security_invoker = true) as
  select row_number() over (order by rating desc, wins desc) as rank,
         id, display_name, avatar, rating, wins, losses, draws
    from profiles
   where display_name is not null
   order by rating desc, wins desc
   limit 50;

-- Last 10 finished games for the caller, shaped for the profile screen.
create or replace function my_history()
returns table (result text, opponent text, ended_at timestamptz)
language sql security definer set search_path = public as $$
  select case
           when g.winner = 'draw' then 'D'
           when g.winner = xo_symbol_of(r, auth.uid()) then 'W'
           else 'L'
         end,
         coalesce(p.display_name, 'ผู้เล่น'),
         g.ended_at
    from games g
    join rooms r on r.id = g.room_id
    left join profiles p
      on p.id = case when r.host = auth.uid() then r.guest else r.host end
   where g.winner is not null
     and (r.host = auth.uid() or r.guest = auth.uid())
   order by g.ended_at desc
   limit 10;
$$;

-- ============================================================================
-- Grants — the anon/authenticated roles may only call the functions above.
-- ============================================================================

grant execute on all functions in schema public to authenticated;
revoke execute on function xo_open_game(uuid, boolean) from authenticated;
revoke execute on function xo_settle(uuid)             from authenticated;

grant select on leaderboard to anon, authenticated;
