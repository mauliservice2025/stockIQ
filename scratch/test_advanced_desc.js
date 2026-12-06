function simulateFacePatch(seed, type) {
  // Generate synthetic luminance grid representing face features
  const lum = new Float32Array(32 * 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      // Basic head shape + individual variations based on seed
      const dx = (x - 16) / 16;
      const dy = (y - 16) / 16;
      const r = Math.sqrt(dx * dx + dy * dy);
      let val = 120 - r * 40;
      // Eyes at y ~ 10-14, x ~ 9 and 23
      const eyeL = Math.hypot(x - (10 + (seed % 3)), y - (11 + (seed % 2)));
      const eyeR = Math.hypot(x - (22 - (seed % 3)), y - (11 + (seed % 2)));
      if (eyeL < 3.5) val -= 45;
      if (eyeR < 3.5) val -= 45;
      // Nose at y ~ 18, x ~ 16
      const nose = Math.hypot(x - 16, y - (17 + (seed % 4)));
      if (nose < 2.5) val += 30;
      // Mouth at y ~ 24, x ~ 16
      const mouth = Math.hypot((x - 16) / (1.5 + (seed % 2) * 0.3), y - 24);
      if (mouth < 3) val -= 35;
      // Seed noise / unique individual texture
      val += Math.sin(x * 0.5 + seed) * 15 + Math.cos(y * 0.5 + seed * 2) * 15;
      lum[y * 32 + x] = val;
    }
  }
  return lum;
}

// Improved descriptor extractor
function extractAdvancedDescriptor(lum, size = 32) {
  // 1. Zero-mean and unit variance normalize (illumination invariant)
  let mean = 0;
  for (let i = 0; i < lum.length; i++) mean += lum[i];
  mean /= lum.length;
  let varSum = 0;
  for (let i = 0; i < lum.length; i++) varSum += (lum[i] - mean) ** 2;
  const std = Math.max(1e-4, Math.sqrt(varSum / lum.length));
  const normLum = new Float32Array(lum.length);
  for (let i = 0; i < lum.length; i++) normLum[i] = (lum[i] - mean) / std;

  // 2. Compute 4x4 spatial grid of gradient orientations + local contrast
  // Each cell gets 4 bins: [GradX+, GradX-, GradY+, GradY-]
  // This separates positive and negative edges (e.g. brow vs eye, upper lip vs lower lip)
  const cell = 8;
  const vec = [];
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      let gxPos = 0, gxNeg = 0, gyPos = 0, gyNeg = 0;
      for (let dy = 0; dy < cell; dy++) {
        const py = gy * cell + dy;
        for (let dx = 0; dx < cell; dx++) {
          const px = gx * cell + dx;
          const idx = py * size + px;
          const r = px < size - 1 ? normLum[idx + 1] : normLum[idx];
          const l = px > 0 ? normLum[idx - 1] : normLum[idx];
          const d = py < size - 1 ? normLum[idx + size] : normLum[idx];
          const u = py > 0 ? normLum[idx - size] : normLum[idx];
          const gradX = (r - l) * 0.5;
          const gradY = (d - u) * 0.5;
          if (gradX > 0) gxPos += gradX; else gxNeg += -gradX;
          if (gradY > 0) gyPos += gradY; else gyNeg += -gradY;
        }
      }
      const cnt = cell * cell;
      vec.push(gxPos / cnt, gxNeg / cnt, gyPos / cnt, gyNeg / cnt);
    }
  }

  // L2 normalize
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) sumSq += vec[i] * vec[i];
  const l2 = Math.max(1e-6, Math.sqrt(sumSq));
  return vec.map(v => Number((v / l2).toFixed(5)));
}

function dot(a, b) {
  let s = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return s / (Math.sqrt(na) * Math.sqrt(nb));
}

const f1 = simulateFacePatch(1); // Person A
const f1_probe = simulateFacePatch(1.05); // Person A (live re-scan with slight shift)
const f2 = simulateFacePatch(7); // Person B
const f3 = simulateFacePatch(13); // Person C

const d1 = extractAdvancedDescriptor(f1);
const d1_probe = extractAdvancedDescriptor(f1_probe);
const d2 = extractAdvancedDescriptor(f2);
const d3 = extractAdvancedDescriptor(f3);

console.log('Same Person (A vs A probe):', dot(d1, d1_probe).toFixed(4));
console.log('Different Person (A vs B):', dot(d1, d2).toFixed(4));
console.log('Different Person (A vs C):', dot(d1, d3).toFixed(4));
console.log('Different Person (B vs C):', dot(d2, d3).toFixed(4));

