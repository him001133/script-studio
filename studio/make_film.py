"""Turn a script into Hindi/English narration + a timed caption/section timeline.

Usage: python studio/make_film.py <job_dir>

Reads  <job_dir>/script.txt and <job_dir>/job.json (title, language)
Writes <job_dir>/narration.wav and <job_dir>/data.json
Prints "STAGE: ..." lines so the server can show progress.
"""
import asyncio
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time

import edge_tts
import numpy as np
import soundfile as sf

SR = 24000
FPS = 30
GAP = 0.10          # silence between sentences
LEAD = 0.55         # silence before the first line
TAIL = 0.80         # silence after the last line
MAX_WORDS = 3       # max words per caption
RATE = "+3%"

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FFMPEG = os.environ.get("FFMPEG") or os.path.join(ROOT, ".tools", "bin", "ffmpeg")


def log_stage(msg):
    print(f"STAGE: {msg}", flush=True)


def split_sentences(text):
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return []
    parts = re.split(r"(?<=[।.!?])\s+", text)
    return [p.strip() for p in parts if p.strip()]


def chunk_words(text, max_words=MAX_WORDS):
    words = text.split()
    if not words:
        return []
    k = max(1, math.ceil(len(words) / max_words))
    base, rem = divmod(len(words), k)
    chunks, i = [], 0
    for c in range(k):
        n = base + (1 if c < rem else 0)
        chunks.append(" ".join(words[i:i + n]))
        i += n
    return chunks


def parse_script(text):
    """Split into sections of sentences. '#' or '##' lines start a new section."""
    sections = []
    label = ""
    buf = []

    def flush():
        nonlocal buf
        sentences = split_sentences(" ".join(buf))
        if sentences:
            sections.append({"label": label, "sentences": sentences})
        buf = []

    cur_label = ""
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#"):
            flush()
            cur_label = line.lstrip("#").strip() or "Chapter"
            label = cur_label
            continue
        buf.append(line)
    flush()
    return sections


# Voice models a user can pick. Keys are edge-tts voice names.
VOICES = {
    "hi-IN-MadhurNeural": "hindi",
    "hi-IN-SwaraNeural": "hindi",
    "en-US-AndrewMultilingualNeural": "hindi",
    "en-US-AvaMultilingualNeural": "hindi",
    "en-US-BrianMultilingualNeural": "hindi",
    "en-US-EmmaMultilingualNeural": "hindi",
    "mr-IN-AarohiNeural": "hindi",
    "mr-IN-ManoharNeural": "hindi",
    "en-IN-PrabhatNeural": "english",
    "en-IN-NeerjaNeural": "english",
    "en-IN-NeerjaExpressiveNeural": "english",
    "en-GB-OliverNeural": "english",
    "en-GB-HollieNeural": "english",
    "en-US-AndrewNeural": "english",
    "en-US-AvaNeural": "english",
    "en-US-BrianNeural": "english",
    "en-US-EmmaNeural": "english",
    "en-AU-WilliamMultilingualNeural": "english",
    "en-AU-NatashaNeural": "english",
}


def pick_voice(text, language, wanted=""):
    if wanted in VOICES:
        lang = VOICES[wanted]
        font = "Noto Sans Devanagari" if lang == "hindi" else "Inter"
        return wanted, lang, font
    devanagari = len(re.findall(r"[\u0900-\u097F]", text))
    if language == "hindi" or (language == "auto" and devanagari > 5):
        return "hi-IN-MadhurNeural", "hindi", "Noto Sans Devanagari"
    return "en-IN-PrabhatNeural", "english", "Inter"


TTS_TRIES = 5
BACKUP_TRIES = 4
# Language codes for the backup voices.
BACKUP_LANG = {"hindi": "hi", "english": "en"}


def good_mp3(path):
    return os.path.exists(path) and os.path.getsize(path) > 500


async def tts_one(text, voice, mp3_path):
    """Make one sentence with the main voice service.
    It sometimes drops the connection, so try again a few times with a longer wait each time."""
    last = None
    for attempt in range(TTS_TRIES):
        try:
            comm = edge_tts.Communicate(text, voice, rate=RATE)
            await comm.save(mp3_path)
            if good_mp3(mp3_path):
                return
            last = RuntimeError("The voice service sent no audio.")
        except Exception as e:  # network drop, no audio, service busy
            last = e
        if attempt < TTS_TRIES - 1:
            await asyncio.sleep(min(12.0, 1.5 * (2 ** attempt)))
    raise RuntimeError(str(last))


def gtts_one(text, code, mp3_path):
    """Backup voice 1: Google Translate voice. It needs no key and no account."""
    from gtts import gTTS

    last = None
    for attempt in range(BACKUP_TRIES):
        try:
            gTTS(text=text, lang=code, slow=False).save(mp3_path)
            if good_mp3(mp3_path):
                return
            last = RuntimeError("The Google voice sent no audio.")
        except Exception as e:
            last = e
        if attempt < BACKUP_TRIES - 1:
            time.sleep(min(8.0, 1.0 * (2 ** attempt)))
    raise RuntimeError(f"Google voice error: {last}")


def find_espeak():
    """The offline voice program inside the server."""
    for cand in (os.environ.get("ESPEAK_BIN"), shutil.which("espeak-ng"), "/usr/bin/espeak-ng"):
        if cand and os.path.exists(cand):
            return cand
    return None


def espeak_one(text, code, mp3_path):
    """Backup voice 2: espeak-ng. It runs offline, so it works when no voice service can be reached."""
    exe = find_espeak()
    if not exe:
        raise RuntimeError("The offline voice is not installed.")
    wav = mp3_path[:-4] + ".espeak.wav"
    last = None
    for _ in range(2):
        try:
            subprocess.run([exe, "-v", code, "-s", "145", "-p", "40", "-w", wav, text],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=120)
            subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", wav, "-q:a", "4", mp3_path],
                           check=True, stderr=subprocess.DEVNULL, timeout=120)
            if good_mp3(mp3_path):
                try:
                    os.remove(wav)
                except OSError:
                    pass
                return
            last = RuntimeError("The offline voice sent no audio.")
        except Exception as e:
            last = e
    raise RuntimeError(f"Offline voice error: {last}")


async def synth_edge(sentences, voice, paths):
    sem = asyncio.Semaphore(1)

    async def one(i, s):
        async with sem:
            await tts_one(s, voice, paths[i])
            # a short pause between sentences keeps the service from throttling us
            await asyncio.sleep(0.25)

    await asyncio.gather(*(one(i, s) for i, s in enumerate(sentences)))


async def synth_gtts(sentences, code, paths):
    sem = asyncio.Semaphore(1)

    async def one(i, s):
        async with sem:
            await asyncio.to_thread(gtts_one, s, code, paths[i])
            await asyncio.sleep(0.4)

    await asyncio.gather(*(one(i, s) for i, s in enumerate(sentences)))


async def synth_espeak(sentences, code, paths):
    sem = asyncio.Semaphore(1)

    async def one(i, s):
        async with sem:
            await asyncio.to_thread(espeak_one, s, code, paths[i])

    await asyncio.gather(*(one(i, s) for i, s in enumerate(sentences)))


def mp3_to_wav(mp3_path, wav_path):
    subprocess.run(
        [FFMPEG, "-y", "-loglevel", "error", "-i", mp3_path,
         "-ar", str(SR), "-ac", "1", wav_path],
        check=True,
    )


def read_wav(path):
    data, sr = sf.read(path, dtype="float32")
    if data.ndim > 1:
        data = data.mean(axis=1)
    if sr != SR:
        n = int(round(len(data) * SR / sr))
        data = np.interp(np.linspace(0, len(data) - 1, n), np.arange(len(data)), data).astype("float32")
    return data


def main():
    job_dir = os.path.abspath(sys.argv[1])
    with open(os.path.join(job_dir, "job.json"), encoding="utf-8") as f:
        meta = json.load(f)
    with open(os.path.join(job_dir, "script.txt"), encoding="utf-8") as f:
        script = f.read()

    sections = parse_script(script)
    if not sections:
        raise SystemExit("Script is empty.")

    full_text = " ".join(s for sec in sections for s in sec["sentences"])
    voice, lang, font_family = pick_voice(full_text, meta.get("language", "auto"), meta.get("voice") or "")
    title = (meta.get("title") or "Untitled film").strip()

    log_stage(f"Generating {lang} narration with {voice}")

    tmp = os.path.join(job_dir, "tts")
    os.makedirs(tmp, exist_ok=True)
    all_sentences = [s for sec in sections for s in sec["sentences"]]
    paths = [os.path.join(tmp, f"s_{i:04d}.mp3") for i in range(len(all_sentences))]

    def clear_paths():
        for p in paths:
            for f in (p, p[:-4] + ".espeak.wav"):
                try:
                    os.remove(f)
                except OSError:
                    pass

    # Voice chain: the main service, then the Google voice, then the offline voice.
    # If one voice fails, make the whole film again with the next voice, so the film has one voice.
    code = BACKUP_LANG.get(lang, "hi")
    force_backup = os.environ.get("TTS_FORCE_BACKUP", "").strip().lower() not in ("", "0", "false", "no")
    engine = None
    errors = []
    if not force_backup:
        try:
            asyncio.run(synth_edge(all_sentences, voice, paths))
            engine = "edge"
        except Exception as e:
            errors.append(str(e))
            clear_paths()
            log_stage("The main voice service did not answer. Switching to the Google backup voice")
    else:
        log_stage("Using the backup voice from the start")
    if engine is None:
        try:
            asyncio.run(synth_gtts(all_sentences, code, paths))
            engine = "gtts"
        except Exception as e:
            errors.append(str(e))
            clear_paths()
            log_stage("The Google voice did not answer. Switching to the offline backup voice")
    if engine is None:
        try:
            asyncio.run(synth_espeak(all_sentences, code, paths))
            engine = "espeak"
        except Exception as e:
            errors.append(str(e))
    if engine is None:
        raise RuntimeError("Voice service error: " + " | ".join(errors))
    if engine != "edge":
        log_stage(f"Making {lang} narration with the backup voice ({'Google' if engine == 'gtts' else 'offline'})")

    # durations + audio assembly
    clips = []
    durations = []
    for i, p in enumerate(paths):
        wav = p.replace(".mp3", ".wav")
        mp3_to_wav(p, wav)
        data = read_wav(wav)
        clips.append(data)
        durations.append(len(data) / SR)

    cues = []
    sections_out = []
    t = LEAD
    sent_cursor = 0
    gap_sil = np.zeros(int(round(GAP * SR)), dtype="float32")
    lead_sil = np.zeros(int(round(LEAD * SR)), dtype="float32")
    pieces = [lead_sil]
    for si, sec in enumerate(sections):
        sec_t0 = t
        for sent in sec["sentences"]:
            dur = durations[sent_cursor]
            chunks = chunk_words(sent)
            total_chars = sum(max(1, len(c)) for c in chunks)
            acc = 0
            for c in chunks:
                w = max(1, len(c)) / total_chars
                c0 = t + dur * acc
                acc += w
                c1 = t + dur * acc
                cues.append({
                    "t0": round(c0, 3),
                    "t1": round(c1, 3),
                    "text": c,
                    "section": si,
                })
            t += dur
            pieces.append(clips[sent_cursor])
            pieces.append(gap_sil)
            t += GAP
            sent_cursor += 1
        sections_out.append({"label": sec["label"], "t0": round(sec_t0, 3), "t1": round(t, 3)})

    raw_len = sum(len(p) for p in pieces) / SR
    frames = int(math.ceil((raw_len + TAIL) * FPS))
    duration = frames / FPS
    total_samples = int(round(duration * SR))
    audio = np.concatenate(pieces)
    if len(audio) < total_samples:
        audio = np.concatenate([audio, np.zeros(total_samples - len(audio), dtype="float32")])
    else:
        audio = audio[:total_samples]

    peak = float(np.max(np.abs(audio))) or 1.0
    audio = (audio / peak) * 0.92
    sf.write(os.path.join(job_dir, "narration.wav"), audio, SR, subtype="PCM_16")

    data = {
        "title": title,
        "language": lang,
        "voice": voice,
        "voiceEngine": engine,
        "duration": round(duration, 3),
        "fps": FPS,
        "cues": cues,
        "sections": sections_out,
        "font": font_family,
        "wide": bool(meta.get("wide")),
    }
    with open(os.path.join(job_dir, "data.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)

    for p in paths:
        try:
            os.remove(p)
            os.remove(p.replace(".mp3", ".wav"))
        except OSError:
            pass
    try:
        os.rmdir(tmp)
    except OSError:
        pass

    print(f"DONE: duration={duration:.2f}s cues={len(cues)} sections={len(sections_out)}", flush=True)


if __name__ == "__main__":
    main()
