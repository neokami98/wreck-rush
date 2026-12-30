// Intersect an oriented footprint with the connected sheet through its
// reference. A new row can only be reached across an intersected row edge.
const pad = 1e-8;
export function support(road,{points,shapes,stride}) {
  const {columns,cells} = road;
  let x,z,s,c,w,l;
  const right = p=>(p.x-x)*c-(p.z-z)*s;
  const forward = p=>(p.x-x)*s+(p.z-z)*c;
  const first = new Float64Array(24), second = new Float64Array(24);

  function intersects(a,b) {
    const u=right(a), v=forward(a), r=right(b), t=forward(b);
    if (Math.min(u,r)>w || Math.max(u,r)<-w || Math.min(v,t)>l || Math.max(v,t)<-l) return false;
    return Math.abs(u*t-v*r)<=w*Math.abs(t-v)+l*Math.abs(r-u)+1e-12;
  }

  // Sutherland-Hodgman in body coordinates, carrying physical elevation.
  function highest({a,b,c:d}) {
    let p=first, q=second, n=9;
    p[0]=right(a); p[1]=forward(a); p[2]=a.y;
    p[3]=right(b); p[4]=forward(b); p[5]=b.y;
    p[6]=right(d); p[7]=forward(d); p[8]=d.y;
    for (let k=0; k<4; k++) {
      const j=k&1, sign=k<2 ? 1 : -1, limit=j ? l : w;
      let m=0, prev=n-3, u=limit-sign*p[prev+j];
      for (let i=0; i<n; i+=3) {
        const v=limit-sign*p[i+j];
        if ((u<0)!==(v<0)) {
          const t=u/(u-v);
          for (let h=0; h<3; h++) q[m++]=p[prev+h]+t*(p[i+h]-p[prev+h]);
        }
        if (v>=0) {
          q[m++]=p[i]; q[m++]=p[i+1]; q[m++]=p[i+2];
        }
        prev=i; u=v;
      }
      if (!m) return -Infinity;
      n=m;
      const tmp=p; p=q; q=tmp;
    }
    let max=-Infinity;
    for (let i=2; i<n; i+=3) max=Math.max(max,p[i]);
    return max;
  }

  function row(i) {
    const base=i*columns;
    for (let j=base; j<base+columns-1; j++) if (intersects(points[j],points[j+1])) return true;
    return false;
  }
  return function check(box,start,out,heights=true) {
    x=box.x; z=box.z; s=box.sin; c=box.cos;
    w=box.w+pad; l=box.l+pad;
    out.supportCells=0;
    out.highest=-Infinity;
    for (let dir=-1; dir<=1; dir+=2) {
      let i=start;
      if (dir===1) {
        i=(i+1)%cells;
        if (!row(i)) continue;
      }
      for (;;) {
        if (++out.supportCells>Math.min(cells,64)) return 'budget';
        const a=i*columns, b=(i+1)%cells*columns, j=columns-1;
        if (intersects(points[a],points[b]) || intersects(points[a+j],points[b+j])) return 'boundary';
        if (heights) for (let k=i*stride; k<(i+1)*stride; k++) {
          out.highest=Math.max(out.highest,highest(shapes[k]));
        }
        const next=(i+dir+cells)%cells;
        if (!row(dir<0 ? i : next)) break;
        i=next;
      }
    }
    return null;
  };
}
