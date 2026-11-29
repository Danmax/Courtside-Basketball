import './landing.css';
import { node } from './ui.js';
import { drawCourt } from './shot-court.js';

const HOST = '/?view=organizer&storage=shared';
const SIGNUP = '/?view=organizer&storage=shared&auth=signup';
function link(parent, text, href, className = '') {
  const a = node('a', text, parent, className); a.href = href; return a;
}
function brand(parent) {
  const a = link(parent, '', '/?view=home', 'brand'); a.setAttribute('aria-label', 'Courtside home');
  const ball = node('span', '', a, 'brand-ball'); ball.setAttribute('aria-hidden', 'true');
  node('span', 'COURTSIDE', a); return a;
}
function featureIcon(parent, kind) {
  const paths = {
    score: ['M4 6h16v12H4z', 'M8 10v4m4-4v4m4-4v4'],
    clock: ['M12 5a8 8 0 1 0 8 8 8 8 0 0 0-8-8', 'M9 2h6m-3 0v3m0 4v4l3 2'],
    teams: ['M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6m8 0a3 3 0 1 0 0-6', 'M2 20v-2a6 6 0 0 1 12 0v2m3-6a5 5 0 0 1 5 5v1'],
    shots: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10m0 4v2m-1-1h2'],
    display: ['M3 4h18v13H3z', 'M8 21h8m-4-4v4'],
    reports: ['M5 3h14v18H5z', 'M9 7h6m-6 5h6m-6 5h3'],
  };
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  for (const d of paths[kind]) {
    const path = document.createElementNS(ns, 'path');
    for (const [key, value] of Object.entries({ d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) path.setAttribute(key, value);
    svg.append(path);
  }
  parent.append(svg);
}
function sampleTable(parent, headers, rows) {
  const table = node('table', '', parent), head = node('tr', '', node('thead', '', table));
  for (const text of headers) node('th', text, head).scope = 'col';
  const body = node('tbody', '', table);
  for (const values of rows) {
    const row = node('tr', '', body);
    values.forEach((value, i) => { const cell = node(i === 0 ? 'th' : 'td', value, row); if (i === 0) cell.scope = 'row'; });
  }
}
function productPreview(parent) {
  const preview = node('section', '', parent, 'landing-preview'); preview.setAttribute('aria-label', 'Explore a sample Courtside workspace');
  const top = node('div', '', preview, 'preview-top');
  node('span', 'COURTSIDE / GAME DAY', top); node('span', 'SAMPLE DATA', top, 'sample-label');
  const tabs = node('div', '', preview, 'preview-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Sample workspace views');
  const panels = [], buttons = [];
  for (const [id, title] of [['desk', 'Game desk'], ['shots', 'Shot chart'], ['standings', 'Standings']]) {
    const button = node('button', title, tabs); button.type = 'button'; button.id = 'preview-tab-' + id;
    button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', 'preview-' + id);
    const panel = node('div', '', preview, 'preview-panel'); panel.id = 'preview-' + id;
    panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', button.id); panel.tabIndex = 0;
    buttons.push(button); panels.push(panel);
    button.onclick = () => select(buttons.indexOf(button));
    button.onkeydown = event => {
      let next = buttons.indexOf(button);
      if (event.key === 'ArrowRight') next = (next + 1) % buttons.length;
      else if (event.key === 'ArrowLeft') next = (next + buttons.length - 1) % buttons.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = buttons.length - 1;
      else return;
      event.preventDefault(); select(next); buttons[next].focus();
    };
  }
  function select(index) {
    buttons.forEach((button, i) => { button.setAttribute('aria-selected', String(i === index)); button.tabIndex = i === index ? 0 : -1; panels[i].hidden = i !== index; });
  }
  const desk = panels[0], scores = node('div', '', desk, 'preview-score');
  for (const [name, initials, score, cls] of [['Northside', 'NS', '71', 'preview-home'], ['Eastside', 'ES', '68', 'preview-away']]) {
    const team = node('div', '', scores, cls); node('span', initials, team, 'preview-badge'); node('span', name, team); node('strong', score, team);
  }
  const clock = node('div', '', desk, 'preview-clock');
  node('span', '4TH QUARTER', clock); node('strong', '01:42', clock); const shot = node('span', 'SHOT CLOCK', clock); node('b', '12', shot);
  const label = node('div', '', desk, 'preview-section-label'); node('span', 'NORTHSIDE · ON COURT', label); node('span', 'PTS / REB / AST', label);
  sampleTable(desk, ['Player', 'PTS', 'REB', 'AST'], [['#3 · J. Rivera', '18', '4', '6'], ['#11 · M. Brooks', '16', '7', '3'], ['#7 · A. Chen', '14', '3', '4'], ['#24 · D. Ellis', '12', '9', '2'], ['#5 · S. Morgan', '11', '5', '1']]);
  const shotPanel = panels[1]; node('h3', 'See the story behind the score.', shotPanel); node('p', 'Northside · Sample shot locations', shotPanel, 'preview-caption');
  const court = node('div', '', shotPanel, 'preview-court'); drawCourt(court);
  for (const [x, y, made] of [[38, 23, true], [63, 52, true], [50, 35, false], [26, 65, true], [78, 45, false], [57, 19, true]]) {
    const mark = node('span', made ? '●' : '×', court, made ? 'preview-make' : 'preview-miss');
    mark.style.left = x + '%'; mark.style.top = y + '%'; mark.setAttribute('aria-hidden', 'true');
  }
  node('p', '● Made     × Missed', shotPanel, 'preview-caption');
  const standings = panels[2]; node('h3', 'A clear picture of the tournament.', standings);
  node('p', 'Sample standings · Recorded results', standings, 'preview-caption');
  sampleTable(standings, ['Team', 'W', 'L', '+/−'], [['Northside', '3', '1', '+23'], ['Eastside', '2', '2', '+2'], ['West End', '1', '3', '−25']]);
  const fixture = node('div', '', standings, 'preview-fixture'); node('span', 'NEXT ON THE SCHEDULE', fixture); node('strong', 'Northside vs Eastside', fixture); node('p', 'Court 1 · Ready for the game desk', fixture);
  node('p', 'Illustrative workspace. Your actual games stay separate.', preview, 'preview-footnote'); select(0);
}

export function mountLanding(app) {
  document.body.className = 'landing'; document.title = 'Courtside — Every game. Under control.';
  const header = document.querySelector('.app-header'); header.className = 'landing-header'; header.replaceChildren(); brand(header);
  const nav = node('nav', '', header); nav.setAttribute('aria-label', 'Main navigation');
  link(nav, 'Features', '#features'); link(nav, 'How it works', '#how-it-works'); link(nav, 'Host sign in', HOST, 'landing-button landing-button-small');
  const skip = document.querySelector('.skip-link'); skip.onclick = event => { event.preventDefault(); app.focus(); };
  app.replaceChildren(); app.className = 'landing-main';
  const hero = node('section', '', app, 'landing-hero');
  const copy = node('div', '', hero, 'landing-hero-copy'); node('p', 'YOUR BASKETBALL GAME-DAY WORKSPACE', copy, 'landing-eyebrow');
  const h1 = node('h1', 'Every game.', copy); node('span', 'Under control.', h1);
  node('p', 'The score. The clock. The whole tournament. Bring your game-day crew together in one Courtside workspace.', copy, 'landing-lead');
  const actions = node('div', '', copy, 'landing-actions'); link(actions, 'Create an account', SIGNUP, 'landing-button'); link(actions, 'Open game desk', '/', 'landing-text-link');
  link(copy, 'Explore the features', '#features', 'landing-text-link landing-explore-link');
  node('p', 'For tournament hosts, scorekeepers and the people making game day happen.', copy, 'landing-hero-note');
  productPreview(hero);
  const strip = node('div', '', app, 'landing-feature-strip');
  for (const name of ['LIVE SCORING', 'GAME & SHOT CLOCKS', 'TEAMS & ROSTERS', 'TOURNAMENTS', 'BROADCAST VIEWS']) node('span', name, strip);
  const features = node('section', '', app, 'landing-features'); features.id = 'features';
  const intro = node('div', '', features, 'landing-section-intro');
  const featureTitle = node('div', '', intro); node('p', 'ONE CONNECTED WORKSPACE', featureTitle, 'landing-eyebrow'); node('h2', 'Everything the game needs.', featureTitle);
  node('p', 'Keep your attention on the court. Give every part of your crew the tools for their role.', intro);
  const grid = node('div', '', features, 'landing-feature-grid');
  for (const [icon, title, description] of [
    ['score', 'Make every point count.', 'Record player points, rebounds, assists, steals, blocks and fouls. Keep team scores and box scores together.'],
    ['clock', 'Keep the official in control.', 'Manage game and shot clocks, possession and breaks. Make exact time corrections and choose when play resumes.'],
    ['teams', 'Build your tournament.', 'Organize teams, coaching staff and player profiles. Schedule matchups, record results and follow the standings.'],
    ['shots', 'Put the game on the map.', 'Capture makes and misses on the court, track free throws and explore shooting totals for players and teams.'],
    ['display', 'Give the game a bigger stage.', 'Open dedicated scoreboards, player boards and a transparent broadcast overlay. Display views stay read-only.'],
    ['reports', 'Keep the full game story.', 'Review player stats and saved box scores. Export reports and back up game and tournament data with import and export.'],
  ]) {
    const item = node('article', '', grid); featureIcon(item, icon); node('h3', title, item); node('p', description, item);
  }
  const workflow = node('section', '', app, 'landing-workflow'); workflow.id = 'how-it-works';
  node('p', 'FROM SETUP TO THE FINAL BUZZER', workflow, 'landing-eyebrow'); node('h2', 'A better rhythm for game day.', workflow);
  const steps = node('ol', '', workflow);
  for (const [title, description] of [
    ['Set the stage.', 'Add your teams and rosters, set your game rules and schedule the matchups.'],
    ['Run the game.', 'Load the game desk, record the action and open the displays your crew needs.'],
    ['Bring it all together.', 'Record the final result, review the box score and carry your tournament forward.'],
  ]) { const step = node('li', '', steps); node('h3', title, step); node('p', description, step); }
  const cta = node('section', '', app, 'landing-cta');
  const ctaCopy = node('div', '', cta); node('p', 'THE NEXT GAME STARTS HERE', ctaCopy, 'landing-eyebrow'); node('h2', 'Ready for tip-off?', ctaCopy);
  const ctaActions = node('div', '', cta, 'landing-actions'); link(ctaActions, 'Create an account', SIGNUP, 'landing-button'); link(ctaActions, 'Try on this device', '/?storage=local', 'landing-text-link');
  const footer = node('footer', '', app, 'landing-footer');
  const footerBrand = node('div', '', footer); brand(footerBrand); node('p', 'For the people behind the game.', footerBrand);
  const links = node('nav', '', footer); links.setAttribute('aria-label', 'App shortcuts');
  for (const [text, href] of [['Game desk', '/'], ['Host Organizer', HOST], ['Player stats', '/?view=players']]) link(links, text, href);
  node('p', 'COURTSIDE · BASKETBALL GAME DESK', footer, 'landing-footer-note');
}
