'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { imageInternals } = require('../server');
test('image styles and pollinations url', () => {
  assert.deepEqual(Object.keys(imageInternals.IMAGE_STYLES), ['photo','2d','3d','anime']);
  const u = imageInternals.buildImageUrl('a cat', '3d', 42);
  assert.match(u, /^https:\/\/image\.pollinations\.ai\/prompt\//);
  assert.match(u, /width=3840&height=3840&nologo=true&model=flux&referrer=yashutra&seed=42/); // default always 4K
  assert.match(decodeURIComponent(u), /3D render/);
  assert.deepEqual(imageInternals.IMAGE_QUALITIES, { hd: 1024, '2k': 2048, '4k': 3840, '8k': 7680 });
  for (const [q, px] of Object.entries(imageInternals.IMAGE_QUALITIES)) {
    assert.match(imageInternals.buildImageUrl('a cat', 'photo', 1, q), new RegExp(`width=${px}&height=${px}`));
  }
  assert.equal(imageInternals.normalizeImageQuality('4K'), '4k');
  assert.equal(imageInternals.normalizeImageQuality('7680'), '8k');
  assert.equal(imageInternals.normalizeImageQuality('bogus'), '4k');
  assert.match(decodeURIComponent(u), /ultra detailed, sharp focus, vibrant colors/);
});
test('create panel + chat image detection wired', () => {
  const html = fs.readFileSync('public/index.html','utf8');
  const app = fs.readFileSync('public/app.js','utf8');
  for (const id of ['image-toggle','image-panel','image-prompt','image-style','image-make','image-download','image-gallery']) assert.ok(html.includes(`id="${id}"`), id);
  for (const v of ['photo','2d','3d','anime']) assert.ok(html.includes(`value="${v}"`), v);
  assert.ok(!html.includes('id="image-quality"'), 'no quality selector UI');
  for (const label of ['Always highest quality (4K) automatically','free AI may cap']) assert.ok(html.includes(label), label);
  assert.match(app, /IMAGE_QUALITY_PX/);
  assert.match(app, /Download full size/);
  assert.match(app, /detectImageRequest/);
  assert.match(app, /tasveer/);
  assert.match(app, /तस्वीर/);
  assert.match(app, /yashutra-images-v1/);
  assert.match(app, /chat-image-download/);
});
test('AI-only image queue retry + mic + video recorder guards wired', () => {
  const html = fs.readFileSync('public/index.html','utf8');
  const app = fs.readFileSync('public/app.js','utf8');
  const serverJs = fs.readFileSync('server.js','utf8');
  assert.doesNotMatch(serverJs, /wikimedia|picsum/i);
  assert.doesNotMatch(app, /wikimedia|picsum|fallback=photo/i);
  assert.match(serverJs, /nologo=true/);
  assert.match(serverJs, /Only AI-generated/);
  assert.match(app, /loadImageWithFallback/);
  assert.match(app, /Making your picture, wait/);
  assert.match(app, /cropLogoStrip/);
  for (const id of ['chat-mic','video-mic','voice-mic']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(!html.includes('id="mic-lang"'), 'no mic language selector');
  assert.equal((html.match(/class="mic-icon"/g) || []).length, 3, 'standard SVG mic icon on all mic buttons');
  assert.doesNotMatch(html, /id="(?:chat|video|voice)-mic"[^>]*>🎤/);
  assert.match(app, /startDictation/);
  assert.match(app, /detectDictationLang/);
  assert.match(app, /firstLang === 'hi-IN' \? 'en-IN' : 'hi-IN'/);
  assert.doesNotMatch(app, /#mic-lang/);
  assert.match(app, /isTypeSupported/);
  assert.match(app, /not supported in this browser\. Please use Chrome/);
});
test('free-limit placeholder never shown, 45s retry, HF fallback, download card', () => {
  const app = fs.readFileSync('public/app.js','utf8');
  const serverJs = fs.readFileSync('server.js','utf8');
  const css = fs.readFileSync('public/styles.css','utf8');
  assert.equal(imageInternals.isPlaceholderImage(Buffer.alloc(100)), true);
  assert.equal(imageInternals.isPlaceholderImage(Buffer.alloc(20000, 7)), false);
  assert.match(serverJs, /402/);
  assert.match(serverJs, /POLLINATIONS_PLACEHOLDER_SHA256/);
  assert.doesNotMatch(serverJs, /writeHead\(302/);
  assert.match(serverJs, /huggingface-flux-ai|HF_IMAGE_SPACES/);
  assert.match(serverJs, /retryAfterSeconds/);
  assert.match(app, /Making your picture, wait\.\.\./);
  assert.match(app, /fetchPictureBlob/);
  assert.match(app, /isPlaceholderBlob/);
  assert.match(app, /chat-image-card/);
  assert.match(app, /chat-image-download-icon/);
  assert.match(css, /\.chat-image-download-icon\{position:absolute;top:10px;right:10px/);
});
