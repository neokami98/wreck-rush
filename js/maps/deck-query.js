// Rare cancellation at a shared edge needs a consistent sign on both sides.
// Convert a binary64 coordinate to an integer in units of 2^-1074.
function units(x) {
  if (!x) return 0n;
  if (Math.abs(x)<2**-128) return BigInt(x*2**1023*2**51);
  return BigInt(x*2**192) << 882n;
}

function edge(a,b,x,z) {
  const p = (b.z-a.z)*(x-a.x), q = (b.x-a.x)*(z-a.z);
  const det = p-q;
  if (Math.abs(det)>8*Number.EPSILON*(Math.abs(p)+Math.abs(q))) return det;
  if (x===a.x && z===a.z || x===b.x && z===b.z) return 0;
  const exact = (units(b.z)-units(a.z))*(units(x)-units(a.x))-
    (units(b.x)-units(a.x))*(units(z)-units(a.z));
  if (!exact) return 0;
  // A subnormal distance can still determine membership, even when its
  // contribution to the reported barycentric coordinate rounds to zero.
  const abs = exact<0n ? -exact : exact;
  const value = Number(abs>>1500n)*2**-648 || Number.MIN_VALUE;
  return exact<0n ? -value : value;
}

const tile = x=>Math.floor(x/16);
const key = (x,z)=>x*2048+z;

function interpolate(values,i,t) {
  const end = values[i+1];
  const value = values[i]+t*(end-values[i]);
  // Preserve the half-open station even if a point just short rounds up.
  return value<end ? value : end-end*(Number.EPSILON/2);
}

function indexCells(boxes) {
  const grid = new Map();
  for (const [i,b] of boxes.entries()) {
    for (let x=tile(b.minX); x<=tile(b.maxX); x++) {
      for (let z=tile(b.minZ); z<=tile(b.maxZ); z++) {
        const k = key(x,z);
        if (!grid.has(k)) grid.set(k,[]);
        const ids = grid.get(k);
        if (ids.length>=256) throw new TypeError('column candidate budget exceeded');
        ids.push(i);
      }
    }
  }
  return grid;
}

export function deckQueries(road,boxes,regions,crossings) {
  const {cells,columns,starts,parameters} = road;
  const owners = regions.map((region,cell)=>Object.freeze({cell,
    crossing:region ? crossings[Math.abs(region)-1].id : null,
    deck:region ? (region>0 ? 'upper' : 'lower') : null}));
  const tokens = new Set(owners);
  const grid = indexCells(boxes);
  const panels = columns-1;
  const a = {}, b = {}, c = {}, normal = {};

  function testCell(i,x,z,out) {
    for (let k=0; k<2*panels; k++) {
      out.facesTested++;
      const face = i*2*panels+k;
      road.triangle(face,normal);
      road.vertex(normal.a,a);
      road.vertex(normal.b,b);
      road.vertex(normal.c,c);
      const wa = edge(b,c,x,z);
      if (wa<0) continue;
      const wb = edge(c,a,x,z);
      if (wb<0) continue;
      const wc = edge(a,b,x,z);
      if (wc<0) continue;
      const panel = k>>1, second = k&1;
      // Half-open end row and right column (except the outer rail).
      // ABD owns the diagonal. Its far vertex D belongs to the next row.
      if (second ? !wa || !wc : !wa && (panel<panels-1 || !wb)) continue;
      const area = wa+wb+wc;
      const t = (second ? wb+wc : wc)/area, f = (second ? wb : wb+wc)/area;
      const hit = out.hits[out.count++];
      hit.x = x;
      hit.z = z;
      hit.y = a.y+((b.y-a.y)*wb+(c.y-a.y)*wc)/area;
      hit.cell = i;
      hit.face = face;
      hit.nx = normal.nx;
      hit.ny = normal.ny;
      hit.nz = normal.nz;
      hit.lateral = 2*(panel+f)/panels-1;
      hit.s = interpolate(starts,i,t);
      hit.u = interpolate(parameters,i,t);
      hit.owner = owners[i];
      return;
    }
  }

  function column(x,z,out={}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new RangeError('expected finite X/Z');
    out.hits ??= [{},{}];
    out.count = out.candidates = out.cellsTested = out.facesTested = 0;
    out.hit = null;
    out.status = 'empty';
    if (Math.abs(x)>10016 || Math.abs(z)>10016) return out;
    const ids = grid.get(key(tile(x),tile(z)));
    if (!ids) return out;
    out.candidates = ids.length;
    for (let j=0; j<ids.length; j++) {
      const i = ids[j], box = boxes[i];
      if (x<box.minX || x>box.maxX || z<box.minZ || z>box.maxZ) continue;
      out.cellsTested++;
      testCell(i,x,z,out);
    }
    if (out.count) out.status = 'found';
    return out;
  }

  function acquire(x,z,y,window,previous=null,out={}) {
    if (!Number.isFinite(y) || !Number.isFinite(window) || window<0 || window>20) {
      throw new RangeError('expected finite contact Y and window in [0,20]');
    }
    if (previous!==null && !tokens.has(previous)) throw new TypeError('invalid surface owner');
    column(x,z,out);
    out.status = 'no-match';
    for (let j=0; j<out.count; j++) {
      const hit = out.hits[j];
      if (Math.abs(hit.y-y)>window) continue;
      if (previous) {
        const d = Math.abs(previous.cell-hit.cell);
        if (d>1 && d!==cells-1) continue;
      }
      if (out.hit) {
        out.hit = null;
        out.status = 'ambiguous';
        break;
      }
      out.hit = hit;
      out.status = 'acquired';
    }
    return out;
  }
  return {column,acquire};
}
