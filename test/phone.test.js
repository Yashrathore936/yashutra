'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// Extract normalizePhone from the browser script so the exact shipped
// validation is what gets tested.
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const match = appJs.match(/\/\/ \[phone-normalize:start\]([\s\S]*?)\/\/ \[phone-normalize:end\]/);
assert.ok(match, 'normalizePhone block found in app.js');
const normalizePhone = new Function(`${match[1]}; return normalizePhone;`)();

test('India numbers: 10-digit, trunk 0, 91 and +91 forms', () => {
  assert.equal(normalizePhone('+91', '98765 43210'), '+919876543210');
  assert.equal(normalizePhone('+91', '09876543210'), '+919876543210');
  assert.equal(normalizePhone('+91', '919876543210'), '+919876543210');
  assert.equal(normalizePhone('+91', '+91 98765-43210'), '+919876543210');
  assert.equal(normalizePhone('+91', '0091 9876543210'), '+919876543210');
});

test('India numbers: invalid rejected', () => {
  assert.equal(normalizePhone('+91', '1234567890'), null); // starts 1
  assert.equal(normalizePhone('+91', '5876543210'), null); // starts 5
  assert.equal(normalizePhone('+91', '987654321'), null); // 9 digits
  assert.equal(normalizePhone('+91', '98765432109'), null); // 11 digits
  assert.equal(normalizePhone('+91', ''), null);
  assert.equal(normalizePhone('+91', 'abcdefghij'), null);
});

test('International numbers', () => {
  assert.equal(normalizePhone('+1', '4155550132'), '+14155550132');
  assert.equal(normalizePhone('+44', '07123456789'), '+447123456789');
  assert.equal(normalizePhone('+971', '501234567'), '+971501234567');
  assert.equal(normalizePhone('+91', '+1 415 555 0132'), '+14155550132');
  assert.equal(normalizePhone('+44', '123'), null);
  assert.equal(normalizePhone('+1', '+0123'), null);
});

test('signup, OTP phone step and admin phone column are wired in the UI', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const admin = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');
  const adminJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.js'), 'utf8');
  for (const id of ['phone-field', 'auth-phone-cc', 'auth-phone', 'otp-phone-form', 'otp-phone-cc', 'otp-phone', 'otp-phone-skip']) {
    assert.ok(index.includes(`id="${id}"`), `index.html has #${id}`);
  }
  assert.ok(admin.includes('<th>Phone</th>'), 'admin table has Phone column');
  assert.ok(adminJs.includes('a?.phone'), 'admin reads stored phone');
  assert.ok(appJs.includes('accounts[email] = { name, phone,'), 'signup stores phone');
});
