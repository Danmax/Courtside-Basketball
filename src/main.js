import './style.css';
import './ux.css';
import { setupAppShell } from './app-shell.js';

const view = new URLSearchParams(location.search).get('view');
const app = document.getElementById('app');
function showLoadError(error) {
  const panel = document.createElement('section'); panel.className = 'database-setup';
  const title = document.createElement('h1'); title.textContent = 'Courtside could not load';
  const message = document.createElement('p'); message.textContent = 'Please reload the page to try again.';
  const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Reload page'; retry.onclick = () => location.reload();
  panel.append(title, message, retry); app.replaceChildren(panel);
  console.error('Courtside failed to load:', error);
}
async function mount() {
  const { initializeAppStorage, showStorageStartupError } = await import('./app-storage.js');
  try {
    if (await initializeAppStorage() === false) return;
    if (view === 'soundboard' || view === 'effects') {
      const { mountSoundboard, mountEffectsOutput } = await import('./soundboard-view.js');
      if (view === 'soundboard') mountSoundboard(app); else mountEffectsOutput(app);
    } else if (view === 'studio' || view === 'lowerthirds') {
      const { mountBroadcastStudio, mountBroadcastOutput } = await import('./broadcast-studio-view.js');
      if (view === 'studio') mountBroadcastStudio(app); else mountBroadcastOutput(app);
    } else if (view === 'tournament' || view === 'organizer') {
      const { mountTournament } = await import('./tournament-view.js'); mountTournament(app, { organizer: view === 'organizer' });
    } else if (view === 'players') {
      const { mountPlayerStats } = await import('./player-stats-view.js'); mountPlayerStats(app);
    } else if (view === 'shots') {
      const { mountShots } = await import('./shots-view.js'); mountShots(app);
    } else {
      await import('./game-desk.js');
    }
  } catch (error) { showStorageStartupError(error); }
}
if (view === 'home') {
  import('./landing.js').then(({ mountLanding }) => mountLanding(app)).catch(showLoadError);
} else {
  setupAppShell();
  mount().catch(showLoadError);
}
