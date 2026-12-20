'use strict'; const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs');
test('projects and recent chats in sidebar',()=>{
 const html=fs.readFileSync('public/index.html','utf8'), app=fs.readFileSync('public/app.js','utf8'), css=fs.readFileSync('public/styles.css','utf8');
 for(const id of ['project-new','project-list','recent-title','recent-all','recent-list']) assert.ok(html.includes(`id="${id}"`),id);
 for(const t of ['Projects','Recent chats','+ New']) assert.ok(html.includes(t),t);
 for(const fn of ['yashutra-chats-v1','yashutra-projects-v1','createProject','deleteProject','openConversation','deleteConversation','newConversation','renderProjectsAndRecent','onChatsChanged','prompt(\'Project name\')']) assert.ok(app.includes(fn),fn);
 // automatic saving + migration from old single history
 assert.match(app,/function saveHistory\(\)[\s\S]*chats\.push/);
 assert.match(app,/Migrate the old single-history/);
 assert.match(css,/\.sidebar-section\{/);
 assert.match(css,/\.sidebar-row\.active/);
});
