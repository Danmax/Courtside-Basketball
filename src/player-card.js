// Card snapshots are independent of game state, DOM and storage.
export const cardStyles = { holographic: 'Holographic foil', emerald: 'Emerald metal', classic: 'Classic courtside' };
export function createPlayerCard(player, { average = false, source = 'Current game' } = {}) {
  const stats = [['pts', 'PTS'], ['reb', 'REB'], ['ast', 'AST'], ['stl', 'STL'], ['blk', 'BLK'], ['fls', 'PF']].map(([key, label]) => ({
    label, value: average ? (player.gp ? (player[key] / player.gp).toFixed(1) : '—') : String(player[key] ?? 0),
  }));
  return { name: player.name, team: player.teamName, number: String(player.number), position: player.profile?.position || 'BASKETBALL',
    photo: player.profile?.photo || '', logo: player.teamLogo || '', style: 'holographic', edition: 'PLAYER COLLECTION', source,
    basis: average ? 'PER RECORDED APPEARANCE' : 'RECORDED TOTALS', appearances: player.gp, stats };
}
export function cardFilename(name) {
  return (name.normalize('NFKD').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 80) || 'player') + '-basketball-card.png';
}
