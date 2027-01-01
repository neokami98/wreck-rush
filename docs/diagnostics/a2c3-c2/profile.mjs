// Opt in from a disposable Git export. No writes. See the C2 handoff.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { PerformanceObserver } from 'node:perf_hooks';
import { Session } from 'node:inspector/promises';

const mode = process.argv[2];
assert(['--profile','stages','sample'].includes(mode) && global.gc);
assert(!existsSync('.git') && !existsSync('docs/diagnostics/a2c3-c2'));
const url = file => pathToFileURL(resolve(file)).href;
const solver = 'js/track-collision.js';
const tails = 'tests/body-tails.mjs', precision = 'tests/body-precision.mjs';
function blob(file) {
  const data = readFileSync(file);
  return createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
}
assert.equal(blob(tails),'e9a3b63e5ac03dbb5dc72ecde2d80532b20c1462');
assert.equal(blob(precision),'cd90a4204b0aced1711706a0f87bdfe1a520ec60');
console.log(mode,process.version,blob(solver));
const selected = ['1349 ordinary','dense turn clear','dense turn limit'];
const windows = [];
globalThis.capture = (world,label,inputs) => {
  if (!selected.includes(label)) return false;
  windows.push({world,label,inputs});
  return true;
};

// Mark coarse, disjoint regions only. No timer around an individual SAT.
// Use the baseline's endpoint count immediately before turn for both trees.
const stages = ['trace','from','to','root','loop','support'];
const spent = globalThis.spent = new Float64Array(stages.length);
globalThis.endpoints = 0;
function instrument(src) {
  function replace(a,b) {
    assert.equal(src.split(a).length,2,a);
    src=src.replace(a,b);
  }
  function bracket(first,last,index) {
    replace(first,'stamp=performance.now();\n    '+first);
    replace(last,last+'\n    spent['+index+']+=performance.now()-stamp;');
  }
  replace('const path=trace(', 'let stamp; const path=trace(');
  bracket('const path=trace(', 'out.path ??= {});',0);
  bracket('placement(x,path.startY,','owner.cell,from);',1);
  bracket('placement(toX,path.y,','path.owner.cell,to);',2);
  replace('let failure;', 'globalThis.endpoints=out.tests; let failure;');
  replace('const path=out.path;', 'let stamp; const path=out.path;');
  replace('const cost=Math.max(1,Math.ceil(out.candidates/64));',
    'spent[3]+=performance.now()-stamp; const cost=Math.max(1,Math.ceil(out.candidates/64));');
  replace("const ids=mesh.candidates(box,out);\n    if (out.status==='budget') return",
    "stamp=performance.now(); const ids=mesh.candidates(box,out);\n    if (out.status==='budget') return");
  replace('out.intervals++;','stamp=performance.now(); out.intervals++;');
  replace('if (!failed) {','spent[4]+=performance.now()-stamp; if (!failed) { stamp=performance.now();');
  replace('out.supportCells+=footprint.supportCells;', 'spent[5]+=performance.now()-stamp; out.supportCells+=footprint.supportCells;');
  return src;
}

// Use the original scenario construction. --profile retains the existing
// timing and GC logic for the three selected windows only.
const hooks = registerHooks({
  load(file,ctx,next) {
    const m = next(file,ctx);
    if (![url(solver),url(tails),url(precision)].includes(file)) return m;
    let src=Buffer.from(m.source).toString();
    if (file===url(solver) && mode==='stages') src=instrument(src);
    if (file===url(tails)) {
      const keep = mode==='--profile' ? '' : 'return;';
      src=src.replace('function measure(w,label,inputs) {',
        'function measure(w,label,inputs) { if (!capture(w,label,inputs)) return; '+keep);
      if (keep) src=src.slice(0,src.indexOf("console.log('checksum'"));
    }
    if (file===url(precision)) src=src.slice(0,src.indexOf('const expected='))+
      'export {groups,dense,straight,createCollision};';
    return {...m,source:src};
  }
});
await import(url(tails));
assert.deepEqual(windows.map(w=>w.label),selected);
if (mode!=='--profile') {
  const {groups,dense,straight,createCollision}=await import(url(precision));
  for (const [name,data,x] of [['standard',straight(),180],['dense',...dense()]]) {
    const world=createCollision(data);
    const free=groups.steer.filter(p=>p.gap>0);
    const sets=[['free',free]];
    if (name==='dense') sets.push(['closest',free.slice().sort((a,b)=>a.gap-b.gap).slice(0,24)]);
    for (const [label,rows] of sets) windows.push({world,label:name+' steer '+label,
      inputs:rows.map(p=>[x,0,p.z,p.a,world.road.column(x,p.z).hits[0].owner,x+p.dx,p.z+p.dz,p.a+p.d])});
  }
}
hooks.deregister();

const N=4096;
const sum=a=>a.reduce((s,v)=>s+v,0);
const round=x=>+x.toFixed(3);
function stats(a) {
  const b=Array.from(a).sort((x,y)=>x-y);
  return [sum(b),...[.5,.95,.99,1].map(p=>b[Math.ceil(p*b.length)-1])].map(round);
}
const events=[];
const observer=new PerformanceObserver(list=>events.push(...list.getEntries()));
const drain=async()=>{
  await new Promise(r=>setImmediate(()=>setImmediate(r)));
  events.push(...observer.takeRecords());
};
const cpu=()=>{const t=process.threadCpuUsage(); return t.user+t.system;};

async function timed(call) {
  const start=new Float64Array(N), end=new Float64Array(N), thread=new Float64Array(N);
  const blocks=new Float64Array(N/256);
  const times=Object.fromEntries([...stages,'other'].map(k=>[k,new Float64Array(N)]));
  let safe=0, before;
  observer.observe({entryTypes:['gc']});
  const a=cpu(), t=performance.now();
  for(let i=0;i<N;i++){
    spent.fill(0);
    const u=cpu();
    if(i%256===0) before=u;
    start[i]=performance.now();
    safe+=call(i).safe;
    end[i]=performance.now();
    const v=cpu();
    thread[i]=v-u;
    if(i%256===255) blocks[i>>8]=v-before;
    let rest=(end[i]-start[i])*1000;
    for(let j=0;j<stages.length;j++) { times[stages[j]][i]=spent[j]*1000; rest-=spent[j]*1000; }
    times.other[i]=rest;
  }
  const elapsed=(performance.now()-t)*1000, used=cpu()-a;
  await drain();
  observer.disconnect();
  const gc=events.splice(0).map(e=>[e.startTime,e.startTime+e.duration]);
  const wall=start.map((s,i)=>(end[i]-s)*1000);
  const spikes=[], overlap=new Set();
  let calls=0;
  for(let i=0;i<N;i++){
    let us=0;
    gc.forEach(([s,e],j)=>{
      const d=Math.min(e,end[i])-Math.max(s,start[i]);
      if(d>0) { overlap.add(j); us+=1000*d; }
    });
    if(us) calls++;
    if(wall[i]>3000) spikes.push([i,round(wall[i]),thread[i],round(us)]);
  }
  return {safe,wall:stats(wall),thread:stats(thread),zero:thread.filter(v=>!v).length,
    elapsed:round(elapsed),used,blocks:Array.from(blocks),
    stages:Object.fromEntries(Object.entries(times).map(([k,v])=>[k,stats(v)])),
    gcUs:gc.map(([s,e],j)=>[round(1000*(e-s)),+overlap.has(j)]),calls,spikes};
}

// Independent V8 samples on the unchanged solver. Partition by stack,
// declining to assign optimized-away frames to a particular function.
async function sampled(call){
  const session=new Session();
  session.connect();
  try {
    await session.post('Profiler.enable');
    await session.post('Profiler.setSamplingInterval',{interval:100});
    await session.post('Profiler.start');
    let safe=0;
    for(let i=0;i<N;i++) safe+=call(i).safe;
    const {profile}=await session.post('Profiler.stop');
    const info=new Map(), parent=new Map(), counts={};
    for(const n of profile.nodes){
      info.set(n.id,n.callFrame);
      for(const id of n.children??[]) parent.set(id,n.id);
    }
    for(let id of profile.samples){
      const stack=[];
      for(;id;id=parent.get(id)) stack.push(info.get(id));
      const has=(file,...names)=>stack.some(f=>f.url.endsWith(file)&&names.includes(f.functionName));
      const key=has(solver,'trace')?'trace':has(solver,'placement')?'placement':
        has(solver,'turn')?(
          has('body-obstacles.js','test','edge','axis')?'SAT':
          has('body-obstacles.js','candidates')?'root':
          has('body-support.js','check','intersects','row')?'support':'turnOther'
        ):has(solver,'move')?'moveOther':'outside';
      counts[key]=(counts[key]??0)+1;
    }
    return {safe,counts};
  } finally { session.disconnect(); }
}

if(mode==='stages'){
  const dummy={safe:1}, noop=()=>dummy;
  const blank=()=>{for(let j=0;j<12;j+=2) {const t=performance.now();spent[j/2]+=performance.now()-t;}return noop();};
  for(const call of [noop,blank]){
    for(let i=0;i<4096;i++) call();
    const {elapsed,wall}=await timed(call);
    console.log('calibration',call.name,round(elapsed/N),wall);
  }
}
if(mode!=='--profile') for(const {world,label,inputs} of windows){
  if(process.argv.includes('--short') && label.startsWith('dense turn')) continue;
  const out={}, call=i=>world.move(...inputs[i%inputs.length],out);
  const digest=createHash('sha256'), counts={}, work={};
  let expected=0;
  for(let i=0;i<inputs.length;i++){
    globalThis.endpoints=0;
    const {turnVisits,aabbSkips=0,endpointTests,tests,...m}=call(i);
    assert.equal(m.owner,m.safe?m.path.owner:inputs[i][4]);
    assert.equal(m.y,m.safe?m.path.y:inputs[i][1]);
    assert(tests+aabbSkips<=8064 && m.intervals<=31);
    counts[m.status]=(counts[m.status]??0)+1;
    digest.update(JSON.stringify({...m,tests:tests+aabbSkips}));
    if(inputs.length===1) console.log(label,JSON.stringify({status:m.status,safe:m.safe,
      owner:m.owner.cell,y:m.y,bottom:m.bottom,time:m.time,feature:m.feature,n:[m.nx,m.ny,m.nz]}));
    if(mode==='stages'){
      const endpoint=endpointTests??globalThis.endpoints;
      const visits=tests+aabbSkips-endpoint;
      assert.equal(visits,turnVisits??visits);
      for(const [k,v] of Object.entries({root:m.candidates,visits,aabbSkips,sat:tests-endpoint,
        endpoint,trace:m.path.count,intervals:m.intervals,cells:m.visits,coverage:m.supportCells})){
        (work[k]??=[]).push(v);
      }
    }
    expected+=m.safe*(Math.floor(N/inputs.length)+(i<N%inputs.length));
  }
  for(const k in work) work[k]=stats(work[k]);
  global.gc();
  for(let i=0;i<1024;i++) call(i);
  const result=mode==='stages'?await timed(call):await sampled(call);
  assert.equal(result.safe,expected);
  console.log(JSON.stringify({label,counts,hash:digest.digest('hex'),work,...result}));
}
