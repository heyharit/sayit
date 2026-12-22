/**
 * Shared typography sizing, pagination, and text transform utilities
 * used by both StageCanvas (live DOM) and videoExporter (HD Canvas 2D export)
 * to guarantee 1:1 visual parity.
 */

export function transformText(text, textCase) {
  if (!text) return '';
  if (textCase === 'uppercase') return text.toUpperCase();
  if (textCase === 'lowercase') return text.toLowerCase();
  return text;
}

/**
 * Splits full word stream into clean visual pages so huge text never shrinks tiny or clips offscreen.
 * Prefers breaking on sentence endings (. ! ? ...) once page reaches 60% capacity.
 */
export function paginateWords(words, maxPerPage) {
  if (!words || words.length === 0) return [];
  const cap = Math.max(6, maxPerPage || 24);
  const pages = [];
  let current = [];

  for (let i = 0; i < words.length; i += 1) {
    current.push(words[i]);
    const isSentenceEnd = /[.!?…]$/.test(words[i].text);
    const shouldBreakEarly = isSentenceEnd && current.length >= Math.floor(cap * 0.6);
    const isManualBreak = Boolean(words[i].breakAfter);

    if (isManualBreak || current.length >= cap || shouldBreakEarly) {
      pages.push(current);
      current = [];
    }
  }

  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

let sharedMeasureCanvas = null;
export function measureTextWidth(text, fontCss, letterSpacingEm = 0, fontSizePx = 100) {
  if (!sharedMeasureCanvas && typeof document !== 'undefined') {
    sharedMeasureCanvas = document.createElement('canvas');
  }
  if (!sharedMeasureCanvas) return text.length * fontSizePx * 0.55;
  const ctx = sharedMeasureCanvas.getContext('2d');
  ctx.font = fontCss;
  const baseWidth = ctx.measureText(text).width;
  const extraSpacing = Math.max(0, text.length - 1) * letterSpacingEm * fontSizePx;
  return baseWidth + extraSpacing;
}

export function getSlamChunk(words, slamWordsPerBeat = 1) {
  if (!words || words.length === 0) return { chunk: [], beatKey: 'empty' };
  const perBeat = Math.max(1, Math.min(3, slamWordsPerBeat || 1));
  const beatIndex = Math.floor((words.length - 1) / perBeat);
  const start = beatIndex * perBeat;
  return {
    chunk: words.slice(start, start + perBeat),
    beatKey: `beat_${beatIndex}`,
  };
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'it', 'its', 'as', 'by',
  'my', 'i', 'me', 'we', 'us', 'you', 'your', 'so', 'this', 'that', 'with',
  'from', 'into', 'now', 'well', 'then', 'than', 'out', 'up', 'too', 'if',
]);

function hashWordSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/**
 * Deterministically maps each word to Primary (slot 0) or Special Font 1 / 2 (slots 1..2).
 * Evaluates strictly left-to-right so words keep their assigned font live & in MP4 export.
 */
export function assignWordFontSlots(words = [], settings = {}, fontPresets = []) {
  const map = new Map();
  if (!words || words.length === 0 || !fontPresets || fontPresets.length === 0) {
    return map;
  }

  const primaryPreset = fontPresets.find((f) => f.id === settings.fontId) || fontPresets[0];
  const specialPresets = (settings.specialFontIds || [])
    .slice(0, 2)
    .map((id) => fontPresets.find((f) => f.id === id))
    .filter((p) => p && p.id !== primaryPreset.id);

  const mode = settings.specialFontMode || 'smart';
  const freq = Math.max(0.08, Math.min(0.6, settings.specialFontFrequency ?? 0.28));

  let prevSlot = 0;
  let prevPrevSlot = 0;
  let specialHits = 0;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const key = word.id ?? `idx_${i}`;

    if (specialPresets.length === 0) {
      map.set(key, { preset: primaryPreset, slot: 0 });
      prevPrevSlot = prevSlot;
      prevSlot = 0;
      continue;
    }

    if (word.fontSlot === 'primary') {
      map.set(key, { preset: primaryPreset, slot: 0 });
      prevPrevSlot = prevSlot;
      prevSlot = 0;
      continue;
    }
    if (word.fontSlot === 1) {
      map.set(key, { preset: specialPresets[0], slot: 1 });
      specialHits += 1;
      prevPrevSlot = prevSlot;
      prevSlot = 1;
      continue;
    }
    if (word.fontSlot === 2) {
      const slot = specialPresets.length > 1 ? 2 : 1;
      map.set(key, { preset: specialPresets[slot - 1], slot });
      specialHits += 1;
      prevPrevSlot = prevSlot;
      prevSlot = slot;
      continue;
    }

    if (mode === 'manual') {
      map.set(key, { preset: primaryPreset, slot: 0 });
      prevPrevSlot = prevSlot;
      prevSlot = 0;
      continue;
    }

    const h1 = hashWordSeed(`${word.id || ''}:${i}:${word.text || ''}`);
    const h2 = hashWordSeed(`s:${word.id || ''}:${i}:${word.text || ''}`);
    let chosenSlot = 0;

    if (mode === 'random') {
      const threshold = prevSlot > 0 ? freq * 0.35 : freq;
      if (h1 < threshold) {
        chosenSlot = specialPresets.length === 2 ? (h2 < 0.5 ? 1 : 2) : 1;
      }
    } else {
      const rawText = String(word.text || '');
      const core = rawText.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
      const lower = core.toLowerCase();
      let score = core ? (STOPWORDS.has(lower) ? 0.02 : 0.26) : 0;

      if (/\d/.test(core)) score += 0.5;
      if (/[!?…—:"”]$/.test(rawText) || /^["“]/.test(rawText)) score += 0.45;
      const prevText = i > 0 ? String(words[i - 1]?.text || '') : '';
      const afterSentenceEnd = i === 0 || /[.!?…]$/.test(prevText);
      if (!afterSentenceEnd && /^[A-Z][a-z]{2,}/.test(core)) score += 0.4;
      if (core.length >= 7) score += 0.36;
      else if (core.length >= 5) score += 0.16;

      score += 0.22 * h1;
      if (prevSlot > 0) score -= 0.4;
      else if (prevPrevSlot > 0) score -= 0.1;

      const cutoff = 0.78 - (freq - 0.28) * 0.65;
      if (score >= cutoff) {
        chosenSlot = (specialHits % specialPresets.length) + 1;
      }
    }

    if (chosenSlot > 0) {
      specialHits += 1;
      map.set(key, { preset: specialPresets[chosenSlot - 1], slot: chosenSlot });
    } else {
      map.set(key, { preset: primaryPreset, slot: 0 });
    }
    prevPrevSlot = prevSlot;
    prevSlot = chosenSlot;
  }

  return map;
}

export function resolveWordTypography(wordPreset, slot, fontSizePx, settings) {
  const weight = wordPreset.weights.includes(settings.fontWeight)
    ? settings.fontWeight
    : wordPreset.defaultWeight;
  const isItalic = Boolean(settings.italic && wordPreset.supportsItalic);
  const stylePrefix = isItalic ? 'italic ' : '';
  const letterSpacingEm =
    slot > 0 ? parseFloat(wordPreset.defaultTracking) || 0 : settings.letterSpacing ?? 0;
  return {
    weight,
    isItalic,
    letterSpacingEm,
    letterSpacingCss: `${(letterSpacingEm * fontSizePx).toFixed(2)}px`,
    fontCss: `${stylePrefix}${weight} ${fontSizePx}px "${wordPreset.family}", sans-serif`,
  };
}

export function computeStageFontSizePx({
  boxWidth,
  boxHeight,
  settings,
  fontPreset,
  currentPageWords = [],
  slamChunk = [],
  wordFontMap = null,
}) {
  const usableW = boxWidth * 0.86;
  const usableH = boxHeight * 0.80;
  const refPx = 100;

  const getWordCss = (word) => {
    const entry = wordFontMap?.get(word?.id);
    const preset = entry?.preset || fontPreset;
    const slot = entry?.slot || 0;
    return resolveWordTypography(preset, slot, refPx, settings);
  };

  if (settings.displayMode === 'slam') {
    if (slamChunk.length === 0) {
      return Math.min(usableW * 0.1, usableH * 0.12);
    }
    let maxSingleRefW = 0;
    let totalPhraseRefW = 0;
    const gapRef = (settings.wordGap ?? 0.26) * refPx;

    slamChunk.forEach((w, idx) => {
      const txt = transformText(w.text, settings.textCase) || 'SAYIT';
      const { fontCss, letterSpacingEm } = getWordCss(w);
      const measured = measureTextWidth(txt, fontCss, letterSpacingEm, refPx);
      if (measured > maxSingleRefW) maxSingleRefW = measured;
      totalPhraseRefW += measured + (idx > 0 ? gapRef : 0);
    });

    const fitSingleLinePx = (usableW * 0.92) / Math.max(0.1, totalPhraseRefW / refPx);
    const fitLongestWordPx = (usableW * 0.92) / Math.max(0.1, maxSingleRefW / refPx);
    const linesEstimate = slamChunk.length > 1 ? Math.min(slamChunk.length, 2.2) : 1;
    const fitHeightPx = usableH / (linesEstimate * settings.lineHeight * 1.05);

    const multiLineTarget = Math.min(fitLongestWordPx, fitHeightPx);
    const chosen = slamChunk.length === 1
      ? Math.min(fitSingleLinePx, fitHeightPx)
      : Math.max(fitSingleLinePx, Math.min(multiLineTarget, fitHeightPx));

    return Math.max(32, Math.min(chosen * settings.pageScale, usableH * 0.82));
  }

  const cap = Math.max(6, settings.pageCapacity || 24);
  const area = usableW * usableH;
  const avgChars = currentPageWords.length > 0
    ? currentPageWords.reduce((sum, w) => sum + w.text.length, 0) / currentPageWords.length
    : 5.5;
  const widthFactor = Math.max(3.0, Math.min(5.2, avgChars * 0.62 + 0.9));
  const basePagePx = Math.sqrt((area * 0.72) / (cap * widthFactor * settings.lineHeight));

  let safeMaxForLongest = usableW * 0.25;
  if (currentPageWords.length > 0) {
    let maxRefW = 0;
    for (let i = 0; i < currentPageWords.length; i += 1) {
      const item = currentPageWords[i];
      const display = transformText(item.text, settings.textCase);
      const { fontCss, letterSpacingEm } = getWordCss(item);
      const m = measureTextWidth(display, fontCss, letterSpacingEm, refPx);
      if (m > maxRefW) maxRefW = m;
    }
    if (maxRefW > 0) {
      safeMaxForLongest = (usableW * 0.94) / (maxRefW / refPx);
    }
  }

  const scaled = basePagePx * settings.pageScale;
  return Math.max(24, Math.min(scaled, safeMaxForLongest, usableH * 0.28));
}

/**
 * Binary-searches how many words have `start <= elapsedSec` in O(log n) time.
 */
export function countVisibleWordsAtTime(words, elapsedSec) {
  if (!words || words.length === 0) return 0;
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start <= elapsedSec) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}
