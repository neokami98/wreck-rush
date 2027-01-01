import { CONFIG } from '../../js/config.js';
import { Car } from '../../js/car.js';
import { DrivingIntent } from '../../js/driving-intent.js';
import { createCollision } from '../../js/track-collision.js';
import { angle } from './course.js';

export const h=CONFIG.physics.step;
const P=CONFIG.car, B=CONFIG.multiplayer.bump, freeze=Object.freeze;
const fields=('yaw travel speed steer drifting driftTime boostTime nitroTime slowShare slowTime '+
  'catchUpShare attackProtect bargeX bargeZ kickX kickZ pendingX pendingZ pendingSpeed kickTime '+
  'railRecovery braking coasting reverseHeld stillTime longAccel wrecked').split(' ');
export const dynamics=car=>Object.fromEntries(fields.map(k=>[k,car[k]]));
function tangent(road,u) {
  const {tx,tz}=road.guideAt(u), len=Math.hypot(tx,tz);
  return freeze({tx:tx/len,tz:tz/len});
}
function pose(hit,bottom,yaw) {
  const {x,y,z,s,u,owner,lateral}=hit;
  return freeze({x,y,z,s,u,owner,lateral,bottom,yaw});
}

// A local plane is a steering constraint only. It cannot certify a move.
// Use a chord across approximately one car and include width changes.
function plan(road,p,q,state,body) {
  let dx=q.vx*h, dz=q.vz*h;
  const free={dx,dz,side:0,impact:0};
  const side=Math.sign(p.lateral);
  if (!side) return free;
  const edge=road.sample(p.s,side);
  const a=road.sample(p.s-2,side), b=road.sample(p.s+2,side);
  const len=Math.hypot(b.x-a.x,b.z-a.z);
  const tx=(b.x-a.x)/len,tz=(b.z-a.z)/len,ox=-tz*side,oz=tx*side;
  const space=(edge.x-p.x)*ox+(edge.z-p.z)*oz;
  const reach=yaw=>body.halfLength*Math.abs(Math.sin(yaw)*ox+Math.cos(yaw)*oz)
    +body.halfWidth*Math.abs(Math.cos(yaw)*ox-Math.sin(yaw)*oz);
  const outward=dx*ox+dz*oz;
  const gap=space-reach(q.heading)-outward;
  if (gap>=B.railMargin || (gap>=space-reach(p.yaw) && gap>0)) {
    if (gap<2*B.railMargin && p.latched===side) free.latched=side;
    return free;
  }

  // One response to the constrained tick. Retain the projected translation
  // and use legacy tyre scrub, rebound and alignment for the next state.
  let vx=state.speed*Math.sin(state.travel), vz=state.speed*Math.cos(state.travel);
  const into=vx*ox+vz*oz;
  const impact=Math.max(0,into+state.kickX*ox+state.kickZ*oz);
  const fresh=!p.side;
  Car.prototype.rebound.call(state,ox,oz,fresh && impact>=P.wallHitSpeed?impact:0);
  vx-=ox*Math.max(0,into);
  vz-=oz*Math.max(0,into);
  if (state.speed>0 && Math.hypot(vx,vz)<state.speed*B.tangentKeep) {
    const v=state.speed*B.tangentKeep*(vx*tx+vz*tz< -1.5?-1:1);
    vx=tx*v; vz=tz*v;
    state.railRecovery=B.impulseTime;
  }
  const keep=fresh?Math.max(P.wallMinSpeedKeep,1-P.wallScrub*Math.min(1,impact/P.topSpeed)):1;
  const mag=Math.hypot(vx,vz)*keep;
  const k=mag>.5?keep*Math.max(0,mag-P.wallScrapeDrag*h*Math.min(1,mag/P.wallScrapeMinSpeed))/mag:keep;
  vx*=k; vz*=k;
  const vt=vx*tx+vz*tz;
  if (state.speed>=0) {
    if (Math.abs(vt)>1.5) {
      const sign=Math.sign(vt);
      state.yaw+=angle(Math.atan2(tx*sign,tz*sign)-state.yaw)*(1-Math.exp(-P.wallAlignRate*h));
    }
    state.speed=Math.hypot(vx,vz);
    if (state.speed>.01) state.travel=Math.atan2(vx,vz);
  } else {
    state.speed=Math.min(0,vx*Math.sin(state.yaw)+vz*Math.cos(state.yaw));
    state.travel=state.yaw;
  }
  // Never create a translation to accommodate a turn at rest. At speed
  // redirect at most the requested distance, preserving tangent if possible.
  const distance=Math.hypot(dx,dz);
  let allowed=space-B.railMargin-reach(state.yaw);
  if (allowed< -distance) {
    state.yaw=p.state.yaw;
    if (state.speed<0) state.travel=state.yaw;
    allowed=space-B.railMargin-reach(state.yaw);
  }
  const normal=Math.max(-distance,Math.min(outward,allowed));
  const along=dx*tx+dz*tz;
  const slide=Math.sign(along)*Math.min(Math.abs(along),Math.sqrt(Math.max(0,distance*distance-normal*normal)));
  return {dx:tx*slide+ox*normal,dz:tz*slide+oz*normal,side,impact,gap};
}

// Only trusted test starts may supply an exact legacy entry state and prior
// tangent. No controls can supply a pose or change owner during a tick.
export function createDrive(data) {
  const world=createCollision(data), {road}=world, actors=new WeakMap();
  const m={}, column={};
  function spawn(start,entry,prior) {
    const {x,y,z,yaw,owner}=start;
    if (!owner) throw Error('missing-owner');
    const hit=road.acquire(x,z,y,1e-8,owner).hit;
    if (hit?.owner!==owner) throw Error('wrong-ground');
    const fit=world.fit(x,hit.y,z,yaw,owner);
    if (fit.status!=='clear' || fit.safe!==1 || !Number.isFinite(fit.bottom)) throw Error(fit.status);
    const state=entry?{...entry}:{...dynamics(new Car()),yaw,travel:yaw};
    const intent=new DrivingIntent(), context=prior?freeze({...prior}):tangent(road,hit.u);
    if (intent.compute(state,{},h,context)!=='staged' || Math.abs(angle(state.yaw-yaw))>1e-12)
      throw Error('invalid-start');
    const actor=freeze({});
    const current=freeze({...pose(hit,fit.bottom,angle(yaw)),state:freeze(state),context,tick:0,side:0,station:hit.s});
    actors.set(actor,{current,intent,busy:false});
    return actor;
  }
  function step(actor,p,input,dt=h) {
    const a=actors.get(actor);
    if (!a) return {error:'invalid-actor'};
    if (a.busy) return {error:'busy'};
    if (a.current!==p) return {error:'stale'};
    a.busy=true;
    try {
      const status=a.intent.compute(p.state,input,dt,p.context);
      if (status!=='staged') return {error:status};
      const q=a.intent.result;
      const request={vx:q.vx,vz:q.vz,delta:q.delta,rate:q.yawRate,domain:q.domain};
      if (q.domain==='velocity'||q.domain==='both') return {error:'velocity',request};
      const state={...q.next}, motion=plan(road,p,q,state,world.config);
      const delta=angle(state.yaw-p.state.yaw);
      const pieces=Math.max(1,Math.ceil(Math.abs(delta)/.19));
      const work={pieces,tests:0,visits:0,intervals:0,turnVisits:0,skips:0,trace:0};
      const fail=error=>({error,request,motion,work});
      if (!(pieces<=4) || !Number.isFinite(motion.dx+motion.dz+delta)) return fail('range');
      const path=[pose(p,p.bottom,p.yaw)];
      let last=p, station=p.station;
      for (let j=1;j<=pieces;j++) {
        const t=j/pieces, x=p.x+t*motion.dx,z=p.z+t*motion.dz,yaw=angle(p.yaw+t*delta);
        world.move(last.x,last.y,last.z,last.yaw,last.owner,x,z,yaw,m);
        work.tests+=m.tests; work.visits+=m.visits; work.intervals+=m.intervals;
        work.turnVisits+=m.turnVisits; work.skips+=m.aabbSkips; work.trace+=m.path.count;
        if (m.status!=='clear') return fail(m.status);
        if (m.safe!==1 || !m.owner || !Number.isFinite(m.y+m.bottom)) return fail('invariant');
        const hit=road.acquire(x,z,m.y,1e-8,m.owner,column).hit;
        if (hit?.owner!==m.owner || hit.y!==m.y) return fail('invariant');
        const ds=hit.s-last.s;
        station+=ds-Math.round(ds/road.length)*road.length;
        last=pose(hit,m.bottom,yaw);
        path.push(last);
      }
      const events=[];
      if (q.driftBoost) events.push('driftBoost');
      // A one-frame grazing separation does not rearm the impact cue.
      if (!p.side && p.latched!==motion.side && motion.impact>=P.wallHitSpeed) events.push('wallHit');
      const next=freeze({...last,station,context:tangent(road,last.u),state:freeze(state),
        tick:p.tick+1,side:motion.side,latched:motion.side||motion.latched||0,
        vx:(last.x-p.x)/h,vz:(last.z-p.z)/h});
      const result={status:motion.side?(next.vx||next.vz||delta?'contact':'held'):'clear',
        next,request,motion,path,events,work};
      a.current=next;
      return result;
    } finally { a.busy=false; }
  }
  return freeze({world,spawn,step,read:a=>actors.get(a)?.current,
    dispose:a=>!actors.get(a)?.busy && actors.delete(a)});
}

export function interpolate(path,t) {
  const f=t*(path.length-1), i=Math.min(path.length-2,Math.floor(f));
  const a=path[i],b=path[i+1], mix=(x,y)=>x+(y-x)*(f-i);
  return {x:mix(a.x,b.x),z:mix(a.z,b.z),bottom:mix(a.bottom,b.bottom),
    yaw:a.yaw+angle(b.yaw-a.yaw)*(f-i)};
}
