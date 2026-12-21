# Study Planner (Multi-User Syllabus Tracker)

A zero-dependency Node.js + vanilla JavaScript Progressive Web App (PWA) for multi-user syllabus tracking, spaced-repetition revision, and deterministic exam study planning.

## Features

- **Multi-User Accounts & Isolation**
  - Sign up and sign in with `scrypt`-hashed passwords and `HttpOnly`, `SameSite=Lax` session cookies.
  - Each user's data is stored in an isolated JSON file (`DATA_DIR/users/<id>.json`).
  - Built-in rate limiting on registration/login, CSRF origin validation, password change (invalidates active sessions), and account deletion.
- **Deterministic Study Planner (`public/planner.js`)**
  - Generates non-overlapping daily study (`S`), spaced revision (`R1`/`R2`/`R3` with 1/3/5-day gaps), practice (`P`), and mock (`M`) sessions based on exam dates, subject priority, topic importance (`H`/`M`/`L`), and difficulty.
  - Respects per-day available hours, study time windows (`start`–`end`), session/break durations, and unavailable dates.
  - Automatically detects missed sessions, reschedules unfinished work forward, and warns when remaining study hours cannot fit before an exam.
- **Offline-First PWA & Multi-Device Sync (`public/sw.js`, `public/merge.js`)**
  - Works offline via Service Worker (`planner-v3`, network-first) and `localStorage`.
  - Conflict-free per-item merging using timestamps (`u`) and delete tombstones (`x: 1`) so edits across multiple devices are preserved.
- **Modern UI & Study Tools**
  - **Dashboard** (simplified 2-column layout with progress ring, today's schedule, and exam countdowns)
  - **My Subjects** (color/icon swatches, drag-and-drop topic ordering, subtopics, weak flags, quick syllabus import with live editable preview)
  - **Study Planner** (7-day schedule + built-in Pomodoro focus timer)
  - **Calendar**, **Revision Tracker**, **Progress Analytics**, **Notes** (searchable across all topics), and **Settings** (Light/Dark/Auto theme, JSON export/import, legacy progress migration)
- **Legacy Compatibility**
  - Preserves existing `data.json` and supports the unauthenticated `/api/state` endpoint by default (disable with `LEGACY_API=off`).

## Repository Structure

```text
.
├── public/
│   ├── icons/                # PWA icons
│   ├── index.html            # Responsive SPA UI (HTML/CSS/JS)
│   ├── legacy-syllabus.js    # Original syllabus data for migration
│   ├── manifest.webmanifest  # PWA manifest
│   ├── merge.js              # Conflict-free document merge logic
│   ├── planner.js            # Deterministic study-plan generator
│   └── sw.js                 # Service worker (network-first, planner-v3)
├── tests/
│   ├── api.test.js           # 24 API, auth, concurrency & security checks
│   └── ui.test.py            # End-to-end Playwright browser tests
├── .gitignore
├── data.json                 # Legacy shared state file (untouched)
├── package.json              # Scripts: start, test (Node 18+)
├── README.md
├── server.js                 # Zero-dependency HTTP/API server
└── vercel.json               # Vercel services configuration
```

## Quick Start

Requires **Node.js 18+** (no external npm dependencies).

```bash
git clone https://github.com/tanmaypande/syllabus_track.git
cd syllabus_track
npm start
```

Then open [http://localhost:3000](http://localhost:3000) in your browser.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port the HTTP server listens on. |
| `DATA_DIR` | `./userdata` | Directory for `accounts.json`, `sessions.json`, and `users/<id>.json`. Mount persistent storage here in production. |
| `LEGACY_API` | `on` | Set to `off` to disable the legacy unauthenticated `/api/state` endpoint. |
| `LEGACY_FILE` | `./data.json` | Path to the legacy shared state file. |

## Tests

- **API & Security Tests** (runs an isolated server on a temporary directory):
  ```bash
  npm test
  ```
- **UI End-to-End Tests** (requires Python 3 + Playwright with Chromium):
  ```bash
  python3 tests/ui.test.py
  ```

## Storage & Hosting Notes

- Each student has their own file `DATA_DIR/users/<id>.json`; accounts are in `accounts.json` (`scrypt`-hashed passwords), sessions in `sessions.json`. Writes are atomic and merged per item.
- **Persistent disk hosts (Render / Railway / Fly / VPS):** Set `DATA_DIR` to a mounted persistent disk (e.g. `/var/data`) so user data survives redeploys. No Root Directory override is needed now that `package.json` and `server.js` live at the repository root.
- **Serverless hosts (Vercel):** Vercel's filesystem is ephemeral/read-only outside `/tmp`, so JSON file storage will not persist across invocations. Move `/api/*` storage to a database (e.g. Postgres / Neon) before relying on production accounts on Vercel.

## Migrating Existing Progress

1. `data.json` and the old client's local progress are never modified or deleted.
2. Create an account in the app and open **Settings → Import it** (if old local progress is detected) or **Import old export…** to load a JSON backup from another device.
3. Set exam dates on your imported subjects to generate a personalized study plan.
