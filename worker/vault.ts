import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { object, text } from './character';
import { rateLimited, sha256, type Bindings } from './lib';

const missing = '이 코드로 저장된 대화를 찾지 못했어요. 코드를 확인해 주세요.';
const validSeal = /^[A-Za-z0-9_-]{38,16000}$/;
const validTurnSeal = /^[A-Za-z0-9_-]{38,32000}$/;
const validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
type Vault = { Bindings: Bindings; Variables: { vault: string } };
export const vault = new Hono<Vault>();
const maxContextSeal = 900_000;

const jsonRequest: MiddlewareHandler<Vault> = async (c, next) => {
  if (!(c.req.header('content-type') ?? '').startsWith('application/json')) return c.json({ error: '다시 시도해 주세요.' }, 415);
  return next();
};
vault.use('*', async (c, next) => {
  const token = c.req.header('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token) return c.json({ error: missing }, 404);
  c.set('vault', await sha256(`vault-v1:${token}`));
  return next();
});

vault.post('/open', jsonRequest, bodyLimit({ maxSize: 18_000 }), async c => {
  const input = object(await c.req.json<unknown>().catch(() => null));
  const opening = text(input?.opening, 16000);
  if (!validSeal.test(opening)) return c.json({ error: '시작 장면을 저장하지 못했어요.' }, 400);
  if (await rateLimited(c, 'vault-create', 10, 60)) return c.json({ error: '잠시 뒤 백업을 다시 시도해 주세요.' }, 429);
  await c.env.DB.prepare('INSERT INTO story_vault (id, sealed_opening) VALUES (?, ?) ON CONFLICT(id) DO NOTHING').bind(c.get('vault'), opening).run();
  return c.json({ ok: true });
});

vault.get('/turns', async c => {
  const id = c.get('vault');
  const after = Number(c.req.query('after') ?? '0');
  if (!Number.isSafeInteger(after) || after < 0) return c.json({ error: '다시 불러와 주세요.' }, 400);
  const [header, { results }] = await c.env.DB.batch<{ opening?: string; seq?: number; turn?: string; sealed?: string }>([
    c.env.DB.prepare('SELECT sealed_opening AS opening FROM story_vault WHERE id = ?').bind(id),
    c.env.DB.prepare('SELECT seq, turn, sealed FROM story_vault_turn WHERE vault = ? AND seq > ? ORDER BY seq LIMIT 51').bind(id, after),
  ]);
  const opening = header.results[0]?.opening;
  if (typeof opening !== 'string') return c.json({ error: missing }, 404);
  return c.json({ opening, turns: results.slice(0, 50), more: results.length > 50 });
});

vault.post('/turns', jsonRequest, bodyLimit({ maxSize: 390_000 }), async c => {
  const input = object(await c.req.json<unknown>().catch(() => null));
  const list = input?.turns;
  if (!Array.isArray(list) || list.length < 1 || list.length > 12) return c.json({ error: '기록을 저장하지 못했어요.' }, 400);
  const records: { turn: string; sealed: string }[] = [];
  for (const item of list) {
    const row = object(item);
    const turn = text(row?.turn, 36), sealed = row?.sealed;
    if (!validId.test(turn) || typeof sealed !== 'string' || !validTurnSeal.test(sealed)) return c.json({ error: '기록을 저장하지 못했어요.' }, 400);
    records.push({ turn, sealed });
  }
  const id = c.get('vault');
  if (!await c.env.DB.prepare('SELECT 1 FROM story_vault WHERE id = ?').bind(id).first()) return c.json({ error: missing }, 404);
  await c.env.DB.batch(records.map(({ turn, sealed }) => c.env.DB.prepare('INSERT INTO story_vault_turn (vault, turn, sealed) VALUES (?, ?, ?) ON CONFLICT(vault, turn) DO NOTHING').bind(id, turn, sealed)));
  return c.json({ ok: true });
});

vault.get('/context', async c => {
  const id = c.get('vault');
  const row = await c.env.DB.prepare('SELECT x.version, x.sealed FROM story_vault v LEFT JOIN story_vault_context x ON x.vault = v.id WHERE v.id = ?').bind(id).first<{ version: string | null; sealed: string | null }>();
  if (!row) return c.json({ error: missing }, 404);
  return c.json(row.version === c.req.query('known') ? { version: row.version } : row);
});

vault.post('/context', jsonRequest, bodyLimit({ maxSize: maxContextSeal + 256 }), async c => {
  const input = object(await c.req.json<unknown>().catch(() => null));
  const sealed = input?.sealed;
  const prior = input?.version;
  if (typeof sealed !== 'string' || sealed.length < 38 || sealed.length > maxContextSeal || !/^[A-Za-z0-9_-]+$/.test(sealed) || !(prior === null || (typeof prior === 'string' && validId.test(prior)))) return c.json({ error: '프로필과 기억을 백업하지 못했어요.' }, 400);
  const id = c.get('vault'), version = crypto.randomUUID();
  const result = prior === null
    ? await c.env.DB.prepare('INSERT INTO story_vault_context (vault, version, sealed) SELECT id, ?, ? FROM story_vault WHERE id = ? ON CONFLICT(vault) DO NOTHING').bind(version, sealed, id).run()
    : await c.env.DB.prepare('UPDATE story_vault_context SET version = ?, sealed = ? WHERE vault = ? AND version = ?').bind(version, sealed, id, prior).run();
  return result.meta.changes === 1 ? c.json({ version }) : c.json({ conflict: true });
});
