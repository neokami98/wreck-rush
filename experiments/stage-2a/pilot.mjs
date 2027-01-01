// Run alone. Both sides see the same trusted independent starts and controls.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {Car} from '../../js/car.js';
import {DrivingIntent} from '../../js/driving-intent.js';
import {fixtures} from '../../tests/grounded-stream.mjs';
import {createDrive,dynamics,h} from './drive.js';
import {start,angle} from './course.js';
import {hash,add,maximum} from './verify.mjs';

const now=()=>performance.now(), log=o=>console.log(JSON.stringify(o));
const phases=process.argv.includes('--phases'), diagnostic=process.argv.includes('--diagnostic');
const phase=[0,0,0,0];
let factory=createDrive;
if(phases){
  // Separate attribution only. No hooks or extra clocks in primary runs.
  globalThis.stageTimes=phase;
  const hook=registerHooks({load(url,context,next){
    const r=next(url,context);
    if(!url.endsWith('/drive.js?clock')) return r;
    let source=String(r.source);
    const marks=['const status=a.intent','const state={...q.next}','const path=[pose','const events=[]','return result;'];
    for(const [i,mark] of marks.entries()){
      assert.equal(source.split(mark).length,2);
      source=source.replace(mark,(i?'globalThis.stageTimes['+(i-1)+']+=performance.now()-clock;clock=performance.now();':'let clock=performance.now();')+mark);
    }
    return {...r,source};
  }});
  factory=(await import('./drive.js?clock')).createDrive;
  hook.deregister();
}
function summary(raw){
  const sorted=[...raw].sort((a,b)=>a-b);
  const ms=[.5,.95,.99,1].map(p=>+sorted[Math.ceil(p*raw.length)-1].toFixed(5));
  return {n:raw.length,ms,over:[2,4,16.667].map(b=>raw.filter(v=>v>b).length),peak:raw.indexOf(sorted.at(-1))};
}
function totals(raw){
  return [1,2,8].map(n=>summary(Array.from({length:raw.length/n},(_,i)=>
    raw.slice(i*n,i*n+n).reduce((a,b)=>a+b,0))));
}
const makeRow=(d,t,i,recovery)=>{
  const road=d.world.road, id=t+37*i, side=id%2?1:-1;
  // Stay off exact row ties when seeding nonzero lateral offsets.
  const s=road.column(0,0).hits[(i+(t>>5))%2].s+(id%64-32)*1.31+.017;
  const g=road.guideAt(road.sample(s).u), theta=recovery?.58:0;
  const lane=recovery?side*(1-2.35/g.halfWidth):.24*Math.sin(id);
  const initial=start(road,s,lane,-side*theta);
  const car=new Car();
  car.yaw=car.travel=initial.yaw;car.speed=22+id%14;
  if(recovery && id%3===0) car.railRecovery=.15;
  car.steer=.45*side;
  const actor=d.spawn(initial,dynamics(car));
  return {actor,p:d.read(actor),input:{steer:side}};
};
function measure(d,n,recovery,repeat){
  const roads=d.world, stream=hash();
  const times=[[],[]],counts=[{},{}],max=[{},{}], records=[];
  const raw=Array.from({length:n},()=>({intent:new DrivingIntent(),m:{},col:{}}));
  const results=Array(n);
  let matched=0,init=0,checked=0,stacked=0;
  phase.fill(0);
  for(let t=-260;t<1040;t++){
    const setup=now(), group=Array.from({length:n},(_,i)=>makeRow(d,t+260,i,recovery));
    init+=now()-setup;
    for(let order=0;order<2;order++){
      const path=(order+Math.floor((t+260)/52)+repeat)%2;
      const t0=now();
      if(!path){
        for(let i=0;i<n;i++){
          const {actor,p,input}=group[i];
          results[i]=d.step(actor,p,input);
        }
      } else {
        for(let i=0;i<n;i++){
          const {p,input}=group[i], {intent,m,col}=raw[i];
          intent.compute(p.state,input,h,p.context);
          const q=intent.result, x=p.x+q.vx*h,z=p.z+q.vz*h;
          roads.move(p.x,p.y,p.z,p.yaw,p.owner,x,z,angle(p.yaw+angle(q.delta)),m);
          if(m.status==='clear') roads.road.acquire(x,z,m.y,1e-8,m.owner,col);
        }
      }
      const elapsed=now()-t0;
      if(t>=0) times[path].push(+elapsed.toFixed(6));
    }
    const verify=now(), counters=[];
    for(let i=0;i<n;i++){
      const {actor,p,input}=group[i],r=results[i],{intent,m,col}=raw[i];
      assert(!r.error,JSON.stringify({t,i,p,input,r}));
      const q=intent.result;
      assert.deepEqual(r.request,{vx:q.vx,vz:q.vz,delta:q.delta,rate:q.yawRate,domain:q.domain});
      if(m.status==='clear') assert(col.hit.owner===m.owner && col.hit.y===m.y);
      if(!r.next.side){
        assert.equal(m.status,'clear');
        assert.equal(r.next.owner,m.owner);
        assert.equal(r.next.bottom,m.bottom);
        assert.equal(r.next.x,p.x+q.vx*h);
        assert.equal(r.next.z,p.z+q.vz*h);
        assert.equal(r.next.yaw,angle(p.yaw+angle(q.delta)));
        if(t>=0) matched++;
      }
      if(t>=0){
        if(roads.road.column(p.x,p.z).count===2) stacked++;
        add(counts[0],r.status);add(counts[1],m.status);
        maximum(max[0],r.work);maximum(max[1],{tests:m.tests,visits:m.visits,intervals:m.intervals});
        stream.update(JSON.stringify([p,input,r,m.status]));
        counters.push([r.status,m.status,r.work.tests,r.work.visits,r.work.intervals,m.tests,m.visits,m.intervals]);
      }
      d.dispose(actor);
    }
    if(t>=0) records.push(counters);
    checked+=now()-verify;
  }
  const sums=times.map(totals);
  const worst=sums.map(rows=>rows.map(({peak},k)=>{
    const width=[1,2,8][k],index=peak*width;
    return {index,work:records.slice(index,index+width)};
  }));
  return {n,recovery,repeat,counts,matched,stacked,max,sums,worst,
    delta:summary(times[0].map((a,i)=>a-times[1][i])),init,checked,
    digest:stream.digest('hex'),phases:phases?[...phase]:null,times};
}
log({date:new Date(),node:process.version,diagnostic,phases,memory:process.memoryUsage()});
for(const name of ['ordinary','dense']){
  const begin=now(),d=factory(fixtures[name]());
  log({name,build:now()-begin,memory:process.memoryUsage()});
  for(const recovery of [false,true]) for(const n of phases||diagnostic?[6]:[1,6]){
    let digest;
    for(let repeat=0;repeat<(phases||diagnostic?1:3);repeat++){
      const r=measure(d,n,recovery,repeat);
      digest??=r.digest;
      assert.equal(r.digest,digest);
      log({name,...r});
    }
  }
}
log({end:new Date(),memory:process.memoryUsage()});
