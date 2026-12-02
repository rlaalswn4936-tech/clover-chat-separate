import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { artworkAddress, isArtworkId, maxArtwork, maxArtworkBytes, maxArtworkFolders, type ArtworkFolder, type ArtworkItem, type ArtworkUse } from '../src/artwork';
import { supabaseUrl } from '../src/account-config';
import { object, requireCreator, text } from './character';
import type { Bindings } from './lib';

type Env = { Bindings: Bindings };
const partSize = 512 * 1024;
const imageColumns = 'id, label, folder_id AS folderId, size, created_at AS createdAt';
const listColumns = imageColumns;
const folderColumns = 'f.id, f.label, p.parent_id AS parentId';
const folderList = (db: D1Database) => db.prepare(`SELECT ${folderColumns} FROM artwork_folder f LEFT JOIN artwork_folder_parent p ON p.folder_id = f.id ORDER BY f.label, f.id`).all<ArtworkFolder>();
const inUse = `content IS NOT NULL AND instr(content, ?) > 0`;
const uses = async (db: D1Database, address: string) => (await db.prepare(`SELECT DISTINCT tab, label FROM artwork_all_usage WHERE ${inUse} ORDER BY tab, label`).bind(address).all<ArtworkUse>()).results;
const folderExists = async (db: D1Database, id: string | null) => id === null || Boolean(await db.prepare('SELECT 1 FROM artwork_folder WHERE id = ?').bind(id).first());
const fileName = /^[a-f0-9-]{36}--[a-zA-Z0-9_-]{1,260}\.webp$/;
const legacyPath = new RegExp(`^/storage/v1/object/public/clover-artwork/[a-f0-9-]{36}/(?:preview|live)/([^/]+)$`);

export const artwork = new Hono<Env>();
artwork.get('/:id', async c => {
  const id = c.req.param('id');
  if (!isArtworkId(id)) return c.notFound();
  const db = c.env.DB;
  const { results } = await db.prepare('SELECT contents FROM artwork_bytes WHERE image_id = ? ORDER BY part').bind(id).all<{ contents: number[] | Uint8Array | ArrayBuffer }>();
  if (!results.length) return c.notFound();
  const pieces = results.map(({ contents }) => contents instanceof ArrayBuffer ? new Uint8Array(contents) : Uint8Array.from(contents));
  return c.body(new Blob(pieces).stream(), 200, { 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff' });
});

export const artworkStudio = new Hono<Env>();
artworkStudio.use('*', requireCreator);
artworkStudio.get('/', async c => {
  const db = c.env.DB;
  const [folders, images, usage] = await Promise.all([
    folderList(db),
    db.prepare(`SELECT ${listColumns} FROM artwork_image ORDER BY created_at DESC, id`).all<ArtworkItem>(),
    db.prepare("SELECT tab, label, content FROM artwork_all_usage WHERE content IS NOT NULL AND instr(content, '/api/artwork/') > 0").all<{ tab: string; label: string; content: string }>(),
  ]);
  const places = new Map<string, Set<string>>();
  for (const row of usage.results) {
    for (const match of String(row.content).matchAll(/\/api\/artwork\/([A-Za-z0-9-]+)/g)) {
      const set = places.get(match[1]) ?? places.set(match[1], new Set()).get(match[1])!;
      set.add(`${row.tab}:${row.label}`);
    }
  }
  return c.json({ folders: folders.results, images: images.results.map(image => ({ ...image, useCount: places.get(image.id)?.size ?? 0 })) });
});
const small = bodyLimit({ maxSize: 4096 });
const folderName = (value: unknown) => {
  const label = text(value, 48);
  return label && !/[\p{Cc}]/u.test(label) ? label : '';
};
artworkStudio.post('/folders', small, async c => {
  const body = object(await c.req.json<unknown>().catch(() => null));
  const label = folderName(body?.label);
  const parentId = body?.parentId ?? null;
  if (!label) return c.json({ error: '폴더 이름을 48자 이내로 입력해 주세요.' }, 400);
  const db = c.env.DB;
  if (parentId !== null) {
    if (!isArtworkId(parentId)) return c.json({ error: '상위 폴더를 확인해 주세요.' }, 400);
    const parent = await db.prepare('SELECT f.id, p.parent_id AS parentId FROM artwork_folder f LEFT JOIN artwork_folder_parent p ON p.folder_id = f.id WHERE f.id = ?').bind(parentId).first<{ id: string; parentId: string | null }>();
    if (!parent) return c.json({ error: '상위 폴더를 찾을 수 없어요.' }, 404);
    if (parent.parentId) return c.json({ error: '하위 폴더 안에는 폴더를 더 만들 수 없어요. 폴더는 두 단계까지 만들 수 있어요.' }, 400);
  }
  const id = crypto.randomUUID();
  const statements = [db.prepare('INSERT INTO artwork_folder (id, label) SELECT ?, ? WHERE (SELECT COUNT(*) FROM artwork_folder) < ? ON CONFLICT(label) DO NOTHING').bind(id, label, maxArtworkFolders)];
  if (parentId !== null) statements.push(db.prepare('INSERT INTO artwork_folder_parent (folder_id, parent_id) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM artwork_folder WHERE id = ?)').bind(id, parentId, id));
  const [result] = await db.batch(statements);
  return result.meta.changes ? c.json({ id, label, parentId }, 201) : c.json({ error: `같은 이름의 폴더가 있거나, 폴더가 ${maxArtworkFolders}개에 도달했어요.` }, 409);
});
artworkStudio.patch('/folders/:id', small, async c => {
  const id = c.req.param('id');
  if (!isArtworkId(id)) return c.notFound();
  const label = folderName(object(await c.req.json<unknown>().catch(() => null))?.label);
  if (!label) return c.json({ error: '폴더 이름을 48자 이내로 입력해 주세요.' }, 400);
  try {
    const result = await c.env.DB.prepare('UPDATE artwork_folder SET label = ? WHERE id = ?').bind(label, id).run();
    return result.meta.changes ? c.json({ id, label }) : c.notFound();
  } catch { return c.json({ error: '같은 이름의 폴더가 이미 있어요.' }, 409); }
});
artworkStudio.delete('/folders/:id', async c => {
  const id = c.req.param('id'), db = c.env.DB;
  if (!isArtworkId(id)) return c.notFound();
  const result = await db.prepare('DELETE FROM artwork_folder WHERE id = ? AND NOT EXISTS (SELECT 1 FROM artwork_image WHERE folder_id = ?) AND NOT EXISTS (SELECT 1 FROM artwork_folder_parent WHERE parent_id = ?)').bind(id, id, id).run();
  if (!result.meta.changes) {
    return await db.prepare('SELECT 1 FROM artwork_folder WHERE id = ?').bind(id).first()
      ? c.json({ error: '폴더 안에 이미지나 하위 폴더가 남아 있어요. 먼저 다른 폴더로 옮겨 주세요. 이미지는 삭제되지 않았어요.' }, 409)
      : c.notFound();
  }
  await db.prepare('DELETE FROM artwork_folder_parent WHERE folder_id = ?').bind(id).run();
  return c.json({ removed: true });
});
artworkStudio.post('/images', bodyLimit({ maxSize: maxArtworkBytes }), async c => {
  const type = c.req.header('content-type');
  const label = text(c.req.query('label'), 96);
  const folderId = c.req.query('folder') || null;
  if (type !== 'image/webp' || !label || /[\p{Cc}]/u.test(label) || (folderId !== null && !isArtworkId(folderId))) return c.json({ error: '이미지와 폴더를 확인해 주세요.' }, 400);
  const bytes = await c.req.arrayBuffer();
  const header = new DataView(bytes);
  if (bytes.byteLength < 20 || bytes.byteLength > maxArtworkBytes || header.getUint32(0) !== 0x52494646 || header.getUint32(4, true) + 8 !== bytes.byteLength || header.getUint32(8) !== 0x57454250 || ![0x56503820, 0x5650384c, 0x56503858].includes(header.getUint32(12))) return c.json({ error: '이미지를 열 수 없어요. 다른 파일을 골라 주세요.' }, 400);
  const db = c.env.DB, id = crypto.randomUUID();
  if (!await folderExists(db, folderId)) return c.json({ error: '선택한 폴더를 찾을 수 없어요.' }, 404);
  const statements = [db.prepare('INSERT INTO artwork_image (id, label, folder_id, size) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM artwork_image) < ?').bind(id, label, folderId, bytes.byteLength, maxArtwork)];
  for (let offset = 0; offset < bytes.byteLength; offset += partSize) {
    statements.push(db.prepare('INSERT INTO artwork_bytes (image_id, part, contents) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM artwork_image WHERE id = ?)').bind(id, offset / partSize, bytes.slice(offset, offset + partSize), id));
  }
  const [result] = await db.batch(statements);
  return result.meta.changes ? c.json({ id, label, folderId }, 201) : c.json({ error: `공개 이미지는 ${maxArtwork}장까지 등록할 수 있어요.` }, 409);
});
artworkStudio.patch('/images/:id', small, async c => {
  const id = c.req.param('id'), db = c.env.DB;
  if (!isArtworkId(id)) return c.notFound();
  const body = object(await c.req.json<unknown>().catch(() => null));
  const sets: string[] = [], values: (string | null)[] = [];
  if (body && 'folderId' in body) {
    const folderId = body.folderId;
    if (folderId !== null && !isArtworkId(folderId)) return c.json({ error: '이동할 폴더를 선택해 주세요.' }, 400);
    if (!await folderExists(db, folderId)) return c.json({ error: '선택한 폴더를 찾을 수 없어요.' }, 404);
    sets.push('folder_id = ?'); values.push(folderId);
  }
  if (body && 'label' in body) {
    const label = text(body.label, 96);
    if (!label || /[\p{Cc}]/u.test(label)) return c.json({ error: '이미지 이름을 96자 이내로 입력해 주세요.' }, 400);
    sets.push('label = ?'); values.push(label);
  }
  if (!sets.length) return c.json({ error: '바꿀 내용을 확인해 주세요.' }, 400);
  const item = await db.prepare(`UPDATE artwork_image SET ${sets.join(', ')} WHERE id = ? RETURNING ${imageColumns}`).bind(...values, id).first<ArtworkItem>();
  return item ? c.json(item) : c.notFound();
});
artworkStudio.get('/images/:id/uses', async c => {
  const id = c.req.param('id');
  return isArtworkId(id) ? c.json({ uses: await uses(c.env.DB, artworkAddress(id)) }) : c.notFound();
});
artworkStudio.delete('/images/:id', async c => {
  const id = c.req.param('id'), db = c.env.DB;
  if (!isArtworkId(id)) return c.notFound();
  const address = artworkAddress(id);
  const result = await db.prepare(`DELETE FROM artwork_image WHERE id = ? AND NOT EXISTS (SELECT 1 FROM artwork_all_usage WHERE ${inUse})`).bind(id, address).run();
  if (result.meta.changes) return c.json({ removed: true });
  const active = await uses(db, address);
  return active.length ? c.json({ error: '연결된 곳에서 먼저 교체하거나 연결을 해제해 주세요.', uses: active }, 409) : c.notFound();
});
artworkStudio.get('/legacy/uses', async c => {
  try {
    const url = new URL(c.req.query('address') ?? '');
    const match = legacyPath.exec(url.pathname);
    if (url.origin === supabaseUrl && match && fileName.test(match[1])) return c.json({ uses: await uses(c.env.DB, `${url.origin}${url.pathname}`) });
  } catch { /* Reject invalid addresses. */ }
  return c.json({ error: '기존 공개 이미지 주소를 확인해 주세요.' }, 400);
});
