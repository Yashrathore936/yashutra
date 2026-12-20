const test=require('node:test');const assert=require('node:assert');const fs=require('node:fs');
const css=fs.readFileSync(__dirname+'/../public/styles.css','utf8');
test('responsive type scale and prompt overflow fixes',()=>{
 assert.match(css,/html\{font-size:16px/);
 assert.match(css,/\.composer textarea\{[^}]*min-width:0/);
 assert.match(css,/\.sidebar-nav button\{font-size:15\.5px/);
 assert.match(css,/@media\(max-width:1199px\)/);
 assert.match(css,/@media\(max-width:560px\)/);
});
