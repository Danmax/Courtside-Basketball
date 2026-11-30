import { FFmpeg } from '@ffmpeg/ffmpeg';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';
import { validateGraphic } from './broadcast-studio.js';
import { prepareStinger, drawStinger } from './stinger-renderer.js';
import { STINGER_FPS, STINGER_WIDTH, STINGER_HEIGHT, stingerCoverage } from './stinger.js';

export async function exportStinger(draft, { signal, onProgress = () => {} } = {}) {
  const graphic = validateGraphic(draft);
  if (graphic.type !== 'stinger') throw new Error('Choose the logo stinger template first.');
  const ffmpeg = new FFmpeg(), abort = () => ffmpeg.terminate();
  signal?.throwIfAborted(); signal?.addEventListener('abort', abort, { once: true });
  try {
    onProgress('Loading video encoder…');
    await ffmpeg.load({ coreURL, wasmURL }); signal?.throwIfAborted();
    const prepared = await prepareStinger(graphic), canvas = document.createElement('canvas');
    canvas.width = STINGER_WIDTH; canvas.height = STINGER_HEIGHT;
    const count = Math.round(graphic.durationMs / 1000 * STINGER_FPS);
    const frames = new Map();
    for (let i = 0; i < count; i++) {
      signal?.throwIfAborted();
      const elapsed = i === count - 1 ? graphic.durationMs : i * 1000 / STINGER_FPS, coverage = stingerCoverage(elapsed, graphic.durationMs);
      const key = coverage === 0 ? 'transparent' : coverage === 1 && !graphic.stinger?.shine ? 'covered' : null;
      let bytes = frames.get(key);
      if (!bytes) {
        drawStinger(canvas, graphic, elapsed, prepared);
        const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!png) throw new Error('This browser could not render the stinger frames.');
        bytes = new Uint8Array(await png.arrayBuffer()); if (key) frames.set(key, bytes);
      }
      // writeFile transfers the buffer to its worker; retain reusable frames.
      await ffmpeg.writeFile(`frame-${String(i).padStart(3, '0')}.png`, key ? bytes.slice() : bytes);
      if (i % 5 === 0) onProgress(`Preparing frames… ${Math.round((i + 1) / count * 100)}%`, Math.round((i + 1) / count * 40));
    }
    onProgress('Encoding transparent WebM…', 40);
    let progress = 40;
    ffmpeg.on('progress', event => {
      if (!Number.isFinite(event.progress)) return;
      progress = Math.max(progress, Math.min(99, 40 + Math.round(event.progress * 60)));
      onProgress('Encoding transparent WebM…', progress);
    });
    const result = await ffmpeg.exec(['-threads', '1', '-filter_threads', '1', '-framerate', String(STINGER_FPS), '-i', 'frame-%03d.png', '-c:v', 'libvpx', '-threads', '1', '-pix_fmt', 'yuva420p', '-b:v', '4M', '-crf', '10', '-deadline', 'realtime', '-cpu-used', '8', '-auto-alt-ref', '0', '-an', 'stinger.webm'], 120000);
    signal?.throwIfAborted();
    if (result !== 0) throw new Error('Video export could not finish. Try again in Chrome or Edge.');
    const data = await ffmpeg.readFile('stinger.webm');
    return new Blob([data], { type: 'video/webm' });
  } finally { signal?.removeEventListener('abort', abort); ffmpeg.terminate(); }
}
