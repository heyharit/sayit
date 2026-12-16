/**
 * Zero-latency (<1ms) transcript & custom-vocabulary accuracy engine
 * for Fast & Free Forever live speech mode.
 */

function splitTokenPunctuation(token) {
  const match = token.match(/^([^A-Za-z0-9]*)([A-Za-z0-9'-]+)([^A-Za-z0-9]*)$/);
  if (!match) return { prefix: '', core: token, suffix: '' };
  return { prefix: match[1], core: match[2], suffix: match[3] };
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;

  const prev = new Array(bl + 1);
  const curr = new Array(bl + 1);
  for (let j = 0; j <= bl; j += 1) prev[j] = j;

  for (let i = 1; i <= al; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= bl; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= bl; j += 1) prev[j] = curr[j];
  }
  return prev[bl];
}

function skeletonCode(word) {
  const w = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!w) return '';
  return w[0] + w.slice(1).replace(/[aeiouyhw]/g, '').replace(/(.)\1+/g, '$1');
}

export function parseVocabEntries(vocabString = '') {
  return vocabString
    .split(/[\n,]+/)
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((canonical) => {
      const words = canonical.split(/\s+/).filter(Boolean);
      const lower = canonical.toLowerCase();
      const spaceless = lower.replace(/[^a-z0-9]/g, '');
      return {
        canonical,
        words,
        lower,
        spaceless,
        skeleton: skeletonCode(spaceless),
      };
    });
}

/**
 * Picks the alternative hypothesis (up to 5 returned by Web Speech API)
 * that best matches the user's custom vocabulary & formatting hints.
 */
export function pickBestAlternative(speechResult, vocabEntries = []) {
  if (!speechResult || speechResult.length === 0) return '';
  if (speechResult.length === 1 || vocabEntries.length === 0) {
    return (speechResult[0]?.transcript || '').trim();
  }

  let bestText = (speechResult[0]?.transcript || '').trim();
  let bestScore = -1;

  for (let i = 0; i < speechResult.length; i += 1) {
    const candidate = (speechResult[i]?.transcript || '').trim();
    if (!candidate) continue;

    const lower = candidate.toLowerCase();
    const spaceless = lower.replace(/[^a-z0-9]/g, '');
    let score = 0;

    for (const entry of vocabEntries) {
      if (lower.includes(entry.lower)) {
        score += 12;
      } else if (entry.spaceless.length >= 4 && spaceless.includes(entry.spaceless)) {
        score += 7;
      }
    }

    // Small confidence tie-breaker favoring Chrome's primary rank
    const weighted = score - i * 0.2;
    if (weighted > bestScore) {
      bestScore = weighted;
      bestText = candidate;
    }
  }

  return bestText;
}

const PRONOUN_FIXES = {
  i: 'I',
  "i'm": "I'm",
  "i've": "I've",
  "i'll": "I'll",
  "i'd": "I'd",
  im: "I'm",
  ive: "I've",
  whats: "what's",
};

const UNIT_FIXES = {
  gb: 'GB',
  gigabyte: 'GB',
  gigabytes: 'GB',
  mb: 'MB',
  megabyte: 'MB',
  megabytes: 'MB',
  tb: 'TB',
  terabyte: 'TB',
  terabytes: 'TB',
};

function repairSingleCore(core, vocabEntries) {
  const coreLower = core.toLowerCase();
  if (PRONOUN_FIXES[coreLower]) return PRONOUN_FIXES[coreLower];
  if (vocabEntries.length === 0) return core;

  const exactSingle = vocabEntries.find((v) => v.words.length === 1 && v.lower === coreLower);
  if (exactSingle) return exactSingle.canonical;

  if (coreLower.length >= 4) {
    const fuzzy = vocabEntries.find(
      (v) =>
        v.words.length === 1 &&
        v.lower[0] === coreLower[0] &&
        Math.abs(v.lower.length - coreLower.length) <= 1 &&
        levenshtein(coreLower, v.lower) <= 1
    );
    if (fuzzy) return fuzzy.canonical;
  }
  return core;
}

function repairTokenSequence(items = [], vocabEntries = [], startOfSentence = false) {
  if (!Array.isArray(items) || items.length === 0) return [];

  const merged = [];
  let i = 0;

  while (i < items.length) {
    const cur = items[i];
    const p1 = splitTokenPunctuation(cur.text || '');

    if (i + 1 < items.length && !p1.suffix) {
      const nxt = items[i + 1];
      const p2 = splitTokenPunctuation(nxt.text || '');
      const combo = `${p1.core}${p2.core}`.toLowerCase().replace(/[^a-z0-9]/g, '');
      const prevLower = i > 0 ? splitTokenPunctuation(items[i - 1].text || '').core.toLowerCase() : '';

      const exactHit = vocabEntries.find((v) => v.spaceless.length >= 4 && v.spaceless === combo);
      if (exactHit) {
        merged.push({
          ...cur,
          text: `${p1.prefix}${exactHit.canonical}${p2.suffix}`,
          end: typeof nxt.end === 'number' ? Math.max(cur.end ?? 0, nxt.end) : cur.end,
        });
        i += 2;
        continue;
      }

      if (
        p1.core.toLowerCase() === 'any' &&
        vocabEntries.some((v) => v.spaceless === p2.core.toLowerCase() || v.spaceless === `e${p2.core.toLowerCase()}`)
      ) {
        const hit = vocabEntries.find(
          (v) => v.spaceless === p2.core.toLowerCase() || v.spaceless === `e${p2.core.toLowerCase()}`
        );
        if (hit) {
          merged.push({ ...cur, text: `${p1.prefix}an` });
          merged.push({ ...nxt, text: `${hit.canonical}${p2.suffix}` });
          i += 2;
          continue;
        }
      }

      if (
        ['an', 'opened', 'open', 'the', 'this', 'my', 'your'].includes(prevLower) &&
        p1.core.length <= 2 &&
        combo.length >= 4
      ) {
        const phoneticHit = vocabEntries.find(
          (v) => v.words.length === 1 && levenshtein(combo, v.spaceless) <= 1
        );
        if (phoneticHit) {
          merged.push({
            ...cur,
            text: `${p1.prefix}${phoneticHit.canonical}${p2.suffix}`,
            end: typeof nxt.end === 'number' ? Math.max(cur.end ?? 0, nxt.end) : cur.end,
          });
          i += 2;
          continue;
        }
      }

      if (/^\d+(\.\d+)?$/.test(p1.core) && UNIT_FIXES[p2.core.toLowerCase()]) {
        merged.push({ ...cur, text: `${p1.prefix}${p1.core}` });
        merged.push({ ...nxt, text: `${UNIT_FIXES[p2.core.toLowerCase()]}${p2.suffix}` });
        i += 2;
        continue;
      }
    }

    const compactUnit = p1.core.match(/^(\d+(?:\.\d+)?)(gb|mb|tb)$/i);
    if (compactUnit) {
      merged.push({ ...cur, text: `${p1.prefix}${compactUnit[1]}` });
      merged.push({ ...cur, text: `${compactUnit[2].toUpperCase()}${p1.suffix}` });
      i += 1;
      continue;
    }

    const repairedCore = repairSingleCore(p1.core, vocabEntries);
    merged.push({ ...cur, text: `${p1.prefix}${repairedCore}${p1.suffix}` });
    i += 1;
  }

  let cap = startOfSentence;
  return merged.map((item, idx) => {
    let text = item.text;
    if (cap && /^[a-z]/.test(text)) {
      text = text[0].toUpperCase() + text.slice(1);
    }
    cap = /[.!?…]$/.test(text);
    return {
      ...item,
      id: item.id || `tw_${idx}`,
      text,
    };
  });
}

/**
 * Repairs pronouns, storage units, casing, split custom words ("e pub" -> "epub"),
 * and close single-word custom vocab typos ("meditation" -> "Meditations") cleanly in <1ms.
 */
export function repairTranscript(rawText = '', vocabEntries = [], startOfSentence = false) {
  const tokens = rawText.trim().split(/\s+/).filter(Boolean).map((text) => ({ text }));
  return repairTokenSequence(tokens, vocabEntries, startOfSentence).map((item) => item.text);
}

/**
 * Applies custom vocabulary & pronoun repairs on timestamped word arrays
 * while preserving exact start/end seconds (merging split homophones cleanly).
 */
export function repairTimedWords(words = [], vocabEntries = []) {
  return repairTokenSequence(words, vocabEntries, true);
}
