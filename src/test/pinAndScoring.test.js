import { describe, it, expect } from 'vitest';
import { generateUniqueSixDigitPin, isValidSixDigitPin } from '../lib/pin';
import { buildLeaderboardRows } from '../lib/exportUtils';

describe('6-Digit Team PIN Utilities', () => {
  it('generates valid 6-digit numeric PINs avoiding collisions', () => {
    const existing = new Set(['123456', '654321']);
    for (let i = 0; i < 100; i += 1) {
      const pin = generateUniqueSixDigitPin(existing);
      expect(isValidSixDigitPin(pin)).toBe(true);
      expect(existing.has(pin)).toBe(false);
      existing.add(pin);
    }
  });

  it('accepts zero-padded 6-digit PINs and rejects malformed PINs', () => {
    expect(isValidSixDigitPin('000001')).toBe(true);
    expect(isValidSixDigitPin('12345')).toBe(false);
    expect(isValidSixDigitPin('1234567')).toBe(false);
    expect(isValidSixDigitPin('12ab56')).toBe(false);
    expect(isValidSixDigitPin('12 456')).toBe(false);
  });
});

describe('Leaderboard & Round-Wise Score Calculation', () => {
  const teams = [
    { id: 't1', name: 'Tudors', institution: 'Oxford' },
    { id: 't2', name: 'Medici', institution: 'Florence' },
    { id: 't3', name: 'Mughals', institution: 'Delhi' },
  ];

  const rounds = [
    { id: 'r1', round_number: 1, title: 'Ancient' },
    { id: 'r2', round_number: 2, title: 'Medieval' },
  ];

  it('calculates positive, bonus, penalty, and manual adjustments accurately with tie-aware ranks', () => {
    const scores = [
      { team_id: 't1', round_id: 'r1', points: 20, bonus_points: 5, penalty_points: 0 },
      { team_id: 't1', round_id: 'r2', points: 10, bonus_points: 0, penalty_points: 5 }, // total 30
      { team_id: 't2', round_id: 'r1', points: 25, bonus_points: 5, penalty_points: 0 }, // total 30 (tie with t1, equal bonus -> alpha)
      { team_id: 't3', round_id: 'r1', points: 10, bonus_points: 0, penalty_points: 5 }, // total 5
    ];

    const board = buildLeaderboardRows(teams, rounds, scores);

    expect(board[0].teamName).toBe('Medici');
    expect(board[0].grandTotal).toBe(30);
    expect(board[0].rank).toBe(1);

    expect(board[1].teamName).toBe('Tudors');
    expect(board[1].grandTotal).toBe(30);
    expect(board[1].rank).toBe(1);

    expect(board[2].teamName).toBe('Mughals');
    expect(board[2].grandTotal).toBe(5);
    expect(board[2].rank).toBe(3);
  });
});
