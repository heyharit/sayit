import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FONT_PRESETS } from '../constants/presets';
import {
  assignWordFontSlots,
  computeStageFontSizePx,
  getSlamChunk,
  paginateWords,
  resolveWordTypography,
  transformText,
} from '../utils/typographyLayout';

const WORD_ANIMATIONS = {
  pop: {
    initial: { opacity: 0, scale: 0.78, y: 12 },
    animate: { opacity: 1, scale: 1, y: 0 },
    transition: { type: 'spring', stiffness: 520, damping: 28, mass: 0.6 },
  },
  snap: {
    initial: { opacity: 0, scale: 0.96 },
    animate: { opacity: 1, scale: 1 },
    transition: { duration: 0.08, ease: 'easeOut' },
  },
  blur: {
    initial: { opacity: 0, filter: 'blur(14px)', scale: 1.06 },
    animate: { opacity: 1, filter: 'blur(0px)', scale: 1 },
    transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
  },
  slide: {
    initial: { opacity: 0, y: 26 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
  },
};

export default function StageCanvas({
  words,
  settings,
  bgImageUrl,
  isRunning,
  stageBoxRef,
  cleanCaptureActive = false,
  onStageTap,
}) {
  const stageRef = useRef(null);
  const [boxSize, setBoxSize] = useState({ width: 1280, height: 720 });
  const [fontLoadTick, setFontLoadTick] = useState(0);

  const fontPreset = useMemo(
    () => FONT_PRESETS.find((f) => f.id === settings.fontId) || FONT_PRESETS[0],
    [settings.fontId]
  );

  // Re-measure when primary or special Google Fonts finish downloading
  useEffect(() => {
    if (!document.fonts) return undefined;
    const activeIds = [settings.fontId, ...(settings.specialFontIds || [])];
    activeIds.forEach((id) => {
      const p = FONT_PRESETS.find((f) => f.id === id);
      if (p) {
        document.fonts.load(`${p.defaultWeight} 48px "${p.family}"`).catch(() => {});
      }
    });
    const handleDone = () => setFontLoadTick((t) => t + 1);
    document.fonts.ready.then(handleDone);
    document.fonts.addEventListener('loadingdone', handleDone);
    return () => document.fonts.removeEventListener('loadingdone', handleDone);
  }, [fontPreset.family, settings.fontId, settings.specialFontIds, settings.fontWeight, settings.italic]);

  // Track exact inner canvas dimensions for pixel-accurate giant text sizing
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBoxSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [settings.aspectFrame]);

  const pages = useMemo(
    () => paginateWords(words, settings.pageCapacity),
    [words, settings.pageCapacity]
  );

  const activePageIndex = Math.max(0, pages.length - 1);
  const currentPageWords = useMemo(
    () => pages[activePageIndex] || [],
    [pages, activePageIndex]
  );
  const latestWordIndex = currentPageWords.length - 1;

  // Slam chunk (latest 1, 2, or 3 words)
  const { chunk: slamChunk, beatKey: slamBeatKey } = useMemo(
    () => getSlamChunk(words, settings.slamWordsPerBeat),
    [words, settings.slamWordsPerBeat]
  );

  const wordFontMap = useMemo(
    () => assignWordFontSlots(words, settings, FONT_PRESETS),
    [words, settings]
  );

  // Compute dynamic screen-filling font size cleanly with zero horizontal overflow
  const computedFontSizePx = useMemo(() => {
    const _fontTick = fontLoadTick;
    void _fontTick;
    return computeStageFontSizePx({
      boxWidth: boxSize.width,
      boxHeight: boxSize.height,
      settings,
      fontPreset,
      currentPageWords,
      slamChunk,
      wordFontMap,
    });
  }, [
    boxSize,
    fontPreset,
    settings,
    slamChunk,
    currentPageWords,
    wordFontMap,
    fontLoadTick,
  ]);

  const activeFontWeight = fontPreset.weights.includes(settings.fontWeight)
    ? settings.fontWeight
    : fontPreset.defaultWeight;

  const textShadowCss = useMemo(() => {
    if (!settings.textShadow || settings.textShadow <= 0) return 'none';
    const s = settings.textShadow;
    return `0 ${Math.max(2, Math.round(s * 0.16))}px ${s}px rgba(0, 0, 0, 0.72), 0 0 ${Math.round(s * 0.35)}px rgba(0, 0, 0, 0.45)`;
  }, [settings.textShadow]);

  const animPreset = WORD_ANIMATIONS[settings.animationMode] || WORD_ANIMATIONS.pop;

  const frameClass = useMemo(() => {
    const borderClass = cleanCaptureActive ? '' : 'shadow-[0_0_80px_rgba(0,0,0,0.9)] ring-1 ring-white/10';
    if (settings.aspectFrame === '9:16') {
      return `h-full aspect-[9/16] max-w-full ${borderClass}`;
    }
    if (settings.aspectFrame === '16:9') {
      return `w-full max-w-[min(100vw,calc(100dvh*16/9))] aspect-video ${borderClass}`;
    }
    return 'w-full h-full';
  }, [settings.aspectFrame, cleanCaptureActive]);

  const justifyClass = useMemo(() => {
    if (settings.textAlign === 'center') return 'justify-center text-center';
    if (settings.textAlign === 'right') return 'justify-end text-right';
    return 'justify-start text-left';
  }, [settings.textAlign]);

  const showImageBg = settings.bgMode === 'image' && Boolean(bgImageUrl);

  return (
    <div
      className={`relative w-full h-full flex items-center justify-center bg-[#040406] overflow-hidden select-none ${
        cleanCaptureActive ? 'cursor-none' : ''
      }`}
    >
      <div
        ref={(el) => {
          stageRef.current = el;
          if (stageBoxRef) stageBoxRef.current = el;
        }}
        onClick={onStageTap}
        className={`relative overflow-hidden flex items-center justify-center transition-colors duration-300 ${frameClass}`}
        style={{
          backgroundColor: showImageBg ? '#000000' : settings.bgColor,
        }}
      >
        {/* Background Layer: Solid or Uploaded Image */}
        {showImageBg && (
          <>
            <img
              src={bgImageUrl}
              alt=""
              className={`absolute inset-0 w-full h-full pointer-events-none transition-all duration-300 ${
                settings.bgImageFit === 'contain' ? 'object-contain' : 'object-cover'
              }`}
              style={{
                filter: settings.bgImageBlur > 0 ? `blur(${settings.bgImageBlur}px)` : 'none',
                transform: settings.bgImageBlur > 0 ? 'scale(1.06)' : 'scale(1)',
              }}
            />
            <div
              className="absolute inset-0 pointer-events-none transition-opacity duration-200"
              style={{
                backgroundColor: `rgba(0, 0, 0, ${settings.bgImageDim ?? 0.45})`,
              }}
            />
          </>
        )}

        {/* Optional Subtle Grain */}
        {settings.bgGrain && (
          <div className="sayit-grain absolute inset-0 opacity-20 pointer-events-none mix-blend-overlay" />
        )}

        {/* Preview-only Reels / TikTok / Shorts 9:16 Safe-Zone Guide (NEVER exported in MP4) */}
        {settings.showSafeZone && !cleanCaptureActive && (
          <div className="absolute inset-0 z-20 pointer-events-none flex items-center justify-center">
            <div className="relative h-full max-w-full aspect-[9/16]">
              {/* Top UI bar zone (~11%): status/tabs/search */}
              <div className="absolute top-0 left-0 right-0 h-[11%] bg-rose-500/12 border-b border-dashed border-rose-400/55 flex items-end justify-center pb-1">
                <span className="text-[9px] font-mono tracking-wider uppercase text-rose-200/80 bg-black/50 px-1.5 py-0.5 rounded">
                  Top UI Zone
                </span>
              </div>

              {/* Right-side action rail (~16% width: like, comment, share, audio disc) */}
              <div className="absolute right-0 top-[42%] bottom-[22%] w-[16%] bg-amber-400/10 border-l border-y border-dashed border-amber-300/55 flex items-center justify-center">
                <span className="text-[8px] font-mono tracking-widest uppercase text-amber-200/80 -rotate-90 whitespace-nowrap bg-black/50 px-1.5 py-0.5 rounded">
                  Icons
                </span>
              </div>

              {/* Bottom caption / username / audio bar zone (~22%) */}
              <div className="absolute bottom-0 left-0 right-0 h-[22%] bg-rose-500/12 border-t border-dashed border-rose-400/55 flex items-start justify-center pt-1.5">
                <span className="text-[9px] font-mono tracking-wider uppercase text-rose-200/80 bg-black/50 px-1.5 py-0.5 rounded">
                  Caption &amp; Controls Zone
                </span>
              </div>

              {/* Inner Safe Area outline */}
              <div className="absolute top-[11%] bottom-[22%] left-[5%] right-[16%] border border-emerald-400/50 rounded-sm">
                <span className="absolute top-1.5 left-1.5 text-[8px] font-mono tracking-wider uppercase text-emerald-300/90 bg-black/55 px-1.5 py-0.5 rounded">
                  9:16 Safe Area (Preview Only)
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Kinetic Typography Layer */}
        <div className="relative z-10 w-full h-full flex items-center justify-center px-[7%] py-[7%]">
          {words.length === 0 ? (
            <div
              className="text-center max-w-4xl px-4 transition-opacity duration-300"
              style={{
                fontFamily: `"${fontPreset.family}", sans-serif`,
                fontWeight: activeFontWeight,
                fontStyle: settings.italic && fontPreset.supportsItalic ? 'italic' : 'normal',
                color: settings.textColor,
                opacity: isRunning ? 0.35 : 0.22,
                fontSize: 'clamp(28px, 6vw, 76px)',
                lineHeight: 1.05,
                letterSpacing: `${settings.letterSpacing}em`,
                textShadow: textShadowCss,
              }}
            >
              {isRunning ? 'Listening...' : 'Start speaking. Every word takes the screen.'}
            </div>
          ) : settings.displayMode === 'slam' ? (
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={slamBeatKey}
                initial={animPreset.initial}
                animate={animPreset.animate}
                exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.08 } }}
                transition={animPreset.transition}
                className="w-full flex flex-wrap items-center justify-center text-center"
                style={{
                  fontFamily: `"${fontPreset.family}", sans-serif`,
                  fontWeight: activeFontWeight,
                  fontStyle: settings.italic && fontPreset.supportsItalic ? 'italic' : 'normal',
                  fontSize: `${computedFontSizePx}px`,
                  lineHeight: settings.lineHeight,
                  letterSpacing: `${settings.letterSpacing}em`,
                  columnGap: `${settings.wordGap}em`,
                  rowGap: '0.06em',
                  color: settings.highlightCurrentWord ? settings.accentColor : settings.textColor,
                  textShadow: textShadowCss,
                  wordBreak: 'keep-all',
                }}
              >
                {slamChunk.map((word, idx) => {
                  const isNewestInChunk = idx === slamChunk.length - 1;
                  const slotEntry = wordFontMap.get(word.id);
                  const wPreset = slotEntry?.preset || fontPreset;
                  const wSlot = slotEntry?.slot || 0;
                  const typo = resolveWordTypography(wPreset, wSlot, computedFontSizePx, settings);
                  return (
                    <motion.span
                      key={word.id}
                      initial={animPreset.initial}
                      animate={animPreset.animate}
                      transition={animPreset.transition}
                      style={{
                        fontFamily: `"${wPreset.family}", sans-serif`,
                        fontWeight: typo.weight,
                        fontStyle: typo.isItalic ? 'italic' : 'normal',
                        letterSpacing: `${typo.letterSpacingEm}em`,
                        color:
                          settings.highlightCurrentWord && isNewestInChunk
                            ? settings.accentColor
                            : settings.textColor,
                        opacity: word.isFinal ? 1 : 0.88,
                      }}
                    >
                      {transformText(word.text, settings.textCase)}
                    </motion.span>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`page_${activePageIndex}`}
                initial={{ opacity: 0.25 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ duration: 0.15 }}
                className={`w-full flex flex-wrap items-baseline content-center ${justifyClass}`}
                style={{
                  fontFamily: `"${fontPreset.family}", sans-serif`,
                  fontWeight: activeFontWeight,
                  fontStyle: settings.italic && fontPreset.supportsItalic ? 'italic' : 'normal',
                  fontSize: `${computedFontSizePx}px`,
                  lineHeight: settings.lineHeight,
                  letterSpacing: `${settings.letterSpacing}em`,
                  columnGap: `${settings.wordGap}em`,
                  rowGap: '0.08em',
                  textShadow: textShadowCss,
                  wordBreak: 'keep-all',
                }}
              >
                {currentPageWords.map((word, idx) => {
                  const isNewest = idx === latestWordIndex;
                  const slotEntry = wordFontMap.get(word.id);
                  const wPreset = slotEntry?.preset || fontPreset;
                  const wSlot = slotEntry?.slot || 0;
                  const typo = resolveWordTypography(wPreset, wSlot, computedFontSizePx, settings);
                  const wordColor =
                    settings.highlightCurrentWord && isNewest
                      ? settings.accentColor
                      : settings.textColor;
                  const opacityVal = isNewest
                    ? word.isFinal
                      ? 1
                      : 0.88
                    : settings.pastWordOpacity ?? 0.85;

                  return (
                    <motion.span
                      key={word.id}
                      initial={animPreset.initial}
                      animate={{
                        ...animPreset.animate,
                        opacity: opacityVal,
                        color: wordColor,
                      }}
                      transition={animPreset.transition}
                      style={{
                        fontFamily: `"${wPreset.family}", sans-serif`,
                        fontWeight: typo.weight,
                        fontStyle: typo.isItalic ? 'italic' : 'normal',
                        letterSpacing: `${typo.letterSpacingEm}em`,
                      }}
                      className="inline-block will-change-transform"
                    >
                      {transformText(word.text, settings.textCase)}
                    </motion.span>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
}
