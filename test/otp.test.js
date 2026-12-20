'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');

const { otpInternals } = require('../server');
const { normalizeEmail, createOtpRecord, verifyOtpRecord, OTP_TTL_MS, OTP_MAX_ATTEMPTS } = otpInternals;

test('OTP record stores only a salted hash, never the code', () => {
  const record = createOtpRecord('user@example.com', '123456', 1000);
  assert.equal(JSON.stringify(record).includes('123456'), false);
  assert.equal(record.expiresAt, 1000 + OTP_TTL_MS);
  assert.equal(record.attempts, 0);
});

test('verify accepts the right code and rejects wrong/expired/exhausted', () => {
  const now = 1000000;
  assert.deepEqual(verifyOtpRecord(null, 'a@b.com', '123456', now), { ok: false, reason: 'no-code' });

  const record = createOtpRecord('a@b.com', '123456', now);
  assert.deepEqual(verifyOtpRecord(record, 'a@b.com', '000000', now), { ok: false, reason: 'wrong-code' });
  // Code is bound to the email it was issued for.
  assert.equal(verifyOtpRecord(record, 'other@b.com', '123456', now).ok, false);
  assert.deepEqual(verifyOtpRecord(record, 'a@b.com', '123456', now), { ok: true });

  const expired = createOtpRecord('a@b.com', '123456', now);
  assert.deepEqual(
    verifyOtpRecord(expired, 'a@b.com', '123456', now + OTP_TTL_MS + 1),
    { ok: false, reason: 'expired' },
  );

  const exhausted = createOtpRecord('a@b.com', '123456', now);
  for (let i = 0; i < OTP_MAX_ATTEMPTS; i += 1) {
    verifyOtpRecord(exhausted, 'a@b.com', '999999', now);
  }
  assert.deepEqual(
    verifyOtpRecord(exhausted, 'a@b.com', '123456', now),
    { ok: false, reason: 'too-many-attempts' },
  );
});

test('normalizeEmail validates and lowercases', () => {
  assert.equal(normalizeEmail('  User@Example.COM '), 'user@example.com');
  assert.equal(normalizeEmail('not-an-email'), '');
  assert.equal(normalizeEmail(''), '');
  assert.equal(normalizeEmail(null), '');
  assert.equal(normalizeEmail(42), '');
});

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

test('without RESEND_API_KEY, OTP send is a clear 503 and verify rejects', async (t) => {
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));

  const env = { ...process.env, HOST: '127.0.0.1', PORT: String(port), AI_API_KEY: 'test-key-not-real' };
  delete env.RESEND_API_KEY;
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => app.kill());

  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) break;
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  const config = await (await fetch(`http://127.0.0.1:${port}/api/config`)).json();
  assert.equal(config.otpConfigured, false);

  const send = await fetch(`http://127.0.0.1:${port}/api/otp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'user@example.com' }),
  });
  assert.equal(send.status, 503);
  assert.match((await send.json()).error, /OTP email not configured yet/);

  const badEmail = await fetch(`http://127.0.0.1:${port}/api/otp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'nope' }),
  });
  assert.equal(badEmail.status, 400);

  const verify = await fetch(`http://127.0.0.1:${port}/api/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'user@example.com', code: '123456' }),
  });
  assert.equal(verify.status, 401);

  const home = await (await fetch(`http://127.0.0.1:${port}/`)).text();
  assert.match(home, /Login with email OTP/);
  assert.match(home, /otp-box/);
});
