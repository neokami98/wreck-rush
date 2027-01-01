import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CONFIG } from '../js/config.js';
import { Car } from '../js/car.js';
import { loadDefaultTrack } from '../js/maps/registry.js';
import { DrivingIntent } from '../js/driving-intent.js';
import { ObservedCar, PrefixCar, h, tick, compare, stateOf, contextOf } from './intent-oracle.mjs';

export const groups = 1040;
export const digest = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const increment = (o,k)=>o[k]=(o[k]||0)+1;
const phase = (i,t)=>(t+37*i)%400;

function inputAt(c,i,t,mixed) {
  if (!mixed || i===0) return Object.freeze({steer:.075*Math.sin(.023*t+i),brake:false,coast:false});
  const k = phase(i,t);
  const reverse = i===2 && (t<100 || k>=212 && k<360);
  const drift = (i===1 || i===4) && k>=102 && k<163;
  const coast = !reverse && !drift && k>=290 && k<340;
  const steer = coast ? 0 : reverse ? (c.speed<=0 ? .7 : 0) : drift ? (i===1?1:-.8)
    : i===3 ? (t%330<165 ? 1:-1) : .32*Math.sin(k*.045+i);
  return Object.freeze({steer,brake:reverse||drift,coast});
}

// Scripted stimuli after the driving step. These are method calls, not
// simulated pickup grants, pair validation, or predicted network events.
function after(c,i,t,mixed,events) {
  if (!mixed || i===0) return;
  const k = phase(i,t);
  if (k===64 || k===193) {
    c.knock(i%2?1:-1,0,25,['victim','rammer','headon'][i%3],i%2?1:-1);
    increment(events,'knock');
  }
  c.catchUpShare = k<65 ? 0 : k<165 ? (k-65)*.001 : CONFIG.combat.catchUp.maxShare;
  if (k===18 || k===145) {
    c.applyNitro();
    increment(events,'nitro');
  }
  if (k===190 || k===201) {
    const kind = k===190 ? 'bolts' : ['storm','missile','bolts','mine','shockwave'][(i+Math.floor(t/400))%5];
    const cfg = CONFIG.combat[kind];
    c.applyHit(cfg.slow,cfg.hold,cfg.protect);
    c.reactToAttack(kind,i%2?1:-1,-.5);
    increment(events,kind);
  }
  if (k===371) {
    c.applyShove(0,i%2?-1:1);
    increment(events,'standaloneShove');
  }
}

function describe(row,q,stats) {
  const {state:s,input:u} = row, n = q.next;
  const mag = Math.hypot(q.vx,q.vz);
  const classes = {
    all:true,forward:n.speed>0,reverse:n.speed<0,stationary:mag===0,reverseCap:n.speed===-9,
    brake:u.brake,coast:u.coast,left:u.steer<0,right:u.steer>0,drift:n.drifting,
    reward:q.driftBoost,boost:s.boostTime>0,nitro:s.nitroTime>0,bothBursts:s.boostTime>0&&s.nitroTime>0,
    slow:s.slowTime>0,protected:s.attackProtect>0,catchUp:s.catchUpShare>0,maxCatch:s.catchUpShare===.1,
    kick:Math.hypot(n.kickX,n.kickZ)>1,barge:!!(s.bargeX||s.bargeZ),recovery:s.railRecovery>0,
    overspeed:n.longAccel===-CONFIG.car.overspeedDecel
  };
  for (const [key,yes] of Object.entries(classes)) if (yes) {
    const a = stats.classes[key] ??= {n:0,domains:{},minSpeed:Infinity,maxSpeed:-Infinity,
      maxVelocity:0,maxRate:0,maxSteer:0,requestedMetres:0};
    a.n++;
    increment(a.domains,q.domain);
    a.minSpeed = Math.min(a.minSpeed,n.speed);
    a.maxSpeed = Math.max(a.maxSpeed,n.speed);
    a.maxVelocity = Math.max(a.maxVelocity,mag);
    a.maxRate = Math.max(a.maxRate,Math.abs(q.yawRate));
    a.maxSteer = Math.max(a.maxSteer,Math.abs(u.steer));
    a.requestedMetres += mag*h;
  }
  if (q.domain!=='compatible') {
    const key = q.domain;
    if (!stats.examples[key] || Math.abs(q.yawRate)<Math.abs(stats.examples[key].intent.yawRate))
      stats.examples[key] = {...row,intent:structuredClone(q)};
  }
}

function fleet(Type,track) {
  return Array.from({length:6},(_,i)=>{
    const c = new Type();
    c.placeOnGrid(track,i);
    return c;
  });
}

export function stream(mixed=true,pattern=null,reorder=false) {
  const chain = !!pattern, track = loadDefaultTrack().track;
  const ref = fleet(chain?PrefixCar:ObservedCar,track), other = fleet(Car,track);
  const calc = other.map(()=>new DrivingIntent());
  const rows = [], stats = {groups,pattern,reorder,classes:{},errors:{},events:{},examples:{}};
  const hash = createHash('sha256'), ignored = {};
  let t=0,frame=0;
  while (t<groups) {
    const end = Math.min(groups,t+(chain?pattern[frame++%pattern.length]:1));
    for (;t<end;t++) {
      const records = [];
      for (let j=0;j<6;j++) {
        const i = reorder ? (t+j*5)%6 : j;
        const a = ref[i], b = other[i], input = inputAt(a,i,t,mixed);
        const row = {i,t,state:stateOf(b),input,context:contextOf(b),x:b.x,z:b.z};
        assert.deepEqual(stateOf(a),row.state);
        assert.deepEqual(contextOf(a),row.context);
        const observed = tick(a,input,chain?undefined:track);
        const q = compare(row,observed,calc[i],stats.errors);
        records[i] = [i,t,row.state,input,row.context,q];
        rows[6*t+i] = {...row,expected:structuredClone(q)};
        if (chain) {
          // Independent candidate chain. Accumulate planned X/Z in the
          // harness only. Neither car projects or receives wall feedback.
          Object.assign(b,q.next);
          b.x += q.vx*h;
          b.z += q.vz*h;
          assert.equal(b.x,a.x);
          assert.equal(b.z,a.z);
        } else {
          const events = [];
          b.step(h,input,track,events);
          assert.deepEqual(events,observed.all);
          for (const e of events) increment(stats.events,e.type);
          assert.deepEqual({...a},{...b});
          for (const alpha of [0,.5,1]) assert.deepEqual(a.interpolate(alpha,{}),b.interpolate(alpha,{}));
          if (b.wallContact) increment(stats.events,'contact');
          for (const car of [a,b]) car.updateHealth(h,track);
        }
        after(a,i,t,mixed,stats.events);
        after(b,i,t,mixed,ignored);
        assert.deepEqual(stateOf(a),stateOf(b));
        for (const obj of [b,b.proj]) for (const v of Object.values(obj))
          if (typeof v==='number') assert(Number.isFinite(v));
      }
      // Sum distances in actor order too, independent of execution order.
      for (let i=0;i<6;i++) describe(rows[6*t+i],records[i][5],stats);
      hash.update(JSON.stringify(records));
    }
  }
  stats.digest = hash.digest('hex');
  stats.final = digest(other.map(c=>[stateOf(c),c.x,c.z]));
  return {stats,rows};
}
