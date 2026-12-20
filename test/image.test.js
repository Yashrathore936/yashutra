'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { imageInternals } = require('../server');
test('image styles and pollinations url', () => {
  assert.deepEqual(Object.keys(imageInternals.IMAGE_STYLES), ['photo','2d','3d','anime']);
  const u = imageInternals.buildImageUrl('a cat', '3d', 42);
  assert.match(u, /^https:\/\/image\.pollinations\.ai\/prompt\//);
  assert.match(u, /width=1024&height=1024&nologo=true&seed=42/);
  assert.match(decodeURIComponent(u), /3D render/);
});
test('create panel + chat image detection wired', () => {
  const html = fs.readFileSync('public/index.html','utf8');
  const app = fs.readFileSync('public/app.js','utf8');
  for (const id of ['image-toggle','image-panel','image-prompt','image-style','image-make','image-download','image-gallery']) assert.ok(html.includes(`id="${id}"`), id);
  for (const v of ['photo','2d','3d','anime']) assert.ok(html.includes(`value="${v}"`), v);
  assert.match(app, /detectImageRequest/);
  assert.match(app, /tasveer/);
  assert.match(app, /तस्वीर/);
  assert.match(app, /yashutra-images-v1/);
  assert.match(app, /chat-image-download/);
});
