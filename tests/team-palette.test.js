import test from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, dominantLogoColor, teamPalette, SPOTLIGHT_BACKGROUNDS } from '../src/team-palette.js';
import { createTeamPaletteTheme } from '../src/team-palette-theme.js';
import { displayTeamLogo } from '../src/profiles.js';
const pixels = entries => new Uint8ClampedArray(entries.flat());

test('contrast calculations match black/white extremes and equal colors', () => {
  assert.equal(contrastRatio([0, 0, 0], [255, 255, 255]), 21);
  assert.equal(contrastRatio([50, 100, 150], [50, 100, 150]), 1);
  assert.equal(contrastRatio([250, 240, 230], [10, 20, 30]), contrastRatio([10, 20, 30], [250, 240, 230]));
});

test('dominant logo colors ignore transparent margins and prefer brand color over white padding', () => {
  const transparent = Array.from({ length: 100 }, () => [0, 255, 0, 0]);
  const white = Array.from({ length: 80 }, () => [255, 255, 255, 255]);
  const red = Array.from({ length: 20 }, () => [210, 24, 38, 255]);
  assert.deepEqual(dominantLogoColor(pixels([...transparent, ...white, ...red])), [210, 24, 38]);
  assert.equal(dominantLogoColor(pixels(transparent)), null);
  assert.deepEqual(dominantLogoColor(pixels([[0, 0, 0, 255], [0, 0, 0, 255], [255, 255, 255, 255]])), [0, 0, 0]);
  assert.deepEqual(dominantLogoColor(pixels(white)), [255, 255, 255]);
});

test('logo palettes maintain score and small-text contrast across bright, dark and saturated colors', () => {
  for (const r of [0, 51, 102, 153, 204, 255]) for (const g of [0, 51, 102, 153, 204, 255]) for (const b of [0, 51, 102, 153, 204, 255]) {
    const palette = teamPalette([r, g, b]);
    for (const background of [palette.start, palette.end]) {
      assert.ok(contrastRatio(palette.text, background) >= 7, `Score contrast for ${r},${g},${b}`);
      assert.ok(contrastRatio(palette.muted, background) >= 4.5);
      assert.ok(contrastRatio(palette.accent, background) >= 4.5);
    }
    for (const background of SPOTLIGHT_BACKGROUNDS) assert.ok(contrastRatio(palette.spotlightAccent, background) >= 4.5);
  }
  assert.equal(teamPalette([256, 0, 0]), null); assert.equal(teamPalette(null), null);
});

test('logo badge backings keep white and black marks visible', () => {
  const white = teamPalette([255, 255, 255]), black = teamPalette([0, 0, 0]);
  assert.ok(contrastRatio(white.brand, white.badge) > 15);
  assert.ok(contrastRatio(black.brand, black.badge) > 15);
});

function element() {
  const values = new Map();
  return { dataset: {}, style: { setProperty: (key, value) => values.set(key, value), removeProperty: key => values.delete(key), getPropertyValue: key => values.get(key) || '' } };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('palette decoding is reused across clock renders and stale logo loads cannot overwrite the current theme', async () => {
  const root = element(), home = element(), away = element(), pending = new Map(); let loads = 0;
  const theme = createTeamPaletteTheme(root, { A: home, B: away }, { loadPalette: source => { loads++; return new Promise(resolve => pending.set(source, resolve)); } });
  theme.update('A', 'old'); theme.update('A', 'old'); await flush(); assert.equal(loads, 1);
  theme.update('A', 'new'); await flush();
  pending.get('new')(teamPalette([20, 80, 220])); await flush();
  const current = root.style.getPropertyValue('--a');
  pending.get('old')(teamPalette([220, 20, 30])); await flush();
  assert.equal(root.style.getPropertyValue('--a'), current); assert.equal(home.dataset.logoPalette, 'ready');
  theme.update('A', '');
  assert.equal(root.style.getPropertyValue('--a'), ''); assert.equal(home.style.getPropertyValue('--score-bg-start'), '');
  assert.equal(home.dataset.logoPalette, undefined);
});

test('undecodable and removed logos restore the original palette without persistent data writes', async () => {
  const root = element(), home = element();
  const theme = createTeamPaletteTheme(root, { A: home }, { loadPalette: async () => { throw new Error('Cannot decode'); } });
  theme.update('A', 'broken'); await flush();
  assert.equal(root.style.getPropertyValue('--a'), ''); assert.equal(home.dataset.logoPalette, undefined);
  theme.update('A', ''); assert.equal(root.style.getPropertyValue('--spotlight-a'), '');
});


test('display branding uses linked team identities and preserves the saved game snapshot', () => {
  const game = { teams: { A: { logo: 'snapshot' }, B: { logo: 'away' } }, matchLink: { tournamentId: 'cup', homeId: 'home', awayId: 'away' } };
  const directory = { id: 'cup', teams: [{ id: 'home', logo: 'latest' }, { id: 'away', logo: '' }] };
  assert.equal(displayTeamLogo(game, 'A', directory), 'latest');
  assert.equal(displayTeamLogo(game, 'B', directory), '');
  assert.equal(displayTeamLogo(game, 'A', { ...directory, id: 'other' }), 'snapshot');
  assert.equal(displayTeamLogo(game, 'A'), 'snapshot');
  assert.equal(game.teams.A.logo, 'snapshot');
});
