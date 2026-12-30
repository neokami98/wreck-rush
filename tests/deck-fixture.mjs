import { flat, knot } from './surface-fixture.mjs';
import { bends } from './curve-fixture.mjs';

// Continuous lifted lemniscate. Start at the left tip, away from both passes.
export function eight(lift=10,profile=true,n=24,tolerance=.025) {
  const step = 2*Math.PI/n;
  const knots = Array.from({length:n},(_,i)=>{
    const t = (i-n/4)*step, s = Math.sin, c = Math.cos;
    const slope = profile ? 6 : 0;
    return knot([165*s(t),lift/2*c(t)+slope*s(t),85*s(2*t)],
      [165*step*c(t),step*(-lift/2*s(t)+slope*c(t)),170*step*c(2*t)],
      profile ? 7+1.2*s(t+.6) : 7,profile ? .18*c(t+.3) : 0);
  });
  const crossings = [{id:'ribbon',upper:[n/4-1,n/4+1],lower:[3*n/4-1,3*n/4+1],
    thickness:.5,headroom:3,margin:.25}];
  return {schemaVersion:5,closed:true,knots,crossings,tolerance};
}

// A three-crossing wave and an unsupported three-pass rose.
export function multiple(triple=false) {
  const n = 48, step = (triple ? Math.PI : 2*Math.PI)/n, {sin:s,cos:c} = Math;
  const knots = Array.from({length:n},(_,i)=>{
    const t = (i-(triple ? 8 : 12))*step;
    if (triple) return knot([250*s(3*t)*c(t),10*c(2*t+.4),250*s(3*t)*s(t)],
      [250*step*(3*c(3*t)*c(t)-s(3*t)*s(t)),-20*step*s(2*t+.4),250*step*(3*c(3*t)*s(t)+s(3*t)*c(t))],5);
    return knot([400*s(t),8*c(t),95*s(4*t)],[400*step*c(t),-8*step*s(t),380*step*c(4*t)],5);
  });
  const crossings = (triple ? [[8,24]] : [[6,42],[12,36],[18,30]]).map(([a,b])=>({
    id:'span-'+a,upper:[a-1,a+1],lower:[b-1,b+1],thickness:.5,headroom:3,margin:.25}));
  return {schemaVersion:5,closed:true,knots,crossings};
}

export function pinch(gap) {
  const d = flat(bends(gap));
  d.knots[9].tangent[0] = -85;
  for (const i of [6,7,8,9]) d.knots[i].point[1] = 6;
  return {...d,schemaVersion:5,crossings:[{id:'pinch',upper:[7,11],lower:[1,4],thickness:.5,headroom:3,margin:.25}]};
}

export function crowded(bank) {
  const d = eight(18,true,64,.005);
  d.crossings[0].upper = [13,19];
  d.crossings[0].lower = [45,51];
  d.knots.forEach((k,i)=>{
    k.halfWidth = 15;
    k.bank = Math.abs(i-16)<3 || Math.abs(i-48)<3 ? (i%2 ? bank : -bank) : 0;
  });
  return d;
}
