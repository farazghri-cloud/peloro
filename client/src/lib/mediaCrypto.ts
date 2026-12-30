import { api } from './api';

export interface MediaE2EInfo {
  alg: 'AES-GCM-256';
  key: string; // base64url 32-byte key
  iv: string; // base64url 12-byte IV
  mime: string;
}

export const MEDIA_CACHE_NAME = 'peloro-media-cache-v1';
const DOWNLOADED_INDEX_KEY = 'peloro_downloaded_media_v1';

// Shared in-memory Object URL cache (keyed by server URL)
export const memoryBlobCache = new Map<string, { url: string; blob: Blob }>();

function loadDownloadedIndex(): Set<string> {
  try {
    const raw = localStorage.getItem(DOWNLOADED_INDEX_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

const downloadedIndex = loadDownloadedIndex();

export function markUrlDownloaded(src: string) {
  if (!src) return;
  if (!downloadedIndex.has(src)) {
    downloadedIndex.add(src);
    try {
      const list = Array.from(downloadedIndex).slice(-600);
      localStorage.setItem(DOWNLOADED_INDEX_KEY, JSON.stringify(list));
    } catch {
      // ignore quota errors
    }
  }
}

export function isUrlDownloaded(src: string): boolean {
  return Boolean(src && (memoryBlobCache.has(src) || downloadedIndex.has(src)));
}

export async function storeInPersistentCache(src: string, blob: Blob) {
  markUrlDownloaded(src);
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const resp = new Response(blob, {
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
    });
    await cache.put(src, resp);
  } catch {
    // ignore quota errors
  }
}

export async function readFromPersistentCache(src: string): Promise<{ url: string; blob: Blob } | null> {
  if (!src) return null;
  const mem = memoryBlobCache.get(src);
  if (mem) return mem;
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const match = await cache.match(src);
    if (!match) return null;
    const blob = await match.blob();
    const url = URL.createObjectURL(blob);
    const entry = { url, blob };
    memoryBlobCache.set(src, entry);
    return entry;
  } catch {
    return null;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = b64url.length % 4 === 0 ? '' : '='.repeat(4 - (b64url.length % 4));
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isWebCryptoAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crypto && window.crypto.subtle);
}

/**
 * Encrypts a media Blob/File in-browser with a fresh random AES-256-GCM key + 96-bit IV.
 * Server disk receives ONLY opaque `.enc` ciphertext bytes.
 */
export async function encryptMediaBlob(
  file: File | Blob,
  fallbackMime = 'application/octet-stream'
): Promise<{ encryptedBlob: Blob; e2e: MediaE2EInfo }> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = await file.arrayBuffer();
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  const rawKey = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  const mime = file.type || fallbackMime;

  return {
    encryptedBlob: new Blob([ciphertext], { type: 'application/octet-stream' }),
    e2e: {
      alg: 'AES-GCM-256',
      key: bytesToBase64Url(rawKey),
      iv: bytesToBase64Url(iv),
      mime,
    },
  };
}

/**
 * Decrypts an AES-256-GCM encrypted Blob back into its original media Blob.
 */
export async function decryptMediaBlob(encryptedBlob: Blob, e2e: MediaE2EInfo): Promise<Blob> {
  const rawKey = base64UrlToBytes(e2e.key);
  const iv = base64UrlToBytes(e2e.iv);
  const cryptoKey = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['decrypt']);
  const ciphertext = await encryptedBlob.arrayBuffer();
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, cryptoKey, ciphertext);
  return new Blob([plaintext], { type: e2e.mime || 'application/octet-stream' });
}

/**
 * Encrypts chat media client-side (when WebCrypto is available over HTTPS/localhost),
 * uploads opaque `.enc` ciphertext to the server, and caches the plaintext blob locally
 * on the sender's device so it renders immediately.
 */
export async function uploadEncryptedMedia(
  file: File | Blob,
  originalName?: string,
  options?: { skipLocalCache?: boolean }
): Promise<{ url: string; name: string; size: number; mime: string; e2e?: MediaE2EInfo }> {
  const finalName = originalName || (file instanceof File ? file.name : 'media.bin');
  const realMime = file.type || 'application/octet-stream';

  if (!isWebCryptoAvailable()) {
    const up = await api.upload(file, finalName);
    return { url: up.url, name: up.name || finalName, size: file.size, mime: realMime };
  }

  const { encryptedBlob, e2e } = await encryptMediaBlob(file, realMime);
  // Upload with anonymous `.enc` filename — server never sees original file type or bytes
  const up = await api.upload(encryptedBlob, 'media.enc');

  if (!options?.skipLocalCache) {
    const localBlob = file.type ? file : new Blob([file], { type: realMime });
    const objUrl = URL.createObjectURL(localBlob);
    memoryBlobCache.set(up.url, { url: objUrl, blob: localBlob });
    await storeInPersistentCache(up.url, localBlob);
  }

  return {
    url: up.url,
    name: finalName,
    size: file.size,
    mime: realMime,
    e2e,
  };
}

/**
 * Fetches & decrypts a media URL (with persistent CacheStorage caching).
 * Used for voice notes, video notes, audio files, and auto-loaded media.
 */
export async function fetchAndDecryptMedia(
  src: string,
  e2e?: MediaE2EInfo,
  options?: { skipCache?: boolean }
): Promise<{ url: string; blob: Blob }> {
  if (!options?.skipCache) {
    const cached = await readFromPersistentCache(src);
    if (cached) return cached;
  }

  const res = await fetch(src);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rawBlob = await res.blob();
  const finalBlob = e2e && isWebCryptoAvailable() ? await decryptMediaBlob(rawBlob, e2e) : rawBlob;
  const objUrl = URL.createObjectURL(finalBlob);

  if (!options?.skipCache) {
    memoryBlobCache.set(src, { url: objUrl, blob: finalBlob });
    await storeInPersistentCache(src, finalBlob);
  }

  return { url: objUrl, blob: finalBlob };
}
