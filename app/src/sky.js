// The sky behind the connect button: domes of light that rise when connected. One small shader for all of it.
import { Spring, calm } from "./spring.js";
import { isDark, sky as tones } from "./theme.js";
const V = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const F = `precision highp float;uniform vec2 uO;uniform float uS,uT,uOpen,uSeek,uPush,uAA;uniform vec3 uBack,uDeep,uRim,uPage;
float n(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
 vec2 p=(gl_FragCoord.xy-uO)/uS;float d=length(p),o=uOpen,b=sin(uT*.9)*.045*o;
 vec3 c=mix(uBack,uPage,smoothstep(3.6,8.2,d+abs(p.x)*.25));
 c=mix(c,uRim,.22*o*exp(-abs(d-5.2-b*2.)*1.3));
 float r3=mix(3.2,5.6,o)+b*2.4,r2=mix(2.25,4.05,o)+b*1.6,r1=mix(1.55,2.42,o)+b;
 c=mix(c,mix(uDeep,uRim,pow(clamp(d/r3,0.,1.),3.)*.42),smoothstep(r3+.9,r3-.5,d)*.55);
 c=mix(c,mix(uDeep,uRim,.12+.5*pow(clamp(d/r2,0.,1.),2.6)),smoothstep(uAA,-uAA,d-r2)*.86);
 c=mix(c,mix(uDeep,uRim,.2+.8*pow(clamp(d/r1,0.,1.),2.2)),smoothstep(uAA,-uAA,d-r1)*.92);
 float w=fract(d*.42-uT*.62),wave=smoothstep(.0,.75,w)*smoothstep(1.,.93,w)*exp(-max(d-1.,0.)*.34);
 c=mix(c,uRim,wave*(uSeek*.62+uPush*.2*o));
 c+=(n(gl_FragCoord.xy+fract(uT))-.5)/110.;gl_FragColor=vec4(c,1.);}`;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
//               behind     deep       rim        page
const COLORS = {
  light: { off: ["#dfe9f4", "#d3e0ee", "#f6fafd", "#f7fafd"], on: ["#8fc6ff", "#7dbcfb", "#d2fbff", "#eaf5ff"], error: ["#ffd3d6", "#ffbcc2", "#fff0ee", "#fdf6f6"] },
  dark: { off: ["#0e1628", "#131e36", "#24345a", "#080d18"], on: ["#0c2a63", "#1458c4", "#7fe6ff", "#080d18"], error: ["#3a1524", "#5a1c30", "#f2808c", "#0d0a14"] },
};
for (const t in COLORS) for (const s in COLORS[t]) COLORS[t][s] = COLORS[t][s].map(hex).flat();

export function startSky(canvas) {
  const memo = {}, own = (l) => (memo[l.join()] ||= l.map(hex).flat()), pick = (s) => { const k = s === "on" || s === "connecting" ? "on" : s, p = tones(); return p ? own(p[k]) : COLORS[isDark() ? "dark" : "light"][k]; };
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) { // no graphics acceleration: the same picture, standing still
    let s = "off", at = "50% 100%"; const css = (c, i) => `rgb(${c.slice(i * 3, i * 3 + 3).map((x) => Math.round(x * 255))})`, draw = () => { const c = pick(s); canvas.style.background = `radial-gradient(circle at ${at}, ${css(c, 1)}, ${css(c, 2)} 150px, ${css(c, 1)} 152px, ${css(c, 0)} 270px, ${css(c, 3)} 520px)`; };
    draw(); const mo = new MutationObserver(draw); mo.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return { place(x, y) { at = `${x}px ${y}px`; draw(); }, set(x) { s = x; draw(); }, stop() { mo.disconnect(); } };
  }
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }, pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, V)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, F)); gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = Object.fromEntries(["uO", "uS", "uT", "uOpen", "uSeek", "uPush", "uAA", "uBack", "uDeep", "uRim", "uPage"].map((k) => [k, gl.getUniformLocation(pr, k)]));
  const open = new Spring(0, 5.5), seek = new Spring(0, 5), push = new Spring(0, 3), pace = new Spring(0.2, 4), col = pick("off").map((x) => new Spring(x, 6)), all = [open, seek, push, ...col];
  let state = "off", t = 0, last = 0, raf = 0, dead = false, geo = { x: 0, y: 0, r: 70 }, scale = 1, slow = 0;
  const size = () => { const dpr = Math.min(devicePixelRatio || 1, 2) * scale; canvas.width = Math.max(1, canvas.clientWidth * dpr); canvas.height = Math.max(1, canvas.clientHeight * dpr); gl.viewport(0, 0, canvas.width, canvas.height); };
  const ro = new ResizeObserver(() => { size(); wake(); }); ro.observe(canvas); size();
  const frame = (now) => {
    raf = 0; if (dead) return; const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
    // Drop to a lower resolution if a phone cannot keep up.
    slow = dt > 0.024 ? slow + 1 : Math.max(0, slow - 0.25); if (slow > 40 && scale > 0.5) { scale *= 0.7; slow = 0; size(); }
    t += pace.step(dt) * dt * (calm() ? 0 : 1); const k = canvas.width / (canvas.clientWidth || 1), c = col.map((s) => s.step(dt));
    gl.uniform2f(u.uO, geo.x * k, canvas.height - geo.y * k); gl.uniform1f(u.uS, geo.r * k); gl.uniform1f(u.uT, t); gl.uniform1f(u.uOpen, open.step(dt)); gl.uniform1f(u.uSeek, seek.step(dt)); gl.uniform1f(u.uPush, push.step(dt)); gl.uniform1f(u.uAA, 1.2 / (geo.r * k));
    ["uBack", "uDeep", "uRim", "uPage"].forEach((n, i) => gl.uniform3f(u[n], c[i * 3], c[i * 3 + 1], c[i * 3 + 2]));
    gl.drawArrays(gl.TRIANGLES, 0, 3); if ((state !== "off" && state !== "error" && !calm()) || !all.every((s) => s.still)) wake(); else last = 0;
  };
  const wake = () => { if (!raf && !dead && !document.hidden) raf = requestAnimationFrame(frame); }, tint = () => { pick(state).forEach((x, i) => (col[i].to = x)); wake(); };
  const mo = new MutationObserver(tint); mo.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  const vis = () => { last = 0; wake(); }; document.addEventListener("visibilitychange", vis); wake();
  return {
    place(x, y, r) { geo = { x, y, r }; wake(); },
    set(s, energy = 0) { state = s; open.to = s === "on" ? 1 : s === "connecting" ? 0.62 : s === "error" ? 0.2 : 0; seek.to = s === "connecting" ? 1 : 0; push.to = energy; pace.to = s === "connecting" ? 1.35 : 0.5 + energy * 0.7; tint(); },
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); document.removeEventListener("visibilitychange", vis); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
