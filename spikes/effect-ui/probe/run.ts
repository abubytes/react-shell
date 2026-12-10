import { ShellNode, walkNodes, computeSurfaceLayout } from '../../../packages/core/src/nodes.ts';
import { mountOnScene } from '../src/mount.ts';
const mod=await import(`./${process.argv[2]}.ex.ts`);
const s=new ShellNode('surface'); const box=new ShellNode('view'); s.appendChild(box);
const m=mountOnScene(mod.__C,{}, {scene:box}); await Bun.sleep(150);
computeSurfaceLayout(s,400,400); let n=0; const t:string[]=[]; walkNodes(s,x=>{n++; if(x.textContent)t.push(x.textContent)});
console.log('RESULT nodes',n,JSON.stringify(t).slice(0,110)); process.exit(0);
