/**
 * Speech recognition & studio transcription engines for SayIt.
 * Supports:
 *  1. Fast & Free Forever Live Engine (Chrome/Edge SpeechRecognition maxAlternatives=5 + <1ms vocab/phonetic repair + watchdog)
 *  2. Deepgram Nova-3 Fast 16kHz linear16 PCM WebSocket streaming (~80ms packets)
 *  3. Pre-recorded Studio Take word-timestamp transcription (Groq Whisper Large-v3 or Deepgram Nova-3 Batch)
 */

import { parseVocabEntries, pickBestAlternative, repairTranscript } from './vocabRepair';
import { transcribeWithLocalWhisper } from './localWhisper';

export function parseKeyterms(vocabString = '') {
  return vocabString
    .split(/[\n,]+/)
    .map((term) => term.trim())
    .filter(Boolean)
    .slice(0, 50);
}

export function getSupportedAudioMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

function getExtensionFromMime(mime = '') {
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('wav')) return 'wav';
  return 'webm';
}

function tokenizePhrase(text = '', isFinal = false, startIndex = 0) {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => ({
      id: `tok_${startIndex + idx}`,
      text: word,
      isFinal,
    }));
}

function downsampleAndEncodeInt16(floatSamples, sourceRate, targetRate = 16000) {
  if (!floatSamples || floatSamples.length === 0) return new Int16Array(0);
  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.floor(floatSamples.length / ratio));
  const result = new Int16Array(outputLength);

  for (let i = 0; i < outputLength; i += 1) {
    const srcIdx = i * ratio;
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(floatSamples.length - 1, idx0 + 1);
    const frac = srcIdx - idx0;
    const sample = floatSamples[idx0] * (1 - frac) + floatSamples[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    result[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return result;
}

const PCM_WORKLET_CODE = `
class SayItPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Float32Array(2048);
    this._offset = 0;
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      this._buffer[this._offset++] = input[i];
      if (this._offset >= this._buffer.length) {
        this.port.postMessage(this._buffer.slice());
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('sayit-pcm-processor', SayItPcmProcessor);
`;

/**
 * Low-Latency Live Streaming Session using Deepgram Nova-3 over raw 16kHz linear16 PCM WebSocket.
 * Eliminates browser MediaRecorder container buffering lag.
 */
export class DeepgramLiveSession {
  constructor({ apiKey, language = 'en', customVocabulary = '', onWords, onStatus, onError, onVolume }) {
    this.apiKey = (apiKey || '').trim();
    this.language = language;
    this.customVocabulary = customVocabulary;
    this.onWords = onWords;
    this.onStatus = onStatus;
    this.onError = onError;
    this.onVolume = onVolume;

    this.socket = null;
    this.stream = null;
    this.keepAliveTimer = null;
    this.audioCtx = null;
    this.workletNode = null;
    this.scriptNode = null;
    this.workletUrl = null;
    this.sourceNode = null;
    this.committedTokens = [];
    this.interimTokens = [];
    this.isStopping = false;
  }

  async start() {
    if (!this.apiKey) {
      throw new Error('Deepgram API key missing. Switch to Fast & Free mode or add a key in Settings.');
    }

    this.onStatus?.('connecting', 'Requesting microphone...');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const params = new URLSearchParams({
      model: 'nova-3',
      encoding: 'linear16',
      sample_rate: '16000',
      channels: '1',
      smart_format: 'true',
      punctuate: 'true',
      interim_results: 'true',
      endpointing: '200',
      utterance_end_ms: '1000',
    });

    if (this.language && this.language !== 'auto') {
      params.set('language', this.language);
    }

    for (const term of parseKeyterms(this.customVocabulary)) {
      params.append('keyterm', term);
    }

    const wsUrl = `wss://api.deepgram.com/v1/listen?${params.toString()}`;
    this.onStatus?.('connecting', 'Connecting to Deepgram Fast PCM...');

    this.socket = new WebSocket(wsUrl, ['token', this.apiKey]);
    this.socket.binaryType = 'arraybuffer';

    this.socket.onopen = async () => {
      if (this.isStopping) {
        this.stop();
        return;
      }

      try {
        await this.startPcmCapture();
        this.onStatus?.('listening', 'Deepgram Nova-3 Fast PCM');
      } catch (err) {
        this.onError?.(err?.message || 'Failed to initialize audio capture.');
        this.stop();
        return;
      }

      this.keepAliveTimer = setInterval(() => {
        if (this.socket?.readyState === WebSocket.OPEN) {
          this.socket.send(JSON.stringify({ type: 'KeepAlive' }));
        }
      }, 8000);
    };

    this.socket.onmessage = (msg) => {
      try {
        const data = JSON.parse(msg.data);
        if (data.type === 'Error') {
          this.onError?.(data.description || data.message || 'Deepgram stream error');
          return;
        }
        const alt = data.channel?.alternatives?.[0];
        if (!alt) return;

        const transcript = (alt.transcript || '').trim();
        const isFinal = Boolean(data.is_final);

        if (isFinal) {
          if (transcript) {
            const baseIdx = this.committedTokens.length;
            let newFinal = [];
            if (Array.isArray(alt.words) && alt.words.length > 0) {
              newFinal = alt.words
                .map((w) => (w.punctuated_word || w.word || '').trim())
                .filter(Boolean)
                .map((text, idx) => ({
                  id: `tok_${baseIdx + idx}`,
                  text,
                  isFinal: true,
                }));
            } else {
              newFinal = tokenizePhrase(transcript, true, baseIdx);
            }
            this.committedTokens = [...this.committedTokens, ...newFinal];
          }
          this.interimTokens = [];
          this.emit();
        } else {
          this.interimTokens = transcript
            ? tokenizePhrase(transcript, false, this.committedTokens.length)
            : [];
          this.emit();
        }
      } catch (err) {
        console.warn('[Deepgram parse notice]:', err);
      }
    };

    this.socket.onerror = () => {
      if (!this.isStopping) {
        this.onError?.('Deepgram WebSocket failed. Verify your Deepgram API key and internet connection.');
      }
    };

    this.socket.onclose = (ev) => {
      if (!this.isStopping && ev.code !== 1000) {
        const reason = ev.reason || `Connection closed (${ev.code}).`;
        this.onError?.(reason);
      }
      this.cleanupResources();
      if (!this.isStopping) {
        this.onStatus?.('idle', 'Stopped');
      }
    };
  }

  async startPcmCapture() {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) {
      throw new Error('Web Audio API unsupported in this browser.');
    }

    this.audioCtx = new AudioContextCtor({ latencyHint: 'interactive' });
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
    const sourceRate = this.audioCtx.sampleRate;

    const sendFloatChunk = (floatChunk) => {
      if (this.isStopping || this.socket?.readyState !== WebSocket.OPEN) return;

      // Compute RMS volume locally in the same pass
      let sumSq = 0;
      for (let i = 0; i < floatChunk.length; i += 4) {
        sumSq += floatChunk[i] * floatChunk[i];
      }
      const rms = Math.sqrt(sumSq / Math.max(1, floatChunk.length / 4));
      this.onVolume?.(Math.min(1, rms * 6));

      const int16 = downsampleAndEncodeInt16(floatChunk, sourceRate, 16000);
      if (int16.length > 0) {
        this.socket.send(int16.buffer);
      }
    };

    if (this.audioCtx.audioWorklet) {
      try {
        const blob = new Blob([PCM_WORKLET_CODE], { type: 'application/javascript' });
        this.workletUrl = URL.createObjectURL(blob);
        await this.audioCtx.audioWorklet.addModule(this.workletUrl);
        this.workletNode = new AudioWorkletNode(this.audioCtx, 'sayit-pcm-processor');
        this.workletNode.port.onmessage = (ev) => sendFloatChunk(ev.data);
        this.sourceNode.connect(this.workletNode);
        this.workletNode.connect(this.audioCtx.destination);
        return;
      } catch {
        // Fallback smoothly to ScriptProcessorNode if worklet blocked
      }
    }

    this.scriptNode = this.audioCtx.createScriptProcessor(2048, 1, 1);
    this.scriptNode.onaudioprocess = (ev) => {
      const channel = ev.inputBuffer.getChannelData(0);
      sendFloatChunk(channel);
    };
    this.sourceNode.connect(this.scriptNode);
    this.scriptNode.connect(this.audioCtx.destination);
  }

  emit() {
    this.onWords?.([...this.committedTokens, ...this.interimTokens]);
  }

  resetTranscript() {
    this.committedTokens = [];
    this.interimTokens = [];
    this.emit();
  }

  cleanupResources() {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    try {
      this.workletNode?.disconnect();
      this.scriptNode?.disconnect();
      this.sourceNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.workletNode = null;
    this.scriptNode = null;
    this.sourceNode = null;

    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }

    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.onVolume?.(0);
  }

  stop() {
    this.isStopping = true;
    if (this.interimTokens.length > 0) {
      const baseIdx = this.committedTokens.length;
      const promoted = this.interimTokens.map((t, idx) => ({
        ...t,
        id: `tok_${baseIdx + idx}`,
        isFinal: true,
      }));
      this.committedTokens = [...this.committedTokens, ...promoted];
      this.interimTokens = [];
      this.emit();
    }

    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(JSON.stringify({ type: 'CloseStream' }));
        this.socket.close(1000, 'User stopped');
      } catch {
        // Ignore
      }
    }
    this.socket = null;
    this.cleanupResources();
    this.onStatus?.('idle', 'Ready');
  }
}

/**
 * Fast & Free Forever Live Engine:
 * Native low-latency Web Speech API enhanced with:
 *  - maxAlternatives=5 scoring against user Custom Vocabulary
 *  - Zero-delay phonetic & multi-word phrase repair ("e pub" -> "epub", "meditation" -> "Meditations", "128 gb" -> "128 GB")
 *  - Duplicate-final index guard for Android Chrome + tight continuous restart watchdog
 */
export class BrowserLiveSession {
  constructor({ language = 'en-US', customVocabulary = '', onWords, onStatus, onError }) {
    this.language = language === 'auto' ? 'en-US' : language;
    this.vocabEntries = parseVocabEntries(customVocabulary);
    this.onWords = onWords;
    this.onStatus = onStatus;
    this.onError = onError;

    this.recognition = null;
    this.isActive = false;
    this.committedTokens = [];
    this.interimTokens = [];
    this.processedFinalIdx = -1;
    this.consecutiveNetworkErrors = 0;
  }

  start() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      throw new Error('Fast & Free speech mode requires Chrome, Edge, or Safari. Switch to Deepgram Nova-3 if using Firefox.');
    }

    this.isActive = true;
    this.bootRecognition(SpeechRec);
  }

  isSentenceStart() {
    if (this.committedTokens.length === 0) return true;
    const prev = this.committedTokens[this.committedTokens.length - 1]?.text || '';
    return /[.!?…]$/.test(prev);
  }

  bootRecognition(SpeechRec) {
    if (!this.isActive) return;

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.lang = this.language === 'en' ? 'en-US' : this.language;
    this.processedFinalIdx = -1;

    rec.onstart = () => {
      this.onStatus?.('listening', 'Fast & Free Live · Vocab Boost On');
    };

    rec.onresult = (event) => {
      this.consecutiveNetworkErrors = 0;
      let currentInterim = '';

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const chosenText = pickBestAlternative(res, this.vocabEntries);
        if (!chosenText) continue;

        if (res.isFinal) {
          if (i <= this.processedFinalIdx) continue;
          this.processedFinalIdx = i;

          const repaired = repairTranscript(
            chosenText,
            this.vocabEntries,
            this.isSentenceStart()
          );
          const baseIdx = this.committedTokens.length;
          const newWords = repaired.map((word, idx) => ({
            id: `tok_${baseIdx + idx}`,
            text: word,
            isFinal: true,
          }));
          this.committedTokens = [...this.committedTokens, ...newWords];
        } else {
          currentInterim = `${currentInterim} ${chosenText}`.trim();
        }
      }

      if (currentInterim) {
        const repairedInterim = repairTranscript(
          currentInterim,
          this.vocabEntries,
          this.isSentenceStart()
        );
        const baseIdx = this.committedTokens.length;
        this.interimTokens = repairedInterim.map((word, idx) => ({
          id: `tok_${baseIdx + idx}`,
          text: word,
          isFinal: false,
        }));
      } else {
        this.interimTokens = [];
      }

      this.onWords?.([...this.committedTokens, ...this.interimTokens]);
    };

    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.isActive = false;
        this.onError?.('Microphone permission denied.');
        this.onStatus?.('idle', 'Permission denied');
      } else if (event.error === 'network') {
        this.consecutiveNetworkErrors += 1;
        if (this.consecutiveNetworkErrors >= 2) {
          this.isActive = false;
          this.onError?.(
            'Browser Speech blocked ("network" error). Brave, Arc, and VPNs block Google\'s browser speech servers — use Google Chrome for Fast & Free, switch to Deepgram PCM, or use Studio Sync (Free Local Whisper).'
          );
          this.onStatus?.('idle', 'Browser speech blocked');
        }
      } else if (event.error === 'audio-capture') {
        this.isActive = false;
        this.onError?.('No microphone found or microphone is in use by another app.');
        this.onStatus?.('idle', 'No mic detected');
      } else if (event.error === 'language-not-supported') {
        this.isActive = false;
        this.onError?.('Selected language is unsupported by browser speech recognition.');
        this.onStatus?.('idle', 'Language error');
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        console.warn('[Browser Speech notice]:', event.error);
      }
    };

    rec.onend = () => {
      if (this.interimTokens.length > 0) {
        const baseIdx = this.committedTokens.length;
        const promoted = this.interimTokens.map((t, idx) => ({
          ...t,
          id: `tok_${baseIdx + idx}`,
          isFinal: true,
        }));
        this.committedTokens = [...this.committedTokens, ...promoted];
        this.interimTokens = [];
        this.onWords?.([...this.committedTokens]);
      }
      if (this.isActive) {
        const delay = this.consecutiveNetworkErrors > 0 ? 450 : 60;
        setTimeout(() => this.bootRecognition(SpeechRec), delay);
      } else {
        this.onStatus?.('idle', 'Ready');
      }
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      // Ignore already-started race cleanly
    }
  }

  resetTranscript() {
    this.committedTokens = [];
    this.interimTokens = [];
    this.onWords?.([]);
  }

  stop() {
    this.isActive = false;
    try {
      this.recognition?.stop();
    } catch {
      // Ignore
    }
    this.recognition = null;
    this.onStatus?.('idle', 'Ready');
  }
}

/**
 * Transcribes a recorded or uploaded audio Blob with exact per-word start/end timestamps.
 */
export async function transcribeStudioAudio({
  audioBlob,
  engine = 'local',
  groqApiKey = '',
  groqModel = 'whisper-large-v3',
  deepgramApiKey = '',
  language = 'en',
  customVocabulary = '',
  onProgress,
}) {
  if (!audioBlob || audioBlob.size === 0) {
    throw new Error('No audio recorded to transcribe.');
  }

  if (engine === 'local') {
    return transcribeWithLocalWhisper({
      audioBlob,
      language,
      customVocabulary,
      onProgress,
    });
  }

  if (engine === 'deepgram') {
    return transcribeWithDeepgramBatch({
      audioBlob,
      apiKey: deepgramApiKey,
      language,
      customVocabulary,
    });
  }

  return transcribeWithGroqWhisper({
    audioBlob,
    apiKey: groqApiKey,
    model: groqModel,
    language,
    customVocabulary,
  });
}

async function transcribeWithGroqWhisper({ audioBlob, apiKey, model, language, customVocabulary }) {
  const key = (apiKey || '').trim();
  if (!key) {
    throw new Error('Groq API key missing. Add a free Groq key in Settings -> Speech & Keys (or switch Studio Engine to Deepgram).');
  }

  const maxBytes = 25 * 1024 * 1024;
  if (audioBlob.size > maxBytes) {
    throw new Error('Audio exceeds Groq free-tier 25 MB upload limit. Record under ~15 minutes or compress the audio.');
  }

  const ext = getExtensionFromMime(audioBlob.type);
  const file = new File([audioBlob], `sayit-take.${ext}`, { type: audioBlob.type || 'audio/webm' });

  const formData = new FormData();
  formData.append('file', file);
  formData.append('model', model || 'whisper-large-v3');
  formData.append('response_format', 'verbose_json');
  formData.append('timestamp_granularities[]', 'word');
  formData.append('temperature', '0');

  if (language && language !== 'auto') {
    formData.append('language', language);
  }
  if (customVocabulary && customVocabulary.trim()) {
    formData.append('prompt', customVocabulary.trim());
  }

  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
    },
    body: formData,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error?.message || `Groq transcription failed (${response.status})`);
  }

  const rawWords = Array.isArray(payload.words) ? payload.words : [];
  const words = rawWords
    .map((w, idx) => ({
      id: `gw_${idx}`,
      text: (w.word || '').trim(),
      start: Number(w.start ?? 0),
      end: Number(w.end ?? w.start ?? 0),
      isFinal: true,
    }))
    .filter((w) => w.text);

  if (words.length === 0 && payload.text) {
    const tokens = payload.text.trim().split(/\s+/).filter(Boolean);
    const totalDuration = Number(payload.duration || tokens.length * 0.35);
    const step = totalDuration / Math.max(1, tokens.length);
    return tokens.map((token, idx) => ({
      id: `gw_fb_${idx}`,
      text: token,
      start: Number((idx * step).toFixed(2)),
      end: Number(((idx + 1) * step).toFixed(2)),
      isFinal: true,
    }));
  }

  return words;
}

async function transcribeWithDeepgramBatch({ audioBlob, apiKey, language, customVocabulary }) {
  const key = (apiKey || '').trim();
  if (!key) {
    throw new Error('Deepgram API key missing. Add your free Deepgram key in Settings -> Speech & Keys.');
  }

  const params = new URLSearchParams({
    model: 'nova-3',
    smart_format: 'true',
    punctuate: 'true',
  });
  if (language && language !== 'auto') {
    params.set('language', language);
  }
  for (const term of parseKeyterms(customVocabulary)) {
    params.append('keyterm', term);
  }

  const response = await fetch(`https://api.deepgram.com/v1/listen?${params.toString()}`, {
    method: 'POST',
    headers: {
      Authorization: `Token ${key}`,
      'Content-Type': audioBlob.type || 'audio/webm',
    },
    body: audioBlob,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.err_msg || payload?.message || `Deepgram transcription failed (${response.status})`);
  }

  const alt = payload?.results?.channels?.[0]?.alternatives?.[0];
  const rawWords = Array.isArray(alt?.words) ? alt.words : [];

  return rawWords
    .map((w, idx) => ({
      id: `dgb_${idx}`,
      text: (w.punctuated_word || w.word || '').trim(),
      start: Number(w.start ?? 0),
      end: Number(w.end ?? w.start ?? 0),
      isFinal: true,
    }))
    .filter((w) => w.text);
}
