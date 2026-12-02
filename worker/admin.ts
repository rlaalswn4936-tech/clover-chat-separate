import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { supabasePublishable, supabaseUrl } from '../src/account-config';
import type { Bindings } from './lib';

export const creatorAdmin = new Hono<{ Bindings: Bindings }>();

async function rpc(authorization: string | undefined, name: string, body: unknown) {
  if (!authorization || !/^Bearer [\w.-]{20,4096}$/.test(authorization)) return { status: 401 as const };
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
      headers: { authorization, apikey: supabasePublishable, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    if (response.status === 401) return { status: 401 as const };
    if (response.status === 403 || (response.status === 400 && (await response.clone().text()).includes('42501'))) return { status: 403 as const };
    if (!response.ok) return { status: 502 as const };
    return { status: 200 as const, data: await response.json() as unknown };
  } catch { return { status: 502 as const }; }
}

const messages = { 401: '로그인이 필요해요.', 403: '최상위 관리자만 쓸 수 있어요.', 502: '권한 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.' } as const;
function respond(c: { json: (body: unknown, status?: 200 | 401 | 403 | 502) => Response }, result: Awaited<ReturnType<typeof rpc>>) {
  return result.status === 200 ? c.json(result.data) : c.json({ error: messages[result.status] }, result.status);
}

creatorAdmin.use('*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next(); });
creatorAdmin.get('/session', async c => {
  const r = await rpc(c.req.header('authorization'), 'clover_is_root', {});
  return c.json({ root: r.status === 200 && r.data === true });
});
creatorAdmin.get('/creators', async c => respond(c, await rpc(c.req.header('authorization'), 'clover_creator_list', {})));
creatorAdmin.get('/audit', async c => respond(c, await rpc(c.req.header('authorization'), 'clover_creator_audit', {})));
creatorAdmin.get('/accounts', async c => respond(c, await rpc(c.req.header('authorization'), 'clover_account_search', { term: c.req.query('q') ?? '' })));
creatorAdmin.post('/set', bodyLimit({ maxSize: 1024 }), async c => {
  const body = await c.req.json<{ target?: unknown; creator?: unknown }>().catch(() => null);
  if (!body || typeof body.target !== 'string' || !/^[0-9a-f-]{36}$/.test(body.target) || typeof body.creator !== 'boolean') return c.json({ error: '요청을 확인해 주세요.' }, 400);
  const r = await rpc(c.req.header('authorization'), 'clover_creator_set', { target: body.target, make_creator: body.creator });
  if (r.status === 200 && r.data === 'root') return c.json({ error: '최상위 관리자 계정은 바꿀 수 없어요.' }, 403);
  if (r.status === 200 && r.data === 'missing') return c.json({ error: '찾을 수 없는 계정이에요.' }, 404);
  return respond(c, r);
});
