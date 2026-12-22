import React, { useEffect, useState } from 'react';
import {
  X,
  Type,
  Palette,
  Sliders,
  Mic,
  Upload,
  Trash2,
  Eye,
  EyeOff,
  RotateCcw,
  ExternalLink,
  Check,
  HardDrive,
  Sparkles,
} from 'lucide-react';
import {
  FONT_PRESETS,
  COLOR_THEMES,
  ANIMATION_MODES,
} from '../constants/presets';
import { clearModelCache, getModelCacheStats } from '../utils/storage';
import { resetLocalWhisperWorker } from '../utils/localWhisper';

const TABS = [
  { id: 'typography', label: 'Typography', icon: Type },
  { id: 'colors', label: 'Colors & BG', icon: Palette },
  { id: 'stage', label: 'Stage & Motion', icon: Sliders },
  { id: 'speech', label: 'Speech & Keys', icon: Mic },
];

export default function SettingsDrawer({
  isOpen,
  initialTab = 'typography',
  onClose,
  settings,
  onUpdate,
  onReset,
  bgImageUrl,
  onUploadBgImage,
  onSetBgImageUrl,
  onClearBgImage,
}) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [showDgKey, setShowDgKey] = useState(false);
  const [showGroqKey, setShowGroqKey] = useState(false);
  const [cacheStats, setCacheStats] = useState({ files: 0, totalMb: 0 });

  useEffect(() => {
    if (!isOpen || activeTab !== 'speech') return undefined;
    let active = true;
    getModelCacheStats().then((stats) => {
      if (active) setCacheStats(stats);
    });
    return () => {
      active = false;
    };
  }, [isOpen, activeTab]);

  const handleClearWhisperCache = async () => {
    resetLocalWhisperWorker();
    await clearModelCache();
    setCacheStats({ files: 0, totalMb: 0 });
  };

  if (!isOpen) return null;

  const activeFont = FONT_PRESETS.find((f) => f.id === settings.fontId) || FONT_PRESETS[0];
  const specialIds = (settings.specialFontIds || []).filter((id) => id !== settings.fontId).slice(0, 2);
  const specialFonts = specialIds
    .map((id) => FONT_PRESETS.find((f) => f.id === id))
    .filter(Boolean);

  const handleFontSelect = (preset) => {
    const validWeight = preset.weights.includes(settings.fontWeight)
      ? settings.fontWeight
      : preset.defaultWeight;
    const tracking = parseFloat(preset.defaultTracking) || 0;
    onUpdate({
      fontId: preset.id,
      specialFontIds: specialIds.filter((id) => id !== preset.id),
      fontWeight: validWeight,
      italic: preset.supportsItalic ? settings.italic : false,
      letterSpacing: tracking,
    });
  };

  const handleToggleSpecialFont = (presetId) => {
    if (presetId === settings.fontId) return;
    if (specialIds.includes(presetId)) {
      onUpdate({ specialFontIds: specialIds.filter((id) => id !== presetId) });
      return;
    }
    const next = specialIds.length < 2 ? [...specialIds, presetId] : [specialIds[1], presetId];
    onUpdate({ specialFontIds: next });
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onUploadBgImage(file);
    e.target.value = '';
  };

  const handleApplyImageUrl = (e) => {
    e.preventDefault();
    const trimmed = imageUrlInput.trim();
    if (!trimmed) return;
    onSetBgImageUrl(trimmed);
    setImageUrlInput('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-sm transition-opacity"
      />

      {/* Drawer Panel */}
      <aside className="relative z-10 w-full max-w-[440px] h-full bg-[#0C0D10]/95 border-l border-white/10 text-white flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-white">Studio Settings</h2>
            <p className="text-[11px] text-zinc-400">Typography, canvas & speech accuracy</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReset}
              title="Reset to defaults"
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Strip */}
        <div className="grid grid-cols-4 gap-1 px-3 py-2.5 border-b border-white/10 bg-black/30">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-lg text-[11px] font-medium transition-all ${
                  active
                    ? 'bg-white text-black shadow-sm'
                    : 'text-zinc-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate max-w-full">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto sayit-scroll p-5 space-y-6">
          {activeTab === 'typography' && (
            <>
              {/* Active Typography Mix (1 Primary + up to 2 Special Accent Fonts) */}
              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>Typography Mix ({1 + specialFonts.length}/3)</span>
                  </span>
                  <span className="text-[10px] text-zinc-500">Tap +S to add special fonts</span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white text-black text-xs font-semibold">
                    <span className="text-[10px] opacity-65">Primary</span>
                    <span style={{ fontFamily: `"${activeFont.family}", sans-serif` }}>{activeFont.name}</span>
                  </span>

                  {specialFonts.map((sf, sIdx) => (
                    <button
                      key={sf.id}
                      type="button"
                      onClick={() => handleToggleSpecialFont(sf.id)}
                      title="Click to remove special font"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                        sIdx === 0
                          ? 'bg-amber-400/15 border-amber-400/45 text-amber-200 hover:bg-amber-400/25'
                          : 'bg-violet-400/15 border-violet-400/45 text-violet-200 hover:bg-violet-400/25'
                      }`}
                    >
                      <span className="text-[10px] font-bold">S{sIdx + 1}</span>
                      <span style={{ fontFamily: `"${sf.family}", sans-serif` }}>{sf.name}</span>
                      <X className="w-3 h-3 opacity-75" />
                    </button>
                  ))}
                </div>

                {specialFonts.length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-2.5">
                    <div className="grid grid-cols-3 gap-1 bg-black/40 p-1 rounded-lg">
                      {[
                        { id: 'smart', label: 'Smart Emphasis' },
                        { id: 'random', label: 'Random Mix' },
                        { id: 'manual', label: 'Manual Only' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdate({ specialFontMode: opt.id })}
                          className={`py-1 px-1.5 rounded text-[11px] font-medium transition-colors ${
                            (settings.specialFontMode || 'smart') === opt.id
                              ? 'bg-amber-400 text-black font-semibold'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {(settings.specialFontMode || 'smart') !== 'manual' && (
                      <SliderField
                        label="Special Font Frequency"
                        valueLabel={`${Math.round((settings.specialFontFrequency ?? 0.28) * 100)}%`}
                        min={0.1}
                        max={0.55}
                        step={0.03}
                        value={settings.specialFontFrequency ?? 0.28}
                        onChange={(v) => onUpdate({ specialFontFrequency: v })}
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Font Preset Grid */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label className="text-xs font-medium text-zinc-300 uppercase tracking-wider">
                    Font Family ({FONT_PRESETS.length})
                  </label>
                  <span className="text-[11px] text-zinc-500">{activeFont.category}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {FONT_PRESETS.map((preset) => {
                    const selected = preset.id === settings.fontId;
                    const specialIdx = specialIds.indexOf(preset.id);
                    const isSpecial = specialIdx !== -1;
                    return (
                      <div key={preset.id} className="relative">
                        <button
                          type="button"
                          onClick={() => handleFontSelect(preset)}
                          className={`w-full text-left p-3 pr-11 rounded-xl border transition-all ${
                            selected
                              ? 'bg-white/15 border-white text-white ring-1 ring-white/40'
                              : isSpecial
                              ? specialIdx === 0
                                ? 'bg-amber-400/10 border-amber-400/45 text-white'
                                : 'bg-violet-400/10 border-violet-400/45 text-white'
                              : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:border-white/25 hover:bg-white/[0.06]'
                          }`}
                        >
                          <div
                            className="text-lg leading-tight truncate mb-1"
                            style={{
                              fontFamily: `"${preset.family}", sans-serif`,
                              fontWeight: preset.defaultWeight,
                            }}
                          >
                            {preset.name}
                          </div>
                          <div className="text-[10px] text-zinc-400">{preset.category}</div>
                        </button>

                        {!selected && (
                          <button
                            type="button"
                            onClick={() => handleToggleSpecialFont(preset.id)}
                            title={
                              isSpecial
                                ? `Remove Special ${specialIdx + 1}`
                                : 'Use as Special accent font (up to 2)'
                            }
                            className={`absolute top-2 right-2 px-1.5 py-0.5 rounded-md text-[10px] font-semibold border transition-colors ${
                              isSpecial
                                ? specialIdx === 0
                                  ? 'bg-amber-400 text-black border-amber-300'
                                  : 'bg-violet-400 text-black border-violet-300'
                                : 'bg-white/5 text-zinc-400 border-white/15 hover:text-white hover:bg-white/15'
                            }`}
                          >
                            {isSpecial ? `S${specialIdx + 1}` : '+S'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Weight & Italic */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Weight</label>
                  <div className="flex flex-wrap gap-1.5">
                    {activeFont.weights.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onUpdate({ fontWeight: w })}
                        className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                          settings.fontWeight === w
                            ? 'bg-white text-black border-white font-semibold'
                            : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Italic</label>
                  <button
                    type="button"
                    disabled={!activeFont.supportsItalic}
                    onClick={() => onUpdate({ italic: !settings.italic })}
                    className={`w-full py-1.5 px-3 rounded-lg text-xs border transition-colors ${
                      !activeFont.supportsItalic
                        ? 'opacity-40 cursor-not-allowed bg-white/5 border-white/10 text-zinc-500'
                        : settings.italic
                        ? 'bg-white text-black border-white font-semibold'
                        : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {activeFont.supportsItalic
                      ? settings.italic
                        ? 'Italic On'
                        : 'Regular'
                      : 'Not Supported'}
                  </button>
                </div>
              </div>

              {/* Case & Alignment */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Text Case</label>
                  <div className="grid grid-cols-3 gap-1 bg-white/5 p-1 rounded-lg">
                    {[
                      { id: 'as-spoken', label: 'Normal' },
                      { id: 'uppercase', label: 'CAPS' },
                      { id: 'lowercase', label: 'lower' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdate({ textCase: opt.id })}
                        className={`py-1 rounded text-[11px] font-medium transition-colors ${
                          settings.textCase === opt.id
                            ? 'bg-white text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Alignment</label>
                  <div className="grid grid-cols-3 gap-1 bg-white/5 p-1 rounded-lg">
                    {[
                      { id: 'left', label: 'Left' },
                      { id: 'center', label: 'Center' },
                      { id: 'right', label: 'Right' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdate({ textAlign: opt.id })}
                        className={`py-1 rounded text-[11px] font-medium transition-colors ${
                          settings.textAlign === opt.id
                            ? 'bg-white text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sliders */}
              <div className="space-y-4 pt-1">
                <SliderField
                  label="Letter Spacing"
                  valueLabel={`${settings.letterSpacing.toFixed(2)}em`}
                  min={-0.06}
                  max={0.14}
                  step={0.01}
                  value={settings.letterSpacing}
                  onChange={(v) => onUpdate({ letterSpacing: v })}
                />
                <SliderField
                  label="Line Height"
                  valueLabel={settings.lineHeight.toFixed(2)}
                  min={0.85}
                  max={1.45}
                  step={0.02}
                  value={settings.lineHeight}
                  onChange={(v) => onUpdate({ lineHeight: v })}
                />
                <SliderField
                  label="Word Spacing"
                  valueLabel={`${settings.wordGap.toFixed(2)}em`}
                  min={0.12}
                  max={0.60}
                  step={0.02}
                  value={settings.wordGap}
                  onChange={(v) => onUpdate({ wordGap: v })}
                />
                <SliderField
                  label="Text Shadow / Depth"
                  valueLabel={`${settings.textShadow}px`}
                  min={0}
                  max={60}
                  step={2}
                  value={settings.textShadow}
                  onChange={(v) => onUpdate({ textShadow: v })}
                />
              </div>
            </>
          )}

          {activeTab === 'colors' && (
            <>
              {/* One-Click Color Themes */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label className="text-xs font-medium text-zinc-300 uppercase tracking-wider">
                    Quick Themes ({COLOR_THEMES.length})
                  </label>
                  <span className="text-[10px] text-zinc-500">1-Click Stage Presets</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {COLOR_THEMES.map((theme) => {
                    const active =
                      settings.bgMode === 'solid' &&
                      settings.bgColor.toLowerCase() === theme.bgColor.toLowerCase() &&
                      settings.textColor.toLowerCase() === theme.textColor.toLowerCase() &&
                      settings.accentColor.toLowerCase() === theme.accentColor.toLowerCase();
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => {
                          const wasChroma = ['#00ff00', '#0000ff'].includes(
                            (settings.bgColor || '').toLowerCase()
                          );
                          const patch = {
                            bgMode: 'solid',
                            bgColor: theme.bgColor,
                            textColor: theme.textColor,
                            accentColor: theme.accentColor,
                          };
                          if (typeof theme.bgGrain === 'boolean') patch.bgGrain = theme.bgGrain;
                          else if (wasChroma) patch.bgGrain = true;
                          if (typeof theme.textShadow === 'number') patch.textShadow = theme.textShadow;
                          else if (wasChroma) patch.textShadow = 18;
                          if (typeof theme.pastWordOpacity === 'number') patch.pastWordOpacity = theme.pastWordOpacity;
                          else if (wasChroma) patch.pastWordOpacity = 0.82;
                          onUpdate(patch);
                        }}
                        className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all ${
                          active
                            ? 'border-white bg-white/15'
                            : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                        }`}
                      >
                        <span
                          className="w-7 h-7 rounded-lg border border-white/20 flex items-center justify-center text-xs font-bold shrink-0"
                          style={{ backgroundColor: theme.bgColor, color: theme.textColor }}
                        >
                          Aa
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{theme.name}</div>
                          <div className="flex items-center gap-1 mt-0.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-white/20"
                              style={{ backgroundColor: theme.accentColor }}
                            />
                            <span className="text-[10px] text-zinc-400">Accent</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Text & Accent Colors */}
              <div className="space-y-3 pt-1 border-t border-white/10">
                <ColorPickerRow
                  label="Main Text Color"
                  value={settings.textColor}
                  onChange={(val) => onUpdate({ textColor: val })}
                />

                <div className="flex items-center justify-between py-1">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">Highlight Current Word</div>
                    <div className="text-[11px] text-zinc-500">Lights up newest word in accent color</div>
                  </div>
                  <ToggleSwitch
                    checked={settings.highlightCurrentWord}
                    onChange={(v) => onUpdate({ highlightCurrentWord: v })}
                  />
                </div>

                {settings.highlightCurrentWord && (
                  <ColorPickerRow
                    label="Active Word Accent"
                    value={settings.accentColor}
                    onChange={(val) => onUpdate({ accentColor: val })}
                  />
                )}

                <SliderField
                  label="Previous Words Opacity"
                  valueLabel={`${Math.round((settings.pastWordOpacity ?? 0.82) * 100)}%`}
                  min={0.25}
                  max={1}
                  step={0.05}
                  value={settings.pastWordOpacity ?? 0.82}
                  onChange={(v) => onUpdate({ pastWordOpacity: v })}
                />
              </div>

              {/* Background Type: Solid or Image */}
              <div className="space-y-4 pt-3 border-t border-white/10">
                <label className="block text-xs font-medium text-zinc-300 uppercase tracking-wider">
                  Background Layer
                </label>

                <div className="grid grid-cols-2 gap-1.5 bg-white/5 p-1 rounded-xl">
                  {[
                    { id: 'solid', label: 'Solid Color' },
                    { id: 'image', label: 'Image Background' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdate({ bgMode: opt.id })}
                      className={`py-2 rounded-lg text-xs font-medium transition-colors ${
                        settings.bgMode === opt.id
                          ? 'bg-white text-black'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {settings.bgMode === 'solid' ? (
                  <ColorPickerRow
                    label="Background Color"
                    value={settings.bgColor}
                    onChange={(val) => onUpdate({ bgColor: val })}
                  />
                ) : (
                  <div className="space-y-3">
                    {bgImageUrl && (
                      <div className="relative rounded-xl overflow-hidden border border-white/15 h-28 bg-black">
                        <img src={bgImageUrl} alt="Background preview" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={onClearBgImage}
                          className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/75 text-red-400 hover:bg-red-500 hover:text-white transition-colors"
                          title="Remove background image"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <label className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl border border-dashed border-white/25 bg-white/[0.04] hover:bg-white/[0.08] cursor-pointer text-xs font-medium transition-colors">
                      <Upload className="w-4 h-4" />
                      <span>{bgImageUrl ? 'Replace Image from Device' : 'Upload Image from Device'}</span>
                      <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                    </label>

                    <form onSubmit={handleApplyImageUrl} className="flex gap-1.5">
                      <input
                        type="url"
                        value={imageUrlInput}
                        onChange={(e) => setImageUrlInput(e.target.value)}
                        placeholder="Or paste image URL..."
                        className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-medium"
                      >
                        Load
                      </button>
                    </form>

                    <div className="grid grid-cols-2 gap-1.5 bg-white/5 p-1 rounded-lg">
                      {['cover', 'contain'].map((fit) => (
                        <button
                          key={fit}
                          type="button"
                          onClick={() => onUpdate({ bgImageFit: fit })}
                          className={`py-1 rounded text-[11px] font-medium capitalize ${
                            settings.bgImageFit === fit
                              ? 'bg-white text-black'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Fit: {fit}
                        </button>
                      ))}
                    </div>

                    <SliderField
                      label="Image Darken Overlay"
                      valueLabel={`${Math.round((settings.bgImageDim ?? 0.45) * 100)}%`}
                      min={0}
                      max={0.9}
                      step={0.05}
                      value={settings.bgImageDim ?? 0.45}
                      onChange={(v) => onUpdate({ bgImageDim: v })}
                    />
                    <SliderField
                      label="Background Blur"
                      valueLabel={`${settings.bgImageBlur || 0}px`}
                      min={0}
                      max={24}
                      step={1}
                      value={settings.bgImageBlur || 0}
                      onChange={(v) => onUpdate({ bgImageBlur: v })}
                    />
                  </div>
                )}

                <div className="flex items-center justify-between py-1">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">Subtle Cinema Grain</div>
                    <div className="text-[11px] text-zinc-500">Adds film texture over canvas</div>
                  </div>
                  <ToggleSwitch
                    checked={settings.bgGrain}
                    onChange={(v) => onUpdate({ bgGrain: v })}
                  />
                </div>
              </div>
            </>
          )}

          {activeTab === 'stage' && (
            <>
              {/* Display Mode */}
              <div>
                <label className="block text-xs font-medium text-zinc-300 uppercase tracking-wider mb-2.5">
                  Display Layout
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {[
                    {
                      id: 'page',
                      title: 'Word-by-Word Giant Page Fill',
                      desc: 'Words appear one by one filling the whole screen, flipping cleanly when full.',
                    },
                    {
                      id: 'slam',
                      title: 'Center Slam (1–3 Huge Words)',
                      desc: 'Each spoken word or short beat fills center-screen at monumental scale.',
                    },
                  ].map((mode) => {
                    const selected = settings.displayMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => onUpdate({ displayMode: mode.id })}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          selected
                            ? 'bg-white/15 border-white text-white'
                            : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold">{mode.title}</span>
                          {selected && <Check className="w-3.5 h-3.5 text-white" />}
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">{mode.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Contextual Layout Sliders */}
              <div className="space-y-4 pt-1 border-t border-white/10">
                {settings.displayMode === 'page' ? (
                  <SliderField
                    label="Max Words Per Screen"
                    valueLabel={`${settings.pageCapacity} words`}
                    min={8}
                    max={45}
                    step={2}
                    value={settings.pageCapacity}
                    onChange={(v) => onUpdate({ pageCapacity: v })}
                  />
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-2">
                      Words Per Center Slam
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {[1, 2, 3].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => onUpdate({ slamWordsPerBeat: n })}
                          className={`py-2 rounded-lg text-xs font-medium border transition-colors ${
                            settings.slamWordsPerBeat === n
                              ? 'bg-white text-black border-white'
                              : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                          }`}
                        >
                          {n} Word{n > 1 ? 's' : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <SliderField
                  label="Text Size Scale"
                  valueLabel={`${Math.round(settings.pageScale * 100)}%`}
                  min={0.65}
                  max={1.45}
                  step={0.05}
                  value={settings.pageScale}
                  onChange={(v) => onUpdate({ pageScale: v })}
                />
              </div>

              {/* Animation Style */}
              <div className="pt-2 border-t border-white/10">
                <label className="block text-xs font-medium text-zinc-300 uppercase tracking-wider mb-2.5">
                  Word Entrance Animation
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {ANIMATION_MODES.map((anim) => {
                    const selected = settings.animationMode === anim.id;
                    return (
                      <button
                        key={anim.id}
                        type="button"
                        onClick={() => onUpdate({ animationMode: anim.id })}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          selected
                            ? 'bg-white/15 border-white text-white'
                            : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:border-white/25'
                        }`}
                      >
                        <div className="text-xs font-semibold">{anim.name}</div>
                        <div className="text-[10px] text-zinc-400 mt-0.5 leading-snug">{anim.description}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Aspect Frame & Clean Recording */}
              <div className="space-y-4 pt-2 border-t border-white/10">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-2">
                    Canvas Aspect Frame
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 bg-white/5 p-1 rounded-lg">
                    {[
                      { id: 'full', label: 'Full Screen' },
                      { id: '9:16', label: '9:16 Reels' },
                      { id: '16:9', label: '16:9 Wide' },
                    ].map((frame) => (
                      <button
                        key={frame.id}
                        type="button"
                        onClick={() => onUpdate({ aspectFrame: frame.id })}
                        className={`py-1.5 rounded text-xs font-medium ${
                          settings.aspectFrame === frame.id
                            ? 'bg-white text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {frame.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-1">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">9:16 Safe-Zone Guide</div>
                    <div className="text-[11px] text-zinc-500">Reels/TikTok/Shorts UI overlay (preview only, never exported)</div>
                  </div>
                  <ToggleSwitch
                    checked={Boolean(settings.showSafeZone)}
                    onChange={(v) => onUpdate({ showSafeZone: v })}
                  />
                </div>

                <div className="flex items-center justify-between py-1">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">Clean Recording Auto-Hide</div>
                    <div className="text-[11px] text-zinc-500">Hides all buttons automatically while active</div>
                  </div>
                  <ToggleSwitch
                    checked={settings.autoHideHud}
                    onChange={(v) => onUpdate({ autoHideHud: v })}
                  />
                </div>
              </div>
            </>
          )}

          {activeTab === 'speech' && (
            <>
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 leading-relaxed">
                <strong>Fast & Free Forever:</strong> Zero-lag live voice with 5-alternative matching + instant phonetic/vocabulary repair (works offline from APIs, $0 forever). Need cloud PCM or Studio word-sync? Add a free Deepgram or Groq key below.
              </div>

              {/* Live Engine Selection */}
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-2">
                  Live Stage Engine
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'browser', title: 'Fast & Free Forever', sub: '<100ms, $0 forever + Vocab Boost' },
                    { id: 'deepgram', title: 'Deepgram Nova-3 PCM', sub: 'Raw 16kHz PCM stream' },
                  ].map((eng) => (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() => onUpdate({ liveEngine: eng.id })}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        settings.liveEngine === eng.id
                          ? 'bg-white/15 border-white text-white'
                          : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-semibold">{eng.title}</div>
                      <div className="text-[10px] text-zinc-400 mt-0.5">{eng.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Studio Sync Engine */}
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-2">
                  Studio Take (Record & Sync) Engine
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {[
                    {
                      id: 'local',
                      title: 'Local Whisper (Free Forever)',
                      sub: 'Runs 100% in-browser with word timestamps (~73 MB cached once, 0 keys)',
                    },
                    {
                      id: 'deepgram',
                      title: 'Deepgram Nova-3 Batch',
                      sub: 'Cloud precision + keyterms (uses Deepgram key)',
                    },
                    {
                      id: 'groq',
                      title: 'Groq Whisper v3',
                      sub: 'Free tier cloud whisper-large-v3 (uses Groq key)',
                    },
                  ].map((eng) => (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() => onUpdate({ studioEngine: eng.id })}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        settings.studioEngine === eng.id
                          ? 'bg-white/15 border-white text-white'
                          : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-semibold">{eng.title}</div>
                      <div className="text-[10px] text-zinc-400 mt-0.5">{eng.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              {settings.studioEngine === 'groq' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Groq Whisper Model
                  </label>
                  <select
                    value={settings.groqModel}
                    onChange={(e) => onUpdate({ groqModel: e.target.value })}
                    className="w-full bg-white/5 border border-white/15 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-white/40"
                  >
                    <option value="whisper-large-v3" className="bg-zinc-900">
                      whisper-large-v3 (Highest Word Accuracy)
                    </option>
                    <option value="whisper-large-v3-turbo" className="bg-zinc-900">
                      whisper-large-v3-turbo (Ultra Fast)
                    </option>
                  </select>
                </div>
              )}

              {/* Language */}
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Language Hint</label>
                <select
                  value={settings.language}
                  onChange={(e) => onUpdate({ language: e.target.value })}
                  className="w-full bg-white/5 border border-white/15 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-white/40"
                >
                  <option value="en" className="bg-zinc-900">English (Global — recommended)</option>
                  <option value="en-IN" className="bg-zinc-900">English (India)</option>
                  <option value="en-US" className="bg-zinc-900">English (US)</option>
                  <option value="en-GB" className="bg-zinc-900">English (UK)</option>
                  <option value="auto" className="bg-zinc-900">Auto-Detect Multilingual</option>
                </select>
              </div>

              {/* Custom Vocabulary / Keyterm Boost */}
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Vocabulary & Spell Boost (Comma-separated)
                </label>
                <p className="text-[11px] text-zinc-500 mb-2">
                  Words here are prioritized by Deepgram & Whisper so proper nouns never misspell.
                </p>
                <textarea
                  rows={3}
                  value={settings.customVocabulary}
                  onChange={(e) => onUpdate({ customVocabulary: e.target.value })}
                  placeholder="Meditations, epub, 128 GB, Marcus Aurelius..."
                  className="w-full bg-white/5 border border-white/15 rounded-xl p-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40 resize-none"
                />
              </div>

              {/* API Keys */}
              <div className="space-y-4 pt-2 border-t border-white/10">
                <ApiKeyInput
                  label="Deepgram API Key"
                  linkLabel="Get $200 free"
                  linkUrl="https://console.deepgram.com/signup"
                  value={settings.deepgramApiKey}
                  show={showDgKey}
                  onToggleShow={() => setShowDgKey((s) => !s)}
                  onChange={(v) => onUpdate({ deepgramApiKey: v })}
                  placeholder="Paste Deepgram API key..."
                />
                <ApiKeyInput
                  label="Groq API Key"
                  linkLabel="Get free key"
                  linkUrl="https://console.groq.com/keys"
                  value={settings.groqApiKey}
                  show={showGroqKey}
                  onToggleShow={() => setShowGroqKey((s) => !s)}
                  onChange={(v) => onUpdate({ groqApiKey: v })}
                  placeholder="Paste gsk_... key..."
                />
              </div>

              {/* Local Whisper Browser Cache Status & Cleanup */}
              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                    <HardDrive className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Local Whisper Cache</span>
                  </div>
                  <span className="text-[11px] font-mono text-zinc-400">
                    {cacheStats.files > 0
                      ? `${cacheStats.totalMb} MB (${cacheStats.files} files)`
                      : '0 MB (Not cached yet)'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  Stored once per browser site origin inside browser Cache Storage (reused across takes, never duplicated).
                </p>
                {cacheStats.files > 0 && (
                  <button
                    type="button"
                    onClick={handleClearWhisperCache}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-red-500/20 hover:text-red-300 text-xs text-zinc-200 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Cached Model</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function SliderField({ label, valueLabel, min, max, step, value, onChange }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs font-medium text-zinc-300">{label}</span>
        <span className="text-[11px] font-mono text-zinc-400">{valueLabel}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-white cursor-pointer"
      />
    </div>
  );
}

function ColorPickerRow({ label, value, onChange }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs font-medium text-zinc-300">{label}</span>
      <label className="flex items-center gap-2 bg-white/5 border border-white/15 rounded-lg px-2.5 py-1.5 cursor-pointer hover:border-white/30">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
        />
        <span className="text-[11px] font-mono uppercase text-zinc-300">{value}</span>
      </label>
    </div>
  );
}

function ToggleSwitch({ checked, onChange }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`w-10 h-6 rounded-full p-0.5 transition-colors ${
        checked ? 'bg-white' : 'bg-white/15'
      }`}
    >
      <div
        className={`w-5 h-5 rounded-full transition-transform ${
          checked ? 'translate-x-4 bg-black' : 'translate-x-0 bg-zinc-300'
        }`}
      />
    </button>
  );
}

function ApiKeyInput({ label, linkLabel, linkUrl, value, show, onToggleShow, onChange, placeholder }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs font-medium text-zinc-300">{label}</label>
        <a
          href={linkUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:underline"
        >
          <span>{linkLabel}</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full bg-white/5 border border-white/15 rounded-lg pl-3 pr-9 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40 font-mono"
        />
        <button
          type="button"
          onClick={onToggleShow}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
        >
          {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}
