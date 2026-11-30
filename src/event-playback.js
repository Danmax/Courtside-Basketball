import { node } from './ui.js';
import { eventPad } from './event-sounds.js';

export function createEventPlayback(stage, audio, { now = Date.now, output = false } = {}) {
  let cue = null, card = null, animation = null, previous = null, first = true;
  const played = new Set(), motion = matchMedia('(prefers-reduced-motion: reduce)');
  function tick() {
    const time = now(), active = cue && time >= cue.startedAt && time < cue.endsAt;
    if (!active) { if (card) { animation?.cancel(); card.remove(); card = null; audio.stop(); } return; }
    const pad = eventPad(cue.padId);
    if (!card) {
      card = node('div', '', stage, 'event-emote'); card.style.setProperty('--event-color', pad.color);
      node('span', pad.icon, card, 'event-emote-icon').setAttribute('aria-hidden', 'true');
      node('strong', pad.label, card); node('span', 'COURTSIDE LIVE', card, 'event-emote-kicker');
      card.setAttribute('role', 'status');
      if (!motion.matches) {
        animation = card.animate([{ opacity: 0, transform: 'translateY(25px) scale(.88)' }, { opacity: 1, transform: 'translateY(0) scale(1)', offset: .14 }, { opacity: 1, transform: 'translateY(0) scale(1)', offset: .78 }, { opacity: 0, transform: 'translateY(-15px) scale(1.04)' }], { duration: cue.endsAt - cue.startedAt, fill: 'both' });
        animation.currentTime = Math.max(0, time - cue.startedAt);
      }
    }
    if (!played.has(cue.id)) {
      played.add(cue.id); if (played.size > 32) played.delete(played.values().next().value);
      if (time - cue.startedAt < 750 && audio.enabled) void audio.play(pad.id, cue.sample).catch(() => {});
    }
  }
  return {
    update(next) {
      if (first && output && next && next.startedAt < now()) played.add(next.id);
      first = false;
      if (next?.id !== previous) { animation?.cancel(); card?.remove(); card = null; audio.stop(); previous = next?.id; }
      cue = next; tick();
    },
    tick,
    stop() { cue = null; previous = null; animation?.cancel(); card?.remove(); card = null; audio.stop(); },
  };
}
