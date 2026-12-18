import { describe, it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';

/**
 * Optional live Supabase RLS, RPC & Concurrency integration suite.
 * Run against your Supabase project with:
 *   VITE_SUPABASE_LIVE_TEST=true npm test
 *
 * Optionally set VITE_SUPABASE_TEST_TEAM_A_NAME, VITE_SUPABASE_TEST_TEAM_A_PIN,
 * VITE_SUPABASE_TEST_TEAM_B_NAME, VITE_SUPABASE_TEST_TEAM_B_PIN, and
 * VITE_SUPABASE_TEST_QUESTION_ID to also test live simultaneous submit_buzz.
 */
const runLive = process.env.VITE_SUPABASE_LIVE_TEST === 'true';
const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

describe.skipIf(!runLive || !url || !key)('Live Supabase RLS & RPC Integration', () => {
  const anon = createClient(url || 'https://example.supabase.co', key || 'anon');

  it('blocks anonymous direct SELECT on private teams (PINs) and questions (answers)', async () => {
    const teamsRes = await anon.from('teams').select('*').limit(1);
    const questionsRes = await anon.from('questions').select('*').limit(1);

    expect(teamsRes.error || teamsRes.data?.length === 0).toBeTruthy();
    expect(questionsRes.error || questionsRes.data?.length === 0).toBeTruthy();
  });

  it('blocks anonymous direct writes to competitions and scores', async () => {
    const compWrite = await anon
      .from('competitions')
      .insert({ title: 'Unauthorized Test' });
    const scoreWrite = await anon
      .from('scores')
      .update({ points: 999 })
      .neq('points', -99999);

    expect(compWrite.error).toBeTruthy();
    expect(scoreWrite.error || scoreWrite.data?.length === 0).toBeTruthy();
  });

  it('allows anonymous read of safe public_teams, public_questions, and get_server_time', async () => {
    const pubTeams = await anon.from('public_teams').select('id,name').limit(5);
    const pubQuestions = await anon.from('public_questions').select('id,prompt').limit(5);
    const serverTime = await anon.rpc('get_server_time');

    expect(pubTeams.error).toBeNull();
    expect(pubQuestions.error).toBeNull();
    expect(serverTime.error).toBeNull();
  });

  const teamA = process.env.VITE_SUPABASE_TEST_TEAM_A_NAME;
  const pinA = process.env.VITE_SUPABASE_TEST_TEAM_A_PIN;
  const teamB = process.env.VITE_SUPABASE_TEST_TEAM_B_NAME;
  const pinB = process.env.VITE_SUPABASE_TEST_TEAM_B_PIN;
  const questionId = process.env.VITE_SUPABASE_TEST_QUESTION_ID;

  it.skipIf(!teamA || !pinA || !teamB || !pinB || !questionId)(
    'arbitrates simultaneous live submit_buzz calls with strictly one winner',
    async () => {
      const loginA = await anon.rpc('team_login_with_pin', {
        p_team_name: teamA,
        p_pin_code: pinA,
        p_device_fingerprint: `live-test-a-${Date.now()}`,
        p_device_label: 'Vitest Live A',
        p_user_agent: 'vitest',
      });
      const loginB = await anon.rpc('team_login_with_pin', {
        p_team_name: teamB,
        p_pin_code: pinB,
        p_device_fingerprint: `live-test-b-${Date.now()}`,
        p_device_label: 'Vitest Live B',
        p_user_agent: 'vitest',
      });

      expect(loginA.data?.success).toBe(true);
      expect(loginB.data?.success).toBe(true);

      try {
        const [buzzA, buzzB] = await Promise.all([
          anon.rpc('submit_buzz', {
            p_session_token: loginA.data.session_token,
            p_question_id: questionId,
          }),
          anon.rpc('submit_buzz', {
            p_session_token: loginB.data.session_token,
            p_question_id: questionId,
          }),
        ]);

        const outcomes = [buzzA.data?.outcome, buzzB.data?.outcome];
        expect(outcomes.filter((o) => o === 'won')).toHaveLength(1);
        expect(outcomes.filter((o) => o === 'locked_out')).toHaveLength(1);
      } finally {
        await Promise.all([
          anon.rpc('team_logout', { p_session_token: loginA.data.session_token }),
          anon.rpc('team_logout', { p_session_token: loginB.data.session_token }),
        ]);
      }
    }
  );
});
