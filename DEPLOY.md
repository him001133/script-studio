# Publish Script Studio on a container host

The studio needs a long-running server, so it cannot run on Freebuff Sites.
It needs:

- Node.js for `studio/server.mjs`
- Python for `studio/make_film.py` and `studio/render_film.py`
- ffmpeg for encoding
- headless Chromium (Playwright) for frame capture
- outbound internet, so the voice model can make narration
- a disk for the job list (`jobs.json`), thumbnails and a small video cache,
  mounted at `/app/studio/data`
- at least 1 GB RAM (2 GB is safer with Chromium), one instance only

The finished films are stored in Telegram, not on the disk. Every film is sent
 to one Telegram chat after it renders, and the studio serves it from Telegram.
Set these environment variables on the host:

- `TELEGRAM_BOT_TOKEN`: token of a Telegram bot (from @BotFather)
- `TELEGRAM_CHAT_ID`: the chat or channel that receives the films (for example
  `@my_channel` or a numeric chat id). Add the bot to that chat first.

The Telegram Bot API lets bots download files up to 20 MB. The studio keeps
 each film under 19 MB: if a film is larger, it encodes it again at a lower
 bitrate before the upload.

The `Dockerfile` in the project root sets all of this up.

## Test the image locally

```bash
docker build -t script-studio .
docker run -p 3000:3000 -v studio-data:/app/studio/data script-studio
```

Open `http://localhost:3000`.

## Render (render.com)

1. Push this project to a GitHub repository.
2. In Render: New → Blueprint, pick the repository. Render reads `render.yaml`
   and sets the Docker runtime, a 1 GB disk at `/app/studio/data` and the port.
   (Or make a Web Service by hand with those same settings.)
3. Choose an instance with at least 2 GB RAM.
4. Create the service. Render gives you a public URL.

## Railway (railway.app)

1. New Project → Deploy from GitHub repository. Railway finds the `Dockerfile`.
2. Add a Volume and mount it at `/app/studio/data`.
3. Generate a domain in Settings → Networking.

## Fly.io

```bash
fly launch --no-deploy     # accept the Dockerfile, do not add databases
fly volumes create studio_data --size 1
# In fly.toml add under [mounts]: source = "studio_data", destination = "/app/studio/data"
fly deploy
```

## Google sign-in (no captcha)

The page shows a "Continue with Google" button when the server has a Google
client id. Google checks the account, so there is no robot captcha. It needs
no client secret and no extra package.

1. Open https://console.cloud.google.com/apis/credentials and pick or make a
   project.
2. If Google asks, set up the OAuth consent screen (External, add your email as
   a test user while the app is in testing).
3. Create credentials → OAuth client ID → Application type "Web application".
4. Add the JavaScript origins: `https://script-studio-lmta.onrender.com` and,
   for local tests, `http://localhost:3000`.
5. Copy the client id (it ends with `.apps.googleusercontent.com`) and set the
   environment variable `GOOGLE_CLIENT_ID` on the host. Render: Settings →
   Environment → Add environment variable → save, then redeploy.

Users who sign in with Google get a username from their email name, like
`rahul` (or `rahul_2` if that name is taken). Films then get ids like
`rahul-1a2b3c4d`. Username and password login stays as it is.

## Notes

- Keep one instance. The render queue is in memory and the job list is one
  file (`studio/data/jobs.json`), so two instances would fight over it.
- A restart clears jobs that were still rendering. Finished films are in
  Telegram and stay available as long as the job list stays on disk.
- Users and sessions are files on the same disk (`studio/data/users.json` and
  `studio/data/sessions.json`). Each user sees only their own films. A film id
  starts with the username, for example `rahul-1a2b3c4d`. On a host without a
  persistent disk, accounts and films are lost at each restart. Mount a disk
  (Render Standard plan) to keep them.
- The voice has a backup chain. The studio tries the chosen edge-tts voice
  first. If that service blocks the server or sends no audio, `make_film.py`
  makes the whole film again with the Google Translate voice (`gTTS`, no key
  needed, needs outbound internet). If Google also fails, it uses the offline
  `espeak-ng` voice in the image. The film card then says "Backup voice".
  Set `TTS_FORCE_BACKUP=1` to skip edge-tts and use the backup voice at once.
- The sample film (`part 5/out/...`) is not in the image. A new install shows
  only the films that users make.
- Set the environment variable `PORT` only if the host needs a different port.
  The server reads it and listens on `0.0.0.0`.
