// Renders a GitHub contribution calendar as an animated SVG: a sleepy cat lies
// under the grid, and with every yawn the contribution blocks slide into its mouth.
//
//   GITHUB_TOKEN=... node generate.mjs <login> <outDir>
//   node generate.mjs --demo <outDir>      (random data, no network)
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const THEMES = {
  light: {
    levels: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'], cellStroke: '#1b1f230f',
    title: '#1f2328', text: '#59636e', floor: '#d1d9e0',
    fur: '#24292f', shade: '#4b535d', line: '#f6f8fa', pink: '#f39aa8', mouth: '#8c2f45', fang: '#ffffff',
  },
  dark: {
    levels: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'], cellStroke: '#ffffff0d',
    title: '#f0f6fc', text: '#9198a1', floor: '#30363d',
    fur: '#f0f6fc', shade: '#c3ccd6', line: '#30363d', pink: '#f5a3b0', mouth: '#7d2a40', fang: '#ffffff',
  },
};

// Geometry (px)
const CELL = 12, PITCH = 16, PAD = 8, GRID_TOP = 34;
const FLOOR = GRID_TOP + 7 * PITCH + 92;
const CAT_X = 26;                                  // left edge of the cat's body
const MOUTH = { x: CAT_X + 185, y: FLOOR - 29 };   // where blocks disappear
const LIP = CAT_X + 243;                           // where blocks leave the floor
// Timing (s)
const YAWNS = 4, NAP = 1.8, OPEN = 0.9, CLOSE = 0.6, FALL = 0.5, HOP = 0.4;
const EATING = 22, MIN_SPEED = 95, OUTRO = 3.5, RESPAWN = 0.8, EPS = 0.004;

const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const n2 = (v) => String(+v.toFixed(2));

async function fetchDays(login, token) {
  const query = `query($login:String!){user(login:$login){contributionsCollection{
    contributionCalendar{weeks{contributionDays{weekday contributionCount contributionLevel}}}}}}`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'contribution-cat' },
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

/** Splits the blocks over a few yawns and times each one back from its bite. */
function schedule(days) {
  // Nearest column first, bottom cell first, so nothing falls through a neighbour.
  const food = days.filter((d) => d.level).sort((a, b) => a.col - b.col || b.row - a.row);
  const interval = Math.min(0.42, EATING / Math.max(1, food.length));
  const speed = Math.max(MIN_SPEED, (CELL + 2) / interval);
  const yawnCount = Math.max(1, Math.min(YAWNS, food.length));
  const perYawn = Math.max(1, Math.ceil(food.length / yawnCount));
  const yawns = [], blocks = [];
  let t = 0;
  for (let i = 0; i < yawnCount; i++) {
    const batch = food.slice(i * perYawn, (i + 1) * perYawn);
    if (i && !batch.length) break;
    const open = t + NAP + OPEN;
    const close = open + Math.max(1.2, batch.length * interval);
    batch.forEach((d, k) => {
      const x = PAD + d.col * PITCH + CELL / 2;
      const landX = Math.max(x, LIP + 16); // cells above the cat drift to its front
      const bite = open + k * interval + 0.15;
      const lip = bite - HOP;
      const land = lip - (landX - LIP) / speed;
      blocks.push({ ...d, x, y: GRID_TOP + d.row * PITCH + CELL / 2, landX, land, lip, bite });
    });
    yawns.push({ start: t + NAP, open, close, end: close + CLOSE });
    t = close + CLOSE;
  }
  // Far blocks may have to leave before the first nap: shift everything if so.
  const shift = Math.max(0, 0.6 - Math.min(...blocks.map((b) => b.land - FALL), 0.6));
  for (const b of blocks) for (const k of ['land', 'lip', 'bite']) b[k] += shift;
  for (const y of yawns) for (const k of ['start', 'open', 'close', 'end']) y[k] += shift;
  return { yawns, blocks, total: t + shift + OUTRO };
}

// Drawn with (0, 0) at the left end of the body, on the floor.
function catMarkup(theme) {
  const line = (d, w = 1.8, color = theme.line) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const zzz = [0, 1, 2].map((i) => `<text class="z" style="animation-delay:${n2(-i * 1.1)}s" font-size="${11 + i * 2}">z</text>`).join('');
  return `
<g transform="translate(14 -8)"><g class="tail">${line('M0 0C-16 4 -26 -4 -20 -16C-17 -22 -10 -21 -9 -16', 9, theme.fur)}</g></g>
<g transform="translate(90 0)"><g class="belly"><g class="breath">
<path transform="translate(-90 0)" d="M20 0C2 0 -2 -18 8 -32C20 -50 54 -53 92 -50C128 -48 160 -46 176 -30L186 0z" fill="${theme.fur}"/>
<g transform="translate(-90 0)">${line('M58 -50.5q-3 7 -1 13M74 -51q-3 8 -1 16M90 -50.5q-3 7 -1 13', 3, theme.shade)}${line('M18 -24C30 -36 52 -30 54 -13', 2, theme.shade)}</g>
</g></g></g>
<rect x="26" y="-10" width="42" height="10" rx="5" fill="${theme.fur}" stroke="${theme.shade}" stroke-width="1"/>
<rect x="150" y="-11" width="76" height="11" rx="5.5" fill="${theme.fur}" stroke="${theme.shade}" stroke-width="1"/>
${line('M218 -7.5v4M213 -7.5v4', 1.2, theme.shade)}
<g transform="translate(180 -12)"><g class="head"><g transform="translate(-180 12)">
<g transform="translate(163 -56)"><g class="ear"><path d="M-13 9L-9 -14Q-7 -17 -4 -14L11 1z" fill="${theme.fur}"/><path d="M-8.5 2L-6.5 -9L2 -0.5z" fill="${theme.pink}"/></g></g>
<path d="M186 -55L201 -70Q204 -72 205 -69L210 -46z" fill="${theme.fur}"/><path d="M193 -57L201.500 -64.500L204.500 -53z" fill="${theme.pink}"/>
<ellipse cx="181" cy="-36" rx="33" ry="26" fill="${theme.fur}"/>
${line('M177 -61v6M183 -61.500v7M189 -61v6', 2.4, theme.shade)}
<g class="asleep">${line('M163 -41q5 5 10 0M192 -41q5 5 10 0')}${line('M179 -29.500q3 4 6 0q3 4 6 0', 1.5)}</g>
<g class="yawn">${line('M164 -46l8 4l-8 3M203 -46l-8 4l8 3')}</g>
<g transform="translate(185 -34)"><g class="mouth"><g class="chew">
<ellipse cy="8" rx="11" ry="12" fill="${theme.mouth}"/><ellipse cy="14.500" rx="7" ry="5" fill="${theme.pink}"/>
<path d="M-7 -.5l2 5l2.500 -6zM7 -.5l-2 5l-2.500 -6z" fill="${theme.fang}"/></g></g></g>
<path d="M181.500 -37h7l-3.500 3.800z" fill="${theme.pink}" stroke="${theme.pink}" stroke-linejoin="round"/>
${line('M160 -32l-13 -2M160 -28l-12 2M207 -32l13 -2M207 -28l12 2', 1, theme.shade)}
</g></g></g>
<g transform="translate(214 -62)"><g class="asleep">${zzz}</g></g>`;
}

function render(days, theme) {
  const cols = Math.max(...days.map((d) => d.col)) + 1;
  const width = cols * PITCH - (PITCH - CELL) + 2 * PAD;
  const height = FLOOR + 10;
  const { yawns, blocks, total } = schedule(days);
  const pct = (t) => `${+((t / total) * 100).toFixed(4)}%`;
  const at = (x, y, rest = '') => `transform:translate(${n2(x)}px,${n2(y)}px)${rest}`;
  const sum = days.reduce((s, d) => s + d.count, 0);
  const title = `${sum.toLocaleString('en-US')} contribution${sum === 1 ? '' : 's'} in the last year`;

  // Same open/close rhythm for every part of the face.
  const rhythm = (name, asleep, yawning) => `@keyframes ${name}{0%{${asleep}}${yawns.map((y) =>
    `${pct(y.start)}{${asleep}}${pct(y.open)},${pct(y.close)}{${yawning}}${pct(y.end)}{${asleep}}`).join('')}100%{${asleep}}}`;
  const back = total - RESPAWN - 1;

  const css = [`
.a,.asleep,.yawn,.mouth,.head,.belly{animation:${n2(total)}s linear infinite}
text{font:11px -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;fill:${theme.text}}
.title{font-size:15px;font-weight:600;fill:${theme.title}}
.asleep{animation-name:asleep}.yawn{opacity:0;animation-name:yawn}
.mouth{transform:scale(0);animation-name:mouth;animation-timing-function:ease-in-out}
.head{animation-name:head;animation-timing-function:ease-in-out}
.belly{animation-name:belly}
.chew{animation:chew .84s ease-in-out infinite}
.breath{animation:breath 3.6s ease-in-out infinite}
.tail{animation:tail 5s ease-in-out infinite}
.ear{animation:ear 6s ease-in-out infinite}
.z{font-weight:600;opacity:0;animation:z 3.3s linear infinite}
${rhythm('asleep', 'opacity:1', 'opacity:0')}
${rhythm('yawn', 'opacity:0', 'opacity:1')}
${rhythm('mouth', 'transform:scale(0)', 'transform:scale(1)')}
${rhythm('head', 'transform:none', 'transform:translateY(-5px) rotate(-5deg)')}
@keyframes belly{0%,${pct(yawns[0].open)}{transform:none}${pct(yawns.at(-1).close)},${pct(back)}{transform:${blocks.length ? 'scale(1.02,1.16)' : 'none'}}100%{transform:none}}
@keyframes chew{50%{transform:scale(.94,.84)}}
@keyframes breath{50%{transform:scaleY(1.04)}}
@keyframes tail{50%{transform:rotate(16deg)}}
@keyframes ear{0%,88%,96%,100%{transform:none}92%{transform:rotate(-12deg)}}
@keyframes z{0%{opacity:0;transform:none}20%{opacity:1}100%{opacity:0;transform:translate(26px,-24px)}}`];

  const floorY = FLOOR - CELL / 2;
  const food = blocks.map((b) => {
    const id = `b${b.col}-${b.row}`;
    const home = at(b.x, b.y);
    const reappear = back + b.col / cols;
    css.push(`#${id}{animation-name:${id}}@keyframes ${id}{0%{${home}}` +
      `${pct(b.land - FALL)}{${home};animation-timing-function:ease-in}` +
      `${pct(b.land)}{${at(b.landX, floorY)}}` +
      `${pct(b.lip)}{${at(LIP, floorY)};animation-timing-function:ease-out}` +
      `${pct(b.lip + HOP * 0.55)}{${at((LIP + MOUTH.x) / 2 + 2, MOUTH.y - 8, ' rotate(-60deg) scale(.85)')};animation-timing-function:ease-in}` +
      `${pct(b.bite)}{${at(MOUTH.x, MOUTH.y, ' rotate(-120deg) scale(.35)')};opacity:1}` +
      `${pct(b.bite + EPS)},${pct(reappear)}{${at(b.x, b.y, ' scale(.2)')};opacity:0}` +
      `${pct(reappear + RESPAWN)},100%{${home};opacity:1}}`);
    return `<use id="${id}" class="a" href="#c" fill="${theme.levels[b.level]}" transform="translate(${b.x} ${b.y})"/>`;
  }).join('');
  css.push('@media (prefers-reduced-motion:reduce){*{animation:none!important}}');

  const ground = days.map((d) =>
    `<use href="#c" x="${PAD + d.col * PITCH + CELL / 2}" y="${GRID_TOP + d.row * PITCH + CELL / 2}"/>`).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${title}">
<style>${css.join('\n')}</style>
<defs><rect id="c" x="${-CELL / 2}" y="${-CELL / 2}" width="${CELL}" height="${CELL}" rx="2" stroke="${theme.cellStroke}"/></defs>
<text class="title" x="${PAD}" y="18">${title}</text>
<g fill="${theme.levels[0]}">${ground}</g>
<path d="M${PAD} ${FLOOR + 0.75}H${width - PAD}" stroke="${theme.floor}" stroke-width="1.5" stroke-linecap="round"/>
<g transform="translate(${CAT_X} ${FLOOR})">${catMarkup(theme)}</g>
${food}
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
  const file = join(outDir, `contribution-cat-${name}.svg`);
  await writeFile(file, render(days, theme));
  console.log(`wrote ${file}`);
}
