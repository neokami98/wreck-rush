import { createGroundedDriving } from '../js/grounded-driving.js';
import { fixtures, record, replay } from './grounded-stream.mjs';

for (const [name,data] of Object.entries(fixtures)) {
  const d = createGroundedDriving(data());
  for (const dir of [1,-1]) console.log(name,dir,JSON.stringify(record(d,dir).totals));
  if (name==='straight') continue;
  for (const near of [false,true]) {
    const stream = record(d,0,near);
    console.log(name,near?'rail':'mixed',JSON.stringify(stream.totals));
    for (const pattern of [[1],[2],[8],[8,2,1,4,3]]) replay(d,stream,pattern);
    console.log('matched reordered replay 1, 2, 8, mixed');
  }
}
