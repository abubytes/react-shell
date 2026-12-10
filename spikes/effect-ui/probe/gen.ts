import fs from 'fs';
const dir='node_modules/@effect/ui-kit/src';
for (const f of fs.readdirSync(dir).filter(f=>f.endsWith('.ts')&&f!=='index.ts')) {
  const src=fs.readFileSync(`${dir}/${f}`,'utf8'); const name=f.slice(0,-3);
  const blocks=[...src.matchAll(/ \* ```ts[^\n]*\n([\s\S]*?) \* ```/g)].map(m=>m[1].replace(/^ \* ?/gm,''));
  const b=blocks.find(b=>/Html\.component\(/.test(b)); 
  if(!b){console.log(name,'NOEXAMPLE');continue}
  const comps=[...b.matchAll(/const (\w+) = Html\.component\(/g)].map(m=>m[1]);
  const cut=b.split('\n').filter(l=>!/^import .*(Testing|vitest)/.test(l)).join('\n');
  const i=cut.search(/\n(\/\/[^\n]*\n)*(const|await|if|yield|Effect)[^\n]*(await|renderToHtml|runPromise|HtmlServer)/);
  fs.writeFileSync(`probe/${name}.ex.ts`, (i>0?cut.slice(0,i):cut)+`\nexport const __C = ${comps.at(-1)};\n`);
}
