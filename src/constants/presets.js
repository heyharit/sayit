export const FONT_PRESETS = [
  {
    id: 'instrument-serif',
    name: 'Instrument Serif',
    family: 'Instrument Serif',
    category: 'Editorial Serif',
    weights: [400],
    defaultWeight: 400,
    supportsItalic: true,
    defaultTracking: '-0.02em',
  },
  {
    id: 'eb-garamond',
    name: 'EB Garamond',
    family: 'EB Garamond',
    category: 'Book / Philosophy',
    weights: [500, 700],
    defaultWeight: 500,
    supportsItalic: true,
    defaultTracking: '-0.015em',
  },
  {
    id: 'cormorant-garamond',
    name: 'Cormorant Garamond',
    family: 'Cormorant Garamond',
    category: 'Luxury Serif',
    weights: [500, 700],
    defaultWeight: 700,
    supportsItalic: true,
    defaultTracking: '-0.02em',
  },
  {
    id: 'playfair-display',
    name: 'Playfair Display',
    family: 'Playfair Display',
    category: 'Classic Serif',
    weights: [600, 800],
    defaultWeight: 800,
    supportsItalic: true,
    defaultTracking: '-0.025em',
  },
  {
    id: 'marcellus',
    name: 'Marcellus',
    family: 'Marcellus',
    category: 'Roman Serif',
    weights: [400],
    defaultWeight: 400,
    supportsItalic: false,
    defaultTracking: '-0.01em',
  },
  {
    id: 'cinzel-decorative',
    name: 'Cinzel Decorative',
    family: 'Cinzel Decorative',
    category: 'Ornate Display',
    weights: [400, 700, 900],
    defaultWeight: 700,
    supportsItalic: false,
    defaultTracking: '0.02em',
  },
  {
    id: 'londrina-solid',
    name: 'Londrina Solid',
    family: 'Londrina Solid',
    category: 'Street Poster',
    weights: [100, 300, 400, 900],
    defaultWeight: 400,
    supportsItalic: false,
    defaultTracking: '0.01em',
  },
  {
    id: 'anton',
    name: 'Anton',
    family: 'Anton',
    category: 'Heavy Poster',
    weights: [400],
    defaultWeight: 400,
    supportsItalic: false,
    defaultTracking: '0.01em',
  },
  {
    id: 'bebas-neue',
    name: 'Bebas Neue',
    family: 'Bebas Neue',
    category: 'Tall Display',
    weights: [400],
    defaultWeight: 400,
    supportsItalic: false,
    defaultTracking: '0.02em',
  },
  {
    id: 'syne',
    name: 'Syne',
    family: 'Syne',
    category: 'Kinetic Bold',
    weights: [700, 800],
    defaultWeight: 800,
    supportsItalic: false,
    defaultTracking: '-0.03em',
  },
  {
    id: 'archivo-black',
    name: 'Archivo Black',
    family: 'Archivo Black',
    category: 'Ultra Geometric',
    weights: [400],
    defaultWeight: 400,
    supportsItalic: false,
    defaultTracking: '-0.03em',
  },
  {
    id: 'oswald',
    name: 'Oswald',
    family: 'Oswald',
    category: 'Condensed Headline',
    weights: [500, 700],
    defaultWeight: 700,
    supportsItalic: false,
    defaultTracking: '-0.01em',
  },
  {
    id: 'plus-jakarta',
    name: 'Plus Jakarta Sans',
    family: 'Plus Jakarta Sans',
    category: 'Clean Studio',
    weights: [500, 700, 800],
    defaultWeight: 800,
    supportsItalic: false,
    defaultTracking: '-0.03em',
  },
  {
    id: 'inter',
    name: 'Inter',
    family: 'Inter',
    category: 'Swiss Minimal',
    weights: [400, 600, 800, 900],
    defaultWeight: 800,
    supportsItalic: false,
    defaultTracking: '-0.035em',
  },
  {
    id: 'space-grotesk',
    name: 'Space Grotesk',
    family: 'Space Grotesk',
    category: 'Modern Grotesk',
    weights: [500, 700],
    defaultWeight: 700,
    supportsItalic: false,
    defaultTracking: '-0.03em',
  },
  {
    id: 'jetbrains-mono',
    name: 'JetBrains Mono',
    family: 'JetBrains Mono',
    category: 'Precision Mono',
    weights: [500, 700, 800],
    defaultWeight: 700,
    supportsItalic: false,
    defaultTracking: '-0.02em',
  },
  {
    id: 'share-tech-mono',
    name: 'Share Tech Mono',
    family: 'Share Tech Mono',
    category: 'Cyber Terminal',
    weights: [400],
    defaultWeight: 400,
    supportsItalic: false,
    defaultTracking: '0em',
  },
  {
    id: 'caveat',
    name: 'Caveat',
    family: 'Caveat',
    category: 'Handwritten',
    weights: [600, 700],
    defaultWeight: 700,
    supportsItalic: false,
    defaultTracking: '0em',
  },
  {
    id: 'permanent-marker',
    name: 'Permanent Marker',
    family: 'Permanent Marker',
    category: 'Brush Marker',
    weights: [400],
    defaultWeight: 400,
    supportsItalic: false,
    defaultTracking: '0.01em',
  },
];

export const COLOR_THEMES = [
  { id: 'pitch-obsidian', name: 'Pitch Black', bgColor: '#000000', textColor: '#FFFFFF', accentColor: '#FF3B30' },
  { id: 'parchment-ink', name: 'Epub Parchment', bgColor: '#F2EDE2', textColor: '#141413', accentColor: '#9B2C2C' },
  { id: 'amoled-cyan', name: 'Ataraxia Cyber', bgColor: '#050608', textColor: '#E5E7EB', accentColor: '#00FFE7' },
  { id: 'pure-paper', name: 'White Paper', bgColor: '#FFFFFF', textColor: '#09090B', accentColor: '#2563EB' },
  { id: 'klein-poster', name: 'Klein Poster', bgColor: '#002FA7', textColor: '#FFFFFF', accentColor: '#FFE600' },
  { id: 'blood-noir', name: 'Crimson Noir', bgColor: '#1E0407', textColor: '#FCE8E8', accentColor: '#FF5C77' },
  { id: 'amber-terminal', name: 'Amber CRT', bgColor: '#090703', textColor: '#FFB000', accentColor: '#FFF3C4' },
  { id: 'forest-cream', name: 'Forest Archive', bgColor: '#0D211B', textColor: '#ECE7DC', accentColor: '#34D399' },
  { id: 'chroma-green', name: 'Chroma Green', bgColor: '#00FF00', textColor: '#FFFFFF', accentColor: '#FFE600', bgGrain: false, textShadow: 0, pastWordOpacity: 1 },
  { id: 'chroma-blue', name: 'Chroma Blue', bgColor: '#0000FF', textColor: '#FFFFFF', accentColor: '#FFE600', bgGrain: false, textShadow: 0, pastWordOpacity: 1 },
  { id: 'espresso-gold', name: 'Espresso Gold', bgColor: '#120C08', textColor: '#F5EAD8', accentColor: '#F59E0B' },
  { id: 'tokyo-rose', name: 'Tokyo Rose', bgColor: '#0E0712', textColor: '#FDE8F3', accentColor: '#FF2E93' },
  { id: 'acid-obsidian', name: 'Acid Obsidian', bgColor: '#060806', textColor: '#F3F4F6', accentColor: '#BEFF00' },
  { id: 'terracotta-cream', name: 'Terracotta Print', bgColor: '#B8432E', textColor: '#FFF7ED', accentColor: '#FFE066' },
  { id: 'midnight-lavender', name: 'Velvet Violet', bgColor: '#110D24', textColor: '#EFEAFE', accentColor: '#C084FC' },
  { id: 'kodak-sunset', name: 'Kodak Sunset', bgColor: '#1A0B0E', textColor: '#FFE4C4', accentColor: '#FF6B35' },
  { id: 'vermilion-bone', name: 'Swiss Vermilion', bgColor: '#EAE4D7', textColor: '#141413', accentColor: '#E12D1B' },
  { id: 'electric-violet', name: 'Hyper Cobalt', bgColor: '#071238', textColor: '#FFFFFF', accentColor: '#38BDF8' },
  { id: 'sage-charcoal', name: 'Sage Studio', bgColor: '#141917', textColor: '#DCE8DF', accentColor: '#86EFAC' },
  { id: 'cherry-soda', name: 'Cherry Velvet', bgColor: '#3B0712', textColor: '#FFF1F2', accentColor: '#FDA4AF' },
  { id: 'ice-titanium', name: 'Cold Titanium', bgColor: '#0B0F14', textColor: '#E2E8F0', accentColor: '#22D3EE' },
  { id: 'solar-ink', name: 'Solar Poster', bgColor: '#FFD60A', textColor: '#0A0A0A', accentColor: '#D90429' },
];

export const ANIMATION_MODES = [
  { id: 'pop', name: 'Punch Pop', description: 'Crisp kinetic scale spring as each word lands' },
  { id: 'snap', name: 'Instant Snap', description: 'Zero-blur hard frame pop for fast reels' },
  { id: 'blur', name: 'Cinema Blur', description: 'Blurred atmospheric fade into focus' },
  { id: 'slide', name: 'Editorial Rise', description: 'Smooth upward reveal word by word' },
];

export const DEFAULT_SETTINGS = {
  // Typography (Primary + up to 2 Special Accent Fonts)
  fontId: 'instrument-serif',
  specialFontIds: [],
  specialFontMode: 'smart', // 'smart' | 'random' | 'manual'
  specialFontFrequency: 0.28, // 0.1 to 0.5
  fontWeight: 400,
  italic: false,
  textCase: 'as-spoken', // 'as-spoken' | 'uppercase' | 'lowercase'
  textAlign: 'left', // 'left' | 'center' | 'right'
  letterSpacing: -0.02, // em
  lineHeight: 1.04,
  wordGap: 0.26, // em
  textShadow: 18, // 0 to 60 px softness

  // Colors & Background
  textColor: '#FFFFFF',
  accentColor: '#FF3B30',
  highlightCurrentWord: true,
  pastWordOpacity: 0.82, // 0.25 to 1.0
  bgMode: 'solid', // 'solid' | 'image'
  bgColor: '#000000',
  bgImageFit: 'cover', // 'cover' | 'contain'
  bgImageDim: 0.45, // 0 to 0.9
  bgImageBlur: 0, // 0 to 24 px
  bgGrain: true,

  // Layout & Kinetic Behavior
  displayMode: 'page', // 'page' | 'slam'
  pageCapacity: 24, // max words per full screen before turning to a clean page
  pageScale: 1.0, // 0.65 to 1.45 multiplier
  slamWordsPerBeat: 1, // 1, 2, or 3 words in Center Slam mode
  animationMode: 'pop', // 'pop' | 'snap' | 'blur' | 'slide'
  aspectFrame: 'full', // 'full' | '9:16' | '16:9'
  showSafeZone: false, // preview-only Reels/TikTok/Shorts 9:16 safe-zone guide
  autoHideHud: true,

  // Export Preferences (shared between Studio modal & bottom dock)
  exportAspect: 'auto', // 'auto' | '9:16' | '16:9' | '1:1'
  exportBgOverride: 'stage', // 'stage' | 'black' | 'chroma-green' | 'chroma-blue'

  // Speech & Accuracy
  liveEngine: 'browser', // 'browser' (Fast & Free Forever) | 'deepgram' (Fast PCM)
  studioEngine: 'local', // 'local' (Free Forever Whisper) | 'deepgram' | 'groq'
  groqModel: 'whisper-large-v3', // 'whisper-large-v3' | 'whisper-large-v3-turbo'
  language: 'en',
  customVocabulary: 'Meditations, epub, 128 GB, 127 GB, Marcus Aurelius, Ataraxia',
  deepgramApiKey: import.meta.env.VITE_DEEPGRAM_API_KEY || '',
  groqApiKey: import.meta.env.VITE_GROQ_API_KEY || '',
};

const SAMPLE_TEXT =
  'Alright, while in train I was reading Meditations, well now it was by mistake cause I unknowingly opened an epub file to see whats inside as I was cleaning the phone as it was showing 127 GB filled out of 128 GB and your phone performance is declining, not to mention my life too, so opening I saw it was Meditations and I came across this word...';

export const SAMPLE_MONOLOGUE_WORDS = SAMPLE_TEXT.split(/\s+/).map((word, index) => {
  const start = Number((index * 0.28).toFixed(2));
  const pauseExtra = word.endsWith(',') ? 0.14 : word.endsWith('...') ? 0.4 : 0;
  return {
    id: `sample_${index}`,
    text: word,
    start,
    end: Number((start + 0.25 + pauseExtra).toFixed(2)),
    isFinal: true,
  };
});
