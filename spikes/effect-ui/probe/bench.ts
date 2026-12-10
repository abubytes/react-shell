const rss=()=>Math.round(process.memoryUsage.rss()/1048576); const r0=rss();
const core=await import('../../../packages/core/src/reconciler.ts'); const r1=rss();
const { InputDispatcher }=await import('../../../packages/core/src/input.ts'); const nodes=await import('../../../packages/core/src/nodes.ts');
const { createElement }=await import('react'); const t0=performance.now();
const { EffectView }=await import('../src/EffectView.native.tsx'); const { VolumeCard, VolumeCardLive }=await import('../src/VolumeCard.ts'); const { Audio }=await import('../src/services.ts'); const { Layer }=await import('effect');
const t1=performance.now(), r2=rss();
const { createAudioService }=await import('../../../packages/services/src/audio.ts'); const audio=createAudioService({mode:'mock'});
const layer=VolumeCardLive.pipe(Layer.provideMerge(Layer.succeed(Audio,audio)));
const sh=core.createShellContainer(); const t2=performance.now();
sh.render(createElement('shell-surface',null,createElement(EffectView,{component:VolumeCard,props:{title:'x'},layer} as any))); await Bun.sleep(100);
const surface=sh.root.children[0]!;
const has=(v:string)=>{let ok=false;nodes.walkNodes(surface,n=>{if(n.textContent===v)ok=true});return ok};
const ts:number[]=[]; for(let i=0;i<300;i++){const v=i%2?40:60; const s=performance.now(); audio.setVolume(v); while(!has(v+'%')) await new Promise(r=>setImmediate(r)); ts.push(performance.now()-s)}
ts.sort((a,b)=>a-b); console.log({rssBare:r0,rssCore:r1,rssEffectUi:r2,importMs:Math.round(t1-t0),updateP50:ts[150]!.toFixed(2),p95:ts[285]!.toFixed(2)}); process.exit(0);
