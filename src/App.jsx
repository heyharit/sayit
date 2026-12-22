import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  Square,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  EyeOff,
  Maximize2,
  Minimize2,
  Play,
  Pause,
  FileAudio,
  AlertCircle,
  Radio,
  Download,
  Smartphone,
} from 'lucide-react';
import StageCanvas from './components/StageCanvas';
import SettingsDrawer from './components/SettingsDrawer';
import StudioTranscriptModal from './components/StudioTranscriptModal';
import {
  DEFAULT_SETTINGS,
  SAMPLE_MONOLOGUE_WORDS,
} from './constants/presets';
import {
  loadSettings,
  saveSettings,
  loadBgImageDataUrl,
  saveBgImageDataUrl,
  clearBgImageDataUrl,
  loadStudioTake,
  saveStudioTake,
  clearStudioTake,
} from './utils/storage';
import {
  BrowserLiveSession,
  DeepgramLiveSession,
  getSupportedAudioMimeType,
  transcribeStudioAudio,
} from './utils/speechEngines';
import { exportStudioVideo } from './utils/videoExporter';
import { countVisibleWordsAtTime } from './utils/typographyLayout';
import {
  deleteWordAt,
  extractAudioPeaks,
  insertWordRelative,
  mergeWordsAt,
  nudgeWordTime,
  parseImportedTakeJson,
  setWordTimeExact,
  splitWordTextAt,
  toggleWordBreakAfter,
} from './utils/wordTimeline';

const MAX_UNDO_HISTORY = 80;

function formatCompactTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export default function App() {
  const [settings, setSettings] = useState(() => loadSettings(DEFAULT_SETTINGS));
  const [storedBgDataUrl, setStoredBgDataUrl] = useState('');

  // Studio UI / Panels
  const [mode, setMode] = useState('live'); // 'live' | 'studio'
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState('typography');
  const [studioModalOpen, setStudioModalOpen] = useState(false);
  const [manualCleanHud, setManualCleanHud] = useState(false);
  const [idleHideHud, setIdleHideHud] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Live Stage State
  const [liveStatus, setLiveStatus] = useState('idle'); // 'idle' | 'connecting' | 'listening'
  const [liveStatusLabel, setLiveStatusLabel] = useState('Ready');
  const [liveWords, setLiveWords] = useState([]);
  const [micVolume, setMicVolume] = useState(0);
  const [errorBanner, setErrorBanner] = useState(null);

  // Studio Take & Playback State
  const [studioRecordingState, setStudioRecordingState] = useState('idle'); // 'idle' | 'recording' | 'transcribing' | 'ready'
  const [studioRecordingSeconds, setStudioRecordingSeconds] = useState(0);
  const [studioWords, setStudioWords] = useState([]);
  const [studioHistory, setStudioHistory] = useState({ past: [], future: [] });
  const [studioAudioBlob, setStudioAudioBlob] = useState(null);
  const [studioAudioUrl, setStudioAudioUrl] = useState('');
  const [studioAudioDuration, setStudioAudioDuration] = useState(0);
  const [studioAudioFileName, setStudioAudioFileName] = useState('');
  const [studioAudioPeaks, setStudioAudioPeaks] = useState([]);
  const [studioCurrentTime, setStudioCurrentTime] = useState(0);
  const [studioError, setStudioError] = useState('');
  const [studioProgress, setStudioProgress] = useState(null);
  const [exportState, setExportState] = useState(null);
  const [isStudioPlaying, setIsStudioPlaying] = useState(false);
  const [studioVisibleWords, setStudioVisibleWords] = useState([]);

  // Sample Demo Playback
  const [isSamplePlaying, setIsSamplePlaying] = useState(false);
  const [sampleVisibleWords, setSampleVisibleWords] = useState([]);

  const liveSessionRef = useRef(null);
  const studioMediaRecorderRef = useRef(null);
  const studioStreamRef = useRef(null);
  const studioRecordTimerRef = useRef(null);
  const studioAudioElRef = useRef(null);
  const studioAudioUrlRef = useRef('');
  const studioRafRef = useRef(null);
  const sampleRafRef = useRef(null);
  const hudIdleTimerRef = useRef(null);
  const wakeLockRef = useRef(null);
  const exportAbortRef = useRef(null);
  const transcriptionRunIdRef = useRef(0);
  const studioWordsRef = useRef([]);
  const studioCurrentTimeRef = useRef(0);
  const studioSegmentEndRef = useRef(null);
  const studioClockStartRef = useRef(0);
  const studioClockOffsetRef = useRef(0);
  const studioTakeHydratedRef = useRef(false);
  const persistTakeTimerRef = useRef(null);

  useEffect(() => {
    studioWordsRef.current = studioWords;
  }, [studioWords]);

  useEffect(() => {
    studioCurrentTimeRef.current = studioCurrentTime;
  }, [studioCurrentTime]);

  useEffect(() => {
    studioAudioUrlRef.current = studioAudioUrl;
  }, [studioAudioUrl]);

  const effectiveStudioDuration = useMemo(() => {
    const lastEnd = studioWords.length > 0 ? studioWords[studioWords.length - 1].end : 0;
    return Math.max(studioAudioDuration || 0, lastEnd);
  }, [studioAudioDuration, studioWords]);

  // Active background URL (either remote pasted URL or IndexedDB local image)
  const effectiveBgImageUrl = useMemo(() => {
    if (settings.bgMode !== 'image') return '';
    return storedBgDataUrl || settings.bgImageRemoteUrl || '';
  }, [settings.bgMode, settings.bgImageRemoteUrl, storedBgDataUrl]);

  const openSettingsTab = useCallback((tab = 'typography') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  // Persist settings updates
  const updateSettings = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const resetAllSettings = useCallback(async () => {
    await clearBgImageDataUrl();
    setStoredBgDataUrl('');
    saveSettings(DEFAULT_SETTINGS);
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const replaceAudioUrl = useCallback((nextBlob) => {
    if (studioAudioUrlRef.current) {
      URL.revokeObjectURL(studioAudioUrlRef.current);
      studioAudioUrlRef.current = '';
    }
    if (!nextBlob) {
      setStudioAudioUrl('');
      return '';
    }
    const url = URL.createObjectURL(nextBlob);
    studioAudioUrlRef.current = url;
    setStudioAudioUrl(url);
    return url;
  }, []);

  // Load saved uploaded image & latest Studio Take from IndexedDB on boot
  useEffect(() => {
    let active = true;

    loadBgImageDataUrl().then((dataUrl) => {
      if (active && dataUrl) setStoredBgDataUrl(dataUrl);
    });

    loadStudioTake()
      .then(async (saved) => {
        if (!active || !saved) return;
        const words = Array.isArray(saved.words) ? saved.words : [];
        if (words.length === 0 && !saved.audioBlob) return;

        setStudioWords(words);
        studioWordsRef.current = words;
        setStudioAudioFileName(saved.fileName || '');
        const fallbackDur = words.length > 0 ? words[words.length - 1].end : 0;
        setStudioAudioDuration(Number(saved.audioDuration) || fallbackDur);
        setStudioVisibleWords(words.slice(0, countVisibleWordsAtTime(words, 0)));
        setStudioRecordingState('ready');

        if (saved.audioBlob) {
          setStudioAudioBlob(saved.audioBlob);
          replaceAudioUrl(saved.audioBlob);
          try {
            const { peaks, duration } = await extractAudioPeaks(saved.audioBlob);
            if (!active) return;
            setStudioAudioPeaks(peaks);
            if (duration > 0) {
              setStudioAudioDuration((prev) => Math.max(prev, duration));
            }
          } catch {
            // Peak decoding is optional for persisted playback
          }
        }
      })
      .finally(() => {
        studioTakeHydratedRef.current = true;
      });

    return () => {
      active = false;
    };
  }, [replaceAudioUrl]);

  // Persist latest Studio Take in IndexedDB whenever words/audio change after boot hydration
  useEffect(() => {
    if (!studioTakeHydratedRef.current) return undefined;
    if (studioRecordingState === 'transcribing' || studioRecordingState === 'recording') {
      return undefined;
    }

    if (persistTakeTimerRef.current) clearTimeout(persistTakeTimerRef.current);
    persistTakeTimerRef.current = setTimeout(() => {
      if (studioWords.length === 0 && !studioAudioBlob) {
        clearStudioTake();
      } else {
        saveStudioTake({
          words: studioWords,
          audioBlob: studioAudioBlob,
          audioDuration: studioAudioDuration,
          fileName: studioAudioFileName,
        });
      }
    }, 350);

    return () => {
      if (persistTakeTimerRef.current) clearTimeout(persistTakeTimerRef.current);
    };
  }, [studioWords, studioAudioBlob, studioAudioDuration, studioAudioFileName, studioRecordingState]);

  // Sync browser fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const acquireWakeLock = async () => {
    try {
      if ('wakeLock' in navigator && !wakeLockRef.current) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      }
    } catch {
      // Optional on unsupported browsers
    }
  };

  const releaseWakeLock = () => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  };

  // Stop sample playback helper
  const stopSample = useCallback(() => {
    if (sampleRafRef.current) {
      cancelAnimationFrame(sampleRafRef.current);
      sampleRafRef.current = null;
    }
    setIsSamplePlaying(false);
  }, []);

  // Stop studio playback helper (keeps current playhead position!)
  const stopStudioPlayback = useCallback(() => {
    studioSegmentEndRef.current = null;
    if (studioRafRef.current) {
      cancelAnimationFrame(studioRafRef.current);
      studioRafRef.current = null;
    }
    if (studioAudioElRef.current) {
      studioAudioElRef.current.pause();
      if (Number.isFinite(studioAudioElRef.current.currentTime)) {
        studioClockOffsetRef.current = studioAudioElRef.current.currentTime;
        setStudioCurrentTime(studioAudioElRef.current.currentTime);
      }
    }
    setIsStudioPlaying(false);
  }, []);

  // Start Live Stage
  const startLive = useCallback(
    async (overrideEngine) => {
      const engine = overrideEngine || settings.liveEngine;
      setErrorBanner(null);
      stopSample();
      stopStudioPlayback();

      if (liveSessionRef.current) {
        liveSessionRef.current.stop();
        liveSessionRef.current = null;
      }

      const commonCallbacks = {
        onWords: (tokens) => setLiveWords(tokens),
        onStatus: (status, label) => {
          setLiveStatus(status);
          setLiveStatusLabel(label);
        },
        onError: (msg) => {
          setErrorBanner({
            message: msg,
            showQuickBrowserFallback: engine === 'deepgram',
            showQuickDeepgramFallback: engine === 'browser',
          });
          setLiveStatus('idle');
          releaseWakeLock();
        },
        onVolume: (v) => setMicVolume(v),
      };

      const session =
        engine === 'deepgram'
          ? new DeepgramLiveSession({
              apiKey: settings.deepgramApiKey,
              language: settings.language,
              customVocabulary: settings.customVocabulary,
              ...commonCallbacks,
            })
          : new BrowserLiveSession({
              language: settings.language,
              customVocabulary: settings.customVocabulary,
              ...commonCallbacks,
            });

      liveSessionRef.current = session;
      setMode('live');
      setLiveWords([]);
      setIdleHideHud(false);
      await acquireWakeLock();

      try {
        await session.start();
      } catch (err) {
        const msg = err?.message || 'Could not start speech session.';
        setErrorBanner({
          message: msg,
          showQuickBrowserFallback: engine === 'deepgram',
        });
        setLiveStatus('idle');
        setLiveStatusLabel('Ready');
        liveSessionRef.current = null;
        releaseWakeLock();
      }
    },
    [
      settings.liveEngine,
      settings.deepgramApiKey,
      settings.language,
      settings.customVocabulary,
      stopSample,
      stopStudioPlayback,
    ]
  );

  const stopLive = useCallback(() => {
    if (liveSessionRef.current) {
      liveSessionRef.current.stop();
      liveSessionRef.current = null;
    }
    setLiveStatus('idle');
    setLiveStatusLabel('Ready');
    setMicVolume(0);
    releaseWakeLock();
  }, []);

  // Play Sample Story
  const startSample = useCallback(() => {
    stopLive();
    stopStudioPlayback();
    stopSample();
    setErrorBanner(null);
    setMode('live');
    setSampleVisibleWords([]);
    setIdleHideHud(false);
    setIsSamplePlaying(true);

    const startTime = performance.now();
    const totalDuration = SAMPLE_MONOLOGUE_WORDS[SAMPLE_MONOLOGUE_WORDS.length - 1].end + 1.2;
    let lastCount = -1;

    const tick = () => {
      const elapsed = (performance.now() - startTime) / 1000;
      const count = countVisibleWordsAtTime(SAMPLE_MONOLOGUE_WORDS, elapsed);
      if (count !== lastCount) {
        lastCount = count;
        setSampleVisibleWords(SAMPLE_MONOLOGUE_WORDS.slice(0, count));
      }

      if (elapsed < totalDuration) {
        sampleRafRef.current = requestAnimationFrame(tick);
      } else {
        setIsSamplePlaying(false);
        sampleRafRef.current = null;
      }
    };
    sampleRafRef.current = requestAnimationFrame(tick);
  }, [stopLive, stopSample, stopStudioPlayback]);

  // Clear stage words
  const clearStage = useCallback(() => {
    stopSample();
    stopStudioPlayback();
    setSampleVisibleWords([]);
    if (liveSessionRef.current) {
      liveSessionRef.current.resetTranscript();
    } else {
      setLiveWords([]);
    }
    setStudioVisibleWords([]);
  }, [stopSample, stopStudioPlayback]);

  // Upload background image
  const handleUploadBgImage = useCallback(
    (file) => {
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = reader.result;
        if (typeof dataUrl === 'string') {
          await saveBgImageDataUrl(dataUrl);
          setStoredBgDataUrl(dataUrl);
          updateSettings({ bgMode: 'image', bgImageRemoteUrl: '' });
        }
      };
      reader.readAsDataURL(file);
    },
    [updateSettings]
  );

  const handleSetBgImageUrl = useCallback(
    async (url) => {
      await clearBgImageDataUrl();
      setStoredBgDataUrl('');
      updateSettings({ bgMode: 'image', bgImageRemoteUrl: url });
    },
    [updateSettings]
  );

  const handleClearBgImage = useCallback(async () => {
    await clearBgImageDataUrl();
    setStoredBgDataUrl('');
    updateSettings({ bgImageRemoteUrl: '', bgMode: 'solid' });
  }, [updateSettings]);

  // Safe timeline mutation helper with Undo / Redo history stack
  const commitStudioWords = useCallback((nextWords, { recordHistory = true } = {}) => {
    const prevWords = studioWordsRef.current;
    if (nextWords === prevWords) return;
    if (recordHistory) {
      setStudioHistory((h) => ({
        past: [...h.past.slice(-(MAX_UNDO_HISTORY - 1)), prevWords],
        future: [],
      }));
    }
    studioWordsRef.current = nextWords;
    setStudioWords(nextWords);

    const lastEnd = nextWords.length > 0 ? nextWords[nextWords.length - 1].end : 0;
    setStudioAudioDuration((prev) => Math.max(prev, lastEnd));

    const visibleCount = countVisibleWordsAtTime(nextWords, studioCurrentTimeRef.current);
    setStudioVisibleWords(nextWords.slice(0, visibleCount));
  }, []);

  const handleUndoStudioWords = useCallback(() => {
    setStudioHistory((h) => {
      if (h.past.length === 0) return h;
      const previous = h.past[h.past.length - 1];
      const current = studioWordsRef.current;
      studioWordsRef.current = previous;
      setStudioWords(previous);
      setStudioVisibleWords(
        previous.slice(0, countVisibleWordsAtTime(previous, studioCurrentTimeRef.current))
      );
      return {
        past: h.past.slice(0, -1),
        future: [current, ...h.future.slice(0, MAX_UNDO_HISTORY - 1)],
      };
    });
  }, []);

  const handleRedoStudioWords = useCallback(() => {
    setStudioHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      const current = studioWordsRef.current;
      studioWordsRef.current = next;
      setStudioWords(next);
      setStudioVisibleWords(
        next.slice(0, countVisibleWordsAtTime(next, studioCurrentTimeRef.current))
      );
      return {
        past: [...h.past.slice(-(MAX_UNDO_HISTORY - 1)), current],
        future: h.future.slice(1),
      };
    });
  }, []);

  // Process Studio audio OR video blob with stale-run race-condition guard
  const processStudioAudioBlob = useCallback(
    async (blob, fileName = '') => {
      const runId = ++transcriptionRunIdRef.current;

      setStudioRecordingState('transcribing');
      setStudioError('');
      setStudioProgress({ status: 'Preparing media & waveform...', percent: null });
      setStudioAudioFileName(fileName || 'recorded-take.webm');
      setStudioAudioBlob(blob);
      setStudioAudioPeaks([]);
      setStudioCurrentTime(0);
      studioClockOffsetRef.current = 0;
      replaceAudioUrl(blob);

      // Extract waveform peaks & true media duration in parallel (handles audio & video files)
      const peakPromise = extractAudioPeaks(blob)
        .then((res) => {
          if (runId !== transcriptionRunIdRef.current) return null;
          setStudioAudioPeaks(res.peaks || []);
          if (res.duration > 0) setStudioAudioDuration(res.duration);
          return res;
        })
        .catch(() => null);

      try {
        const words = await transcribeStudioAudio({
          audioBlob: blob,
          engine: settings.studioEngine || 'local',
          groqApiKey: settings.groqApiKey,
          groqModel: settings.groqModel,
          deepgramApiKey: settings.deepgramApiKey,
          language: settings.language,
          customVocabulary: settings.customVocabulary,
          onProgress: (p) => {
            if (runId === transcriptionRunIdRef.current) {
              setStudioProgress(p);
            }
          },
        });

        // Ignore stale transcription if user started a newer recording/upload
        if (runId !== transcriptionRunIdRef.current) return;

        const peakInfo = await peakPromise;
        if (runId !== transcriptionRunIdRef.current) return;

        setStudioHistory({ past: [], future: [] });
        studioWordsRef.current = words;
        setStudioWords(words);
        setStudioVisibleWords([]);
        const lastEnd = words.length > 0 ? words[words.length - 1].end : 0;
        setStudioAudioDuration(Math.max(peakInfo?.duration || 0, lastEnd));
        setStudioProgress(null);
        setStudioRecordingState('ready');
        setMode('studio');
      } catch (err) {
        if (runId !== transcriptionRunIdRef.current) return;
        setStudioError(err?.message || 'Transcription failed.');
        setStudioProgress(null);
        setStudioRecordingState('idle');
      }
    },
    [
      settings.studioEngine,
      settings.groqApiKey,
      settings.groqModel,
      settings.deepgramApiKey,
      settings.language,
      settings.customVocabulary,
      replaceAudioUrl,
    ]
  );

  // Studio Take: record audio blob
  const handleStartStudioRecord = async () => {
    setStudioError('');
    stopLive();
    stopSample();
    stopStudioPlayback();
    // Invalidate any in-flight transcription
    transcriptionRunIdRef.current += 1;
    setStudioProgress(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      studioStreamRef.current = stream;
      const mimeType = getSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 })
        : new MediaRecorder(stream);

      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        if (studioRecordTimerRef.current) {
          clearInterval(studioRecordTimerRef.current);
          studioRecordTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        studioStreamRef.current = null;

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        await processStudioAudioBlob(blob, 'recorded-take.webm');
      };

      studioMediaRecorderRef.current = recorder;
      recorder.start(250);
      setStudioRecordingSeconds(0);
      setStudioRecordingState('recording');
    } catch (err) {
      setStudioError(err?.message || 'Microphone access denied.');
      setStudioRecordingState('idle');
    }
  };

  // Count elapsed seconds while Studio recording is active
  useEffect(() => {
    if (studioRecordingState !== 'recording') return undefined;
    const t0 = Date.now();
    const timer = setInterval(() => {
      setStudioRecordingSeconds(Math.floor((Date.now() - t0) / 1000));
    }, 250);
    studioRecordTimerRef.current = timer;
    return () => {
      clearInterval(timer);
      studioRecordTimerRef.current = null;
    };
  }, [studioRecordingState]);

  const handleStopStudioRecord = () => {
    if (studioMediaRecorderRef.current && studioMediaRecorderRef.current.state !== 'inactive') {
      studioMediaRecorderRef.current.stop();
    }
  };

  const handleUploadStudioAudioFile = async (file) => {
    stopLive();
    stopSample();
    stopStudioPlayback();
    await processStudioAudioBlob(file, file.name || 'uploaded-media');
  };

  // Safe non-drifting Word Timeline edit handlers
  const handleUpdateStudioWordText = useCallback(
    (index, nextText) => {
      const res = splitWordTextAt(studioWordsRef.current, index, nextText);
      if (res.splitCount > 0) {
        commitStudioWords(res.words);
      }
      return res;
    },
    [commitStudioWords]
  );

  const handleUpdateStudioWordFontSlot = useCallback(
    (index, nextSlot) => {
      const next = studioWordsRef.current.map((item, idx) => {
        if (idx !== index) return item;
        if (!nextSlot) {
          const rest = { ...item };
          delete rest.fontSlot;
          return rest;
        }
        return { ...item, fontSlot: nextSlot };
      });
      commitStudioWords(next);
    },
    [commitStudioWords]
  );

  const handleDeleteStudioWord = useCallback(
    (index, bridgeGap = false) => {
      const res = deleteWordAt(studioWordsRef.current, index, { bridgeGap });
      commitStudioWords(res.words);
      return res;
    },
    [commitStudioWords]
  );

  const handleInsertStudioWord = useCallback(
    (index, position = 'after', text = 'word') => {
      const res = insertWordRelative(
        studioWordsRef.current,
        index,
        position,
        text,
        effectiveStudioDuration
      );
      commitStudioWords(res.words);
      return res;
    },
    [commitStudioWords, effectiveStudioDuration]
  );

  const handleMergeStudioWord = useCallback(
    (index, direction = 'next') => {
      const res = mergeWordsAt(studioWordsRef.current, index, direction);
      if (res.words !== studioWordsRef.current) {
        commitStudioWords(res.words);
      }
      return res;
    },
    [commitStudioWords]
  );

  const handleNudgeStudioWordTime = useCallback(
    (index, field, deltaSec) => {
      const next = nudgeWordTime(
        studioWordsRef.current,
        index,
        field,
        deltaSec,
        effectiveStudioDuration
      );
      commitStudioWords(next);
    },
    [commitStudioWords, effectiveStudioDuration]
  );

  const handleSetStudioWordTimeExact = useCallback(
    (index, field, valueSec) => {
      const next = setWordTimeExact(
        studioWordsRef.current,
        index,
        field,
        valueSec,
        effectiveStudioDuration
      );
      commitStudioWords(next);
    },
    [commitStudioWords, effectiveStudioDuration]
  );

  const handleToggleStudioBreakAfter = useCallback(
    (index) => {
      const next = toggleWordBreakAfter(studioWordsRef.current, index);
      commitStudioWords(next);
    },
    [commitStudioWords]
  );

  const handleImportStudioJsonWords = useCallback(
    (rawText) => {
      const parsed = parseImportedTakeJson(rawText);
      commitStudioWords(parsed.words);
      setStudioAudioDuration((prev) => Math.max(prev, parsed.duration));
      if (parsed.title && !studioAudioBlob) {
        setStudioAudioFileName(parsed.title);
      }
      setStudioRecordingState('ready');
      setMode('studio');
      return { count: parsed.words.length };
    },
    [commitStudioWords, studioAudioBlob]
  );

  const handleLoadSampleIntoStudio = () => {
    transcriptionRunIdRef.current += 1;
    stopStudioPlayback();
    replaceAudioUrl(null);
    setStudioAudioBlob(null);
    setStudioAudioPeaks([]);
    setStudioAudioFileName('meditations-sample');
    setStudioError('');
    setStudioProgress(null);
    setStudioHistory({ past: [], future: [] });
    studioWordsRef.current = SAMPLE_MONOLOGUE_WORDS;
    setStudioWords(SAMPLE_MONOLOGUE_WORDS);
    setStudioVisibleWords([]);
    setStudioCurrentTime(0);
    studioClockOffsetRef.current = 0;
    setStudioAudioDuration(SAMPLE_MONOLOGUE_WORDS[SAMPLE_MONOLOGUE_WORDS.length - 1].end);
    setStudioRecordingState('ready');
    setMode('studio');
  };

  const handleClearStudioTake = useCallback(async () => {
    transcriptionRunIdRef.current += 1;
    stopStudioPlayback();
    replaceAudioUrl(null);
    setStudioAudioBlob(null);
    setStudioAudioPeaks([]);
    setStudioAudioFileName('');
    setStudioAudioDuration(0);
    setStudioCurrentTime(0);
    studioClockOffsetRef.current = 0;
    setStudioWords([]);
    studioWordsRef.current = [];
    setStudioVisibleWords([]);
    setStudioHistory({ past: [], future: [] });
    setStudioError('');
    setStudioProgress(null);
    setStudioRecordingState('idle');
    await clearStudioTake();
  }, [stopStudioPlayback, replaceAudioUrl]);

  const handleExportStudioVideo = useCallback(
    async (aspectOption, bgOverride) => {
      const effectiveAspect = aspectOption || settings.exportAspect || 'auto';
      const effectiveBg = bgOverride || settings.exportBgOverride || 'stage';
      if (studioWords.length === 0 || exportState) return;
      stopLive();
      stopSample();
      stopStudioPlayback();
      setStudioError('');

      const controller = new AbortController();
      exportAbortRef.current = controller;
      setExportState({
        percent: 0,
        elapsedSec: 0,
        totalDurationSec: effectiveStudioDuration || 5,
      });

      try {
        const res = await exportStudioVideo({
          words: studioWords,
          audioBlob: studioAudioBlob,
          settings,
          bgImageUrl: effectiveBgImageUrl,
          aspectOption: effectiveAspect,
          bgOverride: effectiveBg,
          abortSignal: controller.signal,
          onProgress: (p) => setExportState(p),
        });

        const url = URL.createObjectURL(res.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } catch (err) {
        if (err?.message !== 'Export cancelled.') {
          setStudioError(err?.message || 'Could not export video.');
          setStudioModalOpen(true);
        }
      } finally {
        exportAbortRef.current = null;
        setExportState(null);
      }
    },
    [
      studioWords,
      exportState,
      studioAudioBlob,
      effectiveStudioDuration,
      settings,
      effectiveBgImageUrl,
      stopLive,
      stopSample,
      stopStudioPlayback,
    ]
  );

  const handleCancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  // Seek playback directly to any moment (used by waveform scrubber & bottom dock)
  const seekStudioTo = useCallback(
    (timeSec) => {
      const maxDur = Math.max(0.1, effectiveStudioDuration);
      const clamped = Math.max(0, Math.min(maxDur, Number(timeSec) || 0));
      studioClockOffsetRef.current = clamped;
      studioClockStartRef.current = performance.now();
      setStudioCurrentTime(clamped);

      if (studioAudioElRef.current) {
        try {
          studioAudioElRef.current.currentTime = clamped;
        } catch {
          // Audio element may not have loaded metadata yet
        }
      }

      const words = studioWordsRef.current;
      const count = countVisibleWordsAtTime(words, clamped);
      setStudioVisibleWords(words.slice(0, count));
      setMode('studio');
    },
    [effectiveStudioDuration]
  );

  // Play synced studio audio + animated words from current playhead or specified offset
  const playStudioTake = useCallback(
    (startOverride = null, endLimit = null) => {
      const words = studioWordsRef.current;
      if (words.length === 0) return;
      stopLive();
      stopSample();
      stopStudioPlayback();
      setMode('studio');
      setIdleHideHud(false);

      const maxDur = effectiveStudioDuration || (words[words.length - 1].end + 0.5);
      let startAt =
        typeof startOverride === 'number'
          ? startOverride
          : studioCurrentTimeRef.current;

      if (startAt >= maxDur - 0.08 && typeof startOverride !== 'number') {
        startAt = 0;
      }
      startAt = Math.max(0, Math.min(maxDur, startAt));
      studioSegmentEndRef.current = typeof endLimit === 'number' ? endLimit : null;

      // Audio element backed playback
      if (studioAudioUrl && studioAudioElRef.current) {
        const audio = studioAudioElRef.current;
        try {
          audio.currentTime = startAt;
        } catch {
          // Ignore until metadata loads
        }
        setStudioCurrentTime(startAt);
        setStudioVisibleWords(words.slice(0, countVisibleWordsAtTime(words, startAt)));
        setIsStudioPlaying(true);
        let lastCount = -1;

        const syncLoop = () => {
          const current = audio.currentTime;
          setStudioCurrentTime(current);
          const count = countVisibleWordsAtTime(studioWordsRef.current, current);
          if (count !== lastCount) {
            lastCount = count;
            setStudioVisibleWords(studioWordsRef.current.slice(0, count));
          }

          if (
            studioSegmentEndRef.current !== null &&
            current >= studioSegmentEndRef.current
          ) {
            studioSegmentEndRef.current = null;
            audio.pause();
            setIsStudioPlaying(false);
            studioRafRef.current = null;
            return;
          }

          if (!audio.paused && !audio.ended) {
            studioRafRef.current = requestAnimationFrame(syncLoop);
          } else {
            setIsStudioPlaying(false);
            studioRafRef.current = null;
          }
        };

        audio
          .play()
          .then(() => {
            studioRafRef.current = requestAnimationFrame(syncLoop);
          })
          .catch((err) => {
            setStudioError(err?.message || 'Could not play audio.');
            setIsStudioPlaying(false);
          });
      } else {
        // Sample/no-audio take -> monotonic clock playback with seek & snippet support
        studioClockOffsetRef.current = startAt;
        studioClockStartRef.current = performance.now();
        const endSec =
          studioSegmentEndRef.current !== null
            ? studioSegmentEndRef.current
            : words[words.length - 1].end + 1.0;

        setStudioCurrentTime(startAt);
        setStudioVisibleWords(words.slice(0, countVisibleWordsAtTime(words, startAt)));
        setIsStudioPlaying(true);
        let lastCount = -1;

        const tick = () => {
          const elapsed =
            studioClockOffsetRef.current + (performance.now() - studioClockStartRef.current) / 1000;
          const clamped = Math.min(elapsed, endSec);
          setStudioCurrentTime(clamped);
          const count = countVisibleWordsAtTime(studioWordsRef.current, clamped);
          if (count !== lastCount) {
            lastCount = count;
            setStudioVisibleWords(studioWordsRef.current.slice(0, count));
          }
          if (elapsed < endSec) {
            studioRafRef.current = requestAnimationFrame(tick);
          } else {
            studioSegmentEndRef.current = null;
            studioClockOffsetRef.current = clamped;
            setIsStudioPlaying(false);
            studioRafRef.current = null;
          }
        };
        studioRafRef.current = requestAnimationFrame(tick);
      }
    },
    [studioAudioUrl, effectiveStudioDuration, stopLive, stopSample, stopStudioPlayback]
  );

  const playStudioSegment = useCallback(
    (startSec, endSec) => {
      playStudioTake(startSec, endSec);
    },
    [playStudioTake]
  );

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked outside user gesture
    }
  }, []);

  // Auto-hide HUD while speaking or playing back when enabled
  const isActivelyPerforming =
    liveStatus === 'listening' || isStudioPlaying || isSamplePlaying;
  const canAutoHideHud =
    settings.autoHideHud && isActivelyPerforming && !settingsOpen && !studioModalOpen;

  useEffect(() => {
    if (hudIdleTimerRef.current) clearTimeout(hudIdleTimerRef.current);

    if (canAutoHideHud) {
      hudIdleTimerRef.current = setTimeout(() => setIdleHideHud(true), 2000);
    }

    return () => {
      if (hudIdleTimerRef.current) clearTimeout(hudIdleTimerRef.current);
    };
  }, [canAutoHideHud]);

  // Wake HUD gently on mouse movement when auto-hidden
  useEffect(() => {
    const handlePointerMove = () => {
      if (manualCleanHud) return;
      if (idleHideHud) {
        setIdleHideHud(false);
      }
      if (hudIdleTimerRef.current) clearTimeout(hudIdleTimerRef.current);
      if (canAutoHideHud) {
        hudIdleTimerRef.current = setTimeout(() => setIdleHideHud(true), 2400);
      }
    };

    window.addEventListener('mousemove', handlePointerMove);
    return () => window.removeEventListener('mousemove', handlePointerMove);
  }, [manualCleanHud, idleHideHud, canAutoHideHud]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        if (studioModalOpen) return;
        e.preventDefault();
        if (mode === 'live') {
          if (liveStatus === 'idle') startLive();
          else stopLive();
        } else if (isStudioPlaying) {
          stopStudioPlayback();
        } else if (studioWords.length > 0) {
          playStudioTake();
        } else {
          setStudioModalOpen(true);
        }
      } else if ((e.key === 's' || e.key === 'S') && !studioModalOpen) {
        setSettingsOpen((o) => !o);
      } else if ((e.key === 'h' || e.key === 'H') && !studioModalOpen) {
        setManualCleanHud((m) => !m);
      } else if ((e.key === 'c' || e.key === 'C') && !studioModalOpen) {
        clearStage();
      } else if ((e.key === 'f' || e.key === 'F') && !studioModalOpen) {
        toggleFullscreen();
      } else if (e.key === 'Escape') {
        if (exportState) {
          exportAbortRef.current?.abort();
          return;
        }
        if (settingsOpen) setSettingsOpen(false);
        else if (studioModalOpen) setStudioModalOpen(false);
        else if (manualCleanHud) setManualCleanHud(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    mode,
    liveStatus,
    isStudioPlaying,
    studioWords.length,
    settingsOpen,
    studioModalOpen,
    manualCleanHud,
    exportState,
    startLive,
    stopLive,
    stopStudioPlayback,
    playStudioTake,
    clearStage,
    toggleFullscreen,
  ]);

  // Clean up streams/sessions only on unmount
  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
      liveSessionRef.current?.stop();
      stopSample();
      stopStudioPlayback();
      releaseWakeLock();
      if (studioAudioUrlRef.current) {
        URL.revokeObjectURL(studioAudioUrlRef.current);
      }
      if (studioStreamRef.current) {
        studioStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [stopSample, stopStudioPlayback]);

  // Decide which words feed the main giant stage right now
  const displayedWords = useMemo(() => {
    if (isSamplePlaying || (sampleVisibleWords.length > 0 && liveWords.length === 0 && mode === 'live' && liveStatus === 'idle')) {
      return sampleVisibleWords;
    }
    if (mode === 'studio') {
      return studioVisibleWords;
    }
    return liveWords;
  }, [isSamplePlaying, sampleVisibleWords, liveWords, mode, liveStatus, studioVisibleWords]);

  const hudVisible = !manualCleanHud && !(canAutoHideHud && idleHideHud);

  const handleStageTap = () => {
    if (manualCleanHud) {
      setManualCleanHud(false);
      return;
    }
    if (idleHideHud) {
      setIdleHideHud(false);
    }
  };

  const hasDeepgramKey = Boolean(settings.deepgramApiKey?.trim());

  return (
    <div className="relative w-screen h-[100dvh] overflow-hidden bg-black">
      {/* Hidden hardware audio element for Studio Sync playback */}
      {studioAudioUrl && (
        <audio
          ref={studioAudioElRef}
          src={studioAudioUrl}
          onEnded={() => setIsStudioPlaying(false)}
          className="hidden"
        />
      )}

      {/* Full-Screen Kinetic Typography Canvas */}
      <StageCanvas
        words={displayedWords}
        settings={settings}
        bgImageUrl={effectiveBgImageUrl}
        isRunning={isActivelyPerforming}
        onStageTap={handleStageTap}
      />

      {/* Top HUD Bar */}
      <header
        className={`fixed top-0 left-0 right-0 z-30 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 transition-all duration-300 ${
          hudVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none'
        }`}
      >
        {/* Left: Brand & Mode Switch */}
        <div className="flex items-center gap-2 bg-black/65 backdrop-blur-xl border border-white/10 rounded-full p-1 shadow-xl">
          <button
            type="button"
            onClick={() => setMode('live')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
              mode === 'live' ? 'bg-white text-black shadow-sm' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Live Voice</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopLive();
              setMode('studio');
            }}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
              mode === 'studio' ? 'bg-white text-black shadow-sm' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <FileAudio className="w-3.5 h-3.5" />
            <span>Studio Sync</span>
          </button>
        </div>

        {/* Right: Quick Studio Tools */}
        <div className="flex items-center gap-1.5 bg-black/65 backdrop-blur-xl border border-white/10 rounded-full p-1 shadow-xl">
          <button
            type="button"
            onClick={startSample}
            title="Preview Meditations sample monologue"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-zinc-200 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Test Sample</span>
          </button>

          <button
            type="button"
            onClick={() => updateSettings({ showSafeZone: !settings.showSafeZone })}
            title="Toggle 9:16 Reels/TikTok Safe-Zone guide (preview only)"
            className={`p-2 rounded-full transition-colors ${
              settings.showSafeZone
                ? 'bg-emerald-400/20 text-emerald-300 ring-1 ring-emerald-400/40'
                : 'text-zinc-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={clearStage}
            title="Clear text (C)"
            className="p-2 rounded-full text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setManualCleanHud(true)}
            title="Hide all UI for clean screen recording (H)"
            className="p-2 rounded-full text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle fullscreen (F)"
            className="p-2 rounded-full text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => openSettingsTab('typography')}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Settings</span>
          </button>
        </div>
      </header>

      {/* Error / Key Setup Banner */}
      {errorBanner && hudVisible && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-30 w-[92%] max-w-xl bg-[#141114]/95 backdrop-blur-xl border border-amber-400/35 rounded-2xl p-4 shadow-2xl text-white">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 text-xs leading-relaxed">
              <p className="text-zinc-100 font-medium">{errorBanner.message}</p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setErrorBanner(null);
                    openSettingsTab('speech');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white text-black font-semibold hover:bg-zinc-200 transition-colors"
                >
                  Open Settings
                </button>
                {errorBanner.showQuickBrowserFallback && (
                  <button
                    type="button"
                    onClick={() => {
                      updateSettings({ liveEngine: 'browser' });
                      setErrorBanner(null);
                      startLive('browser');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors"
                  >
                    Use Browser Mic Right Now
                  </button>
                )}
                {errorBanner.showQuickDeepgramFallback && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorBanner(null);
                        if (!hasDeepgramKey) {
                          openSettingsTab('speech');
                          return;
                        }
                        updateSettings({ liveEngine: 'deepgram' });
                        startLive('deepgram');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-400 text-black font-semibold hover:bg-emerald-300 transition-colors"
                    >
                      {hasDeepgramKey ? 'Switch to Deepgram PCM' : 'Add Deepgram Key'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorBanner(null);
                        setMode('studio');
                        setStudioModalOpen(true);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors"
                    >
                      Use Free Local Whisper
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  className="px-2.5 py-1.5 text-zinc-400 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Floating Control Dock */}
      <footer
        className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 max-w-[95vw] transition-all duration-300 ${
          hudVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6 pointer-events-none'
        }`}
      >
        {/* Subtle bottom Studio Sync scrub bar */}
        {mode === 'studio' && studioWords.length > 0 && (
          <div className="w-[min(92vw,520px)] flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-xl border border-white/12 shadow-lg">
            <span className="font-mono text-[10px] text-emerald-300 w-9 text-right shrink-0">
              {formatCompactTime(studioCurrentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, effectiveStudioDuration)}
              step={0.05}
              value={Math.min(studioCurrentTime, Math.max(0.1, effectiveStudioDuration))}
              onChange={(e) => seekStudioTo(parseFloat(e.target.value))}
              aria-label="Studio take playback scrubber"
              className="flex-1 h-1 accent-emerald-400 bg-white/20 rounded-full cursor-pointer"
            />
            <span className="font-mono text-[10px] text-zinc-400 w-9 shrink-0">
              {formatCompactTime(effectiveStudioDuration)}
            </span>
          </div>
        )}

        <div className="flex flex-wrap justify-center items-center gap-1.5 sm:gap-2 bg-black/75 backdrop-blur-2xl border border-white/15 rounded-3xl sm:rounded-full p-1.5 shadow-2xl">
          {mode === 'live' ? (
            <>
              {liveStatus === 'idle' ? (
                <>
                  <div className="flex items-center bg-white/5 rounded-full p-0.5 border border-white/10">
                    {[
                      { id: 'browser', label: 'Fast & Free' },
                      { id: 'deepgram', label: 'Deepgram PCM' },
                    ].map((eng) => (
                      <button
                        key={eng.id}
                        type="button"
                        onClick={() => updateSettings({ liveEngine: eng.id })}
                        className={`px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-all ${
                          settings.liveEngine === eng.id
                            ? 'bg-white/20 text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {eng.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => startLive()}
                    className="flex items-center gap-2 px-5 sm:px-6 py-2.5 sm:py-3 rounded-full bg-white text-black hover:bg-zinc-200 font-semibold text-sm whitespace-nowrap transition-all active:scale-95"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Start Speaking</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={stopLive}
                  className="relative flex items-center gap-2.5 px-6 py-3 rounded-full bg-red-500 text-white hover:bg-red-600 font-semibold text-sm transition-all active:scale-95"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full bg-white transition-transform"
                    style={{ transform: `scale(${1 + micVolume * 0.7})` }}
                  />
                  <span>{liveStatus === 'connecting' ? 'Connecting...' : 'Stop Mic'}</span>
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStudioModalOpen(true)}
                className="flex items-center gap-2 px-5 py-3 rounded-full bg-white text-black hover:bg-zinc-200 font-semibold text-sm transition-all"
              >
                <FileAudio className="w-4 h-4" />
                <span>{studioWords.length > 0 ? 'Edit Take / Record New' : 'Record or Upload Take'}</span>
              </button>

              {studioWords.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => (isStudioPlaying ? stopStudioPlayback() : playStudioTake())}
                    className="flex items-center gap-2 px-5 py-3 rounded-full bg-emerald-400 text-black hover:bg-emerald-300 font-semibold text-sm transition-all"
                  >
                    {isStudioPlaying ? (
                      <>
                        <Pause className="w-4 h-4 fill-current" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        <span>Play Synced</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      exportState
                        ? handleCancelExport()
                        : handleExportStudioVideo(
                            settings.exportAspect || 'auto',
                            settings.exportBgOverride || 'stage'
                          )
                    }
                    className="flex items-center gap-2 px-4 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white font-medium text-sm transition-all"
                    title={`Export MP4 (${settings.exportAspect || 'auto'} · ${settings.exportBgOverride || 'stage'})`}
                  >
                    <Download className="w-4 h-4" />
                    <span>{exportState ? `${exportState.percent}%` : 'Download MP4'}</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>

        <div className="px-3 py-1 rounded-full bg-black/50 backdrop-blur-md text-[10px] font-mono text-zinc-400 tracking-wide">
          {mode === 'live' ? liveStatusLabel : 'Studio Sync'} · Space: Run · S: Settings · H: Clean Stage
        </div>
      </footer>

      {/* Settings Drawer */}
      {settingsOpen && (
        <SettingsDrawer
          key={settingsTab}
          isOpen={settingsOpen}
          initialTab={settingsTab}
          onClose={() => setSettingsOpen(false)}
          settings={settings}
          onUpdate={updateSettings}
          onReset={resetAllSettings}
          bgImageUrl={effectiveBgImageUrl}
          onUploadBgImage={handleUploadBgImage}
          onSetBgImageUrl={handleSetBgImageUrl}
          onClearBgImage={handleClearBgImage}
        />
      )}

      {/* Studio Record, Transcribe & Word Timeline Modal */}
      <StudioTranscriptModal
        isOpen={studioModalOpen}
        onClose={() => setStudioModalOpen(false)}
        recordingState={studioRecordingState}
        recordingSeconds={studioRecordingSeconds}
        studioWords={studioWords}
        audioDuration={effectiveStudioDuration}
        audioFileName={studioAudioFileName}
        audioPeaks={studioAudioPeaks}
        hasAudioBlob={Boolean(studioAudioBlob)}
        currentTime={studioCurrentTime}
        isPlaying={isStudioPlaying}
        studioError={studioError}
        studioEngine={settings.studioEngine || 'local'}
        studioProgress={studioProgress}
        exportState={exportState}
        exportAspect={settings.exportAspect || 'auto'}
        exportBgOverride={settings.exportBgOverride || 'stage'}
        onChangeExportAspect={(v) => updateSettings({ exportAspect: v })}
        onChangeExportBgOverride={(v) => updateSettings({ exportBgOverride: v })}
        canUndo={studioHistory.past.length > 0}
        canRedo={studioHistory.future.length > 0}
        onUndo={handleUndoStudioWords}
        onRedo={handleRedoStudioWords}
        onSelectStudioEngine={(eng) => updateSettings({ studioEngine: eng })}
        onStartRecord={handleStartStudioRecord}
        onStopRecord={handleStopStudioRecord}
        onUploadAudioFile={handleUploadStudioAudioFile}
        onUpdateWordText={handleUpdateStudioWordText}
        onUpdateWordFontSlot={handleUpdateStudioWordFontSlot}
        onDeleteWord={handleDeleteStudioWord}
        onInsertWord={handleInsertStudioWord}
        onMergeWord={handleMergeStudioWord}
        onNudgeWordTime={handleNudgeStudioWordTime}
        onSetWordTimeExact={handleSetStudioWordTimeExact}
        onToggleBreakAfter={handleToggleStudioBreakAfter}
        onImportJsonWords={handleImportStudioJsonWords}
        onClearTake={handleClearStudioTake}
        specialFontIds={settings.specialFontIds || []}
        onPlayTake={() => playStudioTake()}
        onPauseTake={stopStudioPlayback}
        onSeek={seekStudioTo}
        onPlaySegment={playStudioSegment}
        onExportVideo={handleExportStudioVideo}
        onCancelExport={handleCancelExport}
        onLoadSample={handleLoadSampleIntoStudio}
      />
    </div>
  );
}
