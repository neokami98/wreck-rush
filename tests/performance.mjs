import assert from 'node:assert/strict';
import { FrameStats } from '../js/performance.js';
import { CONFIG } from '../js/config.js';

const s = new FrameStats();
s.record(0,0,0,0);
let t = 0;
for (let i = 1; i <= 100; i++) s.record(t += i, i, 2*i, 1);
assert.deepEqual(s.percentiles(), [50,95,99]);
assert.deepEqual([s.n,s.ms,s.peak,s.long,s.severe,s.calls,s.triangles,s.render,s.maxCalls],
  [100,5050,100,75,50,5050,10100,100,100]);
s.breakSample();
s.record(t += 10000,0,0,0);
assert.equal(s.ms,5050);
for (let i = 0; i < CONFIG.monitor.capacity; i++) s.record(t += 10,3,20,1);
assert.deepEqual(s.percentiles(),[10,10,10]);
assert.equal(s.fps,100);
assert.equal(s.peak,100);
assert.equal(s.samples.length,CONFIG.monitor.capacity);
s.reset();
assert.equal(s.n,0);
assert.equal(s.peak,0);
console.log('Timing, rolling percentiles, full-run totals, gap exclusion and reset passed.');
