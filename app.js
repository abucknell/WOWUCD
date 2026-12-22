(function(){
"use strict";
const $=id=>document.getElementById(id),L=window.PROJECTS,panel=$("panel"),stage=$("stage"),tip=$("tip"),cv=$("world"),index=$("index");
let ok=false;try{ok=World.init(cv,L)}catch(e){console.error(e)}
if(!ok)document.documentElement.classList.add("flat");
// colours light enough to need dark lettering on top
const onColor=c=>{const [r,g,b]=[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));return r*.299+g*.587+b*.114>120?"#14122b":"#fff"};

L.forEach((p,i)=>{const li=document.createElement("li"),a=document.createElement("a");a.href="#"+p.id;a.textContent=p.title+", "+p.name;
 if(ok){a.onfocus=()=>World.setHover(i);a.onblur=()=>World.setHover(-1)}li.append(a);index.append(li)});

// ---------- spheres ----------
let over=-1;
function label(i,x,y){over=i;World.setHover(i);cv.style.cursor=i<0?"default":"pointer";
 if(i<0)return tip.classList.remove("on");
 tip.textContent=L[i].title;const s=document.createElement("span");s.textContent=L[i].name;tip.append(s);
 tip.style.setProperty("--c",World.color(i));
 tip.style.transform=`translate(${Math.max(8,Math.min(x+18,innerWidth-tip.offsetWidth-14))}px,${Math.max(8,Math.min(y+20,innerHeight-tip.offsetHeight-14))}px)`;tip.classList.add("on")}
if(ok){
 let mx=-1,my=-1;
 cv.addEventListener("pointermove",e=>{if(e.pointerType==="touch")return;mx=e.clientX;my=e.clientY;label(World.hit(mx,my),mx,my)});
 cv.addEventListener("pointerleave",()=>{mx=-1;label(-1)});
 // spheres also drift under a resting pointer
 setInterval(()=>{if(mx<0||!panel.hidden)return;const i=World.hit(mx,my);if(i!==over)label(i,mx,my)},120);
 cv.addEventListener("click",e=>{const i=World.hit(e.clientX,e.clientY);if(i>=0)location.hash=L[i].id});
}

// ---------- project view ----------
function show(m,p){
 const old=stage.querySelector(".frame");if(old)old.remove();
 const f=document.createElement("div");f.className="frame "+m.type;let el;
 if(m.type==="video"){el=document.createElement("video");el.controls=true;el.playsInline=true;el.preload="metadata";el.poster="media/"+m.src+"-poster.jpg";el.src="media/"+m.src+".mp4";el.setAttribute("aria-label",p.title+(m.label?", "+m.label:""))}
 else if(m.type==="game"){el=document.createElement("iframe");el.src="games/"+m.src+".html";el.title=p.title+", playable";el.allow="autoplay; fullscreen"}
 else{el=document.createElement("img");el.src="media/"+m.src+".jpg";el.alt=m.alt||p.title;
  const b=e=>{const z=f.classList.toggle("zoom");if(z){const r=el.getBoundingClientRect();f.scrollLeft=(r.width-f.clientWidth)*(e.offsetX/(b.w||1));f.scrollTop=(r.height-f.clientHeight)*(e.offsetY/(b.h||1))}};
  el.addEventListener("pointerdown",()=>{if(!f.classList.contains("zoom")){b.w=el.clientWidth;b.h=el.clientHeight}});
  el.addEventListener("click",b);el.tabIndex=0;el.setAttribute("role","button");el.title="Click to zoom";
  el.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();f.classList.toggle("zoom")}})}
 f.append(el);stage.prepend(f)}
// Raster Grotesk draws its opening double quote as a single mark, and straight quotes always as closing ones,
// so opening quotes are set as a pair of single marks
const quotes=t=>t.replace(/“(?=\s*$)/g,"”").replace(/(^|[\s(\[])"/g,"$1“").replace(/“/g,"‘‘");
function paragraphs(box,text,cls){text.split(/\n\s*\n/).forEach(t=>{const p=document.createElement("p");if(cls)p.className=cls;p.textContent=quotes(t);box.append(p)})}

let from=null,timer;
function open(id){
 const about=id==="about",i=L.findIndex(p=>p.id===id),p=about?ABOUT:L[i];if(!p)return close();
 clearTimeout(timer);
 const c=about?"#1f3bff":World.color(i),b=!about&&ok?World.pos(i):null;
 panel.style.setProperty("--c",c);panel.style.setProperty("--on",onColor(c));
 panel.style.setProperty("--x",(b?b.x:innerWidth-60)+"px");panel.style.setProperty("--y",(b?b.y:40)+"px");
 panel.classList.toggle("about",about);
 $("p-title").textContent=p.title;$("p-name").textContent=about?p.sub:p.name;document.title=p.title+" · WOWUCD";
 const t=$("p-text");t.replaceChildren();if(p.lead)paragraphs(t,p.lead,"lead");paragraphs(t,p.text);if(p.notes)paragraphs(t,p.notes,"notes");
 stage.replaceChildren();
 if(!about){show(p.media[0],p);
  if(p.media.length>1){const bar=document.createElement("div");bar.className="parts";
   p.media.forEach((m,k)=>{const x=document.createElement("button");x.type="button";x.textContent=m.label;x.setAttribute("aria-pressed",k===0);
    x.onclick=()=>{bar.querySelectorAll("button").forEach(y=>y.setAttribute("aria-pressed",y===x));show(m,p)};bar.append(x)});stage.append(bar)}}
 if(panel.hidden)from=document.activeElement;
 panel.hidden=false;$("scroll").scrollTop=0;panel.scrollTop=0;if(ok){label(-1);World.setBusy(true)}
 document.querySelector("header").inert=index.inert=true;
 panel.offsetWidth;panel.classList.add("open");$("scroll").focus({preventScroll:true})}
function close(){
 if(panel.hidden)return;
 panel.classList.remove("open");document.title="WOWUCD";stage.querySelectorAll("video").forEach(v=>v.pause());
 document.querySelector("header").inert=index.inert=false;if(ok)World.setBusy(false);
 timer=setTimeout(()=>{panel.hidden=true;stage.replaceChildren()},matchMedia("(prefers-reduced-motion: reduce)").matches?0:600);
 if(from&&from.focus)from.focus({preventScroll:true})}
const route=()=>{const id=decodeURIComponent(location.hash.slice(1));id?open(id):close()};
addEventListener("hashchange",route);
const home=()=>{history.pushState(null,"",location.pathname+location.search);close()};
$("close").onclick=e=>{e.preventDefault();home()};
panel.addEventListener("click",e=>{if(e.target===panel||e.target===stage)home()});
document.querySelector("h1 a").onclick=e=>{e.preventDefault();home()};
addEventListener("popstate",route);
addEventListener("keydown",e=>{if(e.key==="Escape"&&!panel.hidden)home()});
route();
})();
