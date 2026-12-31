// Opt-in only. A body pose specifies the bottom centre, never a wheel or
// ground contact. Ground queries take an independently owned contact point.
import { createDeckSurface } from './track-decks.js';
import { fields } from './maps/spatial.js';
import { obstacles, separator, sweptBounds, disjoint } from './maps/body-obstacles.js';
import { support } from './maps/body-support.js';
import { walker } from './maps/body-trace.js';

const defaults = {halfWidth:1.04,halfLength:2.06,height:1.3,rail:1.1,thickness:.5};
function range(value,min,max) {
  if (!Number.isFinite(value) || value<min || value>max) throw new RangeError('unsupported collision range');
  return value;
}
function pose(x,y,z,yaw) {
  range(x,-10100,10100); range(y,-10100,10100); range(z,-10100,10100);
  range(yaw,-2*Math.PI,2*Math.PI);
}

export function createCollision(data,options={}) {
  fields(options,'collision',Object.keys(defaults));
  const config = {...defaults};
  for (const k of Object.keys(config)) if (Object.hasOwn(options,k)) config[k]=options[k];
  Object.freeze(config);
  const w=range(config.halfWidth,1,5), l=range(config.halfLength,2,3);
  const h=range(config.height,1.2,12);
  range(config.rail,.2,3);
  range(config.thickness,.05,5);
  const road = createDeckSurface(data);
  const headroom=Math.min(...road.crossings.map(c=>c.headroom));
  const regions = new Array(road.cells).fill(null);
  for (const rule of road.crossings) {
    if (rule.thickness!==config.thickness || config.rail>rule.headroom) {
      throw new TypeError('incompatible crossing envelope');
    }
    for (const deck of ['upper','lower']) {
      const [a,b]=rule[deck];
      regions.fill(Object.freeze({deck,crossing:rule.id}),road.parameters.indexOf(a),road.parameters.indexOf(b));
    }
  }
  const mesh = obstacles(road,config), test = separator(), check = support(road,mesh);
  const walk=walker(road,mesh);
  const box = {w,l,h,dx:0,dy:0,dz:0}, result={}, query={};
  function place(x,y,z,yaw,dx=0,dy=0,dz=0,pad=0) {
    box.x=x; box.y=y; box.z=z;
    box.dx=dx; box.dy=dy; box.dz=dz;
    box.w=w+pad; box.l=l+pad;
    box.sin=Math.sin(yaw); box.cos=Math.cos(yaw);
  }
  function contact(out,p,start) {
    out.id=p.id;
    out.cell=p.cell;
    out.region=regions[p.cell];
    out.side=p.side;
    out.kind=p.normal ? 'slab' : 'rail';
    const feature=start ? result.startFeature : result.feature;
    out.feature=feature ?? 'ambiguous';
    out.nx=feature ? (start ? result.sx : result.nx) : null;
    out.ny=feature ? (start ? result.sy : result.ny) : null;
    out.nz=feature ? (start ? result.sz : result.nz) : null;
  }
  function reset(out) {
    out.status='clear';
    out.candidates=out.contacts=0;
    out.id=out.cell=out.region=out.side=out.kind=out.feature=null;
    out.nx=out.ny=out.nz=null;
    out.bottom=null;
    out.safe=out.time=1;
    out.initial=null;
    out.entering=false;
    out.supportCells=0;
    out.highest=out.lowest=null;
  }
  function inspect(out) {
    const ids=mesh.candidates(box,out);
    if (out.status==='budget') { out.safe=0; return out; }
    for (let i=0; i<out.candidates; i++) {
      const p=mesh.shapes[ids[i]];
      if (!test(box,p,result)) continue;
      const start=result.depth>=-1e-8;
      const status=start ? (result.depth>1e-8 ? 'overlap' : 'touch') :
        result.entry<=Math.min(1,result.exit) ? 'hit' : 'possible';
      if (start && out.initial!=='overlap') out.initial=status;
      if (result.opens && (box.dx || box.dy || box.dz)) continue;
      const time=start ? 0 : Math.max(0,Math.min(1,result.entry));
      out.safe=Math.min(out.safe,result.lower);
      out.contacts++;
      if (out.id!==null && (time>out.time || (time===out.time &&
          (out.status==='overlap' && status!=='overlap' ||
           status===out.status && p.id>out.id)))) continue;
      out.status=status;
      out.time=time;
      out.entering=(status==='hit' || status==='touch') && result.entry<=1 &&
        result.exit>Math.max(0,result.entry) &&
        !!(box.dx || box.dy || box.dz);
      contact(out,p,start);
    }
    return out;
  }
  function overlap(x,y,z,yaw,out={}) {
    pose(x,y,z,yaw);
    place(x,y,z,yaw);
    reset(out);
    return inspect(out);
  }
  function sweep(x,y,z,yaw,dx,dy,dz,out={}) {
    pose(x,y,z,yaw);
    range(Math.hypot(range(dx,-16,16),range(dy,-16,16),range(dz,-16,16)),0,16);
    place(x,y,z,yaw,dx,dy,dz);
    reset(out);
    return inspect(out);
  }
  function owned(x,y,z,owner) {
    if (!owner) throw new TypeError('missing owner');
    const {hit}=road.acquire(x,z,y,1e-8,owner,query);
    if (hit?.owner!==owner) throw new TypeError('owner does not match ground reference');
    return hit;
  }
  function fit(x,y,z,yaw,owner,out={}) {
    pose(x,y,z,yaw);
    const hit=owned(x,y,z,owner);
    return placement(x,hit.y,z,yaw,hit.cell,out);
  }
  function placement(x,y,z,yaw,cell,out) {
    reset(out);
    place(x,y,z,yaw);
    const failure=check(box,cell,out);
    // Even the lowest part of the clipped footprint must be able to
    // reach this bottom without crossing a declared upper soffit.
    if (failure || !(out.highest>=y-1e-8 && out.highest<=y+1.5 &&
        out.highest+.14-out.lowest<=headroom)) {
      out.status=failure ?? 'unsupported';
      out.safe=0;
      return out;
    }
    box.y=out.bottom=out.highest+.14;
    return inspect(out);
  }
  function trace(x,y,z,owner,toX,toZ,out={}) {
    pose(x,y,z,0);
    pose(toX,y,toZ,0);
    range(Math.hypot(toX-x,toZ-z),0,16);
    const hit=owned(x,y,z,owner);
    out.startY=hit.y;
    out.status=walk(hit,toX,toZ,out);
    return out;
  }

  // Atomic segment. Trace supplies the continuous ground path, fitted
  // endpoints define a linear bottom path. Do not integrate a partial stop.
  const from={}, to={}, footprint={}, bounds={};
  const diameter=2*Math.hypot(w,l);

  // Depth-first, left first. Each failed parent is replaced by BOTH closed
  // halves. No child fits, acquires, scans the grid or commits a pose.
  function turn(x,z,yaw,dx,dy,dz,delta,out) {
    const path=out.path;
    place(x,from.bottom,z,yaw+delta/2,dx,dy,dz,diameter*Math.sin(Math.abs(delta)/4));
    // Root AABB contains every physical pose, even if a child envelope
    // protrudes. Retain all its candidates, including unrelated sheets.
    const ids=mesh.candidates(box,out);
    if (out.status==='budget') return 'budget';
    const cost=Math.max(1,Math.ceil(out.candidates/64));
    let credits=30, lo=0, span=1;
    for (;;) {
      if (out.intervals) {
        if (credits<cost) return 'budget';
        credits-=cost;
        place(x+dx*lo,from.bottom+dy*lo,z+dz*lo,yaw+delta*(lo+span/2),
          dx*span,dy*span,dz*span,diameter*Math.sin(Math.abs(delta)*span/4));
      }
      out.intervals++;
      // Enclose the whole padded translation. Extra outward room for
      // coordinate roundoff. Never remove a candidate from the root list.
      sweptBounds(box,bounds,1e-8+1e-10);
      if (!(bounds.x0<=bounds.x1 && bounds.y0<=bounds.y1 && bounds.z0<=bounds.z1)) return 'uncertain';
      let failed=false;
      for (let i=0;i<out.candidates;i++) {
        const p=mesh.shapes[ids[i]];
        out.turnVisits++;
        if (disjoint(bounds,p)) { out.aabbSkips++; continue; }
        out.tests++;
        // Even a nominally opening touch of a padded shape must refine.
        if (test(box,p,result)) { failed=true; break; }
      }
      if (!failed) {
        // Seed children from the original trace at the interval midpoint.
        let cell=out.owner.cell;
        if (span<1) {
          let j=0;
          while (j<path.count && path.steps[j].t<lo+span/2) j++;
          if (j===path.count) return 'uncertain';
          cell=path.steps[j].cell;
        }
        const failure=check(box,cell,footprint,false);
        out.supportCells+=footprint.supportCells;
        out.visits+=footprint.supportCells;
        if (failure==='budget') return failure;
        failed=!!failure;
      }
      if (failed) {
        if (span===1/64) return 'possible';
        span/=2;
      } else {
        lo+=span;
        if (lo===1) return null;
        // Pop completed right siblings. Dyadic endpoints are exact.
        while (lo%(2*span)===0) span*=2;
      }
    }
  }

  function move(x,y,z,yaw,owner,toX,toZ,toYaw,out={}) {
    pose(x,y,z,yaw);
    pose(toX,y,toZ,toYaw);
    const delta=Math.atan2(Math.sin(toYaw-yaw),Math.cos(toYaw-yaw));
    range(Math.abs(delta),0,.2);
    reset(out);
    out.intervals=out.tests=out.visits=0;
    out.turnVisits=out.aabbSkips=out.endpointTests=0;
    const path=trace(x,y,z,owner,toX,toZ,out.path ??= {});
    out.owner=owner; out.y=y; out.safe=0;
    if (path.status!=='clear') {
      out.status=path.status;
      return out;
    }
    // Both endpoint identities and heights were established by the walk.
    placement(x,path.startY,z,yaw,owner.cell,from);
    out.visits=from.supportCells;
    out.tests=out.endpointTests=from.status==='budget' ? 0 : from.candidates;
    if (from.status!=='clear') {
      Object.assign(out,from);
      out.time=out.safe=0;
      return out;
    }
    placement(toX,path.y,toZ,toYaw,path.owner.cell,to);
    out.visits+=to.supportCells;
    if (to.status!=='budget') out.tests+=to.candidates;
    out.endpointTests=out.tests;
    if (to.bottom===null || to.status==='budget') {
      out.status=to.status;
      return out;
    }
    const dx=toX-x, dy=to.bottom-from.bottom, dz=toZ-z;
    range(Math.hypot(dx,dy,dz),0,16);
    let failure;
    if (delta) {
      failure=to.status==='clear' ? turn(x,z,yaw,dx,dy,dz,delta,out) : 'possible';
    } else {
      place(x,from.bottom,z,yaw,dx,dy,dz);
      out.intervals=1;
      inspect(out);
      if (out.status!=='budget') out.tests+=out.candidates;
      if (out.status!=='clear' || to.status!=='clear') {
        if (out.status==='clear') out.status='uncertain';
        return out;
      }
      failure=check(box,owner.cell,footprint,false);
      out.supportCells=footprint.supportCells;
      out.visits+=out.supportCells;
    }
    if (failure) {
      out.status=failure;
      if (delta) { out.time=null; out.feature='ambiguous'; }
      return out;
    }
    for (let i=0; i<path.count; i++) {
      const {t,y:ground}=path.steps[i], rise=from.bottom+t*dy-ground;
      if (rise<0 || rise>1.65) {
        out.status='unsupported'; out.safe=0;
        return out;
      }
    }
    out.safe=1; out.owner=path.owner; out.y=path.y; out.bottom=to.bottom;
    return out;
  }
  return Object.freeze({road,config,fit,overlap,sweep,trace,move});
}
