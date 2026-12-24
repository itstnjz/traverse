// The planet over the connect button: half of it, rising from behind the panel. It is made of thousands of fine points of
// light on glass, and the far side shines through. At rest it turns slowly; while connecting, waves of light run over it;
// once connected it comes to rest on the location, a line of light flies there, and the country lights up.
import { Spring, calm } from "./spring.js";
import { isDark, now, sky as tones } from "./theme.js";
import NAMES from "./earth-names.json";
const QUAD = `#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;
const EARTH = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;out vec4 o;
uniform vec2 uC,uV;uniform float uR,uT,uLife,uMap,uDark,uSeek,uPush,uPin,uId,uErr,uK;uniform vec4 uCam;uniform vec3 uTo,uFrom,uBack,uDeep,uRim,uPage,uGlow;uniform sampler2D tId;
const float PI=3.14159265,S=.0247;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec3 back(vec3 n){vec3 m=vec3(n.x,n.y*uCam.w+n.z*uCam.z,-n.y*uCam.z+n.z*uCam.w);return vec3(m.x*uCam.y+m.z*uCam.x,m.y,-m.x*uCam.x+m.z*uCam.y);}
// The nearest point of the pattern: rows of equal height, each with as many points as fit around it.
// Gives how much light the point sends here (x), and how much of that is the chosen country (y).
vec2 dots(vec3 e,float soft,float big){
 float row=floor(asin(clamp(e.y,-1.,1.))/S),la=(row+.5)*S,n=max(1.,floor(2.*PI*cos(la)/S)),sh=.5*mod(row,2.),lo=atan(e.x,e.z)/(2.*PI)+.5;
 float col=floor(lo*n+sh),c=(col+.5-sh)/n,a=(c-.5)*2.*PI;vec3 q=vec3(sin(a)*cos(la),sin(la),cos(a)*cos(la));
 float id=floor(texelFetch(tId,ivec2(int(fract(c)*2048.)&2047,int(clamp((.5-la/PI)*1024.,0.,1023.))),0).r*255.+.5);
 if(id<.5)return vec2(0.);
 float me=uId>.5&&abs(id-uId)<.5?uPin:0.;
 // waves: from the place outwards when connected, over the whole planet while searching
 float w=0.;if(uPin>.01){float at=acos(clamp(dot(q,uTo),-1.,1.)),f=fract(uT*.21)*2.1;w=exp(-pow((at-f)*9.,2.))*(1.-f/2.1)*uPin;}
 float s2=fract(q.y*.55-uT*.42);w+=uSeek*pow(s2,7.)*1.25;
 float tw=.5+.5*sin(uT*(.5+h(vec2(col,row))*1.6)+h(vec2(row,col))*6.28);
 float r=S*(.265+.05*me+.13*min(w,1.))*big,d=length(e-q);
 return vec2(smoothstep(r+soft,r-soft,d)*(.60+.22*tw+w*1.2+me*.7),me);
}
void main(){
 vec2 f=gl_FragCoord.xy,p=(f-uC)/uR,q=f/uV;float d=length(p),px=1./uR,ang=p.x/max(d,1e-3);
 // the space behind: two soft lights that drift
 vec2 g=(f-uC)/uV.x;float t1=uT*.07;
 vec3 c=mix(uPage,uBack,uDark>.5?.42+.3*uLife:.62+.3*uLife);
 float b1=exp(-dot(g-vec2(-.42+.08*sin(t1),.72),g-vec2(-.42+.08*sin(t1),.72))*5.),b2=exp(-dot(g-vec2(.46,.44+.08*cos(t1*1.3)),g-vec2(.46,.44+.08*cos(t1*1.3)))*4.2);
 c=mix(c,uDark>.5?uDeep:uGlow,(b1*.30+b2*.42)*(uDark>.5?1.:.42)*(.35+.65*uLife));
 // the air: a tight bright line and a wide breath around it
 float o1=max(d-1.,0.),brt=.55+.45*smoothstep(-.9,.75,ang);float breath=.92+.08*sin(uT*.8);
 float air=exp(-o1*30.)*.62+exp(-o1*8.5)*.36+exp(-o1*3.)*.16;air*=brt*breath*(.42+.58*uLife+.25*uPush);
 c=mix(c,mix(uGlow,uRim,exp(-o1*22.)*.7),clamp(air*(uDark>.5?1.:.85),0.,1.));
 if(uDark>.5&&d>1.02){vec2 z=f/uV.x*38.,i=floor(z);float s=h(i);if(s>.9){vec2 e=fract(z)-.5-(vec2(h(i+7.),h(i+3.))-.5)*.7;c+=vec3(.8,.9,1.)*exp(-dot(e,e)*2200.*(.4+h(i+1.)))*(.45+.45*sin(uT*1.1+s*90.))*.55*smoothstep(1.02,1.3,d);}}
 float a=smoothstep(1.+px,1.-px,d);
 if(a>0.){
  float z=sqrt(max(0.,1.-min(d*d,.99999)));vec3 n=vec3(p,z);float up=clamp(p.y,0.,1.),fr=1.-z;
  // glass: deep in the middle, with the light of the rim running inwards
  vec3 s=uDark>.5?mix(mix(uPage*.72,uDeep*.30,.30+.35*up*uLife),uDeep*.62,pow(fr,1.7)*.75*uLife+.12*pow(fr,1.7)):mix(mix(vec3(1.),uBack,.10),mix(uGlow,uBack,.35),pow(fr,2.2)*.85);
  float sheen=exp(-pow(length(p-vec2(-.34+.05*sin(uT*.2),.70))*2.1,2.));s+=(uDark>.5?uGlow*.12:vec3(.10))*sheen*(.4+.6*uLife);
  // the far side
  float soft=min(.9*px/max(z,.16),S*.24);vec2 k=dots(back(vec3(p,-z)),soft*1.5,1.);
  vec3 far=uDark>.5?uGlow:mix(uGlow,uBack,.3);s=mix(s,far,k.x*uMap*(uDark>.5?.17:.20)*smoothstep(0.,.35,z)*(.5+.5*uLife));
  // this side
  k=dots(back(n),soft,1.);float li=(.50+.50*smoothstep(-.55,.75,dot(n,vec3(.42,.72,.55))))*smoothstep(.02,.30,z);
  vec3 ink=uDark>.5?mix(uGlow,uRim,.30+.35*up):mix(uDeep*.82,uGlow,.22);ink=mix(ink,uDark>.5?mix(uRim,vec3(1.),.55):uDeep*.45,k.y);
  vec3 dim=uDark>.5?mix(uGlow,vec3(.62,.72,.86),.55)*.80:mix(uDeep,vec3(.45,.53,.64),.62);ink=mix(dim,ink,uLife);
  s=mix(s,ink,clamp(k.x*li*uMap,0.,1.)*(uDark>.5?.94:.92));if(uDark>.5)s+=ink*max(k.x*li-.85,0.)*.55*uMap;
  // the place
  float at=acos(clamp(dot(back(n),uTo),-1.,1.)),u=uK/uR;
  if(uPin>.01){vec3 hot=uDark>.5?uRim:uDeep;s+=(uDark>.5?uGlow:-(1.-uGlow)*.5)*exp(-at*at/(3200.*u*u))*.34*uPin;
   for(int i=0;i<2;i++){float v=fract(uT*.36+float(i)*.5);s=mix(s,hot,smoothstep(1.6*u,0.,abs(at-(7.+34.*v)*u))*(1.-v)*(1.-v)*.85*uPin);}
   s=mix(s,hot,smoothstep(8.5*u,7.*u,at)*.35*uPin);s=mix(s,uDark>.5?vec3(1.):uDeep,smoothstep(4.6*u,3.4*u,at)*uPin);}
  float af=acos(clamp(dot(back(n),uFrom),-1.,1.));s=mix(s,uDark>.5?uRim:uDeep,smoothstep(3.6*u,2.4*u,af)*uPin*.9);
  // the rim
  float e1=pow(fr,3.4),e2=smoothstep(.72,1.,fr);s=mix(s,uDark>.5?mix(uGlow,uRim,e2):mix(uGlow,vec3(1.),e2*.55),clamp((e1*.62+e2*.55)*brt*(.32+.68*uLife+.2*uPush),0.,.96));
  s=mix(s,mix(s,vec3(.85,.25,.32),.35),uErr);c=mix(c,s,a);
 }
 c+=(h(f+fract(uT))-.5)/170.;o=vec4(c,1.);}`;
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
 vec3 c=uDark>.5?mix(uGlow,mix(uRim,vec3(1),.35),clamp(core*.8+run+head,0.,1.)):mix(mix(uDeep,uGlow,.3),uDeep*.55,clamp(core+run+head,0.,1.));float A=(core*.95+soft*.42)*min(b,1.5)*vis*uA;A=clamp(A,0.,1.);o=vec4(c*A,A*mix(1.,.55,uDark));}`;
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
    tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
     gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  const dress = async () => {
    const m = await image("earth/countries.png"); if (dead) return; // every country in its own shade of grey
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, m); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); m.close?.();
    map.to = 1; canvas.dataset.map = "ready"; wake();
  };
  const life = new Spring(0, 2.6), seek = new Spring(0, 4), push = new Spring(0, 3), err = new Spring(0, 5), map = new Spring(0, 3.2), pin = new Spring(0, 5), zoom = new Spring(0, 2.1), lat = new Spring(4, 2), turn = new Spring(5, 1.5), col = pick("off").map((x) => new Spring(x, 5));
  const all = [life, seek, push, err, map, pin, zoom, lat, ...col];
  let lon = 40, land = null, head = 0, t = 0, last = 0, raf = 0, dead = false, box = { x: 0, y: 0, r: 70 }, scale = 1, slow = 0, fine = 0, again = false, shown = true, to = null, from = null, id = 0, skip = false, since = 0;
  const size = () => { const dpr = Math.min(devicePixelRatio || 1, 2) * scale; canvas.width = Math.max(1, canvas.clientWidth * dpr); canvas.height = Math.max(1, canvas.clientHeight * dpr); };
  const ro = new ResizeObserver(() => { size(); wake(); }); ro.observe(canvas);
  /** From spinning to standing over a place: one smooth curve that begins with the speed the planet already has. */
  const landOn = (p) => { const lift = 36; lat.to = Math.max(-74, Math.min(62, p.lat - lift)); /* so that the place stands in the upper half */ let d = ((((p.lon - lon) % 360) + 360) % 360), v = turn.x; d = v < -1 ? d - 360 : d; if (v <= 9 && Math.abs(d) > 180) d -= 360 * Math.sign(d); else if (v > 9 && d < 70) d += 360; if (calm()) { lon += d; land = null; lat.x = lat.to; return; } const T = Math.min(3.4, 1.5 + Math.abs(d) / 150); land = { a: lon, d, v, T, k: 0 }; };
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
    // Half of the planet over the edge of the panel. Connected, it rises a little.
    const top = 64, room = box.y - top, R1 = Math.min(canvas.clientWidth * 0.6, room - 34, 300), z = zoom.x, R = R1 * (1.06 - 0.06 * z) * k, cy = H - (box.y + R1 * 0.13 * (1 - z)) * k, cx = box.x * k;
    const o = lon * RAD, a = lat.x * RAD, cam = [Math.sin(o), Math.cos(o), Math.sin(a), Math.cos(a)], dark = isDark() ? 1 : 0, T = to ? dir(to) : [0, 0, 1], F = from ? dir(from) : T;
    const cut = Math.max(0, H - (box.y + box.r * 0.75) * k); gl.viewport(0, 0, W, H); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, cut, W, H - cut);
    const vec = (p, n, i) => p.u[n] && gl.uniform3f(p.u[n], c[i * 3], c[i * 3 + 1], c[i * 3 + 2]), one = (p, o) => { for (const n in o) if (p.u[n]) gl.uniform1f(p.u[n], o[n]); }, base = (p) => { gl.useProgram(p.p); gl.uniform2f(p.u.uC, cx, cy); gl.uniform2f(p.u.uV, W, H); gl.uniform4f(p.u.uCam, ...cam); if (p.u.uTo) gl.uniform3f(p.u.uTo, ...T); if (p.u.uFrom) gl.uniform3f(p.u.uFrom, ...F); ["uBack", "uDeep", "uRim", "uPage", "uGlow"].forEach((n, i) => vec(p, n, i)); one(p, { uR: R, uT: t, uDark: dark }); };
    base(earth); one(earth, { uLife: life.x, uMap: map.x, uSeek: seek.x, uPush: push.x, uPin: pin.x, uId: to ? id : 0, uErr: err.x, uK: k }); gl.bindVertexArray(vE); gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.BLEND);
    base(dust); one(dust, { uK: k * 1.5, uA: (0.15 + 0.45 * life.x) * (dark ? 1 : 0.6) }); gl.bindVertexArray(vD); gl.drawArrays(gl.POINTS, 0, DUST);
    const far = to && from ? Math.acos(Math.max(-1, Math.min(1, F[0] * T[0] + F[1] * T[1] + F[2] * T[2]))) : 0;
    if (state === "on" && to && (!land || land.k > 0.42)) { if (head < 1) head = Math.min(1, head + dt / (0.75 + far * 0.5)); if (head > 0.86 || !far) pin.to = 1; }
    if (far > 0.03 && head > 0) { base(line); const e = 1 - Math.pow(1 - head, 2.4); one(line, { uHead: head >= 1 ? 1.02 : e, uH: Math.min(0.42, 0.12 + far * 0.18), uW: 7.5 * k, uA: Math.min(1, life.x * 1.4) }); gl.bindVertexArray(vL); gl.drawArrays(gl.TRIANGLE_STRIP, 0, (N + 1) * 2); }
    if (to && pin.x > 0.004) { const mx = T[0] * cam[1] - T[2] * cam[0], mz = T[0] * cam[0] + T[2] * cam[1], y = T[1] * cam[3] - mz * cam[2], zz = T[1] * cam[2] + mz * cam[3]; onPin((cx + mx * R) / k, (H - cy - y * R) / k, zz > 0.05 ? pin.x : 0); } else onPin(0, 0, 0);
    const still = idle && (!move || (state !== "on" && state !== "connecting" && Math.abs(turn.x) < 0.02)); if (!still) wake(); else last = 0;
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
      turn.w = go ? 1.6 : 1.2; turn.to = go ? 80 : 6; if (!on && was === "on") turn.x = turn.v = 0; if (!on) lat.to = go ? 0 : 4; else if (to) { head = 0; landOn(to); } tint();
    },
    /** Where the connection goes and where it starts: { lat, lon, c }. A new place while connected turns the planet again. */
    aim(a, b) { const same = a && to && a.lat === to.lat && a.lon === to.lon; from = b && a && b.c !== a.c ? b : null; if (same) return wake(); if (!a) { if (state !== "on") to = null; return wake(); } to = a; id = NAMES.indexOf(a.c) + 1; if (state === "on") { pin.x = pin.v = 0; pin.to = 0; head = 0; landOn(a); } wake(); },
    show(v) { shown = v; last = 0; if (v) wake(); }, _t: () => ({ lon, lat: lat.x, head, land: !!land, pin: pin.x, zoom: zoom.x }),
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); document.removeEventListener("visibilitychange", vis); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
