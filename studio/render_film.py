"""Render an upload job to a 9:16 or 16:9 MP4 with Playwright frame capture + ffmpeg.

Usage: python studio/render_film.py <job_dir> <job_id>

Writes <job_dir>/video.mp4 and <job_dir>/thumb.jpg, and deletes the frames.
Prints "PROGRESS: <done> <total>" lines.
"""
import glob
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCENE_DIR = os.path.join(ROOT, "studio")
EXE_GLOB = os.path.join(ROOT, ".tools/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell")
PORT = 8201
CAP_PORT = 8202
FPS = 30
JPEG_Q = 0.93
FAST_Q = "?aa=0&rs=0.6"

JOB_DIR = os.path.abspath(sys.argv[1])
JOB_ID = sys.argv[2]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=SCENE_DIR, **kw)

    def log_message(self, *a):
        pass

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()

    def do_POST(self):
        qs = parse_qs(urlparse(self.path).query)
        i = int(qs["i"][0])
        n = int(self.headers.get("Content-Length", "0"))
        data = self.rfile.read(n)
        p = os.path.join(JOB_DIR, "frames", f"frame_{i:05d}.jpg")
        tmp = p + ".part"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, p)
        self.send_response(200); self._cors(); self.send_header("Content-Length", "2")
        self.end_headers(); self.wfile.write(b"ok")


WIDE = False


def launch(p):
    exe = sorted(glob.glob(EXE_GLOB))[-1]
    browser = p.chromium.launch(executable_path=exe, headless=True, args=[
        "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
        "--use-gl=swiftshader", "--use-angle=swiftshader",
    ])
    page = browser.new_page(viewport={"width": 1920 if WIDE else 1080, "height": 1080 if WIDE else 1920})
    page.set_default_timeout(180000)
    page.on("pageerror", lambda e: print("PAGEERROR", e, flush=True))
    page.on("console", lambda m: print("CONSOLE", m.type, m.text, flush=True) if m.type == "error" else None)
    wide_q = "&wide=1" if WIDE else ""
    page.goto(f"http://127.0.0.1:{PORT}/scene/index.html?job={JOB_ID}" + FAST_Q.replace("?", "&") + wide_q, wait_until="load")
    page.wait_for_function("window.__sceneReady === true", timeout=120000)
    page.evaluate("document.fonts.ready.then(() => true)")
    page.wait_for_timeout(800)
    return browser, page


def frame_ok(path):
    return os.path.exists(path) and os.path.getsize(path) > 1000


def main():
    global WIDE
    with open(os.path.join(JOB_DIR, "data.json"), encoding="utf-8") as f:
        data = json.load(f)
    WIDE = bool(data.get("wide"))
    duration = float(data["duration"])
    total = int(round(duration * FPS))
    frames_dir = os.path.join(JOB_DIR, "frames")
    os.makedirs(frames_dir, exist_ok=True)

    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    cap = ThreadingHTTPServer(("127.0.0.1", CAP_PORT), Handler)
    threading.Thread(target=cap.serve_forever, daemon=True).start()

    todo = [i for i in range(total) if not frame_ok(os.path.join(frames_dir, f"frame_{i:05d}.jpg"))]
    print(f"PROGRESS: {total - len(todo)} {total}", flush=True)

    with sync_playwright() as p:
        browser, page = launch(p)
        pos = 0
        t0 = time.time()
        while pos < len(todo):
            chunk = todo[pos:pos + 60]
            try:
                res = page.evaluate("([f,q,port])=>window.__renderFrames(f,q,port)", [chunk, JPEG_Q, CAP_PORT])
            except Exception as e:
                res = "EXC " + str(e)[:300]
            if res != "ok":
                print(f"retry at frame {chunk[0]}: {res}", flush=True)
                try:
                    browser.close()
                except Exception:
                    pass
                time.sleep(1.5)
                browser, page = launch(p)
                chunk = [i for i in chunk if not frame_ok(os.path.join(frames_dir, f"frame_{i:05d}.jpg"))]
                if chunk:
                    try:
                        res = page.evaluate("([f,q,port])=>window.__renderFrames(f,q,port)", [chunk, JPEG_Q, CAP_PORT])
                    except Exception as e:
                        print("retry FAIL", str(e)[:300], flush=True)
            pos += 60
            done = sum(1 for i in range(min(pos, len(todo))) if frame_ok(os.path.join(frames_dir, f"frame_{todo[i]:05d}.jpg")))
            print(f"PROGRESS: {total - len(todo) + done} {total}", flush=True)
        browser.close()
    print(f"frames captured in {time.time() - t0:.0f}s", flush=True)

    # thumbnail from ~3 s in
    thumb_src = os.path.join(frames_dir, f"frame_{min(total - 1, 3 * FPS):05d}.jpg")
    if os.path.exists(thumb_src):
        shutil.copyfile(thumb_src, os.path.join(JOB_DIR, "thumb.jpg"))

    print("STAGE: encoding the video", flush=True)
    video = os.path.join(JOB_DIR, "video.mp4")
    subprocess.run([
        os.path.join(ROOT, ".tools", "bin", "ffmpeg"), "-y", "-loglevel", "error",
        "-framerate", str(FPS), "-i", os.path.join(frames_dir, "frame_%05d.jpg"),
        "-i", os.path.join(JOB_DIR, "narration.wav"),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
        "-shortest", video,
    ], check=True)

    shutil.rmtree(frames_dir, ignore_errors=True)
    print(f"DONE: {video}", flush=True)


if __name__ == "__main__":
    main()
