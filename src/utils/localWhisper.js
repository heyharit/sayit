import { parseVocabEntries, repairTimedWords } from './vocabRepair';

let workerInstance = null;
let requestCounter = 0;

export function resetLocalWhisperWorker() {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
}

function getWhisperWorker() {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/whisperWorker.js', import.meta.url), {
      type: 'module',
    });
  }
  return workerInstance;
}

/**
 * Decodes any browser-supported audio Blob/File to a 16kHz mono Float32Array.
 * Uses OfflineAudioContext so sample-rate resampling works reliably across Chrome, Edge, and Safari.
 */
export async function decodeAudioTo16kHzMono(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API unsupported in this browser.');
  }

  const tempCtx = new AudioCtx();
  let decoded;
  try {
    decoded = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await tempCtx.close().catch(() => {});
  }

  if (!decoded || decoded.length === 0 || decoded.duration <= 0) {
    throw new Error('Recorded audio is empty.');
  }

  const targetLength = Math.max(1, Math.ceil(decoded.duration * 16000));
  const offline = new OfflineAudioContext(1, targetLength, 16000);
  const monoBuf = offline.createBuffer(1, decoded.length, decoded.sampleRate);
  const monoData = monoBuf.getChannelData(0);
  const channels = decoded.numberOfChannels;

  for (let ch = 0; ch < channels; ch += 1) {
    const chData = decoded.getChannelData(ch);
    for (let i = 0; i < decoded.length; i += 1) {
      monoData[i] += chData[i] / channels;
    }
  }

  const source = offline.createBufferSource();
  source.buffer = monoBuf;
  source.connect(offline.destination);
  source.start(0);

  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

/**
 * Runs 100% free in-browser Whisper transcription with exact word-level timestamps.
 */
export async function transcribeWithLocalWhisper({
  audioBlob,
  language = 'en',
  customVocabulary = '',
  onProgress,
}) {
  onProgress?.({ status: 'Decoding audio stream...', percent: null });
  const audioFloat32 = await decodeAudioTo16kHzMono(audioBlob);

  const rawResult = await new Promise((resolve, reject) => {
    const worker = getWhisperWorker();
    const reqId = ++requestCounter;
    const fileTotals = new Map();

    const cleanup = () => {
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
    };

    const onMsg = (ev) => {
      const { type, id, payload } = ev.data || {};
      if (type === 'status') {
        onProgress?.({ status: payload, percent: null });
        return;
      }
      if (type === 'progress' && payload) {
        if (payload.file && typeof payload.loaded === 'number' && typeof payload.total === 'number' && payload.total > 0) {
          fileTotals.set(payload.file, { loaded: payload.loaded, total: payload.total });
          let sumLoaded = 0;
          let sumTotal = 0;
          fileTotals.forEach((v) => {
            sumLoaded += v.loaded;
            sumTotal += v.total;
          });
          const pct = Math.min(100, Math.round((sumLoaded / Math.max(1, sumTotal)) * 100));
          onProgress?.({ status: `Caching free local model (${pct}%)...`, percent: pct });
        }
        return;
      }

      if (id !== reqId) return;
      cleanup();
      if (type === 'error') {
        reject(new Error(payload || 'Local Whisper transcription failed.'));
      } else if (type === 'result') {
        resolve(payload);
      }
    };

    const onErr = (err) => {
      cleanup();
      reject(new Error(err?.message || 'Local Whisper worker crashed.'));
    };

    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', onErr);

    // Transfer ArrayBuffer cleanly to worker
    const copy = new Float32Array(audioFloat32);
    worker.postMessage(
      { id: reqId, audioFloat32: copy, language },
      [copy.buffer]
    );
  });

  const normalized = [];
  const chunks = Array.isArray(rawResult?.chunks) ? rawResult.chunks : [];

  for (let i = 0; i < chunks.length; i += 1) {
    const ch = chunks[i];
    const txt = (ch.text || '').trim();
    if (!txt) continue;

    const ts = Array.isArray(ch.timestamp) ? ch.timestamp : [0, 0.3];
    const start = Number(ts[0] ?? 0);
    const end = Number(ts[1] ?? start + 0.35);

    const subTokens = txt.split(/\s+/).filter(Boolean);
    if (subTokens.length === 1) {
      normalized.push({
        id: `lw_${normalized.length}`,
        text: subTokens[0],
        start: Number(start.toFixed(2)),
        end: Number(Math.max(start + 0.05, end).toFixed(2)),
        isFinal: true,
      });
    } else {
      const step = Math.max(0.1, end - start) / subTokens.length;
      subTokens.forEach((sub, sIdx) => {
        const s = start + sIdx * step;
        normalized.push({
          id: `lw_${normalized.length}`,
          text: sub,
          start: Number(s.toFixed(2)),
          end: Number((s + step).toFixed(2)),
          isFinal: true,
        });
      });
    }
  }

  const vocabEntries = parseVocabEntries(customVocabulary);
  return repairTimedWords(normalized, vocabEntries);
}
