// Real Supabase RLS/storage + browser smoke test. Use a test-only confirmed account per run.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || '/usr/local/lib/node_modules/playwright');
const url = process.env.CLOVER_TEST_SUPABASE_URL;
const key = process.env.CLOVER_TEST_PUBLISHABLE;
const secret = process.env.CLOVER_TEST_ADMIN;
const management = process.env.CLOVER_TEST_MANAGEMENT;
const host = process.env.CLOVER_TEST_APP || 'http://localhost:5173';
assert.ok(url && key && secret, 'Clover preview test credentials are required');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const admin = createClient(url, secret, opts);
const users = [];
const assets = [];
const publicAssets = [];
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const byStatus = async (response) => { assert.ok(response.ok, `HTTP ${response.status}`); return response.json(); };
const ok = ({ data, error }) => { assert.equal(error, null, error?.message); return data; };

async function fixtureSql(query) {
  const project = new URL(url).hostname.split('.')[0];
  return byStatus(await fetch(`https://api.supabase.com/v1/projects/${project}/database/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${management}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }),
  }));
}

async function isolatedStudio(context) {
  const bundle = await build({ entryPoints: ['worker/index.ts'], bundle: true, write: false, format: 'esm', logLevel: 'silent' });
  const { default: app } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('schema.sql', 'utf8'));
  const DB = { prepare(query, ...args) {
    const s = sql.prepare(query);
    return { bind: (...values) => DB.prepare(query, ...values), first: async field => { const row = s.get(...args); return (field ? row?.[field] : row) ?? null; }, all: async () => ({ results: s.all(...args) }), run: async () => ({ meta: s.run(...args) }) };
  } };
  await context.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/studio/') && path !== '/api/story/character') return route.continue();
    const response = await app.fetch(new Request(request.url(), { method: request.method(), headers: await request.allHeaders(), body: request.postDataBuffer() }), { DB });
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
  return sql;
}

async function newUser() {
  const email = `clover-test-${crypto.randomUUID()}@example.org`, password = crypto.randomUUID();
  const { user } = ok(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
  users.push(user.id);
  const client = createClient(url, key, opts);
  const { session } = ok(await client.auth.signInWithPassword({ email, password }));
  return { email, password, id: user.id, client, token: session.access_token };
}

async function legacyLogin(page, user) {
  await page.getByRole('button', { name: '기존 이메일 계정 연결', exact: true }).click();
  await page.getByRole('textbox', { name: '이메일' }).fill(user.email);
  await page.getByLabel('비밀번호', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: '이메일로 로그인' }).click();
  await page.getByText(user.email, { exact: true }).first().waitFor();
}

async function login(page, user) {
  await page.getByLabel('아이디', { exact: true }).fill(user.username.toUpperCase());
  await page.getByLabel('비밀번호', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await page.getByText(user.username, { exact: true }).first().waitFor();
}

async function signup(page) {
  const username = `test_${crypto.randomUUID().slice(0, 12).replace('-', '_')}`;
  const password = crypto.randomUUID();
  await page.goto(`${host}/account`);
  await page.getByRole('button', { name: '새 계정 만들기' }).click();
  await page.getByLabel('아이디', { exact: true }).fill(username);
  await page.getByRole('button', { name: '중복 확인' }).click();
  await page.getByText('사용할 수 있는 아이디예요.').waitFor();
  await page.getByLabel('복구용 이메일', { exact: true }).fill(`${username}@example.test`);
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByLabel('비밀번호 확인', { exact: true }).fill(password);
  const response = page.waitForResponse(res => res.url().endsWith('/functions/v1/clover-recovery-v2') && res.request().method() === 'POST');
  await page.getByRole('button', { name: '가입하기', exact: true }).click();
  assert.equal((await response).status(), 201);
  await page.getByText(/계정을 만들고|계정을 만들었지만/).waitFor();
  const tokenResponse = page.waitForResponse(res => res.url().endsWith('/functions/v1/clover-account') && res.request().method() === 'POST');
  await login(page, { username, password });
  const { access_token, refresh_token } = await (await tokenResponse).json();
  const client = createClient(url, key, opts);
  const { user } = ok(await client.auth.setSession({ access_token, refresh_token }));
  users.push(user.id);
  await page.reload();
  await page.getByText(username, { exact: true }).waitFor();
  await page.getByRole('button', { name: '로그아웃', exact: true }).click();
  await page.getByRole('heading', { name: '아이디로 로그인' }).waitFor();
  await page.getByRole('button', { name: '새 계정 만들기' }).click();
  await page.getByLabel('아이디', { exact: true }).fill(username.toUpperCase());
  await page.getByRole('button', { name: '중복 확인' }).click();
  await page.getByText('이미 사용 중인 아이디예요.', { exact: true }).waitFor();
  await page.getByLabel('복구용 이메일', { exact: true }).fill(`${username}@example.test`);
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByLabel('비밀번호 확인', { exact: true }).fill(password);
  await page.getByRole('button', { name: '가입하기', exact: true }).click();
  await page.getByRole('alert').getByText(/이미 사용 중인 아이디/).waitFor();
  // The test client must have its own session after the browser signs out.
  const signIn = await byStatus(await fetch(`${url}/functions/v1/clover-account`, {
    method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'login', username, password }),
  }));
  ok(await client.auth.setSession(signIn));
  return { username, password, id: user.id, client, token: signIn.access_token };
}

try {
  const a = await newUser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const signupContext = await browser.newContext();
  const b = await signup(await signupContext.newPage());
  await signupContext.close();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(16_000);
  const stamp = 'fixture', seeded = Array.from({ length: 40 }, (_, i) => ({
    id: i ? crypto.randomUUID() : 'jucheonmyeong', number: i + 1, title: `테스트 채팅 ${i + 1}`, draft: `초안 ${i + 1}`,
    opening: { scene: '테스트 시작 장면', dialogue: '테스트 시작 대사' },
    turns: [{ id: crypto.randomUUID(), message: '테스트 대화', reply: { scene: '', dialogue: '테스트 답장' } }],
    context: { note: { stamp, value: '이전한 비공개 노트' }, manual: { stamp, value: '이전한 장기기억' }, short: { example: { stamp, value: { first: '1', last: '5', from: 1, to: 5, at: 1, text: '이전한 단기기억' } } } }
  }));
  await page.addInitScript(list => { if (!sessionStorage.getItem('test-seeded')) {
    sessionStorage.setItem('test-seeded', '1'); sessionStorage.setItem('under-the-umbrella.rooms.v1', JSON.stringify({ rooms: list, next: 41 }));
  } }, seeded);
  await page.goto(`${host}/chats`);
  await page.getByRole('link', { name: '로그인하고 서재 열기' }).click();
  await legacyLogin(page, a);
  await page.getByRole('heading', { name: '이 탭의 기존 채팅방 40개' }).waitFor();
  let intercepted = false;
  const failOnce = async route => {
    if (route.request().method() === 'POST' && !intercepted) {
      intercepted = true;
      await route.fulfill({ status: 503, json: { message: 'simulated transfer failure' }, headers: { 'access-control-allow-origin': '*' } });
    } else await route.continue();
  };
  await page.route('**/rest/v1/clover_rooms*', failOnce);
  await page.getByRole('button', { name: '이 계정으로 가져오기', exact: true }).click();
  await page.getByText(/1개 방을 옮기지 못했어요/).waitFor({ timeout: 60_000 });
  assert.equal(ok(await a.client.from('clover_rooms').select('id').eq('scope', 'preview')).length, 39);
  const first = seeded[2];
  const changed = { ...first, title: '이미 이전한 후 수정한 제목' };
  ok(await a.client.from('clover_rooms').update({ payload: changed }).eq('scope', 'preview').eq('id', first.id).select('id').single());
  await page.unroute('**/rest/v1/clover_rooms*', failOnce);
  await page.getByRole('button', { name: '이 계정으로 이어서 가져오기' }).click();
  await page.getByText(/기존 채팅방 40개를 이 계정에서/).waitFor({ timeout: 55_000 });
  const imported = ok(await a.client.from('clover_rooms').select().eq('scope', 'preview'));
  assert.equal(imported.length, 40);
  const row = imported.find(row => row.id === first.id);
  assert.equal(row.payload.title, changed.title);
  assert.equal(row.payload.draft, first.draft);
  assert.deepEqual(row.payload.context, first.context);
  assert.deepEqual(row.payload.turns, first.turns);
  assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('under-the-umbrella.rooms.v1')).rooms.length), 40);

  const webp = readFileSync(new URL('../public/images/jucheonmyeong-avatar.webp', import.meta.url));
  await page.locator('input[type=file]').setInputFiles({ name: '테스트 이미지.webp', mimeType: 'image/webp', buffer: webp });
  await page.getByText('계정에 이미지를 저장했어요.').waitFor().catch(async error => {
    const alerts = await page.getByRole('alert').allTextContents();
    throw new Error(`Upload check: ${alerts.join(' / ')}`, { cause: error });
  });
  const name = await page.locator('select[name=private-image]').inputValue();
  const object = `${a.id}/preview/${name}`;
  assets.push(object);
  await page.getByRole('img', { name: '선택한 이미지 미리보기' }).waitFor();
  a.username = `old_${a.id.replaceAll('-', '').slice(0, 12)}`;
  await page.getByLabel('아이디', { exact: true }).fill(a.username);
  await page.getByRole('button', { name: '아이디 연결', exact: true }).click();
  await page.getByText('기존 계정에 아이디를 연결했어요.').waitFor();
  assert.equal(ok(await a.client.rpc('clover_my_username')), a.username);
  assert.ok((await b.client.rpc('clover_username_email', { requested: a.username })).error);
  assert.ok(ok(await a.client.storage.from('clover-private').download(object)).size > 0);
  assert.ok((await b.client.storage.from('clover-private').download(object)).error);
  assert.equal(ok(await b.client.storage.from('clover-private').list(`${a.id}/preview`)).length, 0);
  assert.ok((await b.client.storage.from('clover-private').upload(`${a.id}/preview/foreign.webp`, webp, { contentType: 'image/webp' })).error);
  assert.ok((await b.client.storage.from('clover-artwork').upload(`${b.id}/preview/unauthorized.webp`, webp, { contentType: 'image/webp' })).error);
  assert.equal((await fetch(`${url}/storage/v1/object/public/clover-private/${object}`)).ok, false);
  assert.equal(ok(await b.client.from('clover_rooms').select().eq('id', first.id)).length, 0);
  assert.equal(ok(await b.client.from('clover_rooms').update({ payload: changed }).eq('owner', a.id).eq('scope', 'preview').eq('id', first.id).select('id')).length, 0);
  assert.equal(ok(await b.client.from('clover_rooms').update({ payload: {}, deleted: true }).eq('owner', a.id).eq('scope', 'preview').eq('id', first.id).select('id')).length, 0);
  assert.ok((await b.client.from('clover_rooms').insert({ owner: a.id, scope: 'preview', id: first.id, payload: first })).error);
  assert.equal(ok(await b.client.rpc('clover_is_creator')), false);
  assert.equal((await fetch(`${host}/api/studio/character`, { headers: { authorization: `Bearer ${b.token}` } })).status, 401);
  assert.equal((await fetch(`${host}/api/story/reply`, { method: 'POST' })).status, 401);

  await page.goto(`${host}/chats/${first.id}`);
  await page.getByRole('heading', { name: changed.title }).waitFor();
  await page.getByRole('button', { name: '채팅방 설정' }).click();
  await page.getByRole('button', { name: '대화 프로필' }).click();
  await page.getByLabel('내 이미지에서 선택').selectOption(name);
  await page.getByRole('img', { name: '내 대화 프로필 미리보기' }).waitFor();
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await page.getByText('이 계정에 자동 저장돼요.').waitFor();
  const profile = ok(await a.client.from('clover_rooms').select('payload').eq('id', first.id).single());
  assert.match(profile.payload.context.photo.value, /^data:image\/jpeg;base64,/);
  await page.screenshot({ path: '/tmp/opencode/clover-accounts-chat-desktop.png' });

  const mobile = await browser.newContext(devices['iPhone 13']);
  const phone = await mobile.newPage();
  await phone.goto(`${host}/account`);
  await login(phone, a);
  await phone.getByText('테스트 이미지.webp', { exact: true }).waitFor({ state: 'attached' });
  await phone.goto(`${host}/chats/${first.id}`);
  await phone.getByRole('heading', { name: changed.title }).waitFor();
  await phone.screenshot({ path: '/tmp/opencode/clover-accounts-chat-mobile.png' });
  await page.goto(`${host}/account`);
  await page.getByText(a.username, { exact: true }).waitFor();
  await page.getByRole('button', { name: '로그아웃' }).click();
  await login(page, b);
  assert.equal(await page.getByRole('heading', { name: /기존 채팅방/ }).count(), 0);
  assert.equal(await page.getByRole('option', { name: '테스트 이미지.webp' }).count(), 0);
  await page.goto(`${host}/chats/${first.id}`);
  await page.getByRole('heading', { name: '채팅방을 찾을 수 없어요' }).waitFor().catch(async error => {
    await page.screenshot({ path: '/tmp/opencode/clover-account-switch-error.png' });
    throw new Error(`Account switch: ${JSON.stringify({ headings: await page.getByRole('heading').allTextContents(), status: await page.getByRole('status').allTextContents(), exceptions: errors })}`, { cause: error });
  });
  assert.equal(await page.getByText('테스트 대화', { exact: true }).count(), 0);
  const config = await byStatus(await fetch(`${host}/api/studio/session`, { headers: { authorization: `Bearer ${b.token}` } }));
  assert.equal(config.active, false);
  assert.deepEqual(errors, []);
  console.log('PASS: username signup, case-insensitive duplicates, sessions after reload, logout, existing account linking; 40-room transfer with interruption and no overwrite; private upload/profile and second device; account isolation and creator/AI authorization.');

  if (management) {
    await fixtureSql(`insert into clover_private.creator_users(user_id) values ('${a.id}');`);
    assert.equal(ok(await a.client.rpc('clover_is_creator')), true);
    const studioContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const sql = await isolatedStudio(studioContext);
    const studio = await studioContext.newPage();
    try {
      studio.setDefaultTimeout(20_000);
      await studio.goto(`${host}/account`);
      await login(studio, a);
      await studio.getByRole('link', { name: '제작자 모드' }).click();
      await studio.getByRole('heading', { name: '업로드한 그림' }).waitFor();
      await studio.getByLabel('보관한 이미지').selectOption(name);
      assert.equal((await fetch(`${url}/storage/v1/object/public/clover-artwork/${object}`)).ok, false);
      studio.once('dialog', dialog => dialog.accept());
      publicAssets.push(object);
      await studio.getByRole('button', { name: '공개용으로 복사' }).click();
      await studio.getByText(/공개용 그림을 만들었어요/).waitFor();
      const publicUrl = await studio.getByLabel('공개 이미지 주소').inputValue();
      assert.equal((await fetch(publicUrl)).ok, true);
      await studio.getByRole('combobox', { name: '표지 이미지 · 앱 내 이미지 선택' }).selectOption(publicUrl);
      await studio.getByRole('button', { name: '변경 저장', exact: true }).click();
      await studio.getByText(/미리보기에만 저장했어요/).waitFor();
      assert.equal(JSON.parse(sql.prepare('SELECT config FROM character_studio').get().config).display.coverImage, publicUrl);
      await studio.screenshot({ path: '/tmp/opencode/clover-accounts-studio.png' });
      await studio.goto(`${host}/`);
      await studio.locator(`.cover-clover img[src="${publicUrl}"]`).waitFor();
      await studio.waitForFunction(() => document.querySelector('.cover-clover img')?.naturalWidth > 0);
      console.log('PASS: operator-granted creator role, private image copied to public, selected and saved, cover renders the published artwork.');
    } finally { await studioContext.close(); sql.close(); }
  }
} finally {
  await browser.close();
  if (publicAssets.length) await admin.storage.from('clover-artwork').remove(publicAssets);
  if (assets.length) await admin.storage.from('clover-private').remove(assets);
  for (const id of users) await admin.auth.admin.deleteUser(id);
}
