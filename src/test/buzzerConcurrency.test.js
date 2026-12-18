import { describe, it, expect } from 'vitest';

/**
 * Simulates the PostgreSQL serialized critical section (SELECT ... FOR UPDATE)
 * implemented in supabase/migrations/002_rpc_functions.sql + 003_competition_enhancements.sql.
 */
class AtomicBuzzerServerSimulator {
  constructor() {
    this.competition = {
      id: 'comp-1',
      status: 'active',
      active_question_id: 'q-1',
      buzzer_state: 'open',
      buzz_epoch: 1,
      winning_team_id: null,
      excluded_team_ids: [],
    };
    this.teams = new Map([
      ['team-1', { id: 'team-1', name: 'Athena', pin: '111111', active: true, allowReassign: false }],
      ['team-2', { id: 'team-2', name: 'Sparta', pin: '222222', active: true, allowReassign: false }],
      ['team-3', { id: 'team-3', name: 'Thebes', pin: '333333', active: true, allowReassign: false }],
    ]);
    this.activeSessions = new Map();
    this.loginFailures = new Map();
    this.buzzEvents = [];
    this.lockQueue = Promise.resolve();
  }

  runSerialized(fn) {
    const next = this.lockQueue.then(() => fn());
    this.lockQueue = next.catch(() => {});
    return next;
  }

  login(teamName, pin, fingerprint) {
    return this.runSerialized(() => {
      const attemptKey = `${fingerprint}:${teamName.trim().toLowerCase()}`;
      const failCount = this.loginFailures.get(attemptKey) || 0;
      if (failCount >= 8) {
        return { success: false, code: 'RATE_LIMITED' };
      }

      const team = Array.from(this.teams.values()).find(
        (t) => t.name.toLowerCase() === teamName.trim().toLowerCase() && t.pin === pin
      );
      if (!team) {
        this.loginFailures.set(attemptKey, failCount + 1);
        return { success: false, code: 'INVALID_CREDENTIALS' };
      }
      this.loginFailures.delete(attemptKey);

      const existing = this.activeSessions.get(team.id);
      if (existing) {
        if (existing.fingerprint === fingerprint) {
          return { success: true, reconnected: true, session_token: existing.token };
        }
        if (!team.allowReassign) {
          return { success: false, code: 'DEVICE_ALREADY_ACTIVE' };
        }
        team.allowReassign = false;
      }

      const token = `tok-${team.id}-${fingerprint}`;
      this.activeSessions.set(team.id, { token, fingerprint });
      return { success: true, reconnected: false, session_token: token };
    });
  }

  releaseDevice(teamId) {
    return this.runSerialized(() => {
      this.activeSessions.delete(teamId);
      const team = this.teams.get(teamId);
      if (team) team.allowReassign = true;
    });
  }

  submitBuzz(sessionToken, questionId) {
    return this.runSerialized(() => {
      const entry = Array.from(this.activeSessions.entries()).find(
        ([, s]) => s.token === sessionToken
      );
      if (!entry) return { outcome: 'unauthorized' };
      const [teamId] = entry;

      if (this.competition.status !== 'active') return { outcome: 'rejected' };
      if (this.competition.active_question_id !== questionId) return { outcome: 'rejected' };
      if (this.competition.excluded_team_ids.includes(teamId)) {
        return { outcome: 'excluded', reason: 'rebound_locked' };
      }

      const alreadyBuzzed = this.buzzEvents.some(
        (e) =>
          e.questionId === questionId &&
          e.epoch === this.competition.buzz_epoch &&
          e.teamId === teamId
      );
      if (alreadyBuzzed) {
        return {
          outcome: this.competition.winning_team_id === teamId ? 'won' : 'duplicate',
          winning_team_id: this.competition.winning_team_id,
        };
      }

      if (this.competition.buzzer_state === 'open' && !this.competition.winning_team_id) {
        this.competition.buzzer_state = 'locked';
        this.competition.winning_team_id = teamId;
        this.buzzEvents.push({
          questionId,
          epoch: this.competition.buzz_epoch,
          teamId,
          isWinner: true,
          status: 'won',
        });
        return { outcome: 'won', winning_team_id: teamId };
      }

      this.buzzEvents.push({
        questionId,
        epoch: this.competition.buzz_epoch,
        teamId,
        isWinner: false,
        status: 'locked_out',
      });
      return { outcome: 'locked_out', winning_team_id: this.competition.winning_team_id };
    });
  }

  resetBuzzer(excludeWinner = false) {
    return this.runSerialized(() => {
      if (
        excludeWinner &&
        this.competition.winning_team_id &&
        !this.competition.excluded_team_ids.includes(this.competition.winning_team_id)
      ) {
        this.competition.excluded_team_ids.push(this.competition.winning_team_id);
      } else if (!excludeWinner) {
        this.competition.excluded_team_ids = [];
      }
      this.competition.buzz_epoch += 1;
      this.competition.buzzer_state = 'open';
      this.competition.winning_team_id = null;
    });
  }
}

describe('Atomic Buzzer Concurrency, Rebounds & Single-Device Lock', () => {
  it('allows strictly ONE winner when multiple teams buzz simultaneously and locks all others', async () => {
    const sim = new AtomicBuzzerServerSimulator();
    const l1 = await sim.login('Athena', '111111', 'dev-a');
    const l2 = await sim.login('Sparta', '222222', 'dev-b');
    const l3 = await sim.login('Thebes', '333333', 'dev-c');

    const results = await Promise.all([
      sim.submitBuzz(l1.session_token, 'q-1'),
      sim.submitBuzz(l2.session_token, 'q-1'),
      sim.submitBuzz(l3.session_token, 'q-1'),
    ]);

    expect(results.filter((r) => r.outcome === 'won')).toHaveLength(1);
    expect(results.filter((r) => r.outcome === 'locked_out')).toHaveLength(2);
    expect(sim.competition.buzzer_state).toBe('locked');
  });

  it('locks out wrong-answer winner on rebound while allowing remaining teams to buzz', async () => {
    const sim = new AtomicBuzzerServerSimulator();
    const l1 = await sim.login('Athena', '111111', 'dev-a');
    const l2 = await sim.login('Sparta', '222222', 'dev-b');

    const first = await sim.submitBuzz(l1.session_token, 'q-1');
    expect(first.outcome).toBe('won');

    await sim.resetBuzzer(true);

    // Athena cannot buzz on rebound
    const reboundExcluded = await sim.submitBuzz(l1.session_token, 'q-1');
    expect(reboundExcluded.outcome).toBe('excluded');

    // Sparta wins rebound
    const reboundWin = await sim.submitBuzz(l2.session_token, 'q-1');
    expect(reboundWin.outcome).toBe('won');
  });

  it('rate-limits repeated failed PIN attempts', async () => {
    const sim = new AtomicBuzzerServerSimulator();
    for (let i = 0; i < 8; i += 1) {
      const res = await sim.login('Athena', '999999', 'attacker-dev');
      expect(res.code).toBe('INVALID_CREDENTIALS');
    }
    const blocked = await sim.login('Athena', '111111', 'attacker-dev');
    expect(blocked.success).toBe(false);
    expect(blocked.code).toBe('RATE_LIMITED');
  });

  it('enforces single active device per team and supports admin spare-device release', async () => {
    const sim = new AtomicBuzzerServerSimulator();
    const firstDevice = await sim.login('Athena', '111111', 'phone-1');
    expect(firstDevice.success).toBe(true);

    const reconnect = await sim.login('Athena', '111111', 'phone-1');
    expect(reconnect.success).toBe(true);
    expect(reconnect.reconnected).toBe(true);

    const secondDevice = await sim.login('Athena', '111111', 'phone-2');
    expect(secondDevice.success).toBe(false);
    expect(secondDevice.code).toBe('DEVICE_ALREADY_ACTIVE');

    await sim.releaseDevice('team-1');
    const spareDevice = await sim.login('Athena', '111111', 'phone-2');
    expect(spareDevice.success).toBe(true);
  });
});
