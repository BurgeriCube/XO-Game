# แผน: deploy ขึ้น Vercel + ทำให้เล่นออนไลน์ได้จริง

---

## ส่วนที่ 1 — Deploy ขึ้น Vercel (ทำได้เลยวันนี้)

repo นี้เป็น static site ล้วน ไม่มี build step ไม่มี dependency → deploy ได้ทันที

### วิธีที่ 1: ผ่านเว็บ (แนะนำ — ได้ auto-deploy ทุก push)

1. เข้า <https://vercel.com/new> → Import Git Repository → เลือก `BurgeriCube/XO-Game`
2. ตั้งค่า:
   - **Framework Preset:** Other
   - **Build Command:** เว้นว่าง
   - **Output Directory:** `.` (root)
   - **Install Command:** เว้นว่าง
3. Deploy

### วิธีที่ 2: CLI

```bash
npx vercel --prod
```

### ที่เตรียมไว้ให้แล้ว

| ไฟล์ | ทำอะไร |
|---|---|
| `vercel.json` | `cleanUrls` (เข้า `/arena` ได้ไม่ต้องใส่ `.html`) + cache header |
| `.vercelignore` | ไม่ deploy `.claude/`, `docs/`, `README.md` |

### หลัง deploy ควรทำ

- ผูก custom domain
- เปิด Vercel Analytics (ฟรี) ถ้าอยากดู traffic
- `assets/*` ตอนนี้ตั้ง `must-revalidate` ไว้ ถ้าอนาคตใส่ hash ในชื่อไฟล์ค่อยเปลี่ยนเป็น `immutable`

**ค่าใช้จ่าย:** free tier เหลือเฟือ (static site ล้วน)

---

## ส่วนที่ 2 — ทำให้เล่นออนไลน์ได้จริง

### ข้อจำกัดที่ต้องรู้ก่อน

**Vercel serverless function ถือ WebSocket ค้างไว้ไม่ได้** (function มีอายุจำกัด)
ดังนั้นจะเล่นเรียลไทม์ 2 คนจริง ๆ ต้องมี realtime service แยกต่างหาก — Vercel ทำหน้าที่ serve
static site เท่านั้น

### ต้องมี 5 อย่าง

| # | สิ่งที่ต้องมี | ตอนนี้เป็นอะไร |
|---|---|---|
| 1 | **Auth จริง** | OTP สุ่มในเครื่อง โชว์ผ่าน toast |
| 2 | **Database** | `localStorage` — หายเมื่อเปลี่ยนเครื่อง, leaderboard เป็นข้อมูลปลอม |
| 3 | **Realtime channel** | ไม่มี — คู่แข่งคือ AI ในเครื่อง |
| 4 | **Authoritative server** | ไม่มี — client ตัดสินเองทั้งหมด แก้ board ผ่าน devtools ได้ |
| 5 | **Presence** | ไม่มี — E1 (คู่แข่งหลุด) / E3 (ชนะโดยปริยาย) ทริกเกอร์เองไม่ได้ |

ข้อ 4 สำคัญกว่าที่คิด: ถ้าปล่อยให้ client ตัดสิน ใครก็เดินซ้อนตา แก้กระดาน หรือหยุดเวลาได้
**การเดินทุกครั้งต้องผ่านการตรวจฝั่ง server**

### เปรียบเทียบตัวเลือก

| | Auth | DB | Realtime | Server logic | ฟรีพอไหม |
|---|---|---|---|---|---|
| **Supabase** | ✅ email OTP ในตัว | ✅ Postgres | ✅ Realtime + Presence | ✅ RPC + RLS | ✅ |
| PartyKit / CF Durable Objects | ❌ ต่อเอง | ❌ ต่อเอง | ✅ เหมาะกับห้องเกมมาก | ✅ authoritative เต็มตัว | ✅ |
| Pusher / Ably + Neon | ❌ | แยก | ✅ | ต้องเขียน API เอง | ✅ (จำกัด) |
| Firebase | ✅ | ✅ | ✅ | security rules | ✅ |

**แนะนำ Supabase** เพราะ:

- **email OTP 6 หลักมีในตัว** ตรงกับหน้า 02/03 ที่ดีไซน์กำหนดไว้เป๊ะ ไม่ต้องดัดแปลง flow
- ครอบทั้ง 5 ข้อในบริการเดียว ไม่ต้องต่อ 3 เจ้า
- Postgres ให้ leaderboard/stats/history จริงด้วย SQL ธรรมดา
- Realtime Presence ทำให้ E1/E2/E3 (หลุด, reconnect, ชนะโดยปริยาย) ใช้งานได้จริง
- ตรรกะเกมเขียนเป็น Postgres function ได้ → **authoritative โดยไม่ต้องมี server แยก**

---

### Schema ที่ต้องมี

```sql
create table profiles (
  id            uuid primary key references auth.users on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 16),
  avatar        smallint not null default 0,
  symbol_pref   char(1)  not null default 'X',
  rating        int not null default 1240,
  wins int not null default 0,
  losses int not null default 0,
  draws int not null default 0
);

create table rooms (
  id            uuid primary key default gen_random_uuid(),
  code          char(6) unique not null,
  host          uuid not null references profiles,
  guest         uuid references profiles,
  host_symbol   char(1) not null default 'X',
  turn_seconds  int not null default 30,          -- 0 = ไม่จำกัด
  best_of       int not null default 3,
  status        text not null default 'waiting',  -- waiting|playing|done|abandoned
  created_at    timestamptz default now()
);

create table games (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references rooms on delete cascade,
  game_no       int not null,
  board         char(9) not null default '         ',
  turn          char(1) not null default 'X',
  turn_deadline timestamptz,                       -- ★ นาฬิกาอยู่ฝั่ง server
  winner        text,                              -- 'X' | 'O' | 'draw' | null
  win_line      smallint[],
  end_reason    text,                              -- line|draw|surrender|forfeit|timeout
  ended_at      timestamptz,
  unique (room_id, game_no)
);

create table moves (
  game_id uuid references games on delete cascade,
  seq     int, player uuid, cell smallint, symbol char(1),
  at      timestamptz default now(),
  primary key (game_id, seq)
);

create table matchmaking_queue (
  user_id   uuid primary key references profiles on delete cascade,
  rating    int not null,
  joined_at timestamptz default now()
);
```

**RLS:** ผู้เล่นเห็นเฉพาะ `rooms`/`games` ที่ตัวเองอยู่ · `profiles` อ่านได้ทุกคนแต่แก้ได้เฉพาะของตัวเอง ·
leaderboard เป็น view อ่านอย่างเดียว

### RPC ที่ต้องเขียน (ทั้งหมด `security definer` — ตรรกะอยู่ฝั่ง server)

| function | ตรวจอะไร |
|---|---|
| `create_room(turn_seconds, best_of, symbol)` | คืน code 6 ตัว |
| `join_room(code)` | ไม่มีห้อง → `not_found` · มี 2 คนแล้ว → `full` |
| `start_series(room_id)` | ต้องเป็น host และมีครบ 2 คน |
| `play_move(game_id, cell)` | เป็นผู้เล่นในห้องจริงไหม · เกมยังไม่จบ · **ตาของสัญลักษณ์ตัวเอง** · ช่องว่างจริง · `now() <= turn_deadline` → ลงหมาก คิดผู้ชนะ สลับตา ตั้ง deadline ใหม่ |
| `claim_timeout(game_id)` | ถ้า `now() > turn_deadline` จริง → **เสียตา** ไม่ใช่แพ้ (ตามกติกา §01) แล้วสลับตา |
| `surrender(game_id)` | จบเกม ให้อีกฝั่งชนะ |
| `claim_forfeit(room_id)` | คู่แข่ง `last_seen` เกิน 30 วิ → ชนะโดยปริยาย (+6 เรตติ้ง) |
| `request_rematch / accept_rematch` | สร้าง `games` แถวใหม่ใน series เดิม |
| `enqueue_quickmatch() / dequeue()` | จับคู่เรตติ้ง ±80 สร้างห้องให้อัตโนมัติ |

### Realtime

```js
const ch = supabase.channel(`room:${roomId}`)
  .on('postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'games', filter: `room_id=eq.${roomId}` },
      ({ new: game }) => applyServerState(game))
  .on('presence', { event: 'leave' }, startForfeitCountdown)   // → E1 คู่แข่งหลุด
  .subscribe();

ch.track({ user_id: me });                                     // heartbeat
```

- **การเดิน** → `games.board` เปลี่ยน → broadcast ให้ทั้งสองฝั่ง
- **คู่แข่งหลุด** → presence `leave` → เริ่มนับ 30 วิ → ครบแล้วเรียก `claim_forfeit` → E3
- **เน็ตตัวเองหลุด** → `navigator.onLine` (ผูกไว้แล้ว) + channel reconnect → E2

### นาฬิกา

เก็บ `turn_deadline` เป็น timestamp ใน DB — client แค่นับถอยหลังจากค่านั้น (ห้ามให้ client เป็นเจ้าของเวลา)
เมื่อถึง 0 ฝั่งไหนก็ได้เรียก `claim_timeout` แล้ว server ตรวจนาฬิกาตัวเองอีกที
เสริมด้วย `pg_cron` ทุก 15 วิ กวาดเกมที่ค้างเกิน deadline นาน ๆ

---

### ต้องแก้อะไรในโค้ดปัจจุบันบ้าง

ข่าวดี: **ที่แยก layer ไว้ตอนแรกคุ้มตรงนี้**

| ไฟล์ | ต้องแก้ไหม |
|---|---|
| `assets/tokens.css`, `app.css`, `kit.css` | ❌ ไม่แตะเลย |
| `assets/screens.js` | ❌ ไม่แตะเลย — เป็น pure render จาก state |
| `assets/game.js` | ⚠️ เก็บไว้ใช้ฝั่ง client สำหรับ optimistic render (ตรรกะจริงย้ายไป SQL) |
| `assets/app.js` | ✅ แก้ 5 จุดที่คอมเมนต์ `SIMULATED` ไว้ |
| `assets/net.js` | ➕ ไฟล์ใหม่ — ห่อ supabase-js |
| `assets/config.js` | ➕ ไฟล์ใหม่ — `SUPABASE_URL` + anon key (commit ได้ ปลอดภัยเพราะมี RLS) |
| `index.html` | ✅ เพิ่ม script 2 บรรทัด |

5 จุดใน `app.js` ที่ต้องเปลี่ยน:

```
submitLogin()      → supabase.auth.signInWithOtp({ email })
submitOtp()        → supabase.auth.verifyOtp({ email, token, type:'email' })
createRoom()       → rpc('create_room')      + subscribe channel
submitJoin()       → rpc('join_room', {code})
startMatchmaking() → rpc('enqueue_quickmatch') + รอ event
play(i)            → rpc('play_move', {game_id, cell})  แล้วรอ broadcast
scheduleAi/aiTurn  → ลบทิ้ง (หรือเก็บไว้เป็นโหมด "ซ้อมกับ AI")
```

**แนะนำให้เก็บโหมด AI ไว้** เป็นตัวเลือกในหน้า Lobby — มีประโยชน์ตอนไม่มีคนออนไลน์
และทำให้เดโมได้โดยไม่ต้องล็อกอิน

---

### ประมาณเวลา

| งาน | เวลา |
|---|---|
| ตั้ง Supabase project + schema + RLS | 2–3 ชม. |
| เขียน RPC ทั้งหมด + ทดสอบ | 3–4 ชม. |
| `net.js` + ต่อเข้า `app.js` | 4–5 ชม. |
| Presence / timeout / forfeit / rematch | 3 ชม. |
| ทดสอบ 2 เครื่องจริง + แก้ edge case | 3 ชม. |
| **รวม** | **~2 วันทำงาน** |

**ค่าใช้จ่าย:** Supabase free tier (500MB DB, 200 concurrent realtime) รองรับได้หลักพันเกม/เดือน
เกินแล้วค่อยขึ้น Pro $25/เดือน

---

### ลำดับที่แนะนำ

1. Deploy static ขึ้น Vercel ก่อน — ได้ลิงก์ไว้โชว์ทันที (โหมด AI ใช้ได้เต็ม)
2. ต่อ Supabase Auth + profiles — ให้ล็อกอินและเก็บสถิติข้ามเครื่องได้จริง
3. ต่อ rooms + realtime — เล่นกับเพื่อนผ่านโค้ดห้อง
4. ต่อ matchmaking + leaderboard จริง
5. ปิดท้ายด้วย presence/forfeit edge cases

แต่ละขั้นมีของใช้ได้จริง ไม่ต้องรอจบทั้งหมด
