'use strict';

/* ═══════════════════════ constants ═══════════════════════ */

const MAX_EDGE      = 2000;   // normalize everything to this, Cricut needs no more
const TRACE_EDGE    = 1500;   // trace at least this big: small text is unreadable otherwise
const MAX_UPSCALE   = 4;      // past this we're inventing detail that isn't there
const CRICUT_PATHS  = 5000;   // hard upload limit in Design Space
const MIN_FEATURE_IN = 0.035; // slivers below this are unweedable in vinyl

/* ═══════════════════════ elements ════════════════════════ */

const $ = (id) => document.getElementById(id);
const el = {
  drop: $('drop'), browse: $('browse'),
  work: $('work'), workImg: $('workImg'), workLabel: $('workLabel'),
  result: $('result'), view: $('view'), checker: $('checker'),
  svgHost: $('svgHost'), pngHost: $('pngHost'), meta: $('meta'),
  dock: $('dock'), readout: $('readout'),
  optWidth: $('optWidth'), optDetail: $('optDetail'), optTol: $('optTol'),
  widthIn: $('widthIn'), colorsIn: $('colorsIn'), tolIn: $('tolIn'), tolVal: $('tolVal'),
  again: $('again'), bgBtn: $('bgBtn'), saveBtn: $('saveBtn'), saveLabel: $('saveLabel'),
  toast: $('toast'), toastMsg: $('toastMsg'), updatePill: $('updatePill')
};

/* ═══════════════════════ state ═══════════════════════════ */

const S = {
  name: 'image',
  canvas: null,     // normalized source, never mutated
  mode: 'svg',      // 'svg' | 'png'
  svg: '',          // sanitized svg text
  pngBlob: null,
  busy: false
};

/* ═══════════════════════ helpers ═════════════════════════ */

let toastTimer;
function toast(msg, bad) {
  clearTimeout(toastTimer);
  el.toastMsg.textContent = msg;
  el.toast.classList.toggle('bad', !!bad);
  el.toast.hidden = false;
  requestAnimationFrame(() => el.toast.classList.add('on'));
  toastTimer = setTimeout(() => {
    el.toast.classList.remove('on');
    setTimeout(() => { el.toast.hidden = true; }, 320);
  }, bad ? 4200 : 2300);
}

function show(panel) {
  for (const p of ['drop', 'work', 'result']) el[p].hidden = (p !== panel);
}

const stem = (n) => n.replace(/\.[^.]+$/, '') || 'image';

// 4 not 4.00, 2.97 not 2.9714
const fmtIn = (v) => (Math.round(v * 100) / 100).toString();

/* ═══════════════════ load + normalize ════════════════════ */

async function loadBitmap(src) {
  const bmp = await createImageBitmap(src);
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));

  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return c;
}

/* Small images (phone screenshots, saved JPEGs) have too few pixels for the
   tracer to resolve letterforms. Upscale for tracing only — the PNG path keeps
   the true resolution. */
function traceCanvas(src) {
  const longest = Math.max(src.width, src.height);
  if (longest >= TRACE_EDGE) return src;

  const k = Math.min(MAX_UPSCALE, TRACE_EDGE / longest);
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * k);
  c.height = Math.round(src.height * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/* How much of the image is flat colour. Crisp vector-like art sits near 1.0;
   photos, screenshots and JPEG-compressed text sit well below it. The two need
   opposite tracer settings, so this picks between them without asking. */
function flatness(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  const d = ctx.getImageData(0, 0, w, h).data;
  const step = Math.max(2, Math.round(Math.max(w, h) / 600));
  let uniform = 0, total = 0;
  const same = (a, b) =>
    Math.abs(d[a] - d[b]) < 10 && Math.abs(d[a + 1] - d[b + 1]) < 10 && Math.abs(d[a + 2] - d[b + 2]) < 10;
  for (let y = 0; y < h - step; y += step) {
    for (let x = 0; x < w - step; x += step) {
      const i = (y * w + x) * 4;
      if (same(i, (y * w + x + step) * 4) && same(i, ((y + step) * w + x) * 4)) uniform++;
      total++;
    }
  }
  return total ? uniform / total : 1;
}

/* Is this essentially two-tone monochrome art — text, line art, a silhouette?
   Those trace far better in binary mode, which thresholds cleanly, than by
   colour clustering, which turns antialiased letter edges into mush.

   Two tests, both required. Luminance alone is not enough: two different hues
   can share a luminance and look like one peak. Saturation alone is not enough
   either: a greyscale photograph is monochrome but not two-tone. Requiring both
   keeps this to the case binary mode actually wins — and a coloured two-colour
   logo still traces fine as colour, so there is no cost to being conservative. */
function isTwoTone(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  const d = ctx.getImageData(0, 0, w, h).data;

  const BINS = 32;
  const hist = new Float64Array(BINS);
  const stride = Math.max(1, Math.round(Math.max(w, h) / 500)) * 4;
  let n = 0, satSum = 0;

  for (let i = 0; i < d.length; i += stride) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    satSum += mx ? (mx - mn) / mx : 0;
    hist[Math.min(BINS - 1, Math.floor(((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) * BINS))]++;
    n++;
  }
  if (!n) return false;

  // Colourful art is never a binary-mode candidate.
  if (satSum / n > 0.12) return false;

  let p1 = 0;
  for (let i = 1; i < BINS; i++) if (hist[i] > hist[p1]) p1 = i;
  let p2 = -1;
  for (let i = 0; i < BINS; i++) {
    if (Math.abs(i - p1) < 4) continue;
    if (p2 < 0 || hist[i] > hist[p2]) p2 = i;
  }
  if (p2 < 0) return false;

  let covered = 0;
  for (let i = 0; i < BINS; i++) {
    if (Math.abs(i - p1) <= 2 || Math.abs(i - p2) <= 2) covered += hist[i];
  }
  return covered / n >= 0.9;
}

/* vtracer's binary mode calls dark pixels the subject. On light-on-dark art
   that is backwards, so flip it first. */
function invert(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2];
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/* The actual backdrop colour, read from the edges of the image. Used to spot
   the traced background slab whatever colour it is — white, black or coloured. */
function edgeColor(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  const pts = [
    [1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2],
    [w >> 1, 1], [w >> 1, h - 2], [1, h >> 1], [w - 2, h >> 1]
  ];
  let r = 0, g = 0, b = 0;
  for (const [x, y] of pts) {
    const d = ctx.getImageData(x, y, 1, 1).data;
    r += d[0]; g += d[1]; b += d[2];
  }
  return [r / pts.length, g / pts.length, b / pts.length];
}

const canvasToBlob = (c, type = 'image/png') =>
  new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type));

/* ═══════════════════ Cricut sanitizer ════════════════════ */
/* vtracer gives correct geometry but not a Cricut-shaped file.
   This is the part that decides whether Design Space accepts it. */

function sanitize(rawSvg, widthInches, binary) {
  const doc = new DOMParser().parseFromString(rawSvg, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.nodeName === 'parsererror') throw new Error('tracer returned invalid SVG');

  const srcW = parseFloat(root.getAttribute('width'))  || S.canvas.width;
  const srcH = parseFloat(root.getAttribute('height')) || S.canvas.height;
  // srcW/srcH come from the traced (possibly upscaled) canvas; the viewBox uses
  // them directly, and the inch size is set from them, so scale stays correct.

  // Design Space chokes on these outright.
  for (const bad of ['text', 'image', 'clipPath', 'mask', 'pattern', 'style', 'filter', 'use'])
    doc.querySelectorAll(bad).forEach((n) => n.remove());

  let paths = [...doc.querySelectorAll('path')];

  // A stroke with no fill makes Design Space render the whole shape black.
  for (const p of paths) {
    p.removeAttribute('stroke');
    p.removeAttribute('stroke-width');
    p.removeAttribute('style');
    p.removeAttribute('opacity');
    if (!p.getAttribute('fill')) p.setAttribute('fill', '#000000');
  }

  // Measure offscreen so we can judge area and find the background slab.
  const probe = doc.documentElement.cloneNode(true);
  const holder = document.createElement('div');
  holder.setAttribute('aria-hidden', 'true');
  holder.style.cssText = 'position:fixed;left:-99999px;top:0;width:0;height:0;overflow:hidden';
  holder.appendChild(probe);
  document.body.appendChild(holder);

  const probePaths = [...probe.querySelectorAll('path')];
  const boxes = probePaths.map((p) => { try { return p.getBBox(); } catch { return null; } });

  const pxPerIn = srcW / Math.max(0.25, widthInches);
  const minPx = MIN_FEATURE_IN * pxPerIn;

  const rgb = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  };
  const bg = edgeColor(S.canvas);
  const nearBg = (hex) => {
    const c = rgb(hex);
    if (!c) return false;
    return Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]) < 64;
  };

  let droppedBg = 0, droppedTiny = 0;
  const keep = [];

  probePaths.forEach((p, i) => {
    const box = boxes[i];
    const fill = p.getAttribute('fill');

    // Anything in the backdrop colour is background — the big slab and the
    // antialiasing fragments around the artwork alike. Dropping only the slab
    // leaves confetti in a second layer.
    // In binary mode every shape shares one fill, so colour says nothing about
    // what is background — dropping by colour would delete the whole drawing.
    if (!binary && probePaths.length > 1 && nearBg(fill)) {
      droppedBg++;
      return;
    }

    // Unweedable slivers.
    if (box && probePaths.length > 1 && Math.max(box.width, box.height) < minPx) {
      droppedTiny++;
      return;
    }

    keep.push({ d: p.getAttribute('d'), fill: fill || '#000000' });
  });

  holder.remove();

  if (!keep.length) throw new Error('nothing left to cut — try fewer colors');

  // One <g> per colour. Design Space turns each group into a layer,
  // which is the paid "Convert to Layers" feature, for free.
  const byColor = new Map();
  for (const k of keep) {
    if (!byColor.has(k.fill)) byColor.set(k.fill, []);
    byColor.get(k.fill).push(k.d);
  }

  const inW = Math.max(0.25, widthInches);
  const inH = +(inW * (srcH / srcW)).toFixed(4);

  let out = '<?xml version="1.0" encoding="UTF-8"?>\n';
  out += `<svg xmlns="http://www.w3.org/2000/svg" version="1.1"`;
  out += ` width="${inW}in" height="${inH}in" viewBox="0 0 ${srcW} ${srcH}">\n`;
  let li = 0;
  for (const [fill, ds] of byColor) {
    out += `<g id="layer${++li}" fill="${fill}">`;
    for (const d of ds) out += `<path fill="${fill}" d="${d}"/>`;
    out += '</g>\n';
  }
  out += '</svg>\n';

  return {
    svg: out,
    paths: keep.length,
    colors: byColor.size,
    droppedBg, droppedTiny,
    inW, inH,
    overLimit: keep.length > CRICUT_PATHS
  };
}

/* ═════════════════════ background removal ════════════════ */
/* Border-seeded flood fill with feathered, de-fringed edges.
   Built for clipart / logos / graphics on a solid-ish background. */

function removeBackground(srcCanvas, tol) {
  const w = srcCanvas.width, h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h);
  const px = img.data;

  // Dominant border colour, quantized so noise doesn't split the vote.
  const votes = new Map();
  const vote = (x, y) => {
    const i = (y * w + x) * 4;
    if (px[i + 3] < 8) return;
    const k = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
    votes.set(k, (votes.get(k) || 0) + 1);
  };
  for (let x = 0; x < w; x++) { vote(x, 0); vote(x, h - 1); }
  for (let y = 0; y < h; y++) { vote(0, y); vote(w - 1, y); }

  let best = -1, bestN = -1;
  for (const [k, n] of votes) if (n > bestN) { bestN = n; best = k; }
  if (best < 0) return { canvas: srcCanvas, removed: 0 };

  // Average the real pixels in the winning bucket for an exact reference.
  let br = 0, bg = 0, bb = 0, bn = 0;
  const inBucket = (i) =>
    (((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4)) === best;
  const tally = (x, y) => {
    const i = (y * w + x) * 4;
    if (px[i + 3] >= 8 && inBucket(i)) { br += px[i]; bg += px[i + 1]; bb += px[i + 2]; bn++; }
  };
  for (let x = 0; x < w; x++) { tally(x, 0); tally(x, h - 1); }
  for (let y = 0; y < h; y++) { tally(0, y); tally(w - 1, y); }
  br = br / bn; bg = bg / bn; bb = bb / bn;

  const hard = tol;            // inside this -> background
  const soft = tol * 1.9;      // between -> partial alpha
  const dist = (i) => Math.hypot(px[i] - br, px[i + 1] - bg, px[i + 2] - bb);

  // Flood fill inward from every border pixel that matches.
  const state = new Uint8Array(w * h); // 0 untouched, 1 queued/out, 2 edge
  const stack = new Int32Array(w * h);
  let sp = 0;

  const seed = (p) => {
    if (state[p]) return;
    const i = p * 4;
    if (px[i + 3] < 8 || dist(i) <= soft) { state[p] = 1; stack[sp++] = p; }
  };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }

  let removed = 0;
  while (sp > 0) {
    const p = stack[--sp];
    const i = p * 4;
    const d = dist(i);

    if (px[i + 3] < 8 || d <= hard) {
      px[i + 3] = 0;                     // fully background
      removed++;
    } else {
      // Feather: partial transparency across the antialiased rim.
      const a = Math.min(1, Math.max(0, (d - hard) / (soft - hard)));
      const na = Math.round(a * 255);
      if (na < px[i + 3]) {
        // De-fringe: unmix the background out of the kept colour so there's
        // no pale halo around the shape once it's on a different material.
        if (a > 0.03) {
          px[i]     = Math.min(255, Math.max(0, (px[i]     - (1 - a) * br) / a));
          px[i + 1] = Math.min(255, Math.max(0, (px[i + 1] - (1 - a) * bg) / a));
          px[i + 2] = Math.min(255, Math.max(0, (px[i + 2] - (1 - a) * bb) / a));
        }
        px[i + 3] = na;
      }
      state[p] = 2;
      if (a > 0.55) continue;            // solid enough to stop spreading
    }

    const x = p % w, y = (p - x) / w;
    if (x > 0)     seed(p - 1);
    if (x < w - 1) seed(p + 1);
    if (y > 0)     seed(p - w);
    if (y < h - 1) seed(p + w);
  }

  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d').putImageData(img, 0, 0);
  return { canvas: out, removed };
}

/* ═══════════════════════ pipeline ════════════════════════ */

async function convert(source, name) {
  S.name = stem(name || 'image');
  S.mode = 'svg';
  S.pngBlob = null;

  el.workLabel.textContent = 'Reading edges';
  show('work');
  el.dock.hidden = true;
  el.readout.classList.remove('on');

  try {
    S.canvas = await loadBitmap(source);
  } catch {
    show('drop');
    return toast("Couldn't read that image", true);
  }

  // Two-tone art (text, line art, silhouettes) traces far better in binary
  // mode. Set the control rather than overriding it, so it can be changed.
  if (isTwoTone(S.canvas)) el.colorsIn.value = 1;

  el.workImg.src = S.canvas.toDataURL('image/png');
  el.readout.textContent = `${S.name}  ${S.canvas.width}x${S.canvas.height}`;
  el.readout.classList.add('on');

  await trace();
}

async function trace() {
  const colors = Math.max(1, Math.min(12, +el.colorsIn.value || 4));
  const widthIn = Math.max(0.25, Math.min(23, +el.widthIn.value || 4));

  el.workLabel.textContent = colors === 1 ? 'Tracing outline' : 'Separating colors';
  show('work');

  let tc = traceCanvas(S.canvas);

  // Binary mode needs dark-subject-on-light; flip light-on-dark art first.
  const binary = colors === 1;
  if (binary) {
    const e = edgeColor(S.canvas);
    const bgLum = (0.2126 * e[0] + 0.7152 * e[1] + 0.0722 * e[2]) / 255;
    if (bgLum < 0.5) tc = invert(tc);
  }

  const blob = await canvasToBlob(tc);
  const bytes = await blob.arrayBuffer();

  // Flat art and noisy art want opposite settings. On flat art a big speckle
  // filter removes the antialiasing rings between colour regions; on a noisy
  // JPEG that same filter eats the thin strokes of letters.
  const longest = Math.max(tc.width, tc.height);
  const flat = flatness(S.canvas) >= 0.95;
  const speckle = Math.max(4, Math.round(longest / (flat ? 110 : 280)));
  const simplify = flat ? 0.9 : 0.6;

  const opts = colors === 1
    ? { clustering: 'bw', adaptive: true, mode: 'spline', filterSpeckle: speckle, simplify, pathPrecision: 2 }
    : { maxColors: colors, mode: 'spline', filterSpeckle: speckle, simplify, pathPrecision: 2, optimize: 2 };

  let raw;
  try {
    raw = await window.cutline.trace(bytes, opts);
  } catch (err) {
    show('drop');
    return toast(`Trace failed: ${err.message}`, true);
  }

  let res;
  try {
    res = sanitize(raw, widthIn, binary);
  } catch (err) {
    show('drop');
    return toast(err.message, true);
  }

  S.svg = res.svg;
  S.mode = 'svg';
  paintSvg(res);
}

/* ═══════════════════════ painting ════════════════════════ */

function paintSvg(res) {
  el.checker.classList.add('on');
  el.pngHost.hidden = true;
  el.svgHost.hidden = false;
  el.svgHost.classList.remove('draw');
  el.svgHost.innerHTML = res.svg.replace(/<\?xml[^>]*\?>\s*/, '');

  // Signature moment: each path draws its own outline, then the fill arrives.
  const paths = el.svgHost.querySelectorAll('path');
  if (paths.length <= 900) {
    paths.forEach((p, i) => {
      let len = 0;
      try { len = p.getTotalLength(); } catch { len = 0; }
      if (!len) return;
      p.style.setProperty('--len', len);
      p.style.strokeDasharray = `${len} ${len}`;
      p.style.animationDelay = `${Math.min(i * 22, 420)}ms`;
    });
    void el.svgHost.offsetWidth;
    el.svgHost.classList.add('draw');
  }

  const bits = [
    `<b>${res.paths}</b> paths`,
    `<b>${res.colors}</b> ${res.colors === 1 ? 'layer' : 'layers'}`,
    `<b>${fmtIn(res.inW)}&times;${fmtIn(res.inH)}</b> in`
  ];
  if (res.droppedBg)   bits.push(`background removed`);
  if (res.droppedTiny) bits.push(`<b>${res.droppedTiny}</b> slivers dropped`);
  if (res.overLimit)   bits.push(`<span class="warn">over Cricut's ${CRICUT_PATHS}-path limit &mdash; use fewer colors</span>`);
  el.meta.innerHTML = bits.join('<span class="sep">/</span>');

  el.saveLabel.textContent = 'Save SVG';
  el.bgBtn.textContent = 'Remove background';
  el.optDetail.hidden = false;
  el.optWidth.hidden = false;
  el.optTol.hidden = true;

  show('result');
  el.dock.hidden = false;
}

async function paintPng() {
  const tol = +el.tolIn.value || 32;
  el.workLabel.textContent = 'Separating subject';
  show('work');
  el.dock.hidden = true;

  await new Promise((r) => setTimeout(r, 60)); // let the frame paint

  let out;
  try {
    out = removeBackground(S.canvas, tol);
  } catch (err) {
    paintSvg(sanitize(S.svg, +el.widthIn.value || 4));
    return toast(`Background removal failed: ${err.message}`, true);
  }

  S.pngBlob = await canvasToBlob(out.canvas);
  S.mode = 'png';

  el.svgHost.classList.remove('draw');
  el.svgHost.hidden = true;
  el.pngHost.hidden = false;
  if (el.pngHost.src.startsWith('blob:')) URL.revokeObjectURL(el.pngHost.src);
  el.pngHost.src = URL.createObjectURL(S.pngBlob);
  el.checker.classList.add('on');

  const pct = Math.round((out.removed / (out.canvas.width * out.canvas.height)) * 100);
  el.meta.innerHTML = [
    `<b>${out.canvas.width}&times;${out.canvas.height}</b> px`,
    `<b>${pct}%</b> cleared`,
    'transparent PNG'
  ].join('<span class="sep">/</span>');

  el.saveLabel.textContent = 'Save PNG';
  el.bgBtn.textContent = 'Back to SVG';
  el.optDetail.hidden = true;
  el.optWidth.hidden = true;
  el.optTol.hidden = false;

  show('result');
  el.dock.hidden = false;
}

/* ═══════════════════════ actions ═════════════════════════ */

async function save() {
  if (S.busy) return;
  S.busy = true;
  el.saveBtn.classList.add('busy');
  el.saveBtn.disabled = true;

  try {
    const r = S.mode === 'svg'
      ? await window.cutline.save(`${S.name}-cutline.svg`, 'svg', S.svg)
      : await window.cutline.save(`${S.name}-cutout.png`, 'png', await S.pngBlob.arrayBuffer());

    if (r.saved) toast(`Saved ${r.filePath.split('/').pop().split('\\').pop()}`);
  } catch (err) {
    toast(`Save failed: ${err.message}`, true);
  } finally {
    S.busy = false;
    el.saveBtn.classList.remove('busy');
    el.saveBtn.disabled = false;
  }
}

function reset() {
  S.canvas = null; S.svg = ''; S.pngBlob = null; S.mode = 'svg';
  if (el.pngHost.src.startsWith('blob:')) URL.revokeObjectURL(el.pngHost.src);
  el.pngHost.removeAttribute('src');
  el.svgHost.innerHTML = '';
  el.readout.classList.remove('on');
  el.dock.hidden = true;
  el.drop.dataset.state = 'idle';
  show('drop');
}

/* ═══════════════════════ wiring ══════════════════════════ */

el.browse.addEventListener('click', async () => {
  const picked = await window.cutline.pickImage();
  if (picked) convert(new Blob([picked.bytes]), picked.name);
});

el.again.addEventListener('click', reset);

el.bgBtn.addEventListener('click', () => {
  if (S.mode === 'svg') paintPng();
  else trace();
});

el.saveBtn.addEventListener('click', save);

el.tolIn.addEventListener('input', () => { el.tolVal.textContent = el.tolIn.value; });
el.tolIn.addEventListener('change', () => { if (S.mode === 'png') paintPng(); });

let reTrace;
for (const input of [el.colorsIn, el.widthIn]) {
  input.addEventListener('change', () => {
    if (!S.canvas || S.mode !== 'svg') return;
    clearTimeout(reTrace);
    reTrace = setTimeout(trace, 120);
  });
}

/* drag + drop */
let depth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  if (++depth === 1 && !el.drop.hidden) el.drop.dataset.state = 'over';
});
window.addEventListener('dragover', (e) => { e.preventDefault(); });
window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  if (--depth <= 0) { depth = 0; el.drop.dataset.state = 'idle'; }
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  depth = 0;
  el.drop.dataset.state = 'idle';
  const f = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith('image/'));
  if (f) convert(f, f.name);
  else toast('That file is not an image', true);
});

/* paste straight from the clipboard */
window.addEventListener('paste', (e) => {
  const item = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith('image/'));
  if (!item) return;
  const f = item.getAsFile();
  if (f) convert(f, f.name || 'pasted.png');
});

/* keyboard */
window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key === 's' && !el.dock.hidden) { e.preventDefault(); save(); }
  if (mod && e.key === 'o') { e.preventDefault(); el.browse.click(); }
  if (e.key === 'Escape' && !el.dock.hidden) reset();
});

/* an update finished downloading in the background */
window.cutline.onUpdateReady((version) => {
  el.updatePill.textContent = `Update ${version} ready \u00b7 Restart`;
  el.updatePill.hidden = false;
});
el.updatePill.addEventListener('click', () => window.cutline.installUpdate());
