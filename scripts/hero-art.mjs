export const SIZES = {
  // base: rows below the waterline. amp: rows of the tallest hill.
  // textRight and textBottom (px): keeps stars and tall hills away from the text.
  desktop: { cols: 141, rows: 66, px: 6, base: 11, amp: 33, sky: [128, 9, 5], clouds: [[103, 16]], heroPx: 4, boatPx: 5, boatDy: -36, textRight: 540, textBottom: 210, capCols: 91, cap: 15, nameRight: 612, nameBottom: 96 },
  phone: { cols: 77, rows: 118, px: 4, base: 13, amp: 30, sky: [69, 6, 4], clouds: [], heroPx: 3, boatPx: 4, boatDy: -29, textRight: 308, textBottom: 280, capCols: 77, cap: 30, nameRight: 308, nameBottom: 280 },
};
export const COLORS = {
  light: { sky: ['#74c7ee', '#93d5f1', '#b0e0f4', '#cbebf5', '#e4f4f2'], back: '#9fd0d6', grass: '#7cc957', grass2: '#4fa34a', soil: '#9a6a40', soil2: '#7d5230', snow: '#ffffff', sea: '#4fa3dc', sea2: '#1c5f9b', orb: '#ffd84a', orb2: '#ffeb99', cloud: '#ffffff', star: null, pole: '#14233f', legs: '#1c2b57' },
  dark: { sky: ['#131842', '#1b2153', '#262b66', '#363577', '#4a3f85'], back: '#2c2f6b', grass: '#4fa583', grass2: '#2f6d5a', soil: '#41345f', soil2: '#33284c', snow: '#dbe2ff', sea: '#2b4f95', sea2: '#152a5e', orb: '#f5f0d0', orb2: '#d9d3a8', cloud: null, star: '#ffffff', pole: '#ffffff', legs: '#8ea0ee' },
};
const SPRITES = {
  person: ['..hhhh..', '.hhhhhh.', '.hssssh.', '.hsksks.', '..ssss..', '.rbbbb..', 'rrbbbbs.', 'rrbbbb..', '..n..n..', '..n..n..'],
  boat: ['.....x.....', '.....xw....', '.....xww...', '.....xwww..', '.....xwwww.', '.....x.....', 'xxxxxxxxxxx', '.ooooooooo.', '..ooooooo..'],
  flag: ['rrrrx', 'rrrrx', '.rrrx', '....x', '....x', '....x'],
  cloud: ['...xxxx....', '.xxxxxxxx..', 'xxxxxxxxxxx'],
};

export function weekTotals({ from, counts }) {
  const offset = new Date(`${from}T00:00:00Z`).getUTCDay(); // weeks start on Sunday
  const weeks = Array(Math.ceil((offset + counts.length) / 7)).fill(0);
  counts.forEach((c, i) => { weeks[Math.floor((offset + i) / 7)] += c; });
  return weeks;
}

const rects = (grid, px) => {
  let out = '';
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      let e = x;
      while (e < row.length && row[e] === row[x]) e += 1;
      if (row[x]) out += `<rect x="${x * px}" y="${y * px}" width="${(e - x) * px}" height="${px}" fill="${row[x]}"/>`;
      x = e;
    }
  });
  return out;
};
const sprite = (rows, px, colors, x, y) =>
  `<g transform="translate(${x} ${y})">${rects(rows.map((r) => [...r].map((c) => colors[c] ?? null)), px)}</g>`;

export function heroArt(weeks, mode, size, overlay = '') {
  const t = COLORS[mode], s = SIZES[size], { cols, rows, px, base, amp } = s;
  const ground = rows - base; // first row below the waterline
  const n = weeks.length, max = Math.max(...weeks, 1);
  const weekOf = (x) => Math.floor((x * n) / cols);
  const firstCol = (w) => Math.ceil((w * cols) / n);
  const g = Array.from({ length: rows }, (_, y) => Array(cols).fill(t.sky[Math.min(4, Math.floor((y / ground) * 5))]));
  const put = (x, y, c) => { if (x >= 0 && x < cols && y >= 0 && y < rows) g[y][x] = c; };

  // Sky: five bands with a two-row dither at each join.
  for (let i = 1; i < 5; i += 1) {
    const y = Math.round((i * ground) / 5);
    for (let x = 0; x < cols; x += 1) {
      if (x % 2 === 0) put(x, y, t.sky[i - 1]);
      if (x % 4 === 1) put(x, y + 1, t.sky[i - 1]);
    }
  }
  const [ox, oy, r] = s.sky;
  if (t.star) {
    let seed = 5;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < cols * 0.45; i += 1) {
      const x = Math.floor(rnd() * cols), y = Math.floor(rnd() * (ground - 8));
      const underText = (x * px < s.textRight && y * px < s.textBottom) || (x * px < s.nameRight && y * px < s.nameBottom);
      if (!underText && Math.hypot(x - ox, y - oy) > r + 2) put(x, y, t.star);
    }
  }
  if (t.cloud) for (const [cx, cy] of s.clouds) SPRITES.cloud.forEach((row, y) => [...row].forEach((c, x) => { if (c === 'x') put(cx + x, cy + y, t.cloud); }));
  for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) {
    const d = Math.hypot(x, y);
    if (d > r + 0.3) continue;
    const crater = t.star && ((x === -2 && y === -1) || (x === 2 && y === 2) || (x === 1 && y === -2));
    put(ox + x, oy + y, crater || (!t.star && d > r - 1.6) ? t.orb2 : t.orb);
  }

  // Hills: one step per week. A week with no contributions is open water.
  const limit = (x) => (x < s.capCols ? s.cap : amp);
  const H = Array.from({ length: cols }, (_, x) => {
    const v = weeks[weekOf(x)];
    return v ? Math.min(limit(x), Math.max(1, Math.round(Math.sqrt(v / max) * amp))) : 0;
  });
  for (let x = 0; x < cols; x += 1) {
    const near = H.slice(Math.max(0, x - 7), x + 4), sum = near.reduce((a, b) => a + b, 0);
    if (!sum) continue;
    const h = Math.min(limit(x), Math.round((sum / near.length) * 0.95 + 3 * Math.sin(x / 5) + 1));
    for (let y = 1; y <= h; y += 1) put(x, ground - y, t.back);
  }
  for (let x = 0; x < cols; x += 1) {
    if (!H[x]) {
      for (let y = ground + 1; y < rows; y += 1) put(x, y, y === ground + 1 && x % 5 < 3 ? t.snow : y < ground + 3 ? t.sea : t.sea2);
      continue;
    }
    const top = ground - H[x], snowy = weeks[weekOf(x)] >= 0.6 * max;
    for (let y = top; y < rows; y += 1) {
      const d = y - top;
      let c = y >= ground + 3 || (x * 7 + y * 13) % 11 === 0 ? t.soil2 : t.soil;
      if (d < 3 || (d === 3 && x % 3 === 0)) c = t.grass2;
      if (d === 0) c = t.grass;
      if (snowy && d < 3) c = d === 2 && x % 2 ? t.grass : t.snow;
      put(x, y, c);
    }
  }

  // Flag: on the busiest week (the latest one if tied). Flies left, or right if there is no room on the left.
  const extra = [];
  if (weeks.some(Boolean)) {
    const peak = weeks.lastIndexOf(Math.max(...weeks)), fc = firstCol(peak);
    const flyRight = fc < 4;
    const flag = flyRight ? SPRITES.flag.map((r) => [...r].reverse().join('')) : SPRITES.flag;
    const fx = flyRight ? fc * px : fc * px - 4 * px;
    extra.push(sprite(flag, px, { r: '#e4572e', x: t.pole }, fx, (ground - H[fc]) * px - 6 * px));
    // Person: ten weeks before the flag, walking right. On water, move to the next week with land.
    // Leave out when peak is 0 so the person does not cover the flag at x 0.
    if (peak > 0) {
      let w = Math.max(0, peak - 10);
      while (!weeks[w]) w += 1;
      const c = firstCol(w), hp = s.heroPx;
      extra.push(sprite(SPRITES.person, hp, { h: '#2a1c18', s: '#f2c39a', k: '#14233f', b: '#e4572e', r: '#f2a413', n: t.legs }, Math.max(0, c * px - 2 * hp), (ground - H[c]) * px - 10 * hp));
    }
  }
  // Boat: centred in the longest run of empty weeks (the earliest if tied). Left out if the gap is too narrow.
  let best = [0, 0];
  for (let i = 0; i < n; i += 1) { let e = i; while (e < n && !weeks[e]) e += 1; if (e - i > best[1] - best[0]) best = [i, e]; i = e; }
  const x0 = firstCol(best[0]) * px, x1 = Math.min(cols, firstCol(best[1])) * px, bw = 11 * s.boatPx;
  if (x1 - x0 >= bw) extra.push(sprite(SPRITES.boat, s.boatPx, { x: mode === 'dark' ? '#a9764a' : '#6b4226', w: '#ffffff', o: '#e4572e' }, Math.round((x0 + x1 - bw) / 2), ground * px + s.boatDy));

  const w = cols * px, h = rows * px;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<g shape-rendering="crispEdges">${rects(g, px)}${extra.join('')}</g>`,
    overlay,
    '</svg>',
    '',
  ].join('\n');
}
