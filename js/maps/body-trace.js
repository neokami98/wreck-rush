// Walk across actual projected edges. Direction tests use the same strict
// sign convention as schema 5, including cancellation at indexed vertices.
function units(x) {
  if (Math.abs(x)<2**-128) return BigInt(x*2**1023*2**51);
  return BigInt(x*2**192)<<882n;
}
function side(a,b,p) {
  if (a===p || b===p || (p.x===a.x && p.z===a.z) || (p.x===b.x && p.z===b.z)) return 0;
  const u=(b.z-a.z)*(p.x-a.x), v=(b.x-a.x)*(p.z-a.z);
  // These determinants also form ratios for station and height. A
  // reliable sign alone can leave too few bits for a shallow crossing.
  if (Math.abs(u-v)>1e-5*(Math.abs(u)+Math.abs(v))) return u-v;
  const n=(units(b.z)-units(a.z))*(units(p.x)-units(a.x))-
    (units(b.x)-units(a.x))*(units(p.z)-units(a.z));
  if (!n) return 0;
  const m=n<0n ? -n : n;
  // Keep the leading bits even for a tiny nonzero determinant.
  const shift=Math.max(0,m.toString(2).length-54);
  const d=Number(m>>BigInt(shift))*2**(shift-2148+53)/2**53 || Number.MIN_VALUE;
  return n<0n ? -d : d;
}

export function walker(road,{stride,shapes}) {
  const n=road.triangleCount, start={}, end={}, column={};
  function neighbour(i,e) {
    if (i%2) {
      if (e===0) return i-1;
      if (e===1) return (i+stride-1)%n;
      return i%stride===1 ? -1 : i-3;
    }
    if (e===2) return i+1;
    if (e===0) return (i+n-stride+1)%n;
    return i%stride===stride-2 ? -1 : i+3;
  }

  // At a vertex inspect its fan across the two incident rows. A direction
  // on an edge may take either incident facet (same interpolated height).
  function fan(vertex,index) {
    const base=Math.floor(index/road.columns)*stride;
    for (let j=-stride; j<stride; j++) {
      const i=(base+j+n)%n, {a,b,c}=shapes[i];
      if (a!==vertex && b!==vertex && c!==vertex) continue;
      if (vertex!==c && side(a,b,end)<0 || vertex!==a && side(b,c,end)<0 ||
          vertex!==b && side(c,a,end)<0) continue;
      return i;
    }
    return -1;
  }

  function record(out,p,t,y) {
    if (t<=out.covered) return;
    const step=out.steps[out.count] ??= {};
    step.face=p.id; step.cell=p.cell; step.t=t; step.y=y;
    out.covered=t; out.count++;
  }
  return function walk(hit,x,z,out) {
    start.x=hit.x; start.z=hit.z;
    end.x=x; end.z=z;
    out.steps ??= [];
    out.owner=hit.owner; out.y=hit.y; out.count=out.covered=out.safe=0;
    let i=hit.face;
    for (let k=0; k<128; k++) {
      const p=shapes[i], {a,b,c,normal}=p;
      const ab=side(a,b,end), bc=side(b,c,end), ca=side(c,a,end);
      if (ab>=0 && bc>=0 && ca>=0) {
        // Resolve exact endpoint ownership (outgoing row/right panel).
        // Require a topological tie, never choose by proximity to height.
        road.column(x,z,column);
        for (let j=0; j<column.count; j++) {
          const last=column.hits[j], delta=Math.abs(last.cell-p.cell);
          if (delta!==0 && delta!==1 && delta!==road.cells-1) continue;
          if (delta && !((i%2 && bc===0) || (!(i%2) && ab===0) ||
              (ab===0 && ca===0) || (bc===0 && ca===0))) continue;
          record(out,p,1,last.y);
          out.y=last.y; out.owner=last.owner; out.safe=1;
          return 'clear';
        }
        return 'uncertain';
      }
      // With two violated edges, the sign at their common vertex
      // orders the exits without dividing nearly equal determinants.
      let e;
      if (ab<0 && bc<0) e=side(start,end,b)>=0 ? 0 : 1;
      else if (bc<0 && ca<0) e=side(start,end,c)>=0 ? 1 : 2;
      else if (ca<0 && ab<0) e=side(start,end,a)>=0 ? 2 : 0;
      else e=ab<0 ? 0 : bc<0 ? 1 : 2;
      const u=e===0 ? a : e===1 ? b : c, v=e===0 ? b : e===1 ? c : a;
      const d=side(u,v,start), f=e===0 ? ab : e===1 ? bc : ca;
      if (d<0 || d-f<1e-280) return 'uncertain';
      const t=d/(d-f);
      if (t<out.covered-1e-10) return 'uncertain';
      const left=side(start,end,u), right=side(start,end,v);
      if (left && right && (left<0)===(right<0)) return 'uncertain';
      const y=left===0 ? u.y : right===0 ? v.y : u.y+(v.y-u.y)*(left/(left-right));
      record(out,p,t,y);
      if (!left) i=fan(u,e===0 ? normal.a : e===1 ? normal.b : normal.c);
      else if (!right) i=fan(v,e===0 ? normal.b : e===1 ? normal.c : normal.a);
      else i=neighbour(i,e);
      if (i<0) return 'off-road';
    }
    return 'budget';
  };
}
