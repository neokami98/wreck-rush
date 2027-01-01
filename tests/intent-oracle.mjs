// Observation only. The query imports are separate from the production class.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../js/config.js';
import { DrivingIntent } from '../js/driving-intent.js';

export const h = CONFIG.physics.step;
assert.equal(h,1/60);
const url = new URL('../js/car.js',import.meta.url);
const original = readFileSync(url,'utf8').replaceAll('\r\n','\n');
export const blob = createHash('sha1').update('blob '+Buffer.byteLength(original)+'\0'+original).digest('hex');
assert.equal(blob,'0724ffc14eb4224616256177ea51789bff3ea6dc');
const position = '    this.x += (vx + this.kickX + bgx) * dt;\n    this.z += (vz + this.kickZ + bgz) * dt;';
const walls = '    // 7. Walls: clamp to the road and slide along the barrier.';
for (const mark of [position,walls]) assert.equal(original.split(mark).length,2);
assert(original.indexOf(position)<original.indexOf(walls));
const hooks = registerHooks({load(id,context,next) {
  const file = next(id,context);
  if (!id.startsWith(url.href+'?intent-')) return file;
  assert.equal(String(file.source).replaceAll('\r\n','\n'),original);
  const timed = id.endsWith('-timed'), stop = !id.endsWith('-observe');
  const header = timed ? '' : 'export let observe; export function listen(fn){ observe=fn; }\n';
  const v = timed ? '' : '    const requestX=vx+this.kickX+bgx, requestZ=vz+this.kickZ+bgz;\n';
  const seam = (timed ? '' : '    observe(this,requestX,requestZ,events);\n') + (stop?'    return;\n':'');
  const source = header+original.replace(position,v+position).replace(walls,seam+walls);
  assert.equal(source.slice(header.length).replace(v+position,position).replace(seam+walls,walls),original);
  return {...file,source};
}});
const full = await import('../js/car.js?intent-observe');
const prefix = await import('../js/car.js?intent-prefix');
export const TimedCar = (await import('../js/car.js?intent-timed')).Car;
hooks.deregister();
export const ObservedCar = full.Car, PrefixCar = prefix.Car;
export const fields = ('yaw travel speed steer drifting driftTime boostTime nitroTime slowShare slowTime '+
  'catchUpShare attackProtect bargeX bargeZ kickX kickZ pendingX pendingZ pendingSpeed kickTime '+
  'railRecovery braking coasting reverseHeld stillTime longAccel wrecked').split(' ');
export function stateOf(c) {
  return Object.freeze(Object.fromEntries(fields.map(k=>[k,c[k]])));
}
export const contextOf = c=>Object.freeze({tx:c.proj.tx,tz:c.proj.tz});
export function seed(c,row) {
  Object.assign(c,row.state);
  Object.assign(c.proj,row.context);
  c.x = row.x ?? 0;
  c.z = row.z ?? 0;
  return c;
}
let capture;
function observe(c,vx,vz,events) {
  assert(!capture);
  capture = {next:stateOf(c),vx,vz,x:c.x,z:c.z,events:events.slice()};
}
full.listen(observe);
prefix.listen(observe);
export function tick(c,input,track) {
  const events = [];
  capture = null;
  c.step(h,input,track,events);
  assert(capture);
  return {...capture,all:events};
}
export const angle = yaw=>Math.atan2(Math.sin(yaw),Math.cos(yaw));
export function compare(row,ref,calc=new DrivingIntent(),errors={}) {
  const {state,input,context,x=0,z=0} = row;
  assert.equal(calc.compute(state,input,h,context),'staged');
  const q = calc.result;
  assert.deepEqual(q.next,ref.next);
  for (const v of Object.values(q.next)) assert(typeof v==='boolean' || Number.isFinite(v));
  assert.equal(q.vx,ref.vx);
  assert.equal(q.vz,ref.vz);
  assert.equal(x+q.vx*h,ref.x);
  assert.equal(z+q.vz*h,ref.z);
  assert.equal(q.delta,ref.next.yaw-state.yaw);
  assert.equal(q.yawRate,(ref.next.yaw-state.yaw)/h);
  assert(q.heading>=-Math.PI && q.heading<Math.PI);
  const heading = Math.abs(angle(q.heading-angle(ref.next.yaw)));
  const roundtrip = Math.abs(angle(angle(state.yaw)+q.yawRate*h-angle(ref.next.yaw)));
  assert(heading<=1e-12 && roundtrip<=1e-12);
  errors.heading = Math.max(errors.heading||0,heading);
  errors.roundtrip = Math.max(errors.roundtrip||0,roundtrip);
  assert.equal(typeof q.driftBoost,'boolean');
  assert.deepEqual(ref.events,q.driftBoost ? [{type:'driftBoost'}] : []);
  const fast = Math.hypot(ref.vx,ref.vz)>104.6;
  const turn = Math.abs((ref.next.yaw-state.yaw)/h)>3.124;
  assert.equal(q.domain,fast ? (turn?'both':'velocity') : (turn?'rate':'compatible'));
  return q;
}
export function check(row,calc,errors) {
  return compare(row,tick(seed(new PrefixCar(),row),row.input),calc,errors);
}
