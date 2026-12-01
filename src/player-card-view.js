import { node } from './ui.js';
import { createPlayerCard, cardFilename, cardStyles } from './player-card.js';
import { drawPlayerCard } from './player-card-renderer.js';
import './player-card.css';

export function openPlayerCard(player, options) {
  const card = createPlayerCard(player, options), trigger = document.activeElement;
  const dialog = node('dialog', '', document.body, 'player-card-dialog'); dialog.setAttribute('aria-labelledby', 'card-title');
  const header = node('div', '', dialog, 'card-dialog-header'); node('h2', 'Create player card', header).id = 'card-title';
  const close = node('button', 'Close', header); close.type = 'button'; close.onclick = () => dialog.close();
  const layout = node('div', '', dialog, 'card-creator-layout'), controls = node('div', '', layout, 'card-creator-controls');
  node('p', 'Customize a snapshot of this player. Download your card to keep it; edits here last until you close the creator.', controls);
  const status = node('p', '', controls); status.setAttribute('role', 'status');
  const preview = node('figure', '', layout, 'card-preview');
  const canvas = node('canvas', '', preview); canvas.width = 1500; canvas.height = 2100; canvas.setAttribute('role', 'img');
  const caption = node('figcaption', '', preview);
  let photo = null, logo = null, generation = 0, disposed = false, pending = false;
  const download = node('button', 'Download PNG', controls); download.type = 'button';
  function render() {
    drawPlayerCard(canvas, card, photo, logo);
    const description = `${card.name} · ${card.team} · #${card.number} · ${card.position}. ${card.stats.map(s => `${s.value} ${s.label}`).join(' · ')}. ${card.basis}. ${card.source}. ${card.appearances} recorded appearances.`;
    canvas.setAttribute('aria-label', description); caption.textContent = description;
    download.disabled = pending;
  }
  function field(label, key, choices = null) {
    const wrap = node('label', label, controls), input = node(choices ? 'select' : 'input', '', wrap);
    input.setAttribute('aria-label', label);
    if (choices) for (const [value, label] of Object.entries(choices)) { const option = node('option', label, input); option.value = value; }
    else { input.type = 'text'; input.maxLength = key === 'number' ? 6 : 80; }
    input.value = card[key]; input.oninput = () => { card[key] = input.value; render(); }; return input;
  }
  field('Card style', 'style', cardStyles); field('Player name', 'name'); field('Team / school', 'team'); field('Jersey number', 'number'); field('Position', 'position'); field('Collection title', 'edition');
  const photoLabel = node('label', 'Card photo', controls), upload = node('input', '', photoLabel); upload.type = 'file'; upload.accept = 'image/png,image/jpeg,image/webp';
  node('small', 'PNG, JPEG or WebP, up to 8 MB / 24 megapixels. Portrait photos work best. Card photos do not change player profiles.', controls);
  const remove = node('button', 'Remove card photo', controls); remove.type = 'button';
  remove.onclick = () => { generation++; photo?.close(); photo = null; pending = false; status.textContent = ''; upload.value = ''; render(); };
  async function loadImage(source) { const response = await fetch(source); if (!response.ok) throw new Error('Could not load image.'); return createImageBitmap(await response.blob()); }
  upload.onchange = async () => {
    const file = upload.files[0]; if (!file) return;
    const current = ++generation; pending = true; status.textContent = 'Preparing card photo…'; render(); let bitmap;
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('Choose a PNG, JPEG or WebP up to 8 MB.');
      bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > 24000000) throw new Error('Choose a photo smaller than 24 megapixels.');
      if (disposed || current !== generation) return;
      photo?.close(); photo = bitmap; bitmap = null; status.textContent = 'Card photo ready.';
    } catch (error) { if (!disposed && current === generation) status.textContent = error.message || 'Could not read photo.'; }
    finally { bitmap?.close(); if (!disposed && current === generation) { pending = false; render(); } }
  };
  download.onclick = () => {
    download.disabled = true;
    canvas.toBlob(blob => {
      if (disposed) return;
      download.disabled = pending;
      if (!blob) { status.textContent = 'Could not export this card. Please try again.'; return; }
      const url = URL.createObjectURL(blob), link = node('a', '', dialog); link.href = url; link.download = cardFilename(card.name); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000); status.textContent = 'PNG downloaded · 1500 × 2100 pixels.';
    }, 'image/png');
  };
  dialog.addEventListener('close', () => { disposed = true; generation++; photo?.close(); logo?.close(); dialog.remove(); if (trigger?.isConnected) trigger.focus(); else document.querySelector('.create-player-card')?.focus(); }, { once: true });
  render(); dialog.showModal();
  // Profile assets are already validated embedded images. Guard stale loads after upload/close.
  const initialGeneration = generation;
  pending = !!(card.photo || card.logo); render();
  Promise.allSettled([card.photo ? loadImage(card.photo) : null, card.logo ? loadImage(card.logo) : null]).then(results => {
    const [portrait, badge] = results.map(r => r.status === 'fulfilled' ? r.value : null);
    if (disposed) { portrait?.close(); badge?.close(); return; }
    if (generation === initialGeneration) { photo = portrait; pending = false; } else portrait?.close();
    logo = badge;
    if (results.some(r => r.status === 'rejected')) status.textContent = 'A profile image could not load. You can upload a card photo.';
    render();
  });
}
