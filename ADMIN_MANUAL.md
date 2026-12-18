# Royal Archives – Administrator & Quizmaster Operations Manual

This manual explains how to configure, run, audit, and troubleshoot a live **History Quiz Competition** using the Digital Buzzer Console.

---

## 1. Console Navigation Overview

- **Sidebar (Left):**
  - **Live Event**
    - **Dashboard (`/admin`):** Create competitions, view readiness stats, and start, pause, resume, or terminate events.
    - **Control Panel (`/control`):** Live quizmaster cockpit for starting questions, locking/resetting buzzers, running rebounds, and awarding points.
  - **Preparation & Results**
    - **Teams & Devices (`/admin/teams`):** Register teams, issue/regenerate 6-digit PINs, print team credential cards, monitor device heartbeats, and release locked devices for spares.
    - **Rounds & Questions (`/admin/rounds`):** Create rounds, add/edit/reorder questions, and bulk-import via CSV or JSON.
    - **Scoreboard (`/admin/scoreboard`):** Apply manual score corrections, review the immutable Score Audit Ledger, and export Excel (`.xlsx`) or PDF reports.
- **Top Utility Bar:**
  - **Competition Selector:** Sets the active competition across all admin pages automatically.
  - **Join QR:** Opens the scannable QR code and `/buzz` URL for participant devices.
  - **Stage:** Opens the distraction-free Auditorium / Stage Projector View (`/stage`) in a new tab.
  - **Audit:** Opens Activity Logs and Co-Admin Staff management (`/admin/audit`).
  - **Manual:** Opens this in-app Administrator Manual (`/admin/manual`).

---

## 2. Pre-Event Setup Checklist

1. **Create the Competition (`Dashboard`)**
   - Click **New Competition**, set the title, description, and default question timer (in seconds).
   - Keep it in `draft` while preparing, or click **Start** once you want teams to test connecting.
2. **Configure Rounds & Questions (`Rounds & Questions`)**
   - Click **Add Round** to define round numbers, titles, default positive points, negative penalties, bonus points, and timer duration.
   - Add questions individually or click **Import CSV/JSON** to batch-load questions:
     - CSV header format: `prompt,answer,historical_era,points,negative_points,bonus_points,time_limit_seconds`
     - Official answers are protected by PostgreSQL Row Level Security and are **never** sent to team devices.
   - Use the **Up / Down** arrows on any question card to reorder questions within a round.
3. **Register Teams & Distribute Credentials (`Teams & Devices`)**
   - Click **Register Team** for each team. A unique 6-digit numeric PIN is generated automatically (click **Generate** if you want a new one).
   - Click **Print Credential Cards** to print clean cut-out cards containing each team's name, institution, 6-digit PIN, and `/buzz` URL.
4. **Verify Device Check-In**
   - Click **Join QR** in the top bar and display it on the venue screen.
   - Teams scan the QR code, enter their exact **Team Name** and **6-Digit PIN**, and tap **Connect Team Buzzer**.
   - Watch **Teams & Devices** until every team shows **Connected** (green badge).

---

## 3. Running a Live Round (`Control Panel`)

### Primary Live Controls
- **Start & Open:** Broadcasts the selected question to all `/buzz` and `/stage` screens, starts the countdown dial, and opens buzzers simultaneously.
- **Lock Buzzer:** Immediately locks buzzers across all devices without declaring a winner.
- **Next Question:** Advances sequentially to the next pending question and opens its buzzer.
- **Reveal Answer / Hide Answer:** Privately toggles the official answer on the Quizmaster's screen only.

### Scoring the Winning Team
When the first valid tap arrives at the server, PostgreSQL locks the competition row atomically (`SELECT ... FOR UPDATE`), declares one winner, and locks all other team screens:
- Use the green **Winning Banner** buttons to award **`+Correct`**, **`+Bonus`**, **`-Wrong`**, or enter a **`Custom ±`** score and click **Apply**.

### Recovery & Safety Controls
- **Rebound (Exclude):** If the winning team answers incorrectly, click **Rebound (Exclude)**. The wrong team is locked out (`REBOUND LOCKED`), while all other teams' buzzers reopen for the rebound.
- **Reset All Teams:** Clears all rebound exclusions and reopens the buzzer for every team on the current question.
- **Emergency Pause / Resume Event:** Freezes the question countdown timer at the exact remaining seconds (`remaining_seconds_on_pause`) and disables all team buzzers until resumed.
- **Auto-lock at 0s:** Check **Auto-lock at 0s** if you want buzzers to lock automatically when the countdown dial reaches `0s`.

---

## 4. Handling Common Live Issues

| Situation | Action |
|---|---|
| **Team phone battery died / spare device needed** | Go to **Teams & Devices**, click **Release Device** next to that team, and let the spare phone sign in with the team name & 6-digit PIN. |
| **Team accidentally refreshed browser** | No action required—their `localStorage` session resumes automatically on reload. |
| **Team entered wrong PIN 8 times (`RATE_LIMITED`)** | Wait 3 minutes for the automatic lockout cooldown to expire, then re-enter the exact PIN from **Teams & Devices**. |
| **Score dispute or judge appeal** | Go to **Scoreboard**, use **Manual Score Entry**, select `Correction (±)`, enter the delta and mandatory audit reason, and record. |
| **Co-quizmaster needs access** | Have them sign up/create an account in Supabase Auth, then open **Audit → Admin Staff** (`/admin/audit?tab=staff`) as `super_admin` and grant them `quizmaster` or `scorer`. |

---

## 5. Concluding & Exporting Results

1. On **Dashboard**, click **Terminate** on the active competition to lock all buzzers and certify final standings.
2. On **Scoreboard**, click **Export Excel** (`.xlsx`) or **Export PDF** to download official round-wise standings and totals.
3. Review **Audit → Activity Logs** (`/admin/audit`) for a complete timestamped record of all logins, device releases, buzzer wins, and score adjustments.
