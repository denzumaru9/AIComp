const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');

const API_URL = process.env.E2E_API_URL || 'http://localhost:4000';
const WEB_URL = process.env.E2E_WEB_URL || 'http://localhost:3000';
const WEB_ORIGIN = new URL(WEB_URL).origin;
const BOOTSTRAP_TOKEN = process.env.AICOMP_CREATOR_BOOTSTRAP_TOKEN;
const PASSWORD = 'E2E-only-password-2026!';

async function request(path, options = {}) {
  return fetch(new URL(path, API_URL), options);
}

async function registerCreator(label, bootstrapToken) {
  const email = 'e2e-' + label + '-' + randomUUID() + '@example.test';
  const response = await request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: WEB_ORIGIN },
    body: JSON.stringify({
      email,
      displayName: 'E2E ' + label,
      password: PASSWORD,
      ...(bootstrapToken ? { bootstrapToken } : {}),
    }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, 'Creator registration failed: ' + response.status + ' ' + JSON.stringify(body));
  return { ...body, email };
}

async function loginApi(email) {
  const response = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: WEB_ORIGIN },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, 'API login failed: ' + response.status);
  assert.ok(body.accessToken, 'API login must issue an access token');
  return body.accessToken;
}

async function loginInBrowser(browser, email, displayName) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(WEB_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await page.getByText(displayName, { exact: true }).waitFor({ state: 'visible', timeout: 15000 });
  return { context, page };
}

async function main() {
  assert.ok(BOOTSTRAP_TOKEN && BOOTSTRAP_TOKEN.length >= 32,
    'AICOMP_CREATOR_BOOTSTRAP_TOKEN must be configured for isolated CI E2E');

  const creatorA = await registerCreator('creator-a', BOOTSTRAP_TOKEN);
  const creatorB = await registerCreator('creator-b');
  const tokenA = await loginApi(creatorA.email);
  const tokenB = await loginApi(creatorB.email);

  const browser = await chromium.launch({ headless: true });
  const contexts = [];
  try {
    const a1 = await loginInBrowser(browser, creatorA.email, creatorA.creator.displayName);
    contexts.push(a1.context);
    const cookies = await a1.context.cookies(); // Include Path=/auth cookies; cookies(API_URL) filters against the URL path `/`.
    const refreshCookie = cookies.find((cookie) => cookie.path === '/auth' && cookie.httpOnly);
    assert.ok(refreshCookie, 'Refresh cookie must be HttpOnly and scoped to /auth');
    assert.equal(refreshCookie.sameSite, 'Lax', 'Development E2E cookie must use SameSite=Lax');
    assert.equal(refreshCookie.secure, false, 'Local HTTP E2E must not set Secure');
    const cookieProbe = await a1.context.newPage();
    await cookieProbe.goto(WEB_URL + '/auth', { waitUntil: 'domcontentloaded' });
    const visibleCookie = await cookieProbe.evaluate(() => document.cookie);
    assert.ok(!visibleCookie.includes(refreshCookie.name), 'Refresh cookie must not be readable by page JavaScript');
    await cookieProbe.close();

    const oldRefreshValue = refreshCookie.value;
    const refreshResponsePromise = a1.page.waitForResponse((response) =>
      response.url().endsWith('/auth/refresh') && response.request().method() === 'POST');
    await a1.page.reload({ waitUntil: 'domcontentloaded' });
    const refreshResponse = await refreshResponsePromise;
    assert.equal(refreshResponse.status(), 200, 'Browser session refresh must succeed after reload');
    await a1.page.getByText(creatorA.creator.displayName, { exact: true }).waitFor({ state: 'visible' });
    const replay = await request('/auth/refresh', {
      method: 'POST',
      headers: { Origin: WEB_ORIGIN, Cookie: refreshCookie.name + '=' + oldRefreshValue },
    });
    assert.equal(replay.status, 401, 'A rotated refresh token must not be reusable');

    await a1.page.getByRole('heading', { name: /Creator Intelligence & Goal Engine/ }).waitFor();
    await a1.page.getByLabel('Visi kreator').fill('E2E isolated vision for Creator A');
    await a1.page.getByRole('button', { name: 'Simpan visi dan profil' }).click();
    await a1.page.getByText('Profil kreator disimpan.').waitFor();

    await a1.page.getByRole('button', { name: 'Tujuan', exact: true }).click();
    const goalTitle = 'E2E private goal ' + randomUUID();
    const goalResponsePromise = a1.page.waitForResponse((response) =>
      response.url().endsWith('/creator/goals') && response.request().method() === 'POST');
    await a1.page.getByPlaceholder('Nama tujuan').fill(goalTitle);
    await a1.page.getByPlaceholder('Hasil terukur yang diinginkan').fill('Only Creator A can read this');
    await a1.page.getByRole('button', { name: 'Tambah tujuan' }).click();
    const goalResponse = await goalResponsePromise;
    assert.equal(goalResponse.status(), 201, 'Creator A goal creation must succeed');
    const goalPayload = await goalResponse.json();
    assert.ok(goalPayload.goal && goalPayload.goal.id, 'Goal creation must return a record ID');
    await a1.page.getByText(goalTitle, { exact: true }).waitFor();

    const bProfileResponse = await request('/creator/profile', {
      headers: { Authorization: 'Bearer ' + tokenB, Origin: WEB_ORIGIN },
    });
    assert.equal(bProfileResponse.status, 200);
    const bProfile = await bProfileResponse.json();
    assert.notEqual(bProfile.profile && bProfile.profile.vision, 'E2E isolated vision for Creator A');

    const crossCreatorMutation = await request('/creator/goals/' + encodeURIComponent(goalPayload.goal.id), {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer ' + tokenB,
        Origin: WEB_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Unauthorized overwrite' }),
    });
    assert.equal(crossCreatorMutation.status, 404,
      'Creator B must not update Creator A goal by guessed ID');

    const b1 = await loginInBrowser(browser, creatorB.email, creatorB.creator.displayName);
    contexts.push(b1.context);
    await b1.page.getByRole('heading', { name: /Creator Intelligence & Goal Engine/ }).waitFor();
    await b1.page.getByRole('button', { name: 'Tujuan', exact: true }).click();
    await b1.page.getByText(goalTitle, { exact: true }).waitFor({ state: 'hidden' });

    const hostileOrigin = await request('/creator/profile', {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer ' + tokenA,
        Origin: 'https://attacker.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ vision: 'must not be written' }),
    });
    assert.equal(hostileOrigin.status, 403, 'Untrusted Origin must be rejected');

    const a2 = await loginInBrowser(browser, creatorA.email, creatorA.creator.displayName);
    contexts.push(a2.context);
    await a1.page.getByRole('button', { name: 'Emergency Stop', exact: true }).click();
    await a2.page.reload({ waitUntil: 'domcontentloaded' });
    await a2.page.getByRole('heading', { name: 'JARVIS dihentikan sementara' }).waitFor({ timeout: 15000 });

    await a2.page.locator('input[type="password"]').fill(PASSWORD);
    await a2.page.getByRole('button', { name: 'Aktifkan kembali JARVIS' }).click();
    await a2.page.getByRole('heading', { name: /Creator Intelligence & Goal Engine/ }).waitFor({ timeout: 15000 });

    console.log('Browser E2E passed: authentication, HttpOnly refresh cookie, rotation/replay, Creator UI persistence, cross-Creator isolation, hostile Origin, and multi-session Emergency Stop.');
  } finally {
    for (const context of contexts) await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error('Browser E2E failed:', error);
  process.exitCode = 1;
});
