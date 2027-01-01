import {course,start,follow} from './course.js';
import {createDrive,interpolate,h} from './drive.js';
import {scene} from './scene.js';

const $=s=>document.querySelector(s);
const display=$('pre'), pause=$('#pause'), tour=$('#tour');
const d=createDrive(course()),road=d.world.road;
let draw;
try {draw=scene($('canvas'),road)}
catch(e){display.textContent=e.message;throw e}
const held=new Set(), fingers=new Map();
let actor,p,path,auto=false,running=false,lag=0,last=0,contacts,holds,rejected,over,levels,seams,error,sim=0,cpu=0,frame=0;
function run(on){
  running=on&&!error;
  pause.textContent=running?'Pause':p.tick?'Resume':'Start';
  last=0;
  if(!running){held.clear();fingers.clear()}
}
function reset(script=false){
  if(actor)d.dispose(actor);
  actor=d.spawn(start(road,road.distanceAt(2)-42));
  p=d.read(actor);path=[p,p];auto=script;
  tour.classList.toggle('on',auto);
  contacts=holds=rejected=over=seams=lag=0;
  error='';levels=new Set();
  run(false);run(script);
}
reset();
pause.onclick=()=>run(!running);
$('#reset').onclick=()=>reset();
tour.onclick=()=>reset(!auto);
const controls=['ArrowLeft','ArrowRight','KeyA','KeyD','KeyS','ArrowDown','Space'];
window.onkeydown=e=>{
  if(controls.includes(e.code)){
    e.preventDefault();held.add(e.code);
    if(!running)run(true);
    auto=false;tour.classList.remove('on');
  }else if(!e.repeat){
    if(e.code==='KeyP') run(!running);
    if(e.code==='KeyR') reset();
  }
};
window.onkeyup=e=>held.delete(e.code);
window.onblur=()=>run(false);
document.onvisibilitychange=()=>{if(document.hidden)run(false)};
for(const el of document.querySelectorAll('[data-key]')){
  el.onpointerdown=e=>{
    el.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId,el.dataset.key);
    auto=false;tour.classList.remove('on');if(!running)run(true);
  };
  el.onlostpointercapture=el.onpointerup=el.onpointercancel=e=>fingers.delete(e.pointerId);
}
const down=k=>held.has(k)||[...fingers.values()].includes(k);
function tick(){
  const steer=Number(down('ArrowRight')||down('KeyD'))-Number(down('ArrowLeft')||down('KeyA'));
  const input=auto?follow(road,p):{steer,brake:down('Space')||down('ArrowDown')||down('KeyS')};
  const r=d.step(actor,p,input);
  if(r.error){error=r.error;rejected++;run(false);return}
  if(r.next.side)contacts++;
  if(r.status==='held')holds++;
  if(Math.abs(p.s-r.next.s)>road.length/2) seams++;
  path=r.path;p=r.next;
  if(p.owner.deck && road.column(p.x,p.z).count===2)levels.add(p.owner.deck);
}
function paint(time){
  const diff=last?time-last:0;last=time;
  if(running){
    frame=diff;
    lag+=diff/1000;
    const t=performance.now();
    let n=0;
    while(lag>=h&&n<8&&running){tick();if(!error)lag-=h;n++}
    if(lag>=h)over++;
    sim=performance.now()-t;
  }
  const t=performance.now();
  draw(interpolate(path,error?1:Math.min(1,lag/h)));
  cpu=performance.now()-t;
  const g=road.guideAt(p.u), fixed=x=>x.toFixed(2);
  display.textContent=[
    (error?'STOP '+error:running?(auto?'AUTO':'MANUAL'):'PAUSED')+' · '+(p.owner.deck||'road')+' / '+p.owner.cell,
    fixed(p.state.speed)+' m/s · s '+fixed(p.station)+' m',
    'XZ '+fixed(p.x)+' '+fixed(p.z)+' · yaw '+fixed(p.yaw),
    'ground '+fixed(p.y)+' · base '+fixed(p.bottom),
    'bank '+fixed(g.bank)+' · grade '+fixed(g.grade),
    'tick '+p.tick+' · rail '+contacts+' · held '+holds+' · refused '+rejected,
    'frame '+fixed(frame)+' · sim '+fixed(sim)+' · draw '+fixed(cpu)+' ms',
    'due '+Math.floor(lag/h)+' · overload '+over+' · seam '+seams,
    'crossed '+([...levels].join(' + ')||'—')+(p.state.drifting?' · DRIFT':p.state.boostTime?' · BOOST':'')
  ].join('\n');
  requestAnimationFrame(paint);
}
requestAnimationFrame(paint);
