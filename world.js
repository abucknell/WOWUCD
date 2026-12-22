// The sphere world: lava-lamp background, dithered light trails, legs, glass spheres.
// Glass shading grows out of the Medium Sized World spheres page.
window.World=(function(){
"use strict";
const COLORS=["#1f3bff","#7fb08e","#a98bff","#19bfd0","#ff7fb8","#ff8b52","#5f7cff"];
const STILL=matchMedia("(prefers-reduced-motion: reduce)").matches;
const LEGS=6, SEG=10, CELL=4, TRAIL_HZ=30, SPEED=46;
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
const rnd=(a,b)=>a+Math.random()*(b-a);
let cv,gl,W,H,DPR,B=[],bonds=[],hover=-1,busy=false,solid=[];
let P={},T={},fbo={},quad,legBuf,legVerts=[],trailFlip=0,trailClock=0,now=0,last=0,skip=false;

// ---------- shaders ----------
const VQ=`#version 300 es
in vec2 a;out vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}`;
const HEAD=`#version 300 es
precision highp float;out vec4 o;`;

// six pools of colour, each orbiting slowly and drifting through the palette on its own clock
const FBG=HEAD+`in vec2 v;uniform float t,asp;
vec3 pal(float x){
 vec3 c[7]=vec3[7](vec3(1.,.66,.84),vec3(.70,.66,1.),vec3(.55,.80,1.),vec3(.60,.96,.82),vec3(.99,.96,.60),vec3(1.,.74,.60),vec3(.88,.64,1.));
 x=mod(x,7.);int i=int(x);return mix(c[i],c[(i+1)%7],smoothstep(.2,.8,fract(x)));}
void main(){
 vec2 p=(v-.5)*vec2(asp,1.);float r=t*.035;p=mat2(cos(r),-sin(r),sin(r),cos(r))*p;
 p+=.13*vec2(sin(p.y*4.3+t*.19),cos(p.x*3.7-t*.16));
 p+=.06*vec2(sin(p.y*9.1-t*.23),cos(p.x*8.3+t*.21));
 vec3 c=vec3(0.);float w=0.;
 for(int i=0;i<6;i++){float f=float(i);
  float a=f*1.047+t*(.05+.012*f)*(mod(f,2.)<.5?1.:-1.);
  vec2 q=vec2(cos(a),sin(a*1.3+f))*(.28+.16*sin(t*.07+f*2.1))*vec2(max(asp,.8),1.);
  float d=dot(p-q,p-q);float k=exp(-d*17.)+.0012;
  c+=pal(f*1.17+t*.045)*k;w+=k;}
 o=vec4(c/w,1.);}`;

// trails live on a coarse grid: rgb = colour, a = how much light is left
const FTR=HEAD+`in vec2 v;uniform sampler2D prev;uniform vec2 res;uniform vec4 s[24];uniform vec3 k[24];uniform int n;uniform float fade;
void main(){vec4 q=texture(prev,v);q.a=max(q.a-fade,0.);vec2 p=vec2(v.x,1.-v.y)*res;
 for(int i=0;i<n;i++){float d=length(p-s[i].xy)/s[i].z;float g=(1.-smoothstep(.1,.95,d))*s[i].w;
  if(g>q.a)q=vec4(mix(q.rgb,k[i],q.a<.02?1.:.6),g);}
 o=q;}`;

const FSC=HEAD+`in vec2 v;uniform sampler2D bg,tr;uniform vec2 grid;
float bayer(ivec2 p){int x=p.x&7,y=p.y&7,m=0;for(int i=0;i<3;i++){int b=2-i;int X=(x>>i)&1,Y=(y>>i)&1;m|=((X^Y)<<(2*b+1))|(Y<<(2*b));}return (float(m)+.5)/64.;}
void main(){vec3 c=texture(bg,v).rgb;ivec2 g=ivec2(v*grid);vec4 q=texelFetch(tr,g,0);float th=bayer(g);
 vec2 f=abs(fract(v*grid)-.5);float px=step(max(f.x,f.y),.42);
 float a=q.a*q.a*1.05;
 c=mix(c,mix(q.rgb,vec3(1.),.72),smoothstep(0.,1.,q.a)*.55);
 if(a>th)c=mix(c,mix(q.rgb,vec3(1.),smoothstep(.5,.85,q.a)*.9),.95*px);
 // eight-bit gradients band; a grain of dither hides it
 c+=(th-.5)/200.;o=vec4(c,1.);}`;

const VSP=`#version 300 es
in vec2 a;uniform vec2 c,res;uniform float r,sc;out vec2 p,scr;
void main(){p=vec2(a.x,-a.y)*sc;vec2 q=c+a*r*sc;scr=vec2(q.x/res.x,1.-q.y/res.y);gl_Position=vec4(scr*2.-1.,0.,1.);}`;
const FHALO=HEAD+`in vec2 p,scr;uniform vec3 tint;uniform float glow;
void main(){float d=length(p);float g=exp(-max(d-.9,0.)*4.2)*(1.-smoothstep(1.5,1.9,d));
 float w=exp(-max(d-.95,0.)*13.);vec3 c=mix(tint,vec3(1.),.35+.5*w);float a=g*glow;o=vec4(c*a,a);}`;
const FSP=HEAD+`in vec2 p,scr;uniform sampler2D tex,bg;uniform float has,hov,rot,t,glow;uniform vec3 tint;
vec3 pic(vec2 q){float c=cos(rot),s=sin(rot);q=mat2(c,-s,s,c)*q;return texture(tex,vec2(.5+q.x*.5,.5-q.y*.5)).rgb;}
void main(){
 float d=length(p),aa=fwidth(d)*1.4,edge=1.-smoothstep(1.-aa,1.,d);if(edge<=0.)discard;
 float z=sqrt(max(1.-d*d,0.));vec3 n=vec3(p,z);vec2 dir=d>0.?p/d:vec2(0.);
 // fisheye: the middle swells, the edges are squeezed in, a flipped sliver at the rim
 float k=pow(asin(min(d,.9999))/1.5708,1.12);
 vec2 q=dir*k*.97;q*=mix(1.,-.5,smoothstep(.9,1.,d));
 float ca=.03*(1.-z);
 vec3 col=has>.5?vec3(pic(q*(1.+ca)).r,pic(q).g,pic(q*(1.-ca)).b):mix(tint,vec3(1.),.45+.3*p.y);
 // reflection of the coloured room, stronger toward the rim
 vec3 room=texture(bg,clamp(scr+n.xy*vec2(.22,.3),0.,1.)).rgb;
 float fr=pow(1.-z,2.2);
 col*=1.-.22*smoothstep(.5,.95,d);
 col=mix(col,room*1.08,clamp(fr*.75+.07,0.,1.));
 col+=tint*fr*.45*glow+tint*.05*glow;                       // light from inside
 vec3 L=normalize(vec3(-.42,.55,.72));float nl=max(dot(n,L),0.);
 col+=pow(nl,140.)*1.3+pow(nl,16.)*.16;
 col+=room*pow(max(dot(n,normalize(vec3(.55,-.55,.63))),0.),50.)*.5;
 vec2 w=(p-vec2(-.34,.44))*vec2(2.5,3.6);col+=(1.-smoothstep(.5,1.,length(w*w)))*.17*z;
 float ring=smoothstep(.925,.985,d);col=mix(col,mix(tint,vec3(1.),.6+.25*glow),ring*.6);
 col=mix(col,vec3(1.),hov*smoothstep(.86,1.,d)*.9);
 o=vec4(col*edge,edge);}`;

// legs: uv is the screen-space surface normal, so tubes and round feet share one shader
const VLG=`#version 300 es
in vec2 pos,uv;in vec3 col;uniform vec2 res;out vec2 n;out vec3 k;
void main(){n=uv;k=col;gl_Position=vec4(pos.x/res.x*2.-1.,1.-pos.y/res.y*2.,0.,1.);}`;
const FLG=HEAD+`in vec2 n;in vec3 k;
void main(){float d=length(n);float a=1.-smoothstep(1.-fwidth(d)*1.6,1.,d);if(a<=0.)discard;
 vec3 N=vec3(n.x,-n.y,sqrt(max(1.-d*d,0.)));float l=max(dot(N,normalize(vec3(-.42,.6,.68))),0.);
 vec3 c=mix(k*.62,mix(k,vec3(1.),.28),l)+pow(l,26.)*.75;c=mix(c,mix(k,vec3(1.),.6),pow(1.-N.z,3.)*.55);
 o=vec4(c*a,a);}`;

function program(vs,fs,attrs){const p=gl.createProgram();
 [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]].forEach(([t,s])=>{const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);
  if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(o));gl.attachShader(p,o)});
 attrs.forEach((a,i)=>gl.bindAttribLocation(p,i,a));gl.linkProgram(p);
 if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
 const u={};for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){const nm=gl.getActiveUniform(p,i).name;u[nm.replace("[0]","")]=gl.getUniformLocation(p,nm)}
 return {p,u}}
function texture(w,h,filter,data){const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,data||null);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t}
function target(t){const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
 gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);return f}
const bind=(unit,t)=>{gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t)};

// ---------- set-up ----------
function resize(){
 const ow=W,oh=H;W=innerWidth;H=innerHeight;DPR=Math.min(devicePixelRatio||1,2);
 cv.width=Math.round(W*DPR);cv.height=Math.round(H*DPR);
 const base=Math.max(31,Math.min(104,Math.sqrt(W*H*.21/(B.length*Math.PI))));
 B.forEach(b=>{b.r=base*b.size;if(ow){b.x*=W/ow;b.y*=H/oh}});
 T.gw=Math.ceil(W/CELL);T.gh=Math.ceil(H/CELL);
 [0,1].forEach(i=>{if(T["tr"+i]){gl.deleteTexture(T["tr"+i]);gl.deleteFramebuffer(fbo["tr"+i])}
  T["tr"+i]=texture(T.gw,T.gh,gl.NEAREST);fbo["tr"+i]=target(T["tr"+i])});
 measure();if(STILL)drawOnce();
}
function measure(){solid=[...document.querySelectorAll("header a")].map(a=>a.getBoundingClientRect())}
function init(canvas,projects){
 cv=canvas;gl=cv.getContext("webgl2",{antialias:false,alpha:false,powerPreference:"high-performance"});if(!gl)return false;
 P.bg=program(VQ,FBG,["a"]);P.tr=program(VQ,FTR,["a"]);P.sc=program(VQ,FSC,["a"]);
 P.halo=program(VSP,FHALO,["a"]);P.sp=program(VSP,FSP,["a"]);P.lg=program(VLG,FLG,["pos","uv","col"]);
 quad=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
 legBuf=gl.createBuffer();T.bg=texture(160,100,gl.LINEAR);fbo.bg=target(T.bg);
 gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
 W=innerWidth;H=innerHeight;
 B=projects.map((p,i)=>{const a=rnd(0,6.283),b={i,id:p.id,color:COLORS[i%COLORS.length],size:rnd(.82,1.2),x:rnd(.1,.9)*W,y:rnd(.1,.9)*H,
   vx:Math.cos(a)*SPEED,vy:Math.sin(a)*SPEED,pace:rnd(.75,1.3),rot:rnd(0,6.28),spin:rnd(-.35,.35),ph:rnd(0,6.28),walk:0,has:0,hov:0,cool:rnd(0,3),bond:null,
   tex:texture(1,1,gl.LINEAR,new Uint8Array([225,220,245,255])),legs:[]};
  b.rgb=rgb(b.color);
  for(let j=0;j<LEGS;j++)b.legs.push({a:j/LEGS*6.283+rnd(-.16,.16),len:rnd(.36,.5),x:b.x,y:b.y,grip:0});
  const im=new Image();im.onload=()=>{gl.bindTexture(gl.TEXTURE_2D,b.tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);
   gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);b.has=1;if(STILL)drawOnce()};
  im.src="stills/"+p.id+".jpg";return b});
 W=H=undefined;resize();
 for(let k=0;k<400;k++)collide(true);
 B.forEach(b=>placeLegs(b,1));
 addEventListener("resize",resize);if(document.fonts)document.fonts.ready.then(measure);
 if(!STILL)requestAnimationFrame(ms=>{last=ms;frame(ms)});
 return true}

// ---------- motion ----------
function walls(b){const m=b.r*1.12;
 if(b.x<m){b.x=m;b.vx=Math.abs(b.vx)}if(b.x>W-m){b.x=W-m;b.vx=-Math.abs(b.vx)}
 if(b.y<m){b.y=m;b.vy=Math.abs(b.vy)}if(b.y>H-m){b.y=H-m;b.vy=-Math.abs(b.vy)}}
function signs(b){for(const q of solid){const m=b.r*1.1,cx=Math.max(q.left,Math.min(b.x,q.right)),cy=Math.max(q.top,Math.min(b.y,q.bottom));
 let dx=b.x-cx,dy=b.y-cy,d=Math.hypot(dx,dy);if(d>=m)continue;if(d<.01){dx=0;dy=1;d=1;b.y=q.bottom}
 const nx=dx/d,ny=dy/d,v=b.vx*nx+b.vy*ny;b.x=cx+nx*m;b.y=cy+ny*m;if(v<0){b.vx-=2*v*nx;b.vy-=2*v*ny}}}
function collide(settle){
 for(let i=0;i<B.length;i++)for(let j=i+1;j<B.length;j++){const a=B[i],b=B[j],dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||.01,min=(a.r+b.r)*(settle?1.12:1.01);
  if(d>=min)continue;
  const nx=dx/d,ny=dy/d,o=min-d,ma=a.r*a.r,mb=b.r*b.r,m=ma+mb;
  a.x-=nx*o*mb/m;a.y-=ny*o*mb/m;b.x+=nx*o*ma/m;b.y+=ny*o*ma/m;
  if(settle)continue;
  const rv=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny;if(rv<0){const k=-1.96*rv/m;a.vx-=k*mb*nx;a.vy-=k*mb*ny;b.vx+=k*ma*nx;b.vy+=k*ma*ny;
   const sp=(a.vx*ny-a.vy*nx-b.vx*ny+b.vy*nx)*.002;a.spin+=sp;b.spin+=sp;a.flash=b.flash=1}}
 if(settle)B.forEach(b=>{walls(b);signs(b)})}
function grab(){
 for(let i=0;i<B.length;i++)for(let j=i+1;j<B.length;j++){const a=B[i],b=B[j];
  if(a.bond||b.bond||a.cool>0||b.cool>0||bonds.length>=5)continue;
  if(Math.hypot(b.x-a.x,b.y-a.y)<(a.r+b.r)*1.32&&Math.random()<.03){
   const l={a,b,left:rnd(3.5,7.5),turn:rnd(-.5,.5)};a.bond=b.bond=l;bonds.push(l)}}}
function hold(dt){
 bonds=bonds.filter(l=>{const {a,b}=l,dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1,nx=dx/d,ny=dy/d,rest=(a.r+b.r)*1.17;
  l.left-=dt;
  if(l.left<=0||d>rest*1.6){a.bond=b.bond=null;a.cool=rnd(3,7);b.cool=rnd(3,7);
   const push=SPEED*.8;a.vx-=nx*push;a.vy-=ny*push;b.vx+=nx*push;b.vy+=ny*push;return false}
  // a damped spring, a shared heading and a slow waltz around each other
  const f=(d-rest)*7*dt,mx=(a.vx+b.vx)/2,my=(a.vy+b.vy)/2,k=1-Math.exp(-3*dt),w=l.turn*rest*.5;
  a.vx+=nx*f+(mx+ny*w-a.vx)*k;a.vy+=ny*f+(my-nx*w-a.vy)*k;
  b.vx+=-nx*f+(mx-ny*w-b.vx)*k;b.vy+=-ny*f+(my+nx*w-b.vy)*k;return true})}
function placeLegs(b,ease){
 const o=b.bond&&(b.bond.a===b?b.bond.b:b.bond.a);let near=[];
 if(o){const to=Math.atan2(o.y-b.y,o.x-b.x);
  near=b.legs.map((l,j)=>({j,off:Math.atan2(Math.sin(l.a+b.rot-to),Math.cos(l.a+b.rot-to))})).sort((p,q)=>Math.abs(p.off)-Math.abs(q.off)).slice(0,3).sort((p,q)=>p.off-q.off)}
 b.legs.forEach((l,j)=>{const slot=near.findIndex(n=>n.j===j),an=l.a+b.rot;let tx,ty,g=0;
  if(slot>=0){ // reach out and hold on to the other sphere's face
   const from=Math.atan2(b.y-o.y,b.x-o.x),sg=from-(slot-1)*.62;tx=o.x+Math.cos(sg)*o.r*.8;ty=o.y+Math.sin(sg)*o.r*.8;g=1}
  else{const st=Math.sin(b.walk+j*Math.PI*.67),len=1+l.len*(1+.16*st),aa=an+.2*Math.cos(b.walk+j*Math.PI*.67);
   tx=b.x+Math.cos(aa)*b.r*len-b.vx*.05;ty=b.y+Math.sin(aa)*b.r*len-b.vy*.05}
  l.x+=(tx-l.x)*ease;l.y+=(ty-l.y)*ease;l.grip+=(g-l.grip)*ease*.7;
  // a foot never lags further than the leg can stretch
  const dx=l.x-b.x,dy=l.y-b.y,d=Math.hypot(dx,dy),mx=b.r*2.2;if(d>mx){l.x=b.x+dx/d*mx;l.y=b.y+dy/d*mx}})}
function step(dt){
 B.forEach((b,i)=>{
  const held=i===hover?.08:1,sp=Math.hypot(b.vx,b.vy)||1,want=SPEED*b.pace*Math.min(1.25,Math.max(.6,W/1300)),k=(want-sp)/sp*(1-Math.exp(-1.1*dt));
  const an=(Math.sin(now*.31*b.pace+b.ph)+Math.sin(now*.17+b.ph*3))*.28*dt,c=Math.cos(an),s=Math.sin(an);
  [b.vx,b.vy]=[(b.vx*c-b.vy*s)*(1+k),(b.vx*s+b.vy*c)*(1+k)];
  b.x+=b.vx*dt*held;b.y+=b.vy*dt*held;b.spin=Math.max(-.7,Math.min(.7,b.spin));
  if(!b.bond)b.rot+=b.spin*dt*held;b.walk+=dt*(2.2+sp*.05)*held;b.cool-=dt;
  b.flash=(b.flash||0)*Math.exp(-2.6*dt);b.hov+=((i===hover?1:0)-b.hov)*(1-Math.exp(-12*dt))});
 hold(dt);collide(false);B.forEach(b=>{walls(b);signs(b)});
 const e=1-Math.exp(-11*dt);B.forEach(b=>placeLegs(b,e))}

// ---------- drawing ----------
function vert(x,y,u,v,c){legVerts.push(x*DPR,y*DPR,u,v,c[0],c[1],c[2])}
function disc(x,y,r,c){const q=[[-1,-1],[1,-1],[-1,1],[-1,1],[1,-1],[1,1]];q.forEach(([u,v])=>vert(x+u*r,y+v*r,u,v,c))}
function tube(x0,y0,cx,cy,x1,y1,w0,w1,c){let pv;
 for(let i=0;i<=SEG;i++){const t=i/SEG,m=1-t,x=m*m*x0+2*m*t*cx+t*t*x1,y=m*m*y0+2*m*t*cy+t*t*y1;
  let tx=m*(cx-x0)+t*(x1-cx),ty=m*(cy-y0)+t*(y1-cy);const l=Math.hypot(tx,ty)||1,nx=-ty/l,ny=tx/l,w=w0+(w1-w0)*t,q=[x,y,nx,ny,w];
  if(pv){const [a,b,c2,d,e]=pv,A=[a+c2*e,b+d*e,c2,d],Bb=[a-c2*e,b-d*e,-c2,-d],C=[x+nx*w,y+ny*w,nx,ny],D=[x-nx*w,y-ny*w,-nx,-ny];
   [A,Bb,C,C,Bb,D].forEach(z=>vert(z[0],z[1],z[2],z[3],c))}
  pv=q}}
function leg(b,l){const an=l.a+b.rot,dx=l.x-b.x,dy=l.y-b.y,d=Math.hypot(dx,dy)||1,g=l.grip;
 const ba=Math.atan2(dy,dx)*g+an*(1-g),ux=g>.5?dx/d:Math.cos(an),uy=g>.5?dy/d:Math.sin(an);
 const x0=b.x+ux*b.r*.93,y0=b.y+uy*b.r*.93,bend=(l.a>3.14?1:-1)*b.r*(.17-.07*g),mx=(x0+l.x)/2-uy*bend,my=(y0+l.y)/2+ux*bend;
 const w=b.r*.066,c=b.rgb;tube(x0,y0,mx,my,l.x,l.y,w*1.25,w,c);
 const ex=l.x-mx,ey=l.y-my,el=Math.hypot(ex,ey)||1,fa=Math.atan2(ey,ex);
 // three small fingers: folded into a foot while walking, spread when holding
 for(let k=-1;k<=1;k++){const f=fa+k*(.5+.42*g),len=b.r*(.1+.1*g),tx=l.x+Math.cos(f)*len,ty=l.y+Math.sin(f)*len;
  tube(l.x,l.y,l.x+Math.cos(f)*len*.5,l.y+Math.sin(f)*len*.5,tx,ty,w,w*.8,c);disc(tx,ty,w*.95,c)}
 disc(l.x,l.y,w*1.15,c)}
function useQuad(p){gl.useProgram(p.p);gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.enableVertexAttribArray(0);gl.disableVertexAttribArray(1);gl.disableVertexAttribArray(2);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0)}
function drawLegs(test){legVerts=[];B.forEach(b=>b.legs.forEach(l=>{if(test(l))leg(b,l)}));if(!legVerts.length)return;
 gl.useProgram(P.lg.p);gl.bindBuffer(gl.ARRAY_BUFFER,legBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(legVerts),gl.DYNAMIC_DRAW);
 [[0,2,0],[1,2,8],[2,3,16]].forEach(([i,n,o])=>{gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,28,o)});
 gl.uniform2f(P.lg.u.res,cv.width,cv.height);gl.drawArrays(gl.TRIANGLES,0,legVerts.length/7)}
function trails(){
 useQuad(P.tr);gl.disable(gl.BLEND);gl.bindFramebuffer(gl.FRAMEBUFFER,fbo["tr"+(1-trailFlip)]);gl.viewport(0,0,T.gw,T.gh);
 bind(0,T["tr"+trailFlip]);const s=[],k=[];B.slice(0,24).forEach(b=>{s.push(b.x/CELL,b.y/CELL,b.r*.72/CELL,.97);k.push(...b.rgb)});
 gl.uniform1i(P.tr.u.prev,0);gl.uniform2f(P.tr.u.res,T.gw,T.gh);gl.uniform4fv(P.tr.u.s,s);gl.uniform3fv(P.tr.u.k,k);gl.uniform1i(P.tr.u.n,Math.min(24,B.length));
 gl.uniform1f(P.tr.u.fade,1.01/255);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);trailFlip=1-trailFlip}
function draw(){
 gl.disable(gl.BLEND);
 useQuad(P.bg);gl.bindFramebuffer(gl.FRAMEBUFFER,fbo.bg);gl.viewport(0,0,160,100);gl.uniform1f(P.bg.u.t,now+40);gl.uniform1f(P.bg.u.asp,W/H);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
 useQuad(P.sc);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,cv.width,cv.height);bind(0,T.bg);bind(1,T["tr"+trailFlip]);
 gl.uniform1i(P.sc.u.bg,0);gl.uniform1i(P.sc.u.tr,1);gl.uniform2f(P.sc.u.grid,T.gw,T.gh);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
 gl.enable(gl.BLEND);
 const pulse=b=>.72+.2*Math.sin(now*1.3+b.ph)+.3*(b.flash||0)+.25*b.hov;
 useQuad(P.halo);gl.uniform2f(P.halo.u.res,cv.width,cv.height);gl.uniform1f(P.halo.u.sc,1.9);
 B.forEach(b=>{gl.uniform2f(P.halo.u.c,b.x*DPR,b.y*DPR);gl.uniform1f(P.halo.u.r,b.r*DPR);gl.uniform3fv(P.halo.u.tint,b.rgb);gl.uniform1f(P.halo.u.glow,.62*pulse(b));gl.drawArrays(gl.TRIANGLE_STRIP,0,4)});
 drawLegs(l=>l.grip<.35);
 useQuad(P.sp);const u=P.sp.u;gl.uniform2f(u.res,cv.width,cv.height);gl.uniform1f(u.sc,1.02);bind(1,T.bg);gl.uniform1i(u.bg,1);gl.uniform1i(u.tex,0);
 B.forEach(b=>{bind(0,b.tex);gl.uniform2f(u.c,b.x*DPR,b.y*DPR);gl.uniform1f(u.r,b.r*DPR);gl.uniform3fv(u.tint,b.rgb);gl.uniform1f(u.has,b.has);gl.uniform1f(u.hov,b.hov);
  gl.uniform1f(u.rot,.22*Math.sin(now*.4+b.ph));gl.uniform1f(u.glow,pulse(b));gl.drawArrays(gl.TRIANGLE_STRIP,0,4)});
 drawLegs(l=>l.grip>=.35)}
function advance(dt){now+=dt;const n=Math.ceil(dt/.017);for(let i=0;i<n;i++)step(dt/n);
 trailClock+=dt;while(trailClock>1/TRAIL_HZ){trailClock-=1/TRAIL_HZ;trails()}
 grabClock+=dt;while(grabClock>.05){grabClock-=.05;grab()}}
let grabClock=0;
function drawOnce(){if(gl&&B.length)draw()}
function frame(ms){requestAnimationFrame(frame);
 // behind an open project the world keeps going at half the frame rate, leaving room for video
 if(busy&&(skip=!skip))return;
 const dt=Math.min((ms-last)/1000,.06);last=ms;if(window.__hold)return;advance(dt);draw()}

function hit(x,y){let best=-1,bd=1e9;B.forEach((b,i)=>{const d=Math.hypot(x-b.x,y-b.y);if(d<b.r*1.06&&d<bd){best=i;bd=d}});return best}
return {init,hit,color:i=>COLORS[i%COLORS.length],pos:i=>B[i],
 setHover(i){hover=i;if(STILL){B.forEach((b,j)=>b.hov=j===i?1:0);drawOnce()}},setBusy(v){busy=v},
 _advance:advance,_draw:draw,_bonds:()=>bonds};
})();
