/**
 * Non-drifting word timeline editing operations, subtitle (SRT/VTT) and JSON
 * import/export utilities, and Web Audio waveform peak extraction.
 */

export const MIN_WORD_DURATION = 0.05;
export const MIN_SUBDIV_DURATION = 0.08;
export const MIN_GAP_FOR_INSERT = 0.12;

let idCounter = 0;
export function createWordId(prefix = 'w') {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

export function roundTime(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.max(0, n) * 1000) / 1000;
}

function cleanOptionalProps(word) {
  const out = { ...word };
  if (out.fontSlot === undefined || out.fontSlot === null || out.fontSlot === '') {
    delete out.fontSlot;
  }
  if (!out.breakAfter) {
    delete out.breakAfter;
  }
  return out;
}

/**
 * Splits a [start, end] time window across tokens proportionally by character length.
 * Guarantees segments never exceed [start, end] and use at least `minPerWord` when window allows.
 */
export function splitTimeRangeByTokens(tokens, start, end, minPerWord = MIN_SUBDIV_DURATION) {
  const safeStart = roundTime(start);
  const rawEnd = Math.max(safeStart + 0.01, Number(end));
  const dur = rawEnd - safeStart;
  const count = tokens.length;

  if (count <= 0) return [];
  if (count === 1) {
    return [{ start: safeStart, end: roundTime(rawEnd) }];
  }

  const effectiveMin = dur >= count * minPerWord ? minPerWord : dur / count;
  const weights = tokens.map((tok) => {
    const cleanLen = String(tok || '').replace(/\s+/g, '').length;
    return Math.max(1, cleanLen);
  });
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  const remaining = Math.max(0, dur - count * effectiveMin);

  const slices = [];
  let cursor = safeStart;
  for (let i = 0; i < count; i += 1) {
    const segDur = effectiveMin + (remaining * weights[i]) / totalWeight;
    const segEnd = i === count - 1 ? roundTime(rawEnd) : roundTime(cursor + segDur);
    slices.push({
      start: roundTime(cursor),
      end: segEnd,
    });
    cursor = segEnd;
  }
  return slices;
}

/**
 * Smart Split on space when editing a word.
 * Single token updates text in place without changing timestamps.
 * Multiple space-separated tokens split the original [start, end] proportionally by char length.
 */
export function splitWordTextAt(words, index, nextText) {
  if (!Array.isArray(words) || index < 0 || index >= words.length) {
    return { words, splitCount: 0, selectedIndex: index };
  }
  const tokens = String(nextText ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) {
    return { words, splitCount: 0, selectedIndex: index };
  }

  const target = words[index];
  if (tokens.length === 1) {
    const updated = words.slice();
    updated[index] = { ...target, text: tokens[0] };
    return { words: updated, splitCount: 1, selectedIndex: index };
  }

  const slices = splitTimeRangeByTokens(tokens, target.start, target.end, MIN_SUBDIV_DURATION);
  const newEntries = tokens.map((tok, idx) => {
    const entry = {
      ...target,
      id: idx === 0 ? target.id : createWordId('sp'),
      text: tok,
      start: slices[idx].start,
      end: slices[idx].end,
      isFinal: true,
    };
    // Keep manual page break strictly on the final token of the split phrase
    if (idx < tokens.length - 1) {
      delete entry.breakAfter;
    }
    return cleanOptionalProps(entry);
  });

  const next = [
    ...words.slice(0, index),
    ...newEntries,
    ...words.slice(index + 1),
  ];
  return { words: next, splitCount: newEntries.length, selectedIndex: index };
}

/**
 * Deletes a word while keeping all unrelated words' timestamps frozen.
 * When `bridgeGap` is true and a previous word exists, extends prev.end to deleted.end.
 */
export function deleteWordAt(words, index, { bridgeGap = false } = {}) {
  if (!Array.isArray(words) || index < 0 || index >= words.length) {
    return { words, selectedIndex: -1 };
  }
  const deleted = words[index];
  const next = [...words.slice(0, index), ...words.slice(index + 1)];

  if (bridgeGap && index > 0 && next[index - 1]) {
    const prev = next[index - 1];
    next[index - 1] = {
      ...prev,
      end: roundTime(Math.max(prev.end, deleted.end)),
    };
  }

  const selectedIndex = next.length === 0 ? -1 : Math.min(index, next.length - 1);
  return { words: next, selectedIndex };
}

/**
 * Computes available silence gaps around the word at `index`.
 */
export function getNeighborGaps(words, index, audioDuration = 0) {
  if (!Array.isArray(words) || index < 0 || index >= words.length) {
    return { beforeGap: 0, afterGap: 0 };
  }
  const curr = words[index];
  const prevEnd = index > 0 ? words[index - 1].end : 0;
  const nextStart =
    index < words.length - 1
      ? words[index + 1].start
      : audioDuration > curr.end
      ? audioDuration
      : curr.end;

  return {
    beforeGap: Math.max(0, roundTime(curr.start - prevEnd)),
    afterGap: Math.max(0, roundTime(nextStart - curr.end)),
  };
}

/**
 * Inserts a word before or after `index` without ripple-shifting unrelated words.
 * Uses free silence gap (>= 0.12s) first; otherwise subdivides the adjacent word's local [start, end].
 */
export function insertWordRelative(words, index, position = 'after', text = 'word', audioDuration = 0) {
  const safeText = String(text || 'word').trim().split(/\s+/)[0] || 'word';
  if (!Array.isArray(words) || words.length === 0) {
    return {
      words: [{ id: createWordId('ins'), text: safeText, start: 0, end: 0.35, isFinal: true }],
      insertedIndex: 0,
      usedGap: true,
    };
  }

  const clampedIdx = Math.max(0, Math.min(words.length - 1, index));
  const curr = words[clampedIdx];

  if (position === 'before') {
    const prev = clampedIdx > 0 ? words[clampedIdx - 1] : null;
    const gapStart = prev ? prev.end : 0;
    const gapEnd = curr.start;
    const gap = gapEnd - gapStart;

    if (gap >= MIN_GAP_FOR_INSERT) {
      const desired = Math.min(gap, Math.max(MIN_GAP_FOR_INSERT, Math.min(0.32, gap * 0.85)));
      const pad = gap > desired + 0.02 ? (gap - desired) / 2 : 0;
      const newWord = {
        id: createWordId('ins'),
        text: safeText,
        start: roundTime(gapStart + pad),
        end: roundTime(Math.min(gapEnd, gapStart + pad + desired)),
        isFinal: true,
      };
      return {
        words: [...words.slice(0, clampedIdx), newWord, ...words.slice(clampedIdx)],
        insertedIndex: clampedIdx,
        usedGap: true,
      };
    }

    // Subdivide current word's local window [curr.start, curr.end]
    const tokens = [safeText, curr.text];
    const slices = splitTimeRangeByTokens(tokens, curr.start, curr.end, MIN_SUBDIV_DURATION);
    const newWord = {
      id: createWordId('ins'),
      text: safeText,
      start: slices[0].start,
      end: slices[0].end,
      isFinal: true,
    };
    const updatedCurr = {
      ...curr,
      start: slices[1].start,
      end: slices[1].end,
    };
    return {
      words: [...words.slice(0, clampedIdx), newWord, updatedCurr, ...words.slice(clampedIdx + 1)],
      insertedIndex: clampedIdx,
      usedGap: false,
    };
  }

  // position === 'after'
  const nextWord = clampedIdx < words.length - 1 ? words[clampedIdx + 1] : null;
  const gapStart = curr.end;
  const hasTrailingSpace = !nextWord && (audioDuration <= curr.end || audioDuration - curr.end >= MIN_GAP_FOR_INSERT);
  const gapEnd = nextWord
    ? nextWord.start
    : audioDuration > curr.end
    ? audioDuration
    : curr.end + 0.35;
  const gap = gapEnd - gapStart;

  if (gap >= MIN_GAP_FOR_INSERT || (hasTrailingSpace && !nextWord && audioDuration <= curr.end)) {
    const safeGap = Math.max(MIN_GAP_FOR_INSERT, gap);
    const desired = Math.min(safeGap, Math.max(MIN_GAP_FOR_INSERT, Math.min(0.32, safeGap * 0.85)));
    const pad = nextWord && safeGap > desired + 0.02 ? (safeGap - desired) / 2 : 0;
    const newWord = {
      id: createWordId('ins'),
      text: safeText,
      start: roundTime(gapStart + pad),
      end: roundTime(nextWord ? Math.min(gapEnd, gapStart + pad + desired) : gapStart + desired),
      isFinal: true,
    };
    return {
      words: [...words.slice(0, clampedIdx + 1), newWord, ...words.slice(clampedIdx + 1)],
      insertedIndex: clampedIdx + 1,
      usedGap: true,
    };
  }

  // Subdivide current word's local window [curr.start, curr.end]
  const tokens = [curr.text, safeText];
  const slices = splitTimeRangeByTokens(tokens, curr.start, curr.end, MIN_SUBDIV_DURATION);
  const updatedCurr = cleanOptionalProps({
    ...curr,
    start: slices[0].start,
    end: slices[0].end,
    breakAfter: undefined,
  });
  const newWord = cleanOptionalProps({
    id: createWordId('ins'),
    text: safeText,
    start: slices[1].start,
    end: slices[1].end,
    isFinal: true,
    breakAfter: curr.breakAfter ? true : undefined,
  });
  return {
    words: [...words.slice(0, clampedIdx), updatedCurr, newWord, ...words.slice(clampedIdx + 1)],
    insertedIndex: clampedIdx + 1,
    usedGap: false,
  };
}

/**
 * Merges a word with its previous or next neighbor, spanning { start: a.start, end: b.end }.
 * Preserves fontSlot (preferring first set slot) and trailing breakAfter.
 */
export function mergeWordsAt(words, index, direction = 'next') {
  if (!Array.isArray(words) || words.length < 2) {
    return { words, mergedIndex: index };
  }
  const aIdx = direction === 'prev' ? index - 1 : index;
  const bIdx = aIdx + 1;
  if (aIdx < 0 || bIdx >= words.length) {
    return { words, mergedIndex: index };
  }

  const a = words[aIdx];
  const b = words[bIdx];
  const merged = cleanOptionalProps({
    ...a,
    text: `${a.text} ${b.text}`.trim(),
    start: roundTime(a.start),
    end: roundTime(Math.max(a.start + MIN_WORD_DURATION, b.end)),
    fontSlot: a.fontSlot ?? b.fontSlot,
    breakAfter: b.breakAfter ? true : undefined,
    isFinal: true,
  });

  const next = [...words.slice(0, aIdx), merged, ...words.slice(bIdx + 1)];
  return { words: next, mergedIndex: aIdx };
}

/**
 * Sets a word's start or end time strictly clamped against neighbors and MIN_WORD_DURATION
 * so words never invert or silently overlap neighbors.
 */
export function setWordTimeExact(words, index, field, valueSec, audioDuration = 0) {
  if (!Array.isArray(words) || index < 0 || index >= words.length) return words;
  const parsed = Number(valueSec);
  if (!Number.isFinite(parsed)) return words;

  const curr = words[index];
  const prevEnd = index > 0 ? words[index - 1].end : 0;
  const hasNext = index < words.length - 1;
  const nextStart = hasNext ? words[index + 1].start : null;
  const hardMax = hasNext
    ? nextStart
    : Math.max(audioDuration || 0, curr.end + 10, parsed + 1);

  let nextStartVal = curr.start;
  let nextEndVal = curr.end;

  if (field === 'start') {
    const minStart = Math.min(prevEnd, curr.start);
    const maxStart = Math.max(minStart, curr.end - MIN_WORD_DURATION);
    nextStartVal = roundTime(Math.max(minStart, Math.min(maxStart, parsed)));
  } else if (field === 'end') {
    const minEnd = curr.start + MIN_WORD_DURATION;
    const maxEnd = hasNext ? Math.max(curr.end, hardMax) : hardMax;
    const safeMin = Math.min(minEnd, maxEnd);
    nextEndVal = roundTime(Math.max(safeMin, Math.min(maxEnd, parsed)));
  }

  if (nextStartVal === curr.start && nextEndVal === curr.end) return words;

  const next = words.slice();
  next[index] = {
    ...curr,
    start: nextStartVal,
    end: nextEndVal,
  };
  return next;
}

export function nudgeWordTime(words, index, field, deltaSec, audioDuration = 0) {
  if (!Array.isArray(words) || index < 0 || index >= words.length) return words;
  const currentVal = field === 'start' ? words[index].start : words[index].end;
  return setWordTimeExact(words, index, field, currentVal + deltaSec, audioDuration);
}

export function toggleWordBreakAfter(words, index) {
  if (!Array.isArray(words) || index < 0 || index >= words.length) return words;
  const next = words.slice();
  const curr = next[index];
  next[index] = cleanOptionalProps({
    ...curr,
    breakAfter: !curr.breakAfter,
  });
  return next;
}

/* -------------------------------------------------------------------------- */
/* Subtitle (SRT / VTT) & JSON Take Import / Export                           */
/* -------------------------------------------------------------------------- */

function formatTimestamp(sec, separator = ',') {
  const totalMs = Math.max(0, Math.round(Number(sec || 0) * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}${separator}${String(ms).padStart(3, '0')}`;
}

export function groupWordsIntoCues(words, { maxWords = 8, maxChars = 42, maxGapSec = 0.7 } = {}) {
  if (!Array.isArray(words) || words.length === 0) return [];
  const cues = [];
  let bucket = [];
  let charCount = 0;

  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    const text = String(w.text || '').trim();
    if (!text) continue;

    if (bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      const gap = w.start - prev.end;
      const wouldExceedChars = charCount + 1 + text.length > maxChars;
      if (gap > maxGapSec || bucket.length >= maxWords || wouldExceedChars) {
        cues.push({
          start: bucket[0].start,
          end: Math.max(bucket[0].start + MIN_WORD_DURATION, prev.end),
          text: bucket.map((item) => item.text).join(' '),
        });
        bucket = [];
        charCount = 0;
      }
    }

    bucket.push({ ...w, text });
    charCount += (bucket.length > 1 ? 1 : 0) + text.length;

    const isSentenceEnd = /[.!?…]$/.test(text);
    if (w.breakAfter || (isSentenceEnd && bucket.length >= 2)) {
      cues.push({
        start: bucket[0].start,
        end: Math.max(bucket[0].start + MIN_WORD_DURATION, w.end),
        text: bucket.map((item) => item.text).join(' '),
      });
      bucket = [];
      charCount = 0;
    }
  }

  if (bucket.length > 0) {
    const last = bucket[bucket.length - 1];
    cues.push({
      start: bucket[0].start,
      end: Math.max(bucket[0].start + MIN_WORD_DURATION, last.end),
      text: bucket.map((item) => item.text).join(' '),
    });
  }

  return cues;
}

export function exportToSrt(words, options) {
  const cues = groupWordsIntoCues(words, options);
  return cues
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatTimestamp(cue.start, ',')} --> ${formatTimestamp(cue.end, ',')}\n${cue.text}`
    )
    .join('\n\n');
}

export function exportToVtt(words, options) {
  const cues = groupWordsIntoCues(words, options);
  const body = cues
    .map(
      (cue) =>
        `${formatTimestamp(cue.start, '.')} --> ${formatTimestamp(cue.end, '.')}\n${cue.text}`
    )
    .join('\n\n');
  return body ? `WEBVTT\n\n${body}\n` : 'WEBVTT\n';
}

export function exportTakeJson(words, meta = {}) {
  const payload = {
    version: 1,
    app: 'SayIt',
    exportedAt: new Date().toISOString(),
    title: meta.fileName || 'sayit-take',
    duration: Number(meta.audioDuration || (words.length ? words[words.length - 1].end : 0)),
    words: words.map((w) => cleanOptionalProps({
      id: w.id,
      text: w.text,
      start: roundTime(w.start),
      end: roundTime(w.end),
      isFinal: w.isFinal !== false,
      fontSlot: w.fontSlot,
      breakAfter: w.breakAfter,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportedTakeJson(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file. Could not parse transcript.');
  }

  const rawWords = Array.isArray(parsed) ? parsed : parsed?.words;
  if (!Array.isArray(rawWords) || rawWords.length === 0) {
    throw new Error('JSON file does not contain a non-empty "words" array.');
  }

  const normalized = [];
  for (let i = 0; i < rawWords.length; i += 1) {
    const item = rawWords[i];
    if (!item || typeof item !== 'object') continue;
    const text = String(item.text ?? item.word ?? '').trim();
    if (!text) continue;
    const start = roundTime(Number(item.start ?? 0));
    const endRaw = Number(item.end ?? start + 0.25);
    const end = roundTime(Math.max(start + MIN_WORD_DURATION, endRaw));

    const word = cleanOptionalProps({
      id: item.id ? String(item.id) : createWordId(`imp${i}`),
      text,
      start,
      end,
      isFinal: item.isFinal !== false,
      fontSlot:
        item.fontSlot === 1 || item.fontSlot === 2 || item.fontSlot === 'primary'
          ? item.fontSlot
          : undefined,
      breakAfter: Boolean(item.breakAfter),
    });
    normalized.push(word);
  }

  if (normalized.length === 0) {
    throw new Error('No valid words found in the imported JSON file.');
  }

  const duration = Number(parsed?.duration) || normalized[normalized.length - 1].end;
  const title = typeof parsed?.title === 'string' ? parsed.title : '';
  return { words: normalized, duration, title };
}

/* -------------------------------------------------------------------------- */
/* Web Audio Peak Extraction (supports both audio & video containers)         */
/* -------------------------------------------------------------------------- */

export async function extractAudioPeaks(blob, barCount = 240) {
  if (!blob) return { peaks: [], duration: 0 };
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return { peaks: [], duration: 0 };

  const arrayBuffer = await blob.arrayBuffer();
  const tempCtx = new AudioCtx();
  let decoded;
  try {
    decoded = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await tempCtx.close().catch(() => {});
  }

  if (!decoded || decoded.length === 0 || decoded.duration <= 0) {
    return { peaks: [], duration: 0 };
  }

  const channels = decoded.numberOfChannels;
  const totalSamples = decoded.length;
  const blockSize = Math.max(1, Math.floor(totalSamples / barCount));
  const peaks = new Array(barCount).fill(0);
  let maxPeak = 0;

  // Read channel 0 (or average peak across channels) in fast strides
  const chArrays = [];
  for (let c = 0; c < channels; c += 1) {
    chArrays.push(decoded.getChannelData(c));
  }

  const stride = Math.max(1, Math.floor(blockSize / 64));
  for (let i = 0; i < barCount; i += 1) {
    const start = i * blockSize;
    const end = Math.min(totalSamples, start + blockSize);
    let localMax = 0;
    for (let j = start; j < end; j += stride) {
      let sum = 0;
      for (let c = 0; c < channels; c += 1) {
        sum += Math.abs(chArrays[c][j]);
      }
      const val = sum / channels;
      if (val > localMax) localMax = val;
    }
    peaks[i] = localMax;
    if (localMax > maxPeak) maxPeak = localMax;
  }

  const norm = maxPeak > 0 ? maxPeak : 1;
  return {
    peaks: peaks.map((p) => Number((p / norm).toFixed(3))),
    duration: Number(decoded.duration.toFixed(3)),
  };
}
