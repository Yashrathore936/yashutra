'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
test('FreeAI model in picker and server allowlist, no hardcoded key', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  const server = fs.readFileSync('server.js', 'utf8');
  const app = fs.readFileSync('public/app.js', 'utf8');
  assert.match(html, /FreeAI Coding — FREE, no key needed/);
  assert.match(html, /freeai:auto\/coding:free/);
  assert.match(server, /freeai: \['auto\/coding:free'\]/);
  assert.match(server, /https:\/\/www\.freeai\.com\/api\/v1\/chat\/completions/);
  assert.match(server, /process\.env\.FREEAI_API_KEY/);
  assert.doesNotMatch(server + html + app, /fai[-_][A-Za-z0-9]{10,}/);
});
