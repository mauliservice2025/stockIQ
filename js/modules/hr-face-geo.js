/* ==========================================================================
   STOCKIQ ENTERPRISE - LOCATION, CAMERA, FACE DETECTION & LIVENESS ENGINE
   Browser-native GPS geolocation, front camera stream handling, single-face
   detection, multi-frame liveness verification, and illumination-normalized
   64-d biometric feature descriptor extraction (zero raw image persistence).
   ========================================================================== */

(function () {
  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  const HrFaceGeo = {
    /**
     * Request current GPS coordinates and accuracy from browser geolocation API.
     */
    captureLocation(opts = {}) {
      const timeoutMs = Number(opts.timeoutMs || 10000);
      return new Promise((resolve) => {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          resolve({
            ok: false,
            code: 'GPS_UNAVAILABLE',
            error: 'GPS geolocation is not supported on this device/browser.'
          });
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const c = pos && pos.coords ? pos.coords : {};
            resolve({
              ok: true,
              latitude: Number(c.latitude),
              longitude: Number(c.longitude),
              accuracy: c.accuracy !== undefined && c.accuracy !== null ? Math.round(Number(c.accuracy)) : 0,
              timestamp: pos.timestamp || Date.now()
            });
          },
          (err) => {
            const codeMap = {
              1: { code: 'GPS_PERMISSION_DENIED', error: 'Location permission is denied. Enable GPS access and retry.' },
              2: { code: 'GPS_UNAVAILABLE', error: 'GPS signal unavailable. Move near open sky and retry.' },
              3: { code: 'GPS_TIMEOUT', error: 'GPS location request timed out. Please retry.' }
            };
            const mapped = codeMap[err && err.code] || { code: 'GPS_UNAVAILABLE', error: (err && err.message) || 'Unable to capture GPS location.' };
            resolve({ ok: false, ...mapped });
          },
          { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
        );
      });
    },

    /**
     * Request front-facing camera permission and attach stream to target <video>.
     */
    async openFrontCamera(videoEl) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return {
          ok: false,
          code: 'CAMERA_UNAVAILABLE',
          error: 'Camera capture API is unavailable in this browser context.'
        };
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false
        });
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
        }
        return { ok: true, stream };
      } catch (err) {
        const name = (err && err.name) || '';
        const isDenied = name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError';
        return {
          ok: false,
          code: isDenied ? 'CAMERA_PERMISSION_DENIED' : 'CAMERA_UNAVAILABLE',
          error: isDenied
            ? 'Camera permission was denied. Enable camera access in browser settings or use Attendance Assistance.'
            : 'No front camera detected or camera is busy. Close other apps using the camera or raise Attendance Assistance.'
        };
      }
    },

    stopCamera(stream, videoEl) {
      try {
        const activeStream = stream || (videoEl && videoEl.srcObject);
        if (activeStream && typeof activeStream.getTracks === 'function') {
          activeStream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
        }
        if (videoEl) videoEl.srcObject = null;
      } catch (_) {}
    },

    /**
     * Draw current video frame onto an analysis canvas and detect usable faces.
     * Supports Chrome FaceDetector when present + built-in CV multi-cluster detector.
     */
    async analyzeVideoFrame(videoEl) {
      const w = 240;
      const h = 180;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      if (!videoEl || videoEl.readyState < 2) {
        return { ok: false, faceCount: 0, status: 'NO_FRAME', qualityScore: 0, error: 'Waiting for camera video frame...' };
      }
      ctx.drawImage(videoEl, 0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      const data = img.data;

      // Compute frame brightness and sharpness
      let sumY = 0;
      let gradSum = 0;
      const gray = new Float32Array(w * h);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        gray[p] = y;
        sumY += y;
      }
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = y * w + x;
          gradSum += Math.abs(gray[idx + 1] - gray[idx - 1]) + Math.abs(gray[idx + w] - gray[idx - w]);
        }
      }
      const totalPx = w * h;
      const brightness = sumY / totalPx;
      const sharpness = gradSum / totalPx;

      if (brightness < 16) {
        return { ok: false, faceCount: 0, status: 'POOR_LIGHTING', qualityScore: 10, brightness, sharpness, error: 'Frame too dark. Ensure good front lighting and uncovered lens.' };
      }
      if (brightness > 246 || sharpness < 1.5) {
        return { ok: false, faceCount: 0, status: 'NO_FACE', qualityScore: 15, brightness, sharpness, error: 'Blank or blurry frame detected. Hold still in clear lighting.' };
      }

      // Check native FaceDetector API when supported cleanly
      let boxes = [];
      if (typeof window !== 'undefined' && typeof window.FaceDetector === 'function') {
        try {
          const fd = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 5 });
          const detected = await fd.detect(canvas);
          if (Array.isArray(detected) && detected.length > 0) {
            boxes = detected.map(d => ({
              x: clamp(Math.round(d.boundingBox.x), 0, w - 1),
              y: clamp(Math.round(d.boundingBox.y), 0, h - 1),
              w: Math.max(16, Math.round(d.boundingBox.width)),
              h: Math.max(16, Math.round(d.boundingBox.height))
            }));
          }
        } catch (_) {}
      }

      // Connected-component skin + structural foreground cluster detection fallback
      if (boxes.length === 0) {
        boxes = this._detectFaceClustersCV(data, gray, w, h);
      }

      // Consolidate candidate boxes, bridge facial hair/beard gaps, and eliminate subordinate torso/decor clusters
      boxes = this._filterAndConsolidateFaces(boxes, gray, w, h);

      if (boxes.length === 0) {
        return { ok: false, faceCount: 0, status: 'NO_FACE', qualityScore: 25, brightness, sharpness, canvas, gray, error: 'No face detected in frame. Center your face inside the guide oval.' };
      }
      if (boxes.length > 1) {
        return {
          ok: false,
          faceCount: boxes.length,
          boxes,
          status: 'MULTIPLE_FACES',
          qualityScore: 30,
          brightness,
          sharpness,
          canvas,
          gray,
          error: `Multiple faces detected (${boxes.length}). Ensure only one person is visible in front of the camera.`
        };
      }

      const box = boxes[0];
      let faceBrightSum = 0;
      let faceGradSum = 0;
      let facePx = 0;
      const bx0 = clamp(box.x, 1, w - 2);
      const bx1 = clamp(box.x + box.w, bx0 + 1, w - 1);
      const by0 = clamp(box.y, 1, h - 2);
      const by1 = clamp(box.y + box.h, by0 + 1, h - 1);
      for (let py = by0; py < by1; py++) {
        for (let px = bx0; px < bx1; px++) {
          const pIdx = py * w + px;
          faceBrightSum += gray[pIdx];
          faceGradSum += Math.abs(gray[pIdx + 1] - gray[pIdx - 1]) + Math.abs(gray[pIdx + w] - gray[pIdx - w]);
          facePx++;
        }
      }
      const faceBrightness = facePx > 0 ? faceBrightSum / facePx : brightness;
      const faceSharpness = facePx > 0 ? faceGradSum / facePx : sharpness;
      const boxAreaRatio = (box.w * box.h) / totalPx;
      const brightnessScore = clamp(100 - Math.abs(faceBrightness - 128) * 0.40, 45, 100);
      const sharpScore = clamp((faceSharpness / 8) * 100, 50, 100);
      const sizeScore = clamp((boxAreaRatio / 0.06) * 100, 50, 100);
      const qualityScore = Math.round(clamp(0.35 * brightnessScore + 0.35 * sharpScore + 0.30 * sizeScore, 35, 100));

      return {
        ok: true,
        faceCount: 1,
        faceBox: box,
        status: 'OK',
        qualityScore,
        brightness: Math.round(faceBrightness),
        sharpness: Number(sharpness.toFixed(2)),
        canvas,
        gray
      };
    },

    /**
     * Detect distinct face-sized clusters via YCbCr skin/chroma + edge coherence grid.
     */
    _detectFaceClustersCV(data, gray, w, h) {
      const cellSize = 6;
      const cols = Math.floor(w / cellSize);
      const rows = Math.floor(h / cellSize);
      const activeGrid = new Uint8Array(cols * rows);

      for (let cy = 0; cy < rows; cy++) {
        for (let cx = 0; cx < cols; cx++) {
          let skinHits = 0;
          let edgeEnergy = 0;
          const samples = cellSize * cellSize;
          for (let dy = 0; dy < cellSize; dy++) {
            const py = cy * cellSize + dy;
            for (let dx = 0; dx < cellSize; dx++) {
              const px = cx * cellSize + dx;
              const pIdx = py * w + px;
              const i = pIdx * 4;
              const r = data[i];
              const g = data[i + 1];
              const b = data[i + 2];
              const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
              const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
              const y = gray[pIdx];
              // Inclusive YCbCr skin range supporting diverse lighting and skin tones
              if (y > 30 && y < 240 && cb >= 70 && cb <= 136 && cr >= 128 && cr <= 180) {
                skinHits++;
              }
              if (px > 0 && py > 0) {
                edgeEnergy += Math.abs(gray[pIdx] - gray[pIdx - 1]) + Math.abs(gray[pIdx] - gray[pIdx - w]);
              }
            }
          }
          const skinRatio = skinHits / samples;
          const avgEdge = edgeEnergy / samples;
          if (skinRatio >= 0.45 && avgEdge >= 1.2) {
            activeGrid[cy * cols + cx] = 1;
          }
        }
      }

      // BFS connected components
      const visited = new Uint8Array(cols * rows);
      const boxes = [];
      for (let sy = 0; sy < rows; sy++) {
        for (let sx = 0; sx < cols; sx++) {
          const startIdx = sy * cols + sx;
          if (!activeGrid[startIdx] || visited[startIdx]) continue;
          const queue = [[sx, sy]];
          visited[startIdx] = 1;
          let minX = sx; let maxX = sx; let minY = sy; let maxY = sy;
          let cells = 0;

          while (queue.length > 0) {
            const [cx, cy] = queue.shift();
            cells++;
            if (cx < minX) minX = cx;
            if (cx > maxX) maxX = cx;
            if (cy < minY) minY = cy;
            if (cy > maxY) maxY = cy;
            const neighbors = [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1], [cx + 1, cy + 1], [cx - 1, cy - 1]];
            for (const [nx, ny] of neighbors) {
              if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) {
                const nIdx = ny * cols + nx;
                if (activeGrid[nIdx] && !visited[nIdx]) {
                  visited[nIdx] = 1;
                  queue.push([nx, ny]);
                }
              }
            }
          }

          const bw = (maxX - minX + 1) * cellSize;
          const bh = (maxY - minY + 1) * cellSize;
          const aspect = bw / Math.max(1, bh);
          if (cells >= 16 && bw >= 30 && bh >= 35 && aspect >= 0.45 && aspect <= 1.80) {
            boxes.push({
              x: clamp(minX * cellSize, 0, w - 1),
              y: clamp(minY * cellSize, 0, h - 1),
              w: Math.min(w - minX * cellSize, bw),
              h: Math.min(h - minY * cellSize, bh)
            });
          }
        }
      }

      // Sort largest first & deduplicate heavily overlapping boxes
      boxes.sort((a, b) => (b.w * b.h) - (a.w * a.h));
      const merged = [];
      for (const b of boxes) {
        const overlaps = merged.some(m => {
          const ix = Math.max(0, Math.min(m.x + m.w, b.x + b.w) - Math.max(m.x, b.x));
          const iy = Math.max(0, Math.min(m.y + m.h, b.y + b.h) - Math.max(m.y, b.y));
          return (ix * iy) / Math.min(m.w * m.h, b.w * b.h) > 0.35;
        });
        if (!overlaps) merged.push(b);
      }
      return merged;
    },

    /**
     * Consolidate face candidate boxes and filter out false-positive secondary clusters:
     * - Merges fragmented head/beard/cheek clusters of the same person.
     * - Discards torso, neck, and chest clusters located directly below the face.
     * - Discards small background artifacts (< 38% area or < 48% dimensions of primary face).
     * - Discards low-gradient smooth background regions.
     * Returns an array of genuine, distinct human face bounding boxes.
     */
    _filterAndConsolidateFaces(rawBoxes, gray, w, h) {
      if (!Array.isArray(rawBoxes) || rawBoxes.length === 0) return [];
      if (rawBoxes.length === 1) return rawBoxes;

      const cx = w / 2; // 120
      const cy = h / 2 - 5; // ~85 (guide oval is slightly above center)

      // Score candidates by area and centrality (guide oval focus)
      const scored = rawBoxes.map(b => {
        const bcx = b.x + b.w / 2;
        const bcy = b.y + b.h / 2;
        const dist = Math.hypot(bcx - cx, bcy - cy);
        const area = b.w * b.h;
        // Centrality weight: maximum at center oval, lower towards edges
        const centrality = Math.max(0.25, 1 - (dist / 140));
        return {
          ...b,
          area,
          bcx,
          bcy,
          score: area * centrality
        };
      });

      scored.sort((a, b) => b.score - a.score);
      let headEnvelope = { ...scored[0] };
      const remaining = [];

      for (let i = 1; i < scored.length; i++) {
        const cand = scored[i];
        
        // Vertical head/beard adjacency check:
        // cand is directly below primary face (or vice versa) with small gap (<= 35px) and horizontal alignment
        const horizDist = Math.abs(cand.bcx - headEnvelope.bcx);
        const horizAligned = horizDist < Math.max(headEnvelope.w, cand.w) * 0.65;
        const vertGapBelow = cand.y - (headEnvelope.y + headEnvelope.h);
        const vertGapAbove = headEnvelope.y - (cand.y + cand.h);
        const isVertAdjacent = (vertGapBelow >= -15 && vertGapBelow <= 35) || (vertGapAbove >= -15 && vertGapAbove <= 35);

        // Horizontal cheek adjacency check (split by glasses or nose shadow):
        const vertDist = Math.abs(cand.bcy - headEnvelope.bcy);
        const vertAligned = vertDist < Math.max(headEnvelope.h, cand.h) * 0.35;
        const horizGap = Math.max(0, Math.max(cand.x, headEnvelope.x) - Math.min(cand.x + cand.w, headEnvelope.x + headEnvelope.w));
        const isHorizAdjacent = vertAligned && horizGap <= 14;

        const testMinX = Math.min(headEnvelope.x, cand.x);
        const testMinY = Math.min(headEnvelope.y, cand.y);
        const testMaxX = Math.max(headEnvelope.x + headEnvelope.w, cand.x + cand.w);
        const testMaxY = Math.max(headEnvelope.y + headEnvelope.h, cand.y + cand.h);
        const testW = testMaxX - testMinX;
        const testH = testMaxY - testMinY;
        const testAspect = testW / Math.max(1, testH);

        // Human face aspect ratio is between 0.55 and 1.35; width never exceeds 45% of camera frame (108px)
        const isRealisticSingleHead = testW <= 108 && testH <= 135 && testAspect >= 0.55 && testAspect <= 1.35;

        if (((horizAligned && isVertAdjacent) || isHorizAdjacent) && isRealisticSingleHead) {
          headEnvelope.x = testMinX;
          headEnvelope.y = testMinY;
          headEnvelope.w = testW;
          headEnvelope.h = testH;
          headEnvelope.area = testW * testH;
          headEnvelope.bcx = testMinX + testW / 2;
          headEnvelope.bcy = testMinY + testH / 2;
          continue;
        }

        // 2. Anatomical Torso / Neck / Shoulder / Chest check:
        // Any skin cluster below the face's upper half and sharing the body column is the user's neck or body
        const isBelowFace = cand.bcy > (headEnvelope.y + headEnvelope.h * 0.45);
        const inBodyColumn = Math.abs(cand.bcx - headEnvelope.bcx) < (headEnvelope.w * 0.85);
        if (isBelowFace && inBodyColumn) {
          // Neck, collarbone, or chest of the user -> discard as body
          continue;
        }

        // 3. Subordinate Scale check:
        // A true second person's face in frame must have substantial size relative to the primary face
        const areaRatio = cand.area / headEnvelope.area;
        const widthRatio = cand.w / headEnvelope.w;
        const heightRatio = cand.h / headEnvelope.h;
        if (areaRatio < 0.38 || widthRatio < 0.45 || heightRatio < 0.45) {
          // Minor background wallpaper artifact, decorative patch, or distant noise -> discard
          continue;
        }

        // 4. Facial Texture & Gradient Energy check:
        // Real faces have internal gradients (eyes, brows, nose, mouth); blank wall/fabric does not
        if (gray && gray.length > 0) {
          let candGrad = 0;
          let candPx = 0;
          const x0 = clamp(Math.floor(cand.x + cand.w * 0.1), 1, w - 2);
          const x1 = clamp(Math.floor(cand.x + cand.w * 0.9), x0 + 1, w - 1);
          const y0 = clamp(Math.floor(cand.y + cand.h * 0.1), 1, h - 2);
          const y1 = clamp(Math.floor(cand.y + cand.h * 0.9), y0 + 1, h - 1);
          for (let py = y0; py < y1; py++) {
            for (let px = x0; px < x1; px++) {
              const idx = py * w + px;
              candGrad += Math.abs(gray[idx + 1] - gray[idx - 1]) + Math.abs(gray[idx + w] - gray[idx - w]);
              candPx++;
            }
          }
          const avgCandGrad = candPx > 0 ? (candGrad / candPx) : 0;
          if (avgCandGrad < 1.8) {
            // Smooth background patch without facial feature complexity -> discard
            continue;
          }
        }

        // Passed all checks: distinct second face!
        remaining.push(cand);
      }

      // Return the consolidated primary face plus any genuine secondary faces
      return [headEnvelope, ...remaining];
    },

    /**
     * Extract a compact 64-element L2-normalized spatial & gradient biometric feature vector
     * inside the detected face bounding box (never retaining raw face imagery).
     */
    extractDescriptor(canvas, faceBox) {
      const size = 32;
      const patch = document.createElement('canvas');
      patch.width = size;
      patch.height = size;
      const pctx = patch.getContext('2d', { willReadFrequently: true });
      const bx = clamp(Math.floor(faceBox.x), 0, canvas.width - 1);
      const by = clamp(Math.floor(faceBox.y), 0, canvas.height - 1);
      const bw = Math.max(8, Math.min(canvas.width - bx, Math.floor(faceBox.w)));
      const maxFaceH = Math.round(bw * 1.35);
      const bh = Math.max(8, Math.min(canvas.height - by, Math.min(Math.floor(faceBox.h), maxFaceH)));
      pctx.drawImage(canvas, bx, by, bw, bh, 0, 0, size, size);

      const d = pctx.getImageData(0, 0, size, size).data;
      const lum = new Float32Array(size * size);
      let mean = 0;
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        lum[p] = y;
        mean += y;
      }
      mean /= lum.length;
      let varSum = 0;
      for (let p = 0; p < lum.length; p++) varSum += (lum[p] - mean) ** 2;
      const std = Math.max(8, Math.sqrt(varSum / lum.length));
      for (let p = 0; p < lum.length; p++) lum[p] = (lum[p] - mean) / std;

      const vec = [];
      const cell = 8; // 4x4 grid = 16 cells * 4 features = 64 floats
      for (let gyCell = 0; gyCell < 4; gyCell++) {
        for (let gxCell = 0; gxCell < 4; gxCell++) {
          let cMean = 0;
          let gradX = 0;
          let gradY = 0;
          let contrast = 0;
          const cnt = cell * cell;
          for (let dy = 0; dy < cell; dy++) {
            const py = gyCell * cell + dy;
            for (let dx = 0; dx < cell; dx++) {
              const px = gxCell * cell + dx;
              const idx = py * size + px;
              cMean += lum[idx];
              const right = px < size - 1 ? lum[idx + 1] : lum[idx];
              const left = px > 0 ? lum[idx - 1] : lum[idx];
              const down = py < size - 1 ? lum[idx + size] : lum[idx];
              const up = py > 0 ? lum[idx - size] : lum[idx];
              gradX += (right - left) * 0.5;
              gradY += (down - up) * 0.5;
              contrast += Math.abs(lum[idx]);
            }
          }
          vec.push(cMean / cnt, gradX / cnt, gradY / cnt, contrast / cnt);
        }
      }

      let normSq = 0;
      for (let i = 0; i < vec.length; i++) normSq += vec[i] * vec[i];
      const norm = Math.max(1e-6, Math.sqrt(normSq));
      return vec.map(v => Number((v / norm).toFixed(5)));
    },

    /**
     * Multi-frame live face verification & anti-spoof liveness burst capture.
     */
    async runLivenessAndCapture(videoEl, opts = {}) {
      const totalFrames = Number(opts.frames || 6);
      const intervalMs = Number(opts.intervalMs || 180);
      const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};

      const captures = [];
      const failures = [];
      for (let step = 0; step < totalFrames; step++) {
        const res = await this.analyzeVideoFrame(videoEl);
        onProgress(step + 1, totalFrames, res);
        if (res.ok) {
          const desc = this.extractDescriptor(res.canvas, res.faceBox);
          captures.push({ ...res, descriptor: desc });
        } else {
          failures.push(res);
        }
        if (step < totalFrames - 1) {
          await new Promise(r => setTimeout(r, intervalMs));
        }
      }

      // Require at least half of the burst frames to succeed (noise resilience against momentary camera jitter)
      const minRequired = Math.max(1, Math.ceil(totalFrames * 0.5));
      if (captures.length < minRequired) {
        const primaryFail = failures[failures.length - 1] || failures[0] || {};
        return {
          ok: false,
          code: primaryFail.status || 'NO_FACE',
          faceCount: primaryFail.faceCount || 0,
          livenessPassed: false,
          livenessScore: 0,
          qualityScore: primaryFail.qualityScore || 0,
          error: primaryFail.error || 'Face capture validation failed. Ensure only one person is centered in frame.'
        };
      }

      // Compute inner-face temporal variation across frames (reject frozen static printouts)
      const w = 240;
      const h = 180;
      let totalInnerDelta = 0;
      let deltaSamples = 0;
      let maxSceneJump = 0;

      for (let f = 1; f < captures.length; f++) {
        const prev = captures[f - 1];
        const curr = captures[f];
        const box = curr.faceBox;
        const x0 = clamp(Math.floor(box.x + box.w * 0.15), 0, w - 1);
        const x1 = clamp(Math.floor(box.x + box.w * 0.85), x0 + 1, w);
        const y0 = clamp(Math.floor(box.y + box.h * 0.18), 0, h - 1);
        const y1 = clamp(Math.floor(box.y + box.h * 0.82), y0 + 1, h);

        let innerSum = 0;
        let innerPx = 0;
        for (let py = y0; py < y1; py++) {
          for (let px = x0; px < x1; px++) {
            const idx = py * w + px;
            innerSum += Math.abs(curr.gray[idx] - prev.gray[idx]);
            innerPx++;
          }
        }
        const avgInner = innerPx > 0 ? (innerSum / innerPx) : 0;
        totalInnerDelta += avgInner;
        deltaSamples++;
        if (avgInner > maxSceneJump) maxSceneJump = avgInner;
      }

      const meanMotion = deltaSamples > 0 ? totalInnerDelta / deltaSamples : 0;
      const avgQuality = Math.round(captures.reduce((acc, c) => acc + c.qualityScore, 0) / captures.length);

      // Static photo check: zero micro-motion indicates printed photo or frozen buffer
      // Sudden splice check: extreme full-face jump > 52 indicates swapped video replay
      const isTooStatic = meanMotion < 0.20;
      const isSpliced = maxSceneJump > 56;
      const livenessPassed = !isTooStatic && !isSpliced && avgQuality >= 25;

      let livenessScore = 0;
      if (isTooStatic) {
        livenessScore = Math.round(clamp((meanMotion / 0.20) * 40, 0, 40));
      } else if (isSpliced) {
        livenessScore = 30;
      } else {
        const motionContribution = clamp(((meanMotion - 0.20) / 3.0) * 35, 15, 35);
        const qualityContribution = clamp((avgQuality / 100) * 65, 35, 65);
        livenessScore = Math.round(clamp(motionContribution + qualityContribution, 55, 99));
      }

      if (!livenessPassed) {
        return {
          ok: false,
          code: 'LIVENESS_FAILED',
          faceCount: 1,
          livenessPassed: false,
          livenessScore,
          qualityScore: avgQuality,
          error: isTooStatic
            ? 'Liveness verification failed: static photo or motionless image detected. Blink or slightly move your head naturally.'
            : (isSpliced
              ? 'Liveness verification failed: abrupt scene splice detected. Keep only your live face centered.'
              : 'Liveness verification failed due to poor capture quality. Retry in clearer lighting.')
        };
      }

      // Average L2-normalized descriptor across burst frames
      const avgVec = new Array(64).fill(0);
      captures.forEach(c => {
        for (let i = 0; i < 64; i++) avgVec[i] += c.descriptor[i];
      });
      let normSq = 0;
      for (let i = 0; i < 64; i++) normSq += avgVec[i] * avgVec[i];
      const norm = Math.max(1e-6, Math.sqrt(normSq));
      const finalDesc = avgVec.map(v => Number((v / norm).toFixed(5)));

      return {
        ok: true,
        faceCount: 1,
        livenessPassed: true,
        livenessScore,
        qualityScore: avgQuality,
        meanMotion: Number(meanMotion.toFixed(2)),
        descriptor: finalDesc
      };
    }
  };

  if (typeof window !== 'undefined') {
    window.HrFaceGeo = HrFaceGeo;
  }
})();
