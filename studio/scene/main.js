import * as THREE from 'three';

// Generic documentary scene for any uploaded script.
// Deterministic: every visual is a pure function of time t (seconds).
const QP = new URLSearchParams(location.search);
const WIDE = QP.get('wide') === '1';
const W = WIDE ? 1920 : 1080, H = WIDE ? 1080 : 1920;
const JOB = QP.get('job') || 'demo';
const RS = parseFloat(QP.get('rs') || '1');
const AA = QP.get('aa') !== '0';
const GOLD = '#ffd23a';

const data = await (await fetch(`./jobs/${JOB}.json`, { cache: 'no-store' })).json();
const DURATION = data.duration;
const CUES = data.cues;
const SECTIONS = data.sections;
const TITLE = data.title || 'Untitled film';
const HINDI = data.language === 'hindi';

await document.fonts.load(`900 100px "Noto Sans Devanagari"`);
await document.fonts.load(`800 92px "Noto Sans Devanagari"`);
await document.fonts.ready;

// ---------------- renderer ----------------
const canvas = document.getElementById('c');
canvas.style.width = W + 'px';
canvas.style.height = H + 'px';
document.documentElement.style.width = W + 'px';
document.documentElement.style.height = H + 'px';
document.body.style.width = W + 'px';
document.body.style.height = H + 'px';
const renderer = new THREE.WebGLRenderer({ canvas, antialias: AA, preserveDrawingBuffer: true });
renderer.setPixelRatio(RS);
renderer.setSize(W, H, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04060b);
scene.fog = new THREE.Fog(0x04060b, 18, 56);

const camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 400);

// ---------------- helpers ----------------
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const v = clamp((x - a) / (b - a), 0, 1);
  return v * v * (3 - 2 * v);
};
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(1931);

function panelTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 680;
  const x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 512, 680);
  bg.addColorStop(0, '#1a2436');
  bg.addColorStop(1, '#070b12');
  x.fillStyle = bg; x.fillRect(0, 0, 512, 680);
  x.strokeStyle = 'rgba(255,210,58,0.55)'; x.lineWidth = 6;
  x.strokeRect(16, 16, 480, 648);
  x.fillStyle = 'rgba(210,225,255,0.20)';
  for (let i = 0; i < 16; i++) {
    const w = 90 + ((i * 137) % 300);
    x.fillRect(52, 90 + i * 34, w, 12);
  }
  x.fillStyle = 'rgba(255,210,58,0.30)';
  x.fillRect(52, 620, 180, 14);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function discTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,235,190,0.55)');
  g.addColorStop(1, 'rgba(255,220,150,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------- lights ----------------
scene.add(new THREE.HemisphereLight(0x93b6ff, 0x0a1020, 0.55));
const keyLight = new THREE.PointLight(0xffc65a, 34, 55, 2);
keyLight.position.set(6, 7, 8);
scene.add(keyLight);
const rimLight = new THREE.PointLight(0x4f8dff, 45, 70, 2);
rimLight.position.set(-9, 5, -8);
scene.add(rimLight);
const sun = new THREE.DirectionalLight(0xfff1d8, 1.1);
sun.position.set(-6, 14, 6);
scene.add(sun);

// ---------------- set ----------------
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(240, 240),
  new THREE.MeshStandardMaterial({ color: 0x080c14, roughness: 0.45, metalness: 0.55 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.02;
scene.add(floor);

// glowing core
const core = new THREE.Mesh(
  new THREE.SphereGeometry(0.72, 32, 24),
  new THREE.MeshBasicMaterial({ color: 0xffe6bc, toneMapped: false })
);
core.position.set(0, 3.1, 0);
scene.add(core);
const halo = new THREE.Sprite(new THREE.SpriteMaterial({
  map: discTexture(), color: 0xffc98a, transparent: true, opacity: 0.5,
  blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
}));
halo.scale.set(7.5, 7.5, 1);
halo.position.copy(core.position);
scene.add(halo);

// orbital rings
const ringGroup = new THREE.Group();
ringGroup.position.copy(core.position);
scene.add(ringGroup);
const rings = [];
[[4.2, 0xffc65a, 0.9], [6.4, 0x6f9dff, 0.75], [9.0, 0xc9a7ff, 0.45]].forEach(([r, col, op], i) => {
  const m = new THREE.Mesh(
    new THREE.TorusGeometry(r, 0.018, 8, 160),
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  m.rotation.x = Math.PI / 2 - 0.35 + i * 0.28;
  m.rotation.z = i * 0.6;
  ringGroup.add(m);
  rings.push({ mesh: m, speed: 0.05 + i * 0.03, baseX: m.rotation.x });
});

// floating archive panels
const panelTex = panelTexture();
const panels = [];
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2 + 0.3;
  const rad = 11 + rnd() * 6;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(3.0, 4.0),
    new THREE.MeshStandardMaterial({
      map: panelTex, color: 0xffffff, roughness: 0.35, metalness: 0.35,
      transparent: true, opacity: 0.5, side: THREE.DoubleSide,
      emissive: 0x274063, emissiveIntensity: 0.28,
    })
  );
  m.position.set(Math.cos(a) * rad, 2.2 + rnd() * 7, Math.sin(a) * rad);
  m.lookAt(0, 3, 0);
  scene.add(m);
  panels.push({ mesh: m, y0: m.position.y, phase: rnd() * 6.283, amp: 0.25 + rnd() * 0.5, speed: 0.25 + rnd() * 0.4 });
}

// light shafts
const shaftMat = new THREE.MeshBasicMaterial({
  color: 0xbcd2ff, transparent: true, opacity: 0.028,
  blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
for (let i = 0; i < 6; i++) {
  const shaft = new THREE.Mesh(new THREE.ConeGeometry(3.4, 30, 24, 1, true), shaftMat);
  const a = (i / 6) * Math.PI * 2;
  shaft.position.set(Math.cos(a) * 16, 12, Math.sin(a) * 16);
  shaft.rotation.z = Math.cos(a) * 0.16;
  shaft.rotation.x = Math.sin(a) * 0.16;
  scene.add(shaft);
}

// distant pillars
const pillarMat = new THREE.MeshStandardMaterial({ color: 0x10182a, roughness: 0.8, metalness: 0.2 });
for (let i = 0; i < 14; i++) {
  const a = (i / 14) * Math.PI * 2;
  const h = 5 + rnd() * 7;
  const p = new THREE.Mesh(new THREE.BoxGeometry(1.1, h, 1.1), pillarMat);
  p.position.set(Math.cos(a) * 25, h / 2, Math.sin(a) * 25);
  scene.add(p);
}

// dust
const DUST_N = 1600;
const dustPos = new Float32Array(DUST_N * 3);
for (let i = 0; i < DUST_N; i++) {
  dustPos[i * 3] = (rnd() - 0.5) * 60;
  dustPos[i * 3 + 1] = rnd() * 22;
  dustPos[i * 3 + 2] = (rnd() - 0.5) * 60;
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
  color: 0xcfdcff, size: 0.045, transparent: true, opacity: 0.45,
  blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
}));
scene.add(dust);

// ---------------- timing ----------------
function sectionAt(t) {
  let idx = 0;
  for (let i = 0; i < SECTIONS.length; i++) if (t >= SECTIONS[i].t0 - 0.001) idx = i;
  return idx;
}
function cueAt(t) {
  // cues are sorted; linear scan is fine for a few hundred
  for (let i = 0; i < CUES.length; i++) if (t < CUES[i].t1) return CUES[i];
  return null;
}

function update(t) {
  const si = sectionAt(t);
  const sec = SECTIONS[si] || { t0: 0, t1: DURATION };
  const k = clamp((t - sec.t0) / Math.max(1, sec.t1 - sec.t0), 0, 1);
  const a = si * 1.17 + k * 0.62;
  const r = 16.5 + 2.6 * Math.sin(si * 1.7 + 0.4);
  const y = 3.0 + 1.5 * Math.sin(si * 0.9 + 0.7);
  camera.position.set(Math.cos(a) * r, y + 0.35 * Math.sin(t * 0.35), Math.sin(a) * r);
  camera.lookAt(0, 2.6 + 0.3 * Math.sin(t * 0.2), 0);
  camera.fov = 40 + 3 * Math.sin(si * 1.3);
  camera.updateProjectionMatrix();

  const pulse = 1 + 0.09 * Math.sin(t * 2.1) + 0.04 * Math.sin(t * 5.7);
  core.scale.setScalar(pulse);
  halo.scale.setScalar(7.5 * pulse);
  keyLight.intensity = 30 + 8 * Math.sin(t * 1.7);

  ringGroup.rotation.y = t * 0.06;
  rings.forEach((r2, i) => {
    r2.mesh.rotation.z = i * 0.6 + t * r2.speed;
    r2.mesh.rotation.x = r2.baseX + 0.08 * Math.sin(t * 0.4 + i);
  });

  panels.forEach((p) => {
    p.mesh.position.y = p.y0 + p.amp * Math.sin(t * p.speed + p.phase);
    p.mesh.rotation.y += 0.0;
    p.mesh.lookAt(0, 3 + 0.4 * Math.sin(t * 0.3 + p.phase), 0);
  });

  dust.rotation.y = t * 0.012;
  dust.position.y = Math.sin(t * 0.25) * 0.4;

  renderer.render(scene, camera);
}

// ---------------- 2D composition ----------------
const grabHi = document.createElement('canvas');
grabHi.width = W; grabHi.height = H;
const grabCtx = grabHi.getContext('2d');

const grain = (() => {
  const c = document.createElement('canvas');
  c.width = 270; c.height = 480;
  const x = c.getContext('2d');
  const img = x.createImageData(c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 120 + Math.random() * 135;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 26;
  }
  x.putImageData(img, 0, 0);
  return c;
})();

function wrap(ctx, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

function outlineText(ctx, text, x, y, size, color, weight) {
  ctx.font = `${weight} ${size}px "Noto Sans Devanagari", Arial, sans-serif`;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.strokeStyle = 'rgba(0,0,0,0.82)';
  ctx.lineWidth = size * 0.13;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawOverlay(ctx, t) {
  const prog = clamp(t / DURATION, 0, 1);

  // top brand + progress
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 30px "Noto Sans Devanagari", Arial, sans-serif`;
  ctx.fillStyle = 'rgba(255,210,58,0.85)';
  ctx.fillText('SCRIPT STUDIO', 64, 108);
  ctx.font = `600 26px "Noto Sans Devanagari", Arial, sans-serif`;
  ctx.fillStyle = 'rgba(230,238,255,0.55)';
  const short = TITLE.length > 44 ? TITLE.slice(0, 43) + '…' : TITLE;
  ctx.fillText(short, 64, 152);
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(0, 0, W, 6);
  ctx.fillStyle = 'rgba(255,210,58,0.95)';
  ctx.fillRect(0, 0, W * prog, 6);

  // title card
  if (t < 4.2) {
    const a = smooth(0.1, 0.7, t) * (1 - smooth(3.2, 4.2, t));
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = `900 96px "Noto Sans Devanagari", Arial, sans-serif`;
    const lines = wrap(ctx, TITLE, W * 0.84);
    const lh = 118;
    let y = H * 0.44 - (lines.length - 1) * lh / 2;
    for (const ln of lines) {
      outlineText(ctx, ln, W / 2, y, 96, '#ffffff', 900);
      y += lh;
    }
    ctx.font = `800 40px "Noto Sans Devanagari", Arial, sans-serif`;
    ctx.fillStyle = 'rgba(255,210,58,0.95)';
    ctx.fillText(HINDI ? 'एक लघु वृत्तचित्र' : 'A short documentary', W / 2, y + 40);
    ctx.restore();
  }

  // chapter card
  const si = sectionAt(t);
  const sec = SECTIONS[si];
  if (sec && sec.label && !(si === 0 && t < 4.4)) {
    const dt = t - (si === 0 ? 4.4 : sec.t0);
    if (dt > 0.15 && dt < 3.4) {
      const a = smooth(0.15, 0.65, dt) * (1 - smooth(2.6, 3.4, dt));
      const yOff = (1 - smooth(0.15, 0.9, dt)) * 34;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.font = `900 74px "Noto Sans Devanagari", Arial, sans-serif`;
      const lines = wrap(ctx, sec.label.toUpperCase(), W * 0.86);
      let y = (WIDE ? H * 0.30 : 400) + yOff - (lines.length - 1) * 46;
      for (const ln of lines) {
        outlineText(ctx, ln, W / 2, y, 74, GOLD, 900);
        y += 92;
      }
      ctx.fillStyle = 'rgba(255,210,58,0.75)';
      ctx.fillRect(W / 2 - 90, y - 34, 180, 4);
      ctx.restore();
    }
  }

  // captions
  const cue = cueAt(t);
  if (cue) {
    const dt = t - cue.t0;
    const k = smooth(0, 0.12, dt);
    const sc = 0.9 + 0.1 * k;
    const op = 0.25 + 0.75 * k;
    const size = WIDE ? 96 : 88;
    ctx.save();
    ctx.globalAlpha = op;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `800 ${size}px "Noto Sans Devanagari", Arial, sans-serif`;
    const lines = wrap(ctx, cue.text, W * 0.9);
    const lh = size * 1.26;
    const top = WIDE ? H * 0.76 : H * 0.72;
    ctx.translate(W / 2, top + (lines.length - 1) * lh / 2);
    ctx.scale(sc, sc);
    let y = 0;
    for (const ln of lines) {
      outlineText(ctx, ln, 0, y, size, '#ffffff', 800);
      y += lh;
    }
    ctx.restore();
  }

  // end card
  if (t > DURATION - 2.6 && !cue) {
    const a = smooth(DURATION - 2.6, DURATION - 1.9, t);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    outlineText(ctx, HINDI ? 'समाप्त' : 'THE END', W / 2, H * 0.42, 96, '#ffffff', 900);
    ctx.restore();
  }

  // vignette
  const vg = ctx.createRadialGradient(W / 2, H * 0.46, H * 0.24, W / 2, H * 0.46, H * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(2,4,10,0.62)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);

  // grain
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.globalCompositeOperation = 'overlay';
  const ox = -Math.floor(((t * 267) % 270));
  const oy = -Math.floor(((t * 331) % 480));
  for (let x = ox; x < W; x += 270) for (let y = oy; y < H; y += 480) ctx.drawImage(grain, x, y);
  ctx.restore();

  // fade in / out
  const fade = Math.max(1 - smooth(0, 0.7, t), smooth(DURATION - 0.9, DURATION, t));
  if (fade > 0) {
    ctx.fillStyle = `rgba(0,0,0,${fade})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function composeFrame(t, ctx = grabCtx) {
  update(t);
  ctx.drawImage(canvas, 0, 0, W, H);
  drawOverlay(ctx, t);
}

window.__duration = DURATION;
window.__fps = 30;
window.__setTime = (t) => { update(t); };
window.__sceneReady = true;
window.__snap = async (t, q = 0.9) => {
  composeFrame(t);
  const blob = await new Promise((res) => grabHi.toBlob(res, 'image/jpeg', q));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
};

// ---------------- frame capture API ----------------
const grabPool = [grabCtx];
for (let p = 0; p < 2; p++) {
  const pc = document.createElement('canvas'); pc.width = W; pc.height = H;
  grabPool.push(pc.getContext('2d'));
}
let grabPending = 0;
window.__grabErr = '';
window.__queueFrame = (i, t, q, port) => {
  const ctx = grabPool[((i % 3) + 3) % 3];
  composeFrame(t, ctx);
  grabPending++;
  const p = new Promise((res) => ctx.canvas.toBlob(res, 'image/jpeg', q));
  p.then((blob) => fetch(`http://127.0.0.1:${port}/frame?i=${i}`, {
    method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob,
  })).catch((e) => { window.__grabErr = String(e); }).finally(() => { grabPending--; });
  return grabPending;
};
window.__flushFrames = async () => {
  while (grabPending > 0) await new Promise((r) => setTimeout(r, 4));
  return window.__grabErr || 'ok';
};
window.__renderFrames = async (frames, q, port) => {
  window.__grabErr = '';
  for (const i of frames) {
    if (window.__grabErr) break;
    const pend = window.__queueFrame(i, i / 30, q, port);
    if (pend >= 3) await window.__flushFrames();
  }
  await window.__flushFrames();
  return window.__grabErr || 'ok';
};

update(0);
