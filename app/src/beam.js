// The light above the connect button. One small shader, so it stays smooth on slow phones.
const V = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const F = `precision highp float;uniform vec2 uO;uniform float uS,uT,uOpen,uSwing,uErr,uPush,uH;
float n(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
 vec2 p=(gl_FragCoord.xy-uO)/uS;float r=length(p),a=atan(p.x,p.y)-uSwing*exp(-r*.05);
 float h=mix(.015,.66,uOpen),d=abs(a)-h;
 float edge=smoothstep(.012+.02*uOpen,-.03,d);
 float halo=exp(-max(d,0.)*7.)*.34*uOpen;
 float w=r*.86-uT;float f=fract(w);
 float band=mix(.62,1.,smoothstep(0.,1.,f))*mix(1.,.9,smoothstep(.0,.03,f)*0.);
 float seam=smoothstep(.985,1.,f)*.35;
 float far=clamp((r-1.)/(uH*.95),0.,1.);
 vec3 near=mix(vec3(.24,.98,.74),vec3(1.,.36,.38),uErr),mid=mix(vec3(.16,.74,.86),vec3(.8,.2,.42),uErr),end=mix(vec3(.14,.36,.86),vec3(.35,.08,.3),uErr);
 vec3 c=mix(mix(near,mid,smoothstep(0.,.5,far)),end,smoothstep(.4,1.,far));
 float core=exp(-abs(a)*(3.2-1.4*uOpen));
 float lit=(edge*(.72*band+.28*core+uPush*.12-seam*.4)+halo)*(1.-.35*far);
 lit*=smoothstep(.98,1.04,r)*smoothstep(-.02,.1,uOpen+.02)*smoothstep(1.02,.86,far);
 float glow=exp(-r*.62)*.34*uOpen;
 vec3 o=vec3(.0392,.0471,.0471)+c*lit+near*glow;o+=(n(gl_FragCoord.xy+fract(uT))-.5)/140.;
 gl_FragColor=vec4(o,1.);}`;

export class Spring { // exact critically damped spring, independent of frame rate
  constructor(x, w = 9) { this.x = x; this.v = 0; this.to = x; this.w = w; }
  step(dt) { const d = this.x - this.to, e = Math.exp(-this.w * dt), k = (this.v + this.w * d) * dt; this.v = (this.v - this.w * k) * e; this.x = this.to + (d + k) * e; return this.x; }
  get still() { return Math.abs(this.x - this.to) < 0.0005 && Math.abs(this.v) < 0.0005; }
}
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function startBeam(canvas) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) return { // no graphics acceleration: a plain glow
    place(x, y, r) { canvas.style.background = `radial-gradient(circle at ${x}px ${y}px, rgba(61,245,189,.42) ${r}px, rgba(56,189,240,.16) ${r * 2.2}px, transparent ${r * 4}px)`; canvas.style.transition = "opacity .6s"; canvas.style.opacity = 0; },
    set(s) { canvas.style.opacity = s === "on" ? 1 : s === "off" ? 0 : 0.45; }, stop() {},
  };
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }, pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, V)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, F)); gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = Object.fromEntries(["uO", "uS", "uT", "uOpen", "uSwing", "uErr", "uPush", "uH"].map((k) => [k, gl.getUniformLocation(pr, k)]));
  const open = new Spring(0, 6.5), err = new Spring(0, 8), push = new Spring(0, 3), swing = new Spring(0, 7), pace = new Spring(0.1, 4);
  let state = "off", t = 0, last = 0, raf = 0, dead = false, geo = { x: 0, y: 0, r: 64 }, ph = 0, scale = 1, slow = 0;
  const size = () => { const b = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2) * scale; canvas.width = Math.max(1, b.width * dpr); canvas.height = Math.max(1, b.height * dpr); gl.viewport(0, 0, canvas.width, canvas.height); };
  const ro = new ResizeObserver(() => { size(); wake(); }); ro.observe(canvas); size();
  const frame = (now) => {
    raf = 0; if (dead) return;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
    // Drop to a lower resolution if a phone cannot keep up.
    slow = dt > 0.024 ? slow + 1 : Math.max(0, slow - 0.25); if (slow > 40 && scale > 0.5) { scale *= 0.7; slow = 0; size(); }
    ph += dt; swing.to = state === "connecting" ? Math.sin(ph * 2.1) * 0.62 : 0;
    t += pace.step(dt) * dt * (calm() ? 0 : 1);
    const k = canvas.width / (canvas.clientWidth || 1);
    gl.uniform2f(u.uO, geo.x * k, canvas.height - geo.y * k); gl.uniform1f(u.uS, geo.r * k); gl.uniform1f(u.uT, t); gl.uniform1f(u.uOpen, open.step(dt)); gl.uniform1f(u.uSwing, calm() ? 0 : swing.step(dt)); gl.uniform1f(u.uErr, err.step(dt)); gl.uniform1f(u.uPush, push.step(dt)); gl.uniform1f(u.uH, geo.y / geo.r);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (state !== "off" || !open.still || !err.still) wake();
  };
  const wake = () => { if (!raf && !dead && !document.hidden) raf = requestAnimationFrame(frame); };
  const vis = () => { last = 0; wake(); }; document.addEventListener("visibilitychange", vis); wake();
  return {
    place(x, y, r) { geo = { x, y, r }; wake(); },
    set(s, energy = 0) { if (s !== state) { ph = 0; last = 0; } state = s; open.to = s === "on" ? 1 : s === "connecting" ? 0.2 : s === "error" ? 0.45 : 0; err.to = s === "error" ? 1 : 0; push.to = energy; pace.to = s === "connecting" ? 1.5 : 0.24 + energy * 0.75; wake(); },
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener("visibilitychange", vis); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
