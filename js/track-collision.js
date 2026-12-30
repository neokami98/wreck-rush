// Opt-in only. A body pose specifies the bottom centre, never a wheel or
// ground contact. Ground queries take an independently owned contact point.
import { createDeckSurface } from './track-decks.js';
import { fields } from './maps/spatial.js';
import { obstacles, separator } from './maps/body-obstacles.js';
import { support } from './maps/body-support.js';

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
  const box = {w,l,h,dx:0,dy:0,dz:0}, result={}, query={};
  function place(x,y,z,yaw) {
    box.x=x; box.y=y; box.z=z;
    box.sin=Math.sin(yaw); box.cos=Math.cos(yaw);
  }
  function contact(out,p) {
    out.id=p.id;
    out.cell=p.cell;
    out.region=regions[p.cell];
    out.side=p.side;
    out.kind=p.normal ? 'slab' : 'rail';
    out.feature=result.feature ?? 'ambiguous';
    out.nx=result.feature ? result.nx : null;
    out.ny=result.feature ? result.ny : null;
    out.nz=result.feature ? result.nz : null;
  }
  function reset(out) {
    out.status='clear';
    out.candidates=out.contacts=0;
    out.id=out.cell=out.region=out.side=out.kind=out.feature=null;
    out.nx=out.ny=out.nz=null;
    out.bottom=null;
  }
  function inspect(out) {
    const ids=mesh.candidates(box,out);
    if (out.status==='budget') return out;
    for (let i=0; i<out.candidates; i++) {
      const p=mesh.shapes[ids[i]];
      if (!test(box,p,result)) continue;
      const status=result.depth>1e-8 ? 'overlap' : 'touch';
      out.contacts++;
      if (out.status==='overlap' && status==='touch') continue;
      if (status===out.status && p.id>out.id) continue;
      out.status=status;
      contact(out,p);
    }
    return out;
  }
  function overlap(x,y,z,yaw,out={}) {
    pose(x,y,z,yaw);
    place(x,y,z,yaw);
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
    reset(out);
    place(x,y,z,yaw);
    const failure=check(box,hit.cell,out);
    if (failure || !(out.highest>=hit.y-1e-8 && out.highest<=hit.y+1.5)) {
      out.status=failure ?? 'unsupported';
      return out;
    }
    box.y=out.bottom=out.highest+.14;
    return inspect(out);
  }
  return Object.freeze({road,config,fit,overlap});
}
