# XO-Game — XO Arena

เกม XO (tic-tac-toe) ตัวต่อตัว พร้อมระบบดีไซน์ dark-first ครบชุด
สร้างจากไฟล์ดีไซน์ **`XO Arena.dc.html`** (Claude Design) แปลงเป็นโค้ดจริงทั้งหมด

- **เล่นเกม** → [`index.html`](index.html)
- **UI kit / design doc** → [`arena.html`](arena.html)

ไม่มี build step ไม่มี dependency — HTML + CSS + JavaScript ล้วน

---

## รันในเครื่อง

```bash
python3 -m http.server 4173
```

แล้วเปิด <http://localhost:4173/index.html>

(เปิดไฟล์ตรง ๆ ผ่าน `file://` ก็ได้ แต่ `arena.html` จะโหลด iframe ของโปรโตไทป์ไม่ขึ้น)

---

## โครงสร้าง

```
index.html            เกมจริง — โหลด 12 หน้าจอผ่าน renderer ตัวเดียว
arena.html            UI kit v1 — โปรโตไทป์, gallery ทุก state, desktop, light mode,
                      micro-interactions, component sheet, tokens
assets/
  tokens.css          design tokens ทั้งหมด + light mode override + keyframes
  app.css             component styles: ปุ่ม, field, badge, board, playerbar, desktop layout
  kit.css             สไตล์เฉพาะหน้า UI kit
  game.js             กติกาเกมล้วน ๆ ไม่มี DOM — judge / aiMove / winLine / roomCode
  screens.js          renderer ของ "XO Screen" — render(state) → HTML ของหน้าจอ
  app.js              state, routing, game loop, คู่แข่งจำลอง, persistence, desktop layout
  kit.js              ประกอบหน้า UI kit จาก renderer ตัวเดียวกัน
vercel.json           config สำหรับ deploy เป็น static site
```

`arena.html` เรนเดอร์ทุกเฟรมจาก `XOScreens.render()` ตัวเดียวกับที่เกมใช้ ต่างกันแค่ป้อน state
แบบ static (`XOScreens.seed(screen, variant)`) ดังนั้น **UI kit กับแอปจะไม่มีวันหลุดจากกัน**
— แก้ component ที่เดียว อัปเดตทั้งสองที่พร้อมกัน

---

## กติกาที่ implement ไว้

ตรงตามหัวข้อ "สมมติฐานที่ตั้งไว้" ในไฟล์ดีไซน์:

| กติกา | ค่า |
|---|---|
| ผู้เริ่ม | X เดินก่อนเสมอ ผู้เล่นเลือกสัญลักษณ์เองในหน้าตั้งค่าโปรไฟล์ |
| เวลาต่อตา | 10 วิ / 30 วิ (ค่าเริ่มต้น) / ไม่จำกัด |
| หมดเวลา | **เสียตา** ไม่ใช่แพ้ทันที — ตาจะข้ามไปอีกฝั่ง |
| ซีรีส์ | Best of 1 / 3 (ค่าเริ่มต้น) / 5 |
| เรตติ้ง | ชนะ +18, แพ้ −14, เสมอ +2, ชนะแบบ forfeit +6 (ขั้นต่ำ 800) |
| Login | OTP 6 หลัก ลองผิดได้ 3 ครั้ง ขอรหัสใหม่ได้หลัง 45 วิ |

สถิติ ประวัติ 10 เกมล่าสุด และค่าตั้งค่าห้อง เก็บใน `localStorage` (คีย์ `xo-arena/v1`)

---

## สิ่งที่จำลองไว้ (ยังไม่มี backend)

โปรเจกต์นี้เป็น client ล้วน ทุกจุดที่ควรเป็น socket/API ถูกจำลองไว้และคอมเมนต์ว่า `SIMULATED`
ใน [`assets/app.js`](assets/app.js):

- **คู่แข่ง** — AI ในเครื่อง กลยุทธ์ ชนะ → บล็อก → กลางกระดาน → มุม → สุ่ม
  พร้อมโอกาสพลาด 12% (ตั้งใจไม่ใช้ minimax เพราะเล่นสมบูรณ์แบบแล้วผู้เล่นจะชนะไม่ได้เลย)
- **OTP** — สุ่มรหัสในเครื่องแล้วโชว์ผ่าน toast แทนการส่งอีเมล
- **Matchmaking** — เจอคู่แข่งหลัง 2.4 วิ
- **ห้องส่วนตัว** — สร้างโค้ดได้จริง แต่การ join ตรวจกับ demo code แทนการยิงไป lobby server
  - `FULL01` → สถานะ "ห้องเต็มแล้ว"
  - `NOPE00` → สถานะ "ไม่พบห้องนี้"
  - โค้ด 6 ตัวอื่น ๆ → เข้าห้องได้
- **Reconnecting banner** — ผูกกับ `navigator.onLine` จริงของเบราว์เซอร์
- **คู่แข่งหลุด + ชนะโดยปริยาย** — มีดีไซน์และ renderer ครบ ดูได้ในหน้า UI kit (E1, E3)
  แต่จะทริกเกอร์เองไม่ได้จนกว่าจะมี realtime backend

---

## Responsive

ไม่มีกรอบมือถือจำลอง — เป็นเว็บ responsive จริงทุกขนาด

| ช่วงจอ | พฤติกรรม |
|---|---|
| < 560px | เต็มจอ คอลัมน์เดียว เคารพ safe-area ของ iOS |
| 560–1023px | คอลัมน์กว้างสุด 520px กลางจอ |
| ≥ 1024px | เพิ่มแผง hero ด้านซ้าย (โลโก้ + จุดขาย) คู่กับคอลัมน์เนื้อหา |
| ≥ 1080px (สูง ≥ 640px) | **เฉพาะหน้ากระดาน** สลับไป layout เดสก์ท็อปเต็มจอ — ผู้เล่นซ้าย-ขวา, กระดานใหญ่, คอลัมน์ประวัติการเดิน |

กระดานเป็น square ที่ลื่นไหลจริง (`aspect-ratio: 1`) — ระยะห่าง, มุมโค้ง, ขนาด X/O
และเส้นชนะคิดเป็น **เปอร์เซ็นต์ของด้านกระดาน** ทั้งหมด กฎชุดเดียวจึงใช้ได้ตั้งแต่กระดาน 284px
บนมือถือเล็ก ไปจนถึง 532px บนเดสก์ท็อป และยังถูกต้องในกรอบ 390px ของหน้า UI kit
ซึ่ง viewport unit จะให้ค่าผิด

---

## Accessibility

- ทุกช่องกระดานเป็น `<button>` มี `aria-label` บอกพิกัด (A1–C3) และสถานะ
- เดินด้วยคีย์บอร์ดได้ กด `1`–`9` แบบ numpad (7-8-9 = แถวบน)
- ปุ่ม toggle ใช้ `aria-pressed`, แท็บใช้ `aria-selected`
- โฟกัสมี ring ชัดเจน (`:focus-visible`)
- เคารพ `prefers-reduced-motion` — ปิด animation ทั้งหมด
- คอนทราสต์ light mode ≥ 4.5:1 ตามที่ระบุในดีไซน์

---

## Deploy

เป็น static site ล้วน วางบน Vercel / Netlify / GitHub Pages ได้ทันที
`vercel.json` ตั้ง `cleanUrls` และ cache header ไว้ให้แล้ว
