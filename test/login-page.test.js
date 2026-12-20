'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'public', 'styles.css'), 'utf8');
const serverJs = fs.readFileSync(path.join(root, 'server.js'), 'utf8');

test('dark login landing matches screenshot layout', () => {
  for (const text of [
    'Log in or sign up',
    'get smarter responses and can upload files',
    'Continue with Google',
    'Continue with Apple',
    'Continue with phone',
    '>OR<',
    'placeholder="Email address"',
    'id="landing-continue"',
    '>Continue</button>',
  ]) assert.ok(index.includes(text), `index has ${text}`);
  assert.ok(styles.includes('.auth-screen{background:#212121'));
  assert.ok(styles.includes('#landing-continue{border:0;border-radius:999px;background:#fff'));
});

test('email Continue routes into existing login/signup/OTP flows', () => {
  assert.ok(appJs.includes("document.querySelector('#landing-email-form')"));
  assert.ok(appJs.includes("setAuthMode(exists ? 'login' : 'signup')"));
  assert.ok(appJs.includes("document.querySelector('#otp-email')"));
  // Existing flows kept:
  for (const id of ['auth-form', 'signup-otp-panel', 'otp-panel', 'otp-open']) {
    assert.ok(index.includes(`id="${id}"`), `keeps #${id}`);
  }
});

test('Google is real-or-honest, Apple/phone are coming soon', () => {
  assert.ok(appJs.includes('Google login setup pending'));
  assert.ok(appJs.includes('https://accounts.google.com/gsi/client'));
  assert.ok(appJs.includes("otpRequest('/api/auth/google'"));
  assert.ok(appJs.includes('Apple login is coming soon'));
  assert.ok(appJs.includes('Phone login is coming soon'));
  assert.ok(serverJs.includes('GOOGLE_CLIENT_ID'));
  assert.ok(serverJs.includes('googleConfigured'));
  assert.ok(serverJs.includes("url.pathname === '/api/auth/google'"));
  assert.ok(serverJs.includes('data.aud !== GOOGLE_CLIENT_ID'));
});

test('login side panel shows explorer image and Yashutra text', () => {
  assert.ok(index.includes('class="auth-side"'));
  assert.ok(index.includes('src="/explorer-girl.webp"'));
  assert.ok(index.includes('Meet Yashutra — your AI friend'));
  assert.ok(index.includes('Chat, create videos, ask anything, in Hindi and English. Free for everyone.'));
  assert.ok(styles.includes('@media (max-width:760px)'));
  assert.ok(serverJs.includes("'/explorer-girl.webp': ['explorer-girl.webp', 'image/webp']"));
  assert.ok(fs.existsSync(path.join(root, 'public', 'explorer-girl.webp')));
});
