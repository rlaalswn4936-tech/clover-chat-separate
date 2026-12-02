import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { bannerAddress, defaultBanner, isEditorialId, isPostCategory, maxBanners, maxPostBody, maxPosts, maxPostTitle, isExternalLink, type Banner, type BannerCollection, type Post, type PostSummary } from '../src/editorial';
import { findCharacter, object, readCharacter, requireCreator, text } from './character';
import { isCharacterId } from '../src/story';
import type { Bindings } from './lib';
import { displayImage } from '../src/clover-images';
import { recordHistory, describeBannerChange, describePostChange } from './history';
import { imageReferences, imagesPresent, missingArtwork } from './artwork-references';

const summary = 'id, category, title, updated_at AS updatedAt';
const publicSummary = "p.id, p.category, p.title, p.updated_at AS updatedAt, NULLIF(m.cover, '') AS cover";
const publicFrom = `editorial_post p LEFT JOIN editorial_post_meta m ON m.post_id = p.id`;
const visible = `(m.post_id IS NULL OR (m.status = 'public' AND m.trashed_at IS NULL))`;

async function banners(db: D1Database): Promise<BannerCollection> {
  const row = await db.prepare('SELECT revision, items FROM editorial_banners WHERE id = 1').first<{ revision: string; items: string }>();
  return row ? { revision: row.revision, items: (JSON.parse(row.items) as Banner[]).map(item => ({ ...item, image: displayImage(item.image) })) } : { revision: null, items: [defaultBanner((await readCharacter(db)).display)] };
}

export function parseBanners(value: unknown): Banner[] | undefined {
  if (!Array.isArray(value) || value.length < 1 || value.length > maxBanners) return;
  const items: Banner[] = [];
  const ids = new Set<string>();
  const characters = new Set<string>();
  for (const entry of value) {
    const item = object(entry);
    const id = item?.id, postId = item?.postId;
    const characterId = item?.characterId ?? null;
    if ((id !== 'original' && !isEditorialId(id)) || ids.has(id) || (postId !== null && !isEditorialId(postId))) return;
    if (characterId !== null && (!isCharacterId(characterId) || !postId || characters.has(characterId))) return;
    const link = typeof item?.link === 'string' && item.link.trim() ? item.link.trim() : null;
    if (link && (link.length > 500 || !isExternalLink(link) || postId)) return;
    const image = bannerAddress(text(item?.image, 1000)), title = text(item?.title, 36), label = text(item?.label, 24);
    if (!image || !title || !label) return;
    ids.add(id);
    if (characterId) characters.add(characterId);
    items.push({ id, image, title, label, postId, characterId, ...(item?.hidden === true ? { hidden: true } : {}), ...(link ? { link } : {}) });
  }
  return ids.has('original') ? items : undefined;
}

type Env = { Bindings: Bindings };
export const editorial = new Hono<Env>();
editorial.get('/banners', async c => c.json((await banners(c.env.DB)).items.filter(item => !item.hidden)));
editorial.get('/character-post/:id', async c => {
  const id = c.req.param('id'), db = c.env.DB;
  if (!isCharacterId(id)) return c.json({ post: null });
  const link = (await banners(db)).items.find(item => item.characterId === id && item.postId);
  const post = link?.postId ? await db.prepare(`SELECT ${publicSummary}, p.body FROM ${publicFrom} WHERE p.id = ? AND p.category = 'banner' AND ${visible}`).bind(link.postId).first<Post>() : null;
  return c.json({ post });
});
editorial.get('/posts', async c => {
  const category = c.req.query('category');
  if (category !== undefined && !isPostCategory(category)) return c.json({ error: '글 종류를 확인해 주세요.' }, 400);
  const db = c.env.DB;
  const query = category
    ? db.prepare(`SELECT ${publicSummary} FROM ${publicFrom} WHERE p.category = ? AND ${visible} ORDER BY COALESCE(m.pinned, 0) DESC, p.updated_at DESC, p.id LIMIT ?`).bind(category, maxPosts)
    : db.prepare(`SELECT ${publicSummary} FROM ${publicFrom} WHERE ${visible} ORDER BY COALESCE(m.pinned, 0) DESC, p.updated_at DESC, p.id LIMIT ?`).bind(maxPosts);
  return c.json((await query.all<PostSummary>()).results);
});
editorial.get('/posts/:id', async c => {
  const id = c.req.param('id');
  const post = isEditorialId(id) ? await c.env.DB.prepare(`SELECT ${publicSummary}, p.body FROM ${publicFrom} WHERE p.id = ? AND ${visible}`).bind(id).first<Post>() : null;
  return post ? c.json(post) : c.json({ error: '이 글을 찾을 수 없어요.' }, 404);
});

export const editorialStudio = new Hono<Env>();
editorialStudio.use('*', requireCreator);
const requireJson: MiddlewareHandler<Env> = async (c, next) => {
  if (c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return c.json({ error: '편집 화면에서 다시 시도해 주세요.' }, 415);
  return next();
};
const bounded = bodyLimit({ maxSize: 65536 });
editorialStudio.get('/banners', async c => c.json(await banners(c.env.DB)));
editorialStudio.put('/banners', requireJson, bounded, async c => {
  const input = object(await c.req.json<unknown>().catch(() => null));
  const items = parseBanners(input?.items), revision = input?.revision;
  if (!items || (revision !== null && !isEditorialId(revision))) return c.json({ error: '배너의 이미지, 문구, 포스트와 캐릭터 연결을 확인해 주세요. 캐릭터마다 배너 하나만 연결할 수 있어요.' }, 400);
  const db = c.env.DB;
  const characters = items.flatMap(item => item.characterId ? [item.characterId] : []);
  if ((await Promise.all(characters.map(id => findCharacter(db, id)))).some(character => !character)) return c.json({ error: '캐릭터 서재에 있는 캐릭터만 연결할 수 있어요.' }, 400);
  const links = [...new Set(items.flatMap(item => item.postId ? [item.postId] : []))];
  if (links.length) {
    const placeholders = links.map(() => '?').join(',');
    const count = await db.prepare(`SELECT COUNT(*) AS count FROM editorial_post WHERE category = 'banner' AND id IN (${placeholders})`).bind(...links).first<number>('count');
    if (count !== links.length) return c.json({ error: '저장한 배너 포스트만 연결할 수 있어요.' }, 400);
  }
  const nextRevision = crypto.randomUUID(), encoded = JSON.stringify(items);
  const before = await db.prepare('SELECT items FROM editorial_banners WHERE id = 1').first<{ items: string }>();
  const images = imageReferences(...items.map(item => item.image));
  const result = await (revision === null
    ? db.prepare(`INSERT INTO editorial_banners (id, revision, items) SELECT 1, ?, ? WHERE ${imagesPresent} ON CONFLICT(id) DO NOTHING`).bind(nextRevision, encoded, images)
    : db.prepare(`UPDATE editorial_banners SET revision = ?, items = ? WHERE id = 1 AND revision = ? AND ${imagesPresent}`).bind(nextRevision, encoded, revision, images)).run();
  if (result.meta.changes) {
    if (before) { const previous = JSON.parse(before.items) as Banner[]; await recordHistory(db, 'banners', '', '배너 설정', describeBannerChange(previous, items), previous); }
    return c.json({ items, revision: nextRevision });
  }
  const present = await db.prepare(`SELECT ${imagesPresent} AS present`).bind(images).first<number>('present');
  return c.json({ error: present ? '다른 화면에서 배너가 바뀌었어요. 최신 배너를 불러온 뒤 다시 편집해 주세요.' : missingArtwork }, 409);
});

function postFields(value: unknown) {
  const input = object(value);
  const title = text(input?.title, maxPostTitle), body = text(input?.body, maxPostBody);
  return title && body && !/[\r\n]/.test(title) ? { title, body, category: input?.category } : undefined;
}
editorialStudio.post('/posts', requireJson, bounded, async c => {
  const fields = postFields(await c.req.json<unknown>().catch(() => null));
  if (!fields || !isPostCategory(fields.category)) return c.json({ error: '글 종류, 제목과 본문을 확인해 주세요.' }, 400);
  const post = { ...fields, category: fields.category, id: crypto.randomUUID(), updatedAt: new Date().toISOString() };
  const result = await c.env.DB.prepare(`INSERT INTO editorial_post (id, category, title, body, updated_at) SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM editorial_post) < ? AND ${imagesPresent}`)
    .bind(post.id, post.category, post.title, post.body, post.updatedAt, maxPosts, imageReferences(post.body)).run();
  return result.meta.changes ? c.json(post, 201) : c.json({ error: `삭제된 이미지가 연결돼 있거나 포스트가 ${maxPosts}개에 도달했어요.` }, 409);
});
editorialStudio.put('/posts/:id', requireJson, bounded, async c => {
  const id = c.req.param('id');
  if (!isEditorialId(id)) return c.json({ error: '이 글을 찾을 수 없어요.' }, 404);
  const fields = postFields(await c.req.json<unknown>().catch(() => null));
  if (!fields) return c.json({ error: '제목과 본문을 확인해 주세요.' }, 400);
  const before = await c.env.DB.prepare('SELECT title, body FROM editorial_post WHERE id = ?').bind(id).first<{ title: string; body: string }>();
  const post = await c.env.DB.prepare(`UPDATE editorial_post SET title = ?, body = ?, updated_at = ? WHERE id = ? AND ${imagesPresent} RETURNING ${summary}, body`)
    .bind(fields.title, fields.body, new Date().toISOString(), id, imageReferences(fields.body)).first<Post>();
  if (post) {
    if (before) await recordHistory(c.env.DB, 'post', id, `게시글: ${before.title}`, describePostChange(before, fields), before);
    return c.json(post);
  }
  return await c.env.DB.prepare('SELECT 1 FROM editorial_post WHERE id = ?').bind(id).first() ? c.json({ error: missingArtwork }, 409) : c.json({ error: '이 글을 찾을 수 없어요.' }, 404);
});
