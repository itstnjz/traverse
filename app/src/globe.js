// The Earth over the connect button. At rest it is a wide horizon that turns slowly. While connecting the view draws back
// and the planet spins; once connected it comes to rest on the location, a line of light flies there from where the person
// is, and the country lights up. One shader draws the planet, a second one the line and the dust around it.
import { Spring, calm } from "./spring.js";
import { isDark, now, sky as tones } from "./theme.js";
import NAMES from "./earth-names.json";
const QUAD = `#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;
const EARTH = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;out vec4 o;
uniform vec2 uC,uV;uniform float uR,uT,uLife,uMap,uDark,uSeek,uPush,uPin,uId,uErr;uniform vec4 uCam;uniform vec3 uTo,uFrom,uBack,uDeep,uRim,uPage,uGlow;
uniform sampler2D tDay,tMix,tCloud,tId;
const float PI=3.14159265;const vec3 L=vec3(.70,.46,.545);
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec4 tx(sampler2D t,vec2 u,vec2 dx,vec2 dy){return textureGrad(t,u,dx,dy);}
float land(vec2 u){vec2 s=vec2(2048.,1024.),q=u*s-.5,f=fract(q);ivec2 a=ivec2(floor(q));float r=0.;
 for(int i=0;i<4;i++){ivec2 d=ivec2(i&1,i>>1),c=a+d;c.x=(c.x+2048)&2047;c.y=clamp(c.y,0,1023);float v=abs(texelFetch(tId,c,0).r*255.-uId)<.5?1.:0.;r+=v*(d.x==1?f.x:1.-f.x)*(d.y==1?f.y:1.-f.y);}return r;}
float ring(float a,float t,float w){return smoothstep(w,0.,abs(a-t));}
void main(){
 vec2 f=gl_FragCoord.xy,p=(f-uC)/uR;float d=length(p),px=1./uR;
 vec2 q=f/uV;
 // the space behind
 vec3 c=mix(uPage,uBack,smoothstep(0.,1.,q.y)*.75+.1);
 c=mix(c,mix(uBack,uDeep,.6),.55*exp(-pow(length((p-vec2(.35,.5))*vec2(.55,.8)),2.)*.55));
 float side=clamp(dot(normalize(p+1e-5),normalize(L.xy))*.5+.5,0.,1.),lit=mix(.45,1.,uLife);
 float out1=exp(-max(d-1.,0.)*mix(9.,6.5,uLife)),out2=exp(-max(d-1.,0.)*2.1);
 float hal=(out1*(.12+.88*side*side)*.95+out2*(.05+.3*side*side))*lit;
 vec3 halo=mix(uGlow,uRim,out1*side*.75);
 c=mix(c,halo,clamp(hal*mix(.62,.95,uDark),0.,1.));
 // stars, only where it is night around the planet
 if(uDark>.5){vec2 g=f/uV.x*46.,i=floor(g);float s=h(i);if(s>.86){vec2 e=fract(g)-.5-(vec2(h(i+7.),h(i+3.))-.5)*.7;float tw=.55+.45*sin(uT*1.3+s*90.);c+=mix(uRim,vec3(1),.5)*exp(-dot(e,e)*1500.*(.3+h(i+1.)))*tw*.75*smoothstep(1.02,1.25,d)*smoothstep(.12,.5,q.y);}}
 float a=smoothstep(1.+px,1.-px,d);
 if(a>0.){
  float z=sqrt(max(0.,1.-min(d*d,1.)));vec3 n=vec3(p*min(1.,1./max(d,1e-4)*min(d,1.)),z);
  // the view turned back to where the planet's own north and meridian are
  vec3 m=vec3(n.x,n.y*uCam.w+n.z*uCam.z,-n.y*uCam.z+n.z*uCam.w);vec3 e=vec3(m.x*uCam.y+m.z*uCam.x,m.y,-m.x*uCam.x+m.z*uCam.y);
  vec2 u=vec2(atan(e.x,e.z)/(2.*PI)+.5,.5-asin(clamp(e.y,-1.,1.))/PI);
  vec2 dx=dFdx(u),dy=dFdy(u);if(abs(dx.x)>.5)dx.x-=sign(dx.x);if(abs(dy.x)>.5)dy.x-=sign(dy.x);dx=clamp(dx,-.02,.02);dy=clamp(dy,-.02,.02);
  vec3 M=tx(tMix,u,dx,dy).rgb;float sd=(M.r*255.-128.)/10.,ld=smoothstep(-.6,.6,sd);
  // hills: how the height changes around this spot bends the light
  float k=1./4096.;vec2 ex=vec2(k*1.6,0.),ey=vec2(0.,k*3.2);float hx=tx(tMix,u+ex,dx,dy).b-tx(tMix,u-ex,dx,dy).b,hy=tx(tMix,u+ey,dx,dy).b-tx(tMix,u-ey,dx,dy).b;
  float cl=max(.2,sqrt(1.-e.y*e.y));vec3 east=normalize(vec3(e.z,0.,-e.x)+1e-5),north=cross(e,east);vec3 b=e-(east*hx/cl-north*hy)*1.9*ld;
  vec3 mv=vec3(b.x*uCam.y-b.z*uCam.x,b.y,b.x*uCam.x+b.z*uCam.y);vec3 nb=normalize(vec3(mv.x,mv.y*uCam.w-mv.z*uCam.z,mv.y*uCam.z+mv.z*uCam.w));
  float raw=dot(n,L),sun=smoothstep(-.14,.84,raw),rel=clamp(dot(nb,L)-raw,-.5,.5);
  vec3 day=tx(tDay,u,dx,dy).rgb;day=pow(day,vec3(.92));float gy=dot(day,vec3(.3,.59,.11));day=mix(vec3(gy),day,.88)*vec3(.87,1.02,.92);day=mix(day,mix(uDeep,uRim,gy)*(gy*1.5),.12);
  vec3 sea=mix(mix(vec3(.012,.035,.075),uDeep*.42,.45),mix(uDeep,vec3(.16,.42,.7),.45),uDark<.5?.55:.0);
  vec3 s=mix(sea*(.55+.9*sun),day*mix(.075,1.34,sun)*(1.+rel*3.4),ld);
  float spec=pow(max(dot(reflect(-L,n),vec3(0,0,1)),0.),26.)*(1.-ld);s+=uRim*spec*.28;
  // shores
  float w=mix(.55,1.1,clamp(uR/900.,0.,1.));s+=uGlow*(exp(-abs(sd)*1.5/w)*.42+exp(-max(-sd,0.)*.42)*(1.-ld)*.13)*(.5+.5*sun);
  // cities at night
  float ng=M.g;float lights=pow(ng,1.15)*(1.-smoothstep(.12,.7,sun));s+=mix(uGlow,uRim,ng*.8)*lights*3.4;
  // thin clouds that drift, and their shadow
  vec2 cu=vec2(fract(u.x+uT*.0011),u.y);float cd=tx(tCloud,cu,dx,dy).r;cd=smoothstep(.12,.95,cd)*.5;s=mix(s,mix(vec3(.72,.8,.88),vec3(1),.5)*(.1+.95*sun),cd*(.25+.55*sun));
  s=mix(vec3(dot(s,vec3(.3,.55,.15)))*mix(vec3(1),uGlow*1.5+.2,.6),s,mix(.35,1.,uLife));s*=mix(uDark>.5?.8:.95,1.,uLife);
  // before the pictures have arrived
  s=mix(mix(uDeep*.5,uDeep,sun),s,uMap);
  // the country, the place and where the light came from
  float ct=uId>.5?land(u)*uPin:0.;s=mix(s,s*1.25+mix(uGlow,uRim,.35)*.34,ct);s+=uRim*smoothstep(.06,.5,ct)*smoothstep(.94,.5,ct)*.22*uPin;
  float at=acos(clamp(dot(e,uTo),-1.,1.)),R1=uR;float big=130./uR;
  if(uPin>.01){float ph=fract(uT*.32),p2=fract(uT*.32+.5);float r=ring(at,.02+ph*.34*big,.013*big)*(1.-ph)*(1.-ph)+ring(at,.02+p2*.34*big,.013*big)*(1.-p2)*(1.-p2);s+=uRim*r*.95*uPin;s=mix(s,uGlow,exp(-at*at/(.0065*big*big))*.65*uPin);}
  float af=acos(clamp(dot(e,uFrom),-1.,1.));s+=uGlow*exp(-af*af/(.0009*big*big))*uPin*.9;
  // air: a soft veil that turns into a bright edge on the side of the sun
  float fr=1.-z;float air=pow(fr,2.6),edge=pow(fr,7.);s=mix(s,mix(uGlow,uRim,side*.8),clamp(air*(.16+.95*side*side)*lit,0.,.96));s+=uRim*edge*side*side*.55*lit;
  float wv=fract(at*.9-uT*.7);s+=uGlow*uSeek*(.05+.10*smoothstep(.55,1.,sin(e.y*7.-uT*3.4))*(.3+.7*z));
  s=mix(s,mix(s,vec3(.75,.2,.26),.45),uErr);
  c=mix(c,s,a);
 }
 c+=(h(f+fract(uT))-.5)/160.;
 o=vec4(c,1.);}`;
const LINE_V = `#version 300 es
in vec2 a;uniform vec2 uC,uV;uniform float uR,uW,uH;uniform vec4 uCam;uniform vec3 uTo,uFrom;out float t,s,vis;
vec3 at(float k){float w=acos(clamp(dot(uFrom,uTo),-.9999,.9999)),S=sin(w);vec3 e=(sin((1.-k)*w)*uFrom+sin(k*w)*uTo)/S;e*=1.+uH*sin(3.14159265*k);
 vec3 m=vec3(e.x*uCam.y-e.z*uCam.x,e.y,e.x*uCam.x+e.z*uCam.y);return vec3(m.x,m.y*uCam.w-m.z*uCam.z,m.y*uCam.z+m.z*uCam.w);}
void main(){t=a.x;s=a.y;vec3 p=at(t),q=at(min(1.,t+.01)),r=at(max(0.,t-.01));vec2 d=q.xy-r.xy;d=length(d)>1e-5?normalize(d):vec2(1,0);
 float l=length(p.xy);vis=p.z>0.?1.:smoothstep(1.,1.03,l);vec2 x=uC+p.xy*uR+vec2(-d.y,d.x)*s*uW;gl_Position=vec4(x/uV*2.-1.,0.,1.);}`;
const LINE_F = `#version 300 es
precision highp float;in float t,s,vis;out vec4 o;uniform float uHead,uT,uA,uDark;uniform vec3 uGlow,uRim,uDeep;
void main(){float k=abs(s),core=smoothstep(.2,.07,k),soft=exp(-k*k*9.)*(1.-k*k);float on=smoothstep(uHead,uHead-.012,t);
 float head=exp(-pow((t-uHead)*34.,2.))*step(uHead,.999),tail=smoothstep(uHead-.4,uHead,t);float f=fract(t*1.0-uT*.42),run=pow(f,14.)*smoothstep(1.,.985,f)*step(.999,uHead);
 float ends=smoothstep(0.,.05,t);float b=on*ends*(.42+.58*tail*step(uHead,.999)+run*1.2)+head;
 vec3 c=uDark>.5?mix(uGlow,mix(uRim,vec3(1),.35),clamp(core*.8+run+head,0.,1.)):mix(uDeep*.62,vec3(1),clamp(core*1.1+run*.5+head,0.,1.));float A=(core*.95+soft*.42)*min(b,1.5)*vis*uA;A=clamp(A,0.,1.);o=vec4(c*A,A*mix(1.,.55,uDark));}`;
const DUST_V = `#version 300 es
in vec4 a;uniform vec2 uC,uV;uniform float uR,uT,uK;uniform vec4 uCam;out float v;
void main(){float g=a.x+uT*a.w*.05;vec3 e=vec3(cos(g)*cos(a.y),sin(a.y),sin(g)*cos(a.y))*a.z;vec3 m=vec3(e.x*uCam.y-e.z*uCam.x,e.y,e.x*uCam.x+e.z*uCam.y),p=vec3(m.x,m.y*uCam.w-m.z*uCam.z,m.y*uCam.z+m.z*uCam.w);
 v=(p.z>0.||length(p.xy)>1.02?1.:0.)*(.35+.65*sin(uT*.8+a.x*9.)*sin(uT*.8+a.x*9.));gl_Position=vec4((uC+p.xy*uR)/uV*2.-1.,0.,1.);gl_PointSize=uK*(1.6+a.w*1.7);}`;
const DUST_F = `#version 300 es
precision highp float;in float v;out vec4 o;uniform vec3 uRim;uniform float uA;void main(){vec2 p=gl_PointCoord*2.-1.;float A=exp(-dot(p,p)*3.6)*v*uA;o=vec4(uRim*A,A*.4);}`;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
//               behind     deep       rim        page
const COLORS = {
  light: { off: ["#cfe0f2", "#8fb2d6", "#f6fafd", "#f7fafd"], on: ["#9fd0ff", "#3f93e6", "#e2fbff", "#eaf5ff"], error: ["#ffd3d6", "#e58d98", "#fff0ee", "#fdf6f6"] },
  dark: { off: ["#0b1322", "#17305c", "#6fa6da", "#080d18"], on: ["#071a3d", "#1458c4", "#7fe6ff", "#080d18"], error: ["#2a0f1b", "#6a2036", "#f2808c", "#0d0a14"] },
};
const RAD = Math.PI / 180, dir = (p) => { const a = p.lat * RAD, o = p.lon * RAD; return [Math.sin(o) * Math.cos(a), Math.sin(a), Math.cos(o) * Math.cos(a)]; };
const image = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => (typeof createImageBitmap === "function" ? createImageBitmap(i, { colorSpaceConversion: "none", premultiplyAlpha: "none" }).then(ok, () => ok(i)) : ok(i)); i.onerror = no; i.src = src; });

export function startGlobe(canvas, onPin = () => {}) {
  let state = "off"; const pick = (s) => { const k = s === "on" || s === "connecting" ? "on" : s, p = tones(); return (p ? p[k] : COLORS[isDark() ? "dark" : "light"][k]).map(hex).flat().concat(hex(s === "error" ? "#f2808c" : isDark() ? now.accent : now.mid || now.accent)); };
  const gl = !globalThis.oldEngine && canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) { // no graphics acceleration: a quiet planet, standing still
    let at = "50% 100%"; const css = (c, i) => `rgb(${c.slice(i * 3, i * 3 + 3).map((x) => Math.round(x * 255))})`, draw = () => { const c = pick(state); canvas.style.background = `radial-gradient(circle at ${at}, ${css(c, 1)} 0, ${css(c, 4)} 200px, ${css(c, 2)} 208px, ${css(c, 0)} 214px, ${css(c, 0)} 330px, ${css(c, 3)} 560px)`; };
    draw(); const mo = new MutationObserver(draw); mo.observe(document.documentElement, { attributeFilter: ["data-theme", "style"] });
    return { place(x, y) { at = `${x}px ${y}px`; draw(); }, set(x) { state = x; draw(); }, aim() {}, show() {}, stop() { mo.disconnect(); } };
  }
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); } gl.linkProgram(p); const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a] = gl.getUniformLocation(p, a); } return { p, u }; };
  const mesh = (pr, name, data, n) => { const v = gl.createVertexArray(), b = gl.createBuffer(), l = gl.getAttribLocation(pr.p, name); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); return v; };
  let earth, line, dust, vE, vL, vD, tex; const N = 110, DUST = 46;
  const build = () => {
    earth = prog(QUAD, EARTH); line = prog(LINE_V, LINE_F); dust = prog(DUST_V, DUST_F);
    vE = mesh(earth, "p", [-1, -1, 3, -1, -1, 3], 2); vL = mesh(line, "a", Array.from({ length: N + 1 }, (_, i) => [i / N, -1, i / N, 1]).flat(), 2);
    let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647; vD = mesh(dust, "a", Array.from({ length: DUST }, () => [rnd() * 6.283, Math.asin(rnd() * 1.8 - 0.9), 1.03 + rnd() * rnd() * 0.5, 0.25 + rnd()]).flat(), 4);
    tex = Array.from({ length: 4 }, (_, i) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); return t; });
    gl.useProgram(earth.p); ["tDay", "tMix", "tCloud", "tId"].forEach((n, i) => gl.uniform1i(earth.u[n], i)); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  const dress = async () => {
    const s = gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096 || (navigator.deviceMemory || 8) < 8 ? "2" : ""; // half the size, a quarter of the memory
    const l = await Promise.all([image(`earth/earth-a${s}.jpg`), image(`earth/earth-b${s}.jpg`), image("earth/earth-c.jpg"), image("earth/earth-d.png")]); if (dead) return;
    // One picture per frame, so the first moments of the app stay smooth.
    for (let i = 0; i < 4; i++) {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const one = i > 1; gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R8 : gl.RGB8, one ? gl.RED : gl.RGB, gl.UNSIGNED_BYTE, l[i]);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (i < 3) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const x = gl.getExtension("EXT_texture_filter_anisotropic"); if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4); } else { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); }
      l[i].close?.(); await new Promise((r) => requestAnimationFrame(r)); if (dead) return;
    }
    map.to = 1; canvas.dataset.map = "ready"; wake();
  };
  const life = new Spring(0, 2.6), seek = new Spring(0, 4), push = new Spring(0, 3), err = new Spring(0, 5), map = new Spring(0, 3.2), pin = new Spring(0, 5), zoom = new Spring(0, 2.1), lat = new Spring(18, 2), turn = new Spring(5, 1.5), col = pick("off").map((x) => new Spring(x, 5));
  const all = [life, seek, push, err, map, pin, zoom, lat, ...col];
  let lon = 40, land = null, head = 0, t = 0, last = 0, raf = 0, dead = false, box = { x: 0, y: 0, r: 70 }, scale = 1, slow = 0, fine = 0, again = false, shown = true, to = null, from = null, id = 0, skip = false, since = 0;
  const size = () => { const dpr = Math.min(devicePixelRatio || 1, 2) * scale; canvas.width = Math.max(1, canvas.clientWidth * dpr); canvas.height = Math.max(1, canvas.clientHeight * dpr); };
  const ro = new ResizeObserver(() => { size(); wake(); }); ro.observe(canvas);
  /** From spinning to standing over a place: one smooth curve that begins with the speed the planet already has. */
  const landOn = (p) => { const lift = 19; lat.to = Math.max(-62, Math.min(62, p.lat - lift)); let d = ((((p.lon - lon) % 360) + 360) % 360), v = turn.x; d = v < -1 ? d - 360 : d; if (v <= 9 && Math.abs(d) > 180) d -= 360 * Math.sign(d); else if (v > 9 && d < 70) d += 360; if (calm()) { lon += d; land = null; lat.x = lat.to; return; } const T = Math.min(3.4, 1.5 + Math.abs(d) / 150); land = { a: lon, d, v, T, k: 0 }; };
  const frame = (ts) => {
    raf = 0; if (dead) return; const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016), idle = !land && all.every((s) => Math.abs(s.x - s.to) < 0.004) && (head === 0 || head >= 1);
    // Standing still needs half the pictures: the drift is slow, and the battery lasts longer.
    if (idle && !skip && ts - since < 25) { skip = true; raf = requestAnimationFrame(frame); return; } skip = false; since = ts; last = ts;
    // A device that cannot keep up gets a coarser picture. One that was only busy for a moment gets the fine one back, once.
    if (map.x > 0.5 && !idle) { if (dt > 0.026) { slow++; fine = 0; } else { slow = Math.max(0, slow - 0.25); fine++; } if (slow > 34 && scale > 0.55) { scale = Math.max(0.55, scale * 0.8); slow = fine = 0; size(); } else if (fine > 300 && scale < 1 && !again) { again = true; scale = 1; fine = 0; size(); } }
    const move = !calm(); t += move ? dt : 0; const k = canvas.width / (canvas.clientWidth || 1), W = canvas.width, H = canvas.height, c = col.map((s) => s.step(dt)); for (const s of [life, seek, push, err, map, pin, zoom, lat, turn]) s.step(dt);
    if (land) { land.k = Math.min(1, land.k + dt / land.T); const u = land.k, u2 = u * u, u3 = u2 * u, m = land.v * land.T; /* quintic: given speed in, none out */ lon = land.a + m * (u - 6 * u3 + 8 * u2 * u2 - 3 * u2 * u3) + land.d * (10 * u3 - 15 * u2 * u2 + 6 * u2 * u3); if (u >= 1) { land = null; turn.x = turn.v = 0; turn.to = 0; rest = { lon, t }; } }
    else if (state === "on" && to) { if (move) lon = rest.lon + Math.sin((t - rest.t) * 0.22) * 4.5 * Math.min(1, (t - rest.t) / 4); } else if (move) lon += turn.x * dt;
    if (map.x > 0.97 && canvas.dataset.map === "ready") canvas.dataset.map = "shown";
    // The horizon at rest, the whole planet when connected.
    const top = 64, room = box.y - box.r - top, R1 = Math.min(canvas.clientWidth * 0.425, room * 0.78, 230), z = zoom.x, R0 = R1 * 2.15, R = (R0 + (R1 - R0) * z) * k, y1 = top + 10 + R1, y0 = top + room * 0.36 + R0, cy = H - (y0 + (y1 - y0) * z) * k, cx = box.x * k;
    const o = lon * RAD, a = lat.x * RAD, cam = [Math.sin(o), Math.cos(o), Math.sin(a), Math.cos(a)], dark = isDark() ? 1 : 0, T = to ? dir(to) : [0, 0, 1], F = from ? dir(from) : T;
    const cut = Math.max(0, H - (box.y + box.r * 0.75) * k); gl.viewport(0, 0, W, H); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, cut, W, H - cut);
    const vec = (p, n, i) => p.u[n] && gl.uniform3f(p.u[n], c[i * 3], c[i * 3 + 1], c[i * 3 + 2]), one = (p, o) => { for (const n in o) if (p.u[n]) gl.uniform1f(p.u[n], o[n]); }, base = (p) => { gl.useProgram(p.p); gl.uniform2f(p.u.uC, cx, cy); gl.uniform2f(p.u.uV, W, H); gl.uniform4f(p.u.uCam, ...cam); if (p.u.uTo) gl.uniform3f(p.u.uTo, ...T); if (p.u.uFrom) gl.uniform3f(p.u.uFrom, ...F); ["uBack", "uDeep", "uRim", "uPage", "uGlow"].forEach((n, i) => vec(p, n, i)); one(p, { uR: R, uT: t, uDark: dark }); };
    base(earth); one(earth, { uLife: life.x, uMap: map.x, uSeek: seek.x, uPush: push.x, uPin: pin.x, uId: to ? id : 0, uErr: err.x }); gl.bindVertexArray(vE); gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.BLEND);
    base(dust); one(dust, { uK: k * 1.5, uA: (0.25 + 0.55 * life.x) * (dark ? 1 : 0.7) }); gl.bindVertexArray(vD); gl.drawArrays(gl.POINTS, 0, DUST);
    const far = to && from ? Math.acos(Math.max(-1, Math.min(1, F[0] * T[0] + F[1] * T[1] + F[2] * T[2]))) : 0;
    if (state === "on" && to && (!land || land.k > 0.42)) { if (head < 1) head = Math.min(1, head + dt / (0.75 + far * 0.5)); if (head > 0.86 || !far) pin.to = 1; }
    if (far > 0.03 && head > 0) { base(line); const e = 1 - Math.pow(1 - head, 2.4); one(line, { uHead: head >= 1 ? 1.02 : e, uH: Math.min(0.55, 0.14 + far * 0.24), uW: 9.5 * k, uA: Math.min(1, life.x * 1.4) }); gl.bindVertexArray(vL); gl.drawArrays(gl.TRIANGLE_STRIP, 0, (N + 1) * 2); }
    if (to && pin.x > 0.004) { const mx = T[0] * cam[1] - T[2] * cam[0], mz = T[0] * cam[0] + T[2] * cam[1], y = T[1] * cam[3] - mz * cam[2], zz = T[1] * cam[2] + mz * cam[3]; onPin((cx + mx * R) / k, (H - cy - y * R) / k, zz > 0.05 ? pin.x : 0); } else onPin(0, 0, 0);
    const still = state !== "on" && state !== "connecting" ? !move || (Math.abs(turn.x) < 0.02 && idle) : !move && idle; if (!still) wake(); else last = 0;
  };
  let rest = { lon: 0, t: 0 };
  const wake = () => { if (!raf && !dead && shown && !document.hidden) raf = requestAnimationFrame(frame); }, tint = () => { pick(state).forEach((x, i) => (col[i].to = x)); wake(); };
  const mo = new MutationObserver(tint); mo.observe(document.documentElement, { attributeFilter: ["data-theme", "style"] });
  const vis = () => { last = 0; wake(); }, lost = (e) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; shown = false; }, back = () => { build(); map.x = map.to = 0; shown = true; dress().catch(() => {}); wake(); };
  document.addEventListener("visibilitychange", vis); canvas.addEventListener("webglcontextlost", lost); canvas.addEventListener("webglcontextrestored", back);
  build(); size(); dress().catch((e) => { canvas.dataset.map = String(e?.message || e?.type || e); }); wake();
  return {
    place(x, y, r) { box = { x, y, r }; wake(); },
    set(s, energy = 0) {
      push.to = energy; if (s === state) return wake(); const was = state; state = s; const on = s === "on", go = s === "connecting";
      life.to = on ? 1 : go ? 0.75 : 0; zoom.to = on || go ? 1 : 0; seek.to = go ? 1 : 0; err.to = s === "error" ? 1 : 0; pin.to = 0; if (!on) { land = null; head = 0; }
      turn.w = go ? 1.6 : 1.2; turn.to = go ? 95 : 5; if (!on && was === "on") turn.x = turn.v = 0; if (!on) lat.to = go ? 12 : 18; else if (to) { head = 0; landOn(to); } tint();
    },
    /** Where the connection goes and where it starts: { lat, lon, c }. A new place while connected turns the planet again. */
    aim(a, b) { const same = a && to && a.lat === to.lat && a.lon === to.lon; from = b && a && b.c !== a.c ? b : null; if (same) return wake(); if (!a) { if (state !== "on") to = null; return wake(); } to = a; id = NAMES.indexOf(a.c) + 1; if (state === "on") { pin.x = pin.v = 0; pin.to = 0; head = 0; landOn(a); } wake(); },
    show(v) { shown = v; last = 0; if (v) wake(); }, _t: () => ({ lon, lat: lat.x, head, land: !!land, pin: pin.x, zoom: zoom.x }),
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); document.removeEventListener("visibilitychange", vis); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
