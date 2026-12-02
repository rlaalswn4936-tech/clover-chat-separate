import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { defaultCharacter, defaultCharacterId, defaultCharacterName, defaultDisplay, imageAddress, isCharacterId, maxAssets, maxCharacterName, maxExtraCharacters, type CharacterConfig, type SceneArtwork, type StoryAsset } from '../src/story';
import { displayImage } from '../src/clover-images';
import type { Bindings } from './lib';
import { recordHistory, describeCharacterChange } from './history';
import { accountCreator } from './account';
import { imageReferences, imagesPresent, missingArtwork } from './artwork-references';
import { isArtworkAddress } from '../src/artwork';

export const defaultPrompt = '';
export const defaultConfig: CharacterConfig = { ...defaultCharacter, prompt: defaultPrompt, assets: [] };

export function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function text(value: unknown, max: number) {
  return typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
}

function displayFrom(value: unknown) {
  if (value === undefined) return defaultDisplay; // Existing settings predate these fields.
  const input = object(value);
  if (!input) return;
  const artwork = (value: unknown) => imageAddress(text(value, 1000));
  const coverImage = artwork(input.coverImage), bannerImage = artwork(input.bannerImage);
  const coverAlt = text(input.coverAlt, 160), bannerLabel = text(input.bannerLabel, 24), bannerTitle = text(input.bannerTitle, 36);
  if (coverImage && bannerImage && coverAlt && bannerLabel && bannerTitle) return { coverImage, coverAlt, bannerImage, bannerLabel, bannerTitle };
}

export function configFrom(value: unknown, id = defaultCharacterId): CharacterConfig | undefined {
  const input = object(value);
  const opening = object(input?.opening);
  const scene = text(opening?.scene, 400), dialogue = text(opening?.dialogue, 400);
  const prompt = text(input?.prompt, 5000), rawAvatar = text(input?.avatar, 1000);
  const avatar = imageAddress(rawAvatar);
  const name = id === defaultCharacterId ? defaultCharacterName : text(input?.name, maxCharacterName);
  if (!input || !name || /[\r\n\t]/.test(name) || !scene || !dialogue || (id !== defaultCharacterId && !prompt) || typeof input.prompt !== 'string' || input.prompt.trim().length > 5000 || typeof input.avatar !== 'string' || (id === defaultCharacterId ? !avatar : input.avatar.trim() && !avatar) || !Array.isArray(input.assets) || input.assets.length > maxAssets) return;
  const assets: StoryAsset[] = [];
  const ids = new Set<string>();
  for (const item of input.assets) {
    const asset = object(item);
    const id = text(asset?.id, 60), url = imageAddress(text(asset?.url, 1000));
    const alt = text(asset?.alt, 160), trigger = text(asset?.trigger, 300);
    if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id) || ids.has(id) || !url || !alt || !trigger || (asset?.use !== undefined && asset.use !== 'standing')) return;
    ids.add(id);
    assets.push({ id, url, alt, trigger, use: asset?.use });
  }
  const sceneArtwork: SceneArtwork = {};
  if (input.sceneArtwork !== undefined) {
    const fields = object(input.sceneArtwork);
    if (!fields) return;
    for (const key of ['background', 'standing'] as const) {
      if (fields[key] === undefined) continue;
      const item = object(fields[key]);
      const url = imageAddress(text(item?.url, 1000)), alt = text(item?.alt, 160);
      if (!url || !alt) return;
      sceneArtwork[key] = { url, alt };
    }
  }
  const display = displayFrom(input.display);
  if (!display) return;
  return { id, name, opening: { scene, dialogue }, prompt, avatar, assets, display, sceneArtwork };
}

export function characterImageReferences(config: CharacterConfig) {
  return imageReferences(config.avatar, config.sceneArtwork?.background?.url ?? '', config.sceneArtwork?.standing?.url ?? '', ...config.assets.map(item => item.url), ...(config.id === defaultCharacterId ? [config.display.coverImage, config.display.bannerImage] : []));
}

export async function readCharacter(db: D1Database) {
  const row = await db.prepare('SELECT config FROM character_studio WHERE id = 1').first<{ config: string }>();
  return row ? configFrom(JSON.parse(row.config)) ?? defaultConfig : defaultConfig;
}

export async function findCharacter(db: D1Database, id: string) {
  if (id === defaultCharacterId) return readCharacter(db);
  if (!isCharacterId(id)) return undefined;
  const row = await db.prepare('SELECT config FROM chatbot_character WHERE id = ?').bind(id).first<{ config: string }>();
  return row ? configFrom(JSON.parse(row.config), id) : undefined;
}

export function publicCharacter({ id, name, opening, avatar, display, sceneArtwork }: CharacterConfig) {
  return { id, name, opening, avatar, display, sceneArtwork };
}

export async function listCharacters(db: D1Database) {
  const [first, rows] = await Promise.all([
    readCharacter(db),
    db.prepare(`SELECT id, json_extract(config, '$.name') AS name, json_extract(config, '$.avatar') AS avatar, substr(json_extract(config, '$.opening.dialogue'), 1, 80) AS intro FROM chatbot_character ORDER BY created_at, id LIMIT ?`).bind(maxExtraCharacters).all<{ id: string; name: string; avatar: string; intro: string | null }>(),
  ]);
  return [{ id: first.id, name: first.name, avatar: first.avatar, intro: first.opening.dialogue.slice(0, 80) }, ...rows.results.map(item => ({ ...item, intro: item.intro ?? '', avatar: typeof item.avatar === 'string' ? displayImage(item.avatar) : '' }))];
}

export const requireCreator: MiddlewareHandler<{ Bindings: Bindings }> = async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (await accountCreator(c.req.header('authorization'))) return next();
  return c.json({ error: '지정된 제작자 계정으로 로그인해 주세요.' }, 401);
};

export const studio = new Hono<{ Bindings: Bindings }>();
studio.get('/session', async c => {
  c.header('Cache-Control', 'no-store');
  return c.json({ active: await accountCreator(c.req.header('authorization')) });
});

studio.get('/character', requireCreator, async c => c.json(await readCharacter(c.env.DB)));
studio.put('/character', requireCreator, bodyLimit({ maxSize: 65_536 }), async c => {
  if (!(c.req.header('content-type') ?? '').startsWith('application/json')) return c.json({ error: '편집 화면에서 다시 시도해 주세요.' }, 415);
  const config = configFrom(await c.req.json<unknown>().catch(() => null));
  if (!config) return c.json({ error: '필수 항목을 채우고 앱 내 이미지 또는 공개 HTTPS 이미지 주소를 선택해 주세요.' }, 400);
  const db = c.env.DB;
  // The older fallback banner no longer participates after the editable banner collection exists.
  if (isArtworkAddress(config.display.bannerImage) && await db.prepare('SELECT 1 FROM editorial_banners WHERE id = 1').first()) config.display = { ...config.display, bannerImage: defaultDisplay.bannerImage };
  const previous = await readCharacter(db);
  const result = await db.prepare(`INSERT INTO character_studio (id, config) SELECT 1, ? WHERE ${imagesPresent} ON CONFLICT(id) DO UPDATE SET config = excluded.config`).bind(JSON.stringify(config), characterImageReferences(config)).run();
  if (result.meta.changes) await recordHistory(db, 'character', defaultCharacterId, `캐릭터: ${previous.name}`, describeCharacterChange(previous, config), previous);
  return result.meta.changes ? c.json(config) : c.json({ error: missingArtwork }, 409);
});

studio.get('/characters/:id', requireCreator, async c => {
  const config = await findCharacter(c.env.DB, c.req.param('id'));
  return config ? c.json(config) : c.json({ error: '이 캐릭터를 찾을 수 없어요.' }, 404);
});

studio.post('/characters', requireCreator, bodyLimit({ maxSize: 65_536 }), async c => {
  if (!(c.req.header('content-type') ?? '').startsWith('application/json')) return c.json({ error: '편집 화면에서 다시 시도해 주세요.' }, 415);
  const id = crypto.randomUUID();
  const config = configFrom(await c.req.json<unknown>().catch(() => null), id);
  if (!config) return c.json({ error: '캐릭터 이름과 필수 항목, 이미지 주소를 확인해 주세요.' }, 400);
  const result = await c.env.DB.prepare(`INSERT INTO chatbot_character (id, config) SELECT ?, ? WHERE (SELECT COUNT(*) FROM chatbot_character) < ? AND ${imagesPresent}`).bind(id, JSON.stringify(config), maxExtraCharacters, characterImageReferences(config)).run();
  return result.meta.changes ? c.json(config, 201) : c.json({ error: `삭제된 이미지가 연결돼 있거나 추가 캐릭터 ${maxExtraCharacters}명에 도달했어요.` }, 409);
});

studio.put('/characters/:id', requireCreator, bodyLimit({ maxSize: 65_536 }), async c => {
  if (!(c.req.header('content-type') ?? '').startsWith('application/json')) return c.json({ error: '편집 화면에서 다시 시도해 주세요.' }, 415);
  const id = c.req.param('id');
  if (!isCharacterId(id) || id === defaultCharacterId) return c.json({ error: '이 캐릭터를 찾을 수 없어요.' }, 404);
  const config = configFrom(await c.req.json<unknown>().catch(() => null), id);
  if (!config) return c.json({ error: '캐릭터 이름과 필수 항목, 이미지 주소를 확인해 주세요.' }, 400);
  const previous = await findCharacter(c.env.DB, id);
  const result = await c.env.DB.prepare(`UPDATE chatbot_character SET config = ? WHERE id = ? AND ${imagesPresent}`).bind(JSON.stringify(config), id, characterImageReferences(config)).run();
  if (result.meta.changes) {
    if (previous) await recordHistory(c.env.DB, 'character', id, `캐릭터: ${previous.name}`, describeCharacterChange(previous, config), previous);
    return c.json(config);
  }
  return await findCharacter(c.env.DB, id) ? c.json({ error: missingArtwork }, 409) : c.json({ error: '이 캐릭터를 찾을 수 없어요.' }, 404);
});

studio.delete('/characters/:id', requireCreator, async c => {
  const id = c.req.param('id');
  if (!isCharacterId(id) || id === defaultCharacterId) return c.json({ error: '이 캐릭터는 삭제할 수 없어요.' }, 404);
  const db = c.env.DB;
  if (!await findCharacter(db, id)) return c.json({ error: '이 캐릭터를 찾을 수 없어요.' }, 404);
  const row = await db.prepare('SELECT revision, items FROM editorial_banners WHERE id = 1').first<{ revision: string; items: string }>();
  const statements = [db.prepare('DELETE FROM chatbot_character WHERE id = ?').bind(id)];
  if (row) {
    // Banners keep their post link; only the link to the removed character is cleared.
    const items = (JSON.parse(row.items) as { characterId?: string | null }[]).map(item => item.characterId === id ? { ...item, characterId: null } : item);
    statements.push(db.prepare('UPDATE editorial_banners SET revision = ?, items = ? WHERE id = 1').bind(crypto.randomUUID(), JSON.stringify(items)));
  }
  await db.batch(statements);
  return c.json({ ok: true });
});
