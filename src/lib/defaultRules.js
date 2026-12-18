export const DEFAULT_COMPETITION_RULES = `1. Only one active buzzer device is permitted per registered team. Keep this screen open throughout the quiz.
2. Wait until the buzzer turns Green ("BUZZ IN!") before tapping. First valid tap confirmed by the server wins the right to answer.
3. Once a team wins the buzz, all other devices lock automatically. Speak clearly when called upon by the Quizmaster.
4. On an incorrect answer, negative marks (if configured for that round) may apply, and the Quizmaster may reopen the buzzer for a rebound attempt excluding the previous team.
5. Do not refresh repeatedly or use external lookup aids unless explicitly permitted for a bonus round.
6. The Quizmaster's ruling on answers, timing, and score adjustments is final.`;

export function parseRuleLines(rulesText) {
  const source = (rulesText && rulesText.trim()) || DEFAULT_COMPETITION_RULES;
  return source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^\d+[.)]\s*/, '').replace(/^[-*]\s*/, ''));
}
