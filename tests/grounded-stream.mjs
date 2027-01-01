// Deterministic test controls and exact solver inputs for untimed verification
// and paired timing. No clock, external state or live AI.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CONFIG } from '../js/config.js';
import { straight, ground } from './body-fixture.mjs';
import { eight } from './deck-fixture.mjs';

export const h = CONFIG.physics.step;
export const fixtures = {straight, ordinary:eight, dense:()=>eight(10,true,128,.005)};
export const groups = 21*52;
const seed = 3101;
const counters = ['tests','endpointTests','turnVisits','aabbSkips','visits','intervals'];
const fields = ['x','z','groundY','bottomY','yaw','s','cell','face','lateral','deck','crossing','owner'];
const clamp = (v,max)=>Math.max(-max,Math.min(max,v));
const angle = a=>Math.atan2(Math.sin(a),Math.cos(a));

export function spawn(d, starts) {
  return starts.map(args=>{
    const actor = d.createActor();
    assert.equal(d.relocate(actor,...args),'relocated');
    return actor;
  });
}

function grid(w, solo, near) {
  if (solo) return [ground(w,1.23,.01)];
  const pass = w.road.column(0,0);
  assert.equal(pass.count,2);
  const starts = pass.hits.map(hit=>{
    const g = w.road.guideAt(hit.u);
    return [0,hit.y,0,Math.atan2(g.tx,g.tz),hit.owner];
  });
  assert.deepEqual(starts.map(p=>p[4].deck),['upper','lower']);
  assert(starts[0][1]-starts[1][1]>9);
  return starts.concat([ground(w,60.23,near ? .65 : .16),ground(w,405.6,-.26),
    ground(w,550.1,near ? -.65 : .18),ground(w,926.3,-.16)]);
}

function intent(road,p,i,t,solo,near) {
  const reverse = solo ? solo<0 : i===3;
  const side = near && (i===2 || i===4) ? (i===2 ? 1 : -1) : 0;
  const phase = (seed+i*143+t)*.009;
  const lane = side ? side*.65 : .16*Math.sin(phase);
  const dir = reverse ? -1 : 1;
  const target = road.sample(p.s+dir*(reverse?3:5),lane);
  const desired = Math.atan2(dir*(target.x-p.x),dir*(target.z-p.z));
  const rate = clamp(angle(desired-p.yaw)*10,3);
  const heading = p.yaw+rate*h;
  let speed = reverse ? -9 : 33+3*Math.sin(phase);
  if (!reverse && (t+73*i)%360<90) speed = i%2 ? 47.9 : 53;
  // Two lanes press out for three ticks and then deliberately steer back
  // using fresh, bounded velocities. Other lanes get light lateral pulses.
  const k = (t+17*i)%80;
  const push = side ? side*(k<3 ? 48 : k<7 ? -24 : 0) : i===5 && k===0 ? 18 : 0;
  const s = Math.sin(heading), c = Math.cos(heading);
  return [speed*s-push*c,speed*c+push*s,rate];
}

function verify(w,p,q,row,totals) {
  const [vx,vz,rate] = row.intent;
  const x = p.x+vx*h, z = p.z+vz*h;
  let yaw = p.yaw+rate*h;
  if (Math.abs(yaw)>Math.PI) yaw -= Math.sign(yaw)*2*Math.PI;
  if (yaw===Math.PI) yaw = -Math.PI;
  row.args = [p.x,p.groundY,p.z,p.yaw,p.owner,x,z,yaw];
  const m = w.move(...row.args);
  assert.equal(q.tick,p.tick+1);
  assert.equal(q.status,m.status);
  assert.equal(q.safe,m.status==='clear'?1:0);
  assert(!q.relocated);
  for (const k of ['X','Z','Yaw','GroundY','BottomY','S','Owner']) {
    assert.equal(q['prev'+k],p[k[0].toLowerCase()+k.slice(1)]);
  }
  for (const k of counters) {
    assert.equal(q[k],m[k]);
    totals[k] += q[k];
  }
  assert.equal(q.traceCount,m.path.count);
  totals.traceCount += q.traceCount;
  assert(q.tests+q.aabbSkips<=8064 && q.intervals<=31 && q.visits<=2113 &&
    q.turnVisits<=3968 && q.endpointTests<=4096 && q.traceCount<=128);
  if (q.safe) {
    assert.equal(m.safe,1);
    assert.equal(q.owner,m.owner);
    assert.equal(q.groundY,m.y);
    assert.equal(q.bottomY,m.bottom);
    assert.equal(q.x,x);
    assert.equal(q.z,z);
    assert.equal(q.yaw,yaw);
    let last = p.cell;
    for (let j=0;j<=m.path.count;j++) {
      const cell = j===m.path.count ? q.cell : m.path.steps[j].cell;
      const gap = Math.abs(cell-last);
      assert(gap<=1 || gap===w.road.cells-1);
      if (gap===w.road.cells-1) totals.seams++;
      last = cell;
    }
  } else {
    for (const k of fields) assert.equal(q[k],p[k]);
  }
  const fit = w.fit(q.x,q.groundY,q.z,q.yaw,q.owner);
  assert.equal(fit.status,'clear');
  assert.equal(fit.bottom,q.bottomY);
  const hit = w.road.acquire(q.x,q.z,q.groundY,0,q.owner).hit;
  for (const k of ['s','cell','face','owner','lateral']) assert.equal(q[k],hit[k]);
  assert.equal(q.deck,hit.owner.deck);
  assert.equal(q.crossing,hit.owner.crossing);
  assert.equal(q.dx,q.x-p.x);
  assert.equal(q.dz,q.z-p.z);
  assert.equal(q.vx,q.dx/h);
  assert.equal(q.vz,q.dz/h);
  for (const v of Object.values(q)) if (typeof v==='number') assert(Number.isFinite(v));
}

const digest = (hash,i,p)=>hash.update(JSON.stringify([i,p]));

export function record(d, solo=0, near=false) {
  const w = d.world, road = w.road, starts = grid(w,solo,near);
  const actors = spawn(d,starts), rows = [], hash = createHash('sha256');
  if (!solo) {
    const [upper,lower] = actors.slice(0,2).map(actor=>d.snapshot(actor));
    assert.equal(upper.x,lower.x);
    assert.equal(upper.z,lower.z);
    assert(upper.groundY-lower.groundY>9);
    assert.equal(upper.deck,'upper');
    assert.equal(lower.deck,'lower');
  }
  const totals = {seed,length:road.length,cells:road.cells,faces:road.triangleCount,
    attempts:0,outcomes:{},stops:0,resumes:0,seams:0,decks:[],stacked:0,station:0,distance:0,
    minRequest:Infinity,maxRequest:0,minMove:Infinity,maxMove:0,minRate:Infinity,maxRate:-Infinity,
    normal:0,burst:0,reverse:0,maxLateral:0,traceCount:0};
  for (const k of counters) totals[k]=0;
  let t=0;
  while (solo ? solo*totals.station<road.length : t<groups) {
    assert(t<12000,'stalled traversal');
    for (let i=0;i<actors.length;i++) {
      const actor = actors[i], p = d.snapshot(actor);
      const row = {intent:intent(road,p,i,t,solo,near)};
      row.status = d.step(actor,...row.intent,h);
      const q = d.snapshot(actor);
      assert.equal(q.status,row.status);
      verify(w,p,q,row,totals);
      digest(hash,i,q);
      rows.push(row);
      totals.attempts++;
      totals.outcomes[q.status]=(totals.outcomes[q.status]??0)+1;
      if (p.safe && !q.safe) totals.stops++;
      if (!p.safe && !p.relocated && q.safe) totals.resumes++;
      let ds = q.s-p.s;
      ds -= Math.round(ds/road.length)*road.length;
      assert(Math.abs(ds)<2.5);
      if (solo) {
        assert(solo*ds>0,`held or reversed at ${p.s} tick ${t} ${q.status}`);
        if (q.deck && p.deck!==q.deck) totals.decks.push(q.deck);
      }
      if (q.deck && road.column(q.x,q.z).count===2) totals.stacked++;
      totals.station += ds;
      const move = Math.hypot(q.dx,q.dz), request = Math.hypot(row.intent[0],row.intent[1])*h;
      totals.distance += move;
      totals.minRequest = Math.min(totals.minRequest,request);
      totals.maxRequest = Math.max(totals.maxRequest,request);
      totals.minMove = Math.min(totals.minMove,move);
      totals.maxMove = Math.max(totals.maxMove,move);
      totals.minRate = Math.min(totals.minRate,row.intent[2]);
      totals.maxRate = Math.max(totals.maxRate,row.intent[2]);
      totals.maxLateral = Math.max(totals.maxLateral,Math.abs(q.lateral));
      if (move>.55 && move<.61) totals.normal++;
      if (move>.79 && move<.90) totals.burst++;
      if (q.dx*Math.sin(q.yaw)+q.dz*Math.cos(q.yaw)<0) totals.reverse++;
    }
    t++;
  }
  for (const actor of actors) d.dispose(actor);
  if (solo) {
    assert.equal(totals.seams,1);
    if (road.crossings.length) {
      assert.deepEqual(totals.decks,solo>0?['upper','lower']:['lower','upper']);
      assert(totals.stacked>0);
    }
  } else {
    assert(totals.outcomes.clear>.95*totals.attempts && totals.normal && totals.burst && totals.reverse);
    assert(totals.stacked>0);
    if (near) assert(totals.resumes>=10 && totals.resumes===totals.stops && totals.maxLateral>.75);
  }
  totals.ticks = t;
  totals.digest = hash.digest('hex');
  return {rows,starts,totals};
}

// Canonical actor order for hashing, independent of execution order.
export function replay(d,stream,pattern) {
  const actors = spawn(d,stream.starts), hash = createHash('sha256'), out = {};
  let t=0, frame=0;
  while (t<groups) {
    const end = Math.min(groups,t+pattern[frame++%pattern.length]);
    for (;t<end;t++) {
      for (let j=0;j<6;j++) {
        const i = (t+5*j)%6, row = stream.rows[6*t+i];
        assert.equal(d.step(actors[i],...row.intent,h),row.status);
      }
      for (let i=0;i<6;i++) digest(hash,i,d.snapshot(actors[i],out));
    }
  }
  assert.equal(hash.digest('hex'),stream.totals.digest);
  for (const actor of actors) d.dispose(actor);
}
