# History Quiz Competition – Digital Buzzer Application
## System Architecture & Engineering Blueprint

---

## 1. Requirements Overview

A production-grade, mobile-friendly web application for live **History Quiz Competitions** built with a **Royal Heritage & Antique Gold** visual identity:

1. **Admin Panel** (`/admin/*`): Secure Supabase Auth login, competition lifecycle controls (create/start/pause/resume/terminate), team CRUD with unique 6-digit PIN generation, live device connection monitoring, spare-device reassignment, round & question management, and activity/connection logs.
2. **Team Buzzer Interface** (`/buzz`): Accessible via shared QR code or link (`/buzz`), login with Team Name + 6-digit PIN, single-active-device lock per team, prominent mobile-first buzzer button with 4 clear states (`Waiting`, `Active`, `Won`, `Locked`), Web Audio API chimes + vibration feedback, and resilient reconnection.
3. **Live Quiz Control Panel** (`/control`): Quizmaster cockpit to start questions, open/lock/reset buzzers simultaneously for all devices, highlight the server-verified winning team, trigger emergency pause/resume, run response timers, score answers inline, and advance questions.
4. **Scoreboard & Results** (`/scoreboard` & `/admin/scoreboard`): Live leaderboard via Supabase Realtime, round-wise scoring breakdown, positive/negative/bonus scoring, authorized manual adjustments with audit reason, final rankings, and Excel (`.xlsx`) + PDF exports.

---

## 2. Application Architecture

### High-Level Topology

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         React 19 + Vite + Tailwind v4                   │
│                                                                         │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │ Portal (/)  │  │ Team Buzzer  │  │ Quizmaster   │  │ Admin Panel  │  │
│  │ & QR Entry  │  │ (/buzz)      │  │ (/control)   │  │ (/admin/*)   │  │
│  └──────┬──────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  │
│         │                │                 │                 │          │
│         └────────────────┴─────────────────┴─────────────────┘          │
│                                   │                                     │
│                   Supabase JS Client + Realtime Channels                │
└───────────────────────────────────┼─────────────────────────────────────┘
                                    │ HTTPS / WSS
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                             Supabase Platform                           │
│                                                                         │
│  ┌──────────────┐   ┌───────────────────────────┐   ┌────────────────┐  │
│  │ Supabase     │   │ PostgreSQL Database       │   │ Supabase       │  │
│  │ Auth         │   │ - Tables + Constraints    │   │ Realtime       │  │
│  │ (Admin JWT)  │   │ - Row Level Security      │   │ (Postgres      │  │
│  │              │   │ - Atomic RPC Functions    │   │  Changes &     │  │
│  └──────────────┘   │   (SELECT ... FOR UPDATE) │   │  Presence)     │  │
│                     └───────────────────────────┘   └────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

### Design Choices
- **PostgreSQL `SECURITY DEFINER` RPCs over Edge Functions for buzzer arbitration**: Executing `submit_buzz` inside PostgreSQL avoids serverless cold starts and places `SELECT ... FOR UPDATE`, unique constraint enforcement, `clock_timestamp()` latency recording, `buzzer_events` insertion, and `competitions` state update inside one atomic ACID transaction.
- **No direct table writes for Teams**: Anonymous/team clients cannot `INSERT`/`UPDATE`/`DELETE` any table directly via PostgREST. They authenticate using a Team Name + 6-digit PIN via `team_login_with_pin` RPC, receive a 256-bit `session_token`, and invoke strict RPCs (`team_get_state`, `team_heartbeat`, `submit_buzz`).
- **Realtime + Self-Healing Sync**: Every client subscribes to Supabase Realtime `postgres_changes` on `competitions`, `scores`, and `team_sessions`, plus performs immediate state reconciliation on reconnect (`ONLINE` / `visibilitychange`) and periodic lightweight heartbeats.

---

## 3. Database Schema

### Tables
1. `admins` — Linked to `auth.users(id)`, stores `email`, `full_name`, `role`.
2. `competitions` — Stores competition state (`draft`, `active`, `paused`, `completed`), `active_round_id`, `active_question_id`, `buzzer_state` (`waiting`, `open`, `locked`, `paused`), `buzz_epoch`, `buzzer_opened_at`, `question_timer_seconds`, `question_started_at`, `winning_team_id`, `winning_buzz_id`.
3. `rounds` — Round metadata (`round_number`, `title`, `default_points`, `negative_points`, `bonus_points`, `time_limit_seconds`, `status`).
4. `questions` — Question bank per round (`question_number`, `prompt`, `answer`, `historical_era`, `points`, `negative_points`, `bonus_points`, `time_limit_seconds`, `status`).
5. `teams` — Registered teams (`name`, generated `normalized_name`, `institution`, `pin_code` 6-digit numeric, `is_active`, `allow_reassignment`).
6. `team_sessions` — Active device bindings (`team_id`, `session_token`, `device_fingerprint`, `device_label`, `status`, `last_seen_at`). Enforces **1 active device per team** via partial unique index `(team_id) WHERE status = 'active'`.
7. `buzzer_events` — Immutable server-timestamped buzz log (`question_id`, `buzz_epoch`, `team_id`, `is_winner`, `status`, `server_received_at`, `response_ms`). Enforces **1 winner per `(question_id, buzz_epoch)`** and **1 valid press per `(question_id, buzz_epoch, team_id)`** via partial unique indexes.
8. `scores` — Materialized per-round team score totals (`points`, `bonus_points`, `penalty_points`, generated `total_points`).
9. `score_transactions` — Immutable ledger of every positive, negative, bonus, and manual adjustment entry with `reason` and `created_by`.
10. `activity_logs` — Audit trail of admin actions, logins, device reassignments, buzzer wins, and score adjustments.

### Safe Public Projections
- `public_teams` view exposes `(id, competition_id, name, institution, is_active, allow_reassignment)` — **never** `pin_code`.
- `public_questions` view / RPC exposes active question `prompt`, `historical_era`, `points`, `time_limit_seconds` — **never** `answer` until revealed or only to admins.

---

## 4. Server-Side First-Buzzer Detection Mechanism

When a team presses the buzzer, the frontend sends **only** `(session_token, question_id)` to `submit_buzz`:
1. The RPC verifies the `session_token` exists in `team_sessions` with `status = 'active'` and an active team.
2. It executes `SELECT * FROM competitions WHERE id = v_comp_id FOR UPDATE;` — acquiring an exclusive row lock so concurrent requests queue and execute sequentially on the database server.
3. Inside the lock:
   - Checks `status = 'active'`, `active_question_id = p_question_id`, `buzzer_state = 'open'`, and `winning_team_id IS NULL`.
   - **First arrival**: Computes `response_ms` using PostgreSQL `clock_timestamp() - buzzer_opened_at`, inserts `buzzer_events` with `is_winner = true, status = 'won'`, updates `competitions` (`buzzer_state = 'locked', winning_team_id = ...`), logs to `activity_logs`, and returns `{ outcome: 'won', ... }`.
   - **Subsequent arrivals**: Because the first transaction already set `buzzer_state = 'locked'` and `winning_team_id`, every subsequent queued transaction sees the locked state, records `locked_out` (or `duplicate` if same team), and returns `{ outcome: 'locked_out', winning_team_id, winning_team_name }`.
4. **Database safety net**: Even if logic were bypassed, `UNIQUE INDEX idx_one_winner_per_question_epoch ON buzzer_events (question_id, buzz_epoch) WHERE is_winner = true` guarantees only one winner can ever be persisted.
5. **Realtime broadcast**: Updating `competitions` triggers Supabase Realtime `postgres_changes`, locking every connected client screen within milliseconds.

---

## 5. Frontend Pages & Component Plan

- **Design System (`src/index.css`, `src/components/ui/*`)**: Royal Heritage + Antique Gold palette (`#17243A`, `#C6A15B`, `#F3EBDD`, `#702F3D`, `#FFFDF7`, `#566274`, `#16845B`, `#D94848`, `#8A8174`), `Playfair Display` + `Inter` fonts, reusable `Card`, `Button`, `Badge`, `Modal`, `StatCard`, `StatusPill`, `QrJoinModal`, `ConfigGuard`.
- **Pages**:
  - `HomePage` (`/`) — Royal Heritage entry portal, live active competition summary, QR code access for teams, quick navigation.
  - `TeamBuzzerPage` (`/buzz`) — Team login (Name + 6-digit PIN), device lock enforcement, giant accessible mobile buzzer button, response timer, sound + vibration feedback, live team score badge.
  - `ScoreboardPage` (`/scoreboard`) — Public real-time leaderboard, round-wise matrix, podium highlights, Excel & PDF exports.
  - `AdminLoginPage` (`/admin/login`) — Admin authentication via Supabase Auth.
  - `AdminLayout` + sub-pages (`/admin`, `/admin/teams`, `/admin/rounds`, `/admin/scoreboard`, `/admin/logs`):
    - `AdminOverviewPage` — Competition lifecycle & live stats.
    - `AdminTeamsPage` — Team CRUD, 6-digit PIN generation, device connection status, spare-device release/reassignment, QR poster generator.
    - `AdminRoundsPage` — Rounds & Questions CRUD with import/quick-add.
    - `AdminScoreboardPage` — Score corrections, bonus/penalty awards, round breakdown, Excel/PDF export.
    - `AdminLogsPage` — Activity & connection audit log viewer.
  - `QuizControlPage` (`/control`) — Live Quizmaster Control Panel with large tactile controls, winning team spotlight, timer, quick scoring, and connected team status grid.

---

## 6. Security & Concurrency Threat Mitigations

| Threat / Edge Case | Mitigation |
|---|---|
| Simultaneous buzzer taps | PostgreSQL `FOR UPDATE` row lock + unique partial index `idx_one_winner_per_question_epoch` |
| Client clock spoofing | Client timestamps completely ignored; server uses `clock_timestamp()` |
| Duplicate button mashing | Client disables button while in-flight + DB unique index `(question_id, buzz_epoch, team_id)` |
| Two devices logging into one team | Partial unique index `(team_id) WHERE status = 'active'` rejects second device unless admin releases/reassigns |
| Team reading other teams' PINs or answers | RLS blocks direct `teams` & `questions` reads for anon; public reads use `public_teams` & RPCs |
| Team spoofing admin actions | All admin RPCs enforce `is_admin()` (`EXISTS (SELECT 1 FROM admins WHERE id = auth.uid())`) |
| Network drop / browser refresh | `session_token` + `device_fingerprint` in `localStorage` seamlessly resumes active session; Realtime resubscribes automatically |
| Stale disconnected device locking out a spare phone | Admin can click "Release Device" (`admin_revoke_team_session`) to immediately allow spare device login |
