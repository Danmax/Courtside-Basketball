import './style.css';
import './ux.css';
import { setupAppShell } from './app-shell.js';
import { initializeAppStorage, showStorageStartupError } from './app-storage.js';
async function mount() {
if (await initializeAppStorage() === false) return;
if (new URLSearchParams(location.search).get('view') === 'tournament' || new URLSearchParams(location.search).get('view') === 'organizer') {
  const { mountTournament } = await import('./tournament-view.js'); mountTournament(document.getElementById('app'), { organizer: new URLSearchParams(location.search).get('view') === 'organizer' });
} else if (new URLSearchParams(location.search).get('view') === 'players') {
  const { mountPlayerStats } = await import('./player-stats-view.js'); mountPlayerStats(document.getElementById('app'));
} else if (new URLSearchParams(location.search).get('view') === 'shots') {
  const { mountShots } = await import('./shots-view.js'); mountShots(document.getElementById('app'));
} else {
  await import('./game-desk.js');
}
}
if (new URLSearchParams(location.search).get('view') === 'home') {
  import('./landing.js').then(({ mountLanding }) => mountLanding(document.getElementById('app'))).catch(showStorageStartupError);
} else {
  setupAppShell();
  mount().catch(showStorageStartupError);
}
