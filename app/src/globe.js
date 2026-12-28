// The planet over the connect button: half of it, rising from behind the panel. It is drawn like a picture cut from paper:
// flat water and land with a dry brush over them, soft clouds, small stones in the space around. While connecting it spins
// and a paper plane circles it; once connected it comes to rest on the location, the plane flies there and a pin drops.
// Flat colors are also quick to draw: the stones and the spray are painted once, and only the planet itself moves.
import { Spring, calm } from "./spring.js";
import { isDark, now } from "./theme.js";
import { ok, lch } from "./palettes.js";
import NAMES from "./earth-names.json";
const EARTH_V = `#version 300 es
in vec2 a;uniform vec2 uC,uV;uniform float uR;out vec2 p;void main(){p=a*1.025;gl_Position=vec4((uC+p*uR)/uV*2.-1.,0.,1.);}`;
const EARTH = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;in vec2 p;out vec4 o;
uniform float uR,uPin,uId,uK,uT,uRoll,uMap;uniform vec4 uCam;uniform vec3 uTo,uWater,uWater2,uLand,uLand2,uPop;uniform sampler2D tLand,tId,tGrain;
const float PI=3.14159265;
float same(ivec2 q){return abs(texelFetch(tId,ivec2(q.x&2047,clamp(q.y,0,1023)),0).r*255.-uId)<.5?1.:0.;}
void main(){
 float d=length(p),px=1./uR,cut=1.,in1=1.;
 if(d>.94){float a=atan(p.y,p.x);cut=1.+(.0045*sin(a*9.+uRoll)+.0035*sin(a*17.-uRoll*1.6+1.)+.002*sin(a*31.+uRoll*.7+2.))*smoothstep(.94,.98,d);d/=cut;in1=smoothstep(1.+px*.7,1.-px*.9,d);} // cut out by hand
 if(in1<=0.)discard;
 vec2 s=p/cut;float z=sqrt(max(.0004,1.-dot(s,s)));vec3 n=vec3(s,z),m=vec3(n.x,n.y*uCam.w+n.z*uCam.z,-n.y*uCam.z+n.z*uCam.w),e=vec3(m.x*uCam.y+m.z*uCam.x,m.y,-m.x*uCam.x+m.z*uCam.y);
 vec2 uv=vec2(atan(e.x,e.z)/(2.*PI)+.5,.5-asin(clamp(e.y,-1.,1.))/PI);
 vec2 g=textureLod(tLand,uv,0.).rg;float v=(g.x*255.-128.)/8.,w=clamp(326./(uR*max(z,.12)),.35,4.),land=smoothstep(-.75*w,.75*w,v)*uMap;
 vec3 flat1=uLand;float at=uPin>.002?acos(clamp(dot(e,uTo),-1.,1.)):9.;
 if(uPin>.002&&uId>.5&&at<1.1){vec2 q=uv*vec2(2048.,1024.)-.5;ivec2 i=ivec2(floor(q));vec2 f=fract(q);float h=mix(mix(same(i),same(i+ivec2(1,0)),f.x),mix(same(i+ivec2(0,1)),same(i+ivec2(1,1)),f.x),f.y);flat1=mix(flat1,uPop,smoothstep(.3,.7,h)*smoothstep(uPin*1.3,uPin*1.3-.06,at));}
 vec3 c=mix(uWater,flat1,land),c2=mix(uWater2,flat1*uLand2/max(uLand,vec3(.02)),land);
 c=mix(c,c2,g.y*.85);                                                             // the dry brush
 float sh=smoothstep(.62,-.35,dot(n,vec3(-.38,.62,.55))),gr=textureLod(tGrain,gl_FragCoord.xy/512.,0.).r; // shade, sprayed on
 c=mix(c,c2*.93,smoothstep(0.,.30,sh*1.25-gr)*.9);c+=(gr-.5)*.035;
 if(uPin>.5){float u=uK/uR;for(int i=0;i<2;i++){float r=fract(uT*.42+float(i)*.5);c=mix(c,vec3(1.),smoothstep(1.7*u,.7*u,abs(at-(6.+30.*r)*u))*(1.-r)*.9*(uPin*2.-1.));}}
 o=vec4(clamp(c,0.,1.)*in1,in1);}`;
const CARD_V = `#version 300 es
in vec2 a;uniform vec2 uC,uV,uS,uRot,uOff;uniform float uCell;out vec2 q;void main(){q=vec2((a.x*.5+.5+uCell)/5.,.5-a.y*.5);vec2 x=(a+uOff)*uS;x=vec2(x.x*uRot.x-x.y*uRot.y,x.x*uRot.y+x.y*uRot.x);gl_Position=vec4((uC+x)/uV*2.-1.,0.,1.);}`;
const CARD = `#version 300 es
precision mediump float;in vec2 q;out vec4 o;uniform sampler2D tCard;uniform vec4 uInk;void main(){vec4 t=texture(tCard,q);float a=t.a*abs(uInk.a);o=vec4((uInk.a<0.?uInk.rgb:mix(uInk.rgb,vec3(1.),t.r))*a,a);}`;
// A dashed line through space: along the globe to a place (uRing 0), or once around it (uRing 1).
const POS = `uniform vec4 uCam;uniform vec3 uTo,uFrom;uniform float uH;
vec3 at(float k){float w=acos(clamp(dot(uFrom,uTo),-.9999,.9999)),S=sin(w);vec3 e=(sin((1.-k)*w)*uFrom+sin(k*w)*uTo)/S;e*=1.+uH*sin(3.14159265*k);vec3 m=vec3(e.x*uCam.y-e.z*uCam.x,e.y,e.x*uCam.x+e.z*uCam.y);return vec3(m.x,m.y*uCam.w-m.z*uCam.z,m.y*uCam.z+m.z*uCam.w);}`;
const LINE_V = `#version 300 es
in vec2 a;uniform vec2 uC,uV;uniform float uR,uW,uRing,uHead;out float t,s,vis;${POS}
vec3 orb(float k){float g=uHead-k*1.9;vec3 e=vec3(sin(g),0.,cos(g))*1.13;return vec3(e.x*.94-e.z*.0,e.x*.34+e.z*.30+.30,e.z);}
void main(){t=a.x;s=a.y;vec3 c,d;if(uRing>.5){c=orb(t);d=orb(t+.01)-orb(t-.01);}else{c=at(t);d=at(min(1.,t+.01))-at(max(0.,t-.01));}
 vec2 n=length(d.xy)>1e-5?normalize(d.xy):vec2(1,0);vis=c.z>0.?1.:smoothstep(1.,1.02,length(c.xy));gl_Position=vec4((uC+c.xy*uR+vec2(-n.y,n.x)*s*uW)/uV*2.-1.,0.,1.);}`;
const LINE_F = `#version 300 es
precision highp float;in float t,s,vis;out vec4 o;uniform float uHead,uA,uN,uRing;
void main(){float k=smoothstep(1.,.55,abs(s)),d=abs(fract(t*uN)-.5),on=smoothstep(.34,.27,d)*(uRing>.5?(1.-t)*smoothstep(.02,.05,t):smoothstep(uHead,uHead-.01,t)*smoothstep(0.,.03,t));float A=k*on*vis*uA;o=vec4(vec3(1.)*A,A);}`;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), css = (c, a = 1) => `rgba(${c.map((x) => Math.round(x * 255))},${a})`, blend = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
const RAD = Math.PI / 180, dir = (p) => { const a = p.lat * RAD, o = p.lon * RAD; return [Math.sin(o) * Math.cos(a), Math.sin(a), Math.cos(o) * Math.cos(a)]; };
const image = (src) => new Promise((yes, no) => { const i = new Image(); i.onload = () => (typeof createImageBitmap === "function" ? createImageBitmap(i, { colorSpaceConversion: "none", premultiplyAlpha: "none" }).then(yes, () => yes(i)) : yes(i)); i.onerror = no; i.src = src; });
/** A spring that swings past its goal a little before it rests. */
class Bounce { constructor(x, k, c) { Object.assign(this, { x, to: x, v: 0, k, c }); } step(dt) { for (let i = 0; i < 4; i++) { const h = dt / 4; this.v += ((this.to - this.x) * this.k - this.v * this.c) * h; this.x += this.v * h; } return this.x; } }
const dice = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
/** Water, its brush marks, land, its brush marks, and the color that stands out: paler at rest, reddish after an error. */
const paints = (state) => {
  const e = now.earth, sp = hex(e.space), dk = (h, k) => { const [L, C, H] = lch(h); return hex(ok(L * k, C * 1.03, H)); }, l = [hex(e.water), dk(e.water, 0.93), hex(e.land), dk(e.land, 0.925), hex(e.pop)];
  return l.map((c) => (state === "error" ? blend(c, [0.87, 0.3, 0.34], 0.42) : state === "off" ? blend(c, sp, isDark() ? 0.22 : 0.2) : c)).flat();
};

export function startGlobe(host, onPin = () => {}) {
  const layer = (c) => { const e = document.createElement("canvas"); e.className = c; host.appendChild(e); return e; }, stones = layer("stones"), spray = layer("spray"), canvas = layer("ball");
  let state = "off", box = { x: 0, y: 0, r: 70 }, W0 = 0, H0 = 0, R1 = 0, painted = "";
  const measure = () => { W0 = host.clientWidth; H0 = host.clientHeight; const room = box.y - 64; R1 = document.documentElement.classList.contains("tv") && document.querySelector(".home") ? box.r * 1.62 : Math.max(60, Math.min(W0 * 0.58, room - 40, 300)); };
  /** What stands still: stones, and the fine spray around the planet. Painted again only for new colors or a new size. */
  const paint = () => {
    const key = [W0, H0, R1, box.x, box.y, now.earth.space, isDark()].join(); if (key === painted || !W0 || !box.y) return; painted = key;
    const k = Math.min(devicePixelRatio || 1, 2), dark = isDark(), dust = dark ? blend(hex(now.earth.space), hex(ok(0.86, 0.05, lch(now.earth.space)[2])), 0.5) : blend(hex(now.earth.space), hex(now.earth.water), 0.55);
    const S = R1 * 1.62, fit = (e, w, h) => { e.width = Math.round(w * k); e.height = Math.round(h * k); e.style.width = w + "px"; e.style.height = h + "px"; const x = e.getContext("2d"); x.scale(k, k); return x; };
    let r = dice(41), x = fit(stones, W0 + 40, box.y); stones.style.left = "-20px"; stones.style.top = "0"; x.fillStyle = css(dust);
    for (let i = 0, n = Math.round((W0 * box.y) / 2300); i < n; i++) { const a = r() * (W0 + 40), b = r() * box.y, q = r(), z = q > 0.94 ? 3.2 + r() * 2 : q > 0.72 ? 1.7 + r() * 1.1 : 0.8 + r() * 0.6, m = 5 + Math.floor(r() * 3), o = r() * 6; x.globalAlpha = 0.5 + r() * 0.5; x.beginPath(); for (let j = 0; j < m; j++) { const g = o + (j / m) * 6.283, l = z * (0.7 + r() * 0.5); x.lineTo(a + Math.cos(g) * l, b + Math.sin(g) * l); } x.fill(); }
    x = fit(spray, S * 2, S); spray.style.left = box.x - S + "px"; spray.style.top = box.y - S + "px"; r = dice(97); x.fillStyle = css(dust);
    for (let i = 0; i < R1 * 13; i++) { const g = Math.PI + r() * Math.PI, far = (-Math.log(1 - r() * 0.985) * 0.105 + r() * 0.03) * R1, l = R1 * 0.985 + far; if (l > S) continue; const z = 0.35 + r() * r() * 1.25; x.globalAlpha = Math.max(0.1, 0.75 - (far / R1) * 1.15); x.fillRect(S + Math.cos(g) * l, S + Math.sin(g) * l, z * 1.6, z * 1.6); }
  };
  const mood = () => { host.dataset.st = state; }; mood();
  const gl = !globalThis.oldEngine && canvas.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "high-performance", desynchronized: false });
  if (!gl) { // no graphics acceleration: the same colors, standing still
    const draw = () => { measure(); paint(); const c = paints(state), at = (i) => css(c.slice(i * 3, i * 3 + 3)); Object.assign(canvas.style, { left: box.x - R1 + "px", top: box.y - R1 + "px", width: R1 * 2 + "px", height: R1 * 2 + "px", borderRadius: "50%", background: `radial-gradient(circle at 30% 34%, ${at(2)} 0 24%, transparent 24.500%), radial-gradient(circle at 78% 22%, ${at(2)} 0 19%, transparent 19.500%), radial-gradient(circle at 60% 60%, ${at(2)} 0 14%, transparent 14.500%), ${at(0)}` }); };
    const mo = new MutationObserver(draw); mo.observe(document.documentElement, { attributeFilter: ["data-theme", "style"] });
    host.dataset.map = "simple"; return { place(x, y, r) { box = { x, y, r }; draw(); }, set(x) { state = x; mood(); draw(); }, aim() {}, show() {}, stop() { mo.disconnect(); } };
  }
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); } gl.bindAttribLocation(p, 0, "a"); gl.linkProgram(p); const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a] = gl.getUniformLocation(p, a); } return { p, u }; };
  const mesh = (data) => { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); return v; };
  const fill = (unit, tex, format, src, filter, wrap) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, format === gl.RED ? gl.R8 : gl.RGBA, format, gl.UNSIGNED_BYTE, src); const mip = filter === "mip"; if (mip) gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mip ? gl.LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, unit === 2 ? gl.REPEAT : gl.CLAMP_TO_EDGE); };
  /** Clouds, plane and pin, each in a square of its own. Red says where the shape is white; elsewhere it takes a color. */
  const cards = () => {
    const S = 256, e = document.createElement("canvas"); e.width = S * 5; e.height = S; const x = e.getContext("2d"), cell = (i, f) => { x.save(); x.translate(i * S, 0); f(); x.restore(); }, W = "#ffffff", K = "#000000";
    const cloud = (l, y0, a, b) => () => { x.fillStyle = W; x.beginPath(); x.moveTo(a + 18, y0); for (const [cx, cy, r, s, t] of l) x.arc(cx, cy, r, s * Math.PI, t * Math.PI); x.lineTo(b - 14, y0); x.closePath(); x.fill(); };
    cell(0, cloud([[52, 136, 34, 0.55, 1.45], [112, 104, 50, 1.02, 1.86], [188, 128, 42, 1.3, 2.45]], 170, 24, 222)); cell(1, cloud([[60, 142, 28, 0.5, 1.5], [136, 112, 46, 1.08, 1.98], [204, 142, 28, 1.45, 2.5]], 170, 34, 226)); cell(2, cloud([[84, 124, 46, 0.6, 1.72], [160, 118, 38, 1.12, 1.9], [204, 144, 26, 1.42, 2.5]], 170, 40, 226));
    cell(3, () => { const p = (c, ...q) => { x.fillStyle = c; x.strokeStyle = c; x.lineWidth = 5; x.lineJoin = "round"; x.beginPath(); q.forEach(([a, b]) => x.lineTo(a, b)); x.closePath(); x.fill(); x.stroke(); }; p(W, [236, 128], [26, 34], [66, 116]); p(W, [236, 128], [26, 222], [66, 140]); p(K, [236, 128], [66, 116], [74, 196], [104, 150]); });
    cell(4, () => { x.fillStyle = K; x.beginPath(); x.arc(128, 96, 76, Math.PI * 0.86, Math.PI * 0.14); x.bezierCurveTo(182, 168, 146, 206, 134, 238); x.quadraticCurveTo(128, 250, 122, 238); x.bezierCurveTo(110, 206, 74, 168, 59, 130); x.closePath(); x.fill(); x.fillStyle = W; x.beginPath(); x.arc(128, 96, 31, 0, 7); x.fill(); });
    return e;
  };
  let earth, card, line, vQ, vL, tx, dead = false; const N = 90;
  const build = () => { earth = prog(EARTH_V, EARTH); card = prog(CARD_V, CARD); line = prog(LINE_V, LINE_F); vQ = mesh([-1, -1, 1, -1, -1, 1, 1, 1]); vL = mesh(Array.from({ length: N + 1 }, (_, i) => [i / N, -1, i / N, 1]).flat()); tx = [0, 1, 2, 3].map(() => gl.createTexture()); fill(3, tx[3], gl.RGBA, cards(), "mip", gl.CLAMP_TO_EDGE); gl.enable(gl.BLEND); for (const [p, n, i] of [[earth, "tLand", 0], [earth, "tId", 1], [earth, "tGrain", 2], [card, "tCard", 3]]) { gl.useProgram(p.p); gl.uniform1i(p.u[n], i); } };
  let ready = false; const dress = async () => { const l = await Promise.all(["earth", "countries", "grain"].map((n) => image(`earth/${n}.png`))); if (dead) return; fill(0, tx[0], gl.RGBA, l[0], gl.LINEAR, gl.REPEAT); fill(1, tx[1], gl.RED, l[1], gl.NEAREST, gl.REPEAT); fill(2, tx[2], gl.RED, l[2], gl.LINEAR, gl.REPEAT); l.forEach((m) => m.close?.()); ready = true; host.dataset.map = "ready"; wake(); };
  const col = paints("off").map((x) => new Spring(x, 6)), rise = new Bounce(0, 70, 11), pin = new Bounce(0, 150, 13), grow = new Spring(0, 4.2), orbit = new Spring(0, 5), trail = new Spring(0, 5), zoom = new Spring(0, 3.4), lat = new Spring(8, 2.2), turn = new Spring(6, 1.7), wind = new Spring(1, 1.6);
  const all = [grow, orbit, trail, zoom, lat, wind, ...col], CLOUDS = [[0, 0.30, 0.17, 0, 1.0], [66, 0.83, 0.13, 1, 1.35], [128, 0.16, 0.15, 2, 0.8], [186, 0.62, 0.16, 0, 1.15], [243, 0.95, 0.11, 2, 1.5], [304, 0.42, 0.14, 1, 0.9]];
  let lon = 40, land = null, head = 0, t = 0, air = 0, round = 0, last = 0, step = 1 / 60, raf = 0, scale = 1, slow = 0, seen = 0, shown = true, to = null, from = null, id = 0, top = 0, tag = "", rest = { lon: 0, t: 0 };
  const size = () => { measure(); paint(); top = Math.max(0, box.y - R1 * 1.36); const k = Math.min(devicePixelRatio || 1, 1.85) * scale, h = Math.max(1, box.y + (document.documentElement.classList.contains("tv") ? R1 * 1.6 : 52) - top); canvas.style.top = top + "px"; canvas.style.width = W0 + "px"; canvas.style.height = h + "px"; const w = Math.max(1, Math.round(W0 * k)), hh = Math.max(1, Math.round(h * k)); if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; } };
  const ro = new ResizeObserver(() => { size(); wake(); }); ro.observe(host);
  /** From spinning to standing over a place: one smooth curve that begins with the speed the planet already has. */
  /** How high over the middle a place has to stand, so that neither the pin nor the rings around it reach the button. */
  const over = () => { let a = 40; while (a < 66 && R1 * Math.sin(a * RAD) - 32 * Math.cos(a * RAD) < box.r + 10) a++; return a; };
  const landOn = (p) => { lat.to = Math.max(-78, Math.min(62, p.lat - over())); let d = ((((p.lon - lon) % 360) + 360) % 360), v = turn.x; d = v < -1 ? d - 360 : d; if (v <= 9 && Math.abs(d) > 180) d -= 360 * Math.sign(d); else if (v > 9 && d < 70) d += 360; if (calm()) { lon += d; land = null; lat.x = lat.to; return; } land = { a: lon, d, v, T: Math.min(2.8, 1.25 + Math.abs(d) / 190), k: 0 }; };
  const frame = (ts) => {
    raf = 0; if (dead || !W0) return; const gap = last ? (ts - last) / 1000 : step, first = !last; last = ts; step += (Math.min(0.05, gap) - step) * (Math.abs(gap - step) > 0.03 ? 1 : 0.25); const dt = step; // an even pace, whatever single pictures take
    if (ready && !first && ++seen > 20) { slow += gap > 0.0235 ? 1 : -0.35; slow = Math.max(0, slow); const calm = "calm" in document.documentElement.dataset; if (slow > 24 && (scale > 0.5 || !calm)) { slow = seen = 0; if (scale < 1 && !calm) document.documentElement.dataset.calm = ""; else { scale = Math.max(0.5, scale * 0.75); size(); } } } // a weak device gets a coarser picture, and then plain glass without the live blur, never a jerky one
    const move = !calm(), still0 = !land && all.every((s) => Math.abs(s.x - s.to) < 0.003) && Math.abs(rise.x - rise.to) < 0.002 && Math.abs(rise.v) < 0.01 && Math.abs(pin.x - pin.to) < 0.002 && Math.abs(pin.v) < 0.01 && (head === 0 || head >= 1);
    for (const s of all) s.step(dt); turn.step(dt); if (ready && !globalThis.booting) rise.to = 1; if (move) { rise.step(dt); pin.step(dt); t += dt; air += dt * wind.x; round += dt * 2.5; } else { rise.x = rise.to; pin.x = pin.to; }
    if (land) { land.k = Math.min(1, land.k + dt / land.T); const u = land.k, u2 = u * u, u3 = u2 * u, m = land.v * land.T; /* quintic: given speed in, none out */ lon = land.a + m * (u - 6 * u3 + 8 * u2 * u2 - 3 * u2 * u3) + land.d * (10 * u3 - 15 * u2 * u2 + 6 * u2 * u3); if (u >= 1) { land = null; turn.x = turn.v = turn.to = 0; rest = { lon, t }; } }
    else if (state === "on" && to) { if (move) lon = rest.lon + Math.sin((t - rest.t) * 0.3) * 3.5 * Math.min(1, (t - rest.t) / 4); } else if (move) lon += turn.x * dt;
    if (ready && rise.x > 0.97 && host.dataset.map === "ready") host.dataset.map = "shown";
    const W = canvas.width, H = canvas.height, k = W / W0, R = R1 * (0.93 + 0.07 * zoom.x) * (0.72 + 0.28 * rise.x) * k, cx = box.x * k, cy = H - (box.y - top + R1 * (0.05 * (1 - zoom.x) + 0.5 * (1 - rise.x))) * k, o = lon * RAD, a = lat.x * RAD, cam = [Math.sin(o), Math.cos(o), Math.sin(a), Math.cos(a)], T = to ? dir(to) : [0, 0, 1], F = from ? dir(from) : T, c = col, one = [1, 0];
    const view = (e) => { const x = e[0] * cam[1] - e[2] * cam[0], m = e[0] * cam[0] + e[2] * cam[1]; return [x, e[1] * cam[3] - m * cam[2], e[1] * cam[2] + m * cam[3]]; }, base = (p) => { gl.useProgram(p.p); gl.uniform2f(p.u.uV, W, H); };
    const put = (cell, x, y, s, ink, rot = one, off = [0, 0]) => { gl.uniform2f(card.u.uC, x, y); gl.uniform2f(card.u.uS, s, s); gl.uniform2f(card.u.uRot, rot[0], rot[1]); gl.uniform2f(card.u.uOff, off[0], off[1]); gl.uniform1f(card.u.uCell, cell); gl.uniform4f(card.u.uInk, ink[0], ink[1], ink[2], ink[3]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const fly = CLOUDS.map(([g, la, s, n, v]) => { const x = (g + air * v * 3.2 - (lon - 40) * 0.55) * RAD; return { x: Math.sin(x) * Math.cos(la) * 1.09, y: Math.sin(la) * 1.09, z: Math.cos(x), s: s * R, n }; }), show = 0.82 + 0.18 * zoom.x;
    base(card); gl.bindVertexArray(vQ); for (const f of fly) if (f.z <= 0) put(f.n, cx + f.x * R, cy + f.y * R, f.s * 0.92, [1, 1, 1, show]);
    const ring = (p, front) => { const g = p, e = [Math.sin(g) * 1.13, 0, Math.cos(g) * 1.13]; return [e[0] * 0.94, e[0] * 0.34 + e[2] * 0.3 + 0.3, e[2]]; }, plane = (p, q, A) => { const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, vis = p[2] > 0 || Math.hypot(p[0], p[1]) > 1.03; if (vis) put(3, cx + p[0] * R, cy + p[1] * R, 15 * k * (0.86 + 0.2 * Math.max(-0.5, p[2])) * Math.min(1, A * 1.2), [0.72, 0.79, 0.88, A], [dx / l, dy / l]); };
    base(earth); { const u = earth.u; gl.uniform2f(u.uC, cx, cy); gl.uniform1f(u.uR, R); gl.uniform4f(u.uCam, cam[0], cam[1], cam[2], cam[3]); gl.uniform3f(u.uTo, T[0], T[1], T[2]); ["uWater", "uWater2", "uLand", "uLand2", "uPop"].forEach((n, i) => gl.uniform3f(u[n], c[i * 3].x, c[i * 3 + 1].x, c[i * 3 + 2].x)); gl.uniform1f(u.uPin, grow.x); gl.uniform1f(u.uId, to ? id : 0); gl.uniform1f(u.uK, k); gl.uniform1f(u.uT, t); gl.uniform1f(u.uRoll, lon * 0.035); gl.uniform1f(u.uMap, ready ? 1 : 0); /* under the panel only its two round corners show the planet, so nothing else is drawn there */ const low = Math.round((52 - 4) * k), side = Math.round(50 * k); gl.enable(gl.SCISSOR_TEST); for (const q of [[0, low, W, H - low], [0, 0, side, low], [W - side, 0, side, low]]) { gl.scissor(q[0], q[1], q[2], q[3]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } gl.disable(gl.SCISSOR_TEST); }
    const far = to && from ? Math.acos(Math.max(-1, Math.min(1, F[0] * T[0] + F[1] * T[1] + F[2] * T[2]))) : 0, high = Math.min(0.34, 0.1 + far * 0.16);
    if (state === "on" && to && (!land || land.k > 0.4)) { if (head < 1) head = move ? Math.min(1, head + dt / (0.95 + far * 0.45)) : 1; if (head > 0.93 || !far) { grow.to = 1; pin.to = 1; } }
    const e = head < 0.5 ? 2 * head * head : 1 - Math.pow(2 - 2 * head, 2) / 2, draw = (ringed, h, A, n) => { base(line); const u = line.u; gl.uniform2f(u.uC, cx, cy); gl.uniform1f(u.uR, R); gl.uniform1f(u.uW, 1.5 * k); gl.uniform1f(u.uRing, ringed); gl.uniform1f(u.uHead, h); gl.uniform1f(u.uA, A); gl.uniform1f(u.uN, n); gl.uniform1f(u.uH, high); gl.uniform4f(u.uCam, cam[0], cam[1], cam[2], cam[3]); gl.uniform3f(u.uTo, T[0], T[1], T[2]); gl.uniform3f(u.uFrom, F[0], F[1], F[2]); gl.bindVertexArray(vL); gl.drawArrays(gl.TRIANGLE_STRIP, 0, (N + 1) * 2); };
    if (orbit.x > 0.01 && move) draw(1, round, orbit.x * 0.95, 26); if (far > 0.03 && head > 0 && trail.x > 0.01) draw(0, head >= 1 ? 1.02 : e, trail.x * 0.95, Math.max(6, Math.round(far * 17)));
    base(card); gl.bindVertexArray(vQ); gl.blendFunc(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA); for (const f of fly) if (f.z > 0.12) put(f.n, cx + f.x * R * 0.985, cy + f.y * R - f.s * 0.34, f.s, [0.02, 0.06, 0.14, -0.13]); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const f of fly) if (f.z > 0) put(f.n, cx + f.x * R, cy + f.y * R, f.s, [1, 1, 1, show]);
    if (orbit.x > 0.01 && move) plane(ring(round), ring(round + 0.03), orbit.x);
    if (far > 0.03 && head > 0 && head < 1) { const at = (q) => { const S = Math.sin(far), u = Math.sin((1 - q) * far) / S, w = Math.sin(q * far) / S, h = 1 + high * Math.sin(Math.PI * q); return view([0, 1, 2].map((i) => (u * F[i] + w * T[i]) * h)); }; plane(at(e), at(Math.min(1, e + 0.01)), Math.min(1, head * 9, (1 - head) * 9)); }
    const P = view(T), px = cx + P[0] * R, py = cy + P[1] * R; if (to && pin.x > 0.01 && P[2] > 0) put(4, px, py, 19 * k * Math.max(0, pin.x), [c[12].x * 0.94, c[13].x * 0.94, c[14].x * 0.94, 1], one, [0, 0.93 + 1.5 * Math.max(0, 1 - pin.x)]);
    const s = to && pin.x > 0.004 && P[2] > 0.05 ? Math.max(0, Math.min(1, pin.x)) : 0, X = px / k, Y = top + (H - py) / k, key = s ? X.toFixed(1) + "," + Y.toFixed(1) + "," + s.toFixed(2) : ""; if (key !== tag) { tag = key; onPin(X, Y, s); }
    if (!ready || !still0 || move || rise.to < 1) wake(); else last = 0;
  };
  const wake = () => { if (!raf && !dead && shown && !document.hidden) raf = requestAnimationFrame(frame); }, tint = () => { paint(); paints(state).forEach((x, i) => (col[i].to = x)); wake(); };
  const mo = new MutationObserver(tint); mo.observe(document.documentElement, { attributeFilter: ["data-theme", "style"] });
  const vis = () => { last = seen = 0; wake(); }, lost = (e) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; shown = false; }, back = () => { ready = false; build(); shown = true; dress().catch(() => {}); wake(); };
  document.addEventListener("visibilitychange", vis); canvas.addEventListener("webglcontextlost", lost); canvas.addEventListener("webglcontextrestored", back);
  build(); size(); dress().catch((e) => { host.dataset.map = String(e?.message || e?.type || e); }); wake();
  return {
    place(x, y, r) { box = { x, y, r }; size(); wake(); },
    set(s) {
      if (s === state) return; const was = state; state = s; mood(); const on = s === "on", go = s === "connecting";
      zoom.to = on || go ? 1 : 0; orbit.to = go ? 1 : 0; trail.to = on ? 1 : 0; wind.to = go ? 7 : on ? 1.4 : 1; pin.to = 0; grow.to = 0; if (go) rise.v -= 1.5; if (!on) { land = null; if (!go) head = 0; }
      turn.w = go ? 2.4 : 1.5; turn.to = go ? 95 : 6; if (!on && was === "on") turn.x = turn.v = 0; if (!on) lat.to = go ? 2 : 8; else { head = 0; if (to) landOn(to); } tint();
    },
    /** Where the connection goes and where it starts: { lat, lon, c }. A new place while connected turns the planet again. */
    aim(a, b) { const same = a && to && a.lat === to.lat && a.lon === to.lon; from = b && a && b.c !== a.c ? b : null; if (same) return wake(); if (!a) { if (state !== "on") to = null; return wake(); } to = a; id = NAMES.indexOf(a.c) + 1; if (state === "on") { pin.x = pin.v = pin.to = 0; grow.x = grow.to = 0; head = 0; landOn(a); } wake(); },
    show(v) { shown = v; last = seen = 0; if (v) wake(); }, _t: () => ({ lon, lat: lat.x, head, land: !!land, pin: pin.x, zoom: zoom.x, scale }),
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); document.removeEventListener("visibilitychange", vis); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
