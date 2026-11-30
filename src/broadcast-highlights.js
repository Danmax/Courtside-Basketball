// Presentation-only comparisons. Never change game state or infer scoring from journal text.
export function scoringHighlights(previous, current, { leadersOnly = false } = {}) {
  if (!previous || !current || (previous.gameId && previous.gameId !== current.gameId)) return [];
  const leadingPoints = Math.max(0, ...Object.values(current.teams).flatMap(team => team.players.map(player => player.pts)));
  const highlights = [];
  for (const teamId of ['A', 'B']) {
    const before = previous.teams[teamId], after = current.teams[teamId];
    if (after.score <= before.score) continue;
    const players = new Map(before.players.map(player => [player.id, player]));
    for (const player of after.players) {
      const old = players.get(player.id), points = old ? player.pts - old.pts : 0;
      if (points <= 0 || (leadersOnly && player.pts !== leadingPoints)) continue;
      highlights.push({ teamId, playerId: player.id, points });
    }
  }
  return highlights;
}

export function highlightPlayer(game, teamId, playerId, directory = null) {
  const team = game.teams[teamId], player = team?.players.find(player => player.id === playerId);
  if (!player) return null;
  const linkedTeam = game.matchLink?.tournamentId === directory?.id
    ? directory?.teams.find(team => team.id === game.matchLink[teamId === 'A' ? 'homeId' : 'awayId']) : null;
  const registered = player.id.startsWith(teamId + ':') ? linkedTeam?.players.find(entry => entry.id === player.id.slice(2)) : null;
  return {
    teamId, playerId, teamName: team.name, name: player.name, number: String(player.number),
    photo: registered?.profile?.photo ?? player.profile?.photo ?? '', pts: player.pts, reb: player.reb, ast: player.ast,
  };
}
