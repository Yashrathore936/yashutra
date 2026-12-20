'use strict';
const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs');
test('create studio tabs and tools wired',()=>{
 const html=fs.readFileSync('public/index.html','utf8'); const app=fs.readFileSync('public/app.js','utf8');
 for(const id of ['studio-tabs','music-panel','code-panel','scene-panel','writing-panel','voice-panel','video-length']) assert.ok(html.includes(`id="${id}"`),id);
 for(const v of ['30','60','120','180']) assert.ok(html.includes(`value="${v}"`),v);
 for(const fn of ['openStudio','melodyNotes','bufferToWav','sceneVertices','videoPlan','renderAnimatedVideo','speechSynthesis','SpeechRecognition']) assert.ok(app.includes(fn),fn);
 assert.match(app,/Chapter \$\{i \+ 1\}/);
 assert.match(html,/rendering takes time|render in real time/);
});
