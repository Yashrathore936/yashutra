'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { imageInternals } = require('../server');
test('image styles and pollinations url', () => {
  assert.deepEqual(Object.keys(imageInternals.IMAGE_STYLES), ['photo','2d','3d','anime']);
  const u = imageInternals.buildImageUrl('a cat', '3d', 42);
  assert.match(u, /^https:\/\/image\.pollinations\.ai\/prompt\//);
  assert.match(u, /width=768&height=768&nologo=true&model=flux&referrer=yashutra&seed=42/);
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
test('image fallback chain + mic + video recorder guards wired', () => {
  const html = fs.readFileSync('public/index.html','utf8');
  const app = fs.readFileSync('public/app.js','utf8');
  const serverJs = fs.readFileSync('server.js','utf8');
  assert.match(serverJs, /wikimediaFallback/);
  assert.match(serverJs, /FREE_LIMIT|per network/);
  assert.match(serverJs, /302/);
  assert.match(app, /loadImageWithFallback/);
  assert.match(app, /fallback=photo/);
  for (const id of ['chat-mic','video-mic','mic-lang']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(app, /startDictation/);
  assert.match(app, /hi-IN/);
  assert.match(app, /isTypeSupported/);
  assert.match(app, /not supported in this browser\. Please use Chrome/);
});
