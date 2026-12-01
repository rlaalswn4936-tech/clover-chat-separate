// Uses a disposable preview account and creates mail-link fixtures without sending mail.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || '/usr/local/lib/node_modules/playwright');
const { CLOVER_TEST_SUPABASE_URL: url, CLOVER_TEST_PUBLISHABLE: key, CLOVER_TEST_ADMIN: adminKey } = process.env;
assert.ok(url && key && adminKey, 'Clover preview test credentials are required');
const host = process.env.CLOVER_TEST_APP || 'http://localhost:5173';
const admin = createClient(url, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
const username = `test_${randomBytes(7).toString('hex')}`;
const email = `${username}@example.test`;
const password = `a1!${randomBytes(4).toString('hex').slice(0, 7)}`;
const newPassword = `b2!${randomBytes(4).toString('hex').slice(0, 7)}`;
const makeToken = () => randomBytes(32).toString('hex');
const hash = token => createHash('sha256').update(token).digest('hex');
const post = (path, body) => fetch(`${url}/functions/v1/${path}`, { method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const login = password => post('clover-account', { action: 'login', username, password });
const recover = body => post('clover-recovery-v2', body);
async function rpc(name, params) {
  const { data, error } = await admin.rpc(name, params);
  assert.equal(error, null, name);
  return data;
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });
let signupSubmitted = false;
let owner;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const button = name => page.getByRole('button', { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });
  await page.goto(`${host}/account`);
  await button('새 계정 만들기').click();
  await field('아이디').fill(username);
  await field('복구용 이메일').fill(email);
  for (const weak of ['ab1!abcde', 'AB1!ABCDEF', 'ab!!abcdef', 'ab12abcdef']) {
    const rejected = await recover({ action: 'signup', username, email, password: weak });
    assert.equal(rejected.status, 400);
    assert.deepEqual(await rejected.json(), { code: 'password' });
  }
  await field('비밀번호').fill('ab12abcdef');
  await field('비밀번호 확인').fill('ab12abcdef');
  await button('가입하기').click();
  await page.getByRole('alert').getByText(/특수문자를 각각 하나 이상/).waitFor();
  await field('비밀번호').fill(password);
  await field('비밀번호 확인').fill(newPassword);
  await button('비밀번호 확인 보기').click();
  assert.equal(await field('비밀번호 확인').getAttribute('type'), 'text');
  await button('비밀번호 확인 보기').click();
  await button('가입하기').click();
  await page.getByRole('alert').getByText(/두 비밀번호가 달라요/).waitFor();
  await field('비밀번호 확인').fill(password);
  signupSubmitted = true;
  await button('가입하기').click();
  await page.getByRole('status').getByText(/계정을 만들었지만 확인 메일은 보내지 못했어요/).waitFor();
  const makeSession = async () => {
    const response = await login(password);
    assert.equal(response.status, 200);
    return response.json();
  };
  const first = await makeSession();
  owner = JSON.parse(Buffer.from(first.access_token.split('.')[1], 'base64url')).sub;
  const second = await makeSession();
  await field('비밀번호').fill(password);
  await button('로그인').click();
  await page.getByRole('status').getByText(/확인 대기 중인 주소/).waitFor();
  await field('복구용 이메일').fill(email);
  await field('현재 비밀번호').fill(password);
  await button('확인 메일 보내기').click();
  await page.getByRole('alert').getByText(/확인 메일을 보내지 못했어요/).waitFor();

  const verification = makeToken();
  const resetToken = makeToken();
  const resetArgs = { requested: username, address: email, digest: hash(resetToken) };
  assert.equal(await rpc('clover_recovery_issue', resetArgs), false, 'pending address is not eligible');
  await rpc('clover_recovery_pending', { owner_id: owner, address: email, digest: hash(verification) });
  await page.goto(`${host}/account#verify=${verification}`);
  await button('이메일 확인').click();
  await page.getByRole('status').getByText(/복구용 이메일을 확인했어요/).waitFor();
  assert.equal(new URL(page.url()).hash, '');
  assert.equal((await recover({ action: 'verify', token: verification })).status, 400);
  assert.equal(await rpc('clover_recovery_issue', { ...resetArgs, address: `bad_${email}` }), false);
  if (process.env.CLOVER_TEST_MANAGEMENT) {
    const expired = makeToken();
    assert.equal(await rpc('clover_recovery_issue', { ...resetArgs, digest: hash(expired) }), true);
    assert.match(owner, /^[a-f0-9-]{36}$/);
    const project = new URL(url).hostname.split('.')[0];
    const shortened = await fetch(`https://api.supabase.com/v1/projects/${project}/database/query`, {
      method: 'POST', headers: { authorization: `Bearer ${process.env.CLOVER_TEST_MANAGEMENT}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: `update clover_private.recovery_email set reset_until = now() - interval '1 minute' where user_id = '${owner}' and reset_digest = '${hash(expired)}'` }),
    });
    assert.ok(shortened.ok, 'expire test link');
    const response = await recover({ action: 'reset', token: expired, password: newPassword });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { code: 'expired' });
  }
  assert.equal(await rpc('clover_recovery_issue', resetArgs), true);
  await page.goto(`${host}/account#reset=${resetToken}`);
  await field('새 비밀번호').fill(newPassword);
  await field('비밀번호 확인').fill(newPassword);
  await button('비밀번호 변경').click();
  await page.getByRole('status').getByText(/비밀번호를 바꿨어요/).waitFor();
  assert.equal((await recover({ action: 'reset', token: resetToken, password })).status, 400);
  for (const session of [first, second]) {
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    assert.ok((await client.auth.refreshSession(session)).error, 'old refresh token revoked');
  }
  assert.equal((await login(password)).status, 401);
  const updated = await login(newPassword);
  assert.equal(updated.status, 200);
  assert.equal(JSON.parse(Buffer.from((await updated.json()).access_token.split('.')[1], 'base64url')).sub, owner);

  const guest = await browser.newPage();
  await guest.goto(`${host}/account`);
  await guest.getByRole('button', { name: '비밀번호 찾기', exact: true }).click();
  await guest.getByLabel('아이디', { exact: true }).fill(username);
  await guest.getByLabel('복구용 이메일', { exact: true }).fill(email);
  await guest.getByRole('button', { name: '재설정 링크 요청' }).click();
  await guest.getByRole('alert').getByText(/복구 메일을 발송할 수 없어요/).waitFor();
  const unknown = await recover({ action: 'recover', username: `other_${randomBytes(5).toString('hex')}`, email });
  assert.equal(unknown.status, 503);
  assert.deepEqual(await unknown.json(), { code: 'mail-unavailable' });
  console.log('PASS: mobile signup and validation, no-mail notices, email confirmation and replay rejection, matching identity, password reset and replay rejection, prior refresh sessions revoked, user identity preserved.');
} finally {
  if (!owner && signupSubmitted) {
    const address = await rpc('clover_username_email', { requested: username });
    if (address) {
      const response = await login(password);
      if (response.ok) owner = JSON.parse(Buffer.from((await response.json()).access_token.split('.')[1], 'base64url')).sub;
    }
  }
  if (owner) await admin.auth.admin.deleteUser(owner);
  await browser.close();
}
