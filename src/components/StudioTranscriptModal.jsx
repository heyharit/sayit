import React, { useState } from 'react';
import {
  X,
  Play,
  Square,
  Mic,
  Upload,
  Loader2,
  Sparkles,
  Check,
  AlertCircle,
  Download,
} from 'lucide-react';
import { FONT_PRESETS } from '../constants/presets';
import { supportsFastWebCodecs } from '../utils/videoExporter';

export default function StudioTranscriptModal({
  isOpen,
  onClose,
  recordingState, // 'idle' | 'recording' | 'transcribing' | 'ready'
  recordingSeconds,
  studioWords,
  audioDuration,
  studioError,
  studioEngine,
  studioProgress,
  exportState, // null | { percent, elapsedSec, totalDurationSec }
  onSelectStudioEngine,
  onStartRecord,
  onStopRecord,
  onUploadAudioFile,
  onUpdateWordText,
  onUpdateWordFontSlot,
  specialFontIds = [],
  onPlayTake,
  onExportVideo,
  onCancelExport,
  onLoadSample,
}) {
  const [editingIndex, setEditingIndex] = useState(null);
  const [draftWord, setDraftWord] = useState('');
  const [timelineTool, setTimelineTool] = useState('edit'); // 'edit' | 'font'
  const [exportAspect, setExportAspect] = useState('auto');
  const [exportBgOverride, setExportBgOverride] = useState('stage');
  const fastExportSupported = supportsFastWebCodecs();

  if (!isOpen) return null;

  const specialFonts = (specialFontIds || [])
    .slice(0, 2)
    .map((id) => FONT_PRESETS.find((f) => f.id === id))
    .filter(Boolean);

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

  const formatTimer = (sec) => {
    const mins = Math.floor(sec / 60);
    const rem = Math.floor(sec % 60);
    return `${mins}:${rem.toString().padStart(2, '0')}`;
  };

  const commitWordEdit = (idx) => {
    const cleaned = draftWord.trim();
    if (cleaned) {
      onUpdateWordText(idx, cleaned);
    }
    setEditingIndex(null);
    setDraftWord('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-md"
      />

      <div className="relative z-10 w-full max-w-2xl bg-[#0D0E12] border border-white/15 rounded-2xl shadow-2xl text-white overflow-hidden flex flex-col max-h-[88dvh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Studio Take & Word-Sync Editor</h2>
            <p className="text-xs text-zinc-400">
              Record voice or upload audio, verify every word, play back in exact sync.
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
        <div className="flex-1 overflow-y-auto sayit-scroll p-6 space-y-5">
          {/* Capture / Upload Controls */}
          <div className="flex flex-wrap items-center gap-3">
            {recordingState === 'recording' ? (
              <button
                type="button"
                onClick={onStopRecord}
                className="flex items-center gap-2.5 px-5 py-3 rounded-xl bg-red-500 hover:bg-red-600 text-white font-semibold text-sm transition-colors shadow-lg shadow-red-500/20"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Stop & Transcribe ({formatTimer(recordingSeconds)})</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={recordingState === 'transcribing'}
                onClick={onStartRecord}
                className="flex items-center gap-2 px-5 py-3 rounded-xl bg-white text-black hover:bg-zinc-200 disabled:opacity-50 font-semibold text-sm transition-colors"
              >
                <Mic className="w-4 h-4" />
                <span>{studioWords.length > 0 ? 'Record New Take' : 'Record Voice Take'}</span>
              </button>
            )}

            <label className="flex items-center gap-2 px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 cursor-pointer text-xs font-medium text-zinc-200 transition-colors">
              <Upload className="w-4 h-4" />
              <span>Upload Audio (.mp3 / .m4a / .wav)</span>
              <input
                type="file"
                accept="audio/*,.mp3,.m4a,.wav,.webm,.ogg"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadAudioFile(file);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={onLoadSample}
              className="flex items-center gap-1.5 px-3.5 py-3 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 text-xs text-zinc-300 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Load Meditations Sample</span>
            </button>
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
          {studioError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{studioError}</span>
            </div>
          )}

          {/* Word Pill Editor */}
          {studioWords.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">
                  Word Timeline ({studioWords.length} words{audioDuration ? ` · ${audioDuration.toFixed(1)}s` : ''})
                </span>
                {specialFonts.length > 0 ? (
                  <div className="flex items-center gap-1 bg-white/5 border border-white/10 rounded-full p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setTimelineTool('edit');
                      }}
                      className={`px-2.5 py-0.5 rounded-full font-medium transition-colors ${
                        timelineTool === 'edit' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Edit Spelling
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
                      Tag Special Fonts
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] text-zinc-500">Click any word to fix spelling without breaking audio sync</span>
                )}
              </div>

              <div className="p-4 rounded-xl bg-black/50 border border-white/10 flex flex-wrap gap-1.5 max-h-[34dvh] overflow-y-auto sayit-scroll">
                {studioWords.map((w, idx) => {
                  const isEditing = editingIndex === idx && timelineTool === 'edit';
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
                            if (e.key === 'Enter') commitWordEdit(idx);
                            if (e.key === 'Escape') {
                              setEditingIndex(null);
                              setDraftWord('');
                            }
                          }}
                          className="w-28 px-2 py-1 rounded-lg bg-white text-black text-xs font-medium focus:outline-none"
                        />
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            commitWordEdit(idx);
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
                  const pillTheme =
                    slot === 1 && specialFonts[0]
                      ? 'bg-amber-400/15 border-amber-400/50 text-amber-100 hover:bg-amber-400/25'
                      : slot === 2 && specialFonts.length > 0
                      ? 'bg-violet-400/15 border-violet-400/50 text-violet-100 hover:bg-violet-400/25'
                      : slot === 'primary'
                      ? 'bg-white/15 border-white/40 text-white'
                      : 'bg-white/[0.06] hover:bg-white/15 border-white/10 text-zinc-100';

                  return (
                    <button
                      key={w.id}
                      type="button"
                      title={
                        timelineTool === 'font' && specialFonts.length > 0
                          ? `Click to cycle Auto / S1 / S2 / Primary (${w.start.toFixed(2)}s)`
                          : `${w.start.toFixed(2)}s – ${w.end.toFixed(2)}s (Click to edit)`
                      }
                      onClick={() => {
                        if (timelineTool === 'font' && specialFonts.length > 0) {
                          cycleWordFontSlot(idx, w.fontSlot);
                          return;
                        }
                        setEditingIndex(idx);
                        setDraftWord(w.text);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs transition-colors ${pillTheme}`}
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
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer: Export Settings + Play / Download Controls */}
        <div className="px-6 py-4 border-t border-white/10 bg-black/50 space-y-3">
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
                    onChange={(e) => setExportAspect(e.target.value)}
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
                    onChange={(e) => setExportBgOverride(e.target.value)}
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
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-black hover:bg-zinc-200 disabled:opacity-35 disabled:pointer-events-none font-semibold text-sm transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>{fastExportSupported ? 'Download HD MP4 (Fast)' : 'Download HD Video'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={studioWords.length === 0 || recordingState === 'recording' || recordingState === 'transcribing'}
                    onClick={() => {
                      onClose();
                      onPlayTake();
                    }}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-35 disabled:pointer-events-none text-black font-semibold text-sm transition-colors"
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
