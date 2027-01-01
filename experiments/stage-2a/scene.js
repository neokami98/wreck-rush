// Static diagnostic buffers in metres. Each face uses the validator's indices.
export function scene(canvas,road) {
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:true});
  if(!gl) throw Error('WebGL 2 unavailable');
  const program=gl.createProgram();
  function shader(kind,src) {
    const sh=gl.createShader(kind);
    gl.shaderSource(sh,'#version 300 es\n'+src);
    gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(program,sh);
  }
  shader(gl.VERTEX_SHADER,`
    layout(location=0) in vec3 point;
    layout(location=1) in vec3 tint;
    uniform vec3 origin;
    uniform vec2 direction;
    uniform float aspect;
    uniform bool car;
    out vec3 color;
    void main(){
      vec3 p=point-origin;
      float x=dot(p.xz,vec2(-direction.y,direction.x));
      float z=dot(p.xz,direction);
      if(car){ x=point.x; z=point.z; p.y=point.y; }
      float y=p.y-3.55;
      z+=8.0;
      float depth=.95233*z-.30506*y;
      float up=.30506*z+.95233*y;
      gl_Position=vec4(x*1.62/aspect,up*1.62,depth*1.001-.24,depth);
      color=mix(tint,vec3(.63,.42,.56),smoothstep(45.,205.,depth));
    }`);
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    in vec3 color;
    out vec4 pixel;
    void main(){pixel=vec4(color,1.);}`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program); gl.enable(gl.DEPTH_TEST);
  const loc=name=>gl.getUniformLocation(program,name);
  const origin=loc('origin'),direction=loc('direction'),aspect=loc('aspect'),car=loc('car');
  const data=[];
  const rgb=hex=>[(hex>>16)/255,((hex>>8)&255)/255,(hex&255)/255];
  function tri(a,b,c,hex){
    const color=rgb(hex);
    for(const p of [a,b,c]) data.push(p.x,p.y,p.z,...color);
  }
  function quad(a,b,c,d,hex){tri(a,b,c,hex);tri(a,c,d,hex)}
  const lift=(p,h)=>({...p,y:p.y+h});
  const vertices=Array.from({length:road.vertexCount},(_,i)=>road.vertex(i));
  const cols=road.columns;
  for(let i=0;i<road.triangleCount;i++){
    const face=road.triangle(i);
    const a=vertices[face.a], b=vertices[face.b], c=vertices[face.c];
    const panel=Math.floor(i/2)%(cols-1), rim=panel===0||panel===cols-2;
    const block=Math.floor(road.starts[Math.floor(face.a/cols)]/5)%2;
    tri(a,b,c,rim?(block?0x50587c:0x404569):panel%2?0x222841:0x252d48);
    tri(lift(a,-.5),lift(b,-.5),lift(c,-.5),0x100f21);
  }
  for(let i=0;i<road.cells;i++) {
    const next=(i+1)%road.cells;
    for(const j of [0,cols-1]){
      const a=vertices[i*cols+j],b=vertices[next*cols+j];
      const line=j?0xfa527d:0x44fff2;
      for(const [lo,hi,col] of [[-.5,.06,0x0c152c],[.06,.14,line],[.14,1,0x332e54],[1,1.1,line]])
        quad(lift(a,lo),lift(b,lo),lift(b,hi),lift(a,hi),col);
    }
    if(Math.floor(road.starts[i]/6)%2) {
      const a=vertices[i*cols+(cols-1)/2], b=vertices[next*cols+(cols-1)/2];
      const shift=(p,k)=>{const g=road.guideAt(road.parameters[k]);return {x:p.x+g.rx*.09,y:p.y+.025+g.ry*.09,z:p.z+g.rz*.09}};
      quad(lift(a,.025),lift(b,.025),shift(b,next),shift(a,i),0xb1bccf);
    }
  }
  const count=data.length/6;
  function box(x,y,z,w,h,l,front,top=front,side=front){
    const a={x,y,z},b={x:x+w,y,z},c={x:x+w,y,z:z+l},d={x,y,z:z+l};
    const [e,f,g,k]=[a,b,c,d].map(p=>lift(p,h));
    quad(a,b,f,e,front);quad(d,c,g,k,side);quad(a,d,k,e,side);quad(b,c,g,f,side);quad(e,f,g,k,top);
  }
  box(-.94,.14,-2,.94*2,.54,4,0x223251,0x28ccbc,0x097d92);
  box(-.76,.68,-1.1,1.52,.49,2,0x1c2546,0x0e7c8d,0x152441);
  box(-.73,1.17,-1,1.46,.06,1.8,0x5bffec);
  for(const x of [-.86,.28]) box(x,.45,-2.04,.58,.14,.07,0xff385d);
  for(const x of [-1.04,.82]) for(const z of [-1.61,1]) box(x,0,z,.22,.52,.65,0x0a0b19);
  for(const x of [-.68,.58]) box(x,.68,-1.8,.1,.14,.1,0x101632);
  box(-1,.82,-1.91,2,.08,.32,0x36e1db);
  const total=data.length/6;
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
  for(let i=0;i<2;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12)}
  return p=>{
    if(canvas.width!==innerWidth||canvas.height!==innerHeight){
      canvas.width=innerWidth;canvas.height=innerHeight;
      gl.viewport(0,0,innerWidth,innerHeight);
    }
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(origin,p.x,p.bottom,p.z);
    gl.uniform2f(direction,Math.sin(p.yaw),Math.cos(p.yaw));
    gl.uniform1f(aspect,innerWidth/innerHeight);
    gl.uniform1i(car,0);gl.drawArrays(gl.TRIANGLES,0,count);
    gl.uniform1i(car,1);gl.drawArrays(gl.TRIANGLES,count,total-count);
  };
}
