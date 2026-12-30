import { knot } from './surface-fixture.mjs';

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
