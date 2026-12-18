# Royal Archives – History Quiz Competition & Digital Buzzer System

A real-time, server-arbitrated History Quiz Competition & Digital Buzzer web application built with **React + Vite**, **Tailwind CSS v4**, **Supabase (Auth, PostgreSQL, RPCs, Realtime, RLS)**, and a **Royal Heritage + Antique Gold** visual design system.

## Key Capabilities

- **Admin Panel (`/admin`)**: Secure Supabase Auth login, competition lifecycle controls (start/pause/resume/terminate), team registration with unique 6-digit PIN generation, live device connection status, spare-device lock release, round & question CRUD, manual score adjustments, and audit logs.
- **Team Buzzer Interface (`/buzz`)**: Accessed via shared QR code or link with zero app installation. Team Name + 6-digit PIN login, single-active-device enforcement, four clear states (`Waiting`, `Active`, `Won`, `Locked`), Web Audio API chimes + vibration feedback, and resilient session restoration on refresh/reconnect.
- **Live Quiz Control Panel (`/control`)**: Start questions, open/lock/reset buzzers simultaneously across all devices, highlight the server-verified winning team, emergency pause/resume, response countdown timer, and instant inline scoring.
- **Scoreboard & Exports (`/scoreboard`)**: Live leaderboard with round-by-round breakdown, positive/negative/bonus scoring, final rankings, and Excel (`.xlsx`) + PDF export.

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Configure Supabase**
   - Copy `.env.example` to `.env` and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
   - Follow [SUPABASE_SETUP.md](./SUPABASE_SETUP.md) to run `supabase/migrations/001_initial_schema.sql` and `supabase/migrations/002_rpc_functions.sql` in your Supabase SQL Editor.
3. **Run development server**
   ```bash
   npm run dev
   ```
4. **Run automated tests**
   ```bash
   npm test
   ```
5. **Build for production**
   ```bash
   npm run build
   ```

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System architecture, schema, atomic server-side first-buzzer detection, frontend plan, and security/concurrency mitigations.
- [SUPABASE_SETUP.md](./SUPABASE_SETUP.md) — Step-by-step Supabase migration, admin setup, and HTTPS Vercel deployment guide.
