import { GoogleAuth } from 'google-auth-library';
import type { CanvasBoardState } from '../shared/schema';

const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] });

async function storageRequest(url: URL, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  const token = await auth.getAccessToken();
  if (!token) throw new Error('Cloud Storage credentials unavailable');
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(url, { ...options, headers, signal: options.signal ?? AbortSignal.timeout(12_000) });
}

/** The public demo route may read only this fixed private object. */
export async function demoObject(bucket: string, method: 'GET' | 'HEAD', signal: AbortSignal, range?: string) {
  const url = new URL(`https://storage.googleapis.com/${encodeURIComponent(bucket)}/demo/print-sale-v2.mp4`);
  // Limit the time to first headers while allowing slow clients to stream the entire film.
  const headerTimeout = new AbortController();
  const timer = setTimeout(() => headerTimeout.abort(), 12_000);
  try {
    return await storageRequest(url, { method, headers: { 'Accept-Encoding': 'identity', ...(range ? { Range: range } : {}) },
      signal: AbortSignal.any([signal, headerTimeout.signal]) });
  } finally { clearTimeout(timer); }
}

function objectName(slug: string) { return `boards/${slug}.json`; }

/** Returns false when another writer has already claimed the object. */
export async function insertCloudSnapshot(bucket: string, board: CanvasBoardState & { slug: string }): Promise<boolean> {
  const url = new URL(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o`);
  url.searchParams.set('uploadType', 'media');
  url.searchParams.set('name', objectName(board.slug));
  url.searchParams.set('ifGenerationMatch', '0');
  const response = await storageRequest(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(board),
  });
  await response.body?.cancel();
  if (response.status === 412) return false;
  if (!response.ok) throw new Error(`Cloud Storage could not save the snapshot (HTTP ${response.status})`);
  return true;
}

export async function getCloudSnapshot(bucket: string, slug: string): Promise<CanvasBoardState | null> {
  const object = encodeURIComponent(objectName(slug));
  const url = new URL(`https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${object}`);
  url.searchParams.set('alt', 'media');
  const response = await storageRequest(url);
  if (response.status === 404) {
    // A missing bucket is a deployment error, not a missing share.
    const message = await response.text();
    if (/bucket (?:does not exist|was not found)/i.test(message)) throw new Error('Snapshot bucket unavailable');
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Cloud Storage could not load the snapshot (HTTP ${response.status})`);
  }
  const saved = await response.json() as CanvasBoardState;
  if (saved.slug !== slug || saved.mode !== 'frozen' || !Array.isArray(saved.cards)) throw new Error('Snapshot contents are invalid');
  return saved;
}
