import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const STUDIO = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.dirname(STUDIO);
const DATA = path.join(STUDIO, 'data');
const PUBLIC = path.join(STUDIO, 'public');
const SCENE_JOBS = path.join(STUDIO, 'scene', 'jobs');
const PY = path.join(ROOT, '.venv', 'bin', 'python');
const FFMPEG = path.join(ROOT, '.tools', 'bin', 'ffmpeg');
const PORT = Number(process.env.PORT || 3000);
const MAX_SECONDS = 300;
const MAX_CHARS = 20000;
// Telegram storage. Films are sent to this chat and served from Telegram when set.
const TG_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const TG_CHAT = (process.env.TELEGRAM_CHAT_ID || '').trim();
const TG_API = (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
const TG_MAX_BYTES = 19 * 1024 * 1024;
const TG_DOWNLOAD_MAX = 20 * 1024 * 1024 + 64 * 1024;
// Google sign-in. Set GOOGLE_CLIENT_ID to turn it on. It needs no client secret.
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
// Voice models a user can pick. 'auto' matches the script language.
const VOICES = new Set([
  'hi-IN-MadhurNeural', 'hi-IN-SwaraNeural',
  'en-US-AndrewMultilingualNeural', 'en-US-AvaMultilingualNeural',
  'en-US-BrianMultilingualNeural', 'en-US-EmmaMultilingualNeural',
  'mr-IN-AarohiNeural', 'mr-IN-ManoharNeural',
  'en-IN-PrabhatNeural', 'en-IN-NeerjaNeural', 'en-IN-NeerjaExpressiveNeural',
  'en-GB-OliverNeural', 'en-GB-HollieNeural',
  'en-US-AndrewNeural', 'en-US-AvaNeural', 'en-US-BrianNeural', 'en-US-EmmaNeural',
  'en-AU-WilliamMultilingualNeural', 'en-AU-NatashaNeural',
]);
const PART5 = path.join(ROOT, 'part 5', 'out', 'bhagat_singh_15min.mp4');
const PART5_WIDE = path.join(ROOT, 'part 5', 'out', 'bhagat_singh_16x9.mp4');

// The sample film is shown in 16:9 when the landscape copy exists.
function seedVideo() {
  return fs.existsSync(PART5_WIDE) ? PART5_WIDE : PART5;
}

function seedIsWide() {
  return seedVideo() === PART5_WIDE;
}

function makeSeedThumb() {
  const src = seedVideo();
  if (!fs.existsSync(src)) return null;
  const thumb = path.join(DATA, 'seed-thumb.jpg');
  const wide = src === PART5_WIDE;
  let fresh = false;
  try {
    fresh = fs.statSync(thumb).mtimeMs >= fs.statSync(src).mtimeMs;
  } catch { fresh = false; }
  if (!fresh) {
    try {
      spawnSyncQuiet(FFMPEG, ['-y', '-loglevel', 'error', '-ss', '30', '-i', src, '-frames:v', '1',
        '-vf', wide ? 'scale=640:-2' : 'scale=480:-1', thumb]);
    } catch { /* thumbnail is optional */ }
  }
  return fs.existsSync(thumb) ? '/media/seed-bhagat-singh/thumb.jpg' : null;
}

for (const d of [DATA, SCENE_JOBS]) fs.mkdirSync(d, { recursive: true });

const CONFIG = path.join(DATA, 'jobs.json');
let jobs = [];
let busy = false;

function loadJobs() {
  try {
    jobs = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  } catch {
    jobs = [];
  }
}

function saveJobs() {
  const tmp = CONFIG + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(jobs, null, 2));
  fs.renameSync(tmp, CONFIG);
}

function ensureSeed() {
  const existing = jobs.find((j) => j.seed);
  if (existing) {
    const wide = seedIsWide();
    if (existing.wide !== wide || existing.scriptPath !== path.relative(ROOT, seedVideo())) {
      existing.wide = wide;
      existing.scriptPath = path.relative(ROOT, seedVideo());
      existing.thumb = makeSeedThumb();
      saveJobs();
    }
    return;
  }
  if (!fs.existsSync(seedVideo())) return;
  const thumbUrl = makeSeedThumb();
  jobs.push({
    id: 'seed-bhagat-singh',
    title: 'भगत सिंह — लाहौर षड्यंत्र',
    language: 'hindi',
    status: 'done',
    progress: 100,
    stage: 'Ready',
    duration: 900,
    createdAt: '2026-12-22T20:07:00.000Z',
    seed: true,
    wide: seedIsWide(),
    video: '/media/seed-bhagat-singh/video.mp4',
    thumb: thumbUrl,
    scriptPath: path.relative(ROOT, seedVideo()),
  });
  saveJobs();
}

function spawnSyncQuiet(cmd, args) {
  return spawnSync(cmd, args, { stdio: 'ignore', timeout: 60000 });
}

// A short documentary script written from a topic.
const HINDI_SCRIPT = (t) => `# ${t}
${t}।
एक नाम, जो आज भी लोगों के ज़हन में ज़िंदा है।
पर यह कहानी सिर्फ़ एक नाम की नहीं है।

# शुरुआत
सब कुछ एक साधारण दिन से शुरू हुआ।
उस वक़्त लोग अपनी रोज़ की ज़िंदगी में उलझे हुए थे।
किसी ने नहीं सोचा था कि ${t} से इतिहास बदल जाएगा।

# संघर्ष
जब हालात कठिन हुए, तो रास्ता और लंबा होता गया।
${t} ने झुकना नहीं चुना।
हर मुश्किल ने इरादा और मज़बूत किया।
धीरे-धीरे लोग साथ जुड़ने लगे।

# मोड़
फिर वह मौका आया, जब सब कुछ दाँव पर लगा।
${t} ने वह काम किया, जिसकी उम्मीद किसी ने नहीं की थी।
उस दिन के बाद बातें बदल गईं।
अपने ही लोग ख़िलाफ़ खड़े हो गए।
मगर भरोसा टूटा नहीं।

# विरासत
आज भी ${t} का नाम याद किया जाता है।
कुछ कहानियाँ वक़्त के साथ पुरानी नहीं होतीं।
वे याद दिलाती हैं कि हिम्मत का कोई विकल्प नहीं।
${t} वही याद है।

# अंत
यह कहानी आपको क्या सिखाती है?
शायद यही, कि एक इंसान भी बदलाव ला सकता है।`;

const ENGLISH_SCRIPT = (t) => `# ${t}
${t}.
One name that still lives in people's minds.
But this story is not only about a name.

# The beginning
It all started on an ordinary day.
People were busy with their own lives.
No one thought ${t} would change history.

# The struggle
When times got hard, the road got longer.
${t} chose not to bow down.
Every problem made the will stronger.
Slowly, people began to join in.

# The turn
Then came the moment when everything was at stake.
${t} did what no one expected.
After that day, things changed.
Even friends stood against it.
But the belief did not break.

# The legacy
Even today, people remember ${t}.
Some stories do not grow old with time.
They remind us that courage has no replacement.
${t} is that memory.

# The end
What does this story teach you?
Maybe this: one person can bring change.`;

function scriptFromTopic(topic, language) {
  const hindi = /[\u0900-\u097F]/.test(topic) || language === 'hindi';
  return hindi ? HINDI_SCRIPT(topic) : ENGLISH_SCRIPT(topic);
}

function publicJob(j) {
  const { script, tg, ...rest } = j;
  return rest;
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(data);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// --- Accounts and sessions --------------------------------------------------
const USERS_FILE = path.join(DATA, 'users.json');
const SESSIONS_FILE = path.join(DATA, 'sessions.json');
const SESSION_DAYS = 30;
let users = [];
let sessions = {};
const loginFails = new Map();
const signupHits = new Map();
const jobHits = new Map();

// A simple per-key limit. Returns true when the key is over the limit.
function overLimit(map, key, limit, windowMs) {
  const now = Date.now();
  let rec = map.get(key);
  if (!rec || now - rec.at >= windowMs) {
    rec = { count: 0, at: now };
    map.set(key, rec);
  }
  rec.count += 1;
  if (map.size > 5000) {
    for (const [k, v] of map) if (now - v.at >= windowMs) map.delete(k);
  }
  return rec.count > limit;
}

function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.socket.remoteAddress || '';
}

function loadJsonFile(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function saveJsonFile(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

function loadAuth() {
  users = loadJsonFile(USERS_FILE, []);
  sessions = loadJsonFile(SESSIONS_FILE, {});
  const now = Date.now();
  let changed = false;
  for (const [t, s] of Object.entries(sessions)) {
    if (!s || !s.expiresAt || s.expiresAt < now) { delete sessions[t]; changed = true; }
  }
  if (changed) saveJsonFile(SESSIONS_FILE, sessions);
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function publicUser(u) {
  return { username: u.username, name: u.name };
}

// --- Google sign-in --------------------------------------------------------
let googleKeyCache = { at: 0, keys: [] };

async function googleKeys() {
  if (Date.now() - googleKeyCache.at < 3600e3 && googleKeyCache.keys.length) return googleKeyCache.keys;
  const r = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!r.ok) throw new Error('Could not read the Google keys.');
  const j = await r.json();
  googleKeyCache = { at: Date.now(), keys: Array.isArray(j.keys) ? j.keys : [] };
  return googleKeyCache.keys;
}

// Check the signed token that the Google button gives the page.
async function verifyGoogleToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('Bad token.');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  if (header.alg !== 'RS256' || !header.kid) throw new Error('Bad token.');
  const jwk = (await googleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Bad token key.');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('Bad token signature.');
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com') throw new Error('Bad issuer.');
  if (claims.aud !== GOOGLE_CLIENT_ID) throw new Error('Bad audience.');
  if (claims.email_verified === false) throw new Error('Email not verified.');
  if (!claims.exp || claims.exp * 1000 < Date.now()) throw new Error('Token expired.');
  if (!claims.sub) throw new Error('Bad token.');
  return claims;
}

// A new Google user gets a username from the email name, like rahul or rahul_2.
function usernameFromGoogle(claims) {
  const emailName = String(claims.email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 14);
  const base = (emailName.length >= 3 ? emailName : emailName + 'user').slice(0, 14) || 'user';
  let name = base;
  let n = 2;
  while (users.some((u) => u.username === name)) {
    const tail = '_' + n;
    name = base.slice(0, 20 - tail.length) + tail;
    n += 1;
  }
  return name;
}

function readCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* skip */ }
    }
  }
  return out;
}

function currentUser(req) {
  const token = readCookies(req).ss_session;
  if (!token) return null;
  const s = sessions[token];
  if (!s || !s.expiresAt || s.expiresAt < Date.now()) return null;
  return users.find((u) => u.username === s.username) || null;
}

function isHttps(req) {
  return req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted;
}

function startSession(req, res, username) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions[token] = { username, expiresAt: Date.now() + SESSION_DAYS * 86400000 };
  saveJsonFile(SESSIONS_FILE, sessions);
  res.setHeader('Set-Cookie', `ss_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${isHttps(req) ? '; Secure' : ''}`);
}

function endSession(req, res) {
  const token = readCookies(req).ss_session;
  if (token && sessions[token]) {
    delete sessions[token];
    saveJsonFile(SESSIONS_FILE, sessions);
  }
  res.setHeader('Set-Cookie', `ss_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`);
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

function readJsonBody(req) {
  return readBody(req).then((raw) => {
    try { return JSON.parse(raw || '{}'); } catch { throw new Error('Bad request body.'); }
  });
}

function runStage(cmd, args, job, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => {
      out += d.toString();
      for (const line of out.split('\n').slice(0, -1)) onLine(line);
      out = out.slice(out.lastIndexOf('\n') + 1);
    });
    child.stderr.on('data', (d) => {
      err += d.toString();
      if (err.length > 8000) err = err.slice(-8000);
    });
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error((err || out).trim().split('\n').slice(-6).join('\n') || `exit ${code}`));
    });
    child.on('error', reject);
  });
}

// --- Telegram storage -------------------------------------------------------

async function tgCall(method, payload) {
  const r = await fetch(`${TG_API}/bot${TG_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.description || `Telegram ${method} failed (HTTP ${r.status})`);
  return j.result;
}

function encodeToSize(src, out, videoKbps, audioKbps) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-i', src,
      '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${videoKbps}k`,
      '-maxrate', `${Math.round(videoKbps * 1.3)}k`, '-bufsize', `${Math.round(videoKbps * 2)}k`,
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', `${audioKbps}k`,
      '-movflags', '+faststart', '-shortest', out], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => { err += d.toString(); if (err.length > 4000) err = err.slice(-4000); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(err.trim().split('\n').slice(-3).join('\n') || `ffmpeg exit ${code}`));
    });
  });
}

async function fitForTelegram(file, duration, job) {
  const sizeOf = (f) => fs.statSync(f).size;
  for (let attempt = 0; attempt < 2 && sizeOf(file) > TG_MAX_BYTES; attempt++) {
    const target = Math.floor(TG_MAX_BYTES * (attempt === 0 ? 0.92 : 0.8));
    const totalKbps = Math.floor((target * 8) / Math.max(duration || 1, 1) / 1000);
    const audioKbps = 96;
    const videoKbps = Math.max(160, totalKbps - audioKbps);
    job.stage = 'Shrinking the film to fit Telegram';
    job.progress = 96;
    saveJobs();
    const out = file.replace(/\.mp4$/, '.fit.mp4');
    await encodeToSize(file, out, videoKbps, audioKbps);
    if (sizeOf(out) >= sizeOf(file)) { fs.rmSync(out, { force: true }); break; }
    fs.renameSync(out, file);
  }
  if (sizeOf(file) > TG_MAX_BYTES) {
    throw new Error('The film is still larger than 19 MB after shrinking. Use a shorter script.');
  }
}

async function tgSendVideo(file, title) {
  const buf = fs.readFileSync(file);
  if (buf.length > 49 * 1024 * 1024) throw new Error('The film is larger than the 50 MB Telegram upload limit.');
  const form = new FormData();
  form.append('chat_id', TG_CHAT);
  form.append('caption', String(title || 'Script Studio film').slice(0, 1024));
  form.append('supports_streaming', 'true');
  form.append('video', new Blob([buf], { type: 'video/mp4' }), 'film.mp4');
  const r = await fetch(`${TG_API}/bot${TG_TOKEN}/sendVideo`, {
    method: 'POST', body: form, signal: AbortSignal.timeout(300000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error('Telegram upload failed: ' + (j.description || `HTTP ${r.status}`));
  const result = j.result || {};
  const v = result.video || result.document || result.animation || {};
  if (!v.file_id) throw new Error('Telegram did not return a file id for the film.');
  return { fileId: v.file_id, messageId: result.message_id || null, fileSize: v.file_size || buf.length };
}

const tgFetches = new Map();
const TG_CACHE_LIMIT = 300 * 1024 * 1024;

function pruneTgCache(keep) {
  try {
    const entries = [];
    for (const name of fs.readdirSync(DATA)) {
      const f = path.join(DATA, name, '.tgcache', 'video.mp4');
      try { const st = fs.statSync(f); entries.push({ f, mtime: st.mtimeMs, size: st.size }); } catch { /* none */ }
    }
    entries.sort((a, b) => a.mtime - b.mtime);
    let total = entries.reduce((n, e) => n + e.size, 0);
    for (const e of entries) {
      if (total <= TG_CACHE_LIMIT) break;
      if (e.f === keep) continue;
      fs.rmSync(e.f, { force: true });
      total -= e.size;
    }
  } catch { /* cache cleanup is optional */ }
}

async function fetchFromTelegram(fileId, dest) {
  const meta = await tgCall('getFile', { file_id: fileId });
  if (!meta.file_path) throw new Error('Telegram did not give a file path.');
  if (meta.file_size && meta.file_size > TG_DOWNLOAD_MAX) {
    throw new Error('The film is too large to fetch through the Telegram Bot API (over 20 MB).');
  }
  const r = await fetch(`${TG_API}/file/bot${TG_TOKEN}/${meta.file_path}`);
  if (!r.ok) throw new Error(`Telegram file download failed (HTTP ${r.status})`);
  const tmp = dest + '.part';
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(tmp));
  const got = fs.statSync(tmp).size;
  if (got > TG_DOWNLOAD_MAX) {
    fs.rmSync(tmp, { force: true });
    throw new Error('The film is too large to fetch through the Telegram Bot API (over 20 MB).');
  }
  fs.renameSync(tmp, dest);
}

async function tgVideoFile(id, fileId) {
  const dest = path.join(DATA, id, '.tgcache', 'video.mp4');
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
    try { fs.utimesSync(dest, new Date(), new Date()); } catch { /* optional */ }
    return dest;
  }
  if (!tgFetches.has(id)) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const p = fetchFromTelegram(fileId, dest)
      .then(() => { pruneTgCache(dest); })
      .finally(() => { tgFetches.delete(id); });
    tgFetches.set(id, p);
  }
  await tgFetches.get(id);
  return dest;
}

async function runQueue() {
  if (busy) return;
  const queued = jobs.filter((j) => j.status === 'queued');
  if (!queued.length) return;
  const now = Date.now();
  const job = queued.find((j) => !j.notBefore || j.notBefore <= now);
  if (!job) {
    // All waiting jobs asked for a delay. Wake up again when the first one is ready.
    const next = Math.min(...queued.map((j) => j.notBefore || 0));
    clearTimeout(runQueue._t);
    runQueue._t = setTimeout(runQueue, Math.max(500, next - now));
    return;
  }
  delete job.notBefore;
  busy = true;
  const dir = path.join(DATA, job.id);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({
      title: job.title, language: job.language, wide: !!job.wide,
      voice: job.voice && job.voice !== 'auto' ? job.voice : '',
    }));
    fs.writeFileSync(path.join(dir, 'script.txt'), job.script || '');

    job.status = 'narration';
    job.stage = 'Making the voiceover';
    job.progress = 1;
    saveJobs();

    const parse = (line) => {
      if (line.startsWith('STAGE: ')) job.stage = line.slice(7);
      const m = line.match(/^PROGRESS:\s*(\d+)\s+(\d+)/);
      if (m) {
        const done = Number(m[1]);
        const total = Number(m[2]) || 1;
        job.progress = Math.min(96, Math.round(2 + 90 * (done / total)));
        if (done >= total) job.stage = 'Encoding the video';
      }
    };

    await runStage(PY, [path.join('studio', 'make_film.py'), dir], job, parse);

    const data = JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf8'));
    if (data.duration > MAX_SECONDS + 0.5) {
      throw new Error(`The script makes ${Math.round(data.duration)} s of video. This demo allows up to ${MAX_SECONDS} s.`);
    }
    job.duration = data.duration;
    job.cues = data.cues.length;
    job.language = data.language;
    job.voice = data.voice;
    job.voiceEngine = data.voiceEngine || 'edge';
    fs.copyFileSync(path.join(dir, 'data.json'), path.join(SCENE_JOBS, job.id + '.json'));

    job.status = 'rendering';
    job.stage = job.wide ? 'Rendering 1920×1080 frames' : 'Rendering 1080×1920 frames';
    job.progress = 2;
    saveJobs();
    await runStage(PY, [path.join('studio', 'render_film.py'), dir, job.id], job, parse);

    const videoPath = path.join(dir, 'video.mp4');
    if (TG_TOKEN && TG_CHAT) {
      job.stage = 'Sending the film to Telegram';
      job.progress = 96;
      saveJobs();
      await fitForTelegram(videoPath, job.duration, job);
      const sent = await tgSendVideo(videoPath, job.title);
      job.tg = sent;
      // The film now lives in Telegram only. Remove the local copy.
      fs.rmSync(videoPath, { force: true });
    }

    job.status = 'done';
    job.stage = 'Ready';
    job.progress = 100;
    job.video = `/media/${job.id}/video.mp4`;
    job.thumb = fs.existsSync(path.join(dir, 'thumb.jpg')) ? `/media/${job.id}/thumb.jpg` : null;
    delete job.script;
    saveJobs();
  } catch (e) {
    const msg = String(e.message || e);
    const voiceBusy = /ConnectionClosedBeforeAudio|NoAudioReceived|Voice service|TTS failed|1006/i.test(msg);
    if (voiceBusy && (job.retries || 0) < 2) {
      // The voice service is online, but it dropped the connection. Try the film again.
      job.retries = (job.retries || 0) + 1;
      job.status = 'queued';
      job.progress = 0;
      job.stage = `Voice service is busy. Trying again (${job.retries}/2)`;
      delete job.error;
      job.notBefore = Date.now() + 20000 * job.retries;
      saveJobs();
      return;
    }
    job.status = 'error';
    job.progress = 0;
    job.stage = 'Render failed';
    job.error = voiceBusy
      ? 'The main voice service did not answer, and the backup voices failed too. Press Make the video again in a few minutes.'
      : msg.slice(0, 900);
    saveJobs();
  } finally {
    busy = false;
    setTimeout(runQueue, 300);
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function serveFile(req, res, file) {
  let stat;
  try { stat = fs.statSync(file); } catch { return send(res, 404, { error: 'Not found' }); }
  if (stat.isDirectory()) return send(res, 404, { error: 'Not found' });
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    let start = m && m[1] ? parseInt(m[1], 10) : 0;
    let end = m && m[2] ? parseInt(m[2], 10) : stat.size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    end = Math.min(end, stat.size - 1);
    res.writeHead(206, {
      'Content-Type': type,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

function mediaPath(id, name) {
  const job = jobs.find((j) => j.id === id);
  if (!job) return null;
  if (job.seed) {
    if (name === 'video.mp4') return seedVideo();
    if (name === 'thumb.jpg') return path.join(DATA, 'seed-thumb.jpg');
    return null;
  }
  const dir = path.join(DATA, id);
  const allowed = new Set(['video.mp4', 'thumb.jpg', 'script.txt', 'narration.wav']);
  if (!allowed.has(name)) return null;
  return path.join(dir, name);
}

const STATIC_RE = /^\/(?:media|voices|scene|vendor|fonts|favicon)/;

function logRequest(req, res, p) {
  if (STATIC_RE.test(p)) return;
  const ua = String(req.headers['user-agent'] || '-').replace(/[\r\n]/g, ' ').slice(0, 120);
  console.log(`${new Date().toISOString()} ${clientIp(req)} ${req.method} ${p.slice(0, 160)} ${res.statusCode} "${ua}"`);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  let p = '/';
  try {
    p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    p = String(req.url || '/').slice(0, 160);
    res.on('finish', () => logRequest(req, res, p));
    return send(res, 400, { error: 'Bad request.' });
  }
  res.on('finish', () => logRequest(req, res, p));

  try {
    if (p.startsWith('/api/') && req.method !== 'GET' && !sameOrigin(req)) {
      return send(res, 403, { error: 'Cross-site request blocked.' });
    }
    if (p === '/api/me' && req.method === 'GET') {
      const u = currentUser(req);
      return send(res, 200, { user: u ? publicUser(u) : null });
    }
    if (p === '/api/signin-config' && req.method === 'GET') {
      return send(res, 200, { googleClientId: GOOGLE_CLIENT_ID });
    }
    if (p === '/api/google' && req.method === 'POST') {
      if (!GOOGLE_CLIENT_ID) return send(res, 503, { error: 'Google sign-in is not set up yet.' });
      const body = await readJsonBody(req);
      let claims;
      try {
        claims = await verifyGoogleToken(body.credential);
      } catch {
        return send(res, 401, { error: 'Google sign-in failed. Try again.' });
      }
      let user = users.find((u) => u.googleSub === claims.sub);
      if (!user) {
        const username = usernameFromGoogle(claims);
        const name = String(claims.name || claims.email || username).replace(/\s+/g, ' ').trim().slice(0, 40) || username;
        user = {
          username, name, googleSub: claims.sub,
          email: String(claims.email || '').toLowerCase(),
          createdAt: new Date().toISOString(),
        };
        users.push(user);
        saveJsonFile(USERS_FILE, users);
      }
      startSession(req, res, user.username);
      return send(res, 200, { user: publicUser(user) });
    }
    if (p === '/api/signup' && req.method === 'POST') {
      if (overLimit(signupHits, clientIp(req), 20, 3600000)) {
        return send(res, 429, { error: 'Too many accounts from this address. Try again later.' });
      }
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim().toLowerCase();
      const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const password = String(body.password || '');
      if (!/^[a-z0-9_]{3,20}$/.test(username)) {
        return send(res, 400, { error: 'Username must be 3 to 20 letters, numbers or _.' });
      }
      if (password.length < 8) return send(res, 400, { error: 'Password must be at least 8 characters.' });
      if (password.length > 200) return send(res, 400, { error: 'Password is too long.' });
      if (users.some((u) => u.username === username)) {
        return send(res, 409, { error: 'That username is already taken.' });
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const user = { username, name: name || username, salt, hash: hashPassword(password, salt), createdAt: new Date().toISOString() };
      users.push(user);
      saveJsonFile(USERS_FILE, users);
      startSession(req, res, username);
      return send(res, 201, { user: publicUser(user) });
    }
    if (p === '/api/login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      const key = clientIp(req) + '|' + username;
      const now = Date.now();
      const rec = loginFails.get(key);
      if (rec && rec.until > now) {
        return send(res, 429, { error: 'Too many tries. Wait a few minutes and try again.' });
      }
      const user = users.find((u) => u.username === username);
      let ok = false;
      if (user && user.salt && user.hash) {
        const got = Buffer.from(hashPassword(password, user.salt), 'hex');
        const want = Buffer.from(user.hash, 'hex');
        ok = got.length === want.length && crypto.timingSafeEqual(got, want);
      }
      if (!ok) {
        const count = rec && now - rec.at < 5 * 60000 && !rec.until ? rec.count + 1 : 1;
        loginFails.set(key, { count: count >= 8 ? 0 : count, at: now, until: count >= 8 ? now + 5 * 60000 : 0 });
        return send(res, 401, { error: 'Wrong username or password.' });
      }
      loginFails.delete(key);
      startSession(req, res, user.username);
      return send(res, 200, { user: publicUser(user) });
    }
    if (p === '/api/logout' && req.method === 'POST') {
      endSession(req, res);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/jobs' && req.method === 'GET') {
      const u = currentUser(req);
      if (!u) return send(res, 401, { error: 'Log in to see your films.' });
      return send(res, 200, jobs.filter((j) => j.owner === u.username).map(publicJob));
    }
    if (p === '/api/jobs' && req.method === 'POST') {
      const u = currentUser(req);
      if (!u) return send(res, 401, { error: 'Log in to make a film.' });
      const body = await readJsonBody(req);
      const topic = String(body.topic || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      let script = String(body.script || '').replace(/\r/g, '').trim();
      let language = ['auto', 'hindi', 'english'].includes(body.language) ? body.language : 'auto';
      const wide = body.format === 'landscape';
      const voice = VOICES.has(body.voice) ? body.voice : 'auto';
      const title = String(body.title || '').trim().slice(0, 90) || topic || 'Untitled film';
      if (!script && topic.length >= 2) {
        if (language === 'auto') language = /[\u0900-\u097F]/.test(topic) ? 'hindi' : 'english';
        script = scriptFromTopic(topic, language);
      }
      if (script.length < 8) return send(res, 400, { error: 'Type a topic first.' });
      if (script.length > MAX_CHARS) return send(res, 400, { error: `The script is too long. Maximum ${MAX_CHARS} characters.` });
      if (overLimit(jobHits, u.username, 10, 3600000)) {
        return send(res, 429, { error: 'You made many films in the last hour. Wait a little and try again.' });
      }
      if (jobs.some((j) => ['queued', 'narration', 'rendering', 'encoding'].includes(j.status))) {
        return send(res, 409, { error: 'Another video is rendering now. Try again when it is ready.' });
      }
      // Film ids start with the username, so each film shows who made it.
      let id = '';
      do { id = `${u.username}-${crypto.randomBytes(4).toString('hex')}`; } while (jobs.some((j) => j.id === id));
      const job = {
        id, owner: u.username, ownerName: u.name, title, language, script, topic, wide, voice,
        status: 'queued', progress: 0, stage: 'Waiting in the queue',
        duration: null, createdAt: new Date().toISOString(),
      };
      jobs.unshift(job);
      saveJobs();
      runQueue();
      return send(res, 201, publicJob(job));
    }
    const apiMatch = p.match(/^\/api\/jobs\/([^/]+)$/);
    if (apiMatch && req.method === 'DELETE') {
      const u = currentUser(req);
      if (!u) return send(res, 401, { error: 'Log in first.' });
      const id = apiMatch[1];
      const idx = jobs.findIndex((j) => j.id === id && j.owner === u.username);
      if (idx < 0) return send(res, 404, { error: 'Not found' });
      if (jobs[idx].seed) return send(res, 400, { error: 'The sample film cannot be deleted.' });
      jobs.splice(idx, 1);
      saveJobs();
      fs.rmSync(path.join(DATA, id), { recursive: true, force: true });
      fs.rmSync(path.join(SCENE_JOBS, id + '.json'), { force: true });
      return send(res, 200, { ok: true });
    }
    const mediaMatch = p.match(/^\/media\/([^/]+)\/([a-z0-9.]+)$/);
    if (mediaMatch) {
      const mid = mediaMatch[1];
      const mname = mediaMatch[2];
      const mjob = jobs.find((j) => j.id === mid);
      if (!mjob) return send(res, 404, { error: 'Not found' });
      if (!mjob.seed) {
        const u = currentUser(req);
        if (!u || mjob.owner !== u.username) return send(res, 404, { error: 'Not found' });
      }
      if (mname === 'video.mp4' && !mjob.seed) {
        if (mjob.tg && mjob.tg.fileId) {
          if (!TG_TOKEN) return send(res, 503, { error: 'Telegram is not set up on the server.' });
          try {
            const file = await tgVideoFile(mid, mjob.tg.fileId);
            return serveFile(req, res, file);
          } catch (e) {
            return send(res, 502, { error: 'Could not load the film from Telegram: ' + String(e.message || e) });
          }
        }
        const legacy = path.join(DATA, mid, 'video.mp4');
        if (fs.existsSync(legacy)) return serveFile(req, res, legacy);
        return send(res, 404, { error: 'Not found' });
      }
      const file = mediaPath(mid, mname);
      if (!file) return send(res, 404, { error: 'Not found' });
      return serveFile(req, res, file);
    }

    let file = p === '/' ? path.join(PUBLIC, 'landing.html')
      : p === '/studio' ? path.join(PUBLIC, 'index.html')
      : path.join(PUBLIC, p);
    if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'Forbidden' });
    if (p.startsWith('/scene/')) {
      file = path.join(STUDIO, p);
      if (!file.startsWith(path.join(STUDIO, 'scene'))) return send(res, 403, { error: 'Forbidden' });
    }
    if (p.startsWith('/vendor/')) {
      file = path.join(STUDIO, 'node_modules', p.slice('/vendor/'.length));
      if (!file.startsWith(path.join(STUDIO, 'node_modules'))) return send(res, 403, { error: 'Forbidden' });
    }
    return serveFile(req, res, file);
  } catch (e) {
    console.error('Request failed:', p, e && e.message ? e.message : e);
    return send(res, 500, { error: 'The server could not finish this request.' });
  }
});

loadJobs();
loadAuth();

// A restart stops any running render. Clear those jobs so the queue is free again.
function stopStaleJobs() {
  let changed = false;
  for (const j of jobs) {
    if (['narration', 'rendering', 'encoding'].includes(j.status)) {
      j.status = 'error';
      j.progress = 0;
      j.stage = 'Stopped on restart';
      j.error = 'The server restarted while this film was rendering. Make it again.';
      changed = true;
    }
  }
  if (changed) saveJobs();
}

stopStaleJobs();
ensureSeed();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Script Studio running on http://0.0.0.0:${PORT}`);
  runQueue();
});
