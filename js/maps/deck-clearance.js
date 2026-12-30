// Exact predicates on the encoded mesh. Use a common binary unit so that
// edge intersections need just one positive homogeneous denominator.
const UNIT = 2**192;
function fixed(v) {
  const n = v*UNIT;
  if (!Number.isInteger(n)) throw new TypeError('unresolved crossing precision');
  return BigInt(n);
}

// Round only for human-readable evidence. Products can exceed Number range.
function metres(n,d) {
  return Number(n/d)/UNIT;
}

function side(a,b,p) {
  return (b.z-a.z)*(p.x-a.x*p.w)-(b.x-a.x)*(p.z-a.z*p.w);
}

function plane(vertices) {
  const points = vertices.map(p=>({x:fixed(p.x), y:fixed(p.y), z:fixed(p.z), w:1n}));
  const [a,b,c] = points;
  const area = side(a,b,c);
  if (area<=0n) throw new TypeError('degenerate crossing projection');
  return { points, area,
    height(p) {
      return a.y*area*p.w + (b.y-a.y)*side(c,a,p) + (c.y-a.y)*side(a,b,p);
    },
  };
}

// Both triangles wind clockwise in X/Z. Contained vertices include collinear
// endpoints. The only other extrema are proper edge crossings.
export function intersect(upper,lower) {
  return minimum(plane(upper),plane(lower));
}

// Cache each of the 18 edge/vertex determinants once. One strictly
// separating edge is sufficient to reject an entire projected pair.
function distances(edges,points) {
  const d = [];
  for (let i=0; i<3; i++) {
    const a = edges[i], b = edges[(i+1)%3];
    const x = side(a,b,points[0]), y = side(a,b,points[1]), z = side(a,b,points[2]);
    if (x<0n && y<0n && z<0n) return null;
    d.push(x,y,z);
  }
  return d;
}

function minimum(a,b) {
  const ab = distances(a.points,b.points);
  if (!ab) return null;
  const ba = distances(b.points,a.points);
  if (!ba) return null;
  let min = null, interior = false;
  function include(p) {
    const n = a.height(p)*b.area-b.height(p)*a.area;
    const d = a.area*b.area*p.w;
    if (!min || n*min.d<min.n*d) min = { n,d,p };
  }
  function contained(points,d) {
    for (let i=0; i<3; i++) {
      const x = d[i], y = d[i+3], z = d[i+6];
      if (x>=0n && y>=0n && z>=0n) {
        if (x && y && z) interior = true;
        include(points[i]);
      }
    }
  }
  contained(a.points,ba);
  contained(b.points,ab);
  for (let i=0; i<3; i++) {
    const p = a.points[i], q = a.points[(i+1)%3];
    for (let j=0; j<3; j++) {
      const u = ba[3*j+i], v = ba[3*j+(i+1)%3];
      if (!opposite(u,v) || !opposite(ab[3*i+j],ab[3*i+(j+1)%3])) continue;
      const left = v<0n ? -v : v, right = u<0n ? -u : u;
      include({x:left*p.x+right*q.x,z:left*p.z+right*q.z,w:left+right});
      interior = true;
    }
  }
  if (!min) return null;
  const {n,d,p} = min;
  return { n,d,interior,x:metres(p.x,p.w),z:metres(p.z,p.w),gap:metres(n,d) };
}

function opposite(a,b) {
  return a<0n && b>0n || a>0n && b<0n;
}

function facets(road,i) {
  const count = 2*(road.columns-1);
  return Array.from({length:count},(_,j)=>{
    const face = i*count+j;
    const {a,b,c} = road.triangle(face);
    const points = [road.vertex(a),road.vertex(b),road.vertex(c)];
    const x = points.map(p=>p.x), z = points.map(p=>p.z);
    return {face,points,minX:Math.min(...x),maxX:Math.max(...x),minZ:Math.min(...z),maxZ:Math.max(...z)};
  });
}

export function provePair(road,upper,lower,rule,stats) {
  const a = facets(road,upper), b = facets(road,lower);
  const required = fixed(rule.thickness)+fixed(rule.headroom)+fixed(rule.margin);
  let found = false;
  for (const u of a) for (const l of b) {
    if (u.maxX<l.minX || l.maxX<u.minX || u.maxZ<l.minZ || l.maxZ<u.minZ) continue;
    if (++stats.exactPairs>50000) throw new TypeError('crossing facet budget exceeded');
    const hit = minimum(u.plane ??= plane(u.points),l.plane ??= plane(l.points));
    if (!hit) continue;
    found = true;
    stats.contacts++;
    if (hit.interior) rule.used = true;
    if (hit.n<=required*hit.d) {
      throw new TypeError(rule.id+(hit.n<=0n ? ': wrong ordering' : ': insufficient clearance')+
        ' at faces '+u.face+'/'+l.face+' gap '+hit.gap);
    }
    const prev = rule.minimum;
    if (!prev || hit.n*prev.d<prev.n*hit.d) {
      rule.minimum = {...hit,upperFace:u.face,lowerFace:l.face};
    }
  }
  if (!found) throw new TypeError('unresolved near contact '+upper+' and '+lower);
}
