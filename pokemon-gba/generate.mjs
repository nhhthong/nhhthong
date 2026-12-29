// Draws a handheld console whose screen shows the Pokémon of the day as ASCII art.
// Data and sprites come from the PokeAPI repositories on GitHub; no token needed.
//
//   node generate.mjs <label> <outDir> [pokemonId]
import { inflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const CSV = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv';
const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
const TIME_ZONE = 'Asia/Ho_Chi_Minh'; // decides when "today" starts

const THEMES = {
  light: { shell: ['#444a53', '#1c1f24'], edge: '#0d0f12', shoulder: '#5b626c', recess: '#121417', button: ['#7b838e', '#565d67'], ink: '#d5dae0', glyph: '#f0f2f5' },
  dark: { shell: ['#ffffff', '#d3d9e0'], edge: '#a9b2bc', shoulder: '#b4bcc6', recess: '#aeb7c1', button: ['#8d96a1', '#69717c'], ink: '#59636e', glyph: '#eef1f4' },
};
const TYPE_COLORS = {
  normal: '#9fa19f', fighting: '#ff8000', flying: '#81b9ef', poison: '#a55bd6', ground: '#b5793c', rock: '#afa981',
  bug: '#91a119', ghost: '#8a5a8a', steel: '#60a1b8', fire: '#e8453c', water: '#2980ef', grass: '#3fa129',
  electric: '#e6b400', psychic: '#ef4179', ice: '#3dcef3', dragon: '#6a78e8', dark: '#6b5a58', fairy: '#ef70ef',
};

// Geometry (px): 144.5 x 82 mm console with a 3:2 screen
const W = 846, H = 486;
const SCREEN = { x: 218, y: 64, w: 410, h: 273 };
const ROWS = 40, MAX_COLS = 132, ROW_H = 5, COL_W = 2.5, ART_TOP = 32;
const RAMP = '.:-=+*oxO#%@';
const LOOP = 24;

const n2 = (v) => String(+v.toFixed(2));
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/** A shuffled Pokédex, one entry per day: random, but no repeats within a cycle. */
function pokemonOfTheDay(count) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
  const day = Math.floor(Date.parse(`${today}T00:00:00Z`) / 864e5);
  let s = Math.floor(day / count) + 1;
  const rnd = () => { // mulberry32
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const ids = Array.from({ length: count }, (_, i) => i + 1);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids[day % count];
}

/** Minimal PNG reader (all colour types, non-interlaced) returning RGBA. */
function decodePng(buf) {
  let palette, alpha, head;
  const idat = [];
  for (let p = 8; p < buf.length;) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), body = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') head = { w: body.readUInt32BE(0), h: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] };
    else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') alpha = body;
    else if (type === 'IDAT') idat.push(body);
    p += len + 12;
  }
  const { w, h, depth, color, interlace } = head;
  if (interlace) throw new Error('Interlaced PNG is not supported');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
  const bpp = Math.max(1, (channels * depth) >> 3), stride = Math.ceil((w * channels * depth) / 8);
  const raw = inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(w * h * 4);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const start = y * (stride + 1), filter = raw[start], line = Uint8Array.from(raw.subarray(start + 1, start + 1 + stride));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      if (filter === 1) line[i] += a;
      else if (filter === 2) line[i] += b;
      else if (filter === 3) line[i] += (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
    }
    const sample = (i) => depth === 8 ? line[i] : depth === 16 ? line[i * 2]
      : (line[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & ((1 << depth) - 1);
    const scale = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
    for (let x = 0; x < w; x++) {
      const v = Array.from({ length: channels }, (_, k) => sample(x * channels + k));
      let rgba;
      if (color === 3) rgba = [palette[v[0] * 3], palette[v[0] * 3 + 1], palette[v[0] * 3 + 2], alpha?.[v[0]] ?? 255];
      else {
        const rgb = color === 0 || color === 4 ? [v[0], v[0], v[0]].map((c) => c * scale) : v.slice(0, 3);
        const key = alpha && color === 0 ? v[0] === alpha.readUInt16BE(0)
          : alpha && color === 2 ? v.every((c, k) => c === alpha.readUInt16BE(k * 2)) : false;
        rgba = [...rgb, color === 4 ? v[1] : color === 6 ? v[3] : key ? 0 : 255];
      }
      out.set(rgba, (y * w + x) * 4);
    }
    prev = line;
  }
  return { w, h, data: out };
}

/** Samples the trimmed sprite into rows of { char, color } (null = background). */
function toAscii({ w, h, data }) {
  const solid = (x, y) => data[(y * w + x) * 4 + 3] > 127;
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y)) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) throw new Error('Sprite is empty');
  const sw = x1 - x0 + 1, sh = y1 - y0 + 1;
  // One character is half as wide as it is tall, hence the factor 2.
  const step = Math.max(sh / ROWS, (2 * sw) / MAX_COLS);
  const rows = Math.round(sh / step), cols = Math.round((2 * sw) / step);
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => {
    const x = Math.min(x1, x0 + Math.floor((c + 0.5) * step / 2)), y = Math.min(y1, y0 + Math.floor((r + 0.5) * step));
    if (!solid(x, y)) return null;
    const rgb = [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)];
    const light = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
    // Outlines are near black: lift them so they stay readable on the dark screen.
    const lifted = rgb.map((v) => Math.round(70 + v * (185 / 255)));
    const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
    return { char: RAMP[Math.min(RAMP.length - 1, Math.floor(light * RAMP.length))], color: hex(lifted), back: hex(rgb) };
  }));
}

function artMarkup(art) {
  const left = SCREEN.x + (SCREEN.w - art[0].length * COL_W) / 2;
  const top = SCREEN.y + ART_TOP + (ROWS - art.length) * ROW_H;
  return art.map((row, r) => {
    // Every glyph gets its own x, so the drawing does not depend on the viewer's font.
    // A dim block of the original colour behind the glyphs keeps faces readable.
    let runs = '', blocks = '', c = 0;
    const y = top + r * ROW_H;
    while (c < row.length) {
      const color = row[c]?.color;
      let text = '';
      const xs = [], from = c;
      for (; c < row.length && row[c]?.color === color; c++) if (color) { text += row[c].char; xs.push(n2(left + c * COL_W)); }
      if (color) blocks += `<path fill="${row[from].back}" d="M${n2(left + from * COL_W)} ${n2(y)}h${n2((c - from) * COL_W)}v${ROW_H}h${n2((from - c) * COL_W)}z"/>`;
      if (color) runs += `<tspan fill="${color}" x="${xs.join(' ')}">${text}</tspan>`;
    }
    return runs && `<g class="row" style="animation-delay:${n2(0.8 + r * 0.06)}s"><g opacity=".5" shape-rendering="crispEdges">${blocks}</g><text y="${n2(y + 0.85 * ROW_H)}">${runs}</text></g>`;
  }).join('\n');
}

function render(theme, label, mon) {
  // The body is symmetric: describe the left half once and mirror it.
  const half = [[235, 12, 212, 12, 200, 34, 158, 46], [112, 58, 66, 58, 48, 68], [28, 80, 24, 110, 20, 140], [12, 200, 6, 260, 6, 312], [6, 374, 40, 402, 92, 416], [150, 430, 190, 454, 246, 464], [300, 472, 360, 474, 423, 474]];
  const mirror = (p) => p.map((v, i) => (i % 2 ? v : W - v));
  const pts = half.flat();
  const rev = [];
  const m = mirror(pts);
  for (let i = m.length - 2; i >= 0; i -= 2) rev.push(m[i], m[i + 1]);
  const body = `M${pts.slice(0, 2)}C${pts.slice(2).join(' ')}C${rev.slice(2, -2).join(' ')} ${rev.slice(-2).join(' ')}z`.replace(/,/g, ' ');

  const { x, y, w, h } = SCREEN;
  const name = mon.name.toUpperCase();
  const message = `A wild ${name} appeared!`;
  const chips = [...mon.types].reverse().map((t, i) => {
    const cx = x + w - 12 - 62 * (i + 1) + 4;
    return `<rect x="${cx}" y="${y + 9}" width="58" height="15" rx="7.5" fill="${TYPE_COLORS[t] ?? '#888'}"/><text x="${cx + 29}" y="${y + 20}" text-anchor="middle" fill="#fff" font-size="9.5" font-weight="700">${t.toUpperCase()}</text>`;
  }).join('');
  const boxY = y + h - 34;
  const pill = (py, text) => `<g transform="rotate(14 110 ${py})"><rect x="72" y="${py - 9}" width="76" height="18" rx="9" fill="${theme.recess}"/><circle cx="139" cy="${py}" r="8" fill="url(#btn)"/></g><text x="96" y="${py + 25}" text-anchor="middle" font-size="9" font-weight="700" letter-spacing="1" fill="${theme.ink}">${text}</text>`;
  const button = (cx, cy, text, cls) => `<circle cx="${cx}" cy="${cy}" r="30" fill="${theme.recess}"/><g class="${cls}"><circle cx="${cx}" cy="${cy}" r="25.5" fill="url(#btn)"/><text x="${cx}" y="${cy + 7}" text-anchor="middle" font-size="20" font-weight="700" fill="${theme.glyph}">${text}</text></g>`;
  const shoulder = `<path d="M38 104C38 62 66 42 112 36L214 22V60L48 96z" fill="${theme.shoulder}" stroke="${theme.edge}"/>`;

  const css = `
text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"DejaVu Sans Mono",monospace}
.row{font-size:5.2px;font-weight:700;animation:row ${LOOP}s linear infinite backwards}
.bob{animation:bob 1.6s steps(2) infinite}
.type{animation:type ${LOOP}s steps(${message.length}) infinite}
.next{animation:blink 1s steps(2,jump-none) infinite}
.led{animation:led 2.4s ease-in-out infinite}
.press{animation:press ${LOOP}s linear infinite}
@keyframes row{0%{opacity:0}.8%,88%{opacity:1}89%,100%{opacity:0}}
@keyframes bob{50%{transform:translateY(2px)}}
@keyframes type{0%,14%{transform:translateX(0)}22%,100%{transform:translateX(${n2(message.length * 7.8 + 4)}px)}}
@keyframes blink{to{opacity:0}}
@keyframes led{50%{opacity:.45}}
@keyframes press{0%,85%,88%,100%{transform:none}86%,87%{transform:translateY(3px)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.type{display:none}}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Pokémon of the day: ${esc(mon.name)}, number ${mon.id}, drawn in ASCII on a handheld console">
<style>${css}</style>
<defs>
<linearGradient id="shell" x2="0" y2="1"><stop stop-color="${theme.shell[0]}"/><stop offset="1" stop-color="${theme.shell[1]}"/></linearGradient>
<linearGradient id="btn" x2="0" y2="1"><stop stop-color="${theme.button[0]}"/><stop offset="1" stop-color="${theme.button[1]}"/></linearGradient>
<linearGradient id="lcd" x2="0" y2="1"><stop stop-color="#16213a"/><stop offset="1" stop-color="#0b111f"/></linearGradient>
<pattern id="scan" width="4" height="3" patternUnits="userSpaceOnUse"><path d="M0 .5h4" stroke="#fff" stroke-opacity=".035"/></pattern>
<clipPath id="screen"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/></clipPath>
<clipPath id="msg"><rect x="${x + 18}" y="${boxY}" width="${w - 50}" height="28"/></clipPath>
</defs>
${shoulder}<g transform="translate(${W} 0) scale(-1 1)">${shoulder}</g>
<path d="${body}" fill="url(#shell)" stroke="${theme.edge}" stroke-width="1.5"/>
<path d="M212 40H634Q652 40 653 58L660 352Q660 392 624 402Q423 440 222 402Q186 392 186 352L193 58Q194 40 212 40z" fill="#15181d" stroke="#000" stroke-width="1.5"/>
<rect x="${x - 3}" y="${y - 3}" width="${w + 6}" height="${h + 6}" rx="5" fill="#000"/>
<text x="${W / 2}" y="382" text-anchor="middle" font-size="17" font-weight="700" letter-spacing="5" fill="#c9d1d9">${esc(label.toUpperCase())}</text>
<g clip-path="url(#screen)">
<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#lcd)"/>
<ellipse cx="${x + w / 2}" cy="${y + ART_TOP + ROWS * ROW_H}" rx="120" ry="9" fill="#2a3b60" opacity=".7"/>
<g class="bob">
${artMarkup(mon.art)}
</g>
<text x="${x + 12}" y="${y + 21}" font-size="12" font-weight="700" fill="#e6edf3"><tspan fill="#8b98b0">No.${String(mon.id).padStart(4, '0')}</tspan> ${esc(name)}</text>
${chips}
<rect x="${x + 7}" y="${boxY - 1}" width="${w - 14}" height="29" rx="4" fill="#f6f8fa" stroke="#5a6f9e" stroke-width="2.5"/>
<text x="${x + 18}" y="${boxY + 18}" font-size="13" font-weight="700" fill="#24292f" textLength="${n2(message.length * 7.8)}">${esc(message)}</text>
<g clip-path="url(#msg)"><rect class="type" x="${x + 18}" y="${boxY + 3}" width="${n2(message.length * 7.8 + 2)}" height="21" fill="#f6f8fa"/></g>
<path class="next" d="M${x + w - 26} ${boxY + 11}h9l-4.5 6z" fill="#d1383d"/>
<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#scan)"/>
</g>
<path d="M92 122h36a5 5 0 0 1 5 5v31h31a5 5 0 0 1 5 5v36a5 5 0 0 1-5 5h-31v31a5 5 0 0 1-5 5H92a5 5 0 0 1-5-5v-31H56a5 5 0 0 1-5-5v-36a5 5 0 0 1 5-5h31v-31a5 5 0 0 1 5-5z" fill="${theme.recess}"/>
<path d="M95 127h30a3 3 0 0 1 3 3v33h33a3 3 0 0 1 3 3v30a3 3 0 0 1-3 3h-33v33a3 3 0 0 1-3 3H95a3 3 0 0 1-3-3v-33H59a3 3 0 0 1-3-3v-30a3 3 0 0 1 3-3h33v-33a3 3 0 0 1 3-3z" fill="url(#btn)"/>
<circle cx="110" cy="181" r="9" fill="${theme.recess}" opacity=".45"/>
<path d="M110 134l6 9h-12zM110 228l6-9h-12zM63 181l9-6v12zM157 181l-9-6v12z" fill="${theme.recess}" opacity=".6"/>
${button(708, 204, 'B', '')}${button(774, 172, 'A', 'press')}
${pill(290, 'START')}${pill(342, 'SELECT')}
<circle class="led" cx="742" cy="108" r="5" fill="#3fdc5a"/><text x="742" y="127" text-anchor="middle" font-size="8" font-weight="700" letter-spacing="1" fill="${theme.ink}">POWER</text>
<path d="${[0, 1, 2, 3, 4, 5].map((i) => `M${694 + i * 2} ${302 + i * 14}l84 -18`).join('')}" stroke="${theme.recess}" stroke-width="6" stroke-linecap="round"/>
</svg>
`;
}

const [label, outDir = 'dist', forcedId] = process.argv.slice(2);
if (!label) {
  console.error('Usage: node generate.mjs <label> [outDir] [pokemonId]');
  process.exit(1);
}
const [names, monTypes, types] = (await Promise.all(['pokemon_species_names', 'pokemon_types', 'types'].map((f) => get(`${CSV}/${f}.csv`))))
  .map((b) => b.toString('utf8').trim().split('\n').slice(1).map((l) => l.split(',')));
const english = new Map(names.filter((r) => r[1] === '9').map((r) => [Number(r[0]), r[2]]));
const id = forcedId ? Number(forcedId) : pokemonOfTheDay(english.size);
if (!english.has(id)) throw new Error(`Unknown Pokémon id: ${forcedId}`);
const typeNames = new Map(types.map((r) => [r[0], r[1]]));
const mon = {
  id, name: english.get(id),
  types: monTypes.filter((r) => Number(r[0]) === id).sort((a, b) => a[2] - b[2]).map((r) => typeNames.get(r[1])),
  art: toAscii(decodePng(await get(`${SPRITES}/${id}.png`))),
};
await mkdir(outDir, { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) {
  const file = join(outDir, `pokemon-gba-${name}.svg`);
  await writeFile(file, render(theme, label, mon));
  console.log(`wrote ${file} (#${mon.id} ${mon.name})`);
}
