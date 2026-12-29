// Renders a GitHub contribution calendar as an animated SVG: a steam train runs
// along each weekday row, loads every contribution block and hauls it away.
//
//   GITHUB_TOKEN=... node generate.mjs <login> <outDir>
//   node generate.mjs --demo <outDir>      (random data, no network)
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const THEMES = {
  light: {
    levels: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
    cellStroke: '#1b1f230f', text: '#59636e', rail: '#8c959f', sleeper: '#b08968',
    smoke: '#afb8c1', beam: 0.35,
  },
  dark: {
    levels: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'],
    cellStroke: '#ffffff0d', text: '#9198a1', rail: '#768390', sleeper: '#7a5a41',
    smoke: '#c9d1d9', beam: 0.55,
  },
};

// Geometry (px)
const CELL = 12, PITCH = 16, PAD = 8, HEADROOM = 50;
const WAGONS = 5, WAGON_PITCH = 44, WAGON_START = 86; // distances behind the nose
const CABOOSE_START = WAGON_START + WAGONS * WAGON_PITCH;
const TRAIN_LENGTH = CABOOSE_START + 38;
const PILE_COLS = 5, PILE_PITCH = 7.6, PILE_SCALE = 0.6, PILE_FLOOR = 16.5;
const HOP_HEIGHT = 46, OFFSCREEN = 50;
// Timing (s)
const SPEED = 190, HOP = 0.6, LEAD_IN = 1, PASS_GAP = 0.3, OUTRO = 3, RESPAWN = 0.8;

const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const n2 = (v) => String(+v.toFixed(2));

async function fetchDays(login, token) {
  const query = `query($login:String!){user(login:$login){contributionsCollection{
    contributionCalendar{weeks{contributionDays{weekday contributionCount contributionLevel}}}}}}`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'contribution-train' },
    body: JSON.stringify({ query, variables: { login } }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
  const { data, errors } = await res.json();
  if (errors?.length) throw new Error(`GitHub API: ${errors.map((e) => e.message).join('; ')}`);
  if (!data?.user) throw new Error(`User not found: ${login}`);
  return data.user.contributionsCollection.contributionCalendar.weeks.flatMap((week, col) =>
    week.contributionDays.map((d) => ({
      col, row: d.weekday, count: d.contributionCount, level: LEVELS.indexOf(d.contributionLevel),
    })));
}

function demoDays() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 53 * 7 - 3 }, (_, i) => {
    const row = i % 7;
    const level = rnd() < (row % 6 ? 0.35 : 0.7) ? 0 : 1 + Math.floor(rnd() * 4);
    return { col: Math.floor(i / 7), row, level, count: level * 3 };
  });
}

/** Works out when the train runs each row and which wagon slot takes each block. */
function schedule(days, width) {
  let rows = [0, 1, 2, 3, 4, 5, 6].filter((r) => days.some((d) => d.row === r && d.level));
  if (!rows.length) rows = [6]; // nothing to load: still show one empty run
  const runTime = (width + 2 * OFFSCREEN + TRAIN_LENGTH) / SPEED;
  const passes = rows.map((row, i) => {
    const dir = i % 2 ? -1 : 1;
    const start = LEAD_IN + i * (runTime + PASS_GAP);
    const from = dir > 0 ? -OFFSCREEN : width + OFFSCREEN;
    const railY = HEADROOM + row * PITCH + CELL + 1;
    const cargo = days.filter((d) => d.row === row && d.level).sort((a, b) => dir * (a.col - b.col));
    const share = Math.ceil(cargo.length / WAGONS);
    const blocks = cargo.map((d, k) => {
      const inWagon = k % share;
      const slot = WAGON_START + 5.8 + Math.floor(k / share) * WAGON_PITCH + (inWagon % PILE_COLS) * PILE_PITCH;
      const x = PAD + d.col * PITCH + CELL / 2;
      return {
        ...d, x, y: HEADROOM + row * PITCH + CELL / 2,
        // The block only hops vertically: it lands the moment its slot passes below.
        land: start + (dir * (x - from) + slot) / SPEED,
        pileY: railY - PILE_FLOOR - Math.floor(inWagon / PILE_COLS) * PILE_PITCH,
      };
    });
    return { row, dir, start, end: start + runTime, from, to: from + dir * SPEED * runTime, railY, blocks };
  });
  return { passes, total: passes.at(-1).end + OUTRO };
}

function trainMarkup() {
  const wheel = (x, r, cls = 'w') => `<g transform="translate(${x} ${-r})"><g class="${cls}">` +
    `<circle r="${r}" fill="#2d333b" stroke="#adbac7" stroke-width="1.1"/>` +
    `<path d="M${-r + 1} 0H${r - 1}M0 ${-r + 1}V${r - 1}" stroke="#adbac7" stroke-width=".8"/></g></g>`;
  const coupler = (x) => `<path d="M${x} -6h-5" stroke="#768390" stroke-width="1.6"/>`;

  const smoke = Array.from({ length: 6 }, (_, i) =>
    `<circle class="s" r="3" style="animation-delay:${n2(-i * 0.25)}s"/>`).join('');

  const loco = `
<path class="beam" d="M-3 -17L46 -30V-1z" fill="url(#beam)"/>
<g transform="translate(-13.5 -31)">${smoke}</g>
<path d="M-7 -5h6.5L2 -1h-9z" fill="#b62324"/>
<rect x="-46" y="-8.5" width="42" height="3.5" rx="1" fill="#8e1519"/>
<rect x="-34" y="-22" width="30" height="14" rx="3" fill="url(#boiler)"/>
<rect x="-10.5" y="-22.6" width="7.5" height="15.2" rx="2" fill="#4b5563"/>
<path d="M-17 -22v14M-26 -22v14" stroke="#f2c14e" stroke-width="1.3"/>
<path d="M-15.2 -22l-1.3 -8h6l-1.3 8z" fill="#4b5563"/><rect x="-17.3" y="-31.6" width="7.6" height="2.4" rx="1" fill="#f2c14e"/>
<path d="M-24.5 -22v-2a3 3 0 0 1 6 0v2z" fill="#f2c14e"/>
<rect x="-48" y="-28" width="15" height="20" rx="1.5" fill="#d1383d"/>
<rect x="-50.5" y="-30.5" width="20" height="3.4" rx="1.6" fill="#8e1519"/>
<rect x="-44.5" y="-24.5" width="8" height="7" rx="1" fill="#ffe08a" stroke="#f2c14e"/>
<path d="M-48 -13h15" stroke="#f2c14e"/>
<circle cx="-3" cy="-17" r="2.3" fill="#fff3bf" stroke="#f2c14e"/>
${wheel(-41, 5.5)}${wheel(-28, 5.5)}${wheel(-10, 3.6, 'w ws')}
<g transform="translate(0 -5.5)"><g class="rod"><path d="M-41 0h13" stroke="#f2c14e" stroke-width="1.8" stroke-linecap="round"/></g></g>`;

  const tender = `${coupler(-49)}
<path d="M-81 -20h28v13h-28z" fill="#d1383d"/><path d="M-81 -16h28" stroke="#f2c14e"/>
<path d="M-80 -20q3 -5 7 -3q4 -4 8 -1q5 -3 10 4z" fill="#30363d" stroke="#545d68" stroke-width=".7"/>
<rect x="-82" y="-8" width="30" height="2.6" rx="1" fill="#8e1519"/>
${wheel(-75, 3.6, 'w ws')}${wheel(-59, 3.6, 'w ws')}`;

  const wagons = Array.from({ length: WAGONS }, (_, i) => {
    const front = -(WAGON_START + i * WAGON_PITCH), back = front - 42;
    return `${coupler(front + 4)}
<path d="M${back} -14.5h42l-1.5 9h-39z" fill="url(#wagon)"/>
<rect x="${back - 0.5}" y="-15.5" width="43" height="2" rx="1" fill="#93c5fd"/>
<path d="M${back + 10} -13.5v8M${back + 21} -13.5v8M${back + 32} -13.5v8" stroke="#1e3a5f" stroke-width="1.2"/>
<rect x="${back + 1.5}" y="-6.6" width="39" height="2" fill="#1e3a5f"/>
${wheel(back + 9, 3.6, 'w ws')}${wheel(back + 33, 3.6, 'w ws')}`;
  }).join('');

  const c = -CABOOSE_START;
  const caboose = `${coupler(c + 4)}
<rect x="${c - 33}" y="-21" width="32" height="14" rx="1" fill="#d1383d"/>
<rect x="${c - 35}" y="-23" width="36" height="2.8" rx="1.4" fill="#8e1519"/>
<rect x="${c - 23}" y="-28" width="12" height="5.5" fill="#d1383d"/><rect x="${c - 25}" y="-29.5" width="16" height="2.4" rx="1.2" fill="#8e1519"/>
<path d="M${c - 28} -18h6v5h-6zM${c - 20} -18h6v5h-6zM${c - 12} -18h6v5h-6z" fill="#ffe08a"/>
<path d="M${c - 33} -10h32" stroke="#f2c14e"/><rect x="${c - 35}" y="-7.6" width="36" height="2.2" fill="#8e1519"/>
<circle class="tail" cx="${c - 34.5}" cy="-13" r="1.7" fill="#ff5a5f"/>
${wheel(c - 26, 3.6, 'w ws')}${wheel(c - 8, 3.6, 'w ws')}`;

  return caboose + wagons + tender + loco;
}

function render(days, theme) {
  const cols = Math.max(...days.map((d) => d.col)) + 1;
  const gridWidth = cols * PITCH - (PITCH - CELL);
  const width = gridWidth + 2 * PAD;
  const barY = HEADROOM + 7 * PITCH + 12;
  const height = barY + 30;
  const { passes, total } = schedule(days, width);
  const pct = (t) => `${+((t / total) * 100).toFixed(4)}%`;
  const at = (x, y, rest = '') => `transform:translate(${n2(x)}px,${n2(y)}px)${rest}`;
  const EPS = 0.002;

  const css = [`
.a{animation:${n2(total)}s linear infinite}
text{font:11px -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;fill:${theme.text}}
.w{animation:spin ${n2((2 * Math.PI * 5.5) / SPEED)}s linear infinite}
.ws{animation-duration:${n2((2 * Math.PI * 3.6) / SPEED)}s}
.rod{animation:rod ${n2((2 * Math.PI * 5.5) / SPEED)}s linear infinite}
.s{fill:${theme.smoke};opacity:0;animation:smoke 1.5s ease-out infinite}
.tail{animation:blink 1s steps(1) infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes rod{${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
    `${i * 12.5}%{${at(3 * Math.cos((i * Math.PI) / 4), 3 * Math.sin((i * Math.PI) / 4))}}`).join('')}}
@keyframes smoke{0%{opacity:.85;transform:scale(.6)}100%{opacity:0;transform:translate(-62px,-15px) scale(2.3)}}
@keyframes blink{50%{opacity:.25}}`];

  // Train: one group that is moved, off-screen, from row to row.
  const pose = (x, p) => `{${at(x, p.railY, ` scaleX(${p.dir})`)}}`;
  css.push(`#train{animation-name:train}@keyframes train{0%${pose(passes[0].from, passes[0])}${passes.map((p, i) => {
    const next = passes[i + 1];
    return `${pct(p.start)}${pose(p.from, p)}${pct(p.end)}${pose(p.to, p)}` +
      (next ? `${pct(p.end + EPS)}${pose(next.from, next)}` : '');
  }).join('')}100%${pose(passes.at(-1).to, passes.at(-1))}}`);

  // Rails fade in only for the row being worked on; they fit in the 4px gap.
  const rails = passes.map((p, i) => {
    css.push(`#r${i}{animation-name:r${i}}@keyframes r${i}{0%,${pct(p.start - 0.5)}{opacity:0}` +
      `${pct(p.start)},${pct(p.end - 0.3)}{opacity:1}${pct(p.end + 0.2)},100%{opacity:0}}`);
    return `<g id="r${i}" class="a" opacity="0"><path d="M4 ${p.railY + 1.6}H${width}" stroke="${theme.sleeper}" stroke-width="2" stroke-dasharray="4 6"/>` +
      `<path d="M0 ${p.railY + 0.4}H${width}" stroke="${theme.rail}" stroke-width="1"/></g>`;
  }).join('');

  // Blocks: wait, hop, drop into the wagon, ride away, respawn before the loop.
  const blocks = passes.flatMap((p) => p.blocks.map((b) => {
    const id = `b${b.col}-${b.row}`;
    const back = total - RESPAWN - 1 + (b.col / cols);
    const exitX = b.x + p.dir * SPEED * (p.end - b.land);
    const home = at(b.x, b.y);
    css.push(`#${id}{animation-name:${id}}@keyframes ${id}{` +
      `0%{${home}}` +
      `${pct(b.land - HOP)}{${home};animation-timing-function:ease-out}` +
      `${pct(b.land - HOP * 0.45)}{${at(b.x, p.railY - HOP_HEIGHT, ` rotate(${p.dir * 90}deg) scale(.85)`)};animation-timing-function:ease-in}` +
      `${pct(b.land)}{${at(b.x, b.pileY, ` rotate(${p.dir * 180}deg) scale(${PILE_SCALE})`)}}` +
      `${pct(p.end)}{${at(exitX, b.pileY, ` rotate(${p.dir * 180}deg) scale(${PILE_SCALE})`)};opacity:1}` +
      `${pct(p.end + EPS)},${pct(back)}{${at(b.x, b.y, ' scale(.2)')};opacity:0}` +
      `${pct(back + RESPAWN)},100%{${home};opacity:1}}`);
    return `<use id="${id}" class="a" href="#c" fill="${theme.levels[b.level]}" transform="translate(${b.x} ${b.y})"/>`;
  })).join('');

  const ground = days.map((d) =>
    `<use href="#c" x="${PAD + d.col * PITCH + CELL / 2}" y="${HEADROOM + d.row * PITCH + CELL / 2}"/>`).join('');

  // Delivered-cargo bar, grouped by level, growing as each run leaves.
  const cargoTotal = Math.max(1, passes.reduce((s, p) => s + p.blocks.length, 0));
  const delivered = (runs, level) => passes.slice(0, runs).reduce((s, p) => s + p.blocks.filter((b) => b.level === level).length, 0);
  const segment = (runs, level) => {
    let x = 0;
    for (let l = 1; l < level; l++) x += delivered(runs, l);
    const unit = gridWidth / cargoTotal;
    return `{${at(PAD + x * unit, barY, ` scaleX(${+(delivered(runs, level) * unit).toFixed(3)})`)}}`;
  };
  const reset = total - RESPAWN - 1;
  const bar = [1, 2, 3, 4].map((l) => {
    css.push(`#v${l}{animation-name:v${l}}@keyframes v${l}{0%${segment(0, l)}${passes.map((p, i) =>
      `${pct(p.end - 0.4)}${segment(i, l)}${pct(p.end + 0.2)}${segment(i + 1, l)}`).join('')}` +
      `${pct(reset)}${segment(passes.length, l)}${pct(reset + RESPAWN)},100%${segment(0, l)}}`);
    return `<rect id="v${l}" class="a" width="1" height="6" fill="${theme.levels[l]}"/>`;
  }).join('');

  const fmt = (v) => v.toLocaleString('en-US');
  const sum = days.reduce((s, d) => s + d.count, 0);
  let running = 0;
  const counts = [0, ...passes.map((p) => (running += p.blocks.reduce((s, b) => s + b.count, 0)))];
  const labels = counts.map((c, i) => {
    const from = i ? passes[i - 1].end : 0;
    const to = i < passes.length ? passes[i].end : reset;
    const on = i ? `0%,${pct(from)}{opacity:0}${pct(from + EPS)},${pct(to)}{opacity:1}${pct(to + EPS)},100%{opacity:0}`
      : `0%,${pct(to)}{opacity:1}${pct(to + EPS)},${pct(reset)}{opacity:0}${pct(reset + EPS)},100%{opacity:1}`;
    css.push(`#t${i}{animation-name:t${i}}@keyframes t${i}{${on}}`);
    return `<text id="t${i}" class="a" x="${PAD}" y="${barY + 21}" opacity="${i ? 0 : 1}">${fmt(c)} / ${fmt(sum)} contributions delivered</text>`;
  }).join('');

  css.push('@media (prefers-reduced-motion:reduce){*{animation:none!important}}');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="A train collecting ${fmt(sum)} GitHub contributions">
<style>${css.join('\n')}</style>
<defs>
<rect id="c" x="${-CELL / 2}" y="${-CELL / 2}" width="${CELL}" height="${CELL}" rx="2" stroke="${theme.cellStroke}"/>
<linearGradient id="boiler" x2="0" y2="1"><stop stop-color="#7fb0e6"/><stop offset=".35" stop-color="#3b78bd"/><stop offset="1" stop-color="#234a7a"/></linearGradient>
<linearGradient id="wagon" x2="0" y2="1"><stop stop-color="#4b83c4"/><stop offset="1" stop-color="#2b5588"/></linearGradient>
<linearGradient id="beam"><stop stop-color="#ffe08a" stop-opacity="${theme.beam}"/><stop offset="1" stop-color="#ffe08a" stop-opacity="0"/></linearGradient>
<clipPath id="barclip"><rect x="${PAD}" y="${barY}" width="${gridWidth}" height="6" rx="3"/></clipPath>
</defs>
<g fill="${theme.levels[0]}">${ground}</g>
${rails}
<g clip-path="url(#barclip)"><rect x="${PAD}" y="${barY}" width="${gridWidth}" height="6" fill="${theme.levels[0]}"/>${bar}</g>
${labels}
${blocks}
<g id="train" class="a" transform="translate(${-OFFSCREEN} 0)">${trainMarkup()}</g>
</svg>
`;
}

const [who, outDir = 'dist'] = process.argv.slice(2);
if (!who) {
  console.error('Usage: node generate.mjs <login|--demo> [outDir]');
  process.exit(1);
}
if (who !== '--demo' && !process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is required');
const days = who === '--demo' ? demoDays() : await fetchDays(who, process.env.GITHUB_TOKEN);
await mkdir(outDir, { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) {
  const file = join(outDir, `contribution-train-${name}.svg`);
  await writeFile(file, render(days, theme));
  console.log(`wrote ${file}`);
}
