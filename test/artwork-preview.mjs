// Run against the preview frontend with a separate in-memory Worker database.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response } from 'miniflare';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || '/usr/local/lib/node_modules/playwright');
const host = process.env.CLOVER_TEST_APP || 'http://localhost:5173';
const owner = crypto.randomUUID();
const token = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.fixture';
const session = { access_token: token, refresh_token: 'fixture', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: owner, email: 'fixture@example.test' } };
const script = (await build({ entryPoints: ['worker/index.ts'], bundle: true, write: false, format: 'esm', logLevel: 'silent' })).outputFiles[0].text;
const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script, compatibilityDate: '2025-10-01', d1Databases: { DB: 'artwork-test' }, outboundService: req => Response.json(new URL(req.url).pathname.endsWith('/rpc/clover_is_creator') && req.headers.get('authorization') === `Bearer ${token}`) }));
const browser = await chromium.launch({ args: ['--no-sandbox'] });

async function setup(mobile) {
  const context = await browser.newContext(mobile ? devices['iPhone 13'] : { viewport: { width: 1241, height: 881 } });
  await context.addInitScript(value => localStorage.setItem('clover-preview-auth', JSON.stringify(value)), session);
  await context.route('https://*.supabase.co/**', r => r.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } }));
  await context.route('**/api/**', async route => {
    const req = route.request();
    const result = await runtime.dispatchFetch(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postDataBuffer() ?? undefined });
    await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: Buffer.from(await result.arrayBuffer()) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  return page;
}

try {
  const db = await runtime.getD1Database('DB');
  await db.batch(readFileSync('schema.sql', 'utf8').replace(/^--.*$/gm, '').split(';').map(query => query.trim()).filter(Boolean).map(query => db.prepare(query)));
  const request = (path, options) => runtime.dispatchFetch(host + '/api' + path, options);
  assert.equal((await request('/studio/artwork')).status, 401);
  const auth = { authorization: `Bearer ${token}` };
  const fixture = readFileSync('public/images/rainy-street.webp');
  const junk = Buffer.alloc(1024 * 1024 + 8);
  junk.write('JUNK'); junk.writeUInt32LE(junk.length - 8, 4);
  const large = Buffer.concat([fixture, junk]); large.writeUInt32LE(large.length - 8, 4);
  const upload = await request('/studio/artwork/images?label=large', { method: 'POST', headers: { ...auth, 'content-type': 'image/webp' }, body: large });
  assert.equal(upload.status, 201);
  const { id: largeId } = await upload.json();
  assert.deepEqual(Buffer.from(await (await request(`/artwork/${largeId}`)).arrayBuffer()), large);
  assert.equal((await request(`/studio/artwork/images/${largeId}`, { method: 'DELETE', headers: auth })).status, 200);
  const page = await setup(false);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(host + '/studio');
  const tab = name => page.getByRole('tab', { name, exact: true });
  await tab('이미지 관리').click();
  await page.locator('[name="new-artwork-image"]').setInputFiles({ name: '시험 배너.webp', mimeType: 'image/webp', buffer: readFileSync('public/images/rainy-street.webp') });
  await page.getByText(/공개 이미지를 등록했어요/).waitFor();
  const thumbnail = page.getByRole('button', { name: '시험 배너', exact: true }).locator('img');
  await thumbnail.waitFor();
  const source = await thumbnail.getAttribute('src');
  const before = await request(source.slice(4));
  assert.equal(before.status, 200);
  assert.equal(before.headers.get('cache-control'), 'no-store');
  const bytes = Buffer.from(await before.arrayBuffer());
  assert.equal(bytes.subarray(8, 12).toString(), 'WEBP');
  await tab('표지 이미지').click();
  await page.locator('[name="bundled-image"]:visible').selectOption(source);
  await page.getByRole('button', { name: '변경 저장', exact: true }).click();
  await page.getByText(/미리보기에만 저장했어요/).waitFor();
  await tab('배너와 포스트').click();
  await page.locator('[name="bundled-image"]:visible').selectOption(source);
  await page.getByRole('button', { name: '배너 저장', exact: true }).click();
  await page.getByText(/배너와 표시 순서를 저장했어요/).waitFor();
  await tab('이미지 관리').click();
  await page.locator('[name="new-artwork-folder"]').fill('이야기 자료');
  await page.getByRole('button', { name: '폴더 만들기', exact: true }).click();
  await page.getByText('폴더를 만들었어요.').waitFor();
  const folder = page.locator('[name="artwork-folder"]');
  await folder.locator('option', { hasText: '이야기 자료' }).waitFor({ state: 'attached' });
  await folder.selectOption('');
  await page.getByRole('button', { name: '시험 배너', exact: true }).click();
  await page.locator('[name="artwork-move-to"]').selectOption({ label: '이야기 자료' });
  await page.getByRole('button', { name: '폴더로 이동', exact: true }).click();
  await page.getByText(/폴더를 옮겼어요/).waitFor();
  assert.equal(await thumbnail.getAttribute('src'), source);
  assert.deepEqual(Buffer.from(await (await request(source.slice(4))).arrayBuffer()), bytes);
  assert.equal((await (await request('/story/character')).json()).display.coverImage, source);
  assert.equal((await (await request('/editorial/banners')).json())[0].image, source);
  const guarded = await request(`/studio/artwork/images/${source.split('/').at(-1)}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
  assert.equal(guarded.status, 409);
  await page.getByRole('button', { name: '공개 이미지 삭제', exact: true }).click();
  await page.getByRole('button', { name: '표지 이미지 편집 탭 열기' }).waitFor();
  await page.getByRole('button', { name: /배너: .* 편집 탭 열기/ }).waitFor();
  if (process.env.CLOVER_SHOT_DIR) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${process.env.CLOVER_SHOT_DIR}/clover-artwork-desktop.png`, fullPage: true });
  }
  const mobile = await setup(true);
  mobile.on('pageerror', error => errors.push(error.message));
  await mobile.goto(host + '/studio');
  await mobile.getByRole('tab', { name: '이미지 관리', exact: true }).tap();
  await mobile.locator('[name="artwork-folder"]').selectOption({ label: '이야기 자료' });
  await mobile.getByRole('button', { name: '시험 배너', exact: true }).tap();
  if (process.env.CLOVER_SHOT_DIR) await mobile.screenshot({ path: `${process.env.CLOVER_SHOT_DIR}/clover-artwork-mobile.png`, fullPage: true });
  await page.getByRole('button', { name: '표지 이미지 편집 탭 열기' }).click();
  await page.getByRole('button', { name: '기본 이미지 사용', exact: true }).click();
  await page.getByRole('button', { name: '변경 저장', exact: true }).click();
  await page.getByText(/미리보기에만 저장했어요/).waitFor();
  await tab('배너와 포스트').click();
  await page.getByRole('button', { name: '기본 이미지 사용', exact: true }).click();
  await page.getByRole('button', { name: '배너 저장', exact: true }).click();
  await page.getByText(/배너와 표시 순서를 저장했어요/).waitFor();
  await tab('이미지 관리').click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '공개 이미지 삭제', exact: true }).click();
  await page.getByText('공개 이미지 파일을 삭제했어요.').waitFor();
  const after = await request(source.slice(4));
  assert.equal(after.status, 404);
  assert.equal(after.headers.get('cache-control'), 'no-store');
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM artwork_bytes').first('count'), 0);
  const character = await (await request('/story/character')).json();
  const stale = await request('/studio/character', { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ ...character, prompt: '', assets: [], display: { ...character.display, coverImage: source } }) });
  assert.equal(stale.status, 409);
  assert.deepEqual(errors, []);
  console.log('PASS: isolated Worker, image registration, cover and banner, folder persistence, guarded deletion and old URL 404');
} finally {
  await browser.close();
  await runtime.dispose();
}
