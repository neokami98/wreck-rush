// Recheck retained durations and produce a compact table, without retiming.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=name=>readFileSync('docs/diagnostics/a3.3-f-stage-2a/'+name+'.jsonl','utf8')
  .trim().split('\n').map(JSON.parse).filter(r=>r.times);
const primary=read('pilot'), extra=read('pilotphases');
assert.equal(primary.length,24);
assert.equal(extra.length,4);
const log=console.log;
log('# Pilot distributions in milliseconds\n');
log('Each row lists nearest-rank median / p95 / p99 / maximum then strict counts above 2 / 4 / 16.667 ms. Columns sum 1, 2 or 8 consecutive groups without overlap. Peak indices in the JSON are zero-based within that column. C includes settlement. R uses the raw intent and direct sweep. Rail proposals diverge. D marks the single separately instrumented diagnostic.\n');
log('| Road | Input | Actors | Repeat | Path | 1 × 1040 | 2 × 520 | 8 × 130 |');
log('|---|---|---:|---:|---|---|---|---|');
for(const r of [...primary,...extra]){
  const matches=primary.filter(q=>q.n===r.n && q.name===r.name && q.recovery===r.recovery);
  assert.equal(matches.length,3);
  for(const m of matches) assert.equal(m.digest,r.digest);
  for(const [path,times] of r.times.entries()){
    assert.equal(times.length,1040);
    const cells=[];
    for(const [j,width] of [1,2,8].entries()){
      const values=[];
      for(let i=0;i<times.length;i+=width){
        let sum=0;
        for(let k=i;k<i+width;k++) sum+=times[k];
        values.push(sum);
      }
      const ordered=values.slice().sort((a,b)=>a-b);
      const ms=[.5,.95,.99,1].map(p=>Number(ordered[Math.ceil(p*values.length)-1].toFixed(5)));
      const over=[2,4,16.667].map(limit=>values.filter(x=>x>limit).length);
      const peak=values.indexOf(Math.max(...values));
      assert.deepEqual(r.sums[path][j],{n:values.length,ms,over,peak});
      assert.equal(r.worst[path][j].index,peak*width);
      cells.push(ms.join('/')+' ('+over.join('/')+')');
    }
    log('| '+[r.name,r.recovery?'rail':'turn',r.n,r.phases?'D':r.repeat,path?'R':'C',...cells].join(' | ')+' |');
  }
}
