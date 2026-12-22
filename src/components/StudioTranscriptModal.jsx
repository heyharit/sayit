import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Play,
  Pause,
  Square,
  Mic,
  Upload,
  Loader2,
  Sparkles,
  Check,
  AlertCircle,
  Download,
  Undo2,
  Redo2,
  Trash2,
  ArrowLeftToLine,
  ArrowRightToLine,
  Merge,
  CornerDownLeft,
  Volume2,
  FileJson,
  FileText,
  RotateCcw,
} from 'lucide-react';
import { FONT_PRESETS } from '../constants/presets';
import { supportsFastWebCodecs } from '../utils/videoExporter';
import {
  MIN_GAP_FOR_INSERT,
  exportTakeJson,
  exportToSrt,
  exportToVtt,
  getNeighborGaps,
} from '../utils/wordTimeline';

function formatTimePrecise(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toFixed(2).padStart(5, '0')}`;
}

function formatTimer(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

function triggerDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function isMediaFile(file) {
  if (!file) return false;
  if (file.type?.startsWith('audio/') || file.type?.startsWith('video/')) return true;
  return /\.(mp3|m4a|wav|ogg|flac|aac|webm|mp4|mov|m4v|mkv|ogv)$/i.test(file.name || '');
}

/**
 * Lightweight Canvas 2D waveform scrubber showing decoded audio peaks,
 * playhead position, and selected word [start, end] highlight.
 */
function WaveformScrubber({
  peaks = [],
  duration = 0,
  currentTime = 0,
  selectedWord = null,
  onSeek,
}) {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const draggingRef = useRef(false);

  const safeDuration = Math.max(
    0.1,
    Number(duration) || (selectedWord?.end ?? 0) + 0.5
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = containerRef.current;
    if (!canvas || !wrap) return;

    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle background track
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.fillRect(0, 0, w, h);

    // Selected word [start, end] highlight span
    if (selectedWord) {
      const sx = Math.max(0, Math.min(w, (selectedWord.start / safeDuration) * w));
      const ex = Math.max(sx + 2, Math.min(w, (selectedWord.end / safeDuration) * w));
      ctx.fillStyle = 'rgba(251, 191, 36, 0.18)';
      ctx.fillRect(sx, 0, ex - sx, h);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.fillRect(sx, 0, 1.5, h);
      ctx.fillRect(ex - 1.5, 0, 1.5, h);
    }

    // Center baseline
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(0, h / 2 - 0.5, w, 1);

    // Waveform peaks (or flat rhythm guide if sample has no audio file)
    const playX = Math.max(0, Math.min(w, (currentTime / safeDuration) * w));
    if (peaks && peaks.length > 0) {
      const barCount = peaks.length;
      const step = w / barCount;
      const barW = Math.max(1.2, step * 0.62);
      const maxBarH = h * 0.78;

      for (let i = 0; i < barCount; i += 1) {
        const amp = Math.max(0.05, Math.min(1, peaks[i] || 0));
        const barH = amp * maxBarH;
        const x = i * step + (step - barW) / 2;
        const y = (h - barH) / 2;
        const inPlayed = x + barW / 2 <= playX;
        const inSelected =
          selectedWord &&
          (x + barW / 2) / w >= selectedWord.start / safeDuration &&
          (x + barW / 2) / w <= selectedWord.end / safeDuration;

        if (inSelected) {
          ctx.fillStyle = inPlayed ? 'rgba(251, 191, 36, 0.98)' : 'rgba(251, 191, 36, 0.65)';
        } else if (inPlayed) {
          ctx.fillStyle = 'rgba(52, 211, 153, 0.92)';
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
        }
        ctx.fillRect(x, y, barW, barH);
      }
    } else {
      ctx.fillStyle = 'rgba(52, 211, 153, 0.35)';
      ctx.fillRect(0, h / 2 - 2, playX, 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(playX, h / 2 - 2, Math.max(0, w - playX), 4);
    }

    // Playhead line
    ctx.fillStyle = '#34D399';
    ctx.fillRect(Math.max(0, Math.min(w - 2, playX - 1)), 0, 2, h);
  }, [peaks, safeDuration, currentTime, selectedWord]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const wrap = containerRef.current;
    if (!wrap) return undefined;
    const ro = new ResizeObserver(() => draw());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [draw]);

  const seekFromEvent = (e) => {
    const wrap = containerRef.current;
    if (!wrap || !onSeek) return;
    const rect = wrap.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(ratio * safeDuration);
  };

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={0}
      aria-label="Audio waveform scrubber"
      aria-valuemin={0}
      aria-valuemax={Number(safeDuration.toFixed(2))}
      aria-valuenow={Number(currentTime.toFixed(2))}
      onPointerDown={(e) => {
        draggingRef.current = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        seekFromEvent(e);
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) seekFromEvent(e);
      }}
      onPointerUp={(e) => {
        draggingRef.current = false;
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onSeek?.(Math.max(0, currentTime - 0.5));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          onSeek?.(Math.min(safeDuration, currentTime + 0.5));
        }
      }}
      className="relative flex-1 h-14 rounded-lg overflow-hidden border border-white/10 cursor-pointer select-none focus:outline-none focus:ring-1 focus:ring-emerald-400/60"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}

export default function StudioTranscriptModal({
  isOpen,
  onClose,
  recordingState, // 'idle' | 'recording' | 'transcribing' | 'ready'
  recordingSeconds,
  studioWords,
  audioDuration,
  audioFileName = '',
  audioPeaks = [],
  hasAudioBlob = false,
  currentTime = 0,
  isPlaying = false,
  studioError,
  studioEngine,
  studioProgress,
  exportState, // null | { percent, elapsedSec, totalDurationSec }
  exportAspect = 'auto',
  exportBgOverride = 'stage',
  onChangeExportAspect,
  onChangeExportBgOverride,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onSelectStudioEngine,
  onStartRecord,
  onStopRecord,
  onUploadAudioFile,
  onUpdateWordText,
  onUpdateWordFontSlot,
  onDeleteWord,
  onInsertWord,
  onMergeWord,
  onNudgeWordTime,
  onSetWordTimeExact,
  onToggleBreakAfter,
  onImportJsonWords,
  onClearTake,
  specialFontIds = [],
  onPlayTake,
  onPauseTake,
  onSeek,
  onPlaySegment,
  onExportVideo,
  onCancelExport,
  onLoadSample,
}) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [editingIndex, setEditingIndex] = useState(null);
  const [draftWord, setDraftWord] = useState('');
  const [timelineTool, setTimelineTool] = useState('edit'); // 'edit' | 'font'
  const [isDragOver, setIsDragOver] = useState(false);
  const [insertText, setInsertText] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [localError, setLocalError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const pillRefs = useRef([]);
  const noticeTimerRef = useRef(null);

  const fastExportSupported = supportsFastWebCodecs();

  const flashNotice = useCallback((msg) => {
    setStatusNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setStatusNotice(''), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const clampedSelectedIndex =
    studioWords.length === 0
      ? -1
      : Math.max(0, Math.min(studioWords.length - 1, selectedIndex));

  const selectedWord =
    clampedSelectedIndex >= 0 ? studioWords[clampedSelectedIndex] : null;

  const neighborGaps = useMemo(
    () =>
      clampedSelectedIndex >= 0
        ? getNeighborGaps(studioWords, clampedSelectedIndex, audioDuration)
        : { beforeGap: 0, afterGap: 0 },
    [studioWords, clampedSelectedIndex, audioDuration]
  );

  const specialFonts = useMemo(
    () =>
      (specialFontIds || [])
        .slice(0, 2)
        .map((id) => FONT_PRESETS.find((f) => f.id === id))
        .filter(Boolean),
    [specialFontIds]
  );

  const startEditing = useCallback(
    (idx) => {
      if (idx < 0 || idx >= studioWords.length) return;
      setSelectedIndex(idx);
      setEditingIndex(idx);
      setDraftWord(studioWords[idx].text);
    },
    [studioWords]
  );

  const commitWordEdit = useCallback(
    (idx, nextFocusIdx = null) => {
      const cleaned = draftWord.trim();
      setEditingIndex(null);
      setDraftWord('');
      if (cleaned && idx >= 0 && idx < studioWords.length) {
        const res = onUpdateWordText?.(idx, cleaned);
        if (res?.splitCount > 1) {
          flashNotice(`Split into ${res.splitCount} words proportionally`);
        }
      }
      if (typeof nextFocusIdx === 'number' && nextFocusIdx >= 0 && nextFocusIdx < studioWords.length) {
        setSelectedIndex(nextFocusIdx);
        requestAnimationFrame(() => pillRefs.current[nextFocusIdx]?.focus());
      }
    },
    [draftWord, studioWords.length, onUpdateWordText, flashNotice]
  );

  // Global modal shortcuts: Undo / Redo + Escape
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      const inTextInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inTextInput) {
        e.preventDefault();
        if (e.shiftKey) {
          if (canRedo) {
            onRedo?.();
            flashNotice('Redid change');
          }
        } else if (canUndo) {
          onUndo?.();
          flashNotice('Undid change');
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !inTextInput) {
        e.preventDefault();
        if (canRedo) {
          onRedo?.();
          flashNotice('Redid change');
        }
        return;
      }

      if (e.key === 'Escape' && editingIndex === null) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, canUndo, canRedo, onUndo, onRedo, editingIndex, onClose, flashNotice]);

  if (!isOpen) return null;

  const cycleWordFontSlot = (idx, currentSlot) => {
    if (!onUpdateWordFontSlot || specialFonts.length === 0) return;
    if (!currentSlot) {
      onUpdateWordFontSlot(idx, 1);
    } else if (currentSlot === 1) {
      onUpdateWordFontSlot(idx, specialFonts.length > 1 ? 2 : 'primary');
    } else if (currentSlot === 2) {
      onUpdateWordFontSlot(idx, 'primary');
    } else {
      onUpdateWordFontSlot(idx, null);
    }
  };

  const handleDropFile = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    setLocalError('');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (!isMediaFile(file)) {
      setLocalError('Unsupported file type. Drop an audio or video file (.mp3, .m4a, .wav, .ogg, .mp4, .mov, .webm).');
      return;
    }
    onUploadAudioFile(file);
  };

  const handleInsert = (position) => {
    if (clampedSelectedIndex < 0) return;
    const label = insertText.trim().split(/\s+/)[0] || 'word';
    const res = onInsertWord?.(clampedSelectedIndex, position, label);
    if (res) {
      setSelectedIndex(res.insertedIndex);
      setInsertText('');
      flashNotice(
        res.usedGap
          ? `Inserted "${label}" in silence gap (no drift)`
          : `Subdivided local word window for "${label}" (neighbors frozen)`
      );
    }
  };

  const handleDelete = (bridgeGap = false) => {
    if (clampedSelectedIndex < 0) return;
    const res = onDeleteWord?.(clampedSelectedIndex, bridgeGap);
    if (res) {
      setSelectedIndex(res.selectedIndex);
      setEditingIndex(null);
      flashNotice(
        bridgeGap
          ? 'Deleted word & bridged gap cleanly'
          : 'Deleted word (other timestamps frozen)'
      );
    }
  };

  const handleMerge = (direction) => {
    if (clampedSelectedIndex < 0) return;
    const res = onMergeWord?.(clampedSelectedIndex, direction);
    if (res) {
      setSelectedIndex(res.mergedIndex);
      setEditingIndex(null);
      flashNotice(`Merged with ${direction === 'prev' ? 'previous' : 'next'} word`);
    }
  };

  const handleExportSrt = () => {
    const content = exportToSrt(studioWords);
    const base = (audioFileName || 'sayit-take').replace(/\.[^.]+$/, '');
    triggerDownload(content, `${base}.srt`, 'application/x-subrip;charset=utf-8');
    flashNotice('Exported SRT subtitles');
  };

  const handleExportVtt = () => {
    const content = exportToVtt(studioWords);
    const base = (audioFileName || 'sayit-take').replace(/\.[^.]+$/, '');
    triggerDownload(content, `${base}.vtt`, 'text/vtt;charset=utf-8');
    flashNotice('Exported WebVTT subtitles');
  };

  const handleExportJson = () => {
    const content = exportTakeJson(studioWords, { audioDuration, fileName: audioFileName });
    const base = (audioFileName || 'sayit-take').replace(/\.[^.]+$/, '');
    triggerDownload(content, `${base}.sayit.json`, 'application/json;charset=utf-8');
    flashNotice('Exported transcript JSON backup');
  };

  const handleImportJsonFile = async (file) => {
    setLocalError('');
    try {
      const text = await file.text();
      const imported = onImportJsonWords?.(text);
      if (imported) {
        setSelectedIndex(0);
        setEditingIndex(null);
        flashNotice(`Imported ${imported.count} words from JSON`);
      }
    } catch (err) {
      setLocalError(err?.message || 'Could not import JSON transcript.');
    }
  };

  const activeDuration = Math.max(
    audioDuration || 0,
    studioWords.length > 0 ? studioWords[studioWords.length - 1].end : 0
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-md"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragOver(false);
        }}
        onDrop={handleDropFile}
        className={`relative z-10 w-full max-w-4xl bg-[#0D0E12] border rounded-2xl shadow-2xl text-white overflow-hidden flex flex-col max-h-[92dvh] transition-colors ${
          isDragOver ? 'border-emerald-400 ring-2 ring-emerald-400/30' : 'border-white/15'
        }`}
      >
        {/* Drag-over overlay */}
        {isDragOver && (
          <div className="absolute inset-0 z-30 bg-emerald-950/85 backdrop-blur-sm flex flex-col items-center justify-center gap-2 pointer-events-none">
            <Upload className="w-8 h-8 text-emerald-300" />
            <div className="text-sm font-semibold text-emerald-100">
              Drop audio or video file to transcribe
            </div>
            <div className="text-xs text-emerald-300/80">
              Supports .mp3, .m4a, .wav, .ogg, .mp4, .mov, .webm
            </div>
          </div>
        )}

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Studio Take &amp; Word-Sync Editor</h2>
            <p className="text-xs text-zinc-400">
              Record voice or drop audio/video (.mp4, .mov, .webm, .mp3, .m4a, .wav) for exact non-drifting sync.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-white/5 border border-white/10 rounded-full p-0.5 text-[11px]">
              {[
                { id: 'local', label: 'Free Local Whisper' },
                { id: 'deepgram', label: 'Deepgram' },
                { id: 'groq', label: 'Groq' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={recordingState === 'recording' || recordingState === 'transcribing'}
                  onClick={() => onSelectStudioEngine(opt.id)}
                  className={`px-2.5 py-1 rounded-full font-medium transition-colors ${
                    studioEngine === opt.id
                      ? 'bg-white text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto sayit-scroll p-5 space-y-4">
          {/* Capture / Upload Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {recordingState === 'recording' ? (
              <button
                type="button"
                onClick={onStopRecord}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-500 hover:bg-red-600 text-white font-semibold text-xs sm:text-sm transition-colors shadow-lg shadow-red-500/20"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop &amp; Transcribe ({formatTimer(recordingSeconds)})</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={recordingState === 'transcribing'}
                onClick={onStartRecord}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-black hover:bg-zinc-200 disabled:opacity-50 font-semibold text-xs sm:text-sm transition-colors"
              >
                <Mic className="w-4 h-4" />
                <span>{studioWords.length > 0 ? 'Record New Take' : 'Record Voice Take'}</span>
              </button>
            )}

            <label className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 cursor-pointer text-xs font-medium text-zinc-200 transition-colors">
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Audio / Video</span>
              <input
                type="file"
                accept="audio/*,video/*,.mp3,.m4a,.wav,.webm,.ogg,.mp4,.mov,.m4v,.mkv"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setLocalError('');
                    onUploadAudioFile(file);
                  }
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={onLoadSample}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 text-xs text-zinc-300 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Load Sample</span>
            </button>

            <label className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 cursor-pointer text-xs text-zinc-300 transition-colors ml-auto">
              <FileJson className="w-3.5 h-3.5" />
              <span>Import JSON</span>
              <input
                type="file"
                accept="application/json,.json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImportJsonFile(file);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>

          {/* Transcribing Spinner */}
          {recordingState === 'transcribing' && (
            <div className="p-4 rounded-xl bg-white/5 border border-white/10 text-sm text-zinc-200 space-y-2.5">
              <div className="flex items-center gap-3">
                <Loader2 className="w-5 h-5 animate-spin text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">
                    {studioProgress?.status || 'Extracting word-level timestamps...'}
                  </div>
                  <div className="text-xs text-zinc-400">
                    {studioEngine === 'local'
                      ? '100% free in-browser AI (first run downloads ~73 MB and caches permanently)'
                      : 'Cloud word-level speech alignment in progress'}
                  </div>
                </div>
              </div>
              {typeof studioProgress?.percent === 'number' && (
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-200"
                    style={{ width: `${studioProgress.percent}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Error Banner */}
          {(studioError || localError) && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span className="flex-1">{localError || studioError}</span>
              {localError && (
                <button
                  type="button"
                  onClick={() => setLocalError('')}
                  className="text-red-300 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Mini Waveform Scrubber */}
          {(studioWords.length > 0 || hasAudioBlob) && (
            <div className="p-3 rounded-xl bg-black/45 border border-white/10 flex items-center gap-3">
              <button
                type="button"
                disabled={studioWords.length === 0}
                onClick={() => (isPlaying ? onPauseTake?.() : onPlayTake?.())}
                className="w-9 h-9 rounded-full bg-emerald-400 hover:bg-emerald-300 disabled:opacity-35 text-black flex items-center justify-center shrink-0 transition-colors"
                title={isPlaying ? 'Pause' : 'Play from playhead'}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <WaveformScrubber
                peaks={audioPeaks}
                duration={activeDuration}
                currentTime={currentTime}
                selectedWord={selectedWord}
                onSeek={onSeek}
              />

              <div className="text-right font-mono text-[11px] text-zinc-300 shrink-0 min-w-[78px]">
                <div className="text-emerald-300">{formatTimePrecise(currentTime)}</div>
                <div className="text-zinc-500">{formatTimePrecise(activeDuration)}</div>
              </div>
            </div>
          )}

          {/* Word Pill Editor + Inspector */}
          {studioWords.length > 0 && (
            <div className="space-y-3">
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-zinc-300">
                  <span className="font-medium">
                    {studioWords.length} words{activeDuration ? ` · ${activeDuration.toFixed(2)}s` : ''}
                  </span>
                  {audioFileName && (
                    <span className="hidden sm:inline text-[11px] text-zinc-500 truncate max-w-[180px]" title={audioFileName}>
                      ({audioFileName})
                    </span>
                  )}
                  {statusNotice && (
                    <span className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-full">
                      {statusNotice}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center bg-white/5 border border-white/10 rounded-lg p-0.5">
                    <button
                      type="button"
                      disabled={!canUndo}
                      onClick={() => {
                        onUndo?.();
                        flashNotice('Undid change');
                      }}
                      title="Undo (Ctrl+Z)"
                      className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={!canRedo}
                      onClick={() => {
                        onRedo?.();
                        flashNotice('Redid change');
                      }}
                      title="Redo (Ctrl+Shift+Z)"
                      className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none"
                    >
                      <Redo2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {specialFonts.length > 0 && (
                    <div className="flex items-center gap-1 bg-white/5 border border-white/10 rounded-full p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setTimelineTool('edit')}
                        className={`px-2.5 py-0.5 rounded-full font-medium transition-colors ${
                          timelineTool === 'edit' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Edit Timeline
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingIndex(null);
                          setTimelineTool('font');
                        }}
                        className={`px-2.5 py-0.5 rounded-full font-medium transition-colors ${
                          timelineTool === 'font'
                            ? 'bg-amber-400 text-black font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Tag Fonts
                      </button>
                    </div>
                  )}

                  {onClearTake && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!confirmClear) {
                          setConfirmClear(true);
                          setTimeout(() => setConfirmClear(false), 3000);
                          return;
                        }
                        setConfirmClear(false);
                        setSelectedIndex(0);
                        setEditingIndex(null);
                        onClearTake();
                      }}
                      title="Clear saved Studio Take"
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border transition-colors ${
                        confirmClear
                          ? 'bg-red-500/20 border-red-400/50 text-red-200'
                          : 'bg-white/[0.04] border-white/10 text-zinc-400 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{confirmClear ? 'Confirm Clear' : 'Clear'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Word Pill Grid */}
              <div className="p-3.5 rounded-xl bg-black/50 border border-white/10 flex flex-wrap items-center gap-1.5 max-h-[28dvh] overflow-y-auto sayit-scroll">
                {studioWords.map((w, idx) => {
                  const isSelected = idx === clampedSelectedIndex;
                  const isEditing = editingIndex === idx && timelineTool === 'edit';
                  const isActivePlayback = currentTime >= w.start && currentTime < w.end;

                  if (isEditing) {
                    return (
                      <div key={w.id} className="inline-flex items-center gap-1">
                        <input
                          autoFocus
                          type="text"
                          value={draftWord}
                          onChange={(e) => setDraftWord(e.target.value)}
                          onBlur={() => commitWordEdit(idx)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitWordEdit(idx, idx);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              setEditingIndex(null);
                              setDraftWord('');
                              requestAnimationFrame(() => pillRefs.current[idx]?.focus());
                            } else if (e.key === 'Tab') {
                              e.preventDefault();
                              const targetIdx = e.shiftKey
                                ? Math.max(0, idx - 1)
                                : Math.min(studioWords.length - 1, idx + 1);
                              commitWordEdit(idx, targetIdx);
                            }
                          }}
                          className="w-32 px-2 py-1 rounded-lg bg-white text-black text-xs font-medium focus:outline-none ring-2 ring-amber-400"
                        />
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            commitWordEdit(idx, idx);
                          }}
                          className="p-1 rounded bg-emerald-500 text-black"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  }

                  const slot = w.fontSlot;
                  const assignedSpecial =
                    slot === 1 ? specialFonts[0] : slot === 2 ? specialFonts[1] || specialFonts[0] : null;
                  const pillTheme = isSelected
                    ? 'bg-amber-400/20 border-amber-400 text-white ring-1 ring-amber-400/40'
                    : isActivePlayback
                    ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-100'
                    : slot === 1 && specialFonts[0]
                    ? 'bg-amber-400/10 border-amber-400/35 text-amber-100 hover:bg-amber-400/20'
                    : slot === 2 && specialFonts.length > 0
                    ? 'bg-violet-400/10 border-violet-400/35 text-violet-100 hover:bg-violet-400/20'
                    : slot === 'primary'
                    ? 'bg-white/15 border-white/40 text-white'
                    : 'bg-white/[0.06] hover:bg-white/15 border-white/10 text-zinc-100';

                  return (
                    <React.Fragment key={w.id}>
                      <button
                        ref={(el) => {
                          pillRefs.current[idx] = el;
                        }}
                        type="button"
                        title={
                          timelineTool === 'font' && specialFonts.length > 0
                            ? `Click to cycle Auto / S1 / S2 / Primary (${w.start.toFixed(2)}s)`
                            : `${w.start.toFixed(2)}s – ${w.end.toFixed(2)}s · Click to select, Double-click/Enter to edit`
                        }
                        onClick={() => {
                          if (timelineTool === 'font' && specialFonts.length > 0) {
                            setSelectedIndex(idx);
                            cycleWordFontSlot(idx, w.fontSlot);
                            return;
                          }
                          if (isSelected) {
                            startEditing(idx);
                          } else {
                            setSelectedIndex(idx);
                          }
                        }}
                        onDoubleClick={() => {
                          if (timelineTool === 'edit') startEditing(idx);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Tab') {
                            e.preventDefault();
                            const targetIdx = e.shiftKey
                              ? Math.max(0, idx - 1)
                              : Math.min(studioWords.length - 1, idx + 1);
                            setSelectedIndex(targetIdx);
                            pillRefs.current[targetIdx]?.focus();
                          } else if (e.key === 'Enter' && timelineTool === 'edit') {
                            e.preventDefault();
                            startEditing(idx);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs transition-colors focus:outline-none ${pillTheme}`}
                        style={
                          assignedSpecial
                            ? { fontFamily: `"${assignedSpecial.family}", sans-serif` }
                            : undefined
                        }
                      >
                        <span>{w.text}</span>
                        {slot === 1 && specialFonts[0] && (
                          <span className="text-[9px] font-bold text-amber-300">S1</span>
                        )}
                        {slot === 2 && specialFonts.length > 0 && (
                          <span className="text-[9px] font-bold text-violet-300">S{specialFonts.length > 1 ? 2 : 1}</span>
                        )}
                        {slot === 'primary' && specialFonts.length > 0 && (
                          <span className="text-[9px] font-bold text-zinc-300">P</span>
                        )}
                        {w.breakAfter && (
                          <CornerDownLeft className="w-3 h-3 text-sky-400" />
                        )}
                      </button>
                      {w.breakAfter && (
                        <span
                          className="inline-block w-[2px] h-5 bg-sky-400/70 rounded-full mx-0.5"
                          title="Manual page break after this word"
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Selected Word Precision Inspector */}
              {selectedWord && (
                <div className="p-3.5 rounded-xl bg-white/[0.035] border border-white/10 space-y-3">
                  {/* Top row: Selected word + quick timing & snippet playback */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] font-mono text-zinc-500">
                        #{clampedSelectedIndex + 1}
                      </span>
                      <span className="text-sm font-semibold text-amber-200 truncate max-w-[180px]">
                        &ldquo;{selectedWord.text}&rdquo;
                      </span>
                      <button
                        type="button"
                        onClick={() => startEditing(clampedSelectedIndex)}
                        className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[11px] text-zinc-200"
                        title="Edit text (put a space to smart-split)"
                      >
                        Rename / Split
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSeek?.(selectedWord.start)}
                        className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] text-zinc-300"
                      >
                        Jump
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onPlaySegment?.(
                            Math.max(0, selectedWord.start - 0.15),
                            selectedWord.end + 0.25
                          )
                        }
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-[11px] font-medium text-emerald-200"
                        title="Play snippet around this word to verify exact sync"
                      >
                        <Volume2 className="w-3 h-3" />
                        <span>Play Snippet</span>
                      </button>
                    </div>
                  </div>

                  {/* Middle row: Exact Start / End controls with -50ms / +50ms nudges */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {[
                      { field: 'start', label: 'Start (s)', val: selectedWord.start, gap: neighborGaps.beforeGap, gapLabel: 'before' },
                      { field: 'end', label: 'End (s)', val: selectedWord.end, gap: neighborGaps.afterGap, gapLabel: 'after' },
                    ].map((ctrl) => (
                      <div
                        key={ctrl.field}
                        className="flex items-center gap-1.5 bg-black/40 border border-white/10 rounded-lg px-2.5 py-1.5"
                      >
                        <span className="text-[11px] text-zinc-400 w-12 shrink-0">{ctrl.label}</span>
                        <button
                          type="button"
                          onClick={() => onNudgeWordTime?.(clampedSelectedIndex, ctrl.field, -0.05)}
                          className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-mono text-zinc-200"
                          title={`Nudge ${ctrl.field} -50ms`}
                        >
                          -50ms
                        </button>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={Number(ctrl.val.toFixed(3))}
                          onChange={(e) => {
                            const num = parseFloat(e.target.value);
                            if (Number.isFinite(num)) {
                              onSetWordTimeExact?.(clampedSelectedIndex, ctrl.field, num);
                            }
                          }}
                          className="w-20 bg-transparent text-center font-mono text-xs text-white focus:outline-none border-b border-white/15 focus:border-amber-400"
                        />
                        <button
                          type="button"
                          onClick={() => onNudgeWordTime?.(clampedSelectedIndex, ctrl.field, 0.05)}
                          className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-mono text-zinc-200"
                          title={`Nudge ${ctrl.field} +50ms`}
                        >
                          +50ms
                        </button>
                        <span
                          className={`ml-auto text-[10px] font-mono ${
                            ctrl.gap >= MIN_GAP_FOR_INSERT ? 'text-emerald-400' : 'text-zinc-500'
                          }`}
                          title={`Free silence gap ${ctrl.gapLabel} this word`}
                        >
                          gap {ctrl.gap.toFixed(2)}s
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Bottom row: Non-drifting Edit Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <input
                      type="text"
                      value={insertText}
                      onChange={(e) => setInsertText(e.target.value)}
                      placeholder="New word..."
                      className="w-24 px-2 py-1 rounded-lg bg-black/50 border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                    />
                    <button
                      type="button"
                      onClick={() => handleInsert('before')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-200"
                      title={
                        neighborGaps.beforeGap >= MIN_GAP_FOR_INSERT
                          ? `Insert in ${neighborGaps.beforeGap.toFixed(2)}s silence gap`
                          : 'Subdivide this word locally (no drift)'
                      }
                    >
                      <ArrowLeftToLine className="w-3 h-3" />
                      <span>Before</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInsert('after')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-200"
                      title={
                        neighborGaps.afterGap >= MIN_GAP_FOR_INSERT
                          ? `Insert in ${neighborGaps.afterGap.toFixed(2)}s silence gap`
                          : 'Subdivide this word locally (no drift)'
                      }
                    >
                      <span>After</span>
                      <ArrowRightToLine className="w-3 h-3" />
                    </button>

                    <span className="h-4 w-px bg-white/10 mx-0.5" />

                    <button
                      type="button"
                      disabled={clampedSelectedIndex <= 0}
                      onClick={() => handleMerge('prev')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-200 disabled:opacity-30 disabled:pointer-events-none"
                    >
                      <Merge className="w-3 h-3" />
                      <span>Merge Prev</span>
                    </button>
                    <button
                      type="button"
                      disabled={clampedSelectedIndex >= studioWords.length - 1}
                      onClick={() => handleMerge('next')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-200 disabled:opacity-30 disabled:pointer-events-none"
                    >
                      <Merge className="w-3 h-3" />
                      <span>Merge Next</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onToggleBreakAfter?.(clampedSelectedIndex);
                        flashNotice(
                          selectedWord.breakAfter
                            ? 'Removed manual page break'
                            : 'Added manual page break (matches MP4)'
                        );
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border transition-colors ${
                        selectedWord.breakAfter
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                          : 'bg-white/5 hover:bg-white/15 border-white/10 text-zinc-200'
                      }`}
                      title="Force a new page after this word (synced identically in StageCanvas & MP4 export)"
                    >
                      <CornerDownLeft className="w-3 h-3" />
                      <span>Page Break</span>
                    </button>

                    <span className="h-4 w-px bg-white/10 mx-0.5" />

                    <button
                      type="button"
                      onClick={() => handleDelete(false)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/25 border border-red-500/30 text-red-200"
                      title="Remove word while keeping all other timestamps frozen"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                    {clampedSelectedIndex > 0 && (
                      <button
                        type="button"
                        onClick={() => handleDelete(true)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/25 border border-red-500/30 text-red-200"
                        title="Delete word and extend previous word's end to cover the gap"
                      >
                        <span>Delete &amp; Bridge</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Subtitles & Backup Exports */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span>
                  Shortcuts: <kbd className="px-1 py-0.5 bg-white/10 rounded text-zinc-200">Tab</kbd> navigate ·{' '}
                  <kbd className="px-1 py-0.5 bg-white/10 rounded text-zinc-200">Enter</kbd> edit ·{' '}
                  <kbd className="px-1 py-0.5 bg-white/10 rounded text-zinc-200">Space</kbd> in word splits ·{' '}
                  <kbd className="px-1 py-0.5 bg-white/10 rounded text-zinc-200">Ctrl+Z</kbd> undo
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportSrt}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-200"
                  >
                    <FileText className="w-3 h-3" />
                    <span>SRT</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportVtt}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-200"
                  >
                    <FileText className="w-3 h-3" />
                    <span>VTT</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-200"
                  >
                    <FileJson className="w-3 h-3" />
                    <span>JSON Backup</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer: Export Settings + Play / Download Controls */}
        <div className="px-5 py-3.5 border-t border-white/10 bg-black/50 space-y-2.5">
          {exportState ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 text-zinc-200 font-medium">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>
                    Rendering clean HD video ({exportState.percent}% · {exportState.elapsedSec.toFixed(1)}s / {exportState.totalDurationSec.toFixed(1)}s)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onCancelExport}
                  className="px-3 py-1 rounded-lg bg-white/10 hover:bg-red-500/25 text-red-300 text-xs font-medium"
                >
                  Cancel
                </button>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all duration-150"
                  style={{ width: `${exportState.percent}%` }}
                />
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5">
                  <span className="text-zinc-400">Size:</span>
                  <select
                    value={exportAspect}
                    onChange={(e) => onChangeExportAspect?.(e.target.value)}
                    className="bg-transparent text-zinc-100 focus:outline-none"
                  >
                    <option value="auto" className="bg-zinc-900">Match Stage Frame</option>
                    <option value="9:16" className="bg-zinc-900">9:16 Reels (1080×1920)</option>
                    <option value="16:9" className="bg-zinc-900">16:9 HD (1920×1080)</option>
                    <option value="1:1" className="bg-zinc-900">1:1 Square (1080×1080)</option>
                  </select>
                </label>

                <label className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5">
                  <span className="text-zinc-400">Video BG:</span>
                  <select
                    value={exportBgOverride}
                    onChange={(e) => onChangeExportBgOverride?.(e.target.value)}
                    className="bg-transparent text-zinc-100 focus:outline-none"
                  >
                    <option value="stage" className="bg-zinc-900">Original Stage (Exact Look)</option>
                    <option value="black" className="bg-zinc-900">Pure Black (Screen Blend)</option>
                    <option value="chroma-green" className="bg-zinc-900">Chroma Key Green (#00FF00)</option>
                    <option value="chroma-blue" className="bg-zinc-900">Chroma Key Blue (#0000FF)</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500">
                  {fastExportSupported
                    ? 'Fast 60fps offline HD MP4 matching your exact screen look & audio sync.'
                    : 'Exports clean HUD-free video synced to audio.'}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={studioWords.length === 0 || recordingState === 'recording' || recordingState === 'transcribing'}
                    onClick={() => onExportVideo(exportAspect, exportBgOverride)}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-black hover:bg-zinc-200 disabled:opacity-35 disabled:pointer-events-none font-semibold text-xs sm:text-sm transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>{fastExportSupported ? 'Download HD MP4 (Fast)' : 'Download HD Video'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={studioWords.length === 0 || recordingState === 'recording' || recordingState === 'transcribing'}
                    onClick={() => {
                      onClose();
                      onPlayTake?.();
                    }}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-35 disabled:pointer-events-none text-black font-semibold text-xs sm:text-sm transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Play Fullscreen</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
