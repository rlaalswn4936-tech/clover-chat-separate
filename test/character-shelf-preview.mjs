// Isolated editorial DB, account and reply fixtures; never writes to shared accounts or data.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || '/usr/local/lib/node_modules/playwright');
const host = process.env.CLOVER_TEST_APP || 'http://localhost:5173';
const bundle = await build({ entryPoints: ['worker/index.ts'], bundle: true, write: false, format: 'esm', logLevel: 'silent' });
const { default: app } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const sql = new DatabaseSync(':memory:');
sql.exec(readFileSync('schema.sql', 'utf8'));
const DB = { prepare(query, ...args) {
  const statement = sql.prepare(query);
  return {
    bind: (...values) => DB.prepare(query, ...values),
    first: async field => { const row = statement.get(...args); return (field ? row?.[field] : row) ?? null; },
    all: async () => ({ results: statement.all(...args) }),
    run: async () => ({ meta: statement.run(...args) }),
  };
} };
const owner = crypto.randomUUID(), post = crypto.randomUUID(), oldPost = crypto.randomUUID();
const token = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.fixture';
const upstream = globalThis.fetch;
const fakeBase = 'https://clover-model.example.test';
const sceneInputs = [];
globalThis.fetch = async (url, ...args) => {
  if (String(url).endsWith('/rpc/clover_is_creator')) return Response.json(true);
  if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: owner, email_confirmed_at: 'fixture' });
  if (String(url) === `${fakeBase}/chat/completions`) {
    const request = JSON.parse(args[0].body);
    const { model, messages } = request;
    sceneInputs.push(messages);
    const assetId = messages.at(-1).content === '장면 답장' ? sql.prepare(`SELECT json_extract(config, '$.assets[0].id') AS id FROM character_studio`).get().id : null;
    return Response.json({ model, choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ assetId, parts: [{ kind: 'scene', text: '빗방울이 잦아들어요.' }, { kind: 'dialogue', text: '같이 걸을까요?' }] }) } }] });
  }
  return upstream(url, ...args);
};
const seedPost = sql.prepare('INSERT INTO editorial_post (id, category, title, body, updated_at) VALUES (?, ?, ?, ?, ?)');
seedPost.run(post, 'banner', '우산 아래 소개', '테스트 소개 본문', new Date().toISOString());
seedPost.run(oldPost, 'banner', '기존 배너 글', '기존 포스트 본문', new Date().toISOString());
const browser = await chromium.launch({ args: ['--no-sandbox'] });

async function setup(mobile) {
  const context = await browser.newContext({ ...(mobile ? devices['iPhone 13'] : { viewport: { width: 1241, height: 881 } }), reducedMotion: 'reduce' });
  const errors = [], sent = [];
  let version = 1, rooms = [];
  await context.addInitScript(({ owner, token }) => {
    localStorage.setItem('clover-preview-auth', JSON.stringify({ access_token: token, refresh_token: 'fixture', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: owner, email: 'fixture@example.test' } }));
  }, { owner, token });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };
  await context.route('https://*.supabase.co/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (new URL(req.url()).pathname !== '/rest/v1/clover_rooms') return route.fulfill({ json: [], headers: cors });
    if (req.method() === 'GET') return route.fulfill({ json: rooms, headers: cors });
    const { payload } = req.postDataJSON();
    rooms = [...rooms.filter(room => room.id !== payload.id), { id: payload.id, payload, deleted: false, version: ++version }];
    return route.fulfill({ json: { version }, headers: cors });
  });
  await context.route('**/api/**', async route => {
    const req = route.request();
    if (new URL(req.url()).pathname === '/api/story/reply') {
      sent.push(req.postDataJSON().message);
      if (!sent.at(-1).startsWith('장면 ')) return route.fulfill({ status: 503, json: { error: '시험 응답' } });
    }
    const response = await app.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postDataBuffer() ?? undefined }), { DB, BAZE_API_BASE: fakeBase, BAZE_API_KEY: 'fixture' });
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  return { page, errors, sent };
}

async function shot(page, name) {
  if (!process.env.CLOVER_SHOT_DIR) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${process.env.CLOVER_SHOT_DIR}/${name}.png`, fullPage: true });
}
try {
  const { page, errors, sent } = await setup(false);
  await page.goto(host + '/studio');
  const tab = name => page.getByRole('tab', { name, exact: true });
  const scene = page.getByLabel('시작 지문');
  await scene.fill('미저장 지문');
  await tab('표지 이미지').click();
  assert.equal(await scene.isVisible(), false);
  const description = page.getByLabel('표지 이미지 설명');
  await description.fill('시험 표지');
  await tab('이미지 에셋').click();
  await page.getByRole('button', { name: '이미지 추가', exact: true }).click();
  await tab('표지 이미지').click();
  await page.getByRole('button', { name: '변경 저장', exact: true }).click();
  await page.locator('[name="asset-0-url"]:focus').waitFor();
  await page.getByRole('button', { name: '목록에서 빼기', exact: true }).click();
  await tab('이미지 에셋').press('Home');
  await page.getByRole('button', { name: '표지 편집', exact: true }).click();
  assert.equal(await description.inputValue(), '시험 표지');
  await tab('캐릭터와 첫 장면').click();
  assert.equal(await scene.inputValue(), '미저장 지문');
  await page.getByRole('button', { name: '변경 저장', exact: true }).click();
  await page.getByText(/미리보기에만 저장했어요/).waitFor();

  await tab('배너와 포스트').click();
  const title = page.locator('[name="banner-title"]');
  const postPicker = page.locator('[name="linked-post"]');
  const characterPicker = page.locator('[name="banner-character"]');
  await title.fill('우산 아래 연결 배너');
  await postPicker.selectOption(post);
  await characterPicker.selectOption('jucheonmyeong');
  const originalImage = await page.locator('[name="bannerImage"]').inputValue();
  await tab('이미지 관리').click();
  await tab('배너와 포스트').click();
  assert.equal(await title.inputValue(), '우산 아래 연결 배너');
  assert.equal(await characterPicker.inputValue(), 'jucheonmyeong');
  await page.getByRole('button', { name: '배너 추가', exact: true }).click();
  await title.fill('이전 방식 배너');
  await page.locator('[name="banner-label"]').fill('기존 동작');
  await page.locator('[name="bannerImage"]').fill(originalImage);
  await postPicker.selectOption(oldPost);
  await page.getByRole('button', { name: '배너 저장', exact: true }).click();
  await page.getByText('배너와 표시 순서를 저장했어요.').waitFor();
  await shot(page, 'clover-studio-tabs');

  await page.goto(host + '/chats');
  await page.getByRole('button', { name: '다음 배너' }).click();
  await page.getByRole('link', { name: /이전 방식 배너/ }).click();
  await page.getByRole('heading', { name: '기존 배너 글' }).waitFor();
  await page.getByRole('link', { name: '채팅 서재로', exact: true }).click();
  await page.getByRole('link', { name: /우산 아래 연결 배너/ }).click();
  await page.getByRole('heading', { name: '우산 아래 소개' }).waitFor();
  await page.getByText('테스트 소개 본문').waitFor();
  await page.getByRole('heading', { name: '채팅 목록' }).waitFor();
  await page.getByRole('link', { name: /공지사항/ }).waitFor();
  await shot(page, 'clover-character-desktop');
  await page.getByRole('button', { name: '새 채팅', exact: true }).click();
  const input = page.getByRole('textbox', { name: '메시지', exact: true });
  await input.fill('대사');
  await input.press('Control+Enter');
  assert.equal(await input.inputValue(), '대사\n');
  await input.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
  assert.deepEqual(sent, []);
  await input.press('Enter');
  await page.getByText(/시험 응답/).waitFor();
  assert.deepEqual(sent, ['대사']);
  const roomUrl = page.url();
  await page.getByRole('button', { name: '장면 모드', exact: true }).click();
  await page.getByRole('img', { name: '주천명의 프로필', exact: true }).waitFor();
  await page.getByRole('img', { name: '비에 젖은 저녁 거리와 가게 불빛', exact: true }).waitFor();
  assert.equal(await input.inputValue(), '대사\n');
  const read = page.getByRole('region', { name: '장면 대화' });
  await read.getByText('미저장 지문').waitFor();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await read.getByText(/우산을 같이/).waitFor();
  await page.getByRole('button', { name: '메신저 모드', exact: true }).click();
  await page.getByRole('log', { name: '대화 내용' }).waitFor();
  await page.getByRole('button', { name: '장면 모드', exact: true }).click();
  await read.getByText(/우산을 같이/).waitFor();
  assert.equal(await input.inputValue(), '대사\n');
  await page.getByText('계정에 저장 중…', { exact: true }).waitFor({ state: 'hidden' });
  await shot(page, 'clover-scene-desktop');

  await page.goto(host + '/studio');
  await tab('이미지 에셋').click();
  const managed = crypto.randomUUID();
  sql.prepare(`INSERT INTO artwork_image (id, label, size) VALUES (?, '시험 장면 그림', 1)`).run(managed);
  await page.getByRole('button', { name: '장면 배경 지정' }).click();
  await page.getByLabel('장면 배경 주소', { exact: true }).fill(`/api/artwork/${managed}`);
  await page.getByLabel('장면 배경 설명', { exact: true }).fill('제작자 장면 배경');
  await page.getByRole('button', { name: '기본 스탠딩 지정' }).click();
  await page.getByLabel('기본 스탠딩 주소', { exact: true }).fill('/images/winter-cover.webp');
  await page.getByLabel('기본 스탠딩 설명', { exact: true }).fill('기본 자세');
  await page.getByRole('button', { name: '이미지 추가', exact: true }).click();
  await page.locator('[name="asset-0-use"]').selectOption('standing');
  await page.locator('[name="asset-0-url"]').fill('/images/jucheonmyeong-avatar.webp');
  await page.locator('[name="asset-0-alt"]').fill('표정이 바뀐 스탠딩');
  await page.locator('[name="asset-0-trigger"]').fill('같이 걸을지 물어보는 장면');
  await page.getByRole('button', { name: '변경 저장', exact: true }).click();
  await page.getByText(/미리보기에만 저장했어요/).waitFor();
  const usage = await page.evaluate(async ({ id, token }) => (await fetch(`/api/studio/artwork/images/${id}/uses`, { headers: { authorization: `Bearer ${token}` } })).json(), { id: managed, token });
  assert.deepEqual(usage.uses, [{ tab: 'assets', label: '주천명 장면 배경' }]);
  await page.getByLabel('장면 배경 주소', { exact: true }).fill('/images/clover-rain-stage.svg');
  await page.getByRole('button', { name: '변경 저장', exact: true }).click();
  await page.getByText(/미리보기에만 저장했어요/).waitFor();

  await page.goto(roomUrl);
  await page.getByRole('img', { name: '기본 자세', exact: true }).waitFor();
  await page.getByRole('img', { name: '제작자 장면 배경', exact: true }).waitFor();
  assert.equal(await input.inputValue(), '대사\n');
  await input.fill('다시 보낼 문장');
  await page.getByRole('button', { name: '메시지 보내기' }).click();
  await page.getByRole('alert').getByText(/입력은 그대로 있어요/).waitFor();
  assert.equal(await input.inputValue(), '다시 보낼 문장');
  await input.fill('장면 답장');
  await page.getByRole('button', { name: '메시지 보내기' }).click();
  await read.getByText('빗방울이 잦아들어요.').waitFor();
  await page.getByRole('img', { name: '표정이 바뀐 스탠딩', exact: true }).waitFor();
  assert.equal(await input.inputValue(), '');
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await read.getByText('같이 걸을까요?').waitFor();
  await page.getByRole('button', { name: '대화 기록', exact: true }).click();
  await page.getByRole('log', { name: '대화 기록' }).getByText('장면 답장').waitFor();
  await page.getByRole('log', { name: '대화 기록' }).getByText('같이 걸을까요?').waitFor();
  await page.getByRole('button', { name: '장면으로 돌아가기', exact: true }).click();
  await read.getByText('같이 걸을까요?').waitFor();
  await input.fill('장면 다음 답장');
  const savedScene = page.waitForResponse(response => response.url().includes('/rest/v1/clover_rooms') && response.request().method() === 'PATCH' && response.request().postDataJSON().payload?.turns.length === 2);
  await page.getByRole('button', { name: '메시지 보내기' }).click();
  await page.getByRole('img', { name: '기본 자세', exact: true }).waitFor();
  assert.ok(sceneInputs[1].some(message => message.content === '장면 답장'));
  await savedScene;
  await page.reload();
  await read.getByText('빗방울이 잦아들어요.').waitFor();
  await page.getByRole('button', { name: '대화 기록', exact: true }).click();
  const reply = page.getByRole('article', { name: '주천명 메시지', exact: true }).filter({ hasText: '빗방울이 잦아들어요.' }).first();
  await reply.getByRole('button', { name: '메시지 옵션' }).click();
  await reply.getByRole('button', { name: '분기 생성' }).click();
  await page.waitForURL(url => url.href.startsWith(host + '/chats/') && url.href !== roomUrl);
  await page.getByRole('img', { name: '표정이 바뀐 스탠딩', exact: true }).waitFor();
  assert.deepEqual(errors, []);

  const mobile = await setup(true), mp = mobile.page;
  await mp.goto(host + '/chats');
  await mp.getByRole('link', { name: /주천명/ }).click();
  await mp.getByRole('heading', { name: '우산 아래 소개' }).waitFor();
  await shot(mp, 'clover-character-mobile');
  await mp.getByRole('button', { name: '새 채팅', exact: true }).tap();
  await mp.getByRole('button', { name: '장면 모드', exact: true }).tap();
  await mp.getByRole('img', { name: '기본 자세', exact: true }).waitFor();
  await mp.getByText('계정에 저장 중…', { exact: true }).waitFor({ state: 'hidden' });
  await shot(mp, 'clover-scene-mobile');
  const touch = mp.getByRole('textbox', { name: '메시지', exact: true });
  await touch.fill('대사');
  await mp.getByRole('button', { name: '메신저 모드', exact: true }).tap();
  assert.equal(await touch.inputValue(), '대사');
  await mp.getByRole('button', { name: '장면 모드', exact: true }).tap();
  assert.equal(await touch.inputValue(), '대사');
  await touch.press('Enter');
  await touch.press('a');
  assert.equal(await touch.getAttribute('enterkeyhint'), 'enter');
  assert.equal(await touch.inputValue(), '대사\na');
  assert.deepEqual(mobile.sent, []);
  await mp.getByRole('button', { name: '메시지 보내기', exact: true }).tap();
  await mp.getByText(/시험 응답/).waitFor();
  assert.equal(await touch.inputValue(), '대사\na');
  assert.deepEqual(mobile.sent, ['대사\na']);
  await mp.goto(host + '/studio');
  await mp.getByRole('tab', { name: '배너와 포스트' }).tap();
  await mp.getByRole('tabpanel', { name: '배너와 포스트' }).waitFor();
  await shot(mp, 'clover-studio-tabs-mobile');
  assert.deepEqual(mobile.errors, []);
  console.log('PASS: studio, banner, desktop and mobile sending, room mode and draft reload, scene artwork and guards, ordered reply and history');
} finally {
  await browser.close();
  globalThis.fetch = upstream;
  sql.close();
}
