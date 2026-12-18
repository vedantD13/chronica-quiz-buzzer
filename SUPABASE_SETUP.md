# Supabase Backend Setup Guide

Follow these steps to provision your Supabase backend for the **History Quiz Competition – Digital Buzzer System**:

## 1. Create a Supabase Project
1. Go to [https://supabase.com/dashboard](https://supabase.com/dashboard) and create a new project.
2. Copy your **Project URL** and **Anon (public) API Key** from **Project Settings → API**.

## 2. Configure Environment Variables
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

## 3. Run Database Migrations
Open **SQL Editor** in your Supabase Dashboard and execute the migration scripts in order:
1. `supabase/migrations/001_initial_schema.sql` — creates all 10 tables, partial unique indexes, safe public views (`public_teams`, `public_questions`), RLS policies, and Realtime publication.
2. `supabase/migrations/002_rpc_functions.sql` — creates all `SECURITY DEFINER` RPC functions including atomic first-buzzer detection (`submit_buzz`), team PIN login, device lock release, and scoring ledger operations.
3. `supabase/migrations/003_competition_enhancements.sql` — adds rebound exclusion lockouts (`excluded_team_ids`), timer freeze on pause, auto-lock on timeout, team PIN brute-force rate limiting, and super-admin co-admin management RPCs.
4. `supabase/migrations/004_competition_rules.sql` — adds `competitions.rules_text` and updates `team_get_state` so players see custom competition rules and round scoring tables.
5. `supabase/migrations/005_bugfixes.sql` — preserves the active question countdown across Dashboard pause/resume (`admin_set_competition_status`).
6. `supabase/migrations/006_latency_fairness_and_unique_join.sql` — adds unique competition join codes (`join_code`, `admin_rotate_join_code`, `resolve_join_code`), low-latency `submit_buzz` lock ordering, and network ping/reaction telemetry.

## 4. Create Your First Admin Account
1. In **Supabase Auth → Users**, create an admin user (email + password), or use the **First-Time Admin Setup** flow on `/admin/login` after creating the user in Supabase Auth (with email confirmation disabled or confirmed).
2. On first login at `/admin/login`, if no admin exists in `public.admins`, the app automatically calls `admin_bootstrap_self` to promote that first authenticated user to `super_admin`.
3. To add additional admins later, insert their `auth.users.id`, email, and name into `public.admins` via SQL Editor:
   ```sql
   INSERT INTO public.admins (id, email, full_name, role)
   VALUES ('<auth-user-uuid>', 'quizmaster@school.edu', 'Quizmaster', 'quizmaster');
   ```

## 5. Deploy to Vercel (HTTPS)
1. Push the repository to GitHub/GitLab/Bitbucket and import into **Vercel**.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Project Environment Variables.
3. Deploy — `vercel.json` is preconfigured for React Router SPA rewrites over HTTPS.
