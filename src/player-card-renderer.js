// Draw in logical 750 × 1050 coordinates; preview and exported PNG share this renderer.
export function drawPlayerCard(canvas, card, photo = null, logo = null) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(canvas.width / 750, 0, 0, canvas.height / 1050, 0, 0);
  const emerald = card.style === 'emerald', classic = card.style === 'classic';
  const accent = emerald ? '#6eff9d' : classic ? '#ffab63' : '#9fedff';
  ctx.fillStyle = '#080e1c'; ctx.fillRect(0, 0, 750, 1050);
  const foil = ctx.createLinearGradient(0, 0, 750, 1050);
  (classic ? ['#f3d7a3', '#a86c38', '#f9e6bc'] : emerald ? ['#d0ffe0', '#168c52', '#9cffe3', '#146c45'] : ['#b5eaff', '#e3a8ff', '#fff3a8', '#7bffdf', '#a6a9ff', '#ffb8de']).forEach((color, i, colors) => foil.addColorStop(i / (colors.length - 1), color));
  ctx.fillStyle = foil; ctx.fillRect(12, 12, 726, 1026);
  ctx.fillStyle = '#0a1427'; ctx.fillRect(24, 24, 702, 1002);
  const background = ctx.createLinearGradient(0, 160, 680, 830);
  background.addColorStop(0, emerald ? '#125737' : classic ? '#38251d' : '#153e73'); background.addColorStop(1, '#070e1b');
  ctx.fillStyle = background; ctx.fillRect(35, 130, 680, 610);
  ctx.save(); ctx.beginPath(); ctx.rect(35, 130, 680, 610); ctx.clip();
  ctx.strokeStyle = emerald ? '#5dff9a30' : '#b8d9ff22'; ctx.lineWidth = 2;
  for (let x = -700; x < 1500; x += 55) { ctx.beginPath(); ctx.moveTo(x, 130); ctx.lineTo(x + 650, 740); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(375, 470, 235, 0, Math.PI * 2); ctx.stroke();
  if (photo) {
    const scale = Math.max(680 / photo.width, 610 / photo.height);
    ctx.drawImage(photo, 375 - photo.width * scale / 2, 435 - photo.height * scale / 2, photo.width * scale, photo.height * scale);
    const shade = ctx.createLinearGradient(0, 520, 0, 740); shade.addColorStop(0, 'transparent'); shade.addColorStop(1, '#080e1c'); ctx.fillStyle = shade; ctx.fillRect(35, 520, 680, 220);
  } else {
    ctx.fillStyle = '#ffffff10'; ctx.beginPath(); ctx.arc(375, 345, 85, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(375, 650, 180, 205, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  function text(value, x, y, size, color = '#fff', max = 650, align = 'left') {
    value = String(value); ctx.font = `800 ${size}px system-ui, sans-serif`;
    while (ctx.measureText(value).width > max && size > 10) { size--; ctx.font = `800 ${size}px system-ui, sans-serif`; }
    ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(value, x, y, max);
  }
  text(card.edition.toUpperCase(), 375, 62, 15, accent, 620, 'center');
  text(card.team.toUpperCase(), 375, 107, 30, '#fff', 620, 'center');
  ctx.fillStyle = '#081222df'; ctx.fillRect(46, 151, 138, 69); text('#' + card.number, 115, 199, 39, accent, 120, 'center');
  ctx.fillStyle = '#081222df'; ctx.fillRect(431, 151, 273, 52); text(card.position.toUpperCase(), 567, 185, 18, '#fff', 250, 'center');
  if (logo) { ctx.fillStyle = '#081222cc'; ctx.fillRect(634, 636, 70, 70); const scale = Math.min(60 / logo.width, 60 / logo.height); ctx.drawImage(logo, 669 - logo.width * scale / 2, 671 - logo.height * scale / 2, logo.width * scale, logo.height * scale); }
  ctx.fillStyle = foil; ctx.fillRect(35, 724, 680, 4);
  text(card.name.toUpperCase(), 375, 779, 43, '#fff', 640, 'center');
  text(card.basis, 375, 816, 13, accent, 640, 'center');
  card.stats.forEach((stat, i) => {
    const x = 94 + i * 112;
    text(stat.value, x, 880, 36, '#fff', 98, 'center'); text(stat.label, x, 908, 15, accent, 98, 'center');
  });
  ctx.fillStyle = '#ffffff28'; ctx.fillRect(47, 931, 656, 1);
  text(card.source, 375, 963, 16, '#d1dbea', 640, 'center');
  text(`${card.appearances} REC GP  ·  COURTSIDE`, 375, 996, 13, accent, 640, 'center');
}
