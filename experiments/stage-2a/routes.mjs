import assert from 'node:assert/strict';
import {course,start,follow} from './course.js';
import {createDrive,dynamics} from './drive.js';
import {Car} from '../../js/car.js';
import {fixtures} from '../../tests/grounded-stream.mjs';
import {audit,hash,maximum,add,check} from './verify.mjs';

function run(d,name,dir,seed,deck,repeat) {
  const w=d.world, road=w.road;
  const centre=deck?road.column(0,0).hits.find(v=>v.owner.deck===deck):null;
  const lane=deck?(seed-4.5)*.075:(seed-1)*.12;
  const from=start(road,centre?centre.s-dir*26:12.345,lane);
  const car=new Car();
  car.travel=car.yaw=from.yaw;
  car.speed=dir<0?-(4+seed%6):[12,27,35,47][seed%4];
  if(car.speed>36) car.applyNitro();
  if(dir<0) car.reverseHeld=true;
  const actor=d.spawn(from,dynamics(car)), initial=d.read(actor);
  const row={name,dir,seed,deck,repeat,initial,status:{},work:{},maxSpeed:0,stack:0,seams:0,decks:[],travel:0};
  const digest=hash();
  while(dir*row.travel<(deck?52:road.length)) {
    const p=d.read(actor), input=follow(road,p,dir<0,lane), r=d.step(actor,p,input);
    add(row.status,r.error??r.status);
    if(r.error || p.tick>=12000) {row.failure={p,input,r};break}
    if(!repeat) audit(w,p,r);
    const q=r.next;
    maximum(row.work,r.work);
    if(Math.abs(p.s-q.s)>road.length/2) row.seams++;
    if(p.owner.deck!==q.owner.deck && q.owner.deck) row.decks.push(q.owner.deck);
    if(q.owner.deck && road.column(q.x,q.z).count===2){
      if(deck) assert.equal(q.owner.deck,deck);
      row.stack++;
    }
    row.maxSpeed=Math.max(row.maxSpeed,Math.abs(q.state.speed));
    row.travel=q.station-initial.station;
    digest.update(JSON.stringify([input,r]));
  }
  row.ticks=d.read(actor).tick; d.dispose(actor);
  row.digest=digest.digest('hex');
  row.complete=!row.failure && row.stack>0 && (deck || (row.seams===1 &&
    row.decks.join()===(dir>0?'upper,lower':'lower,upper')))?true:false;
  return row;
}
let bad=0;
for(const [name,make] of Object.entries({glass:course,ordinary:fixtures.ordinary,dense:fixtures.dense})){
  const d=createDrive(make());
  for(const dir of [1,-1]) for(const deck of [null,'upper','lower']){
    for(let seed=0;seed<(deck?10:3);seed++){
      const args=[d,name,dir,seed,deck], a=run(...args,0), b=run(...args,1);
      assert.equal(a.digest,b.digest);
      assert.equal(a.complete,b.complete);
      console.log(JSON.stringify({...a,repeatDigest:b.digest}));
      if(!a.complete) bad++;
    }
  }
}
check(!bad,{incomplete:bad});
