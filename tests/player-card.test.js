import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerCard, cardFilename } from '../src/player-card.js';
const player = () => ({ name: '<Alex>', teamName: 'Wolves', number: '23', pts: 15, reb: 10, ast: 7, stl: 2, blk: 1, fls: 3, gp: 2, profile: { position: 'PG', photo: 'photo' }, teamLogo: 'logo' });
test('card snapshots preserve stats and profiles without mutating the original player', () => {
  const p = player(), before = structuredClone(p);
  const card = createPlayerCard(p, { source: 'Saved match · Wolves vs Panthers' });
  assert.equal(card.name, '<Alex>'); assert.equal(card.photo, 'photo'); assert.equal(card.logo, 'logo'); assert.equal(card.position, 'PG');
  assert.deepEqual(card.stats.map(s => s.value), ['15', '10', '7', '2', '1', '3']);
  assert.equal(card.basis, 'RECORDED TOTALS'); assert.equal(card.appearances, 2);
  card.name = 'Different'; card.stats[0].value = '99'; assert.deepEqual(p, before);
});
test('averages use recorded appearances and never invent numbers for unused players', () => {
  const p = player();
  assert.equal(createPlayerCard(p, { average: true }).stats[0].value, '7.5');
  p.gp = 0; assert.ok(createPlayerCard(p, { average: true }).stats.every(s => s.value === '—'));
  delete p.profile; const card = createPlayerCard(p);
  assert.equal(card.photo, ''); assert.equal(card.position, 'BASKETBALL');
});
test('download filenames are bounded and safe for arbitrary player names', () => {
  assert.equal(cardFilename('../../<Alex>'), 'Alex-basketball-card.png');
  assert.equal(cardFilename('🏀'), 'player-basketball-card.png');
  assert.ok(cardFilename('a'.repeat(300)).length < 110);
});
