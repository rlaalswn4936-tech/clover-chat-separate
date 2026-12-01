import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { artworkAddress, isArtworkId, maxArtwork, maxArtworkBytes, maxArtworkFolders, type ArtworkFolder, type ArtworkItem, type ArtworkUse } from '../src/artwork';
import { supabaseUrl } from '../src/account-config';
import { object, requireCreator, text } from './character';
import type { Bindings } from './lib';

type Env = { Bindings: Bindings };
const partSize = 512 * 1024;
const imageColumns = 'id, label, folder_id AS folderId';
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
  const [folders, images] = await Promise.all([
    db.prepare('SELECT id, label FROM artwork_folder ORDER BY label, id').all<ArtworkFolder>(),
    db.prepare(`SELECT ${imageColumns} FROM artwork_image ORDER BY created_at DESC, id`).all<ArtworkItem>(),
  ]);
  return c.json({ folders: folders.results, images: images.results });
});
const small = bodyLimit({ maxSize: 4096 });
artworkStudio.post('/folders', small, async c => {
  const label = text(object(await c.req.json<unknown>().catch(() => null))?.label, 48);
  if (!label || /[\p{Cc}]/u.test(label)) return c.json({ error: '폴더 이름을 48자 이내로 입력해 주세요.' }, 400);
  const id = crypto.randomUUID();
  const result = await c.env.DB.prepare('INSERT INTO artwork_folder (id, label) SELECT ?, ? WHERE (SELECT COUNT(*) FROM artwork_folder) < ? ON CONFLICT(label) DO NOTHING').bind(id, label, maxArtworkFolders).run();
  return result.meta.changes ? c.json({ id, label }, 201) : c.json({ error: `같은 이름의 폴더가 있거나, 폴더가 ${maxArtworkFolders}개에 도달했어요.` }, 409);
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
  const folderId = object(await c.req.json<unknown>().catch(() => null))?.folderId;
  if (folderId !== null && !isArtworkId(folderId)) return c.json({ error: '이동할 폴더를 선택해 주세요.' }, 400);
  if (!await folderExists(db, folderId)) return c.json({ error: '선택한 폴더를 찾을 수 없어요.' }, 404);
  const item = await db.prepare(`UPDATE artwork_image SET folder_id = ? WHERE id = ? RETURNING ${imageColumns}`).bind(folderId, id).first<ArtworkItem>();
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
