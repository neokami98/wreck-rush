// Isolated spatial road. The guide describes the design. Only indexed facets
// describe physical positions and normals, including on changing banks.
import { buildGuide, evaluate } from './maps/spatial.js';
import { validateProjection } from './maps/surface-topology.js';

function coordinate(value, end, closed) {
  if (!Number.isFinite(value)) throw new RangeError('expected finite station or parameter');
  if (!closed) return Math.max(0,Math.min(value,end));
  if (value>=0 && value<end) return value || 0;
  if (Math.round(value/end)*end===value) return 0;
  const r = value%end;
  return r<0 ? (r+end===end ? 0 : r+end) : r || 0;
}

function locate(starts, value) {
  let lo = 0, hi = starts.length-1;
  while (lo+1<hi) {
    const mid = (lo+hi)>>1;
    if (value<starts[mid]) hi = mid;
    else lo = mid;
  }
  return lo;
}

function checkIndex(i,count) {
  if (!Number.isInteger(i) || i<0 || i>=count) throw new RangeError('invalid surface index');
}

function mesh({ sections,lanes,starts,turns }) {
  const columns = lanes*2+1, cells = starts.length-1;
  const vertices = new Float64Array(sections.length*columns*3);
  const indices = new Uint32Array(cells*lanes*12);
  const normals = new Float64Array(indices.length);
  let p = 0;
  for (const {centre,offset} of sections) {
    for (let j=-lanes; j<=lanes; j++) {
      for (let k=0; k<3; k++) vertices[p++] = centre[k]+offset[k]*(j/lanes);
    }
  }

  function face(i,a,b,c,start,end,threshold) {
    indices[i] = a;
    indices[i+1] = b;
    indices[i+2] = c;
    a *= 3;
    b *= 3;
    c *= 3;
    const x = vertices[b]-vertices[a], y = vertices[b+1]-vertices[a+1], z = vertices[b+2]-vertices[a+2];
    const u = vertices[c]-vertices[a], v = vertices[c+1]-vertices[a+1], w = vertices[c+2]-vertices[a+2];
    const nx = y*w-z*v, ny = z*u-x*w, nz = x*v-y*u;
    const scale = Math.hypot(nx,ny,nz);
    if (!(ny>1e-6)) throw new TypeError('folded surface face '+i/3);
    // Every guide normal is within half the cell's turn budget of one end.
    for (const up of [start,end]) {
      if (!(nx*up[0]+ny*up[1]+nz*up[2]>=scale*threshold)) {
        throw new TypeError('excessive facet angle '+i/3);
      }
    }
    normals[i] = nx/scale;
    normals[i+1] = ny/scale;
    normals[i+2] = nz/scale;
  }

  let index = 0;
  for (let i=0; i<cells; i++) {
    const next = (i+1)%sections.length;
    const start = sections[i].up, end = sections[next].up;
    const threshold = Math.cos(.28-turns[i]/2);
    for (let j=0; j<columns-1; j++) {
      const a = i*columns+j, c = next*columns+j;
      face(index,a,a+1,c+1,start,end,threshold);
      face(index+3,a,c+1,c,start,end,threshold);
      index += 6;
    }
  }
  return { vertices,indices,normals,columns,cells };
}

export function createSurface(data) {
  const guide = buildGuide(data);
  validateProjection(guide.sections,guide.closed);
  return physicalSurface(guide);
}

// Internal assembly shared by the two topology validators.
export function physicalSurface(guide) {
  const { starts,parameters,spans,lanes,length,closed,tolerance,maxError } = guide;
  const { vertices,indices,normals,columns,cells } = mesh(guide);
  const vertexCount = vertices.length/3, triangleCount = indices.length/3;

  function vertex(i,out={}) {
    checkIndex(i,vertexCount);
    out.x = vertices[3*i];
    out.y = vertices[3*i+1];
    out.z = vertices[3*i+2];
    return out;
  }

  function triangle(i,out={}) {
    checkIndex(i,triangleCount);
    out.a = indices[3*i];
    out.b = indices[3*i+1];
    out.c = indices[3*i+2];
    out.nx = normals[3*i];
    out.ny = normals[3*i+1];
    out.nz = normals[3*i+2];
    return out;
  }

  function distanceAt(u) {
    u = coordinate(u,spans.length,closed);
    const i = locate(parameters,u);
    return starts[i]+(starts[i+1]-starts[i])*((u-parameters[i])/(parameters[i+1]-parameters[i]));
  }

  function guideAt(u,out={}) {
    u = coordinate(u,spans.length,closed);
    const i = Math.min(spans.length-1,Math.floor(u));
    return evaluate(spans[i],u-i,out);
  }

  function sample(s,lateral=0,out={}) {
    if (!Number.isFinite(lateral) || Math.abs(lateral)>1) throw new RangeError('expected lateral from -1 to 1');
    s = coordinate(s,length,closed);
    const i = locate(starts,s);
    const t = (s-starts[i])/(starts[i+1]-starts[i]);
    const x = (lateral+1)*lanes, j = Math.min(columns-2,Math.floor(x)), f = x-j;
    // A--B at the start and C--D at the end. Diagonal A-D belongs to A,B,D.
    const face = 2*(i*(columns-1)+j)+(t>f ? 1 : 0);
    const k = 3*face;
    const a = indices[k]*3, b = indices[k+1]*3, c = indices[k+2]*3;
    const wb = t>f ? f : f-t, wc = t>f ? t-f : t, wa = 1-Math.max(t,f);
    out.x = wa*vertices[a]+wb*vertices[b]+wc*vertices[c];
    out.y = wa*vertices[a+1]+wb*vertices[b+1]+wc*vertices[c+1];
    out.z = wa*vertices[a+2]+wb*vertices[b+2]+wc*vertices[c+2];
    out.nx = normals[k];
    out.ny = normals[k+1];
    out.nz = normals[k+2];
    out.cell = i;
    out.face = face;
    out.s = s;
    out.u = parameters[i]+t*(parameters[i+1]-parameters[i]);
    return out;
  }

  return Object.freeze({ length, closed, tolerance, maxError, cells, columns, vertexCount, triangleCount,
    starts:Object.freeze(starts), parameters:Object.freeze(parameters),
    vertex,triangle,distanceAt,guideAt,sample });
}
