# Study Planner (Multi-User Syllabus Tracker)

A zero-dependency Node.js + vanilla JavaScript Progressive Web App (PWA) for multi-user syllabus tracking, spaced-repetition revision, and deterministic exam study planning.

> **Note:** The application lives in the [`syllabus_tracker/`](syllabus_tracker/) directory. See [`syllabus_tracker/README.md`](syllabus_tracker/README.md) for deployment and storage details.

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
  - Works offline via Service Worker (`planner-v2`) and `localStorage`.
  - Conflict-free per-item merging using timestamps (`u`) and delete tombstones (`x: 1`) so edits across multiple devices are preserved.
- **Views & Study Tools**
  - **Dashboard**, **My Subjects** (single and bulk topic entry), **Study Planner** (with built-in Pomodoro timer), **Calendar**, **Revision Tracker**, **Progress Analytics**, and **Profile & Settings** (JSON export/import and legacy progress migration).
- **Legacy Compatibility**
  - Preserves existing `syllabus_tracker/data.json` and supports the unauthenticated `/api/state` endpoint by default (disable with `LEGACY_API=off`).

## Repository Structure

```text
syllabus_track/
├── README.md
└── syllabus_tracker/
    ├── .gitignore
    ├── README.md                  # Deployment & migration guide
    ├── data.json                  # Legacy shared state file (untouched)
    ├── package.json
    ├── server.js                  # Zero-dependency HTTP/API server
    ├── public/
    │   ├── index.html             # Single-file responsive SPA UI
    │   ├── legacy-syllabus.js     # Original syllabus data for migration
    │   ├── manifest.webmanifest   # PWA manifest
    │   ├── merge.js               # Conflict-free document merge logic
    │   ├── planner.js             # Deterministic study-plan generator
    │   ├── sw.js                  # Service worker (network-first)
    │   └── icons/                 # App icons
    └── tests/
        ├── api.test.js            # 24 API, auth, concurrency & security checks
        └── ui.test.py             # End-to-end Playwright browser tests
```

## Quick Start

Requires **Node.js** (no external npm dependencies).

```bash
git clone https://github.com/tanmaypande/syllabus_track.git
cd syllabus_track/syllabus_tracker
node server.js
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
  cd syllabus_tracker
  node tests/api.test.js
  ```
- **UI End-to-End Tests** (requires Python 3 + Playwright with Chromium):
  ```bash
  cd syllabus_tracker
  python3 tests/ui.test.py
  ```

## Migrating Existing Progress

1. `syllabus_tracker/data.json` and local browser progress from the previous tracker are never overwritten.
2. Create an account in the upgraded app and open **Profile & Settings → Import old progress** (or import a JSON export from another device).
3. Set exam dates on your imported subjects to generate a personalized study plan.
