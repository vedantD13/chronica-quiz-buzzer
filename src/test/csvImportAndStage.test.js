import { describe, it, expect } from 'vitest';
import { parseBulkQuestions } from '../lib/questionImport';
import { toRoman } from '../lib/roman';

describe('Roman Numeral Round Formatter', () => {
  it('formats round numbers into classical Roman numerals', () => {
    expect(toRoman(1)).toBe('I');
    expect(toRoman(4)).toBe('IV');
    expect(toRoman(9)).toBe('IX');
    expect(toRoman(14)).toBe('XIV');
  });
});

describe('Bulk CSV & JSON Question Importer', () => {
  it('parses quoted CSV with headers and defaults', () => {
    const csv = `prompt,answer,historical_era,points,negative_points,bonus_points,time_limit_seconds
"Which 1215 charter, signed at Runnymede, limited royal power?",Magna Carta,Medieval England,15,5,5,25
"Who wrote The Histories?",Herodotus,Ancient Greece`;

    const items = parseBulkQuestions(csv, {
      points: 10,
      negativePoints: 0,
      bonusPoints: 5,
      timeLimitSeconds: 30,
    });

    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      prompt: 'Which 1215 charter, signed at Runnymede, limited royal power?',
      answer: 'Magna Carta',
      historicalEra: 'Medieval England',
      points: 15,
      negativePoints: 5,
      bonusPoints: 5,
      timeLimitSeconds: 25,
    });
    expect(items[1].points).toBe(10);
    expect(items[1].timeLimitSeconds).toBe(30);
  });

  it('parses JSON array payloads and rejects incomplete items', () => {
    const json = JSON.stringify([
      {
        prompt: 'In what year did the Berlin Wall fall?',
        answer: '1989',
        historical_era: 'Cold War',
        points: 20,
      },
    ]);

    const items = parseBulkQuestions(json);
    expect(items).toHaveLength(1);
    expect(items[0].answer).toBe('1989');

    expect(() =>
      parseBulkQuestions(JSON.stringify([{ prompt: 'Missing answer only' }]))
    ).toThrow(/missing/i);
  });
});
