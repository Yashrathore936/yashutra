'use strict'; const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs');
test('dark sidebar menu all wired',()=>{
 const html=fs.readFileSync('public/index.html','utf8'), app=fs.readFileSync('public/app.js','utf8'), css=fs.readFileSync('public/styles.css','utf8');
 for(const id of ['sidebar','sidebar-open','sb-new','sb-images','sb-plugins','sb-plans','sb-help','sb-research','sb-settings','sb-login','app-modal','modal-plugins','modal-plans','modal-help','modal-settings','research-chip','settings-theme','settings-model','settings-voice','settings-clear-data']) assert.ok(html.includes(`id="${id}"`),id);
 for(const t of ['New chat','Images','Plugins','See plans and pricing','Help','Deep research','Settings','Get responses','tailored to you','Free plan']) assert.ok(html.includes(t),t);
 for(const fn of ['startNewChat','openModal','renderPlugins','applyPlugins','setResearch','syncSettings','yashutra-deep-research','DEEP RESEARCH MODE']) assert.ok(app.includes(fn),fn);
 assert.match(css,/\.sidebar\{[^}]*background:#000/); assert.match(css,/@media\(max-width:899px\)/);
});
