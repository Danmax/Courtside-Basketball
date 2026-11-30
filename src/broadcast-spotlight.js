import './broadcast-spotlight.css';
import { node } from './ui.js';
import { scoringHighlights, highlightPlayer } from './broadcast-highlights.js';

const HOLD_MS = 6000, EXIT_MS = 320, MAX_AGE_MS = 18000, QUEUE_LIMIT = 3;
export function createBroadcastSpotlight(parent, initialGame, { mode = 'all', readDirectory = () => null, scoreTargets = {} } = {}) {
  const card = node('section', '', parent, 'broadcast-spotlight');
  card.hidden = true; card.setAttribute('role', 'status'); card.setAttribute('aria-live', 'polite'); card.setAttribute('aria-atomic', 'true');
  const portrait = node('div', '', card, 'spotlight-portrait');
  const fallback = node('span', '', portrait, 'spotlight-fallback'); fallback.setAttribute('aria-hidden', 'true');
  const photo = node('img', '', portrait); photo.alt = ''; photo.hidden = true; photo.decoding = 'async';
  photo.onerror = () => { photo.hidden = true; fallback.hidden = false; };
  const identity = node('div', '', card, 'spotlight-identity');
  const eyebrow = node('div', '', identity, 'spotlight-eyebrow');
  node('span', 'SCORING SPOTLIGHT', eyebrow); const basket = node('strong', '', eyebrow, 'spotlight-basket');
  const name = node('h2', '', identity, 'spotlight-name');
  const team = node('p', '', identity, 'spotlight-team');
  const stats = node('dl', '', card, 'spotlight-stats'), values = {};
  for (const [key, title] of [['pts', 'PTS'], ['reb', 'REB'], ['ast', 'AST']]) {
    const stat = node('div', '', stats); node('dt', title, stat); values[key] = node('dd', '', stat); values[key].dataset.stat = key;
  }
  const progress = node('div', '', card, 'spotlight-progress'); progress.setAttribute('aria-hidden', 'true');
  let previous = initialGame, latest = initialGame, active = null, queue = [], timer;
  const now = () => performance.now();
  const samePlayer = (a, b) => a.teamId === b.teamId && a.playerId === b.playerId;
  function clear() {
    clearTimeout(timer); active = null; queue = []; card.hidden = true; delete card.dataset.phase;
  }
  function details(event) {
    let directory = null;
    try { directory = readDirectory(); } catch { /* Live game snapshots still include roster photos. */ }
    return highlightPlayer(latest, event.teamId, event.playerId, directory);
  }
  function paint() {
    const player = active && details(active);
    if (!player) return false;
    card.dataset.team = player.teamId; card.dataset.playerId = player.playerId;
    name.textContent = player.name; team.textContent = `#${player.number} · ${player.teamName}`;
    basket.textContent = `+${active.points} PTS`;
    for (const key of ['pts', 'reb', 'ast']) values[key].textContent = player[key];
    fallback.textContent = '#' + player.number;
    if (photo.dataset.source !== player.photo) {
      photo.dataset.source = player.photo; photo.hidden = !player.photo; fallback.hidden = !!player.photo;
      if (player.photo) photo.src = player.photo; else photo.removeAttribute('src');
    }
    return true;
  }
  function scheduleExit() {
    clearTimeout(timer);
    card.dataset.phase = 'show';
    for (const animation of progress.getAnimations()) animation.currentTime = 0;
    timer = setTimeout(() => {
      card.dataset.phase = 'exit';
      timer = setTimeout(() => { card.hidden = true; active = null; showNext(); }, EXIT_MS);
    }, HOLD_MS);
  }
  function showNext() {
    if (active) return;
    while (queue.length) {
      const next = queue.shift();
      if (now() - next.at > MAX_AGE_MS) continue;
      active = next;
      if (!paint()) { active = null; continue; }
      card.hidden = false; scheduleExit(); return;
    }
  }
  function update(game) {
    const changedGame = previous?.gameId && previous.gameId !== game.gameId;
    const highlights = mode === 'off' ? [] : scoringHighlights(previous, game, { leadersOnly: mode === 'leaders' });
    const corrected = previous && ['A', 'B'].some(key => game.teams[key].score < previous.teams[key].score || game.teams[key].players.some(player => {
      const old = previous.teams[key].players.find(entry => entry.id === player.id); return old && player.pts < old.pts;
    }));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (mode !== 'off' && !changedGame && previous && !reduced) for (const key of ['A', 'B']) {
      if (game.teams[key].score > previous.teams[key].score) scoreTargets[key]?.animate?.([
        { transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' },
      ], { duration: 380, easing: 'ease-out' });
    }
    latest = game; previous = game;
    if (changedGame || corrected) clear();
    if (mode === 'off') return;
    if (active && !paint()) clear();
    queue = queue.filter(event => now() - event.at <= MAX_AGE_MS && highlightPlayer(game, event.teamId, event.playerId));
    for (const event of highlights) {
      if (active && samePlayer(active, event)) {
        active.points += event.points; active.at = now(); paint(); scheduleExit();
      } else {
        const pending = queue.find(entry => samePlayer(entry, event));
        if (pending) { pending.points += event.points; pending.at = now(); }
        else { queue.push({ ...event, at: now() }); if (queue.length > QUEUE_LIMIT) queue.shift(); }
      }
    }
    showNext();
  }
  return { update, clear, reset() { clear(); previous = null; } };
}
