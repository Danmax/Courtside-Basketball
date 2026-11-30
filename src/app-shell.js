export function setupAppShell() {
  const view = new URLSearchParams(location.search).get('view') || 'control';
  const titles = { control: 'Game desk', organizer: 'Host Organizer', tournament: 'Tournament', players: 'Player stats', shots: 'Shot tracker', referee: 'Official’s desk', scoreboard: 'Scoreboard', overlay: 'Broadcast overlay', studio: 'Broadcast studio', lowerthirds: 'Studio graphics', soundboard: 'Event soundboard', effects: 'Event effects' };
  document.title = 'Courtside — ' + (titles[view] || 'Game desk');
  const header = document.querySelector('.app-header');
  const fullscreen = header.querySelector('.header-fullscreen'), pin = header.querySelector('.header-pin');
  const preference = 'courtside_pin_toolbar_v1';
  function setPinned(value) {
    header.classList.toggle('is-pinned', value); document.documentElement.classList.toggle('toolbar-pinned', value);
    pin.setAttribute('aria-pressed', String(value)); pin.setAttribute('aria-label', value ? 'Unpin toolbar' : 'Pin toolbar'); pin.title = value ? 'Unpin toolbar' : 'Pin toolbar';
  }
  try { setPinned(localStorage.getItem(preference) === 'yes'); } catch { setPinned(false); }
  pin.onclick = () => { const value = pin.getAttribute('aria-pressed') !== 'true'; setPinned(value); try { localStorage.setItem(preference, value ? 'yes' : 'no'); } catch { /* Pinning still works for this page. */ } };
  new ResizeObserver(() => document.documentElement.style.setProperty('--header-height', header.getBoundingClientRect().height + 'px')).observe(header);
  function syncFullscreen() {
    const active = !!document.fullscreenElement;
    fullscreen.textContent = active ? '⊡' : '⛶'; fullscreen.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen'); fullscreen.title = active ? 'Exit fullscreen' : 'Enter fullscreen';
  }
  fullscreen.hidden = typeof document.documentElement.requestFullscreen !== 'function';
  fullscreen.onclick = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch { fullscreen.title = 'Fullscreen unavailable. Use your browser’s fullscreen control.'; }
    syncFullscreen();
  };
  document.addEventListener('fullscreenchange', syncFullscreen);
  const nav = document.querySelector('.primary-nav');
  const active = [...nav.querySelectorAll('[data-view]')].find(link => link.dataset.view === view);
  if (active) {
    active.setAttribute('aria-current', 'page');
    const revealActive = () => { nav.scrollLeft = Math.max(0, active.offsetLeft - nav.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2); };
    revealActive(); window.addEventListener('resize', revealActive);
  }
  const menu = document.querySelector('.display-menu'), trigger = menu.querySelector('summary');
  document.addEventListener('pointerdown', event => { if (menu.open && !menu.contains(event.target)) menu.open = false; });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) { event.preventDefault(); menu.open = false; trigger.focus(); }
  });
  document.querySelector('.skip-link').addEventListener('click', event => {
    event.preventDefault(); const app = document.getElementById('app'); app.focus({ preventScroll: true }); app.scrollIntoView({ block: 'start' });
  });
}
