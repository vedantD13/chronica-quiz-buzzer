/**
 * Formats leaderboard rows for tabular display and exports.
 */
export function buildLeaderboardRows(teams = [], rounds = [], scores = []) {
  const scoreMap = new Map();
  for (const s of scores) {
    scoreMap.set(`${s.team_id}:${s.round_id}`, s);
  }

  const rows = teams.map((team) => {
    let totalPoints = 0;
    let totalBonus = 0;
    let totalPenalty = 0;
    const roundScores = {};

    for (const round of rounds) {
      const entry = scoreMap.get(`${team.id}:${round.id}`);
      const net = entry
        ? Number(entry.total_points ?? entry.points + entry.bonus_points - entry.penalty_points)
        : 0;
      roundScores[round.id] = net;
      if (entry) {
        totalPoints += Number(entry.points || 0);
        totalBonus += Number(entry.bonus_points || 0);
        totalPenalty += Number(entry.penalty_points || 0);
      }
    }

    const grandTotal = totalPoints + totalBonus - totalPenalty;

    return {
      teamId: team.id,
      teamName: team.name,
      institution: team.institution || '—',
      roundScores,
      basePoints: totalPoints,
      bonusPoints: totalBonus,
      penaltyPoints: totalPenalty,
      grandTotal,
    };
  });

  rows.sort((a, b) => {
    if (b.grandTotal !== a.grandTotal) return b.grandTotal - a.grandTotal;
    if (b.bonusPoints !== a.bonusPoints) return b.bonusPoints - a.bonusPoints;
    return a.teamName.localeCompare(b.teamName);
  });

  let currentRank = 1;
  return rows.map((row, idx) => {
    if (idx > 0 && row.grandTotal < rows[idx - 1].grandTotal) {
      currentRank = idx + 1;
    }
    return {
      ...row,
      rank: currentRank,
    };
  });
}

export async function exportScoreboardToExcel({ competitionTitle, rounds, leaderboardRows }) {
  const XLSX = await import('xlsx');

  const sheetData = leaderboardRows.map((row) => {
    const record = {
      Rank: row.rank,
      Team: row.teamName,
      Institution: row.institution,
    };

    rounds.forEach((r) => {
      record[`R${r.round_number}: ${r.title}`] = row.roundScores[r.id] ?? 0;
    });

    record['Base Points'] = row.basePoints;
    record['Bonus Points'] = row.bonusPoints;
    record['Penalties'] = row.penaltyPoints;
    record['Grand Total'] = row.grandTotal;
    return record;
  });

  const worksheet = XLSX.utils.json_to_sheet(sheetData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Scoreboard');

  const safeName = (competitionTitle || 'history-quiz')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  XLSX.writeFile(workbook, `${safeName}-scoreboard.xlsx`);
}

export async function exportScoreboardToPdf({ competitionTitle, rounds, leaderboardRows }) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDF({ orientation: rounds.length > 4 ? 'landscape' : 'portrait' });

  doc.setFillColor(23, 36, 58); // Midnight Navy #17243A
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 28, 'F');

  doc.setTextColor(198, 161, 91); // Antique Gold #C6A15B
  doc.setFont('times', 'bold');
  doc.setFontSize(18);
  doc.text(competitionTitle || 'History Quiz Competition – Official Scoreboard', 14, 14);

  doc.setTextColor(243, 235, 221);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 22);

  const head = [
    [
      'Rank',
      'Team',
      'Institution',
      ...rounds.map((r) => `R${r.round_number}`),
      'Bonus',
      'Penalty',
      'Total',
    ],
  ];

  const body = leaderboardRows.map((row) => [
    `#${row.rank}`,
    row.teamName,
    row.institution,
    ...rounds.map((r) => String(row.roundScores[r.id] ?? 0)),
    `+${row.bonusPoints}`,
    `-${row.penaltyPoints}`,
    String(row.grandTotal),
  ]);

  autoTable(doc, {
    startY: 35,
    head,
    body,
    styles: {
      fontSize: 9,
      cellPadding: 3,
      textColor: [23, 36, 58],
    },
    headStyles: {
      fillColor: [23, 36, 58],
      textColor: [198, 161, 91],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [243, 235, 221],
    },
  });

  const safeName = (competitionTitle || 'history-quiz')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  doc.save(`${safeName}-results.pdf`);
}
