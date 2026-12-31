// Private collision index. All faces and panels refer to the same indexed points.
const PAD = 1e-8;
const tile = x=>Math.floor(x/16);
const key = (x,z)=>x*2048+z;

export function sweptBounds(box,b,pad=PAD) {
  const {x,y,z,cos,sin,w,l,h,dx,dy,dz} = box;
  const rx = Math.abs(cos)*w+Math.abs(sin)*l+pad;
  const rz = Math.abs(sin)*w+Math.abs(cos)*l+pad;
  b.x0=x-rx+Math.min(dx,0); b.x1=x+rx+Math.max(dx,0);
  b.z0=z-rz+Math.min(dz,0); b.z1=z+rz+Math.max(dz,0);
  b.y0=y-pad+Math.min(dy,0); b.y1=y+h+pad+Math.max(dy,0);
  return b;
}

export function disjoint(b,p) {
  return p.minY>b.y1 || p.maxY<b.y0 || p.minX>b.x1 || p.maxX<b.x0 ||
    p.minZ>b.z1 || p.maxZ<b.z0;
}

export function obstacles(road,config) {
  const {cells,columns,triangleCount} = road;
  const stride = 2*(columns-1);
  const points = Array.from({length:road.vertexCount},(_,i)=>road.vertex(i));
  const shapes = [], grid = new Map();
  function insert(id,cell,a,b,c,down,up,normal,side) {
    const shape = {id,cell,a,b,c,down,up,normal,side,
      minX:Math.min(a.x,b.x,c.x), maxX:Math.max(a.x,b.x,c.x),
      minY:Math.min(a.y,b.y,c.y)-down, maxY:Math.max(a.y,b.y,c.y)+up,
      minZ:Math.min(a.z,b.z,c.z), maxZ:Math.max(a.z,b.z,c.z)};
    shapes.push(shape);
    for (let x=tile(shape.minX); x<=tile(shape.maxX); x++) {
      for (let z=tile(shape.minZ); z<=tile(shape.maxZ); z++) {
        const k = key(x,z);
        if (!grid.has(k)) grid.set(k,[]);
        const bucket = grid.get(k);
        if (bucket.length>=8192) throw new TypeError('obstacle bucket budget');
        bucket.push(shape);
      }
    }
  }
  for (let i=0; i<triangleCount; i++) {
    const f = road.triangle(i), k = i%stride;
    insert(i,Math.floor(i/stride),points[f.a],points[f.b],points[f.c],
      config.thickness,0,f,k===1 ? -1 : k===stride-2 ? 1 : 0);
  }
  for (let i=0; i<2*cells; i++) {
    const cell = i>>1, j = i%2 ? columns-1 : 0;
    const a = points[cell*columns+j], b = points[(cell+1)%cells*columns+j];
    insert(triangleCount+i,cell,a,b,b,0,config.rail,null,j ? 1 : -1);
  }
  // At most nine tiles per 16 m sweep with these body and rotation limits.
  const seen = new Uint8Array(shapes.length), list = new Int32Array(2048);
  const bounds={};
  function candidates(box,out) {
    const {x0,x1,z0,z1}=sweptBounds(box,bounds);
    let n = 0;
    scan: for (let i=tile(x0); i<=tile(x1); i++) {
      for (let j=tile(z0); j<=tile(z1); j++) {
        const bucket = grid.get(key(i,j));
        if (!bucket) continue;
        for (let k=0; k<bucket.length; k++) {
          const p = bucket[k];
          if (seen[p.id] || disjoint(bounds,p)) continue;
          if (n===list.length) { out.status='budget'; break scan; }
          seen[p.id] = 1;
          list[n++] = p.id;
        }
      }
    }
    for (let i=0; i<n; i++) seen[list[i]]=0;
    out.candidates = n;
    return list;
  }
  return {points,shapes,stride,candidates};
}

// Project relative to the bottom centre. A panel is a vertical extrusion
// of a segment. A prism also has a third point and a sloping top plane.
export function separator() {
  let box,p,result;
  // On each unit axis translation v*t must lie in [lo,hi]. Track
  // both the nominal entry and a padded lower bound for safe stopping.
  function axis(x,y,z,feature) {
    const len = Math.sqrt(x*x+y*y+z*z);
    if (!len) return true; // parallel edges
    x/=len; y/=len; z/=len;
    const {a,b,c} = p;
    const d = (a.x-box.x)*x+(a.y-box.y)*y+(a.z-box.z)*z;
    const e = (b.x-box.x)*x+(b.y-box.y)*y+(b.z-box.z)*z;
    const f = (c.x-box.x)*x+(c.y-box.y)*y+(c.z-box.z)*z;
    const r = Math.abs(x*box.sin+z*box.cos)*box.l+Math.abs(x*box.cos-z*box.sin)*box.w;
    const hi = Math.max(d,e,f)+r+(y>0 ? y*p.up : -y*(p.down+box.h));
    const lo = Math.min(d,e,f)-r-(y>0 ? y*(p.down+box.h) : -y*p.up);
    const v=x*box.dx+y*box.dy+z*box.dz;
    if (hi+PAD<Math.min(0,v) || lo-PAD>Math.max(0,v)) return false;
    const depth = Math.min(hi,-lo);
    if (depth<result.depth-1e-11) {
      result.depth = depth;
      const sign = hi<=-lo ? 1 : -1;
      result.startFeature = feature==='top' && sign<0 ? 'underside' : feature;
      result.sx=sign*x; result.sy=sign*y; result.sz=sign*z;
    }
    // A touching plane that stays tangent or opens precludes entry
    // into this convex primitive. Never ignore other primitives.
    if ((Math.abs(hi)<=1e-11 && v>=0) || (Math.abs(lo)<=1e-11 && v<=0)) result.opens=true;
    if (!v) {
      if (hi<0 || lo>0) result.exit=-Infinity;
      return true;
    }
    // Pad before division. For a subnormal projected displacement, an
    // unpadded time and a separately scaled margin can both overflow.
    const entry=(v>0 ? lo : hi)/v, exit=(v>0 ? hi : lo)/v;
    result.lower=Math.max(result.lower,(v>0 ? lo-PAD : hi+PAD)/v);
    result.upper=Math.min(result.upper,(v>0 ? hi+PAD : lo-PAD)/v);
    if (result.lower>result.upper) return false;
    result.exit=Math.min(result.exit,exit);
    if (entry>result.entry) {
      const sign=v>0 ? -1 : 1;
      result.entry=entry;
      result.feature=feature==='top' && sign<0 ? 'underside' : feature;
      result.nx=sign*x; result.ny=sign*y; result.nz=sign*z;
    }
    return true;
  }
  function edge(a,b,label) {
    const x=b.x-a.x, y=b.y-a.y, z=b.z-a.z;
    const s=box.sin, c=box.cos;
    return axis(z,0,-x,label) && axis(-c*y,c*x-s*z,s*y,null) &&
      axis(s*y,-s*x-c*z,c*y,null);
  }
  return function test(body,shape,out) {
    box=body; p=shape; result=out;
    out.depth=Infinity;
    out.entry=-Infinity; out.exit=Infinity;
    out.lower=0; out.upper=1; out.opens=false;
    const {a,b,c,normal:n,side} = p;
    if (n) {
      if (!axis(n.nx,n.ny,n.nz,'top') || !edge(b,c,side===1 ? 'side' : null) ||
        !edge(c,a,side===-1 ? 'side' : null) || !edge(a,b,null)) return false;
    } else if (!edge(a,b,'rail')) return false;
    return axis(0,1,0,null) && axis(box.sin,0,box.cos,null) && axis(box.cos,0,-box.sin,null);
  };
}
