import './broadcast-studio.css';
import { node } from './ui.js';
import { activeCue, GRAPHIC_TYPES, initialStudio } from './broadcast-studio.js';
import { teamPalette, colorCss } from './team-palette.js';
import { loadLogoPalette } from './team-palette-theme.js';
import { prepareStinger, drawStinger } from './stinger-renderer.js';
import { stingerTiming } from './stinger.js';

export function createBroadcastCanvas(container, { preview = false } = {}) {
  const canvas = node('div', '', container, 'broadcast-canvas'); canvas.setAttribute('aria-label', preview ? 'Graphic preview' : 'Live broadcast graphics');
  const layers = Object.fromEntries(['lower', 'ticker'].map(layer => {
    const element = node('section', '', canvas, 'broadcast-layer broadcast-layer-' + layer); element.hidden = true;
    element.setAttribute('aria-live', 'polite'); element.setAttribute('aria-atomic', 'true');
    return [layer, { element, id: null, signature: '', timer: null }];
  }));
  const stinger = node('canvas', '', canvas, 'broadcast-stinger'); stinger.width = 1920; stinger.height = 1080; stinger.hidden = true; stinger.setAttribute('role', 'img');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let stingerSignature = '', lastStingerCue = null, prepared = null, animation = 0, clock = { now: 0, at: 0 }, destroyed = false;
  const currentTime = () => clock.now + performance.now() - clock.at;
  function frame() {
    cancelAnimationFrame(animation); animation = 0;
    const now = currentTime(), cue = activeCue(state.live.stinger, now);
    if (!cue || !prepared) { stinger.hidden = true; return; }
    stinger.hidden = false;
    const elapsed = cue.endsAt === null ? stingerTiming(cue.graphic.durationMs).cutPointMs : now - cue.startedAt;
    drawStinger(stinger, cue.graphic, elapsed, prepared, { reducedMotion: motion.matches });
    if (cue.endsAt !== null) animation = requestAnimationFrame(frame);
  }
  function refreshStinger(now) {
    const cue = activeCue(state.live.stinger, now), signature = cue === lastStingerCue ? stingerSignature : cue ? JSON.stringify(cue) : '';
    lastStingerCue = cue;
    if (signature !== stingerSignature) {
      stingerSignature = signature; prepared = null; stinger.hidden = true; cancelAnimationFrame(animation);
      if (cue?.graphic.image) {
        stinger.setAttribute('aria-label', `Stinger: ${cue.graphic.title}`);
        void prepareStinger(cue.graphic).then(result => {
          if (!destroyed && stingerSignature === signature) { prepared = result; frame(); }
        }).catch(() => { /* Invalid/undecodable logos never cover the broadcast. */ });
      }
    } else if (cue && prepared && !animation) frame();
  }
  const resize = new ResizeObserver(() => {
    const width = container.clientWidth, height = container.clientHeight;
    const scale = Math.min(width / 1920, height / 1080);
    canvas.style.transform = `translate(${(width - 1920 * scale) / 2}px, ${height - 1080 * scale}px) scale(${scale})`;
  }); resize.observe(container);
  let state = initialStudio();
  function paint(element, graphic) {
    element.replaceChildren(); element.dataset.type = graphic.type;
    const accent = graphic.accent || '#79c8ff', color = [1, 3, 5].map(index => parseInt(accent.slice(index, index + 2), 16));
    element.style.setProperty('--graphic-accent', colorCss(teamPalette(color)?.spotlightAccent || [121, 200, 255]));
    if (graphic.type === 'marquee') {
      node('strong', graphic.title || 'COURTSIDE LIVE', element, 'broadcast-ticker-label');
      const window = node('div', '', element, 'broadcast-ticker-window'), track = node('div', '', window, 'broadcast-ticker-track');
      for (let repeat = 0; repeat < 2; repeat++) {
        const cycle = node('div', '', track, 'broadcast-ticker-cycle'); if (repeat) cycle.setAttribute('aria-hidden', 'true');
        for (let copy = 0; copy < 3; copy++) { const text = node('span', graphic.body || 'Your scrolling message appears here', cycle); if (copy) text.setAttribute('aria-hidden', 'true'); node('b', '•', cycle).setAttribute('aria-hidden', 'true'); }
      }
      requestAnimationFrame(() => { if (track.isConnected) track.style.animationDuration = `${Math.max(10, track.scrollWidth / 2 / graphic.speed)}s`; });
      return;
    }
    const graphicName = GRAPHIC_TYPES[graphic.type] || 'Custom message';
    const kicker = { interview: 'PREGAME INTERVIEW', presenter: 'COURTSIDE LIVE', recap: 'GAME RECAP', sponsor: 'PRESENTED BY', hashtags: 'JOIN THE CONVERSATION', event: 'COMING UP', message: 'COURTSIDE UPDATE' }[graphic.type];
    if (graphic.image) {
      const image = node('img', '', element, 'broadcast-graphic-image'); image.src = graphic.image; image.alt = graphic.type === 'sponsor' ? 'Sponsor logo' : '';
      image.onerror = () => { image.hidden = true; element.classList.remove('has-graphic-image'); }; element.classList.add('has-graphic-image');
      if (graphic.type === 'sponsor') void loadLogoPalette(graphic.image).then(palette => { if (image.isConnected && palette) image.style.backgroundColor = colorCss(palette.badge); });
    } else element.classList.remove('has-graphic-image');
    const copy = node('div', '', element, 'broadcast-graphic-copy'); node('span', kicker, copy, 'broadcast-graphic-kicker');
    node('h2', graphic.title || graphicName, copy, 'broadcast-graphic-title');
    if (graphic.type === 'recap') {
      const recap = graphic.recap || {};
      const scores = node('div', '', copy, 'broadcast-recap-scores');
      for (const side of ['home', 'away']) {
        const team = node('div', '', scores); node('span', recap[side + 'Name'] || (side === 'home' ? 'Home team' : 'Away team'), team);
        node('strong', recap[side + 'Score'] ?? 0, team);
      }
      node('p', recap.label || 'Game recap', copy, 'broadcast-graphic-subtitle');
    } else if (graphic.subtitle) node('p', graphic.subtitle, copy, 'broadcast-graphic-subtitle');
    if (graphic.body) node('p', graphic.body, copy, 'broadcast-graphic-body');
  }
  function refresh(now, changed = false) {
    clock = { now, at: performance.now() }; refreshStinger(now);
    canvas.classList.toggle('has-ticker', !!activeCue(state.live.ticker, now));
    for (const layer of ['lower', 'ticker']) {
      const target = layers[layer], cue = activeCue(state.live[layer], now);
      if (!cue) {
        if (target.id !== null) {
          target.id = null; target.signature = ''; clearTimeout(target.timer);
          target.element.dataset.phase = 'exit';
          target.timer = setTimeout(() => { target.element.hidden = true; }, preview ? 0 : 250);
        }
        continue;
      }
      const signature = changed ? JSON.stringify(cue.graphic) : target.signature;
      if (cue.id !== target.id || (changed && signature !== target.signature)) {
        clearTimeout(target.timer); paint(target.element, cue.graphic);
        target.element.hidden = false; target.element.dataset.phase = preview ? 'preview' : 'enter';
        target.id = cue.id; target.signature = signature;
      }
    }
  }
  return {
    update(next, now) { state = next; refresh(now, true); }, tick(now) { refresh(now); },
    destroy() { destroyed = true; cancelAnimationFrame(animation); resize.disconnect(); for (const layer of Object.values(layers)) clearTimeout(layer.timer); canvas.remove(); },
  };
}
