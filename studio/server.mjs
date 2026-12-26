import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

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
  const { script, ...rest } = j;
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

async function runQueue() {
  if (busy) return;
  const job = jobs.find((j) => j.status === 'queued');
  if (!job) return;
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
    fs.copyFileSync(path.join(dir, 'data.json'), path.join(SCENE_JOBS, job.id + '.json'));

    job.status = 'rendering';
    job.stage = job.wide ? 'Rendering 1920×1080 frames' : 'Rendering 1080×1920 frames';
    job.progress = 2;
    saveJobs();
    await runStage(PY, [path.join('studio', 'render_film.py'), dir, job.id], job, parse);

    job.status = 'done';
    job.stage = 'Ready';
    job.progress = 100;
    job.video = `/media/${job.id}/video.mp4`;
    job.thumb = fs.existsSync(path.join(dir, 'thumb.jpg')) ? `/media/${job.id}/thumb.jpg` : null;
    delete job.script;
    saveJobs();
  } catch (e) {
    job.status = 'error';
    job.progress = 0;
    job.stage = 'Render failed';
    job.error = String(e.message || e).slice(0, 900);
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(url.pathname);

  try {
    if (p === '/api/jobs' && req.method === 'GET') {
      return send(res, 200, jobs.map(publicJob));
    }
    if (p === '/api/jobs' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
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
      if (jobs.some((j) => ['queued', 'narration', 'rendering', 'encoding'].includes(j.status))) {
        return send(res, 409, { error: 'Another video is rendering now. Try again when it is ready.' });
      }
      const id = Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex');
      const job = {
        id, title, language, script, topic, wide, voice,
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
      const id = apiMatch[1];
      const idx = jobs.findIndex((j) => j.id === id);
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
      const file = mediaPath(mediaMatch[1], mediaMatch[2]);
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
    return send(res, 500, { error: String(e.message || e) });
  }
});

loadJobs();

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
