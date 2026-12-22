// The sphere world: lava-lamp background, dithered light trails, legs, glass spheres.
// Glass shading grows out of the Medium Sized World spheres page.
window.World=(function(){
"use strict";
const COLORS=["#1f3bff","#b4f24a","#9a4dff","#8fc7a0","#c3a8ff"]; // cobalt, pistachio, internet purple, sage, lavender
const STILL=matchMedia("(prefers-reduced-motion: reduce)").matches;
const HAIRS=34, SEG=12, TRAIL_HZ=30, SPEED=46;
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
const rnd=(a,b)=>a+Math.random()*(b-a);
let CELL=2,cv,gl,W,H,DPR,B=[],bonds=[],hover=-1,busy=false,solid=[];
let P={},T={},fbo={},quad,legBuf,legVerts=new Float32Array(1<<19),legN=0,trailFlip=0,trailClock=0,now=0,last=0,skip=false;

// ---------- shaders ----------
const VQ=`#version 300 es
in vec2 a;out vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}`;
const HEAD=`#version 300 es
precision highp float;out vec4 o;`;

// After New Mystics: flat neon cores with stepped, blocky outlines, heavily blurred, melting through
// white and fading slowly over one another. Three colours: neon pistachio, cobalt, internet purple.
// Blended in OKLab so the meeting points stay luminous instead of going grey.
const FBG=HEAD+`in vec2 v;uniform float t,asp;
vec3 lab(vec3 c){c=pow(c,vec3(2.2));vec3 m=pow(vec3(dot(c,vec3(.4122,.5363,.0515)),dot(c,vec3(.2119,.6807,.1074)),dot(c,vec3(.0883,.2817,.6300))),vec3(1./3.));
 return vec3(dot(m,vec3(.2105,.7936,-.0041)),dot(m,vec3(1.9780,-2.4286,.4506)),dot(m,vec3(.0259,.7828,-.8087)));}
vec3 unlab(vec3 c){vec3 m=vec3(c.x+.3963*c.y+.2158*c.z,c.x-.1056*c.y-.0639*c.z,c.x-.0895*c.y-1.2915*c.z);m=m*m*m;
 vec3 q=vec3(dot(m,vec3(4.0767,-3.3077,.2310)),dot(m,vec3(-1.2684,2.6098,-.3413)),dot(m,vec3(-.0042,-.7034,1.7076)));return pow(clamp(q,0.,1.),vec3(1./2.2));}
float h(float n){return fract(sin(n*127.1)*43758.5453);}
float box(vec2 p,vec2 c,vec2 b){vec2 d=abs(p-c)-b;return length(max(d,0.))+min(max(d.x,d.y),0.);}
void main(){
 vec2 p=(v-.5)*vec2(asp,1.);float r=t*.018;p=mat2(cos(r),-sin(r),sin(r),cos(r))*p;
 float top=smoothstep(.66,.90,v.y);                          // cobalt lettering sits on pistachio and white
 vec3 c=lab(vec3(1.));
 for(int i=0;i<10;i++){float f=float(i),T=22.+3.*mod(f,4.),u=t/T+f*.37,n=floor(u),w=fract(u),s=f*17.+n*5.3;
  float fade=smoothstep(0.,.32,w)*(1.-smoothstep(.68,1.,w));
  vec2 q=(vec2(h(s),h(s+1.))-.5)*vec2(asp*1.15,1.1)+.05*vec2(sin(t*.07+f),cos(t*.06+f*2.));
  vec2 b=vec2(.12+.22*h(s+2.),.10+.18*h(s+3.))*mix(1.,1.25,step(1.2,asp));
  float d=box(p,q,b);                                        // three offset slabs make the stepped shape
  d=min(d,box(p,q+vec2(b.x*(h(s+4.)-.5)*2.4,b.y*1.5),b*vec2(.7,.6)));
  d=min(d,box(p,q-vec2(b.x*(h(s+5.)-.5)*2.4,b.y*1.5),b*vec2(.6,.7)));
  float a=(1.-smoothstep(-.10,.17,d))*fade;int k=i%3;
  vec3 col=k==0?vec3(.70,1.,.27):k==1?vec3(.05,.16,1.):vec3(.60,.25,1.);
  if(k!=0)a*=1.-top*.96;
  c=mix(c,lab(col),a);}
 o=vec4(unlab(c),1.);}`;

// trails live on a coarse grid: rgb = colour, a = how much light is left
const FTR=HEAD+`in vec2 v;uniform sampler2D prev;uniform vec2 res;uniform vec4 s[24];uniform vec3 k[24];uniform int n;uniform float fade;
void main(){vec4 q=texture(prev,v);q.a=max(q.a-fade,0.);vec2 p=vec2(v.x,1.-v.y)*res;
 for(int i=0;i<n;i++){float d=length(p-s[i].xy)/s[i].z;float g=(1.-smoothstep(.1,.95,d))*s[i].w;
  if(g>q.a)q=vec4(mix(q.rgb,k[i],q.a<.02?1.:.6),g);}
 o=q;}`;

const FSC=HEAD+`in vec2 v;uniform sampler2D bg,tr;uniform vec2 grid;
float bayer(ivec2 p){int x=p.x&7,y=p.y&7,m=0;for(int i=0;i<3;i++){int b=2-i;int X=(x>>i)&1,Y=(y>>i)&1;m|=((X^Y)<<(2*b+1))|(Y<<(2*b));}return (float(m)+.5)/64.;}
void main(){vec3 c=texture(bg,v).rgb;ivec2 g=ivec2(v*grid);vec4 q=texelFetch(tr,g,0);float th=bayer(g);
 float a=q.a*(.18+.82*q.a);
 float lum=smoothstep(.45,.75,dot(c,vec3(.3,.59,.11)));
 vec3 lit=mix(mix(q.rgb,vec3(1.),.62),mix(q.rgb,vec3(.10,.10,.85),.8),lum);
 c=mix(c,mix(q.rgb,vec3(1.),.5),smoothstep(.2,1.,q.a)*.30*(1.-lum*.7));
 if(a>th)c=mix(c,lit,.92);
 // eight-bit gradients band; a grain of dither hides it
 c+=(th-.5)/200.;o=vec4(c,1.);}`;

const VSP=`#version 300 es
in vec2 a;uniform vec2 c,res;uniform float r,sc;uniform vec3 sq;out vec2 p,scr;
void main(){p=vec2(a.x,-a.y)*sc;vec2 o=a*sc;float along=dot(o,sq.xy);o+=sq.xy*along*sq.z-(o-sq.xy*along)*sq.z*.5;vec2 q=c+o*r;scr=vec2(q.x/res.x,1.-q.y/res.y);gl_Position=vec4(scr*2.-1.,0.,1.);}`;
const FHALO=HEAD+`in vec2 p,scr;uniform vec3 tint;uniform float glow;uniform sampler2D bg;
void main(){float d=length(p),e=max(d-.985,0.);if(d<.9)discard;
 float line=exp(-e*46.),near=exp(-e*11.),far=exp(-e*3.4)*(1.-smoothstep(1.4,1.88,d));
 vec3 c=vec3(1.)*line*.95+mix(tint,vec3(1.),.42)*near*.75+tint*far*.42;
 float a=clamp(line*.9+near*.5+far*.22,0.,1.);
 float lum=smoothstep(.50,.80,dot(texture(bg,scr).rgb,vec3(.3,.59,.11)));
 vec3 deep=mix(vec3(.08,.12,1.),tint*tint,.35);float A=clamp(line*.55+near*.55+far*.42,0.,1.)*glow;
 o=mix(vec4(c*glow,a*glow*.8),vec4(deep*A,A),lum);}`;
const FSP=HEAD+`in vec2 p,scr;uniform sampler2D tex,bg;uniform float has,hov,rot,t,glow,open;uniform vec3 tint,gaze,lamp;
vec3 pic(vec2 q){return texture(tex,vec2(.5+q.x*.5,.5-q.y*.5)).rgb;}
// a rendered studio around the ball: the live background, a lit ceiling, a dark floor
vec3 env(vec3 d){
 vec3 c=texture(bg,clamp(scr+d.xy*vec2(.30,.42),0.,1.)).rgb;
 c*=mix(.42,1.15,smoothstep(-.55,.5,d.y));
 return c+vec3(.9)*smoothstep(.035,.0,abs(d.y+.10))*.18;}
void main(){
 float d=length(p),aa=fwidth(d)*1.4,edge=1.-smoothstep(1.-aa,1.,d);if(edge<=0.)discard;
 float z=sqrt(max(1.-d*d,0.));vec3 n=vec3(p,z);
 // the eyeball's own axes: gaze is where it looks, so the picture and the iris roll with it
 vec3 g=gaze,gx=normalize(cross(vec3(0.,1.,0.),g)),gy=cross(g,gx);
 float cr=cos(rot),sr=sin(rot);vec3 m=vec3(dot(n,gx),dot(n,gy),dot(n,g));m.xy=mat2(cr,-sr,sr,cr)*m.xy;
 float ang=acos(clamp(m.z,-1.,1.));vec2 md=length(m.xy)>1e-4?normalize(m.xy):vec2(0.);
 // fisheye wrapped on the sphere; past the edge of the picture it folds back on itself
 float k=pow(ang/1.5708,1.12)*.94;k=k>1.?2.-k:k;
 float iris=.50*open,inner=1.-smoothstep(iris-.035,iris,ang);
 float lens=mix(1.,.88,inner);                                // the pupil is a lens: it magnifies
 vec2 q=md*k*lens;float ca=.05*(1.-z)+.05*smoothstep(iris*.55,iris,ang)*inner;
 vec3 col=has>.5?vec3(pic(q*(1.+ca)).r,pic(q).g,pic(q*(1.-ca)).b):mix(texture(bg,clamp(scr-p*vec2(.16,.24)*mix(1.,-1.,inner),0.,1.)).rgb,mix(tint,vec3(1.),.35),.45);
 // lift the artwork so dark film stills stay readable inside the glass
 if(has>.5){col=pow(col,vec3(.74));col=max(mix(vec3(dot(col,vec3(.3,.59,.11))),col,1.22),0.);}
 // form shading from a lamp fixed above the page, so light slides over a ball as it travels
 vec3 L=lamp;float nl=dot(n,L);
 col*=mix(.26,1.20,smoothstep(-.42,.80,nl));
 vec3 back=normalize(vec3(-L.xy,.35));
 col+=texture(bg,clamp(scr+p*.1,0.,1.)).rgb*pow(max(dot(n,back),0.),2.6)*.55;
 // the iris: a raised glass rim, lit on the side facing the lamp and shadowed on the other
 float w=(ang-iris)/.055,ring=exp(-w*w);
 vec3 rn=normalize(n+normalize(n-g*dot(n,g)+1e-4)*w*.9);float rl=dot(rn,L);
 float vis=smoothstep(-.05,.25,n.z);
 col*=1.-.42*exp(-pow((ang-iris-.09)/.10,2.))*vis;             // contact shadow around the rim
 col*=1.-.30*inner*smoothstep(iris*.45,iris,ang);              // limbal ring
 float fib=.5+.5*sin(atan(m.y,m.x)*46.+3.*sin(atan(m.y,m.x)*7.));
 col+=mix(tint,vec3(1.),.3)*inner*smoothstep(iris*.50,iris*.95,ang)*fib*.17;
 col=mix(col,mix(tint,vec3(1.),.45+.5*smoothstep(.1,.9,rl)),ring*vis*(.30+.48*smoothstep(-.2,.9,rl)));
 // mirror reflection with fresnel
 vec3 R=reflect(vec3(0.,0.,-1.),n);float f=.07+.93*pow(1.-z,3.2);
 col=mix(col,env(R),clamp(f*.92,0.,1.));
 // softbox highlight, sitting where this lamp would reflect
 vec3 H=normalize(L+vec3(0.,0.,1.));vec3 hx=normalize(cross(vec3(0.,1.,0.),H)),hy=cross(H,hx);
 vec2 bp=mat2(.94,.34,-.34,.94)*vec2(dot(n,hx),dot(n,hy));vec2 bx=abs(bp)-vec2(.17,.055);
 float box=length(max(bx,0.))+min(max(bx.x,bx.y),0.),front=step(0.,dot(n,H));
 col+=front*((1.-smoothstep(.02,.07,box))*(.75+3.*bp.y)+exp(-max(box,0.)*9.)*.13);
 // the electric edge
 float rim=smoothstep(.80,1.,d),line=smoothstep(.945,.99,d);
 col+=mix(tint,vec3(1.),.25)*rim*rim*.75*glow;col=mix(col,mix(tint,vec3(1.),.80),line*.88);
 col=mix(col,vec3(1.),hov*rim*.6);
 o=vec4(min(col,1.)*edge,edge);}`;

// filaments: a one-pixel thread, feathered in the shader. They flip from light to dark
// with the background so they never disappear into it.
const VLG=`#version 300 es
in vec2 pos,uv;in vec4 col;uniform vec2 res;out vec2 e;out vec4 k;out vec2 scr;
void main(){e=uv;k=col;scr=vec2(pos.x/res.x,1.-pos.y/res.y);gl_Position=vec4(scr*2.-1.,0.,1.);}`;
const FLG=HEAD+`in vec2 e,scr;in vec4 k;uniform sampler2D bg;
void main(){float d=length(e.xy)-k.a;                          // distance in device pixels outside the thread
 float a=1.-smoothstep(-.6,.6,d);float g=exp(-max(d,0.)*.55)*.22;
 float lum=smoothstep(.45,.72,dot(texture(bg,scr).rgb,vec3(.3,.59,.11)));
 vec3 c=mix(mix(k.rgb,vec3(1.),.72),mix(k.rgb,vec3(.08,.08,.75),.85),lum);
 float A=max(a,g)*min(k.a*1.7,1.);if(A<.01)discard;o=vec4(c*A,A);}`;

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
 CELL=Math.max(1,Math.round(DPR*1.5))/DPR; // trail pixels land exactly on device pixels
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
   vx:Math.cos(a)*SPEED,vy:Math.sin(a)*SPEED,pace:rnd(.75,1.3),rot:rnd(0,6.28),spin:rnd(-.35,.35),ph:rnd(0,6.28),walk:0,has:0,hov:0,cool:rnd(0,3),bond:null,boost:0,gx:0,gy:0,look:0,lx:0,ly:0,sx:1,sy:0,sa:0,sv:0,
   tex:texture(1,1,gl.LINEAR,new Uint8Array([225,220,245,255])),legs:[]};
  b.rgb=rgb(b.color);
  for(let j=0;j<HAIRS;j++)b.legs.push({a:j/HAIRS*6.283+rnd(-.09,.09),len:Math.random()<.3?rnd(.55,.95):rnd(.2,.5),ph:rnd(0,6.28),w:rnd(.45,.8),spore:Math.random()<.4,x:b.x,y:b.y,grip:0});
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
function kick(b,nx,ny,hit){b.boost=Math.max(b.boost,.55+.45*hit);b.flash=1;b.sx=nx;b.sy=ny;b.sv-=1.1+1.5*hit;
 const j=SPEED*(.35+.55*hit);b.vx+=nx*j;b.vy+=ny*j;const v=Math.hypot(b.vx,b.vy),top=SPEED*2.9;if(v>top){b.vx*=top/v;b.vy*=top/v}b.look=0}
function collide(settle){
 for(let i=0;i<B.length;i++)for(let j=i+1;j<B.length;j++){const a=B[i],b=B[j],dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||.01,min=(a.r+b.r)*(settle?1.12:1.01);
  if(d>=min)continue;
  const nx=dx/d,ny=dy/d,o=min-d,ma=a.r*a.r,mb=b.r*b.r,m=ma+mb;
  a.x-=nx*o*mb/m;a.y-=ny*o*mb/m;b.x+=nx*o*ma/m;b.y+=ny*o*ma/m;
  if(settle)continue;
  const rv=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny;if(rv<0){const k=-1.96*rv/m;a.vx-=k*mb*nx;a.vy-=k*mb*ny;b.vx+=k*ma*nx;b.vy+=k*ma*ny;
   const sp=(a.vx*ny-a.vy*nx-b.vx*ny+b.vy*nx)*.002;a.spin+=sp;b.spin+=sp;
   // a real knock, not two balls resting together: both dart off, wobble, and settle over a couple of seconds
   if(rv<-20&&a.bond!==b.bond||rv<-20&&!a.bond){const hit=Math.min(1,-rv/70);kick(a,-nx,-ny,hit);kick(b,nx,ny,hit)}}}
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
  near=b.legs.map((l,j)=>({j,off:Math.atan2(Math.sin(l.a+b.rot-to),Math.cos(l.a+b.rot-to))})).sort((p,q)=>Math.abs(p.off)-Math.abs(q.off)).slice(0,9).sort((p,q)=>p.off-q.off)}
 b.legs.forEach((l,j)=>{const slot=near.findIndex(n=>n.j===j),an=l.a+b.rot;let tx,ty,g=0;
  if(slot>=0){ // reach out and hold on to the other sphere's face
   const from=Math.atan2(b.y-o.y,b.x-o.x),sg=from-(slot-4)*.27+.06*Math.sin(now*1.7+l.ph),on=.72+.24*Math.sin(l.ph*5);tx=o.x+Math.cos(sg)*o.r*on;ty=o.y+Math.sin(sg)*o.r*on;g=1}
  else{ // drifting: each thread sways on its own clock and streams behind the motion
   const aa=an+.20*Math.sin(now*.9+l.ph)+.10*Math.sin(now*2.1+l.ph*3),len=1+l.len*(1+.14*Math.sin(now*.7+l.ph*2));
   tx=b.x+Math.cos(aa)*b.r*len-b.vx*.55*l.len;ty=b.y+Math.sin(aa)*b.r*len-b.vy*.55*l.len}
  l.x+=(tx-l.x)*ease;l.y+=(ty-l.y)*ease;l.grip+=(g-l.grip)*ease*.7;
  // a foot never lags further than the leg can stretch
  const dx=l.x-b.x,dy=l.y-b.y,d=Math.hypot(dx,dy),mx=b.r*2.6;if(d>mx){l.x=b.x+dx/d*mx;l.y=b.y+dy/d*mx}})}
// where each eye looks: ahead as it travels, at whoever it is holding, now and then somewhere else,
// and at you when you point at it
function watch(b,i,dt){
 let x,y;const o=b.bond&&(b.bond.a===b?b.bond.b:b.bond.a),sp=Math.hypot(b.vx,b.vy)||1;
 b.look-=dt;if(b.look<-rnd(4,9)){b.look=rnd(.7,1.8);const a=rnd(0,6.283),m=rnd(.1,.75);b.lx=Math.cos(a)*m;b.ly=Math.sin(a)*m}
 if(i===hover){x=y=0}
 else if(o){const d=Math.hypot(o.x-b.x,o.y-b.y)||1;x=(o.x-b.x)/d*.62;y=(o.y-b.y)/d*.62}
 else if(b.look>0){x=b.lx;y=b.ly}
 else{const m=Math.min(.68,.42+sp*.0024);x=b.vx/sp*m;y=b.vy/sp*m}
 const e=1-Math.exp(-(b.look>0||i===hover?7:3.2)*dt);b.gx+=(x-b.gx)*e;b.gy+=(y-b.gy)*e}
function step(dt){
 B.forEach((b,i)=>{
  const held=i===hover?.08:1,sp=Math.hypot(b.vx,b.vy)||1,want=SPEED*b.pace*Math.min(1.25,Math.max(.6,W/1300))*(1+1.5*b.boost),k=(want-sp)/sp*(1-Math.exp(-(1.1+2.4*b.boost)*dt));
  const an=(Math.sin(now*.31*b.pace+b.ph)+Math.sin(now*.17+b.ph*3))*.28*dt,c=Math.cos(an),s=Math.sin(an);
  [b.vx,b.vy]=[(b.vx*c-b.vy*s)*(1+k),(b.vx*s+b.vy*c)*(1+k)];
  b.x+=b.vx*dt*held;b.y+=b.vy*dt*held;b.spin=Math.max(-.7,Math.min(.7,b.spin));
  if(!b.bond)b.rot+=b.spin*dt*held;b.walk+=dt*(2.2+sp*.05)*held;b.cool-=dt;
  b.boost*=Math.exp(-.95*dt);if(b.boost<.01)b.boost=0;
  b.sv+=(-190*b.sa-7*b.sv)*dt;b.sa=Math.max(-.085,Math.min(.085,b.sa+b.sv*dt));     // jelly spring
  watch(b,i,dt);
  b.flash=(b.flash||0)*Math.exp(-2.6*dt);b.hov+=((i===hover?1:0)-b.hov)*(1-Math.exp(-12*dt))});
 hold(dt);collide(false);B.forEach(b=>{walls(b);signs(b)});
 const e=1-Math.exp(-11*dt);B.forEach(b=>placeLegs(b,e))}

// ---------- drawing ----------
function vert(x,y,u,v,w,c){const a=legVerts,i=legN;if(i+8>a.length)return;a[i]=x*DPR;a[i+1]=y*DPR;a[i+2]=u;a[i+3]=v;a[i+4]=c[0];a[i+5]=c[1];a[i+6]=c[2];a[i+7]=w;legN=i+8}
const PAD=5;
function dot(x,y,r,c){const w=r*DPR,o=(w+PAD)/DPR;[[-1,-1],[1,-1],[-1,1],[-1,1],[1,-1],[1,1]].forEach(([u,v])=>vert(x+u*o,y+v*o,u*(w+PAD),v*(w+PAD),w,c))}
function thread(x0,y0,ax,ay,bx,by,x1,y1,w0,w1,c){let pv;
 for(let i=0;i<=SEG;i++){const t=i/SEG,m=1-t,A=m*m*m,B2=3*m*m*t,C=3*m*t*t,D=t*t*t,x=A*x0+B2*ax+C*bx+D*x1,y=A*y0+B2*ay+C*by+D*y1;
  let tx=m*m*(ax-x0)+2*m*t*(bx-ax)+t*t*(x1-bx),ty=m*m*(ay-y0)+2*m*t*(by-ay)+t*t*(y1-by);const l=Math.hypot(tx,ty)||1,nx=-ty/l,ny=tx/l,w=(w0+(w1-w0)*t)*DPR,e=w+PAD,o=e/DPR,q=[x,y,nx,ny,w,e,o];
  if(pv){const P1=[pv[0]+pv[2]*pv[6],pv[1]+pv[3]*pv[6],pv[5],pv[4]],P2=[pv[0]-pv[2]*pv[6],pv[1]-pv[3]*pv[6],-pv[5],pv[4]],P3=[x+nx*o,y+ny*o,e,w],P4=[x-nx*o,y-ny*o,-e,w];
   [P1,P2,P3,P3,P2,P4].forEach(z=>vert(z[0],z[1],z[2],0,z[3],c))}
  pv=q}}
function leg(b,l){const g=l.grip,dx=l.x-b.x,dy=l.y-b.y,d=Math.hypot(dx,dy)||1,an=l.a+b.rot;
 let ux=Math.cos(an)*(1-g)+dx/d*g,uy=Math.sin(an)*(1-g)+dy/d*g;const ul=Math.hypot(ux,uy)||1;ux/=ul;uy/=ul;
 const x0=b.x+ux*b.r*.985,y0=b.y+uy*b.r*.985,L=Math.hypot(l.x-x0,l.y-y0),
  s1=Math.sin(now*1.5+l.ph)*L*(.26-.12*g),s2=Math.sin(now*1.5+l.ph-1.9)*L*(.26-.12*g);
 thread(x0,y0,x0+ux*L*.36-uy*s1,y0+uy*L*.36+ux*s1,x0+(l.x-x0)*.7-uy*s2,y0+(l.y-y0)*.7+ux*s2,l.x,l.y,l.w,l.w*.55,b.rgb);
 if(l.spore||g>.5)dot(l.x,l.y,1.1+l.w*.7,b.rgb)}
function useQuad(p){gl.useProgram(p.p);gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.enableVertexAttribArray(0);gl.disableVertexAttribArray(1);gl.disableVertexAttribArray(2);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0)}
function drawLegs(test){legN=0;B.forEach(b=>b.legs.forEach(l=>{if(test(l))leg(b,l)}));if(!legN)return;
 gl.useProgram(P.lg.p);gl.bindBuffer(gl.ARRAY_BUFFER,legBuf);gl.bufferData(gl.ARRAY_BUFFER,legVerts.subarray(0,legN),gl.DYNAMIC_DRAW);
 [[0,2,0],[1,2,8],[2,4,16]].forEach(([i,n,o])=>{gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,32,o)});bind(1,T.bg);gl.uniform1i(P.lg.u.bg,1);
 gl.uniform2f(P.lg.u.res,cv.width,cv.height);gl.drawArrays(gl.TRIANGLES,0,legN/8)}
function trails(){
 useQuad(P.tr);gl.disable(gl.BLEND);gl.bindFramebuffer(gl.FRAMEBUFFER,fbo["tr"+(1-trailFlip)]);gl.viewport(0,0,T.gw,T.gh);
 bind(0,T["tr"+trailFlip]);const s=[],k=[];B.slice(0,24).forEach(b=>{s.push(b.x/CELL,b.y/CELL,b.r*.27/CELL,.97);k.push(...b.rgb)});
 gl.uniform1i(P.tr.u.prev,0);gl.uniform2f(P.tr.u.res,T.gw,T.gh);gl.uniform4fv(P.tr.u.s,s);gl.uniform3fv(P.tr.u.k,k);gl.uniform1i(P.tr.u.n,Math.min(24,B.length));
 gl.uniform1f(P.tr.u.fade,1.01/255);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);trailFlip=1-trailFlip}
function draw(){
 gl.disable(gl.BLEND);
 useQuad(P.bg);gl.bindFramebuffer(gl.FRAMEBUFFER,fbo.bg);gl.viewport(0,0,160,100);gl.uniform1f(P.bg.u.t,now+40);gl.uniform1f(P.bg.u.asp,W/H);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
 useQuad(P.sc);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,cv.width,cv.height);bind(0,T.bg);bind(1,T["tr"+trailFlip]);
 gl.uniform1i(P.sc.u.bg,0);gl.uniform1i(P.sc.u.tr,1);gl.uniform2f(P.sc.u.grid,T.gw,T.gh);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
 gl.enable(gl.BLEND);
 const pulse=b=>.72+.2*Math.sin(now*1.3+b.ph)+.3*(b.flash||0)+.25*b.hov;
 useQuad(P.halo);gl.uniform2f(P.halo.u.res,cv.width,cv.height);gl.uniform1f(P.halo.u.sc,1.9);bind(1,T.bg);gl.uniform1i(P.halo.u.bg,1);
 B.forEach(b=>{gl.uniform2f(P.halo.u.c,b.x*DPR,b.y*DPR);gl.uniform1f(P.halo.u.r,b.r*DPR);gl.uniform3f(P.halo.u.sq,b.sx,b.sy,b.sa);gl.uniform3fv(P.halo.u.tint,b.rgb);gl.uniform1f(P.halo.u.glow,Math.min(1.15,1.05*pulse(b)));gl.drawArrays(gl.TRIANGLE_STRIP,0,4)});
 drawLegs(l=>l.grip<.35);
 useQuad(P.sp);const u=P.sp.u;gl.uniform2f(u.res,cv.width,cv.height);gl.uniform1f(u.sc,1.02);bind(1,T.bg);gl.uniform1i(u.bg,1);gl.uniform1i(u.tex,0);
 B.forEach(b=>{bind(0,b.tex);gl.uniform2f(u.c,b.x*DPR,b.y*DPR);gl.uniform1f(u.r,b.r*DPR);gl.uniform3fv(u.tint,b.rgb);gl.uniform1f(u.has,b.has);gl.uniform1f(u.hov,b.hov);
  gl.uniform3f(u.sq,b.sx,b.sy,b.sa);gl.uniform3f(u.gaze,b.gx,-b.gy,Math.sqrt(Math.max(.05,1-b.gx*b.gx-b.gy*b.gy)));
  const lx=(W*.42-b.x)/W*1.5,ly=(b.y+H*.35)/H*.75,ll=Math.hypot(lx,ly,.72);gl.uniform3f(u.lamp,lx/ll,ly/ll,.72/ll);
  gl.uniform1f(u.open,1+.05*Math.sin(now*.8+b.ph)+.22*b.hov+.16*(b.flash||0));
  gl.uniform1f(u.rot,.10*Math.sin(now*.4+b.ph));gl.uniform1f(u.glow,pulse(b));gl.drawArrays(gl.TRIANGLE_STRIP,0,4)});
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
 _advance:advance,_skip(s){now+=s},_draw:draw,_bonds:()=>bonds};
})();
