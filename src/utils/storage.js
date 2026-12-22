const SETTINGS_STORAGE_KEY = 'sayit_studio_settings_v1';
const DB_NAME = 'sayit_studio_assets';
const DB_VERSION = 2;
const STORE_NAME = 'backgrounds';
const STUDIO_TAKE_STORE = 'studio_takes';
const BG_IMAGE_KEY = 'custom_bg_image';
const LATEST_TAKE_KEY = 'latest_studio_take';

export function loadSettings(defaultSettings) {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaultSettings;
    const parsed = JSON.parse(raw);
    const merged = { ...defaultSettings, ...parsed };
    if (!merged.deepgramApiKey && defaultSettings.deepgramApiKey) {
      merged.deepgramApiKey = defaultSettings.deepgramApiKey;
    }
    if (!merged.groqApiKey && defaultSettings.groqApiKey) {
      merged.groqApiKey = defaultSettings.groqApiKey;
    }
    return merged;
  } catch {
    return defaultSettings;
  }
}

export function saveSettings(settings) {
  try {
    // Strip transient blob URLs if any before serializing
    const clean = { ...settings };
    delete clean.bgImageUrlRuntime;
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(clean));
  } catch (err) {
    console.warn('[SayIt Storage] Could not persist settings:', err);
  }
}

function openAssetDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(STUDIO_TAKE_STORE)) {
        db.createObjectStore(STUDIO_TAKE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveStudioTake({ words, audioBlob, audioDuration, fileName = '', isSample = false }) {
  try {
    const db = await openAssetDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STUDIO_TAKE_STORE, 'readwrite');
      tx.objectStore(STUDIO_TAKE_STORE).put(
        {
          version: 1,
          words: Array.isArray(words) ? words : [],
          audioBlob: audioBlob || null,
          audioDuration: Number(audioDuration) || 0,
          fileName: String(fileName || ''),
          isSample: Boolean(isSample),
          updatedAt: Date.now(),
        },
        LATEST_TAKE_KEY
      );
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[SayIt Storage] Could not persist Studio Take:', err);
    return false;
  }
}

export async function loadStudioTake() {
  try {
    const db = await openAssetDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STUDIO_TAKE_STORE, 'readonly');
      const req = tx.objectStore(STUDIO_TAKE_STORE).get(LATEST_TAKE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearStudioTake() {
  try {
    const db = await openAssetDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STUDIO_TAKE_STORE, 'readwrite');
      tx.objectStore(STUDIO_TAKE_STORE).delete(LATEST_TAKE_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    return false;
  }
}

export async function saveBgImageDataUrl(dataUrl) {
  const db = await openAssetDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(dataUrl, BG_IMAGE_KEY);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadBgImageDataUrl() {
  try {
    const db = await openAssetDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(BG_IMAGE_KEY);
      req.onsuccess = () => resolve(req.result || '');
      req.onerror = () => reject(req.error);
    });
  } catch {
    return '';
  }
}

export async function clearBgImageDataUrl() {
  try {
    const db = await openAssetDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(BG_IMAGE_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    return false;
  }
}

const TRANSFORMERS_CACHE_NAME = 'transformers-cache';

export async function getModelCacheStats() {
  try {
    if (typeof caches === 'undefined') {
      return { files: 0, totalMb: 0 };
    }
    const exists = await caches.has(TRANSFORMERS_CACHE_NAME);
    if (!exists) return { files: 0, totalMb: 0 };

    const cache = await caches.open(TRANSFORMERS_CACHE_NAME);
    const keys = await cache.keys();
    let totalBytes = 0;

    for (const req of keys) {
      const res = await cache.match(req);
      const len = Number(res?.headers?.get('content-length') || 0);
      if (Number.isFinite(len) && len > 0) {
        totalBytes += len;
      }
    }

    return {
      files: keys.length,
      totalMb: Number((totalBytes / (1024 * 1024)).toFixed(1)),
    };
  } catch {
    return { files: 0, totalMb: 0 };
  }
}

export async function clearModelCache() {
  try {
    if (typeof caches === 'undefined') return false;
    return await caches.delete(TRANSFORMERS_CACHE_NAME);
  } catch {
    return false;
  }
}
