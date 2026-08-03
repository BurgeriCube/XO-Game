# Deploy ขึ้น Vercel + เปิดโหมดเล่นออนไลน์

โค้ดฝั่งออนไลน์ **เขียนเสร็จแล้วทั้งหมด** เหลือแค่สร้าง Supabase project แล้วเสียบค่า 2 ตัว
ถ้ายังไม่เสียบ แอปจะทำงานเหมือนเดิมทุกอย่าง (โหมดซ้อมกับ AI) ไม่พังและไม่มี error

---

## ส่วนที่ 1 — Deploy ขึ้น Vercel

repo นี้เป็น static site ล้วน ไม่มี build step ไม่มี dependency

### วิธีที่ 1: ผ่านเว็บ (แนะนำ — ได้ auto-deploy ทุก push)

1. <https://vercel.com/new> → Import Git Repository → `BurgeriCube/XO-Game`
2. ตั้งค่า:
   - **Framework Preset:** Other
   - **Build Command:** เว้นว่าง
   - **Output Directory:** `.`
   - **Install Command:** เว้นว่าง
3. Deploy

### วิธีที่ 2: CLI

```bash
npx vercel --prod
```

เตรียมไว้ให้แล้ว: `vercel.json` (cleanUrls + cache header) และ `.vercelignore`
**ค่าใช้จ่าย:** free tier เหลือเฟือ

---

## ส่วนที่ 2 — เปิดโหมดออนไลน์ (4 ขั้นตอน)

### 1. สร้าง Supabase project

<https://supabase.com/dashboard> → New project (เลือก region **Southeast Asia (Singapore)** จะเร็วสุดสำหรับไทย)

### 2. รัน migration

เอา [`supabase/migrations/0001_init.sql`](../supabase/migrations/0001_init.sql) ไปวางใน
**SQL Editor** แล้วกด Run

หรือถ้าใช้ Supabase CLI:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

ไฟล์เดียวจบ: ทั้ง table, RLS, ตรรกะเกม, matchmaking, leaderboard

### 3. เปิด Email OTP

**Authentication → Sign In / Providers → Email**

- เปิด **Enable Email provider**
- **Email OTP length: `6`** ← ค่าเริ่มต้นของ Supabase คือ **8** ต้องแก้
  ไม่งั้นรหัสที่ส่งไปจะยาวกว่าช่องกรอกทั้ง 6 ช่องในหน้า 03 OTP
- Email OTP expiration `3600` ใช้ค่าเริ่มต้นได้

> dashboard เวอร์ชันใหม่ไม่มี toggle **Confirm email** ในหน้านี้แล้ว และไม่ต้องไปตามหา —
> สิ่งที่ตัดสินว่าผู้ใช้ได้ "เลข 6 หลัก" หรือ "ลิงก์" คือ **template** ไม่ใช่ toggle

**Authentication → Emails** — แก้ **ทั้งสอง** template ให้เหมือนกัน:
**Magic Link** (ผู้ใช้เดิมล็อกอิน) และ **Confirm signup** (ผู้ใช้สมัครใหม่)

```html
<h2>รหัสเข้าสู่ระบบ XO Arena</h2>
<p>รหัสของคุณคือ <b style="font-size:24px;letter-spacing:4px">{{ .Token }}</b></p>
<p>รหัสหมดอายุใน 1 ชั่วโมง ถ้าคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร</p>
```

`{{ .Token }}` คือตัวแปรที่แทนเลข OTP — ถ้าไม่ใส่ ผู้ใช้จะได้ลิงก์ซึ่งกรอกในหน้า 03 ไม่ได้
แก้ทั้งสอง template เพราะ Supabase เลือกใช้คนละอันระหว่างสมัครใหม่กับล็อกอินเดิม

production ควรต่อ **Custom SMTP** (Resend / SendGrid) เพราะ SMTP ในตัวของ Supabase
จำกัดไม่กี่ฉบับต่อชั่วโมง — ใช้เทสต์ได้ แต่เปิดจริงไม่พอ

### 4. เสียบค่าใน `assets/config.js`

```js
window.XO_CONFIG = {
  supabaseUrl: 'https://xxxxxxxx.supabase.co',
  supabaseAnonKey: 'eyJhbGciOi...'
};
```

หาได้เร็วสุดจากปุ่ม **Connect** ด้านบน dashboard (โชว์ทั้งสองค่าพร้อมกัน) หรือแยกกัน:

| ค่า | ที่อยู่ | หน้าตา |
|---|---|---|
| `supabaseUrl` | Project Settings → **API** → *Project URL* | `https://abcdefgh.supabase.co` |
| `supabaseAnonKey` | Project Settings → **API Keys** | `sb_publishable_…` หรือ `eyJhbGci…` |

Supabase กำลังเปลี่ยนชื่อ key — project ใหม่จะเห็นเป็น **Publishable key** (`sb_publishable_…`)
แทน `anon public` แบบเดิม ใช้ได้ทั้งคู่ โค้ดฝั่งเราไม่ต้องแก้

> **key ตัวนี้ commit ลง git ได้ปลอดภัย** — มันแค่ระบุว่าเป็น project ไหน ไม่ได้ให้สิทธิ์อะไร
> ทุกตารางมี RLS และการเขียนทุกครั้งผ่าน `security definer` function
>
> ⚠️ **ห้ามใช้ `service_role` / `sb_secret_…`** — สองตัวนั้นข้าม RLS ทั้งหมด
> ถ้าหลุดขึ้น git ใครก็อ่านและแก้ฐานข้อมูลได้ทั้งก้อน

push แล้ว Vercel deploy ใหม่อัตโนมัติ → เล่นออนไลน์ได้ทันที

---

## สถาปัตยกรรม

```
เบราว์เซอร์ A ─┐                    ┌─ Postgres  ← ตรรกะเกมทั้งหมดอยู่ตรงนี้
               ├─ Supabase Realtime ┤
เบราว์เซอร์ B ─┘                    └─ Auth (email OTP)

Vercel = serve static file เท่านั้น (ถือ WebSocket ไม่ได้อยู่แล้ว)
```

### ทำไมตรรกะต้องอยู่ใน Postgres

ถ้าปล่อยให้ browser ตัดสิน ใครก็เปิด devtools แล้วเดินซ้อนตา แก้กระดาน หรือหยุดเวลาได้
`play_move()` เป็น `security definer` function ที่ตรวจครบทุกข้อก่อนลงหมาก:

| ตรวจอะไร | ถ้าไม่ผ่าน |
|---|---|
| เป็นผู้เล่นในห้องนี้จริงไหม | `not_a_player` |
| เกมยังไม่จบ | `game_over` |
| **ตาของสัญลักษณ์ตัวเอง** | `not_your_turn` |
| ช่องยังว่างจริง | `cell_taken` |
| ยังไม่เลย `turn_deadline` | `turn_expired` |

client ทำได้อย่างเดียวคือ "ขอเดินช่อง N" — ที่เหลือ server ตัดสิน

### นาฬิกา

`games.turn_deadline` เป็น timestamp ใน DB · client แค่นับถอยหลังจากค่านั้นเพื่อแสดงผล
พอหมดเวลา ฝั่งไหนก็ได้เรียก `claim_timeout()` แล้ว **server ตรวจนาฬิกาตัวเองอีกรอบ**
→ ปรับนาฬิกาเครื่องตัวเองไม่ช่วยอะไร

ตามกติกา §01: หมดเวลา = **เสียตา** ไม่ใช่แพ้

### RPC ทั้งหมด

| function | ใช้ตอน |
|---|---|
| `create_room` / `join_room` | สร้าง/เข้าห้องส่วนตัว |
| `start_series` / `next_game` | เริ่มซีรีส์ / เกมถัดไป (กดฝั่งไหนก็ได้ อีกฝั่งตามมาเองผ่าน realtime) |
| `play_move` | เดินหมาก |
| `claim_timeout` | หมดเวลาตา |
| `surrender` | ยอมแพ้ |
| `claim_forfeit` | คู่แข่งหาย > 30 วิ → ชนะโดยปริยาย (+6 แทน +18) |
| `enqueue_quickmatch` / `dequeue_quickmatch` | Quick Match จับคู่เรต ±80 |
| `my_active_room` | poll ตอนรอคู่ |
| `heartbeat` | บอกว่ายังอยู่ (ใช้ตัดสิน forfeit) |
| `my_history` | 10 เกมล่าสุด |

### Realtime

- **การเดิน** → `games` UPDATE → broadcast ทั้งสองฝั่ง
- **คู่แข่งเข้าห้อง** → `rooms` UPDATE
- **คู่แข่งหลุด** → presence `leave` → นับ 30 วิ → `claim_forfeit` → หน้า E3
- **เน็ตตัวเองหลุด** → `navigator.onLine` → banner E2

---

## โครงสร้างโค้ดฝั่ง client

| ไฟล์ | บทบาท |
|---|---|
| `assets/config.js` | URL + anon key (ว่าง = โหมด AI) |
| `assets/net.js` | ห่อ supabase-js ทั้งหมด — ไฟล์เดียวที่รู้ว่ามี server |
| `assets/app.js` | แตกเป็น 2 ทาง `online()` / offline ที่จุดเดิมที่เคยเขียน `SIMULATED` ไว้ |
| `assets/screens.js` | **ไม่แตะเลย** — render จาก state อย่างเดียว |
| `assets/game.js` | ยังใช้อยู่: optimistic render ฝั่ง client + คู่แข่ง AI |
| `*.css` | **ไม่แตะเลย** |

supabase-js โหลดจาก CDN **เฉพาะตอนที่ config ไม่ว่าง** — โหมด AI ยังเป็น zero-dependency
ถ้า CDN โดนบล็อกหรือ project ล่ม `net.init()` จะ `console.warn` แล้วถอยกลับไปโหมด AI เอง

---

## โหมดซ้อมกับ AI

ยังอยู่ครบ และมีประโยชน์จริง — ถ้า Quick Match หาคู่ไม่เจอภายใน 12 วินาที
จะมีปุ่ม **"ซ้อมกับ AI แทน"** โผล่ขึ้นมาเอง ไม่ต้องรอเก้อ

---

## เทสต์ก่อนปล่อยจริง

1. เปิด 2 เบราว์เซอร์คนละ profile (หรือ 1 ปกติ + 1 incognito) ล็อกอินคนละอีเมล
2. ฝั่งหนึ่ง **สร้างห้อง** → อีกฝั่ง **เข้าร่วม** ด้วยโค้ด 6 ตัว
3. เจ้าของห้องกด **เริ่มเกม** → เดินสลับกัน ดูว่า sync ทันทีทั้งสองฝั่ง
4. ลองไม่เดินจนหมดเวลา → ต้อง **เสียตา** ไม่ใช่แพ้
5. ปิดแท็บฝั่งหนึ่ง → อีกฝั่งต้องขึ้น "คู่แข่งหลุดการเชื่อมต่อ" แล้วนับถอยหลัง 30 วิ → ชนะโดยปริยาย
6. ลองกดเดินตอนไม่ใช่ตาตัวเองผ่าน console → server ต้องปฏิเสธ (`not_your_turn`)

---

## ค่าใช้จ่าย

Supabase free tier: 500MB DB, 200 concurrent realtime connection, 50k MAU
รองรับได้หลักพันเกม/เดือนสบาย ๆ · เกินแล้วค่อยขึ้น Pro $25/เดือน
