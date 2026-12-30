// A physical cell projects to one strictly convex X/Z quad. Collinear
// subdivisions of each section are internal to that quad.
const EPS = 1e-6;

function edge(a,b) {
  const dx = b.x-a.x, dz = b.z-a.z, length = Math.hypot(dx,dz);
  return { x:a.x, z:a.z, nx:-dz/length, nz:dx/length, length };
}

function side(f,p) {
  return (p.x-f.x)*f.nx+(p.z-f.z)*f.nz;
}

function cell(a,b,i) {
  const corners = [a.left,b.left,b.right,a.right];
  const faces = corners.map((p,j)=>edge(p,corners[(j+1)%4]));
  // Each nonincident corner must be strictly inside each edge. In particular,
  // the two cells using a shared section are on opposite sides of it.
  for (let j=0; j<4; j++) {
    const f = faces[j];
    if (!(f.length>=.02 && side(f,corners[(j+2)%4])>EPS && side(f,corners[(j+3)%4])>EPS)) {
      throw new TypeError('collapsed or folded projected cell '+i);
    }
  }
  const x = corners.map(p=>p.x), z = corners.map(p=>p.z);
  return { faces, minX:Math.min(...x), maxX:Math.max(...x), minZ:Math.min(...z), maxZ:Math.max(...z) };
}

function separated(a,b) {
  for (const f of a.faces) {
    if (b.faces.every(p=>side(f,p)<-EPS)) return true;
  }
  return false;
}

export function validateProjection(sections,closed) {
  inspectProjection(sections,closed,(j,i)=>{
    throw new TypeError('projected cells touch or overlap '+j+' and '+i);
  });
}

// Internal broad phase. A non-strict consumer must prove every reported pair.
export function inspectProjection(sections,closed,visit) {
  const ends = sections.map(({centre:c,offset:r}) => ({
    left:{x:c[0]-r[0],z:c[2]-r[2]}, right:{x:c[0]+r[0],z:c[2]+r[2]},
  }));
  const cells = [];
  const n = ends.length-(closed ? 0 : 1);
  for (let i=0; i<n; i++) {
    const a = cell(ends[i],ends[(i+1)%ends.length],i);
    for (let j=0; j<i-1; j++) {
      if (closed && !j && i===n-1) continue;
      const b = cells[j];
      // A padded X or Z gap itself supplies a separating axis.
      if (a.maxX+EPS<b.minX || b.maxX+EPS<a.minX || a.maxZ+EPS<b.minZ || b.maxZ+EPS<a.minZ) continue;
      if (!separated(a,b) && !separated(b,a)) visit(j,i);
    }
    cells.push(a);
  }
  return cells;
}
