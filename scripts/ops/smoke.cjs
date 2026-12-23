const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const stage = fs.realpathSync(process.argv[2]);
const base = 'http://127.0.0.1:5007';
const data = fs.mkdtempSync('/tmp/actual-smoke-');
const password = randomBytes(24).toString('base64url');
let child, browser;
async function start() {
  child = spawn(path.join(stage, 'node'), ['build/app.js'], {
    cwd: path.join(stage, 'packages/sync-server'),
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      ACTUAL_HOSTNAME: '127.0.0.1',
      ACTUAL_PORT: '5007',
      ACTUAL_DATA_DIR: data,
    },
    stdio: 'inherit',
  });
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw Error('child exited');
    if (
      await fetch(base + '/health')
        .then(r => r.ok)
        .catch(() => false)
    )
      return;
    await new Promise(r => setTimeout(r, 300));
  }
  throw Error('server timeout');
}
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const done = once(child, 'exit');
    child.kill();
    await done;
  }
}
async function post(path) {
  const res = await fetch(base + '/account/' + path, {
    method: 'POST',
    body: JSON.stringify({ password }),
    headers: { 'Content-Type': 'application/json' },
  });
  const obj = await res.json();
  assert.equal(obj.status, 'ok');
  return obj.data;
}
async function files() {
  const { token } = await post('login');
  const res = await fetch(base + '/sync/list-user-files', {
    headers: { 'X-Actual-Token': token },
  });
  assert.equal(res.status, 200);
  return (await res.json()).data;
}
(async () => {
  const probe = require('node:net').createServer();
  await new Promise((resolve, reject) =>
    probe.once('error', reject).listen(5007, '127.0.0.1', resolve),
  );
  await new Promise(resolve => probe.close(resolve));
  await start();
  await post('bootstrap');
  assert.equal((await files()).length, 0);
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', e => console.error(e.message));
  await page.goto(base);
  const input = page.locator('input[type=password]').first();
  await input.fill(password);
  await input.press('Enter');
  await page
    .getByText(/^(Start budgeting|Create new file)$/)
    .first()
    .click({ timeout: 20000 });
  let saved = [];
  for (let n = 0; n < 12 && !saved.length; n++) {
    await page.waitForTimeout(2000);
    saved = await files();
  }
  assert.equal(saved.length, 1);
  await browser.close();
  browser = null;
  await stop();
  await start();
  const after = await files();
  assert.equal(after.length, 1);
  assert.equal(after[0].id, saved[0].id);
  console.log('PASS: synthetic budget persisted after restart');
})()
  .catch(e => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (browser) await browser.close();
    await stop();
    fs.rmSync(data, { recursive: true, force: true });
  });
