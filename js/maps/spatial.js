// Internal schema 4. Authoring coordinates are metres, angles are radians.
const norm = v => Math.hypot(...v);
const horizontal = v => Math.hypot(v[0],v[2]);
const difference = (a,b) => a.map((x,i) => x-b[i]);
const ease = t => t*t*(3-2*t);

function check(ok, path, reason) {
  if (!ok) throw new TypeError(path + ': ' + reason);
}

export function fields(obj, path, names) {
  check(obj && Object.getPrototypeOf(obj) === Object.prototype, path, 'expected plain data');
  for (const key of Reflect.ownKeys(obj)) {
    check(names.includes(key) && 'value' in Object.getOwnPropertyDescriptor(obj,key),
      path + '.' + String(key), 'unsupported surface field');
  }
}

export function array(values, path, min, max) {
  check(Array.isArray(values) && Object.getPrototypeOf(values)===Array.prototype &&
    values.length >= min && values.length <= max &&
    Reflect.ownKeys(values).length === values.length+1, path, 'expected dense array of length '+min+' to '+max);
  for (let i=0; i<values.length; i++) {
    check(Object.hasOwn(values,i) && 'value' in Object.getOwnPropertyDescriptor(values,i),path,'expected plain array');
  }
}

function knot(k, i) {
  const path = 'knots['+i+']';
  fields(k,path,['point','tangent','halfWidth','bank']);
  for (const field of ['point','tangent']) {
    array(k[field],path+'.'+field,3,3);
    check(k[field].every(x => Number.isFinite(x) && Math.abs(x)<=10000),path+'.'+field,'expected finite XYZ within ±10 km');
  }
  check(horizontal(k.tangent)>=.1,path,'degenerate horizontal tangent');
  check(Number.isFinite(k.halfWidth) && k.halfWidth>=3.5 && k.halfWidth<=16,path,'halfWidth outside 3.5 to 16 m');
  check(Number.isFinite(k.bank) && Math.abs(k.bank)<=Math.PI/9,path,'bank exceeds 20 degrees');
  return { p:k.point.slice(), d:k.tangent.slice(), w:k.halfWidth, b:k.bank };
}

function span(a,b,i) {
  const delta = difference(b.p,a.p);
  const path = 'span['+i+']';
  check(norm(delta)>=.1,path,'coincident or short knot interval');
  check(delta.every((_,j) => Math.abs(a.p[j]+a.d[j]/3)<=10000 &&
    Math.abs(b.p[j]-b.d[j]/3)<=10000),path,'control hull exceeds ±10 km');
  const q = delta.map((x,j) => 3*x-2*a.d[j]-b.d[j]);
  const c = delta.map((x,j) => a.d[j]+b.d[j]-2*x);
  return { a,b,q,c, path, dw:b.w-a.w, db:b.b-a.b };
}

// Power basis for the continuous guide. Keep this path allocation-free with reused out.
export function evaluate({a,b,q,c,dw,db}, t, out) {
  const p = a.p, d = a.d;
  const x = t===1 ? b.d[0] : d[0]+t*(2*q[0]+3*t*c[0]);
  const y = t===1 ? b.d[1] : d[1]+t*(2*q[1]+3*t*c[1]);
  const z = t===1 ? b.d[2] : d[2]+t*(2*q[2]+3*t*c[2]);
  out.x = t===1 ? b.p[0] : p[0]+t*(d[0]+t*(q[0]+t*c[0]));
  out.y = t===1 ? b.p[1] : p[1]+t*(d[1]+t*(q[1]+t*c[1]));
  out.z = t===1 ? b.p[2] : p[2]+t*(d[2]+t*(q[2]+t*c[2]));
  out.halfWidth = t===1 ? b.w : a.w+ease(t)*dw;
  out.bank = t===1 ? b.b : a.b+ease(t)*db;
  const h = Math.sqrt(x*x+z*z), speed = Math.sqrt(x*x+y*y+z*z);
  out.grade = y/h;
  out.tx = x/speed;
  out.ty = y/speed;
  out.tz = z/speed;
  const sin = Math.sin(out.bank), cos = Math.cos(out.bank);
  out.rx = (-z*cos-x*out.ty*sin)/h;
  out.ry = h/speed*sin;
  out.rz = (x*cos-z*out.ty*sin)/h;
  out.nx = out.ry*out.tz-out.rz*out.ty;
  out.ny = out.rz*out.tx-out.rx*out.tz;
  out.nz = out.rx*out.ty-out.ry*out.tx;
  return out;
}

function section(span,t) {
  const f = evaluate(span,t,{});
  return { centre:[f.x,f.y,f.z], offset:[f.rx*f.halfWidth,f.ry*f.halfWidth,f.rz*f.halfWidth],
    up:[f.nx,f.ny,f.nz] };
}

// Bound the whole interval, in original span parameter units. The derivative
// is quadratic, so its three Bernstein controls enclose all velocities.
function bounds(s,l,r,a,b,lanes) {
  const dt = r-l;
  const chord = difference(b.centre,a.centre), h = horizontal(chord);
  const velocity = t => s.a.d.map((d,i) => d+t*(2*s.q[i]+3*t*s.c[i]));
  const acceleration = t => s.q.map((q,i) => 2*q+6*t*s.c[i]);
  const start = velocity(l), left = acceleration(l), right = acceleration(r);
  const controls = [start,start.map((x,i) => x+left[i]*dt/2),velocity(r)];
  // Exact witnesses give a useful error before a neighbouring leaf gets
  // arbitrarily short. Acceptance still requires the whole-interval bounds.
  const mid = (l+r)/2, d = velocity(mid), speed = horizontal(d);
  check(speed>=.1,s.path,'horizontal speed below 0.1');
  check(Math.abs(d[1])<=.25*speed,s.path,'grade exceeds 25%');
  check(6*mid*(1-mid)*Math.abs(s.dw)<=.15*speed,s.path,'excessive taper');
  check(6*mid*(1-mid)*Math.abs(s.db)<=.018*speed,s.path,'excessive bank rate');
  check((s.a.w+ease(mid)*s.dw)*norm(acceleration(mid))<=.7*speed*speed,
    s.path,'curvature or offset collapse');
  const v = Math.min(...controls.map(d => (chord[0]*d[0]+chord[2]*d[2])/h));
  if (!(v>=.1)) return 'horizontal speed';
  if (controls.some(d => Math.abs(d[1])>.25*v)) return 'grade';
  const peak = Math.max(l,Math.min(r,.5));
  const rate = 6*peak*(1-peak), second = 6*Math.max(Math.abs(1-2*l),Math.abs(1-2*r));
  const W = Math.max(norm(a.offset),norm(b.offset)), W1 = rate*Math.abs(s.dw);
  const B1 = rate*Math.abs(s.db), S = Math.sin(Math.max(Math.abs(s.a.b),Math.abs(s.b.b)));
  if (W1>.15*v) return 'taper';
  if (B1>.018*v) return 'bank rate';
  const M = Math.max(norm(left),norm(right)), J = 6*norm(s.c);
  const T1 = M/v, T2 = J/v+3*T1*T1;
  if (W*T1>.7*v) return 'curvature or offset collapse';
  // H is the unbanked right, U = H × T, R = H cos(bank) + U sin(bank).
  const H1 = Math.max(horizontal(left),horizontal(right))/v;
  const H2 = 6*horizontal(s.c)/v+3*H1*H1;
  const U1 = H1+T1, U2 = H2+2*H1*T1+T2;
  const R1 = H1+S*U1+B1;
  const R2 = H2+S*U2+2*B1*(U1+S*H1)+second*Math.abs(s.db)+B1*B1;
  const upTurn = dt*(U1+S*H1+B1);
  // Linear interpolation in t, then exact bilinear-to-triangle residual.
  const bend = dt*dt*(M+second*Math.abs(s.dw)+2*W1*R1+W*R2)/8;
  const twist = norm(difference(b.offset,a.offset))/(4*lanes);
  return { error:bend+twist, upTurn, length:norm(chord) };
}

export function buildGuide(data) {
  fields(data,'surface',['schemaVersion','closed','knots','tolerance']);
  check(data.schemaVersion===4 && typeof data.closed==='boolean','surface','expected schema 4 and boolean closed');
  const { closed, tolerance=.025 } = data;
  check(Number.isFinite(tolerance) && tolerance>=.005 && tolerance<=.04,'tolerance','expected 0.005 to 0.04 m');
  array(data.knots,'knots',closed ? 3 : 2,128);
  const knots = data.knots.map(knot);
  const spans = [], sections = [], starts = [], parameters = [], turns = [];
  const lanes = Math.ceil(Math.sqrt(.4/tolerance)); // lateral intervals per half, common across joins
  let length = 0, maxError = 0;

  function split(s,i,l,r,a,b,depth) {
    const bound = bounds(s,l,r,a,b,lanes);
    if (typeof bound==='object' && bound.length<=12 && bound.upTurn<=.12 && bound.error<=tolerance) {
      check(bound.length>=.1,s.path,'cell below 0.1 m');
      check(sections.length<4096,s.path,'exceeds 4096 cells');
      sections.push(a);
      starts.push(length);
      parameters.push(i+l);
      turns.push(bound.upTurn);
      maxError = Math.max(maxError,bound.error);
      length += bound.length;
      check(length<=20000,s.path,'exceeds 20 km');
      return;
    }
    check(depth<14,s.path,'unresolved '+(typeof bound==='string' ? bound : 'precision')+' at depth 14');
    const m = (l+r)/2, mid = section(s,m);
    split(s,i,l,m,a,mid,depth+1);
    split(s,i,m,r,mid,b,depth+1);
  }
  for (let i=0; i<knots.length-(closed ? 0 : 1); i++) {
    const s = span(knots[i],knots[(i+1)%knots.length],i);
    spans.push(s);
    const end = section(s,1);
    split(s,i,0,1,section(s,0),end,0);
    if (!closed && i===knots.length-2) sections.push(end);
  }
  starts.push(length);
  parameters.push(spans.length);
  return { spans,sections,starts,parameters,turns,length,maxError,closed,lanes,tolerance };
}
