import { deflateSync, inflateSync } from 'node:zlib';

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data = Buffer.alloc(0)) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length);
  header.write(type, 4, 'ascii');
  const body = Buffer.concat([header, data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body.subarray(4)));
  return Buffer.concat([body, checksum]);
}

function encodePng(size, pixels) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = size * 4 + 1;
  const rows = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) pixels.copy(rows, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND')]);
}

function paeth(left, up, upperLeft) {
  const estimate = left + up - upperLeft;
  const a = Math.abs(estimate - left);
  const b = Math.abs(estimate - up);
  const c = Math.abs(estimate - upperLeft);
  if (a <= b && a <= c) return left;
  return b <= c ? up : upperLeft;
}

function restoreScanlines(rows, stride) {
  for (let row = 0; row < rows.length; row += stride) {
    const filter = rows[row];
    if (filter > 4) throw new Error('Invalid PNG row filter');
    if (filter === 0) continue;
    for (let column = 1; column < stride; column++) {
      const i = row + column;
      const left = column > 4 ? rows[i - 4] : 0;
      const up = row > 0 ? rows[i - stride] : 0;
      const upperLeft = row > 0 && column > 4 ? rows[i - stride - 4] : 0;
      let predictor;
      switch (filter) {
        case 1: predictor = left; break;
        case 2: predictor = up; break;
        case 3: predictor = Math.floor((left + up) / 2); break;
        case 4: predictor = paeth(left, up, upperLeft); break;
      }
      rows[i] = (rows[i] + predictor) & 255;
    }
  }
}

export function inspectPng(bytes, { texture = false } = {}) {
  if (!Buffer.isBuffer(bytes) || !bytes.subarray(0, 8).equals(signature)) throw new Error('Invalid PNG signature');
  const image = {};
  const compressed = [];
  let ended = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (end > bytes.length || crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) {
      throw new Error('Invalid PNG chunk bounds or CRC');
    }
    if (offset === 8 && type !== 'IHDR') throw new Error('Missing PNG IHDR');
    const data = bytes.subarray(offset + 8, end - 4);
    if (type === 'IHDR') {
      if (length !== 13 || offset !== 8) throw new Error('Invalid PNG IHDR');
      image.width = data.readUInt32BE();
      image.height = data.readUInt32BE(4);
      image.bitDepth = data[8];
      image.colorType = data[9];
      image.interlaced = data[12] !== 0;
      if (!image.width || !image.height || data[10] !== 0 || data[11] !== 0 || data[12] > 1) {
        throw new Error('Invalid PNG dimensions or header');
      }
    }
    if (type === 'IDAT') compressed.push(data);
    if (type === 'IEND') {
      ended = length === 0 && end === bytes.length;
      break;
    }
    offset = end;
  }
  if (!ended || !compressed.some((data) => data.length > 0)) throw new Error('Incomplete PNG');
  if (texture) {
    if (![64, 128].includes(image.width) || image.width !== image.height ||
        image.colorType !== 6 || image.bitDepth !== 8 || image.interlaced) {
      throw new Error('Texture must be a square 64/128 px 8-bit RGBA PNG');
    }
    const stride = image.width * 4 + 1;
    const size = image.height * stride;
    const rows = inflateSync(Buffer.concat(compressed), { maxOutputLength: size });
    if (rows.length !== size) throw new Error('Invalid PNG row size');
    restoreScanlines(rows, stride);
    let opaque = false;
    let distinct = false;
    for (let y = 0; y < image.height; y++) {
      for (let x = y * stride + 1; x < (y + 1) * stride; x += 4) {
        opaque ||= rows[x + 3] !== 0;
        distinct ||= rows.readUInt32BE(x) !== rows.readUInt32BE(1);
      }
    }
    if (!opaque || !distinct) throw new Error('Blank PNG texture');
  }
  return image;
}

const rgba = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255);
const shade = (color, amount) => color.map((channel, i) =>
  i === 3 ? channel : Math.max(0, Math.min(255, channel + amount)));

function canvas(size, seed) {
  const pixels = Buffer.alloc(size * size * 4);
  let state = 5381;
  for (const character of seed) state = (Math.imul(state, 33) ^ character.charCodeAt(0)) >>> 0;
  const random = (limit) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** 32 * limit);
  };
  const unit = size / 64;
  function pixel(x, y, color) {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    for (let channel = 0; channel < 4; channel++) pixels[i + channel] = color[channel];
  }
  function rect(x, y, w, h, color) {
    for (let j = Math.max(0, Math.round(y * unit)); j < Math.min(size, Math.round((y + h) * unit)); j++) {
      for (let i = Math.max(0, Math.round(x * unit)); i < Math.min(size, Math.round((x + w) * unit)); i++) pixel(i, j, color);
    }
  }
  function line(x, y, endX, endY, color, weight = 1, height = weight) {
    const steps = Math.ceil(Math.max(Math.abs(endX - x) / Math.min(1, weight),
      Math.abs(endY - y) / Math.min(1, height))) || 1;
    for (let i = 0; i <= steps; i++) {
      rect(x + (endX - x) * i / steps, y + (endY - y) * i / steps, weight, height, color);
    }
  }
  function ellipse(cx, cy, rx, ry, color) {
    for (let y = -ry; y <= ry; y++) {
      const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y / ry) ** 2)));
      rect(cx - half, cy + y, 2 * half + 1, 1, color);
    }
  }
  function polygon(points, color) {
    const ys = points.map((point) => point[1]);
    for (let y = Math.min(...ys); y < Math.max(...ys); y++) {
      const crossings = [];
      points.forEach(([x1, y1], i) => {
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) crossings.push(x1 + (x2 - x1) * (y - y1) / (y2 - y1));
      });
      crossings.sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const x = Math.ceil(crossings[i]);
        rect(x, y, Math.ceil(crossings[i + 1]) - x, 1, color);
      }
    }
  }
  function wear(amplitude) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (pixels[i + 3] && random(5) < 2) pixel(x, y, shade(pixels.subarray(i, i + 4), random(amplitude * 2 + 1) - amplitude));
      }
    }
  }
  return { pixels, rect, line, ellipse, polygon, wear, random };
}

// Hexadecimal stroke endpoints on a 15×15 grid.
const glyphs = {
  林: '0545 202e 260c 264a 65e5 a0ae a66c a6ec',
  燕: '12d2 4043 a0a3 04e4 666a 6696 969a 6a9a 454b 1747 1a49 a5aa a7d6 aada 1e3c 5d6e 9dae cdee',
  肉: '23c3 232e c3cd cdad 7076 7649 76a9 79ad 794d',
  矾: '0151 3136 3608 2454 242c 545c 2c5c 81c1 8188 886e c1cd cded edeb 94a7',
  山: '707c 252c 2ccc c5ce',
  马: '21b1 b1a6 4246 46d6 d6dd ddbd 1b9b',
  蹄: '0151 0105 5155 0555 454d 4858 2b2d 1e5c 90a1 62e2 7385 c3b5 65e5 6567 e5e7 88c8 888c c8cc a7ae',
  松: '0545 202e 260c 264a 9176 b1e6 987c 7cdc badd',
  年: '4216 32d2 45c5 4549 19e9 757e',
  矿: '0151 3136 3608 2454 242c 545c 2c5c a0b1 72e2 7278 786d',
  先: '4144 4426 34c4 7078 08e8 585a 5a1e 989d 9ddd dddb',
  进: '0122 0525 252a 1d2a 2a5d 5ded 43d3 46e6 6067 675b a0ab',
  个: '7017 70d7 767e',
  人: '7075 751d 75dd',
  黄: '12d2 4044 a0a4 04e4 747b 36b6 363b b6bb 3bbb 38b8 2e5c 9cce',
  历: '21d1 2128 281d 45c5 c5cd cdad 7178 784d',
  廿: '04e4 404b a0ab 4bab',
  四: '11d1 111d d1dd 1ddd 5156 5639 9197 97b7',
  '1': '4536 757d 4dad',
  '2': '4261 61a1 a1c3 c3c5 c548 484d 4dcd',
  '4': 'a138 38d8 a1ad',
  '8': '61a1 6143 4345 4567 67a7 a7c5 c5c3 c3a1 6749 494b 4b6d 6dad adcb cbc9 c9a7',
  '9': '61a1 6143 4346 4668 68a8 a8c6 c6c3 c3a1 c6ca caad ad5d',
};

function writeLine(brush, text, y, ink, scale = 1, verticalScale = scale) {
  const advance = 16 * scale;
  [...text].forEach((letter, i) => {
    const strokes = glyphs[letter];
    if (!strokes) return;
    const x = Math.floor((64 - text.length * advance + scale) / 2) + i * advance;
    for (const [x1, y1, x2, y2] of strokes.split(' ')) {
      brush.line(x + parseInt(x1, 16) * scale, y + parseInt(y1, 16) * verticalScale,
        x + parseInt(x2, 16) * scale, y + parseInt(y2, 16) * verticalScale,
        ink, Math.max(scale * .78, .55), Math.max(verticalScale * .78, .55));
    }
  });
}

function masonry({ rect, line, random }, base, moss, type) {
  const row = type === 'blue_brick' ? 8 : type === 'rubble_plinth' ? 13 : 16;
  const width = type === 'blue_brick' ? 16 : type === 'rubble_plinth' ? 20 : 31;
  rect(0, 0, 64, 64, shade(base, -28));
  for (let y = 0; y < 64; y += row) {
    const shift = Math.round((y / row % 2) * width / 2);
    for (let x = -shift; x < 64; x += width) {
      const variation = type === 'rubble_plinth' ? random(5) - 2 : 0;
      const stone = shade(base, random(22) - 11);
      rect(x + 1, y + 1, width - 1, row - 1, stone);
      line(x + 2, y + 1, x + width - 3, y + 1 + variation, shade(stone, 19));
      for (let i = 0; i < 12; i++) rect(x + 2 + random(width - 3), y + 2 + random(row - 3), 1 + random(3), 1, shade(stone, random(26) - 13));
      if (random(3) === 0) rect(x + 2, y + row - 2, 2 + random(5), 1, moss);
    }
  }
}

function wood({ rect, line, ellipse, random }, base, endGrain = false) {
  rect(0, 0, 64, 64, base);
  if (endGrain) {
    for (let r = 41; r >= 3; r -= 4) {
      ellipse(30, 33, r, Math.round(r * .9), shade(base, -19 + random(49)));
      ellipse(29, 33, r - 1, Math.round(r * .87), shade(base, random(18)));
    }
    line(24, 27, 4, 16, shade(base, -37));
    line(32, 36, 49, 56, shade(base, -37));
  } else {
    for (let x = 0; x < 64; x += 8) {
      rect(x, 0, 8, 64, shade(base, random(19) - 8));
      rect(x, 0, 1, 64, shade(base, -26));
      rect(x + 1, 0, 1, 64, shade(base, 22));
    }
    for (let i = 0; i < 105; i++) rect(random(64), random(64), 1, 3 + random(19), shade(base, random(51) - 27));
    const y = 12 + random(34);
    ellipse(34, y, 3, 9, shade(base, -26));
    ellipse(34, y, 1, 4, shade(base, 22));
  }
}

function paintedMetal({ rect, line, random }, base) {
  rect(0, 0, 64, 64, base);
  rect(0, 0, 64, 2, shade(base, 31));
  rect(0, 42, 64, 1, shade(base, -23));
  rect(0, 44, 64, 4, shade(base, 9));
  for (let i = 0; i < 35; i++) {
    const x = random(64);
    const y = random(64);
    line(x, y, x + 2 + random(6), y + random(3), shade(base, random(64) - 30));
  }
}

function signage(brush, id, base, palette, message) {
  const { rect, ellipse } = brush;
  const cream = rgba('#f9e6a8');
  const ink = shade(palette.agedTimber, -29);
  const red = shade(palette.lanternRed, -14);
  rect(0, 0, 64, 64, shade(base, -27));
  rect(2, 2, 60, 60, cream);
  rect(4, 4, 56, 56, base);
  if (id === 'sign_linyan_rouyan') {
    rect(12, 5, 1, 54, shade(cream, -25));
    rect(51, 5, 1, 54, shade(cream, -25));
    [...message].forEach((char, i) => writeLine(brush, char, 8 + i * 12, cream, 2.1, .72));
  } else if (id === 'sign_fanshan_matishong') {
    writeLine(brush, message, 18, cream, .68, 1.9);
    for (const x of [8, 55]) for (const y of [11, 52]) ellipse(x, y, 2, 2, cream);
  } else if (id === 'award_1984') {
    rect(7, 7, 50, 50, rgba('#efcb83'));
    rect(9, 9, 46, 46, cream);
    writeLine(brush, '1984年', 13, red, .56, .65);
    writeLine(brush, '矾矿先进个人', 26, ink, .51, .72);
    for (let y = 39; y < 51; y += 3) rect(14, y, 27, 1, shade(cream, -38));
    ellipse(47, 47, 6, 6, red);
    ellipse(47, 47, 4, 4, cream);
    rect(44, 46, 6, 2, red);
  } else if (id === 'old_almanac') {
    rect(5, 5, 54, 15, red);
    writeLine(brush, '黄历', 7, cream, .86, .74);
    writeLine(brush, '廿四', 24, ink, 1.18, 1.2);
    for (let y = 44; y < 60; y += 3) rect(11, y, 42, 1, shade(cream, -64));
  } else {
    rect(6, 7, 52, 50, rgba('#334a45'));
    message.split('\n').forEach((line, i) => writeLine(brush, line, 18 + i * 17, cream, .62, .9));
  }
}

const woodPresets = new Set(['cedar_planks', 'eight_immortals_table', 'open_sales_counter', 'drinks_shelf', 'old_wood_bench', 'wooden_mallet']);
const metalPresets = new Set(['aluminum_soup_pot', 'pvc_surface_pipe', 'brass_faucet', 'electric_meter_box', 'dented_kettle']);
const signPresets = new Set(['sign_linyan_rouyan', 'sign_fanshan_matishong', 'handwritten_menu', 'award_1984', 'old_almanac']);

function draw(brush, id, base, p, message) {
  const { rect, line, ellipse, polygon, random } = brush;
  const cream = rgba('#e9dfb6');
  const dark = rgba('#252b2e');
  if (['blue_brick', 'rubble_plinth', 'bluestone_pavers', 'bluestone_threshold'].includes(id)) {
    return masonry(brush, base, p.mossGreen, id);
  }
  if (woodPresets.has(id)) return wood(brush, base);
  if (id === 'pounding_stump') return wood(brush, base, true);
  if (signPresets.has(id)) return signage(brush, id, base, p, message);
  if (metalPresets.has(id)) {
    paintedMetal(brush, base);
    if (id === 'electric_meter_box') {
      rect(14, 10, 36, 21, dark);
      rect(17, 13, 30, 14, shade(p.alumTeal, -20));
      for (let x = 20; x < 45; x += 5) rect(x, 17, 3, 6, cream);
      rect(48, 36, 3, 11, dark);
    }
    return;
  }
  switch (id) {
    case 'curved_roof_tile':
      rect(0, 0, 64, 64, shade(base, -10));
      for (let y = 0; y < 64; y += 16) {
        for (let x = 0; x < 64; x += 8) {
          rect(x + 1, y, 7, 15, shade(base, 5 + random(16)));
          rect(x + 2, y, 2, 15, shade(base, 28));
          rect(x + 6, y, 2, 15, shade(base, -3));
          rect(x + 1, y + 13, 7, 2, shade(base, 14));
        }
      }
      break;
    case 'lime_plaster':
      rect(0, 0, 64, 64, base);
      for (let i = 0; i < 31; i++) {
        const x = random(64);
        const y = random(64);
        ellipse(x, y, 2 + random(13), 2 + random(9), shade(base, -3 - random(27)));
        if (i % 7 === 0) line(x, y, x + random(13), y + random(12), shade(base, -42));
      }
      break;
    case 'coal_briquette_stove':
      paintedMetal(brush, base);
      ellipse(32, 26, 25, 21, shade(base, 21));
      ellipse(32, 26, 22, 18, dark);
      for (let y = 15; y <= 37; y += 7) for (let x = 19; x < 47; x += 8) {
        ellipse(x, y, 2, 2, shade(p.lanternRed, -22 - random(17)));
      }
      break;
    case 'red_plastic_stool':
      rect(0, 0, 64, 64, base);
      rect(3, 3, 58, 1, shade(base, 34));
      rect(4, 56, 56, 2, shade(base, -27));
      for (let i = 0; i < 12; i++) {
        const x = 15 + random(34);
        const y = 17 + random(29);
        line(x, y, x + 2 + random(5), y + 1, shade(base, 33 + random(24)));
      }
      break;
    case 'woven_bamboo_tray':
    case 'bamboo_steamer':
      rect(0, 0, 64, 64, shade(base, -77));
      for (let y = 0; y < 64; y += 4) for (let x = 0; x < 64; x += 4) {
        const vertical = (x / 4 + y / 4) % 2 === 0;
        rect(x, y, vertical ? 3 : 4, vertical ? 4 : 3, shade(base, -38 + random(36)));
      }
      if (id === 'bamboo_steamer') for (const y of [3, 20, 42, 60]) rect(0, y, 64, 2, shade(base, -59));
      break;
    case 'red_lantern':
      rect(0, 0, 64, 64, base);
      for (let x = 0; x < 64; x += 7) line(x, 0, x, 63, shade(base, 24));
      rect(0, 0, 64, 5, shade(p.warmTungsten, -26));
      rect(0, 57, 64, 7, shade(p.warmTungsten, -26));
      break;
    case 'rain_awning':
      rect(0, 0, 64, 64, shade(base, 32));
      for (let x = 0; x < 64; x += 16) {
        rect(x, 0, 8, 64, shade(base, 49));
        rect(x, 0, 1, 64, shade(base, 6));
        rect(x + 1, 0, 1, 64, shade(base, 60));
      }
      rect(0, 55, 64, 2, shade(base, 3));
      rect(0, 58, 64, 6, shade(base, 16));
      break;
    case 'blue_owl_papercut':
      polygon([[10, 7], [25, 13], [41, 13], [54, 7], [52, 38], [44, 54], [33, 61], [20, 56], [12, 43]], rgba('#244d83'));
      ellipse(32, 37, 17, 21, rgba('#377eaa'));
      polygon([[10, 31], [22, 36], [21, 49], [9, 47]], p.alumTeal);
      polygon([[52, 31], [43, 35], [43, 48], [55, 46]], p.alumTeal);
      for (const x of [23, 41]) {
        ellipse(x, 23, 10, 9, cream);
        ellipse(x + 1, 24, 4, 4, rgba('#253c57'));
        rect(x, 22, 2, 2, rgba('#ffffff'));
      }
      polygon([[28, 30], [36, 30], [32, 38]], p.warmTungsten);
      for (const x of [24, 31, 38]) {
        line(x, 46, x + 2, 48, p.alumTeal);
        line(x + 2, 48, x + 4, 46, p.alumTeal);
      }
      rect(23, 57, 6, 3, p.warmTungsten);
      rect(35, 57, 6, 3, p.warmTungsten);
      break;
    case 'rainbow_pinwheel': {
      line(31, 25, 31, 63, p.agedTimber, 3);
      const spokes = [[33, 3], [50, 10], [58, 25], [51, 43], [34, 50], [17, 43], [8, 25], [15, 10]];
      const colors = ['#ffae41', '#ffd25c', '#e14437', '#aa4f89', '#4a73b6', '#39a2ad', '#569b67', '#e2834c'];
      ellipse(33, 26, 26, 25, shade(p.agedTimber, -12));
      spokes.forEach((point, i) => polygon([[33, 26], point, spokes[(i + 1) % 8]], rgba(colors[i])));
      ellipse(33, 26, 3, 3, cream);
      break;
    }
    case 'starch_wood_tray':
      wood(brush, p.agedTimber);
      ellipse(32, 32, 26, 24, shade(p.agedTimber, 40));
      ellipse(32, 32, 21, 19, base);
      for (let i = 0; i < 23; i++) rect(18 + random(29), 21 + random(24), 2, 1, shade(base, random(29) - 13));
      break;
    case 'stacked_porcelain_bowls':
      rect(0, 0, 64, 64, cream);
      for (const y of [10, 30, 50]) {
        rect(0, y, 64, 3, shade(p.alumTeal, -27));
        rect(0, y + 5, 64, 1, p.alumTeal);
        for (let x = 2; x < 64; x += 8) rect(x, y + 8, 2, 2, shade(p.alumTeal, -10));
      }
      break;
    case 'vinegar_soy_bottles':
      rect(0, 0, 32, 64, shade(p.agedTimber, -21));
      rect(32, 0, 32, 64, shade(p.agedTimber, -34));
      for (const x of [0, 32]) {
        rect(x + 4, 4, 24, 10, shade(p.lanternRed, x ? -35 : 13));
        rect(x + 4, 25, 24, 24, x ? p.lanternRed : cream);
        for (let y = 28; y < 45; y += 4) rect(x + 9, y, 13, 1, shade(p.agedTimber, -13));
      }
      break;
    case 'bagged_matishong':
      polygon([[21, 3], [43, 3], [39, 12], [53, 24], [56, 55], [49, 61], [14, 61], [8, 54], [11, 27], [25, 12]], rgba('#ddc9a3'));
      line(22, 11, 42, 11, p.lanternRed, 2);
      for (const y of [34, 47, 52]) for (const x of [21, 34, 45]) {
        ellipse(x + random(3), y, 7, 5, shade(base, -40 + random(36)));
        ellipse(x, y, 4, 3, rgba('#ddc9a3'));
      }
      break;
    case 'nongfu_water_row':
      for (let x = 2; x < 59; x += 10) {
        polygon([[x + 3, 8], [x + 6, 8], [x + 6, 17], [x + 8, 21], [x + 9, 56], [x + 7, 60], [x + 1, 60], [x, 55], [x + 1, 21], [x + 3, 17]], rgba('#cddfe2'));
        rect(x + 2, 6, 6, 7, p.lanternRed);
        rect(x + 1, 31, 8, 12, shade(p.lanternRed, -8));
        rect(x + 2, 34, 6, 3, cream);
        rect(x + 2, 44, 2, 14, rgba('#ecf5ea'));
      }
      break;
    case 'hanging_cured_meat':
      line(8, 2, 55, 2, cream);
      for (const [x, y] of [[11, 14], [26, 21], [42, 10]]) {
        line(x + 5, 2, x + 5, y, cream);
        polygon([[x + 3, y], [x + 10, y + 2], [x + 13, y + 29], [x + 8, y + 39], [x + 2, y + 32], [x, y + 11]], shade(base, -24 - random(23)));
        line(x + 3, y + 10, x + 5, y + 30, shade(cream, -36), 2);
        line(x + 7, y + 15, x + 9, y + 22, shade(base, 24));
      }
      break;
    case 'door_god_print':
      rect(0, 0, 64, 64, rgba('#ae3b31'));
      rect(3, 3, 58, 58, rgba('#ca5940'));
      ellipse(32, 15, 10, 10, dark);
      ellipse(32, 19, 7, 7, cream);
      polygon([[24, 26], [39, 26], [51, 51], [42, 57], [21, 57], [12, 49]], p.signGreen);
      polygon([[23, 31], [40, 30], [38, 50], [25, 53]], p.warmTungsten);
      line(19, 52, 49, 17, cream, 2);
      rect(26, 55, 5, 5, dark);
      rect(36, 55, 5, 5, dark);
      break;
    case 'moss_stone_planter':
      rect(0, 29, 64, 35, p.wetStone);
      for (let i = 0; i < 48; i++) {
        const x = random(64);
        const y = 7 + random(45);
        ellipse(x, y, 2 + random(7), 1 + random(4), shade(base, random(51) - 22));
      }
      rect(0, 58, 64, 2, shade(p.wetStone, -18));
      break;
    case 'enamel_washbasin':
      rect(0, 0, 64, 64, cream);
      ellipse(32, 32, 31, 30, shade(base, -38));
      ellipse(32, 33, 27, 25, shade(cream, -14));
      for (const [x, y] of [[7, 38], [51, 12], [41, 60], [55, 45]]) rect(x, y, 3, 2, dark);
      break;
    case 'eave_wind_chime':
      line(8, 3, 56, 3, p.agedTimber, 3);
      for (const [x, y] of [[10, 19], [23, 25], [36, 13], [49, 19]]) {
        line(x + 2, 5, x + 2, y, cream);
        rect(x, y, 5, 26, shade(base, random(41) - 20));
        rect(x + 1, y + 2, 1, 22, cream);
      }
      break;
    case 'bare_bulb_pendant':
      rect(0, 0, 64, 64, shade(base, -42));
      rect(0, 5, 64, 15, dark);
      for (let y = 6; y < 20; y += 4) rect(0, y, 64, 1, shade(p.pvcGrey, -54));
      ellipse(32, 40, 25, 22, base);
      ellipse(32, 41, 18, 17, shade(base, 49));
      line(22, 38, 39, 38, cream, 2);
      break;
    default:
      throw new Error('Unknown texture preset ' + id);
  }
}

export function pixelTexture({ preset, color, verbatimText, size, palette }) {
  if (size !== 64 && size !== 128) throw new Error('Unsupported texture size ' + size);
  const colors = Object.fromEntries(Object.entries(palette).map(([key, value]) => [key, rgba(value)]));
  const brush = canvas(size, preset);
  draw(brush, preset, colors[color], colors, verbatimText);
  brush.wear(8);
  return encodePng(size, brush.pixels);
}
