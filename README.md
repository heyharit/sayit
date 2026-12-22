# SayIt — Kinetic Voice Typography Studio

Live Demo: [sayitstudio.vercel.app](https://sayitstudio.vercel.app)

A standalone browser-based kinetic typography studio built with React, Vite, Tailwind CSS, Framer Motion, WebCodecs, and on-device Whisper WASM. Turn live speech or pre-recorded audio into screen-filling, word-synchronized typography with instant 60fps MP4 video export.

---

## Features Built

### 1. Live Voice Stage
- **Fast & Free Forever (`BrowserLiveSession`)**: Uses native Web Speech API (`maxAlternatives = 5`) paired with sub-millisecond custom vocabulary scoring and phonetic/unit repair ([`src/utils/vocabRepair.js`](src/utils/vocabRepair.js)). Note: Brave, Arc, and some VPNs block Google's browser speech endpoint (`network` error); use Chrome/Edge for browser mode or switch to Deepgram PCM.
- **Deepgram Nova-3 Fast PCM (`DeepgramLiveSession`)**: Streams raw 16 kHz `linear16` PCM audio via `AudioWorklet` over WebSocket (`~2048`-sample packets) with `keyterm` boosting and smart formatting.

### 2. Studio Sync (Audio Record / Upload + Word-Level Alignment)
- **100% Free Local Whisper (`whisperWorker.js`)**: Runs quantized `q8` ONNX Whisper models (`onnx-community/whisper-base.en_timestamped` / `whisper-base_timestamped`) inside a Web Worker via `@huggingface/transformers` (`device: 'wasm'`).
  - Downloads `~73 MB` once into the browser's `transformers-cache` Cache Storage and reuses it across refreshes/sessions (view size or clear anytime in **Settings -> Speech & Keys**).
  - Decodes uploaded or recorded audio cleanly to 16 kHz mono via `OfflineAudioContext` ([`src/utils/localWhisper.js`](src/utils/localWhisper.js)).
- **Cloud Alternatives**: Deepgram Nova-3 batch or Groq (`whisper-large-v3` / `whisper-large-v3-turbo`) via user API keys.
- **Word Timeline Editor**: Click any transcribed word in [`StudioTranscriptModal`](src/components/StudioTranscriptModal.jsx) to edit spelling without breaking audio sync, or switch to **Tag Special Fonts** to manually paint words with `S1`, `S2`, or `Primary`.

### 3. Fast Offline 60fps HD MP4 Video Export ([`src/utils/videoExporter.js`](src/utils/videoExporter.js))
- **WebCodecs + `mp4-muxer`**: Encodes offline as fast as your GPU/CPU can render frames—zero real-time `1x` screen watching, zero HUD chrome, and zero screen-capture prompts.
- **60 fps H.264 + 48 kHz Stereo AAC**: Hardware-preferred H.264 Level 5.0/4.2 encoding at `16 Mbps` (`avc1.640032` fallback chain) + `OfflineAudioContext` resampling to `48 kHz` stereo AAC (`mp4a.40.2`), falling back to `MediaRecorder` only on browsers without `WebCodecs`.
- **1:1 Visual & Motion Parity**: Shares [`typographyLayout.js`](src/utils/typographyLayout.js) font assignments, line-breaking, and box sizing with [`StageCanvas.jsx`](src/components/StageCanvas.jsx), matching Framer Motion's analytical `pop` spring (`stiffness: 520, damping: 28, mass: 0.6`), cubic-bezier `snap`/`slide`/`blur` curves, accent-to-past color handoffs, soft blurred `textShadow`, `.sayit-grain` texture, and `0.15s` page fades.
- **Background Modes**: Export **Original Stage (Exact Look)** by default (`stage`), **Pure Black**, **Chroma Key Green (`#00FF00`)**, or **Chroma Key Blue (`#0000FF`)** at `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`), or stage aspect match.

### 4. Multi-Typography Mixer, Fonts & Quick Themes ([`src/constants/presets.js`](src/constants/presets.js))
- **Up to 3 Typographies Live & Exported**: Select **1 Primary** font plus **up to 2 Special Accent fonts** (`+S`) in **Settings -> Typography**, with deterministic `Smart Emphasis` (key/long/numbered/punctuated words), `Random Mix`, `Manual Only`, adjustable frequency, and per-word `Tag Special Fonts` overrides in Studio Sync.
- **19 Curated Google Fonts**: Including `Instrument Serif`, `EB Garamond`, `Cormorant Garamond`, `Playfair Display`, `Marcellus`, `Cinzel Decorative`, `Londrina Solid`, `Anton`, `Bebas Neue`, `Syne`, `Archivo Black`, `Oswald`, `Plus Jakarta Sans`, `Inter`, `Space Grotesk`, `JetBrains Mono`, `Share Tech Mono`, `Caveat`, and `Permanent Marker`.
- **22 Quick Themes**: Original 10 (`Pitch Black`, `Epub Parchment`, `Ataraxia Cyber`, `White Paper`, `Klein Poster`, `Crimson Noir`, `Amber CRT`, `Forest Archive`, `Chroma Green`, `Chroma Blue`) plus 12 curated palettes (`Espresso Gold`, `Tokyo Rose`, `Acid Obsidian`, `Terracotta Print`, `Velvet Violet`, `Kodak Sunset`, `Swiss Vermilion`, `Hyper Cobalt`, `Sage Studio`, `Cherry Velvet`, `Cold Titanium`, and `Solar Poster`).
- **Display & Motion**: `Full-Screen Page` (`pageCapacity` words/page with sentence-aware page breaks) or `Center Slam` (`1`–`3` words per beat), plus `Pop`, `Instant Snap`, `Cinema Blur`, and `Editorial Rise`.
- **Persistence**: Settings persist to `localStorage`; custom background images persist offline in IndexedDB ([`src/utils/storage.js`](src/utils/storage.js)).

---

## Quick Start (Portable Setup)

This folder (`sayit/`) is completely self-contained. If you move it to another directory or machine:

```bash
cd sayit
npm install
npm run dev
```

### Production Build & Preview
```bash
npm run lint
npm run build
npm run preview
```

### Optional API Keys (`.env`)
Copy `.env.example` to `.env` (or configure keys directly inside the app's **Settings -> Speech & Keys** drawer, stored in `localStorage`):

```env
VITE_DEEPGRAM_API_KEY=
VITE_GROQ_API_KEY=
```

> Security note: `.gitignore` ignores `.env`, `*.local`, `.vite`, `node_modules`, and `dist`. Never commit your `.env` file if initializing a public Git repository.

---

## Keyboard Shortcuts
- `Space` — Start/stop Live Mic or Play/Pause Studio Sync
- `S` — Toggle Studio Settings drawer
- `H` — Toggle Clean Stage (hide/show HUD)
- `C` — Clear words on stage
- `F` — Toggle fullscreen
- `Esc` — Close open drawer/modal, exit Clean Mode, or cancel active MP4 export

---

## Project Structure

```text
sayit/
├── index.html                        # Google Fonts links & Tailwind dark root shell
├── package.json                      # React 19, Vite 7, Tailwind 4, Framer Motion, Transformers.js, mp4-muxer
├── vite.config.js                    # Vite config (excludes Transformers/ORT WASM from late dep reload)
├── eslint.config.js                  # ESLint browser + worker rules
├── .env.example                      # Optional VITE_DEEPGRAM_API_KEY / VITE_GROQ_API_KEY template
├── .gitignore                        # Ignores node_modules, dist, .vite, and .env secrets
└── src/
    ├── main.jsx                      # React root mount
    ├── index.css                     # Tailwind CSS + .sayit-scroll & .sayit-grain utilities
    ├── App.jsx                       # Application controller, live/studio playback sync, HUD & shortcuts
    ├── components/
    │   ├── StageCanvas.jsx           # Fullscreen kinetic typography stage (DOM + Framer Motion)
    │   ├── SettingsDrawer.jsx        # Typography, colors/backgrounds, motion, vocabulary & model cache UI
    │   └── StudioTranscriptModal.jsx # Voice recorder, audio upload, word editor & 60fps MP4 export bar
    ├── constants/
    │   └── presets.js                # 19 font presets, 10 color themes, animations & sample monologue
    ├── utils/
    │   ├── speechEngines.js          # Browser Speech API, Deepgram PCM WebSocket, Deepgram & Groq batch
    │   ├── localWhisper.js           # 16 kHz mono decoder + Web Worker bridge for on-device Whisper
    │   ├── vocabRepair.js            # <1ms custom vocabulary scoring, fuzzy spelling & unit repair
    │   ├── typographyLayout.js       # Shared word pagination, slam chunking & box-fitting typography sizing
    │   ├── videoExporter.js          # Offline 60fps WebCodecs + mp4-muxer MP4 renderer & MediaRecorder fallback
    │   └── storage.js                # localStorage settings, IndexedDB bg image & Whisper Cache Storage helpers
    └── workers/
        └── whisperWorker.js          # Web Worker running @huggingface/transformers WASM ASR + timestamps
```
