'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const index = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('signup OTP panel is in the UI', () => {
  for (const id of ['signup-otp-panel', 'signup-otp-form', 'signup-otp-sent', 'signup-otp-verify', 'signup-otp-resend', 'signup-otp-back', 'signup-otp-error']) {
    assert.ok(index.includes(`id="${id}"`), `index.html has #${id}`);
  }
  assert.equal((index.match(/signup-otp-box/g) || []).length, 6, 'six signup code boxes');
  assert.ok(index.includes('Verify &amp; create account'));
});

test('signup sends OTP and creates account only after verify', () => {
  assert.ok(appJs.includes("authSubmit.textContent = mode === 'signup' ? 'Send OTP to my email'"));
  assert.ok(appJs.includes('pendingSignup = { name, email, phone, password }'));
  assert.ok(appJs.includes("await otpRequest('/api/otp/send', { email })"), 'signup sends OTP');
  const verifyAt = appJs.indexOf("await otpRequest('/api/otp/verify', { email: pendingSignup.email, code })");
  const createAt = appJs.indexOf('emailVerified: true');
  assert.ok(verifyAt > -1 && createAt > verifyAt, 'verify before create');
  // The direct (unverified) signup creation path is gone: account creation
  // with a password hash happens only in the verified handler.
  assert.equal((appJs.match(/hash: await hashPassword/g) || []).length, 1);
  assert.ok(appJs.includes("document.querySelector('#signup-otp-resend')"));
  assert.ok(appJs.includes("document.querySelector('#signup-otp-back')"));
});
