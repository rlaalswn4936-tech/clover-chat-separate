// 제작자 저장 안전장치: 홈 임시저장·공개 반영, 변경 이력, 게시글 관리, 백업·복원, 데이터 점검.
import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { defaultLayout, sanitizeLayout, type HomeLayout } from '../src/home-layout';
import { isEditorialId, isPostCategory, maxPostBody, maxPosts, maxPostTitle, type Banner } from '../src/editorial';
import { defaultCharacterId, imageAddress, isCharacterId, maxExtraCharacters, type CharacterConfig } from '../src/story';
import { artworkIdPattern, artworkPrefix } from '../src/artwork';
import { characterImageReferences, configFrom, object, readCharacter, requireCreator, text } from './character';
import { parseBanners } from './editorial';
import { describeBannerChange, describeCharacterChange, describePostChange, recordHistory } from './history';
import { imageReferences, imagesPresent, missingArtwork } from './artwork-references';
import { sha256, type Bindings } from './lib';

type Env = { Bindings: Bindings };
export const safety = new Hono<Env>();
safety.use('*', requireCreator);
const requireJson: MiddlewareHandler<Env> = async (c, next) => {
  if (c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return c.json({ error: '편집 화면에서 다시 시도해 주세요.' }, 415);
  return next();
};
const small = bodyLimit({ maxSize: 65_536 });
const large = bodyLimit({ maxSize: 8 * 1024 * 1024 });
const now = () => new Date().toISOString();
const json = async (c: { req: { json: <T>() => Promise<T> } }) => c.req.json<unknown>().catch(() => null);

// ---------- 홈 임시저장 · 공개 반영 ----------
async function publishedHome(db: D1Database): Promise<{ layout: HomeLayout; exists: boolean }> {
  const row = await db.prepare('SELECT config FROM home_layout WHERE id = 1').first<{ config: string }>().catch(() => null);
  try { return { layout: sanitizeLayout(row ? JSON.parse(row.config) : defaultLayout), exists: Boolean(row) }; } catch { return { layout: defaultLayout, exists: Boolean(row) }; }
}
async function homeDraft(db: D1Database) {
  const row = await db.prepare("SELECT data, updated_at AS updatedAt FROM studio_draft WHERE kind = 'home' AND target = ''").first<{ data: string; updatedAt: string }>();
  if (!row) return null;
  try { return { layout: sanitizeLayout(JSON.parse(row.data)), updatedAt: row.updatedAt }; } catch { return null; }
}

safety.get('/home', async c => {
  const [published, draft] = await Promise.all([publishedHome(c.env.DB), homeDraft(c.env.DB)]);
  return c.json({ published: published.layout, draft: draft?.layout ?? null, draftAt: draft?.updatedAt ?? null });
});
safety.put('/home/draft', requireJson, small, async c => {
  const body = await json(c);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return c.json({ error: '홈 설정을 확인해 주세요.' }, 400);
  const layout = sanitizeLayout(body), at = now();
  await c.env.DB.prepare("INSERT INTO studio_draft (kind, target, data, updated_at) VALUES ('home', '', ?, ?) ON CONFLICT(kind, target) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at").bind(JSON.stringify(layout), at).run();
  return c.json({ layout, draftAt: at });
});
safety.delete('/home/draft', async c => {
  await c.env.DB.prepare("DELETE FROM studio_draft WHERE kind = 'home' AND target = ''").run();
  return c.json({ ok: true });
});
safety.post('/home/publish', async c => {
  const db = c.env.DB;
  const draft = await homeDraft(db);
  if (!draft) return c.json({ error: '공개할 임시저장본이 없어요. 먼저 변경 내용을 저장해 주세요.' }, 409);
  const previous = await publishedHome(db);
  // 공개본 교체와 임시저장본 삭제는 한 번에 처리해 일부만 반영되지 않게 한다.
  await db.batch([
    db.prepare('INSERT INTO home_layout (id, config) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET config = excluded.config').bind(JSON.stringify(draft.layout)),
    db.prepare("DELETE FROM studio_draft WHERE kind = 'home' AND target = '' AND updated_at = ?").bind(draft.updatedAt),
  ]);
  await recordHistory(db, 'home', '', '홈 설정(공개 반영 전 상태)', '공개 반영으로 바뀐 홈 설정의 이전 상태', previous.layout);
  return c.json({ layout: draft.layout });
});

// ---------- 게시글 관리 ----------
const adminSelect = `SELECT p.id, p.category, p.title, p.updated_at AS updatedAt, COALESCE(m.status, 'public') AS status, COALESCE(m.pinned, 0) AS pinned, COALESCE(m.cover, '') AS cover, m.trashed_at AS trashedAt FROM editorial_post p LEFT JOIN editorial_post_meta m ON m.post_id = p.id`;
safety.get('/posts', async c => {
  const rows = await c.env.DB.prepare(`${adminSelect} ORDER BY COALESCE(m.pinned, 0) DESC, p.updated_at DESC, p.id LIMIT ?`).bind(maxPosts).all<Record<string, unknown>>();
  return c.json(rows.results.map(row => ({ ...row, pinned: row.pinned === 1 })));
});
safety.get('/posts/:id', async c => {
  const id = c.req.param('id');
  const post = isEditorialId(id) ? await c.env.DB.prepare(`SELECT p.id, p.category, p.title, p.body, p.updated_at AS updatedAt, COALESCE(m.status, 'public') AS status, COALESCE(m.pinned, 0) AS pinned, COALESCE(m.cover, '') AS cover, m.trashed_at AS trashedAt FROM editorial_post p LEFT JOIN editorial_post_meta m ON m.post_id = p.id WHERE p.id = ?`).bind(id).first<Record<string, unknown>>() : null;
  return post ? c.json({ ...post, pinned: post.pinned === 1 }) : c.json({ error: '이 글을 찾을 수 없어요.' }, 404);
});
async function postMeta(db: D1Database, id: string) {
  return await db.prepare('SELECT status, pinned, cover, trashed_at AS trashedAt FROM editorial_post_meta WHERE post_id = ?').bind(id).first<{ status: 'public' | 'private'; pinned: number; cover: string; trashedAt: string | null }>() ?? { status: 'public' as const, pinned: 0, cover: '', trashedAt: null };
}
const upsertMeta = (db: D1Database, id: string, meta: { status: string; pinned: number; cover: string; trashedAt: string | null }) =>
  db.prepare('INSERT INTO editorial_post_meta (post_id, status, pinned, cover, trashed_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(post_id) DO UPDATE SET status = excluded.status, pinned = excluded.pinned, cover = excluded.cover, trashed_at = excluded.trashed_at').bind(id, meta.status, meta.pinned, meta.cover, meta.trashedAt);
const postExists = async (db: D1Database, id: string) => isEditorialId(id) && Boolean(await db.prepare('SELECT 1 FROM editorial_post WHERE id = ?').bind(id).first());

safety.patch('/posts/:id/meta', requireJson, small, async c => {
  const id = c.req.param('id'), db = c.env.DB;
  if (!await postExists(db, id)) return c.json({ error: '이 글을 찾을 수 없어요.' }, 404);
  const input = object(await json(c));
  const meta = await postMeta(db, id);
  if (input?.status !== undefined) { if (input.status !== 'public' && input.status !== 'private') return c.json({ error: '공개 상태를 확인해 주세요.' }, 400); meta.status = input.status; }
  if (input?.pinned !== undefined) { if (typeof input.pinned !== 'boolean') return c.json({ error: '고정 값을 확인해 주세요.' }, 400); meta.pinned = input.pinned ? 1 : 0; }
  if (input?.cover !== undefined) {
    const raw = text(input.cover, 1000), cover = raw ? imageAddress(raw) : '';
    if (raw && !cover) return c.json({ error: '앱 내 이미지 또는 공개 HTTPS 이미지 주소를 선택해 주세요.' }, 400);
    const present = await db.prepare(`SELECT ${imagesPresent} AS present`).bind(imageReferences(cover)).first<number>('present');
    if (!present) return c.json({ error: missingArtwork }, 409);
    meta.cover = cover;
  }
  await upsertMeta(db, id, meta).run();
  return c.json({ ok: true, status: meta.status, pinned: meta.pinned === 1, cover: meta.cover });
});
safety.post('/posts/:id/duplicate', async c => {
  const id = c.req.param('id'), db = c.env.DB;
  const post = isEditorialId(id) ? await db.prepare('SELECT category, title, body FROM editorial_post WHERE id = ?').bind(id).first<{ category: string; title: string; body: string }>() : null;
  if (!post) return c.json({ error: '이 글을 찾을 수 없어요.' }, 404);
  const meta = await postMeta(db, id);
  const copy = { id: crypto.randomUUID(), title: `${post.title.slice(0, maxPostTitle - 6)} (복사본)`, updatedAt: now() };
  const [result] = await db.batch([
    db.prepare('INSERT INTO editorial_post (id, category, title, body, updated_at) SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM editorial_post) < ?').bind(copy.id, post.category, copy.title, post.body, copy.updatedAt, maxPosts),
    db.prepare("INSERT INTO editorial_post_meta (post_id, status, pinned, cover, trashed_at) SELECT ?, 'private', 0, ?, NULL WHERE EXISTS (SELECT 1 FROM editorial_post WHERE id = ?)").bind(copy.id, meta.cover, copy.id),
  ]);
  return result.meta.changes ? c.json({ id: copy.id, title: copy.title }, 201) : c.json({ error: `포스트가 ${maxPosts}개에 도달했어요.` }, 409);
});
safety.delete('/posts/:id', async c => {
  const id = c.req.param('id'), db = c.env.DB;
  if (!await postExists(db, id)) return c.json({ error: '이 글을 찾을 수 없어요.' }, 404);
  const meta = await postMeta(db, id);
  await upsertMeta(db, id, { ...meta, pinned: 0, trashedAt: now() }).run();
  return c.json({ ok: true });
});
safety.post('/posts/:id/restore', async c => {
  const id = c.req.param('id'), db = c.env.DB;
  if (!await postExists(db, id)) return c.json({ error: '이 글을 찾을 수 없어요.' }, 404);
  const meta = await postMeta(db, id);
  await upsertMeta(db, id, { ...meta, trashedAt: null }).run();
  return c.json({ ok: true });
});
safety.delete('/posts/:id/permanent', async c => {
  const id = c.req.param('id'), db = c.env.DB;
  if (c.req.header('x-confirm-delete') !== 'permanent') return c.json({ error: '영구 삭제 확인이 필요해요.' }, 400);
  if (!await postExists(db, id)) return c.json({ error: '이 글을 찾을 수 없어요.' }, 404);
  if (!(await postMeta(db, id)).trashedAt) return c.json({ error: '휴지통에 있는 글만 영구 삭제할 수 있어요.' }, 409);
  const post = await db.prepare('SELECT category, title, body, updated_at AS updatedAt FROM editorial_post WHERE id = ?').bind(id).first<{ title: string }>();
  await recordHistory(db, 'post-deleted', id, `영구 삭제한 게시글: ${post?.title ?? ''}`, '영구 삭제 직전의 제목·본문', post);
  await db.batch([
    db.prepare('DELETE FROM editorial_post WHERE id = ?').bind(id),
    db.prepare('DELETE FROM editorial_post_meta WHERE post_id = ?').bind(id),
    db.prepare("DELETE FROM studio_draft WHERE kind = 'post' AND target = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

// ---------- 게시글 임시저장 ----------
const draftTarget = (value: string) => value === 'new' || isEditorialId(value) ? value : undefined;
safety.get('/draft/post/:target', async c => {
  const target = draftTarget(c.req.param('target'));
  if (!target) return c.json({ draft: null });
  const row = await c.env.DB.prepare("SELECT data, updated_at AS updatedAt FROM studio_draft WHERE kind = 'post' AND target = ?").bind(target).first<{ data: string; updatedAt: string }>();
  try { return c.json({ draft: row ? { ...JSON.parse(row.data), updatedAt: row.updatedAt } : null }); } catch { return c.json({ draft: null }); }
});
safety.put('/draft/post/:target', requireJson, small, async c => {
  const target = draftTarget(c.req.param('target'));
  const input = object(await json(c));
  if (!target || !input || !isPostCategory(input.category) || typeof input.title !== 'string' || typeof input.body !== 'string' || input.title.length > maxPostTitle || input.body.length > maxPostBody) return c.json({ error: '임시저장할 글을 확인해 주세요.' }, 400);
  const at = now();
  await c.env.DB.prepare("INSERT INTO studio_draft (kind, target, data, updated_at) VALUES ('post', ?, ?, ?) ON CONFLICT(kind, target) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at").bind(target, JSON.stringify({ category: input.category, title: input.title, body: input.body }), at).run();
  return c.json({ updatedAt: at });
});
safety.delete('/draft/post/:target', async c => {
  const target = draftTarget(c.req.param('target'));
  if (target) await c.env.DB.prepare("DELETE FROM studio_draft WHERE kind = 'post' AND target = ?").bind(target).run();
  return c.json({ ok: true });
});
safety.get('/drafts', async c => {
  const rows = await c.env.DB.prepare("SELECT target FROM studio_draft WHERE kind = 'post'").all<{ target: string }>();
  return c.json({ posts: rows.results.map(row => row.target) });
});

// ---------- 백업 ----------
const formatName = 'clover-studio-backup';
type PostMeta = { status: string; pinned: number; cover: string; trashedAt: string | null };
type BackupData = {
  character: CharacterConfig;
  characters: { id: string; config: CharacterConfig; createdAt: string }[];
  banners: { items: Banner[] } | null;
  posts: { id: string; category: string; title: string; body: string; updatedAt: string; meta: PostMeta | null }[];
  home: HomeLayout | null;
};

async function siteId(db: D1Database) {
  const row = await db.prepare("SELECT value FROM studio_meta WHERE key = 'site_id'").first<{ value: string }>();
  if (row) return row.value;
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO studio_meta (key, value) VALUES ('site_id', ?) ON CONFLICT(key) DO NOTHING").bind(id).run();
  return (await db.prepare("SELECT value FROM studio_meta WHERE key = 'site_id'").first<{ value: string }>())?.value ?? id;
}

async function collect(db: D1Database): Promise<BackupData> {
  const [character, extra, bannerRow, posts, home] = await Promise.all([
    readCharacter(db),
    db.prepare('SELECT id, config, created_at AS createdAt FROM chatbot_character ORDER BY created_at, id').all<{ id: string; config: string; createdAt: string }>(),
    db.prepare('SELECT items FROM editorial_banners WHERE id = 1').first<{ items: string }>(),
    db.prepare('SELECT p.id, p.category, p.title, p.body, p.updated_at AS updatedAt, m.post_id AS hasMeta, m.status, m.pinned, m.cover, m.trashed_at AS trashedAt FROM editorial_post p LEFT JOIN editorial_post_meta m ON m.post_id = p.id ORDER BY p.updated_at, p.id').all<Record<string, unknown>>(),
    db.prepare('SELECT config FROM home_layout WHERE id = 1').first<{ config: string }>().catch(() => null),
  ]);
  const characters = extra.results.flatMap(row => { const config = configFrom(JSON.parse(row.config), row.id); return config ? [{ id: row.id, config, createdAt: row.createdAt }] : []; });
  return {
    character,
    characters,
    banners: bannerRow ? { items: JSON.parse(bannerRow.items) as Banner[] } : null,
    posts: posts.results.map(row => ({ id: row.id as string, category: row.category as string, title: row.title as string, body: row.body as string, updatedAt: row.updatedAt as string, meta: row.hasMeta ? { status: row.status as string, pinned: Number(row.pinned), cover: row.cover as string, trashedAt: (row.trashedAt as string | null) ?? null } : null })),
    home: home ? sanitizeLayout(JSON.parse(home.config)) : null,
  };
}

async function buildBackup(db: D1Database) {
  const data = await collect(db);
  return {
    format: formatName, version: 1, siteId: await siteId(db), createdAt: now(),
    imageNotice: '이미지 파일 자체는 이 백업에 들어 있지 않고, 이미지 연결 주소만 담겨 있어요. 이미지 보관함의 원본은 별도로 보존해 주세요.',
    counts: { characters: data.characters.length + 1, posts: data.posts.length, banners: data.banners?.items.length ?? 0 },
    checksum: await sha256(JSON.stringify(data)),
    data,
  };
}

type Parsed = { ok: true; data: BackupData } | { ok: false; error: string };
async function parseBackup(db: D1Database, value: unknown): Promise<Parsed> {
  const fail = (error: string): Parsed => ({ ok: false, error });
  const file = object(value);
  if (!file || file.format !== formatName) return fail('Clover 제작자 백업 파일이 아니에요. 백업 화면에서 내려받은 파일을 선택해 주세요.');
  if (file.version !== 1) return fail('지원하지 않는 백업 버전이에요.');
  const raw = object(file.data);
  if (!raw || typeof file.checksum !== 'string') return fail('백업 파일이 손상됐어요. 내용이 비어 있거나 일부가 빠졌어요.');
  if (file.siteId !== await siteId(db)) return fail('이 사이트에서 만든 백업이 아니에요. 다른 사이트(미리보기와 공개 앱 포함)의 백업은 적용하지 않아요.');
  if (await sha256(JSON.stringify(raw)) !== file.checksum) return fail('백업 파일이 손상됐거나 수정됐어요. 내려받은 원본 파일을 선택해 주세요.');
  const character = configFrom(raw.character);
  if (!character) return fail('주천명 캐릭터 설정이 올바르지 않아요.');
  if (!Array.isArray(raw.characters) || raw.characters.length > maxExtraCharacters || !Array.isArray(raw.posts) || raw.posts.length > maxPosts) return fail('캐릭터나 게시글 수가 허용 범위를 넘어요.');
  const characters: BackupData['characters'] = [];
  for (const entry of raw.characters) {
    const item = object(entry);
    const id = item?.id;
    const config = typeof id === 'string' && isCharacterId(id) && id !== defaultCharacterId ? configFrom(item?.config, id) : undefined;
    if (!config || typeof id !== 'string') return fail('추가 캐릭터 설정 중 올바르지 않은 항목이 있어요.');
    characters.push({ id, config, createdAt: typeof item?.createdAt === 'string' ? item.createdAt : now() });
  }
  const posts: BackupData['posts'] = [];
  for (const entry of raw.posts) {
    const item = object(entry);
    const meta = object(item?.meta);
    if (!item || !isEditorialId(item.id) || !isPostCategory(item.category) || typeof item.title !== 'string' || !item.title.trim() || item.title.length > maxPostTitle || typeof item.body !== 'string' || !item.body.trim() || item.body.length > maxPostBody || typeof item.updatedAt !== 'string') return fail('게시글 중 올바르지 않은 항목이 있어요.');
    if (item.meta !== null && (!meta || (meta.status !== 'public' && meta.status !== 'private') || typeof meta.cover !== 'string' || (meta.trashedAt !== null && typeof meta.trashedAt !== 'string'))) return fail('게시글 공개 상태 정보가 올바르지 않아요.');
    posts.push({ id: item.id, category: item.category, title: item.title, body: item.body, updatedAt: item.updatedAt, meta: meta ? { status: meta.status as string, pinned: meta.pinned ? 1 : 0, cover: meta.cover as string, trashedAt: (meta.trashedAt as string | null) ?? null } : null });
  }
  let banners: BackupData['banners'] = null;
  if (raw.banners !== null && raw.banners !== undefined) {
    const items = parseBanners(object(raw.banners)?.items);
    if (!items) return fail('배너 설정이 올바르지 않아요.');
    banners = { items };
  }
  const home = raw.home === null || raw.home === undefined ? null : sanitizeLayout(raw.home);
  return { ok: true, data: { character, characters, banners, posts, home } };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function compare(current: BackupData, next: BackupData) {
  const withoutTime = (post: BackupData['posts'][number]) => ({ ...post, updatedAt: '' });
  const chars = next.characters, posts = next.posts;
  const oldChar = (id: string) => current.characters.find(other => other.id === id);
  const oldPost = (id: string) => current.posts.find(other => other.id === id);
  const rows = [
    { area: '주천명 캐릭터 설정', add: 0, change: same(current.character, next.character) ? 0 : 1, same: same(current.character, next.character) ? 1 : 0 },
    { area: '추가 캐릭터', add: chars.filter(item => !oldChar(item.id)).length, change: chars.filter(item => oldChar(item.id) && !same(oldChar(item.id)?.config, item.config)).length, same: chars.filter(item => oldChar(item.id) && same(oldChar(item.id)?.config, item.config)).length, note: `백업에 없는 현재 캐릭터 ${current.characters.filter(item => !chars.some(other => other.id === item.id)).length}명은 그대로 둬요.` },
    { area: '게시글', add: posts.filter(item => !oldPost(item.id)).length, change: posts.filter(item => { const old = oldPost(item.id); return old && !same(withoutTime(old), withoutTime(item)); }).length, same: posts.filter(item => { const old = oldPost(item.id); return old && same(withoutTime(old), withoutTime(item)); }).length, note: `백업에 없는 현재 게시글 ${current.posts.filter(item => !posts.some(other => other.id === item.id)).length}개는 그대로 둬요.` },
    { area: '배너', add: 0, change: !next.banners || same(current.banners, next.banners) ? 0 : 1, same: !next.banners || same(current.banners, next.banners) ? 1 : 0, note: next.banners ? undefined : '백업에 배너 설정이 없어 현재 배너를 그대로 둬요.' },
    { area: '홈페이지 레이아웃·테마', add: 0, change: !next.home || same(current.home, next.home) ? 0 : 1, same: !next.home || same(current.home, next.home) ? 1 : 0 },
  ];
  const remain: Record<string, number> = {
    '추가 캐릭터': current.characters.filter(item => !chars.some(other => other.id === item.id)).length,
    '게시글': current.posts.filter(item => !posts.some(other => other.id === item.id)).length,
  };
  return rows.map(row => ({ ...row, remain: remain[row.area] ?? 0 }));
}

safety.get('/backup', async c => {
  const backup = await buildBackup(c.env.DB);
  c.header('content-disposition', `attachment; filename="clover-backup-${backup.createdAt.slice(0, 10)}.json"`);
  return c.json(backup);
});
safety.post('/backup/preview', requireJson, large, async c => {
  const db = c.env.DB;
  const body = await json(c);
  const parsed = await parseBackup(db, body);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const present = await db.prepare(`SELECT ${imagesPresent} AS present`).bind(imageReferences(JSON.stringify(parsed.data))).first<number>('present');
  const blocked = present ? null : '삭제된 이미지가 연결돼 있어 이 백업은 복원할 수 없어요. 이미지를 다시 올리거나 해당 항목을 정리한 백업을 사용해 주세요.';
  return c.json({ rows: compare(await collect(db), parsed.data), blocked, createdAt: (body as { createdAt?: string }).createdAt ?? null });
});

async function applyBackup(db: D1Database, data: BackupData) {
  const current = await buildBackup(db);
  await recordHistory(db, 'restore-point', '', '복원 직전 전체 상태', '백업 복원 직전에 자동으로 보관한 전체 상태', current);
  const statements: D1PreparedStatement[] = [
    db.prepare('INSERT INTO character_studio (id, config) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET config = excluded.config').bind(JSON.stringify(data.character)),
    ...data.characters.map(item => db.prepare('INSERT INTO chatbot_character (id, config, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET config = excluded.config').bind(item.id, JSON.stringify(item.config), item.createdAt)),
    ...data.posts.flatMap(post => [
      db.prepare('INSERT INTO editorial_post (id, category, title, body, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, body = excluded.body, updated_at = excluded.updated_at').bind(post.id, post.category, post.title, post.body, post.updatedAt),
      post.meta ? upsertMeta(db, post.id, post.meta) : db.prepare('DELETE FROM editorial_post_meta WHERE post_id = ?').bind(post.id),
    ]),
  ];
  if (data.banners) statements.push(db.prepare('INSERT INTO editorial_banners (id, revision, items) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, items = excluded.items').bind(crypto.randomUUID(), JSON.stringify(data.banners.items)));
  if (data.home) statements.push(db.prepare('INSERT INTO home_layout (id, config) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET config = excluded.config').bind(JSON.stringify(data.home)), db.prepare("DELETE FROM studio_draft WHERE kind = 'home'"));
  // 한 번에 처리해서 중간에 실패하면 아무것도 바뀌지 않는다.
  await db.batch(statements);
}

safety.post('/backup/restore', requireJson, large, async c => {
  const db = c.env.DB;
  const input = object(await json(c));
  if (input?.confirm !== true) return c.json({ error: '복원 확인이 필요해요.' }, 400);
  const parsed = await parseBackup(db, input.backup);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const present = await db.prepare(`SELECT ${imagesPresent} AS present`).bind(imageReferences(JSON.stringify(parsed.data))).first<number>('present');
  if (!present) return c.json({ error: '백업에 연결된 이미지 중 삭제된 것이 있어 복원하지 않았어요. 현재 데이터는 바뀌지 않았어요. 이미지를 다시 올리거나 해당 항목을 정리한 새 백업을 사용해 주세요.' }, 409);
  try { await applyBackup(db, parsed.data); } catch { return c.json({ error: '복원하지 못했어요. 현재 데이터는 바뀌지 않았어요. 잠시 뒤 다시 시도해 주세요.' }, 500); }
  return c.json({ ok: true });
});

// ---------- 변경 이력 ----------
const kindLabels: Record<string, string> = { home: '홈페이지 설정', post: '게시글', banners: '배너', character: '캐릭터', 'post-deleted': '영구 삭제한 게시글', 'restore-point': '백업 복원 지점' };
safety.get('/history', async c => {
  const rows = await c.env.DB.prepare('SELECT id, kind, target, label, summary, created_at AS createdAt FROM studio_history ORDER BY created_at DESC, id LIMIT 80').all<{ kind: string }>();
  return c.json(rows.results.map(row => ({ ...row, kindLabel: kindLabels[row.kind] ?? row.kind, restorable: row.kind !== 'post-deleted' })));
});
safety.post('/history/:id/restore', async c => {
  const db = c.env.DB;
  const row = await db.prepare('SELECT kind, target, snapshot FROM studio_history WHERE id = ?').bind(c.req.param('id')).first<{ kind: string; target: string; snapshot: string }>();
  if (!row) return c.json({ error: '이 이력을 찾을 수 없어요.' }, 404);
  let snapshot: unknown;
  try { snapshot = JSON.parse(row.snapshot); } catch { return c.json({ error: '이 이력의 내용이 손상돼 복원할 수 없어요.' }, 409); }
  if (row.kind === 'home') {
    const layout = sanitizeLayout(snapshot);
    await db.prepare("INSERT INTO studio_draft (kind, target, data, updated_at) VALUES ('home', '', ?, ?) ON CONFLICT(kind, target) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at").bind(JSON.stringify(layout), now()).run();
    return c.json({ ok: true, message: '이전 홈 설정을 임시저장본으로 불러왔어요. 홈페이지 꾸미기에서 확인하고 공개 반영해 주세요.' });
  }
  if (row.kind === 'post') {
    const old = object(snapshot);
    const current = await db.prepare('SELECT title, body FROM editorial_post WHERE id = ?').bind(row.target).first<{ title: string; body: string }>();
    if (!old || typeof old.title !== 'string' || typeof old.body !== 'string' || !current) return c.json({ error: '이 게시글은 지금 없어서 복원할 수 없어요.' }, 409);
    const result = await db.prepare(`UPDATE editorial_post SET title = ?, body = ?, updated_at = ? WHERE id = ? AND ${imagesPresent}`).bind(old.title, old.body, now(), row.target, imageReferences(old.body)).run();
    if (!result.meta.changes) return c.json({ error: missingArtwork }, 409);
    await recordHistory(db, 'post', row.target, `게시글: ${current.title}`, `복원 전 상태 — ${describePostChange(current, { title: old.title, body: old.body })}`, current);
    return c.json({ ok: true, message: '게시글을 이전 내용으로 복원했어요. 복원 전 내용도 이력에 남았어요.' });
  }
  if (row.kind === 'banners') {
    const items = parseBanners(snapshot);
    const current = await db.prepare('SELECT items FROM editorial_banners WHERE id = 1').first<{ items: string }>();
    if (!items) return c.json({ error: '이 배너 이력은 지금 형식으로 복원할 수 없어요.' }, 409);
    const posts = new Set((await db.prepare('SELECT id FROM editorial_post').all<{ id: string }>()).results.map(post => post.id));
    const extra = new Set((await db.prepare('SELECT id FROM chatbot_character').all<{ id: string }>()).results.map(item => item.id));
    const restored = items.map(item => {
      const post = item.postId && posts.has(item.postId) ? item.postId : null;
      const character = item.characterId && post && (item.characterId === defaultCharacterId || extra.has(item.characterId)) ? item.characterId : null;
      return { ...item, postId: post, characterId: character };
    });
    const result = await db.prepare(`INSERT INTO editorial_banners (id, revision, items) SELECT 1, ?, ? WHERE ${imagesPresent} ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, items = excluded.items`).bind(crypto.randomUUID(), JSON.stringify(restored), imageReferences(...restored.map(item => item.image))).run();
    if (!result.meta.changes) return c.json({ error: missingArtwork }, 409);
    if (current) { const before = JSON.parse(current.items) as Banner[]; await recordHistory(db, 'banners', '', '배너 설정', `복원 전 상태 — ${describeBannerChange(before, restored)}`, before); }
    return c.json({ ok: true, message: '배너를 이전 상태로 복원했어요. 삭제된 게시글·캐릭터 연결은 풀어서 가져왔어요.' });
  }
  if (row.kind === 'character') {
    const id = row.target;
    const config = configFrom(snapshot, id);
    const extraRow = id === defaultCharacterId ? undefined : await db.prepare('SELECT config FROM chatbot_character WHERE id = ?').bind(id).first<{ config: string }>();
    const previous = id === defaultCharacterId ? await readCharacter(db) : extraRow ? configFrom(JSON.parse(extraRow.config), id) : undefined;
    if (!config || !previous) return c.json({ error: '이 캐릭터는 지금 없어서 복원할 수 없어요.' }, 409);
    const statement = id === defaultCharacterId
      ? db.prepare(`INSERT INTO character_studio (id, config) SELECT 1, ? WHERE ${imagesPresent} ON CONFLICT(id) DO UPDATE SET config = excluded.config`).bind(JSON.stringify(config), characterImageReferences(config))
      : db.prepare(`UPDATE chatbot_character SET config = ? WHERE id = ? AND ${imagesPresent}`).bind(JSON.stringify(config), id, characterImageReferences(config));
    const result = await statement.run();
    if (!result.meta.changes) return c.json({ error: missingArtwork }, 409);
    await recordHistory(db, 'character', id, `캐릭터: ${previous.name}`, `복원 전 상태 — ${describeCharacterChange(previous as unknown as Record<string, unknown>, config as unknown as Record<string, unknown>)}`, previous);
    return c.json({ ok: true, message: '캐릭터 설정을 복원했어요. 채팅 기록은 그대로예요.' });
  }
  if (row.kind === 'restore-point') {
    const parsed = await parseBackup(db, snapshot);
    if (!parsed.ok) return c.json({ error: parsed.error }, 409);
    try { await applyBackup(db, parsed.data); } catch { return c.json({ error: '복원하지 못했어요. 현재 데이터는 바뀌지 않았어요.' }, 500); }
    return c.json({ ok: true, message: '복원 직전 상태로 되돌렸어요.' });
  }
  return c.json({ error: '이 종류의 이력은 복원을 지원하지 않아요. 영구 삭제한 게시글은 내용 확인용으로만 남겨요.' }, 409);
});

// ---------- 데이터 점검 ----------
type Finding = { level: 'ok' | 'warn' | 'error'; area: string; subject: string; problem: string; fix: string };
safety.get('/integrity', async c => {
  const db = c.env.DB;
  const findings: Finding[] = [];
  const add = (level: Finding['level'], area: string, subject: string, problem: string, fix: string) => findings.push({ level, area, subject, problem, fix });
  const data = await collect(db);
  const imageIds = new Set((await db.prepare('SELECT id FROM artwork_image').all<{ id: string }>()).results.map(row => row.id));
  const pattern = new RegExp(`${artworkPrefix}(${artworkIdPattern})(?![a-f0-9-])`, 'g');
  const missing = (value: string) => [...new Set([...value.matchAll(pattern)].map(match => match[1]))].filter(id => !imageIds.has(id));
  const posts = new Map(data.posts.map(post => [post.id, post]));
  const characterIds = new Set([defaultCharacterId, ...data.characters.map(item => item.id)]);

  const configs: [string, CharacterConfig][] = [[defaultCharacterId, data.character], ...data.characters.map(item => [item.id, item.config] as [string, CharacterConfig])];
  let characterProblems = 0;
  for (const [, config] of configs) {
    const name = config.name || '이름 없는 캐릭터';
    for (const [field, value] of [['이름', config.name], ['캐릭터 설정', config.prompt], ['첫 장면 지문', config.opening.scene], ['첫 장면 대사', config.opening.dialogue]] as const) {
      if (!value.trim()) { characterProblems++; add('error', '캐릭터', name, `필수 항목 '${field}'이 비어 있어요.`, '캐릭터 관리에서 해당 항목을 채워 저장해 주세요.'); }
    }
    const gone = missing(JSON.stringify(config));
    if (gone.length) { characterProblems++; add('error', '캐릭터', name, `이미지 보관함에 없는 이미지 ${gone.length}개를 가리켜요.`, '캐릭터 관리의 이미지 항목에서 다른 이미지로 바꿔 주세요.'); }
    if (!config.avatar) { characterProblems++; add('warn', '캐릭터', name, '프로필 이미지가 없어요.', '캐릭터 이미지 탭에서 프로필을 지정하면 좋아요.'); }
  }
  if (!characterProblems) add('ok', '캐릭터', `${configs.length}명`, '캐릭터 설정과 이미지 연결이 모두 정상이에요.', '');

  let postProblems = 0;
  for (const post of data.posts) {
    const gone = missing(post.body + (post.meta?.cover ?? ''));
    if (gone.length) { postProblems++; add('error', '게시글', post.title, `이미지 보관함에 없는 이미지 ${gone.length}개가 들어 있어요.`, '게시글을 열어 삭제된 이미지를 빼거나 다른 이미지로 바꿔 주세요.'); }
    if (post.meta?.trashedAt) { postProblems++; add('warn', '게시글', post.title, '휴지통에 있어요.', '필요 없으면 영구 삭제하고, 필요하면 복구해 주세요.'); }
  }
  if (!postProblems) add('ok', '게시글', `${data.posts.length}개`, '게시글과 이미지 연결이 정상이에요.', '');

  let bannerProblems = 0;
  if (!data.banners) add('ok', '배너', '기본 배너', '배너를 따로 저장하지 않아 기본 배너를 써요.', '');
  else {
    const items = data.banners.items, seenCharacters = new Set<string>();
    if (!items.some(item => item.id === 'original')) { bannerProblems++; add('error', '배너', '기본 배너', '기본 배너가 없어요.', '배너 관리에서 저장을 다시 해 주세요.'); }
    if (new Set(items.map(item => item.id)).size !== items.length) { bannerProblems++; add('error', '배너', '배너 순서', '같은 배너가 중복돼 있어요.', '배너 관리에서 중복된 배너를 삭제해 주세요.'); }
    if (items.length && items.every(item => item.hidden)) { bannerProblems++; add('warn', '배너', '배너 표시', '모든 배너가 숨겨져 있어서 홈과 서재에 배너가 보이지 않아요.', '보여 줄 배너의 숨김을 풀어 주세요.'); }
    for (const item of items) {
      if (missing(item.image).length) { bannerProblems++; add('error', '배너', item.title, '배너 이미지가 이미지 보관함에 없어요.', '배너 이미지를 다른 이미지로 바꿔 주세요.'); }
      if (item.postId) {
        const post = posts.get(item.postId);
        if (!post) { bannerProblems++; add('error', '배너', item.title, '연결된 게시글이 없어요(삭제됨).', '배너 관리에서 다른 게시글로 바꾸거나 연결을 풀어 주세요.'); }
        else if (post.meta?.trashedAt) { bannerProblems++; add('error', '배너', item.title, '연결된 게시글이 휴지통에 있어요.', '게시글을 복구하거나 배너 연결을 풀어 주세요.'); }
        else if (post.meta?.status === 'private') { bannerProblems++; add('warn', '배너', item.title, '연결된 게시글이 비공개라서 방문자는 열 수 없어요.', '게시글을 공개로 바꾸거나 연결을 풀어 주세요.'); }
        else if (post.category !== 'banner') { bannerProblems++; add('warn', '배너', item.title, '배너 포스트가 아닌 글에 연결돼 있어요.', '배너 포스트 종류의 글로 연결해 주세요.'); }
      }
      if (item.characterId) {
        if (!characterIds.has(item.characterId)) { bannerProblems++; add('error', '배너', item.title, '연결된 캐릭터가 없어요.', '배너 관리에서 캐릭터 연결을 풀거나 다른 캐릭터로 바꿔 주세요.'); }
        else if (seenCharacters.has(item.characterId)) { bannerProblems++; add('error', '배너', item.title, '같은 캐릭터가 여러 배너에 연결돼 있어요.', '캐릭터마다 배너 하나만 연결해 주세요.'); }
        seenCharacters.add(item.characterId);
      }
    }
    if (!bannerProblems) add('ok', '배너', `${items.length}개`, '배너 순서와 연결이 정상이에요.', '');
  }

  const homeRow = await db.prepare('SELECT config FROM home_layout WHERE id = 1').first<{ config: string }>().catch(() => null);
  if (!homeRow) add('ok', '홈페이지 설정', '기본 홈', '저장된 홈 설정이 없어 기본 홈을 보여 줘요.', '');
  else {
    try {
      const raw = JSON.parse(homeRow.config) as { order?: unknown };
      const order = Array.isArray(raw.order) ? raw.order : [];
      if (new Set(order).size !== order.length) add('warn', '홈페이지 설정', '섹션 순서', '섹션 순서에 중복된 값이 있어요(표시할 땐 자동으로 정리돼요).', '홈 레이아웃에서 순서를 확인하고 다시 공개 반영해 주세요.');
      else if (!same(sanitizeLayout(raw), raw)) add('warn', '홈페이지 설정', '설정값', '올바르지 않은 값이 있어 일부는 기본값으로 대체돼 표시돼요.', '홈페이지 꾸미기에서 값을 확인하고 다시 공개 반영해 주세요.');
      else add('ok', '홈페이지 설정', '레이아웃·테마', '홈 설정값이 모두 올바른 상태예요.', '');
    } catch { add('error', '홈페이지 설정', '설정값', '저장된 홈 설정을 읽을 수 없어 기본 홈을 보여 줘요.', '홈페이지 꾸미기에서 다시 저장(공개 반영)해 주세요.'); }
  }
  if (await homeDraft(db)) add('warn', '홈페이지 설정', '임시저장본', '공개 반영하지 않은 임시저장본이 있어요.', '홈페이지 꾸미기에서 확인한 뒤 공개 반영하거나 버려 주세요.');

  const folders = new Set((await db.prepare('SELECT id FROM artwork_folder').all<{ id: string }>()).results.map(row => row.id));
  const orphanImages = (await db.prepare('SELECT label FROM artwork_image WHERE folder_id IS NOT NULL AND folder_id NOT IN (SELECT id FROM artwork_folder)').all<{ label: string }>()).results;
  const parents = (await db.prepare('SELECT folder_id AS id, parent_id AS parent FROM artwork_folder_parent').all<{ id: string; parent: string }>()).results.filter(row => !folders.has(row.id) || !folders.has(row.parent));
  const empty = (await db.prepare('SELECT label FROM artwork_image i WHERE NOT EXISTS (SELECT 1 FROM artwork_bytes b WHERE b.image_id = i.id)').all<{ label: string }>()).results;
  for (const row of orphanImages) add('error', '이미지 폴더', row.label, '없는 폴더에 들어 있어요.', '이미지 보관함에서 다른 폴더로 옮겨 주세요.');
  for (const row of parents) add('error', '이미지 폴더', row.id, '상위 폴더 정보가 잘못됐어요.', '폴더를 새로 만들어 이미지를 옮긴 뒤 정리해 주세요.');
  for (const row of empty) add('error', '이미지 폴더', row.label, '이미지 파일 내용이 비어 있어요.', '해당 이미지를 다시 올려 주세요.');
  if (!orphanImages.length && !parents.length && !empty.length) add('ok', '이미지 폴더', `이미지 ${imageIds.size}개`, '폴더 참조와 이미지 파일이 정상이에요.', '');

  const level = findings.some(item => item.level === 'error') ? 'error' : findings.some(item => item.level === 'warn') ? 'warn' : 'ok';
  return c.json({ level, checkedAt: now(), findings, note: '이 점검은 데이터를 자동으로 고치거나 지우지 않아요.' });
});
