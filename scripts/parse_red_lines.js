const zlib = require('zlib');
const fs = require('fs');

const buf = fs.readFileSync('C:/Users/PravinPatil/.gemini/antigravity/brain/336bbd11-5cd0-416a-b50a-80f2387c2fcf/.user_uploaded/media_1794046984529_cf2485d7.png');
// Parse PNG chunks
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

// Check red pixels
const stride = 1 + width * 4; // assuming RGBA
console.log('Inflated bytes:', raw.length, 'expected:', height * stride);

const redPoints = [];
for (let y = 0; y < height; y++) {
  const lineStart = y * stride + 1;
  for (let x = 0; x < width; x++) {
    const idx = lineStart + x * 4;
    const r = raw[idx];
    const g = raw[idx+1];
    const b = raw[idx+2];
    if (r > 200 && g < 60 && b < 60) {
      redPoints.push({ x, y });
    }
  }
}
console.log('Total red pixels found:', redPoints.length);

// Find red boxes and arrow endpoints
const yMin = Math.min(...redPoints.map(p => p.y));
const yMax = Math.max(...redPoints.map(p => p.y));
console.log('Y range of red points:', yMin, 'to', yMax);

// Group red points by vertical regions
const topBox = redPoints.filter(p => p.y < 120);
console.log('Top box points:', topBox.length);

const middleBox = redPoints.filter(p => p.y >= 120 && p.y < 180);
console.log('Middle box points (Reason Category):', middleBox.length, 'x range:', Math.min(...middleBox.map(p=>p.x)), Math.max(...middleBox.map(p=>p.x)));

const bottomPoints = redPoints.filter(p => p.y >= 350);
console.log('Bottom points:', bottomPoints.length);

// Look at the arrow lines (between y=150 and 480)
const arrowPoints = redPoints.filter(p => p.y > 155 && p.y < 350);
console.log('Arrow points between y 155 and 350:', arrowPoints.length);
arrowPoints.forEach(p => {
  if (p.y % 15 === 0) console.log(`  Arrow at y=${p.y}, x=${p.x}`);
});

const lowerArrow = redPoints.filter(p => p.y >= 400);
console.log('Lower arrow points y >= 400:');
lowerArrow.forEach(p => {
  if (p.y % 10 === 0) console.log(`  Lower arrow at y=${p.y}, x=${p.x}`);
});

