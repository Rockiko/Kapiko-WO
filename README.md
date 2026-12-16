# Daizuke Gym

A personal workout log for one person. Thai labels, English exercise names. It is a static site: no server, no account, no paid API. After the first load it works offline, and every log stays in IndexedDB on the phone.

The programme starts Monday 14 Dec 2026. Weeks 1–2 (14–27 Dec) are a ramp-in. From week 3 (28 Dec) the full set counts and double progression apply.

## Run it locally

```bash
npm install
npm test
python3 -m http.server 4173
```

Open `http://127.0.0.1:4173`. Use a phone-sized window. The end-to-end check is `npm run test:e2e` (Playwright, 390×844).

## Install on the home screen

iPhone can delete website data for a tab that has not been opened for about 7 days. The app shows a banner until it is opened from the home-screen icon. Log only from that icon.

**iPhone (Safari)**

1. Open the site in Safari.
2. Tap Share.
3. Tap **Add to Home Screen**.
4. Open Daizuke from the new icon, not from a Safari tab.

**Android (Chrome)**

1. Open the site in Chrome.
2. Use the browser menu and choose **Install app** or **Add to Home screen**.
3. Open it from the icon.

The app also calls `navigator.storage.persist()` so the browser is asked to keep the data.

## Back up and restore

Settings → **ส่งออก JSON** downloads one file with sessions, body entries, settings, programme versions, and which plan is active. That is the full backup. A reminder appears on Today if the last JSON export is more than 7 days old, or if you have never exported.

**นำเข้า / กู้คืน JSON** shows a preview (sessions, body days, food entries, backup date) and then replaces everything on this device with that file. Before that replace, the app downloads the current data. That downloaded file is the safe copy. Settings also keeps the latest pre-import snapshot on the phone, and **ย้อนกลับไปก่อนนำเข้า** puts it back. Export records `exported_at`.

A session finishes itself when every visible planned set is confirmed. **จบการฝึก** still finishes it by hand. **ทำต่อ** reopens a finished session. Editing a set inside a finished session does not reopen it. Older logs that never stored `finished` count as finished when at least half the planned sets are logged. `finished: false` means the user chose ทำต่อ.

Two CSV files are for Excel (UTF-8 with BOM, ISO dates):

- Training, one row per confirmed set: `date`, `programme_week`, `session`, `exercise`, `variant`, `set_no`, `load_kg`, `assist_kg`, `reps`, `seconds`, `plan_name`, `notes`
- Body: `date`, `body_weight_kg`, `waist_cm`, `chest_cm`, `arm_cm`, `thigh_cm`
- Nutrition, one row per day with food logged: `date`, `day_type`, `kcal`, `protein_g`, `carbs_g`, `fat_g`, `fibre_g`, `meals_logged`, `estimated_flag`, `body_weight_kg`

Food targets start 21 Dec 2026 (training 2300 kcal, rest 2100 kcal, protein 170 g and on target from 160 g). They are editable in Settings with an effective date. Barcode lookup uses the free Open Food Facts API and falls back to typing when offline or when the camera cannot scan.

## ซิงก์ไป Google Sheet ส่วนตัว

ทางเลือกนี้ส่งสำเนาจากโทรศัพท์ขึ้น Google Sheet ของคุณเองผ่าน Apps Script ฟรี ไม่มีบัญชีคลาวด์ ไม่มีค่าใช้จ่าย และไม่ดึงข้อมูลกลับ ไฟล์ JSON ยังเป็นทางกู้คืนหลัก โทเคนไม่ถูกใส่ในไฟล์สำรอง

1. สร้าง Google Sheet ใหม่ด้วยบัญชีส่วนตัว
2. เปิด Extensions → Apps Script แล้ววางโค้ดทั้งไฟล์ `apps-script/Code.gs`
3. ตั้งโทเคนสุ่มใน Script properties ชื่อ `DAIZUKE_TOKEN` (หรือใส่ใน `SYNC_TOKEN` ด้านบนของไฟล์)
4. Deploy → New deployment → Web app, Execute as **Me**, Who has access **Anyone**
5. นำลิงก์ที่ลงท้ายด้วย `/exec` และโทเคนไปใส่ในแอปที่ ตั้งค่า → ซิงก์ Google Sheets
6. กดทดสอบการเชื่อมต่อ แล้วกดส่งข้อมูลทั้งหมดครั้งแรก

การลบบนเครื่องจะลบแถวในชีต ไม่ได้ทำเครื่องหมายค้างไว้ การส่งชุดเดิมซ้ำจะแก้แถวเดิม ไม่สร้างแถวซ้ำ เก็บลิงก์กับโทเคนไว้คนเดียว

`session` is the programme day plus the workout name, for example `Mon Upper A`. `variant` is the push-up variant or the Hack/Back Squat choice, and is blank otherwise. Paste the training file beside the spreadsheet’s Training Log tab; the column names are English and stable.

CSV export does not clear the backup reminder. The reminder follows the JSON file, because that is the one that can restore the phone.

## Edit the programme in the app

Settings → **แก้ไขโปรแกรม**.

- Switch the active plan for **this week only** or **from now on**. Weekly “sessions done / planned” uses that plan’s planned count (4 or 3).
- Add, remove, and reorder sessions and exercises.
- Swap an exercise, or create a new one. History is stored on a stable exercise id, not the name or the slot. Renaming does not drop past sets. Swapping back to an exercise shows its old history again. Push-up variants and Hack Squat / Back Squat are tracked separately.
- Change sets, the rep range, the load step, the assistance step, superset grouping, and the time-short cut order.
- Saving writes a new programme version with an effective date. A session keeps the prescription from the version that was in effect that day.

The spare plan **Full Body 3 วัน (สำรอง)** is Mon/Wed/Fri (FB1, FB2, FB3), planned count 3. It reuses the same exercise ids as Upper/Lower, so history carries over. Every day starts with the single-leg balance warm-up. Time-short hides Hammer Curl, then the shoulder pair, then DB OHP. Pull-up, Dip, Push-up, and Row stay.

`programme.json` is only the seed for a brand-new install. Editing that file does not change a phone that already has data. Settings → **โหลดโปรแกรมตั้งต้นเป็นเวอร์ชันใหม่** copies the file in as a new version and leaves history in place. A new version applies from its effective date forward.

### Shape of `programme.json`

- `startDate`, `rampInWeeks`, `rampNote`, `defaults` (load step 2.5 kg, assistance step 5 kg, rest 90 s).
- `exerciseLibrary`: `id`, `name`, `tracking` (`load`, `assist`, `reps`, `seconds`), `primaryMuscle`, optional `loadStepKg` / `assistStepKg`, optional `variants` (`id` + `name`), optional `coachNote`.
- `plans`: `id`, `name`, `plannedSessions`, `timeShortCutOrder`, `sessions`.
- A session has `id`, `name`, `dayName` (used in the CSV), `weekday` (1 = Monday … 7 = Sunday), optional `warmup`, and `slots`.
- A slot has `id`, `exerciseId`, `sets`, `repsMin`, `repsMax`, `superset`, `timeShortGroup`.

Lateral Raise is seeded with a 1 kg load step. Assisted Pull-up and Assisted Dip record assistance (lower is better). Dead Bug, Hanging Knee Raise, and Push-up record reps. Active Hang records seconds. Supported Split Squat stores one rep number, the weaker leg.

Primary muscles: `chest` อก, `back` หลัง, `quads` ต้นขาหน้า, `hamstrings` ต้นขาหลัง, `shoulders` ไหล่, `side-delt` ไหล่ด้านข้าง, `rear-delt` ไหล่ด้านหลัง, `biceps` ไบเซป, `triceps` ไตรเซป, `calves` น่อง, `core` แกนกลาง, `grip` แรงกำ. Each confirmed set counts once, for that exercise’s primary muscle.

During ramp-in, a prescription of 3 or more sets drops by one (4 → 3, 3 → 2). Two sets stay two. The card shows `stop every set with 2-3 reps in reserve`.

From the week after ramp-in, if every confirmed working set of the last session hit the top of that session’s rep range, the next target adds one load step, or subtracts one assistance step (never below 0). Otherwise the load stays and the target is to add reps. Bodyweight and timed exercises do not invent a load.

Time-short mode hides groups in the plan’s cut order. The seed order is Hammer Curl, then the shoulder pair (Lateral Raise + Rear-Delt Fly or Face Pull), then DB OHP.

## Deploy for free

Paths are relative, so the site can live at a domain root or in a subpath such as `https://username.github.io/daizuke-gym/`.

### GitHub Pages

1. Push this repo to GitHub.
2. Settings → Pages → Build and deployment → **Deploy from a branch**.
3. Branch `main`, folder **/ (root)**, then Save.
4. Open the Pages URL once on the phone so the app can cache itself, then add it to the home screen.

`.nojekyll` is included so Pages serves every file as-is. There is no build step. Do not set a custom build command.

### Vercel Hobby

1. Import the Git repository at [vercel.com](https://vercel.com).
2. Framework preset: **Other**.
3. Build command: empty. Output directory: `.` (the repository root).
4. Deploy. The Hobby plan is enough because the site is static.

Cloudflare Pages works the same way: no build command, output directory `/`.

## Tests

`npm test` checks ramp-in set counts, double progression (including the assistance decrease), separate variant history, week numbers, the time-short cut order, swap-keeps-history, version effective dates, and plan switches changing the planned session count.

`npm run test:e2e` logs a week-2 Upper A, reloads into week 3, checks the assistance target, records body weight, and checks the weekly 4-day count, then a one-week switch to the 3-day plan, then an offline reload.
