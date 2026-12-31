// Supplemental move timings. Use the same script in both checkout and export.
import { createCollision } from '../js/track-collision.js';
import { eight } from './deck-fixture.mjs';
import { straight, ground } from './body-fixture.mjs';
import { PerformanceObserver } from 'node:perf_hooks';

let checksum=0;
function summary(values,ranks) {
  values.sort((a,b)=>a-b);
  return ranks.map(p=>+values[Math.ceil(p*values.length)-1].toFixed(2)).join('/');
}
// Separate instrumented run. Thread time excludes time descheduled and GC
// overlap is correlation only. Drain notifications outside the timed loops.
const events=[], peaks=[];
const observer=new PerformanceObserver(list=>events.push(...list.getEntries()));
const profile=process.argv.includes('--profile');
if (profile) observer.observe({entryTypes:['gc']});
function measure(w,label,inputs) {
  const out={}, samples=[], batches=[];
  const call=i=>w.move(...inputs[i%inputs.length],out);
  const work={};
  for (let i=0;i<inputs.length;i++) {
    const m=call(i);
    for (const [k,v] of Object.entries({candidates:m.candidates,tests:m.tests,cells:m.visits,
      path:m.path.count,intervals:m.intervals})) if (v!==undefined) (work[k]??=[]).push(v);
  }
  for (const k in work) work[k]=summary(work[k],[.5,.95,1]);
  global.gc();
  for (let b=-5;b<21;b++) {
    const start=performance.now();
    for (let i=0;i<96;i++) checksum+=call(i).safe;
    if (b>=0) batches.push((performance.now()-start)*1000/16);
  }
  let worst=-1, index;
  for (let i=0;i<2048;i++) {
    const cpu=profile && process.threadCpuUsage();
    const start=performance.now();
    checksum+=call(i).safe;
    const elapsed=(performance.now()-start)*1000;
    if (profile && elapsed>3000) {
      const {user,system}=process.threadCpuUsage(cpu);
      peaks.push({label,start,end:start+elapsed/1000,elapsed,cpu:user+system});
    }
    if (elapsed>worst) { worst=elapsed; index=i%inputs.length; }
    samples.push(elapsed);
  }
  console.log(label,call(index).status,index,summary(batches,[.5,.95,1]),
    summary(samples,[.95,.99,1]),JSON.stringify(work));
}
for (const d of [eight(),eight(10,true,128,.005)]) {
  const w=createCollision(d), r=w.road;
  const arc=(s,f,ds,yaw)=>{
    const p=ground(w,s,f), q=ground(w,s+ds,f);
    return [...p,q[0],q[2],yaw ? p[3]+yaw : q[3]];
  };
  for (const lower of [false,true]) {
    measure(w,r.cells+(lower?' lower':' ordinary'),Array.from({length:48},(_,i)=>
      arc(lower?r.distanceAt(.75*d.knots.length)+i*.2-4.8:(i+.37)*2,.09,i%2?.6:.88)));
  }
  if (d.knots.length===128) {
    measure(w,'dense turn clear',[arc(60,.74,9,.19)]);
    measure(w,'dense turn limit',[arc(60,.745,9,.19)]);
  }
}
const w=createCollision(straight()), o=w.road.column(180,-5).hits[0].owner;
measure(w,'16m .2rad',[[180,0,-5,0,o,196,-5,.2]]);
for (const z of [-3.31,-3.32,-3.33]) measure(w,'rotation '+z,[[180,0,z,.38,o,180,z,.57]]);
console.log('checksum',checksum);
if (profile) {
  await new Promise(resolve=>setImmediate(()=>setImmediate(resolve)));
  events.push(...observer.takeRecords());
  observer.disconnect();
  for (const p of peaks) p.gc=events.some(e=>e.startTime<p.end && e.startTime+e.duration>p.start);
  console.log('GC events, calls above 3 ms, coincident GC',events.length,peaks.length,peaks.filter(p=>p.gc).length);
  for (const p of peaks.sort((a,b)=>b.elapsed-a.elapsed).slice(0,10)) {
    console.log(p.label,'wall/thread us',p.elapsed.toFixed(1),p.cpu,'GC',p.gc);
  }
}
