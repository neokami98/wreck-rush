import assert from 'node:assert/strict';
import {createCollision} from '../js/track-collision.js';
import {straight} from './body-fixture.mjs';
let seed=9150371;
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const reach=(a,L,W)=>L*Math.abs(Math.cos(a))+W*Math.abs(Math.sin(a));
function edgeMax(a,d,z,dz,s,L,W){
 const times=[0,1];
 if(d){
  for(let k=-8;k<=8;k++){const t=(k*Math.PI/2-a)/d;if(t>0&&t<1)times.push(t);}
  times.sort((x,y)=>x-y);
  const ends=times.slice();
  for(let i=1;i<ends.length;i++){
   const lo=ends[i-1],hi=ends[i],m=a+d*(lo+hi)/2;
   const A=L*Math.sign(Math.cos(m)),B=W*Math.sign(Math.sin(m)),q=-s*dz/(d*Math.hypot(A,B)),phi=Math.atan2(A,B);
   if(Math.abs(q)>1)continue;
   for(const v of [-Math.acos(q),Math.acos(q)])for(let k=-4;k<=4;k++){
    const t=(v+2*Math.PI*k-phi-a)/d;if(t>lo&&t<hi)times.push(t);
   }
  }
 }
 return Math.max(...times.map(t=>s*(z+5+t*dz)+reach(a+d*t,L,W)));
}
for(const [L,W] of [[2,1],[3,1.8],[2.5,2.4],[2.9,1.02]]){
 const world=createCollision(straight(),{halfLength:L,halfWidth:W}),r=world.road;
 const stat={L,W,clear:0,blocked:0,accepted:0,falseClear:0,fixedReject:0,turnReject:0,maxGapRejected:0,ambiguous:0};
 const out={};
 for(let i=0;i<1500;i++){
  const a=(rnd()-.5)*6,d=i%3===0?0:(rnd()-.5)*.399,side=rnd()<.5?1:-1;
  const z=-5+side*(4-reach(a,L,W)-(.00005+rnd()*.55));
  const x=200,dx=(rnd()-.5)*30,dz=(rnd()-.5)*1.6;
  const token=r.column(x,z).hits[0].owner;
  assert.equal(world.fit(x,0,z,a,token).status,'clear');
  const gap=4-Math.max(edgeMax(a,d,z,dz,1,L,W),edgeMax(a,d,z,dz,-1,L,W));
  if(Math.abs(gap)<1e-7){stat.ambiguous++;continue;}
  const m=world.move(x,0,z,a,token,x+dx,z+dz,a+d,out);
  if(gap<0){stat.blocked++;if(m.status==='clear')stat.falseClear++;}
  else {stat.clear++;if(m.status==='clear')stat.accepted++;else {if(d)stat.turnReject++;else stat.fixedReject++;stat.maxGapRejected=Math.max(stat.maxGapRejected,gap);}}
  if(m.status==='clear'){assert.equal(m.safe,1);assert.equal(m.owner,r.column(x+dx,z+dz).hits[0].owner);assert.equal(m.y,0);}
  else{assert.equal(m.safe,0);assert.equal(m.owner,token);assert.equal(m.y,0);}
 }
 console.log(JSON.stringify(stat));
 assert.equal(stat.falseClear,0);
}
