import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, stat, recordShot, voidShot } from '../src/engine.js';
import { scoringHighlights, highlightPlayer } from '../src/broadcast-highlights.js';
const game = () => ({ ...initial(), gameId: 'broadcast-game' });

test('scoring cards identify credited scorers from both point controls and made shots without mutating game data', () => {
  const before = game(), after = structuredClone(before);
  stat(after, 'A', 'A0', 'pts', 3); recordShot(after, 'B', 'B1', 1, true, null, null, 1000);
  const saved = structuredClone(after);
  assert.deepEqual(scoringHighlights(before, after), [
    { teamId: 'A', playerId: 'A0', points: 3 }, { teamId: 'B', playerId: 'B1', points: 1 },
  ]);
  assert.deepEqual(after, saved);
  assert.deepEqual(scoringHighlights(after, after), []);
});

test('opening saved games, replacement games, missed shots, other stats and unassigned score changes create no player cards', () => {
  const before = game(), after = structuredClone(before);
  stat(after, 'A', 'A0', 'reb'); stat(after, 'B', 'B0', 'ast'); after.teams.A.score += 2;
  recordShot(after, 'A', 'A0', 2, false, .5, .3, 1000);
  assert.deepEqual(scoringHighlights(before, after), []);
  stat(after, 'A', 'A0', 'pts', 2);
  assert.deepEqual(scoringHighlights(null, after), []);
  assert.deepEqual(scoringHighlights(before, { ...after, gameId: 'replacement' }), []);
  const added = structuredClone(before); added.teams.A.players.push({ ...added.teams.A.players[0], id: 'new-player', pts: 9 }); added.teams.A.score = 9;
  assert.deepEqual(scoringHighlights(before, added), []);
});

test('first credited basket with a newly saved game identity is detected and score reductions/voids are not highlights', () => {
  const before = initial(), after = structuredClone(before); after.gameId = 'first-save';
  recordShot(after, 'A', 'A0', 2, true, .5, .3, 1000);
  assert.equal(scoringHighlights(before, after)[0].points, 2);
  const corrected = structuredClone(after); voidShot(corrected, 'shot-1');
  assert.deepEqual(scoringHighlights(after, corrected), []);
});

test('leaders-only mode includes tied game leaders and ignores scorers below the lead', () => {
  const before = game(); before.teams.A.players[0].pts = 10; before.teams.A.score = 10;
  const after = structuredClone(before); stat(after, 'B', 'B0', 'pts', 3);
  assert.deepEqual(scoringHighlights(before, after, { leadersOnly: true }), []);
  stat(after, 'B', 'B1', 'pts', 10);
  assert.deepEqual(scoringHighlights(before, after, { leadersOnly: true }), [{ teamId: 'B', playerId: 'B1', points: 10 }]);
});

test('card details show game totals and linked organizer photos without merging players by name', () => {
  const state = game(); state.matchLink = { tournamentId: 'cup', homeId: 'home', awayId: 'away' };
  const player = state.teams.A.players[0]; Object.assign(player, { id: 'A:captain', name: '<Alex>', pts: 12, reb: 4, ast: 6, profile: { photo: 'snapshot' } });
  const directory = { id: 'cup', teams: [{ id: 'home', players: [{ id: 'captain', profile: { photo: 'latest' } }] }] };
  const details = highlightPlayer(state, 'A', player.id, directory);
  assert.equal(details.photo, 'latest'); assert.equal(details.name, '<Alex>');
  assert.deepEqual([details.pts, details.reb, details.ast], [12, 4, 6]);
  assert.equal(highlightPlayer(state, 'A', player.id, { ...directory, id: 'other' }).photo, 'snapshot');
  assert.equal(highlightPlayer(state, 'B', 'B0', directory).photo, '');
  assert.equal(highlightPlayer(state, 'A', 'missing'), null);
});
