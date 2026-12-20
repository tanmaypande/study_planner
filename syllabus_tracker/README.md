# Study Planner (multi-user upgrade of Syllabus Tracker)
Zero-dependency Node.js server + vanilla JS PWA. Start: `node server.js` (reads `PORT`).

## Environment variables
- `PORT` – as before.
- `DATA_DIR` – where accounts and per-user data live (default `./userdata`). **Point this at a persistent disk** or data is lost on redeploy.
- `LEGACY_API=off` – disable the old unauthenticated `/api/state` once everyone has moved to accounts (default: on, so the already-installed old app keeps working).
- `LEGACY_FILE` – path of the old shared state file (default `./data.json`, untouched by the new code).

## Storage / hosting (read this)
Each student has their own file `DATA_DIR/users/<id>.json`; accounts are in `accounts.json` (scrypt-hashed passwords), sessions in `sessions.json`. Writes are atomic and merged per item, so two devices editing at once lose nothing.
Free hosts (e.g. Render free) have an **ephemeral disk**: attach a persistent disk (Render: Disks, ~$0.25/GB/month, mount at `/var/data`, set `DATA_DIR=/var/data`) or use a VPS. Without it, users' server copies reset on redeploy (each device's local copy re-uploads on next open, but do not rely on that). Single instance only (file storage). If you outgrow this, move to Postgres (Neon/Supabase free tiers) behind the same `/api` shape.
Back up regularly: copy `DATA_DIR` (or each user's Export JSON).

## Migrating existing progress (nothing is overwritten)
1. `data.json` and the old client's local progress are never modified or deleted.
2. Open the new app, create your profile, go to **Profile & Settings → Import old progress**. It imports all 8 subjects (original wording, priorities, Studied/R1/R2, notes, weak flags) as normal editable subjects. Then set each subject's exam date.
3. Progress from another device: in the old app use More → Export JSON, then in the new app Import old-tracker export.
Take a backup first: `cp data.json data.json.bak`.

## Deploy
Merge the PR, deploy as usual (same start command). The service worker is network-first and the cache name changed (`planner-v2`), so installed apps pick up the new version on the next online open (close/reopen once).

## Tests
`node tests/api.test.js` (auth, isolation, concurrency, security) and `python3 tests/ui.test.py` (needs Playwright + Chromium).
