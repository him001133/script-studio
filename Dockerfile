# Script Studio: one container with Node, Python, ffmpeg and headless Chromium.
FROM python:3.12-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PLAYWRIGHT_BROWSERS_PATH=/app/.tools/ms-playwright \
    PORT=3000

# ffmpeg encodes the films. Node runs the studio server.
# espeak-ng is the offline backup voice. It works when no voice service can be reached.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg nodejs npm libatomic1 espeak-ng \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# The studio starts Python from /app/.venv and ffmpeg from /app/.tools/bin.
# It captures frames with the headless Chromium shell from Playwright.
RUN python3 -m venv /app/.venv \
 && /app/.venv/bin/pip install --upgrade pip \
 && /app/.venv/bin/pip install "edge-tts>=7" "gTTS>=2.5" "playwright>=1.50" "numpy>=2" "soundfile>=0.13" \
 && /app/.venv/bin/playwright install --with-deps --only-shell chromium \
 && mkdir -p /app/.tools/bin \
 && ln -s "$(command -v ffmpeg)" /app/.tools/bin/ffmpeg

# Three.js for the scene. Installed from the lockfile.
COPY studio/package.json studio/package-lock.json studio/
RUN cd studio && npm ci --no-audit --no-fund

# Studio code and the page files.
COPY studio/ studio/

# Rendered films and the job list live here. Mount a disk on this path.
RUN mkdir -p studio/data studio/scene/jobs
VOLUME ["/app/studio/data"]

EXPOSE 3000

CMD ["node", "studio/server.mjs"]
