import assert from 'node:assert/strict';
import { Car } from '../js/car.js';
import { CONFIG } from '../js/config.js';
import { DrivingIntent } from '../js/driving-intent.js';
import { blob, check, fields, h, stateOf } from './intent-oracle.mjs';

const P = CONFIG.car, base = stateOf(new Car()), calc = new DrivingIntent();
const unit = Object.freeze({tx:0,tz:1});
const errors = {}, counts = {}, domains = {}, edges = [];
function test(group,patch,input={},context=unit) {
  const state = Object.freeze({...base,...patch});
  const q = check({state,input:Object.freeze(input),context:Object.freeze(context)},calc,errors);
  counts[group] = (counts[group]||0)+1;
  domains[q.domain] = (domains[q.domain]||0)+1;
  return q;
}

for (const speed of [0,-0,Number.MIN_VALUE,-Number.MIN_VALUE,1e-12,-1e-12,-.1,-8.99,-9,
  1.19,1.2,1.21,6,9,36,47.9,53,56.6]) {
  for (const steer of [-1,0,1]) for (const brake of [false,true]) for (const coast of [false,true])
    test('speed',{speed,steer:-steer*.7},{steer,brake,coast});
}
for (const yaw of [0,Math.PI,-Math.PI,Math.PI-.001,-Math.PI+.001,16*Math.PI+.02,-1e6,1e10]) {
  for (const steer of [-1,1]) for (const speed of [-9,30]) {
    const q = test('angles',{yaw,travel:yaw,steer,speed,reverseHeld:speed<0},{steer,brake:speed<0});
    assert.equal(Math.sign(q.delta),-steer*Math.sign(speed));
  }
}
for (const e of [-1e-12,0,1e-12]) {
  const stillTime = P.reverseDelay-h+e;
  assert.equal(test('delay',{stillTime},{brake:true}).next.reverseHeld,e>=0);
  const driftTime = P.driftBoostMinTime+e;
  assert.equal(test('reward',{speed:23,driftTime,drifting:true,nitroTime:1}).driftBoost,e>=0);
  for (const drifting of [false,true]) for (const d of [-1e-12,0,1e-12]) {
    const steer = (drifting ? P.driftSteerExit : P.driftSteerEnter)+d;
    const q = test('hysteresis',{speed:P.driftMinSpeed+e,steer,drifting,driftTime:drifting?.3:0},
      {brake:true,steer});
    assert.equal(q.next.drifting,drifting ? e>=0 && d>=0 : e>0 && d>0);
  }
  for (const catchUpShare of [0,.03,.1]) for (const brake of [false,true]) {
    const q = test('timers',{speed:28,drifting:true,driftTime:.3,steer:.5,boostTime:h+e,
      nitroTime:h+e,slowShare:.4,slowTime:h+e,attackProtect:h+e,catchUpShare},{steer:1,brake});
    assert.equal(q.next.boostTime,brake?h+e:Math.max(0,h+e-h));
  }
  for (const sign of [-1,1]) {
    test('impulses',{speed:30,kickTime:h+e,kickX:17*sign,kickZ:-17*sign,
      pendingSpeed:18*sign,pendingX:18*sign,pendingZ:-18*sign,bargeX:-12,bargeZ:3});
    test('recovery',{speed:22,yaw:.45,travel:.5,railRecovery:h+e},{},{tx:0,tz:sign});
  }
  const v = test('velocityEdge',{speed:56.59,catchUpShare:.1,nitroTime:1,
    bargeZ:48,kickTime:h,kickZ:e});
  assert.equal(v.domain,e>0?'velocity':'compatible');
  const a = (3.124+e)*h/(1-Math.exp(-P.wallAlignRate*h));
  const r = test('rateEdge',{railRecovery:h},{coast:true},{tx:Math.sin(a),tz:Math.cos(a)});
  if (e) assert.equal(r.domain,e>0?'rate':'compatible');
  edges.push([e,v.vz,r.yawRate,v.domain,r.domain]);
}
test('both',{speed:56.59,nitroTime:1,catchUpShare:.1,kickTime:h,kickZ:2,
  bargeZ:48,railRecovery:h},{},{tx:1,tz:0});
assert(domains.both);
assert.equal(test('kickClear',{kickX:.003,bargeZ:.02,railRecovery:.1}).next.railRecovery,0);
const car = new Car();
car.speed = 30;
car.protectTimer = 1;
car.applyNitro();
car.applyHit(.15);
car.applyHit(.4,1,1.5);
car.reactToAttack('missile',-3,2);
car.knock(1,0,30,'victim',1);
car.applyShove(-1,0);
const before = structuredClone(car);
const q = test('methods',stateOf(car));
assert.equal(q.next.attackProtect,1.5-h);
assert.deepEqual(structuredClone(car),before);
assert.equal(car.protectTimer,1);
const second = new DrivingIntent(), saved = structuredClone(q);
assert.equal(second.compute(base,{},h),'staged');
assert.deepEqual(q,saved);
assert.equal(calc.compute(q.next,{},h),'staged');
assert.notEqual(calc.result,q);
assert.deepEqual(q,saved);
let failures = 0;
function refuse(reason,state=base,input={},dt=h,context) {
  const previous = calc.result, copy = structuredClone(previous);
  assert.equal(calc.compute(state,input,dt,context),reason);
  assert.equal(calc.result,null);
  assert.deepEqual(previous,copy);
  assert.equal(calc.compute(base,{},h),'staged');
  failures++;
}
refuse('invalid-state',q.next);
for (const key of fields) {
  const missing = {...base};
  delete missing[key];
  refuse('invalid-state',missing);
  refuse('invalid-state',{...base,[key]:NaN});
}
for (const dt of [0,1/30,h+Number.EPSILON,NaN,Infinity,'1']) refuse('invalid-step',base,{},dt);
for (const patch of [{cfg:P},{speed:Infinity},{kickTime:-h},{steer:2},{catchUpShare:.11},{slowShare:-1}])
  refuse('invalid-state',{...base,...patch});
for (const input of [null,[],{coast:0},{brake:1},{steer:NaN},{steer:-Infinity},{steer:-1.01},
  {steer:undefined},{x:0},Object.create({brake:true})]) refuse('invalid-input',base,input);
for (const ctx of [undefined,null,{},[0,1],{tx:0,tz:0},{tx:1,tz:1},{tx:0,tz:Infinity},{tx:NaN,tz:1}])
  refuse('invalid-tangent',{...base,railRecovery:h},{},h,ctx);
car.applyDamage(100); // protected
car.protectTimer = 0;
car.applyDamage(100);
assert(car.wrecked && car.respawnTimer>0);
refuse('wrecked',stateOf(car));
refuse('invalid-state',car);
refuse('invalid-result',{...base,speed:Number.MAX_VALUE,bargeZ:Number.MAX_VALUE});
let called = false;
refuse('invalid-input',base,{get steer(){ called=true; return 1; }});
refuse('invalid-state',{...base,get speed(){ called=true; return 1; }});
assert(!called);
const p = Proxy.revocable({},{});
p.revoke();
refuse('invalid',p.proxy);
console.log(JSON.stringify({blob,fields:fields.length,counts,domains,edges,errors,failures}));
