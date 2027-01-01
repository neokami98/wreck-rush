import assert from 'node:assert/strict';
import { stream } from './intent-stream.mjs';

for (const mixed of [false,true]) {
  const {stats} = stream(mixed);
  console.log(JSON.stringify({trace:mixed?'mixed':'ordinary',...stats}));
  if (mixed) {
    for (const k of ['reward','reverseCap','coast','kick','barge','recovery','overspeed','bothBursts','protected'])
      assert(stats.classes[k]?.n,k);
    assert(stats.events.driftBoost===stats.classes.reward.n && stats.events.wallHit);
  }
}
let expected;
for (const pattern of [[1],[2],[8],[8,2,1,4,3]]) {
  const {stats} = stream(true,pattern,!!expected);
  console.log(JSON.stringify(expected ? {pattern,reorder:stats.reorder,digest:stats.digest,final:stats.final,
    errors:stats.errors} : {chain:true,...stats}));
  const key = [stats.digest,stats.final,stats.classes,stats.events,stats.errors];
  if (expected) assert.deepEqual(key,expected);
  expected = key;
}
