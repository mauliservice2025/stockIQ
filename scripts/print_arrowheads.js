const zlib = require('zlib');
const fs = require('fs');

const buf = fs.readFileSync('C:/Users/PravinPatil/.gemini/antigravity/brain/336bbd11-5cd0-416a-b50a-80f2387c2fcf/.user_uploaded/media_1794046984529_cf2485d7.png');
let pos = 8;
const idatChunks = [];
let width = 0, height = 0;

while (pos < buf.length) {
  const len = buf.readUInt32BE(pos);
  const type = buf.toString('ascii', pos + 4, pos + 8);
  if (type === 'IHDR') {
    width = buf.readUInt32BE(pos + 8);
    height = buf.readUInt32BE(pos + 12);
  } else if (type === 'IDAT') {
    idatChunks.push(buf.slice(pos + 8, pos + 8 + len));
  }
  pos += 12 + len;
}

const idat = Buffer.concat(idatChunks);
const raw = zlib.inflateSync(idat);
const stride = 1 + width * 4;

function printRegion(minX, maxX, minY, maxY) {
  for (let y = minY; y <= maxY; y += 2) {
    let row = '';
    for (let x = minX; x <= maxX; x += 2) {
      const idx = y * stride + 1 + x * 4;
      const r = raw[idx];
      const g = raw[idx+1];
      const b = raw[idx+2];
      if (r > 180 && g < 70 && b < 70) {
        row += '█';
      } else {
        row += ' ';
      }
    }
    if (row.trim()) console.log(String(y).padStart(3, ' ') + ': ' + row);
  }
}

console.log('--- Region around x: 10-60, y: 410-460 (Bottom Left) ---');
printRegion(10, 60, 410, 460);

console.log('\n--- Region around x: 460-520, y: 410-460 (Bottom Center) ---');
printRegion(460, 520, 410, 460);

console.log('\n--- Region around x: 300-400, y: 140-180 (Reason Category bottom) ---');
printRegion(300, 400, 140, 180);

