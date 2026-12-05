import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import type { Request, Response } from 'express';
import { demoObject } from './cloudStore';

const localFilm = path.resolve('SpeakCanvas-Demo.mp4');

function singleRange(header: string, size: number): [number, number] | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || !(match[1] || match[2]) || size <= 0) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (!Number.isSafeInteger(start) || start < 0 || start >= size || end < start) return;
  return [start, end];
}

export async function serveDemoFilm(req: Request, res: Response): Promise<void> {
  const bucket = process.env.SPEAKCANVAS_SNAPSHOT_BUCKET?.trim();
  if (!bucket) { res.sendFile(localFilm); return; }
  const controller = new AbortController();
  const abort = () => controller.abort();
  req.once('aborted', abort);
  res.once('close', abort);
  try {
    let range = req.header('Range');
    if (range || req.method === 'HEAD') {
      const metadata = await demoObject(bucket, 'HEAD', controller.signal);
      if (metadata.status === 404) { res.sendFile(localFilm); return; }
      if (!metadata.ok) throw new Error('Video metadata unavailable');
      const rawSize = metadata.headers.get('content-length');
      const size = Number(rawSize);
      if (rawSize === null || !Number.isSafeInteger(size) || size < 0) throw new Error('Video size unavailable');
      const condition = req.header('If-Range');
      if (condition && condition !== metadata.headers.get('etag') && condition !== metadata.headers.get('last-modified')) range = undefined;
      const bounds = range ? singleRange(range, size) : undefined;
      if (range && !bounds) { res.status(416).set({ 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': '0' }).end(); return; }
      if (bounds) range = `bytes=${bounds[0]}-${bounds[1]}`;
      if (req.method === 'HEAD') {
        res.status(bounds ? 206 : 200).set({ 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(bounds ? bounds[1] - bounds[0] + 1 : size) });
        if (bounds) res.set('Content-Range', `bytes ${bounds[0]}-${bounds[1]}/${size}`);
        for (const key of ['etag','last-modified']) { const val = metadata.headers.get(key); if (val) res.set(key,val); }
        res.end(); return;
      }
    }
    const upstream = await demoObject(bucket, 'GET', controller.signal, range);
    if (upstream.status === 404) { await upstream.body?.cancel(); res.sendFile(localFilm); return; }
    if (![200,206].includes(upstream.status) || !upstream.body) { await upstream.body?.cancel(); throw new Error('Video stream unavailable'); }
    res.status(upstream.status).set({ 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes' });
    for (const key of ['content-range', 'etag', 'last-modified']) {
      const value = upstream.headers.get(key);
      if (value !== null) res.set(key, value);
    }
    const sizeHeader = upstream.headers.get('content-length');
    // Cloud Run serves large HTTP/1 responses using chunked transfer.
    if (sizeHeader !== null && Number(sizeHeader) < 32 * 1024 * 1024) {
      res.set('Content-Length', sizeHeader);
    } else {
      res.set('Transfer-Encoding', 'chunked');
    }
    res.flushHeaders();
    await pipeline(Readable.fromWeb(upstream.body as unknown as NodeReadableStream<Uint8Array>), res, { signal: controller.signal });
  } catch {
    if (!controller.signal.aborted && !res.destroyed) {
      if (res.headersSent) res.destroy();
      else res.status(502).type('text').send('The demonstration video is temporarily unavailable.');
    }
  } finally {
    req.off('aborted', abort);
    res.off('close', abort);
  }
}
