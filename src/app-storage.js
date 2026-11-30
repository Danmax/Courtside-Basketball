import { node } from './ui.js';
import { KEY, tick, stop } from './engine.js';
import { validateState, exportGame } from './game-transfer.js';
import { TOURNAMENT_KEY, exportTournament } from './tournament-storage.js';
import { validateTournament } from './tournament.js';
import { SharedStorage } from './shared-storage.js';
import { mountHostLogin } from './host-login.js';

let selected = null;
export const appStorage = () => selected || localStorage;
export const appNow = () => selected?.now ? selected.now() : Date.now();
const params = () => new URLSearchParams(location.search);
const readOnlyView = () => ['scoreboard', 'overlay', 'players', 'lowerthirds', 'effects'].includes(params().get('view'));
async function request(path, options = {}) {
  let response;
  try { response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...options, signal: AbortSignal.timeout(12000), ...(options.body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options.body) } : {}) }); }
  catch { throw new Error('Could not confirm the database request. Reconnect and review the shared state before trying again.'); }
  const data = await response.json();
  if (!response.ok) { const error = new Error(data.error || 'Database request failed.'); error.status = response.status; throw error; }
  return data;
}
function localLink(label, parent, shared = false) {
  const link = node('a', label, parent, 'button-link'), url = new URL(location.href);
  url.searchParams.set('storage', shared ? 'shared' : 'local');
  link.href = url; return link;
}
function setupPanel(title, text) {
  const root = document.getElementById('app'); root.replaceChildren();
  const panel = node('section', '', root, 'database-setup'); node('span', 'COURTSIDE · SHARED STORAGE', panel, 'eyebrow'); node('h1', title, panel); node('p', text, panel); return panel;
}
async function signIn(config) {
  const signup = params().get('auth') === 'signup';
  const panel = setupPanel(signup ? 'Create your Courtside account' : 'Connect to Courtside', signup ? 'Create your account now and verify your email later. Verified users can view player stats and results; approved hosts also have editing access.' : readOnlyView() ? 'Sign in to view the game. Display access cannot save changes.' : 'Sign in to view player stats and results. Approved hosts can manage the shared game and tournament.');
  let emailComplete;
  const emailSignedIn = new Promise(resolve => { emailComplete = resolve; });
  const role = readOnlyView() ? 'viewer' : 'operator';
  if (config.accountLogin) mountHostLogin(panel, { request, role, signedIn: emailComplete, initialMode: params().get('auth') === 'signup' ? 'setup' : 'login' });
  if (config.emailLogin && !config.accountLogin) {
    const form = node('form', '', panel), label = node('label', 'Host email', form), email = node('input', '', label);
    email.type = 'email'; email.required = true; email.autocomplete = 'email'; email.maxLength = 254;
    const codeLabel = node('label', 'Sign-in code', form), code = node('input', '', codeLabel); codeLabel.hidden = true;
    code.type = 'text'; code.inputMode = 'numeric'; code.autocomplete = 'one-time-code'; code.pattern = '[0-9]{6}'; code.maxLength = 6;
    const message = node('p', '', form); message.setAttribute('role', 'status');
    const error = node('p', '', form); error.setAttribute('role', 'alert');
    const submit = node('button', 'Email me a sign-in code', form, 'primary'); submit.type = 'submit';
    const again = node('button', 'Request another code', form); again.type = 'button'; again.hidden = true;
    let challengeId = null;
    again.onclick = () => { challengeId = null; email.readOnly = false; code.required = false; code.value = ''; codeLabel.hidden = again.hidden = true; message.textContent = error.textContent = ''; submit.textContent = 'Email me a sign-in code'; email.focus(); };
    form.onsubmit = async event => {
      event.preventDefault(); if (submit.disabled) return; submit.disabled = again.disabled = true; error.textContent = '';
      try {
        if (!challengeId) {
          const result = await request('/api/auth/email/request', { method: 'POST', body: { email: email.value, role } });
          challengeId = result.challengeId; email.readOnly = true; codeLabel.hidden = again.hidden = false; code.required = true;
          message.textContent = result.message; submit.textContent = 'Verify and sign in'; code.focus();
        } else {
          await request('/api/auth/email/verify', { method: 'POST', body: { challengeId, code: code.value } });
          code.value = ''; emailComplete();
        }
      } catch (e) { error.textContent = e.message; code.value = ''; if (challengeId) code.focus(); }
      finally { submit.disabled = again.disabled = false; }
    };
  }
  let passwordParent = panel;
  if (config.emailLogin || config.accountLogin) { passwordParent = node('details', '', panel); node('summary', 'Use access password instead', passwordParent); }
  const form = node('form', '', passwordParent), label = node('label', 'Access password', form), password = node('input', '', label);
  password.type = 'password'; password.required = true; password.autocomplete = 'current-password'; password.maxLength = 1024;
  const error = node('p', '', form); error.setAttribute('role', 'alert');
  const submit = node('button', config.accountLogin ? 'Sign in with access password' : 'Sign in', form, 'primary'); submit.type = 'submit';
  localLink('Use this device’s local data', panel);
  return Promise.race([emailSignedIn, new Promise(resolve => {
    form.onsubmit = async event => {
      event.preventDefault(); if (submit.disabled) return; submit.disabled = true; error.textContent = '';
      try { const result = await request('/api/session', { method: 'POST', body: { password: password.value, role: readOnlyView() ? 'viewer' : 'operator' } }); password.value = ''; resolve(result); }
      catch (e) { password.value = ''; error.textContent = e.message; submit.disabled = false; password.focus(); }
    };
  })]);
}
function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = node('a', '', document.body); a.href = url; a.download = name; a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function chooseSharedData(storage) {
  if (readOnlyView() || ['studio', 'soundboard'].includes(params().get('view')) || sessionStorage.getItem('courtside_shared_selected') === 'yes' || (!localStorage.getItem(KEY) && !localStorage.getItem(TOURNAMENT_KEY))) return;
  const empty = storage.state.game === null && storage.state.tournament === null;
  const panel = setupPanel('Choose your game data', empty ? 'The shared database is empty. Your existing game and tournament are still saved in this browser.' : 'This database already has shared data. Your previous browser data stays separate and will not be overwritten.');
  const error = node('p', '', panel); error.setAttribute('role', 'alert');
  const actions = node('div', '', panel, 'database-choice-actions');
  const backup = node('button', 'Export browser data', actions); backup.type = 'button';
  const exportLocal = () => {
    const g = localStorage.getItem(KEY), t = localStorage.getItem(TOURNAMENT_KEY);
    if (g) { try { download(exportGame(validateState(JSON.parse(g)), Date.now()), 'browser-game.json'); } catch { download(g, 'browser-game-recovery.json'); } }
    if (t) { try { download(exportTournament(JSON.parse(t)), 'browser-tournament.json'); } catch { download(t, 'browser-tournament-recovery.json'); } }
  };
  backup.onclick = exportLocal; localLink('Continue with browser data', panel);
  await new Promise(resolve => {
    const use = node('button', 'Use shared data', actions, 'primary'); use.type = 'button'; use.onclick = resolve;
    if (empty) {
      const copy = node('button', 'Back up & copy browser data', actions); copy.type = 'button';
      copy.onclick = async () => {
        copy.disabled = use.disabled = true;
        try {
          const g = localStorage.getItem(KEY), t = localStorage.getItem(TOURNAMENT_KEY);
          const game = g ? validateState(JSON.parse(g)) : null, tournament = t ? validateTournament(JSON.parse(t)) : null;
          if (game) { tick(game, storage.now()); stop(game); game.stamp = storage.now(); game.gameId ||= crypto.randomUUID(); }
          exportLocal();
          await storage.commit({ operation: 'migrate', game, tournament, revision: storage.state.revision, mutationId: crypto.randomUUID() }); resolve();
        } catch (e) { error.textContent = e.message; copy.disabled = use.disabled = false; }
      };
    }
  });
  sessionStorage.setItem('courtside_shared_selected', 'yes');
}
export async function initializeAppStorage() {
  const mode = params().get('storage');
  if (mode === 'shared') sessionStorage.removeItem('courtside_local_mode');
  if (mode === 'local') sessionStorage.setItem('courtside_local_mode', 'yes');
  if (mode === 'local' || sessionStorage.getItem('courtside_local_mode') === 'yes') {
    const localDisplays = () => {
      for (const link of document.querySelectorAll('a[target="_blank"]')) {
        const url = new URL(link.href, location.href);
        if (url.origin === location.origin && url.pathname === '/' && !url.searchParams.has('storage')) { url.searchParams.set('storage', 'local'); link.href = url; }
      }
    };
    localDisplays(); new MutationObserver(localDisplays).observe(document.body, { childList: true, subtree: true });
    const banner = node('div', '', document.body, 'database-status'); banner.dataset.phase = 'local'; node('span', 'This device only · Shared data is not in use', banner); localLink('Open shared data', banner, true); (document.querySelector('.header-connection') || document.body).append(banner); return;
  }
  const response = await fetch('/api/config', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (response.status === 404 || (response.ok && !response.headers.get('content-type')?.includes('application/json'))) {
    if (params().get('auth') === 'signup') throw new Error('Account sign-up requires the Courtside server. Please try again when the server is available.');
    return; // Static Vite builds keep the existing local mode.
  }
  if (!response.ok) throw new Error('The database server could not be reached.');
  const config = await response.json();
  if (config.storage !== 'mysql') throw new Error('Unexpected database server configuration.');
  if (params().get('auth') === 'signup' && !config.accountLogin) throw new Error('Email sign-up has not been configured on this server.');
  if (!config.authenticated || (!readOnlyView() && config.role !== 'operator')) {
    const result = await signIn(config);
    if (result?.role) config.role = result.role;
    if (result?.role === 'viewer' && !readOnlyView()) {
      location.replace('/?view=players&storage=shared'); return false;
    }
  }
  if (config.accountLogin && config.role === 'viewer') {
    for (const link of document.querySelectorAll('.primary-nav [data-view]')) if (['control', 'organizer', 'tournament', 'shots', 'referee', 'studio', 'soundboard'].includes(link.dataset.view)) link.hidden = true;
  }
  const started = Date.now(), result = await request('/api/state');
  const connectedText = config.role === 'viewer' ? 'Shared database · View-only access' : 'Shared database · Connected';
  const banner = node('div', '', document.body, 'database-status'), label = node('span', connectedText, banner); (document.querySelector('.header-connection') || document.body).append(banner);
  const storage = new SharedStorage({ state: result.state, request, readOnly: readOnlyView() || config.role === 'viewer', notify: () => window.dispatchEvent(new StorageEvent('storage', { key: null })), status: phase => {
    banner.dataset.phase = phase; label.textContent = phase === 'saving' ? 'Shared database · Saving…' : phase === 'offline' ? 'Shared database · Connection interrupted; review before retrying' : connectedText;
  } });
  storage.offset = result.serverTime - (started + Date.now()) / 2; selected = storage;
  await chooseSharedData(storage); document.getElementById('app').replaceChildren();
  if (!readOnlyView() || (params().get('view') === 'players' && params().get('display') !== '1')) {
    const logout = node('button', 'Sign out', banner); logout.type = 'button'; logout.onclick = async () => { try { await request('/api/session', { method: 'DELETE' }); location.reload(); } catch (e) { label.textContent = e.message; } };
  }
  setInterval(() => storage.refresh().catch(() => {}), 1000);
}
export function showStorageStartupError(error) {
  const panel = setupPanel('Shared data unavailable', error.message);
  const retry = node('button', 'Retry connection', panel, 'primary'); retry.type = 'button'; retry.onclick = () => location.reload(); localLink('Use existing browser data', panel);
}
