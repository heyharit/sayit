import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { FONT_PRESETS } from '../constants/presets';
import {
  assignWordFontSlots,
  computeStageFontSizePx,
  countVisibleWordsAtTime,
  getSlamChunk,
  paginateWords,
  resolveWordTypography,
  transformText,
} from './typographyLayout';

const EXPORT_FPS = 60;
const EXPORT_BITRATE = 16_000_000;

export function resolveExportDimensions(aspectOption = 'auto', stageAspectFrame = 'full') {
  const effective = aspectOption === 'auto' ? stageAspectFrame : aspectOption;
  if (effective === '9:16') return { width: 1080, height: 1920, tag: '9x16' };
  if (effective === '16:9') return { width: 1920, height: 1080, tag: '16x9' };
  if (effective === '1:1') return { width: 1080, height: 1080, tag: '1x1' };

  if (typeof window !== 'undefined' && window.innerHeight > window.innerWidth) {
    return { width: 1080, height: 1920, tag: 'vertical' };
  }
  return { width: 1920, height: 1080, tag: 'wide' };
}

export function supportsFastWebCodecs() {
  return Boolean(
    typeof window !== 'undefined' &&
      typeof window.VideoEncoder !== 'undefined' &&
      typeof window.VideoFrame !== 'undefined'
  );
}

export function supportsExactScreenCapture() {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getDisplayMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
  );
}

function applyBgOverride(settings, bgOverride = 'stage') {
  if (bgOverride === 'chroma-green') {
    return {
      ...settings,
      bgMode: 'solid',
      bgColor: '#00FF00',
      bgGrain: false,
      textShadow: 0,
      pastWordOpacity: 1,
    };
  }
  if (bgOverride === 'chroma-blue') {
    return {
      ...settings,
      bgMode: 'solid',
      bgColor: '#0000FF',
      bgGrain: false,
      textShadow: 0,
      pastWordOpacity: 1,
    };
  }
  if (bgOverride === 'black') {
    return { ...settings, bgMode: 'solid', bgColor: '#000000', bgGrain: false };
  }
  return { ...settings };
}

/* -------------------------------------------------------------------------- */
/* Deterministic Canvas Frame Renderer (1:1 Typography Layout Parity)        */
/* -------------------------------------------------------------------------- */

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

// Analytical solution matching Framer Motion spring (stiffness: 520, damping: 28, mass: 0.6)
const POP_W0 = Math.sqrt(520 / 0.6);
const POP_ZETA = 28 / (2 * Math.sqrt(520 * 0.6));
const POP_WD = POP_W0 * Math.sqrt(1 - POP_ZETA * POP_ZETA);
const POP_SIN_COEFF = POP_ZETA / Math.sqrt(1 - POP_ZETA * POP_ZETA);

function solvePopSpring(t) {
  if (t <= 0) return 0;
  if (t >= 0.24) return 1;
  const decay = Math.exp(-POP_ZETA * POP_W0 * t);
  const angle = POP_WD * t;
  return 1 - decay * (Math.cos(angle) + POP_SIN_COEFF * Math.sin(angle));
}

function solveCubicBezier(x1, y1, x2, y2, x) {
  const tx = clamp01(x);
  if (tx <= 0 || tx >= 1) return tx;
  const ax = 3 * x1 - 3 * x2 + 1;
  const bx = 3 * x2 - 6 * x1;
  const cx = 3 * x1;
  const ay = 3 * y1 - 3 * y2 + 1;
  const by = 3 * y2 - 6 * y1;
  const cy = 3 * y1;
  let u = tx;
  for (let i = 0; i < 5; i += 1) {
    const xEst = ((ax * u + bx) * u + cx) * u - tx;
    const dx = (3 * ax * u + 2 * bx) * u + cx;
    if (Math.abs(dx) < 1e-6) break;
    u = clamp01(u - xEst / dx);
  }
  return ((ay * u + by) * u + cy) * u;
}

function loadExportImage(url) {
  return new Promise((resolve, reject) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error(
          'Background image blocked CORS for export. Upload the image directly from your device instead.'
        )
      );
    img.src = url;
  });
}

function drawBackground(ctx, width, height, settings, bgImg) {
  if (settings.bgMode === 'image' && bgImg) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);

    const imgRatio = bgImg.width / Math.max(1, bgImg.height);
    const canvasRatio = width / Math.max(1, height);
    let drawW = width;
    let drawH = height;

    if (settings.bgImageFit === 'contain') {
      if (imgRatio > canvasRatio) {
        drawW = width;
        drawH = width / imgRatio;
      } else {
        drawH = height;
        drawW = height * imgRatio;
      }
    } else if (imgRatio > canvasRatio) {
      drawH = height;
      drawW = height * imgRatio;
    } else {
      drawW = width;
      drawH = width / imgRatio;
    }

    const scaleBoost = settings.bgImageBlur > 0 ? 1.06 : 1;
    const finalW = drawW * scaleBoost;
    const finalH = drawH * scaleBoost;
    const dx = (width - finalW) / 2;
    const dy = (height - finalH) / 2;

    ctx.save();
    if (settings.bgImageBlur > 0 && 'filter' in ctx) {
      ctx.filter = `blur(${settings.bgImageBlur * (width / 1080)}px)`;
    }
    ctx.drawImage(bgImg, dx, dy, finalW, finalH);
    ctx.restore();

    const dim = settings.bgImageDim ?? 0.45;
    if (dim > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${dim})`;
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    ctx.fillStyle = settings.bgColor || '#000000';
    ctx.fillRect(0, 0, width, height);
  }

  // Match StageCanvas .sayit-grain texture (3px tile at subtle overlay opacity)
  if (settings.bgGrain) {
    const tile = document.createElement('canvas');
    tile.width = 3;
    tile.height = 3;
    const tctx = tile.getContext('2d');
    tctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    tctx.fillRect(0, 0, 1, 1);
    const pattern = ctx.createPattern(tile, 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

function wrapWordsIntoLines(ctx, words, fontSizePx, maxWidth, settings, wordFontMap, fallbackPreset) {
  const wordGapPx = (settings.wordGap ?? 0.26) * fontSizePx;
  const lines = [];
  let currentLine = [];
  let currentWidth = 0;

  for (let i = 0; i < words.length; i += 1) {
    const wordObj = words[i];
    const display = transformText(wordObj.text, settings.textCase);
    const slotEntry = wordFontMap?.get(wordObj.id);
    const wPreset = slotEntry?.preset || fallbackPreset;
    const wSlot = slotEntry?.slot || 0;
    const typo = resolveWordTypography(wPreset, wSlot, fontSizePx, settings);

    ctx.font = typo.fontCss;
    if ('letterSpacing' in ctx) {
      ctx.letterSpacing = typo.letterSpacingCss;
    }

    const w = ctx.measureText(display).width;
    const needed = currentLine.length === 0 ? w : currentWidth + wordGapPx + w;
    const itemEntry = {
      wordObj,
      display,
      width: w,
      offsetX: 0,
      fontCss: typo.fontCss,
      letterSpacingCss: typo.letterSpacingCss,
    };

    if (currentLine.length > 0 && needed > maxWidth) {
      lines.push({ items: currentLine, width: currentWidth });
      currentLine = [itemEntry];
      currentWidth = w;
    } else {
      itemEntry.offsetX = currentLine.length === 0 ? 0 : currentWidth + wordGapPx;
      currentLine.push(itemEntry);
      currentWidth = needed;
    }
  }

  if (currentLine.length > 0) {
    lines.push({ items: currentLine, width: currentWidth });
  }
  return lines;
}

function getAnimationDurationSec(animationMode) {
  if (animationMode === 'snap') return 0.08;
  if (animationMode === 'slide') return 0.2;
  return 0.24; // 'blur' (0.24s) and 'pop' spring settling window
}

function computeTransitionProgress(animationMode, age) {
  if (animationMode === 'snap') return solveCubicBezier(0, 0, 0.58, 1, age / 0.08);
  if (animationMode === 'slide') return solveCubicBezier(0.22, 1, 0.36, 1, age / 0.2);
  if (animationMode === 'blur') return solveCubicBezier(0.22, 1, 0.36, 1, age / 0.24);
  return clamp01(solvePopSpring(age));
}

function parseHexRgb(hex = '#ffffff') {
  const clean = String(hex).trim().replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [255, 255, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function lerpRgbCss(rgbA, rgbB, t) {
  const k = clamp01(t);
  const r = Math.round(rgbA[0] + (rgbB[0] - rgbA[0]) * k);
  const g = Math.round(rgbA[1] + (rgbB[1] - rgbA[1]) * k);
  const b = Math.round(rgbA[2] + (rgbB[2] - rgbA[2]) * k);
  return `rgb(${r}, ${g}, ${b})`;
}

function computeWordTransform(animationMode, age, targetAlpha, scaleFactor) {
  if (animationMode === 'snap') {
    const e = solveCubicBezier(0, 0, 0.58, 1, age / 0.08);
    return { scale: 0.96 + 0.04 * e, dy: 0, alpha: targetAlpha * e, blurPx: 0 };
  }
  if (animationMode === 'slide') {
    const e = solveCubicBezier(0.22, 1, 0.36, 1, age / 0.2);
    return { scale: 1, dy: (1 - e) * 26 * scaleFactor, alpha: targetAlpha * e, blurPx: 0 };
  }
  if (animationMode === 'blur') {
    const e = solveCubicBezier(0.22, 1, 0.36, 1, age / 0.24);
    return {
      scale: 1.06 - 0.06 * e,
      dy: 0,
      alpha: targetAlpha * e,
      blurPx: (1 - e) * 14 * scaleFactor,
    };
  }
  const s = solvePopSpring(age);
  return {
    scale: 0.78 + 0.22 * s,
    dy: (1 - s) * 12 * scaleFactor,
    alpha: targetAlpha * clamp01(s),
    blurPx: 0,
  };
}

/**
 * Caches the background bitmap once, reuses wrapped line measurements across frames
 * with the same visible word count, and skips repainting static settled frames.
 */
function createCanvasFrameRenderer({ width, height, words, settings, fontPreset, bgImg }) {
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = width;
  bgCanvas.height = height;
  const bgCtx = bgCanvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
  drawBackground(bgCtx, width, height, settings, bgImg);

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  const effectiveAlign = settings.displayMode === 'slam' ? 'center' : settings.textAlign;
  const rawShadow = settings.textShadow || 0;
  const hasShadow = rawShadow > 0;
  const animDurationSec = getAnimationDurationSec(settings.animationMode);
  const scaleFactor = width / 1080;
  const scaledShadow = rawShadow * Math.max(0.85, scaleFactor);
  const shadowOffsetY = Math.max(2, Math.round(scaledShadow * 0.16));
  const accentRgb = parseHexRgb(settings.accentColor);
  const textRgb = parseHexRgb(settings.textColor);
  const settledPastAlpha = settings.displayMode === 'slam' ? 1 : settings.pastWordOpacity ?? 0.85;
  const wordFontMap = assignWordFontSlots(words, settings, FONT_PRESETS);

  let cachedVisibleCount = -1;
  let cachedLayout = null;
  let lastPaintedCount = -1;
  let lastPaintedSettled = false;

  const computeLayoutForCount = (visibleCount) => {
    if (visibleCount === 0) return null;
    const visibleWords = words.slice(0, visibleCount);
    const pages = paginateWords(visibleWords, settings.pageCapacity);
    const pageIndex = Math.max(0, pages.length - 1);
    const currentPageWords = pages[pageIndex] || [];
    const { chunk: slamChunk } = getSlamChunk(visibleWords, settings.slamWordsPerBeat);
    const activeWords = settings.displayMode === 'slam' ? slamChunk : currentPageWords;
    if (activeWords.length === 0) return null;

    const pageStartSec =
      settings.displayMode !== 'slam' && pageIndex > 0 ? (currentPageWords[0]?.start ?? 0) : -1;

    const nextStartById = new Map();
    for (let i = 0; i < activeWords.length - 1; i += 1) {
      nextStartById.set(activeWords[i].id, activeWords[i + 1].start);
    }

    const fontSizePx = computeStageFontSizePx({
      boxWidth: width,
      boxHeight: height,
      settings,
      fontPreset,
      currentPageWords,
      slamChunk,
      wordFontMap,
    });

    const padX = width * 0.07;
    const maxWidth = width * 0.86;
    const lines = wrapWordsIntoLines(
      measureCtx,
      activeWords,
      fontSizePx,
      maxWidth,
      settings,
      wordFontMap,
      fontPreset
    );

    const rowGapPx = (settings.displayMode === 'slam' ? 0.06 : 0.08) * fontSizePx;
    const lineStep = fontSizePx * settings.lineHeight + rowGapPx;
    const totalBlockHeight = lines.length * lineStep - rowGapPx;
    const startCenterY = (height - totalBlockHeight) / 2 + fontSizePx * settings.lineHeight * 0.5;
    const latestWordId = activeWords[activeWords.length - 1]?.id;

    return {
      padX,
      lines,
      lineStep,
      startCenterY,
      latestWordId,
      pageStartSec,
      nextStartById,
    };
  };

  return {
    render(ctx, elapsedSec) {
      const visibleCount = countVisibleWordsAtTime(words, elapsedSec);

      // Skip painting completely when no new word arrived and prior animations have settled
      if (lastPaintedCount === visibleCount && lastPaintedSettled) {
        return false;
      }

      if (visibleCount !== cachedVisibleCount) {
        cachedVisibleCount = visibleCount;
        cachedLayout = computeLayoutForCount(visibleCount);
      }

      ctx.drawImage(bgCanvas, 0, 0);

      if (!cachedLayout) {
        lastPaintedCount = visibleCount;
        lastPaintedSettled = true;
        return true;
      }

      const {
        padX,
        lines,
        lineStep,
        startCenterY,
        latestWordId,
        pageStartSec,
        nextStartById,
      } = cachedLayout;

      let allSettled = true;
      let pageOpacity = 1;
      if (pageStartSec >= 0) {
        const pageAge = Math.max(0, elapsedSec - pageStartSec);
        if (pageAge < 0.15) {
          allSettled = false;
          pageOpacity = 0.25 + 0.75 * clamp01(pageAge / 0.15);
        }
      }

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (hasShadow) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = shadowOffsetY;
        ctx.shadowBlur = scaledShadow;
      }

      for (let lIdx = 0; lIdx < lines.length; lIdx += 1) {
        const line = lines[lIdx];
        const cy = startCenterY + lIdx * lineStep;

        let lineLeftX = padX;
        if (effectiveAlign === 'center') {
          lineLeftX = (width - line.width) / 2;
        } else if (effectiveAlign === 'right') {
          lineLeftX = width - padX - line.width;
        }

        for (let wIdx = 0; wIdx < line.items.length; wIdx += 1) {
          const item = line.items[wIdx];
          const { wordObj, display, width: wordW, offsetX } = item;
          const isNewest = wordObj.id === latestWordId;
          const age = Math.max(0, elapsedSec - wordObj.start);
          if (age < animDurationSec) {
            allSettled = false;
          }

          let targetAlpha = 1;
          let fill = settings.highlightCurrentWord && isNewest ? settings.accentColor : settings.textColor;

          if (!isNewest) {
            const nextStart = nextStartById.get(wordObj.id);
            const handoffAge = typeof nextStart === 'number' ? Math.max(0, elapsedSec - nextStart) : animDurationSec;
            if (handoffAge < animDurationSec) {
              allSettled = false;
              const k = computeTransitionProgress(settings.animationMode, handoffAge);
              targetAlpha = 1 + (settledPastAlpha - 1) * k;
              if (settings.highlightCurrentWord) {
                fill = lerpRgbCss(accentRgb, textRgb, k);
              }
            } else {
              targetAlpha = settledPastAlpha;
            }
          }

          const { scale, dy, alpha, blurPx } = computeWordTransform(
            settings.animationMode,
            age,
            targetAlpha,
            scaleFactor
          );

          const cx = lineLeftX + offsetX + wordW / 2;

          ctx.save();
          ctx.font = item.fontCss;
          if ('letterSpacing' in ctx) {
            ctx.letterSpacing = item.letterSpacingCss;
          }
          ctx.translate(cx, cy + dy);
          ctx.scale(scale, scale);
          if (blurPx > 0.25 && 'filter' in ctx) {
            ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
          }
          ctx.globalAlpha = alpha * pageOpacity;
          ctx.fillStyle = fill;
          ctx.fillText(display, 0, 0);
          ctx.restore();
        }
      }

      ctx.restore();
      lastPaintedCount = visibleCount;
      lastPaintedSettled = allSettled;
      return true;
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Fast Offline MP4 Exporter (WebCodecs + mp4-muxer, 10x–30x Faster than 1x)  */
/* -------------------------------------------------------------------------- */

async function resampleToStereo48k(audioBlob) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const tempCtx = new AudioCtx();
  let decoded;
  try {
    const ab = await audioBlob.arrayBuffer();
    decoded = await tempCtx.decodeAudioData(ab.slice(0));
  } finally {
    await tempCtx.close().catch(() => {});
  }

  const targetRate = 48000;
  const targetChannels = 2;
  const totalSamples = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const offline = new OfflineAudioContext(targetChannels, totalSamples, targetRate);

  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);

  return {
    buffer: await offline.startRendering(),
    durationSec: decoded.duration,
  };
}

async function pickSupportedVideoEncoderConfig(width, height) {
  const codecs = [
    'avc1.640032', // H.264 High Profile Level 5.0 (1080p/60fps hardware ready)
    'avc1.64002A', // H.264 High Profile Level 4.2
    'avc1.640028', // H.264 High Profile Level 4.0
    'avc1.4D0032', // H.264 Main Profile Level 5.0
    'avc1.4D002A', // H.264 Main Profile Level 4.2
    'avc1.42E02A', // H.264 Baseline Level 4.2
  ];

  // Prefer the laptop's dedicated low-power fixed-function GPU encoder before software fallback
  const modes = ['prefer-hardware', 'no-preference'];

  for (const hardwareAcceleration of modes) {
    for (const codec of codecs) {
      const config = {
        codec,
        width,
        height,
        bitrate: EXPORT_BITRATE,
        framerate: EXPORT_FPS,
        latencyMode: 'quality',
        hardwareAcceleration,
      };
      try {
        const check = await window.VideoEncoder.isConfigSupported(config);
        if (check?.supported) return config;
      } catch {
        // Try next codec profile
      }
    }
  }
  return null;
}

async function exportWithWebCodecs({
  words,
  audioBlob,
  exportSettings,
  fontPreset,
  bgImg,
  width,
  height,
  tag,
  bgOverride,
  onProgress,
  abortSignal,
}) {
  const videoConfig = await pickSupportedVideoEncoderConfig(width, height);
  if (!videoConfig) {
    throw new Error('Hardware H.264 WebCodecs encoder unsupported on this device.');
  }

  let stereoAudio = null;
  let audioDurationSec = 0;
  let useAudio = false;

  if (audioBlob) {
    const resampled = await resampleToStereo48k(audioBlob);
    stereoAudio = resampled.buffer;
    audioDurationSec = resampled.durationSec;

    if (typeof window.AudioEncoder !== 'undefined') {
      const aacCheck = await window.AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        numberOfChannels: 2,
        sampleRate: 48000,
        bitrate: 128_000,
      }).catch(() => ({ supported: false }));
      useAudio = Boolean(aacCheck?.supported);
    }
  }

  const lastWordEnd = words[words.length - 1]?.end ?? words.length * 0.3;
  const totalDurationSec = Math.max(
    1.2,
    audioBlob ? Math.max(audioDurationSec, lastWordEnd + 0.5) : lastWordEnd + 0.8
  );
  const totalFrames = Math.ceil(totalDurationSec * EXPORT_FPS);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: EXPORT_FPS,
    },
    ...(useAudio
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: 2,
            sampleRate: 48000,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encodeError = null;

  const videoEncoder = new window.VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err;
    },
  });
  videoEncoder.configure(videoConfig);

  let audioEncoder = null;
  if (useAudio && stereoAudio) {
    audioEncoder = new window.AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encodeError = err;
      },
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: 128_000,
    });

    // Feed 1024-aligned planar 48kHz stereo chunks before encoding video frames
    const ch0 = stereoAudio.getChannelData(0);
    const ch1 = stereoAudio.getChannelData(1);
    const totalAudioFrames = stereoAudio.length;
    const chunkSize = 24576; // 24 * 1024 AAC frame blocks

    for (let offset = 0; offset < totalAudioFrames; offset += chunkSize) {
      if (abortSignal?.aborted) throw new Error('Export cancelled.');
      const count = Math.min(chunkSize, totalAudioFrames - offset);
      const planar = new Float32Array(count * 2);
      planar.set(ch0.subarray(offset, offset + count), 0);
      planar.set(ch1.subarray(offset, offset + count), count);

      const audioData = new window.AudioData({
        format: 'f32-planar',
        sampleRate: 48000,
        numberOfChannels: 2,
        numberOfFrames: count,
        timestamp: Math.round((offset / 48000) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
  const renderer = createCanvasFrameRenderer({
    width,
    height,
    words,
    settings: exportSettings,
    fontPreset,
    bgImg,
  });

  try {
    for (let f = 0; f < totalFrames; f += 1) {
      if (abortSignal?.aborted) {
        throw new Error('Export cancelled.');
      }
      if (encodeError) {
        throw encodeError;
      }

      // Backpressure guard keeps GPU encoder queue small and responsive
      while (videoEncoder.encodeQueueSize > 8) {
        if (abortSignal?.aborted) throw new Error('Export cancelled.');
        await new Promise((r) => setTimeout(r, 8));
      }

      const elapsedSec = f / EXPORT_FPS;
      renderer.render(ctx, elapsedSec);

      const timestamp = Math.round((f * 1_000_000) / EXPORT_FPS);
      const duration = Math.round(((f + 1) * 1_000_000) / EXPORT_FPS) - timestamp;
      const frame = new window.VideoFrame(canvas, { timestamp, duration });
      videoEncoder.encode(frame, { keyFrame: f % (EXPORT_FPS * 2) === 0 });
      frame.close();

      if (f % 12 === 0 || f === totalFrames - 1) {
        onProgress?.({
          percent: Math.min(96, Math.round(((f + 1) / totalFrames) * 96)),
          elapsedSec: Math.min(elapsedSec, totalDurationSec),
          totalDurationSec,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await videoEncoder.flush();
    if (audioEncoder) {
      await audioEncoder.flush();
    }
    if (encodeError) {
      throw encodeError;
    }

    muxer.finalize();
    onProgress?.({
      percent: 100,
      elapsedSec: totalDurationSec,
      totalDurationSec,
    });

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    return {
      blob,
      ext: 'mp4',
      filename: `sayit-${tag}-${bgOverride === 'stage' ? 'hd' : bgOverride}.mp4`,
      width,
      height,
    };
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // Ignore
    }
    try {
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // Ignore
    }
  }
}

/* -------------------------------------------------------------------------- */
/* MediaRecorder Fallback + Optional Exact Tab Capture                        */
/* -------------------------------------------------------------------------- */

function startSilentAudioKeeper(audioCtx, audioDest) {
  const osc = audioCtx.createOscillator();
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;
  osc.connect(silentGain);
  silentGain.connect(audioDest);
  osc.start();
  return () => {
    try {
      osc.stop();
      osc.disconnect();
      silentGain.disconnect();
    } catch {
      // Ignore cleanup errors
    }
  };
}

function pickMediaRecorderCodec(format = 'webm') {
  const webm = [
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  const mp4 = [
    { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
  ];
  const ordered = format === 'mp4' ? [...mp4, ...webm] : [...webm, ...mp4];
  for (const candidate of ordered) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(candidate.mime)) {
      return candidate;
    }
  }
  return { mime: '', ext: 'webm' };
}

async function exportWithMediaRecorderFallback({
  words,
  audioBlob,
  exportSettings,
  fontPreset,
  bgImg,
  width,
  height,
  tag,
  bgOverride,
  onProgress,
  abortSignal,
}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }
  const audioDest = audioCtx.createMediaStreamDestination();
  const stopAudioKeeper = startSilentAudioKeeper(audioCtx, audioDest);

  let decodedAudio = null;
  let audioSource = null;
  if (audioBlob) {
    const ab = await audioBlob.arrayBuffer();
    decodedAudio = await audioCtx.decodeAudioData(ab.slice(0));
  }

  const lastWordEnd = words[words.length - 1]?.end ?? words.length * 0.3;
  const totalDurationSec = Math.max(
    1.2,
    decodedAudio ? Math.max(decodedAudio.duration, lastWordEnd + 0.5) : lastWordEnd + 0.8
  );

  const canvasStream = canvas.captureStream(EXPORT_FPS);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ]);

  const chosen = pickMediaRecorderCodec('mp4');
  let recorder;
  try {
    recorder = chosen.mime
      ? new MediaRecorder(combinedStream, { mimeType: chosen.mime, videoBitsPerSecond: 10_000_000 })
      : new MediaRecorder(combinedStream, { videoBitsPerSecond: 10_000_000 });
  } catch {
    recorder = new MediaRecorder(combinedStream);
  }
  const ext = chosen.ext || (recorder.mimeType?.includes('mp4') ? 'mp4' : 'webm');

  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  let rafId = null;
  let aborted = false;

  const stopPromise = new Promise((resolve, reject) => {
    recorder.onstop = () => {
      if (aborted) {
        reject(new Error('Export cancelled.'));
        return;
      }
      const blob = new Blob(chunks, { type: chosen.mime || recorder.mimeType || 'video/webm' });
      resolve({
        blob,
        ext,
        filename: `sayit-${tag}-${bgOverride === 'stage' ? 'hd' : bgOverride}.${ext}`,
        width,
        height,
      });
    };
    recorder.onerror = (e) => reject(new Error(e?.error?.message || 'Video encoding failed.'));
  });

  const renderer = createCanvasFrameRenderer({
    width,
    height,
    words,
    settings: exportSettings,
    fontPreset,
    bgImg,
  });
  renderer.render(ctx, 0);

  const onAbort = () => {
    aborted = true;
    if (rafId) cancelAnimationFrame(rafId);
    try {
      audioSource?.stop();
    } catch {
      // Ignore
    }
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  };
  abortSignal?.addEventListener('abort', onAbort, { once: true });

  recorder.start(250);
  const audioStartCtxTime = audioCtx.currentTime;
  if (decodedAudio) {
    audioSource = audioCtx.createBufferSource();
    audioSource.buffer = decodedAudio;
    audioSource.connect(audioDest);
    audioSource.start(audioStartCtxTime);
  }

  const step = () => {
    if (aborted || recorder.state === 'inactive') return;
    const elapsedSec = Math.max(0, audioCtx.currentTime - audioStartCtxTime);
    renderer.render(ctx, Math.min(elapsedSec, totalDurationSec));

    const pct = Math.min(99, Math.round((elapsedSec / totalDurationSec) * 100));
    onProgress?.({
      percent: pct,
      elapsedSec: Math.min(elapsedSec, totalDurationSec),
      totalDurationSec,
    });

    if (elapsedSec < totalDurationSec) {
      rafId = requestAnimationFrame(step);
    } else {
      onProgress?.({ percent: 100, elapsedSec: totalDurationSec, totalDurationSec });
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    }
  };

  rafId = requestAnimationFrame(step);

  try {
    return await stopPromise;
  } finally {
    abortSignal?.removeEventListener('abort', onAbort);
    if (rafId) cancelAnimationFrame(rafId);
    try {
      audioSource?.stop();
    } catch {
      // Ignore
    }
    stopAudioKeeper();
    combinedStream.getTracks().forEach((t) => t.stop());
    audioCtx.close().catch(() => {});
  }
}

/**
 * Primary Instant Offline HD MP4 Export:
 * Uses WebCodecs hardware VideoEncoder + AudioEncoder + mp4-muxer (10x–30x faster than real time).
 * Falls back cleanly to MediaRecorder only if WebCodecs H.264 is unsupported.
 */
export async function exportStudioVideo({
  words,
  audioBlob = null,
  settings,
  bgImageUrl = '',
  aspectOption = 'auto',
  bgOverride = 'stage',
  onProgress,
  abortSignal,
}) {
  if (!words || words.length === 0) {
    throw new Error('No words to export. Record, upload, or load sample first.');
  }

  const exportSettings = applyBgOverride(settings, bgOverride);
  const fontPreset = FONT_PRESETS.find((f) => f.id === exportSettings.fontId) || FONT_PRESETS[0];

  if (document.fonts?.load) {
    const activeIds = [exportSettings.fontId, ...(exportSettings.specialFontIds || [])];
    await Promise.all(
      activeIds.map((id) => {
        const p = FONT_PRESETS.find((f) => f.id === id);
        if (!p) return Promise.resolve();
        const w = p.weights.includes(exportSettings.fontWeight)
          ? exportSettings.fontWeight
          : p.defaultWeight;
        const prefix = exportSettings.italic && p.supportsItalic ? 'italic ' : '';
        return document.fonts.load(`${prefix}${w} 64px "${p.family}"`).catch(() => {});
      })
    );
  }
  await document.fonts.ready;

  const bgImg = exportSettings.bgMode === 'image' && bgImageUrl
    ? await loadExportImage(bgImageUrl)
    : null;

  const { width, height, tag } = resolveExportDimensions(aspectOption, exportSettings.aspectFrame);

  if (supportsFastWebCodecs()) {
    try {
      return await exportWithWebCodecs({
        words,
        audioBlob,
        exportSettings,
        fontPreset,
        bgImg,
        width,
        height,
        tag,
        bgOverride,
        onProgress,
        abortSignal,
      });
    } catch (wcErr) {
      if (wcErr?.message === 'Export cancelled.') throw wcErr;
      console.warn('[SayIt Fast Export] Falling back to MediaRecorder:', wcErr);
    }
  }

  return exportWithMediaRecorderFallback({
    words,
    audioBlob,
    exportSettings,
    fontPreset,
    bgImg,
    width,
    height,
    tag,
    bgOverride,
    onProgress,
    abortSignal,
  });
}

export async function captureExactScreenStage({
  words,
  audioBlob = null,
  stageElement = null,
  format = 'webm',
  bgOverride = 'stage',
  onBeforeCaptureStart,
  onTickElapsed,
  onProgress,
  abortSignal,
}) {
  if (!words || words.length === 0) {
    throw new Error('No words to capture. Record, upload, or load sample first.');
  }
  if (!supportsExactScreenCapture()) {
    throw new Error('Screen capture unavailable in this browser.');
  }

  let displayStream;
  try {
    displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'browser', frameRate: { ideal: 60, max: 60 } },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
    });
  } catch (err) {
    if (err?.name === 'NotAllowedError') {
      throw new Error('Tab share prompt cancelled.');
    }
    throw err;
  }

  const videoTrack = displayStream.getVideoTracks()[0];
  if (!videoTrack) {
    displayStream.getTracks().forEach((t) => t.stop());
    throw new Error('No video track granted for capture.');
  }

  if (
    stageElement &&
    typeof window !== 'undefined' &&
    typeof window.CropTarget !== 'undefined' &&
    typeof window.CropTarget.fromElement === 'function'
  ) {
    try {
      const target = await window.CropTarget.fromElement(stageElement);
      if (typeof videoTrack.cropTo === 'function') {
        await videoTrack.cropTo(target);
      }
    } catch {
      // Optional region crop
    }
  }

  onBeforeCaptureStart?.();
  await new Promise((r) => setTimeout(r, 380));

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }
  const audioDest = audioCtx.createMediaStreamDestination();
  const stopAudioKeeper = startSilentAudioKeeper(audioCtx, audioDest);

  let decodedAudio = null;
  let audioSource = null;
  if (audioBlob) {
    const ab = await audioBlob.arrayBuffer();
    decodedAudio = await audioCtx.decodeAudioData(ab.slice(0));
  }

  const lastWordEnd = words[words.length - 1]?.end ?? words.length * 0.3;
  const totalDurationSec = Math.max(
    1.2,
    decodedAudio ? Math.max(decodedAudio.duration, lastWordEnd + 0.5) : lastWordEnd + 0.8
  );

  const combinedStream = new MediaStream([
    videoTrack,
    ...audioDest.stream.getAudioTracks(),
  ]);

  const chosen = pickMediaRecorderCodec(format);
  let recorder;
  try {
    recorder = chosen.mime
      ? new MediaRecorder(combinedStream, { mimeType: chosen.mime, videoBitsPerSecond: 14_000_000 })
      : new MediaRecorder(combinedStream, { videoBitsPerSecond: 14_000_000 });
  } catch {
    recorder = new MediaRecorder(combinedStream);
  }
  const ext = chosen.ext || (recorder.mimeType?.includes('mp4') ? 'mp4' : 'webm');

  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  let aborted = false;
  let rafId = null;

  const stopPromise = new Promise((resolve, reject) => {
    recorder.onstop = () => {
      if (aborted) {
        reject(new Error('Export cancelled.'));
        return;
      }
      const blob = new Blob(chunks, { type: chosen.mime || recorder.mimeType || 'video/webm' });
      resolve({
        blob,
        ext,
        filename: `sayit-exact-${bgOverride === 'stage' ? 'screen' : bgOverride}.${ext}`,
      });
    };
    recorder.onerror = (e) => reject(new Error(e?.error?.message || 'Screen recording failed.'));
  });

  const finishCapture = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    try {
      audioSource?.stop();
    } catch {
      // Ignore
    }
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  const onAbort = () => {
    aborted = true;
    finishCapture();
  };
  abortSignal?.addEventListener('abort', onAbort, { once: true });

  videoTrack.onended = () => {
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  onTickElapsed?.(0);
  recorder.start(250);

  const audioStartCtxTime = audioCtx.currentTime;
  if (decodedAudio) {
    audioSource = audioCtx.createBufferSource();
    audioSource.buffer = decodedAudio;
    audioSource.connect(audioDest);
    audioSource.connect(audioCtx.destination);
    audioSource.start(audioStartCtxTime);
  }

  const loop = () => {
    if (aborted || recorder.state === 'inactive') return;
    const elapsedSec = Math.max(0, audioCtx.currentTime - audioStartCtxTime);
    onTickElapsed?.(Math.min(elapsedSec, totalDurationSec));
    onProgress?.({
      percent: Math.min(99, Math.round((elapsedSec / totalDurationSec) * 100)),
      elapsedSec: Math.min(elapsedSec, totalDurationSec),
      totalDurationSec,
    });

    if (elapsedSec < totalDurationSec) {
      rafId = requestAnimationFrame(loop);
    } else {
      onProgress?.({ percent: 100, elapsedSec: totalDurationSec, totalDurationSec });
      finishCapture();
    }
  };

  rafId = requestAnimationFrame(loop);

  try {
    return await stopPromise;
  } finally {
    abortSignal?.removeEventListener('abort', onAbort);
    if (rafId) cancelAnimationFrame(rafId);
    try {
      audioSource?.stop();
    } catch {
      // Ignore
    }
    stopAudioKeeper();
    displayStream.getTracks().forEach((t) => t.stop());
    audioCtx.close().catch(() => {});
  }
}
