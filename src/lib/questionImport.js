/**
 * Parses CSV or JSON bulk question input into normalized question objects.
 * CSV columns: prompt,answer,historical_era,points,negative_points,bonus_points,time_limit_seconds
 */
export function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseBulkQuestions(rawText, defaults = {}) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    throw new Error('Paste CSV or JSON questions before importing.');
  }

  const fallbackPoints = Number(defaults.points ?? 10);
  const fallbackNeg = Number(defaults.negativePoints ?? 0);
  const fallbackBonus = Number(defaults.bonusPoints ?? 5);
  const fallbackTimer = Number(defaults.timeLimitSeconds ?? 30);

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    const items = Array.isArray(parsed) ? parsed : [parsed];
    if (items.length === 0) throw new Error('JSON array contains no questions.');

    return items.map((item, idx) => {
      const prompt = String(item.prompt || item.question || '').trim();
      const answer = String(item.answer || '').trim();
      if (!prompt || !answer) {
        throw new Error(`JSON item #${idx + 1} is missing "prompt" or "answer".`);
      }
      return {
        prompt,
        answer,
        historicalEra: item.historical_era || item.era || '',
        points: Number(item.points ?? fallbackPoints),
        negativePoints: Number(item.negative_points ?? item.negativePoints ?? fallbackNeg),
        bonusPoints: Number(item.bonus_points ?? item.bonusPoints ?? fallbackBonus),
        timeLimitSeconds: Number(
          item.time_limit_seconds ?? item.timeLimitSeconds ?? fallbackTimer
        ),
      };
    });
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCols[0] === 'prompt' || firstCols[0] === 'question' || firstCols.includes('answer');
  const dataLines = hasHeader ? lines.slice(1) : lines;

  if (dataLines.length === 0) {
    throw new Error('No question rows found in CSV input.');
  }

  return dataLines.map((line, idx) => {
    const cols = parseCsvLine(line);
    const prompt = (cols[0] || '').trim();
    const answer = (cols[1] || '').trim();
    if (!prompt || !answer) {
      throw new Error(`Row #${idx + 1} must have at least "prompt" and "answer".`);
    }
    return {
      prompt,
      answer,
      historicalEra: (cols[2] || '').trim(),
      points: cols[3] !== undefined && cols[3] !== '' ? Number(cols[3]) : fallbackPoints,
      negativePoints:
        cols[4] !== undefined && cols[4] !== '' ? Number(cols[4]) : fallbackNeg,
      bonusPoints: cols[5] !== undefined && cols[5] !== '' ? Number(cols[5]) : fallbackBonus,
      timeLimitSeconds:
        cols[6] !== undefined && cols[6] !== '' ? Number(cols[6]) : fallbackTimer,
    };
  });
}
