// Draws a handheld console whose screen shows the Pokémon of the day as ASCII art.
// Data and sprites come from the PokeAPI repositories on GitHub; no token needed.
//
//   node generate.mjs <label> <outDir> [pokemonId] [shell]
//
// The console outline is adapted from tierdom-app (MIT), see THIRD_PARTY.md.
import { inflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const CSV = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv';
const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork';
const TIME_ZONE = 'Asia/Ho_Chi_Minh'; // decides when "today" starts

// Shell colours: top/middle/bottom of the body, translucent rim, outline, button wells,
// buttons (light/dark side), printed text and the letters on the buttons.
const SHELLS = {
  arctic: { body: ['#ffffff', '#eceff3', '#c3cad3'], rim: ['#dfe5ec', '#a3adb9'], edge: '#8f99a5', well: '#b3bcc7', button: ['#a9b2bd', '#69727e'], ink: '#59636e', glyph: '#ffffff' },
  black: { body: ['#565d68', '#31363e', '#17191d'], rim: ['#8b949f', '#4a515b'], edge: '#08090b', well: '#0f1114', button: ['#8a929d', '#4c535d'], ink: '#ccd3da', glyph: '#ffffff' },
  indigo: { body: ['#8379dc', '#6156b8', '#3f3587'], rim: ['#dcd7fa', '#a59dd8'], edge: '#2c2463', well: '#352c74', button: ['#f1effb', '#b5aedb'], ink: '#e4e0fa', glyph: '#5a4fb0' },
  glacier: { body: ['#c4eafb', '#7cc3ea', '#3c8cc4'], rim: ['#eefaff', '#a5d8f2'], edge: '#235f8c', well: '#2f76a8', button: ['#ffffff', '#b9d9ea'], ink: '#0f3e60', glyph: '#2f76a8' },
  fuchsia: { body: ['#fb8fc0', '#e04c93', '#a32367'], rim: ['#ffdcec', '#f0a3c8'], edge: '#74154a', well: '#8a1d58', button: ['#fff4f9', '#efb7d2'], ink: '#ffe6f1', glyph: '#c5317b' },
  orange: { body: ['#ffc877', '#f79632', '#c4620b'], rim: ['#fff0d8', '#f7c88b'], edge: '#7f3d03', well: '#96500d', button: ['#fff8ee', '#eec99b'], ink: '#4f2700', glyph: '#b5590b' },
  red: { body: ['#ff8f86', '#dd3f3a', '#971d1f'], rim: ['#ffe0dc', '#f2a8a2'], edge: '#661012', well: '#7d1618', button: ['#fff5f4', '#efc0bc'], ink: '#ffe9e7', glyph: '#b92a2a' },
  yellow: { body: ['#ffee9c', '#f8cc33', '#cc930a'], rim: ['#fffbe3', '#f8e194'], edge: '#805a00', well: '#97700a', button: ['#fffdf3', '#eedb9f'], ink: '#4d3700', glyph: '#94690a' },
  green: { body: ['#b0e596', '#5fb54c', '#2c7a30'], rim: ['#ecfbe5', '#b0dea2'], edge: '#17501c', well: '#1f6026', button: ['#f8fff5', '#c4e2ba'], ink: '#f0fbec', glyph: '#2b7430' },
  blue: { body: ['#86b7ff', '#3a78e0', '#1c469c'], rim: ['#e0ecff', '#a3c3f5'], edge: '#102e6b', well: '#17397f', button: ['#f5f9ff', '#bcd0f0'], ink: '#e6efff', glyph: '#2a60c0' },
  sand: { body: ['#ecd9b4', '#c6a877', '#8e6f42'], rim: ['#fbf4e4', '#e0cba4'], edge: '#574122', well: '#6b512c', button: ['#fffaf0', '#e0cfae'], ink: '#3d2d14', glyph: '#7a5c31' },
  graphite: { body: ['#a0a8b4', '#6b7481', '#444b55'], rim: ['#d3d9e0', '#959eaa'], edge: '#b5bdc7', well: '#262b32', button: ['#3f464f', '#1d2126'], ink: '#f0f3f6', glyph: '#d5dbe2' },
};
// The shell follows the Pokémon's first type. A black console would disappear on
// GitHub's dark theme, so graphite takes its place there.
const TYPE_SHELLS = {
  normal: 'arctic', steel: 'arctic', dark: 'black', fire: 'orange', fighting: 'red', electric: 'yellow',
  grass: 'green', bug: 'green', water: 'blue', ice: 'glacier', flying: 'glacier', psychic: 'fuchsia', fairy: 'fuchsia',
  poison: 'indigo', ghost: 'indigo', dragon: 'indigo', ground: 'sand', rock: 'sand',
};
const THEMES = { light: (shell) => shell, dark: (shell) => (shell === 'black' ? 'graphite' : shell) };
const TYPE_COLORS = {
  normal: '#9fa19f', fighting: '#ff8000', flying: '#81b9ef', poison: '#a55bd6', ground: '#b5793c', rock: '#afa981',
  bug: '#91a119', ghost: '#8a5a8a', steel: '#60a1b8', fire: '#e8453c', water: '#2980ef', grass: '#3fa129',
  electric: '#e6b400', psychic: '#ef4179', ice: '#3dcef3', dragon: '#6a78e8', dark: '#6b5a58', fairy: '#ef70ef',
};

// Geometry (px): 144.5 x 82 mm console with a 3:2 screen
const W = 846, H = 486;
const SCREEN = { x: 192, y: 60, w: 462, h: 308 };
const ROWS = 60, MAX_COLS = 210, ROW_H = 4, COL_W = 2, ART_TOP = 31;
const RAMP = '.:-=+*oxO#%@', EDGES = '|/-\\';
const COLORS = 40; // palette size: fewer colours merge into longer runs and a smaller file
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

const luma = (c) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;

/** Median-cut palette; returns a function mapping a colour to its palette index. */
function quantize(colors) {
  const boxes = [colors];
  const spread = (box, k) => {
    let lo = 255, hi = 0;
    for (const c of box) { lo = Math.min(lo, c[k]); hi = Math.max(hi, c[k]); }
    return hi - lo;
  };
  while (boxes.length < COLORS) {
    let best = 0, at = -1, axis = 0;
    boxes.forEach((box, i) => [0, 1, 2].forEach((k) => {
      const score = spread(box, k) * Math.sqrt(box.length);
      if (score > best) { best = score; at = i; axis = k; }
    }));
    if (at < 0) break;
    const box = boxes[at].sort((a, b) => a[axis] - b[axis]), mid = box.length >> 1;
    boxes.splice(at, 1, box.slice(0, mid), box.slice(mid));
  }
  const palette = boxes.map((box) => [0, 1, 2].map((k) => Math.round(box.reduce((t, c) => t + c[k], 0) / box.length)));
  const nearest = (c) => {
    let best = Infinity, at = 0;
    palette.forEach((p, i) => {
      const d = (p[0] - c[0]) ** 2 * 0.3 + (p[1] - c[1]) ** 2 * 0.59 + (p[2] - c[2]) ** 2 * 0.11;
      if (d < best) { best = d; at = i; }
    });
    return at;
  };
  return { palette, nearest };
}

/** Turns the artwork into rows of { char, color } cells (null = background). */
function toAscii({ w, h, data }) {
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 127) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) throw new Error('Artwork is empty');
  const sw = x1 - x0 + 1, sh = y1 - y0 + 1;
  // One character is half as wide as it is tall, hence the factor 2.
  const step = Math.max(sh / ROWS, (2 * sw) / MAX_COLS);
  const rows = Math.round(sh / step), cols = Math.round((2 * sw) / step);

  // Average every source pixel under a cell.
  const average = (left, top, width, height) => {
    const sum = [0, 0, 0];
    let alpha = 0, n = 0;
    for (let y = Math.max(0, Math.floor(top)); y < Math.min(h, Math.max(top + height, Math.floor(top) + 1)); y++) {
      for (let x = Math.max(0, Math.floor(left)); x < Math.min(w, Math.max(left + width, Math.floor(left) + 1)); x++) {
        const i = (y * w + x) * 4, a = data[i + 3] / 255;
        for (let k = 0; k < 3; k++) sum[k] += data[i + k] * a;
        alpha += a; n++;
      }
    }
    return { rgb: sum.map((v) => v / (alpha || 1)), alpha: n ? alpha / n : 0 };
  };
  const cell = (r, c) => average(x0 + c * step / 2, y0 + r * step, step / 2, step);
  const grid = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => cell(r, c)));
  const at = (r, c) => (grid[r]?.[c]?.alpha > 0.45 ? grid[r][c] : null);

  // Unsharp mask plus a little saturation brings back what averaging softened.
  const sharp = grid.map((row, r) => row.map((_, c) => {
    const me = at(r, c);
    if (!me) return null;
    const near = [at(r - 1, c), at(r + 1, c), at(r, c - 2), at(r, c + 2)].filter(Boolean);
    const rgb = me.rgb.map((v, k) => {
      const blur = near.length ? near.reduce((t, p) => t + p.rgb[k], 0) / near.length : v;
      return v + (v - blur) * 0.7;
    });
    const grey = luma(rgb) * 255;
    return rgb.map((v) => Math.max(0, Math.min(255, Math.round(grey + (v - grey) * 1.15))));
  }));

  // Luminance of neighbouring cells, used to find the direction of outlines.
  const tone = (r, c) => { const p = at(r, c); return p ? luma(p.rgb) : -0.25; };
  const edge = (r, c) => {
    const gx = (tone(r - 1, c + 1) + 2 * tone(r, c + 1) + tone(r + 1, c + 1) - tone(r - 1, c - 1) - 2 * tone(r, c - 1) - tone(r + 1, c - 1)) * 2;
    const gy = tone(r + 1, c - 1) + 2 * tone(r + 1, c) + tone(r + 1, c + 1) - tone(r - 1, c - 1) - 2 * tone(r - 1, c) - tone(r - 1, c + 1);
    if (Math.hypot(gx, gy) < 1.7) return '';
    // 0 = vertical stroke, then /, -, \\ every 45 degrees.
    const turn = Math.round(Math.atan2(gy, gx) / (Math.PI / 4));
    return EDGES[((turn % 4) + 4) % 4];
  };
  const { palette, nearest } = quantize(sharp.flat().filter(Boolean));
  return {
    palette,
    cells: sharp.map((row, r) => row.map((rgb, c) => rgb && {
      color: nearest(rgb),
      char: edge(r, c) || RAMP[Math.min(RAMP.length - 1, Math.floor(luma(rgb) * RAMP.length))],
    })),
  };
}

const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

/** Palette as CSS: `.cN` fills blocks; glyphs use a lighter tone so they stand out. */
const paletteCss = (palette) => palette.map((c, i) =>
  `.c${i}{fill:${hex(c)}}.g${i}{fill:${hex(c.map((v) => Math.round(76 + v * (179 / 255))))}}`).join('');

function artMarkup({ cells }) {
  // Drawn on a 10 x 20 unit grid and scaled down: short integer coordinates, and
  // every glyph has its own x, so the drawing does not depend on the viewer's font.
  const left = SCREEN.x + (SCREEN.w - cells[0].length * COL_W) / 2;
  const top = SCREEN.y + ART_TOP + (ROWS - cells.length) * ROW_H;
  const lines = cells.map((row, r) => {
    let glyphs = '', blocks = '', c = 0;
    while (c < row.length) {
      const color = row[c]?.color, from = c;
      let text = '';
      const xs = [];
      for (; c < row.length && row[c]?.color === color; c++) if (row[c]) { text += row[c].char; xs.push(c * 10); }
      if (!text) continue;
      blocks += `<path class="c${color}" d="M${from * 10} ${r * 20}h${(c - from) * 10}v20H${from * 10}z"/>`;
      glyphs += `<tspan class="g${color}" x="${xs.join(' ')}">${text}</tspan>`;
    }
    return glyphs && `<g class="row" style="animation-delay:${n2(0.8 + r * 0.04)}s"><g opacity=".82" shape-rendering="crispEdges">${blocks}</g><text y="${r * 20 + 16}">${glyphs}</text></g>`;
  });
  return `<g transform="translate(${n2(left)} ${n2(top)}) scale(${COL_W / 10})">\n${lines.join('\n')}\n</g>`;
}

/** Everything around the screen: body, bezel, buttons and speaker. */
function consoleMarkup(shell, label) {
  // The outline is symmetric: describe the left half once and mirror it around x = 101.5.
  const half = [101.5, 0.5, 90, 0.5, 70, 0.5, 55.4, 0.5, 50.9, 0.5, 49.9, 1, 47.4, 2, 44.9, 3.5, 38.9, 7, 33.9, 8.5, 26.9, 10.6, 18.9, 12.5, 16.4, 13, 13.9, 13.5, 12.6, 13.5, 10.9, 14.5, 9.2, 15.9, 8.7, 16.8, 8.4, 18.5, 6.9, 30.5, 5.8, 37.4, 3.9, 51.5, 3.1, 57, 1.9, 78, 2.9, 83, 3.8, 87.5, 4.4, 89, 6.4, 91.5, 9.4, 94.5, 11.4, 96.1, 14.9, 97.5, 22.2, 99, 28.9, 100.5, 33.9, 102, 38.4, 103, 43.9, 105.3, 47.4, 107, 53, 110, 77.9, 113.5, 101.5, 113.5];
  const back = [];
  for (let i = half.length - 4; i >= 0; i -= 2) back.push(n2(203 - half[i]), half[i + 1]);
  const body = `M101.5 .5C${half.slice(2).join(' ')} ${back.join(' ')}z`;
  const rim = '<path d="M46 3C34.9 4.5 18.3 6.6 16.4 7 13.9 7.5 12.2 8.8 10.4 10.5 8.1 12.8 6.7 14.9 6.9 17.5L5.4 23.5C3.9 35 3 43 2.4 48.5 .9 62 -.1 70 .9 84 .9 85.5 6.4 95.5 10.4 97.500L20 98 46 20z" fill="url(#rim)" stroke="url(#edge)" stroke-width=".35"/>';
  const place = 'translate(1.8 6) scale(4.15)';

  const button = (cx, cy, text, cls) => `<circle cx="${cx}" cy="${cy}" r="28" fill="${shell.well}"/><circle cx="${cx}" cy="${cy + 1.5}" r="28" fill="none" stroke="#fff" stroke-opacity=".28"/>
<g class="${cls}"><circle cx="${cx}" cy="${cy + 2.5}" r="23.5" fill="#000" opacity=".3"/><circle cx="${cx}" cy="${cy}" r="23.5" fill="url(#btn)"/><circle cx="${cx}" cy="${cy}" r="18.5" fill="url(#dish)"/><circle cx="${cx}" cy="${cy}" r="22.7" fill="none" stroke="#fff" stroke-opacity=".4"/>
<text x="${cx}" y="${cy + 6.5}" text-anchor="middle" font-size="19" font-weight="700" fill="${shell.glyph}">${text}</text></g>`;
  const pill = (py, text) => `<g transform="rotate(14 95 ${py})"><rect x="56" y="${py - 9.5}" width="80" height="19" rx="9.5" fill="${shell.well}"/><text x="87" y="${py + 3.2}" text-anchor="middle" font-size="9" font-weight="700" letter-spacing="1" fill="#fff" fill-opacity=".85">${text}</text><circle cx="126" cy="${py + 1}" r="7.8" fill="#000" opacity=".3"/><circle cx="126" cy="${py}" r="7.8" fill="url(#btn)"/><circle cx="126" cy="${py}" r="7.2" fill="none" stroke="#fff" stroke-opacity=".4"/></g>`;
  const cross = (r, a, k) => `M${-a + k} ${-r}H${a - k}Q${a} ${-r} ${a} ${-r + k}V${-a}H${r - k}Q${r} ${-a} ${r} ${-a + k}V${a - k}Q${r} ${a} ${r - k} ${a}H${a}V${r - k}Q${a} ${r} ${a - k} ${r}H${-a + k}Q${-a} ${r} ${-a} ${r - k}V${a}H${-r + k}Q${-r} ${a} ${-r} ${a - k}V${-a + k}Q${-r} ${-a} ${-r + k} ${-a}H${-a}V${-r + k}Q${-a} ${-r} ${-a + k} ${-r}z`;
  const slots = [0, 1, 2, 3, 4].map((i) => `M${712 + i * 2} ${304 + i * 17}l84 -21`).join('');
  const bezel = 'M188 38H658Q677 38 678 57L684 374Q684 412 648 421Q423 455 198 421Q162 412 162 374L168 57Q169 38 188 38z';

  const stops = (list) => list.map((c, i) => `<stop offset="${n2(i / (list.length - 1))}" stop-color="${c}"/>`).join('');
  const defs = `<linearGradient id="shell" x2="0" y2="1">${stops(shell.body)}</linearGradient>
<linearGradient id="rim" x2="0" y2="1">${stops(shell.rim)}</linearGradient>
<linearGradient id="edge" x2="0" y2="1"><stop stop-color="${shell.edge}" stop-opacity=".55"/><stop offset="1" stop-color="${shell.edge}"/></linearGradient>
<linearGradient id="btn" x1="0" y1="0" x2=".35" y2="1">${stops(shell.button)}</linearGradient>
<linearGradient id="dish" x1=".35" y1="1" x2="0" y2="0"><stop stop-color="${shell.button[0]}" stop-opacity=".85"/><stop offset="1" stop-color="${shell.button[1]}" stop-opacity=".55"/></linearGradient>
<linearGradient id="shine" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".75"/><stop offset=".25" stop-color="#fff" stop-opacity=".12"/><stop offset=".7" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient>
<radialGradient id="grip" cx=".5" cy=".3" r=".75"><stop stop-color="#fff" stop-opacity=".3"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<linearGradient id="glass" x2="1" y2="1"><stop stop-color="#30353d"/><stop offset=".45" stop-color="#14171b"/><stop offset="1" stop-color="#07080a"/></linearGradient>
<linearGradient id="lens" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient>
<clipPath id="lensclip"><path d="${bezel}"/></clipPath>
<clipPath id="bodyclip"><path d="${body}"/></clipPath>`;

  const frame = `<g transform="${place}">${rim}<g transform="translate(203 0) scale(-1 1)">${rim}</g>
<path d="${body}" fill="url(#shell)" stroke="url(#edge)" stroke-width=".4"/>
<g clip-path="url(#bodyclip)"><ellipse cx="22" cy="42" rx="26" ry="38" fill="url(#grip)"/><ellipse cx="181" cy="42" rx="26" ry="38" fill="url(#grip)"/>
<path d="${body}" fill="none" stroke="url(#shine)" stroke-width="2.2"/></g></g>
<path d="${bezel}" fill="${shell.edge}" opacity=".35" transform="translate(0 2.5)"/>
<path d="${bezel}" fill="url(#glass)" stroke="#000" stroke-width="1.5"/>
<g clip-path="url(#lensclip)"><path d="M150 30H330L150 330zM372 30H410L170 440H132z" fill="#fff" opacity=".045"/><path d="${bezel}" fill="none" stroke="url(#lens)" stroke-width="3.5"/></g>
<text x="${W / 2}" y="409" text-anchor="middle" font-size="17" font-weight="700" letter-spacing="5" fill="#d5dbe2">${esc(label.toUpperCase())}</text>`;

  const controls = `<g transform="translate(97 186)"><path d="${cross(54, 21, 6)}" fill="${shell.well}"/><path d="${cross(54, 21, 6)}" fill="none" stroke="#fff" stroke-opacity=".28" transform="translate(0 1.5)"/>
<path d="${cross(48.5, 15.5, 4)}" fill="#000" opacity=".3" transform="translate(0 2.5)"/><path d="${cross(48.5, 15.5, 4)}" fill="url(#btn)"/><path d="${cross(47.7, 14.7, 3.5)}" fill="none" stroke="#fff" stroke-opacity=".4"/>
<circle r="9" fill="url(#dish)"/><path d="M0 -41l6 9h-12zM0 41l6-9h-12zM-41 0l9-6v12zM41 0l-9-6v12z" fill="${shell.glyph}" opacity=".75"/></g>
${button(724, 210, 'B', '')}${button(787, 176, 'A', 'press')}
${pill(296, 'START')}${pill(340, 'SELECT')}
<circle cx="752" cy="100" r="6.5" fill="${shell.well}"/><circle class="led" cx="752" cy="100" r="4.5" fill="#3fdc5a"/><text x="752" y="120" text-anchor="middle" font-size="8" font-weight="700" letter-spacing="1" fill="${shell.ink}">POWER</text>
<path d="${slots}" stroke="#fff" stroke-opacity=".3" stroke-width="6.5" stroke-linecap="round" transform="translate(0 1.5)"/><path d="${slots}" stroke="${shell.well}" stroke-width="6.5" stroke-linecap="round"/>`;
  return { defs, frame, controls };
}

function render(shell, label, mon) {
  const { defs, frame, controls } = consoleMarkup(shell, label);
  const { x, y, w, h } = SCREEN;
  const name = mon.name.toUpperCase();
  const message = `A wild ${name} appeared!`;
  const chips = [...mon.types].reverse().map((t, i) => {
    const cx = x + w - 12 - 62 * (i + 1) + 4;
    return `<rect x="${cx}" y="${y + 9}" width="58" height="15" rx="7.5" fill="${TYPE_COLORS[t] ?? '#888'}"/><text x="${cx + 29}" y="${y + 20}" text-anchor="middle" fill="#fff" font-size="9.5" font-weight="700">${t.toUpperCase()}</text>`;
  }).join('');
  const boxY = y + h - 34;

  const css = `
text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"DejaVu Sans Mono",monospace}
.row{font-size:19px;font-weight:700;animation:row ${LOOP}s linear infinite backwards}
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
<style>${css}
${paletteCss(mon.art.palette)}</style>
<defs>
${defs}
<linearGradient id="lcd" x2="0" y2="1"><stop stop-color="#16213a"/><stop offset="1" stop-color="#0b111f"/></linearGradient>
<pattern id="scan" width="4" height="3" patternUnits="userSpaceOnUse"><path d="M0 .5h4" stroke="#fff" stroke-opacity=".035"/></pattern>
<clipPath id="screen"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/></clipPath>
<clipPath id="msg"><rect x="${x + 18}" y="${boxY}" width="${w - 50}" height="28"/></clipPath>
</defs>
${frame}
<rect x="${x - 3}" y="${y - 3}" width="${w + 6}" height="${h + 6}" rx="5" fill="#000"/>
<g clip-path="url(#screen)">
<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#lcd)"/>
<ellipse cx="${x + w / 2}" cy="${y + ART_TOP + ROWS * ROW_H}" rx="140" ry="9" fill="#2a3b60" opacity=".7"/>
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
${controls}
</svg>
`;
}

const [label, outDir = 'dist', forcedId, forcedShell] = process.argv.slice(2);
if (!label) {
  console.error('Usage: node generate.mjs <label> [outDir] [pokemonId] [shell]');
  process.exit(1);
}
const [names, monTypes, types] = (await Promise.all(['pokemon_species_names', 'pokemon_types', 'types'].map((f) => get(`${CSV}/${f}.csv`))))
  .map((b) => b.toString('utf8').trim().split('\n').slice(1).map((l) => l.split(',')));
const english = new Map(names.filter((r) => r[1] === '9').map((r) => [Number(r[0]), r[2]]));
if (forcedShell && !SHELLS[forcedShell]) throw new Error(`Unknown shell: ${forcedShell}. Use one of: ${Object.keys(SHELLS).join(', ')}`);
const id = forcedId ? Number(forcedId) : pokemonOfTheDay(english.size);
if (!english.has(id)) throw new Error(`Unknown Pokémon id: ${forcedId}`);
const typeNames = new Map(types.map((r) => [r[0], r[1]]));
const mon = {
  id, name: english.get(id),
  types: monTypes.filter((r) => Number(r[0]) === id).sort((a, b) => a[2] - b[2]).map((r) => typeNames.get(r[1])),
  art: toAscii(decodePng(await get(`${SPRITES}/${id}.png`))),
};
await mkdir(outDir, { recursive: true });
const shell = TYPE_SHELLS[mon.types[0]] ?? 'arctic';
for (const [name, pick] of Object.entries(THEMES)) {
  const file = join(outDir, `pokemon-gba-${name}.svg`);
  await writeFile(file, render(SHELLS[forcedShell ?? pick(shell)], label, mon));
  console.log(`wrote ${file} (#${mon.id} ${mon.name}, ${forcedShell ?? pick(shell)})`);
}
