import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { CanvasBoardState } from '../shared/schema';
import { getCloudSnapshot, insertCloudSnapshot } from './cloudStore';

let db: DatabaseSync | undefined;
function localDatabase(): DatabaseSync {
  if (db) return db;
  const dir = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dir, { recursive: true });
  const opened = new DatabaseSync(path.join(dir, 'speakcanvas.db'));
  opened.exec(`CREATE TABLE IF NOT EXISTS frozen_boards (
    slug TEXT PRIMARY KEY, title TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL
  )`);
  db = opened;
  return db;
}

function frozenCopy(board: CanvasBoardState): CanvasBoardState & { slug: string; frozenAt: string } {
  const prefix = (board.sessionTitle || 'board').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24).replace(/^-+|-+$/g, '') || 'board';
  return { ...board, slug: `${prefix}-${randomBytes(16).toString('hex')}`, frozenAt: new Date().toISOString(), mode: 'frozen' };
}

function validSlug(slug: string) { return /^[A-Za-z0-9_-]{1,128}$/.test(slug); }

export function saveBoardSnapshot(board: CanvasBoardState): CanvasBoardState {
  const stmt = localDatabase().prepare('INSERT INTO frozen_boards (slug, title, payload_json, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(slug) DO NOTHING');
  for (let i = 0; i < 3; i++) {
    const saved = frozenCopy(board);
    if (stmt.run(saved.slug, saved.sessionTitle, JSON.stringify(saved), saved.frozenAt).changes) return saved;
  }
  throw new Error('Could not allocate a new snapshot link');
}

export function getBoardSnapshot(slug: string): CanvasBoardState | null {
  if (!validSlug(slug)) return null;
  const row = localDatabase().prepare('SELECT payload_json FROM frozen_boards WHERE slug = ?').get(slug) as { payload_json: string } | undefined;
  return row ? JSON.parse(row.payload_json) as CanvasBoardState : null;
}

function snapshotBucket(): string | undefined {
  const bucket = process.env.SPEAKCANVAS_SNAPSHOT_BUCKET?.trim();
  if (!bucket && process.env.K_SERVICE) throw new Error('Configure SPEAKCANVAS_SNAPSHOT_BUCKET to share boards on Cloud Run');
  return bucket;
}

export async function createSnapshot(board: CanvasBoardState): Promise<CanvasBoardState> {
  const bucket = snapshotBucket();
  if (!bucket) return saveBoardSnapshot(board);
  for (let i = 0; i < 3; i++) {
    const saved = frozenCopy(board);
    if (await insertCloudSnapshot(bucket, saved)) return saved;
  }
  throw new Error('Could not allocate a new snapshot link');
}

export async function readSnapshot(slug: string): Promise<CanvasBoardState | null> {
  if (!validSlug(slug)) return null;
  const bucket = snapshotBucket();
  return bucket ? getCloudSnapshot(bucket, slug) : getBoardSnapshot(slug);
}
