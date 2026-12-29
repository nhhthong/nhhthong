// Renders a GitHub contribution calendar as an animated city skyline (SVG).
// One building per week: its height is that week's contributions, and the share
// of lit windows is the share of active days. Weeks without activity are parkland.
//
//   GITHUB_TOKEN=... node generate.mjs <login> <outDir>
//   node generate.mjs --demo <outDir>      (random data, no network)
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const THEMES = {
  light: {
    title: '#1f2328', text: '#59636e', sky: ['#cfe6fb', '#f3f8fd'], hills: ['#d3e3ea', '#bcd5cf'],
    faces: ['#8fa6c2', '#7c95b5', '#6b86a8'], side: '#000000', sideOpacity: 0.12,
    window: '#5f7898', lit: '#fff3c4', ground: '#8b98a5', line: '#ffffff', park: '#6aa684', trunk: '#8a6f56',
    lamp: '#7d8894', night: false,
  },
  dark: {
    title: '#f0f6fc', text: '#9198a1', sky: ['#0b1130', '#3a2f5e'], hills: ['#241f49', '#1b1a3c'],
    faces: ['#46547a', '#3b486c', '#323e60'], side: '#000000', sideOpacity: 0.22,
    window: '#28324f', lit: '#ffd777', ground: '#12152a', line: '#4a4f73', park: '#1f4a43', trunk: '#2b2a45',
    lamp: '#565c80', night: true,
  },
};

// Geometry (px) and timing (s)
const PITCH = 16, PAD = 8, BUILDING = 14, SKY_TOP = 30, SKY_HEIGHT = 170, STREET = 14;
const GROUND = SKY_TOP + SKY_HEIGHT - STREET;
const FLOOR = 7, MIN_FLOORS = 2, MAX_FLOORS = 17;
const LOOP = 26;

const n2 = (v) => String(+v.toFixed(2));
const fmt = (v) => v.toLocaleString('en-US');
const plural = (v) => `${fmt(v)} contribution${v === 1 ? '' : 's'}`;
const month = (date) => new Date(`${date}T00:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });

/** Small deterministic generator, so the city keeps its look between runs. */
function random(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

async function fetchWeeks(login, token) {
  const query = `query($login:String!){user(login:$login){contributionsCollection{
    contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'contribution-city' },
    body: JSON.stringify({ query, variables: { login } }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
  const { data, errors } = await res.json();
  if (errors?.length) throw new Error(`GitHub API: ${errors.map((e) => e.message).join('; ')}`);
  if (!data?.user) throw new Error(`User not found: ${login}`);
  return data.user.contributionsCollection.contributionCalendar.weeks.map((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })));
}

function demoWeeks() {
  const rnd = random(11);
  const start = Date.UTC(2026, 0, 4);
  return Array.from({ length: 53 }, (_, w) => {
    const busy = rnd() < 0.15 ? 0 : rnd();
    return Array.from({ length: 7 }, (_, d) => ({
      date: new Date(start + (w * 7 + d) * 864e5).toISOString().slice(0, 10),
      count: rnd() < busy ? Math.ceil(rnd() * 14 * busy) : 0,
    }));
  });
}

function building(week, index, max, theme) {
  const rnd = random(index + 1);
  const x = PAD + index * PITCH;
  // Square root keeps quiet weeks visible next to a very busy one.
  const floors = Math.round(MIN_FLOORS + (MAX_FLOORS - MIN_FLOORS) * Math.sqrt(week.sum / max));
  const height = floors * FLOOR + 4;
  const top = GROUND - height;
  const face = theme.faces[Math.floor(rnd() * theme.faces.length)];
  const isMax = week.sum === max;

  const roofs = [
    '',
    `M${x + 3} ${top}v-3h8v3z`,
    `M${x + 2} ${top}v-5h5v5z`,
    `M${x} ${top}l14 -5v5z`,
  ];
  const roof = isMax ? `M${x + 3} ${top}v-4h8v4zM${x + 6.4} ${top - 4}v-14h1.2v14z` : roofs[Math.floor(rnd() * roofs.length)];

  // Windows are batched into a few paths that switch on at different moments.
  const slots = Array.from({ length: floors * 2 }, (_, i) => ({ i, order: rnd() })).sort((a, b) => a.order - b.order);
  const litCount = Math.max(1, Math.round(slots.length * week.active / 7));
  const pane = ({ i }) => `M${x + 2.5 + (i % 2) * 5.5} ${top + 4 + Math.floor(i / 2) * FLOOR}h3.5v3.6h-3.5z`;
  const batches = [[], [], []];
  slots.slice(0, litCount).forEach((s, i) => batches[i % 3].push(pane(s)));
  const lit = batches.filter((b) => b.length).map((b) =>
    `<path class="lit" style="animation-delay:${n2(index * 0.05 + rnd() * 2.5)}s" d="${b.join('')}"/>`).join('');

  return `<g class="rise" style="--h:${height + 24}px;animation-delay:${n2(index * 0.05)}s">` +
    `<path fill="${face}" d="M${x} ${top}h${BUILDING}V${GROUND + 8}h${-BUILDING}z${roof}"/>` +
    `<path fill="${theme.side}" opacity="${theme.sideOpacity}" d="M${x + 11.7} ${top}h2.3V${GROUND + 8}h-2.3z"/>` +
    `<path fill="${theme.window}" d="${slots.slice(litCount).map(pane).join('')}"/>${lit}` +
    (isMax ? `<circle class="beacon" cx="${x + 7}" cy="${top - 19}" r="1.8" fill="#ff5a5f"/>` : '') + '</g>';
}

function park(index, theme) {
  const rnd = random(index + 101);
  const x = PAD + index * PITCH + 3 + rnd() * 8;
  const kind = rnd();
  if (kind < 0.2) {
    return `<path d="M${n2(x)} ${GROUND}v-13h4" fill="none" stroke="${theme.lamp}" stroke-width="1"/>` +
      `<circle cx="${n2(x + 4)}" cy="${GROUND - 12}" r="1.5" fill="${theme.lit}"/>` +
      (theme.night ? `<path d="M${n2(x + 4)} ${GROUND - 12}l-5 12h10z" fill="${theme.lit}" opacity=".12"/>` : '');
  }
  if (kind > 0.85) return '';
  const h = 8 + rnd() * 7;
  const crown = rnd() < 0.5
    ? `<path d="M${n2(x)} ${n2(GROUND - h - 5)}l4.5 ${n2(h + 2)}h-9z" fill="${theme.park}"/>`
    : `<ellipse cx="${n2(x)}" cy="${n2(GROUND - h)}" rx="4.6" ry="5.4" fill="${theme.park}"/>`;
  return `<path d="M${n2(x)} ${GROUND}v${n2(-h)}" stroke="${theme.trunk}" stroke-width="1.4"/>${crown}`;
}

function sky(width, theme) {
  const rnd = random(5);
  if (theme.night) {
    const stars = Array.from({ length: 60 }, (_, i) =>
      `<circle${i % 4 ? '' : ` class="star" style="animation-delay:${n2(-rnd() * 4)}s"`} cx="${n2(rnd() * width)}" cy="${n2(SKY_TOP + 5 + rnd() * 95)}" r="${n2(0.4 + rnd() * 0.6)}" opacity="${n2(0.35 + rnd() * 0.6)}"/>`).join('');
    return `<g fill="#fff">${stars}</g><circle cx="118" cy="${SKY_TOP + 40}" r="26" fill="#fff6d6" opacity=".07"/>` +
      `<circle cx="118" cy="${SKY_TOP + 40}" r="15" fill="#fff6d6"/>` +
      `<g fill="#e6dab0"><circle cx="113" cy="${SKY_TOP + 36}" r="3"/><circle cx="123" cy="${SKY_TOP + 45}" r="2.2"/><circle cx="122" cy="${SKY_TOP + 33}" r="1.4"/></g>`;
  }
  const cloud = (x, y, s, cls) => `<g transform="translate(${x} ${y}) scale(${s})"><g class="${cls}" fill="#fff" opacity=".9">` +
    '<path d="M0 0h44a8 8 0 0 0 0-16 12 12 0 0 0-22-6 9 9 0 0 0-14 8A7 7 0 0 0 0 0z"/></g></g>';
  return `<circle cx="118" cy="${SKY_TOP + 40}" r="25" fill="#ffd866" opacity=".25"/><circle cx="118" cy="${SKY_TOP + 40}" r="15" fill="#ffd866"/>` +
    cloud(190, SKY_TOP + 58, 1, 'cloud') + cloud(430, SKY_TOP + 40, 0.75, 'cloud slow') + cloud(660, SKY_TOP + 34, 0.9, 'cloud');
}

function render(weeks, theme) {
  const data = weeks.map((days) => ({
    days, sum: days.reduce((s, d) => s + d.count, 0), active: days.filter((d) => d.count).length,
  }));
  const width = weeks.length * PITCH - 2 + 2 * PAD;
  const height = SKY_TOP + SKY_HEIGHT + 20;
  const total = data.reduce((s, w) => s + w.sum, 0);
  const best = data.reduce((a, b) => (b.sum > a.sum ? b : a));
  const title = `${plural(total)} in the last year`;

  // Hills stay smooth on purpose: nothing in the background can pass for data.
  const hill = (base, amp, period, phase) => {
    const points = Array.from({ length: Math.ceil(width / 20) + 1 }, (_, i) =>
      `L${i * 20} ${n2(base - amp * (1 + Math.sin((i * 20) / period + phase)))}`);
    return `M0 ${GROUND}${points.join('')}V${GROUND}z`;
  };

  let last = '';
  const months = weeks.map((days, i) => {
    const name = month(days[0].date);
    if (name === last) return '';
    // Skip a label that the next month would run into, or that would be cut off.
    const cramped = i === 0 && weeks.slice(1, 3).some((w) => month(w[0].date) !== name);
    last = name;
    return cramped || i > weeks.length - 2 ? '' : `<text x="${PAD + i * PITCH}" y="${height - 6}">${name}</text>`;
  }).join('');

  const car = (cls, y, color) => `<g class="${cls}"><g transform="translate(0 ${y})">` +
    (theme.night ? `<path d="M14 -2.6l16 -2v6.6z" fill="${theme.lit}" opacity=".3"/>` : '') +
    `<path d="M0 0v-3l2 -.6 2 -2.4h5l2.5 2.4 2.5 .6v3z" fill="${color}"/>` +
    `<circle cx="3.5" r="1.4" fill="#0b0d14"/><circle cx="10.5" r="1.4" fill="#0b0d14"/></g></g>`;

  const css = `
text{font:11px -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;fill:${theme.text}}
.title{font-size:15px;font-weight:600;fill:${theme.title}}
.rise{animation:rise ${LOOP}s infinite backwards}
.lit{fill:${theme.lit};animation:lit ${LOOP}s infinite backwards}
.star{animation:twinkle 4s ease-in-out infinite}
.beacon{animation:beacon 1.8s ease-in-out infinite}
.cloud{animation:drift 40s ease-in-out infinite alternate}.slow{animation-duration:60s}
.car1{animation:car1 15s linear infinite}.car2{animation:car2 19s linear infinite -6s}
@keyframes rise{0%{transform:translateY(var(--h));animation-timing-function:cubic-bezier(.2,1.25,.4,1)}5%,93%{transform:none;animation-timing-function:ease-in}97%,100%{transform:translateY(var(--h))}}
@keyframes lit{0%,6%{opacity:0}7.5%,82%{opacity:1}84%,100%{opacity:0}}
@keyframes twinkle{50%{opacity:.15}}
@keyframes beacon{50%{opacity:.15}}
@keyframes drift{to{transform:translateX(70px)}}
@keyframes car1{from{transform:translateX(-40px)}to{transform:translateX(${width + 40}px)}}
@keyframes car2{from{transform:translateX(${width + 40}px) scaleX(-1)}to{transform:translateX(-40px) scaleX(-1)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.car1,.car2{display:none}}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${title}">
<style>${css}</style>
<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="${theme.sky[0]}"/><stop offset="1" stop-color="${theme.sky[1]}"/></linearGradient>
<clipPath id="panel"><rect y="${SKY_TOP}" width="${width}" height="${SKY_HEIGHT}" rx="8"/></clipPath>
</defs>
<text class="title" x="${PAD}" y="18">${title}</text>
${best.sum ? `<text x="${width - PAD}" y="18" text-anchor="end">Busiest week: ${fmt(best.sum)}</text>` : ''}
<g clip-path="url(#panel)">
<rect y="${SKY_TOP}" width="${width}" height="${SKY_HEIGHT}" fill="url(#sky)"/>
${sky(width, theme)}
<path d="${hill(GROUND - 16, 11, 95, 0.6)}" fill="${theme.hills[0]}"/><path d="${hill(GROUND - 5, 8, 62, 2.4)}" fill="${theme.hills[1]}"/>
${data.map((w, i) => (w.sum ? building(w, i, best.sum, theme) : park(i, theme))).join('\n')}
<rect y="${GROUND}" width="${width}" height="${STREET}" fill="${theme.ground}"/>
<path d="M0 ${GROUND + 7.5}H${width}" stroke="${theme.line}" stroke-dasharray="8 8" opacity=".7"/>
${car('car2', GROUND + 5, '#6cb6ff')}${car('car1', GROUND + 12, '#f47067')}
</g>
${months}
</svg>
`;
}

const [who, outDir = 'dist'] = process.argv.slice(2);
if (!who) {
  console.error('Usage: node generate.mjs <login|--demo> [outDir]');
  process.exit(1);
}
if (who !== '--demo' && !process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is required');
const weeks = who === '--demo' ? demoWeeks() : await fetchWeeks(who, process.env.GITHUB_TOKEN);
await mkdir(outDir, { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) {
  const file = join(outDir, `contribution-city-${name}.svg`);
  await writeFile(file, render(weeks, theme));
  console.log(`wrote ${file}`);
}
