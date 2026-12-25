// The planet of the apps, for the customer's page: half of it, cut from paper, with a mark on each location of the plan.
// It turns from one location to the next, and a finger can turn it too. One small picture is all that it loads.
const VERT = `#version 300 es
in vec2 a;uniform vec2 uC,uV;uniform float uR;out vec2 p;void main(){p=a*1.025;gl_Position=vec4((uC+p*uR)/uV*2.-1.,0.,1.);}`;
const FRAG = `#version 300 es
precision highp float;precision highp sampler2D;in vec2 p;out vec4 o;uniform float uR,uRoll,uMap;uniform vec4 uCam;uniform vec3 uW,uW2,uL,uL2;uniform sampler2D t;
float h(vec2 q){q=fract(q*vec2(123.34,456.21));q+=dot(q,q+45.32);return fract(q.x*q.y);}
void main(){float d=length(p),px=1./uR,cut=1.,in1=1.;
 if(d>.94){float a=atan(p.y,p.x);cut=1.+(.0045*sin(a*9.+uRoll)+.0035*sin(a*17.-uRoll*1.6+1.)+.002*sin(a*31.+uRoll*.7+2.))*smoothstep(.94,.98,d);d/=cut;in1=smoothstep(1.+px*.7,1.-px*.9,d);}
 if(in1<=0.)discard;
 vec2 s=p/cut;float z=sqrt(max(.0004,1.-dot(s,s)));vec3 n=vec3(s,z),m=vec3(n.x,n.y*uCam.w+n.z*uCam.z,-n.y*uCam.z+n.z*uCam.w),e=vec3(m.x*uCam.y+m.z*uCam.x,m.y,-m.x*uCam.x+m.z*uCam.y);
 vec2 g=textureLod(t,vec2(atan(e.x,e.z)/6.2831853+.5,.5-asin(clamp(e.y,-1.,1.))/3.14159265),0.).rg;
 float v=(g.x*255.-127.)/16.,w=clamp(163./(uR*max(z,.12)),.35,4.),k=smoothstep(-.7*w,.7*w,v)*uMap;vec3 c=mix(uW,uL,k),c2=mix(uW2,uL2,k);c=mix(c,c2,g.y*.85);
 float gr=h(floor(gl_FragCoord.xy*.62)),sh=smoothstep(.62,-.35,dot(n,vec3(-.38,.62,.55)));c=mix(c,c2*.93,smoothstep(0.,.3,sh*1.25-gr)*.9);c+=(gr-.5)*.03;o=vec4(clamp(c,0.,1.)*in1,in1);}`;
const CLOUD = "M7 26a7 7 0 0 1-.6-14A11.500 11.500 0 0 1 28 7.500a9 9 0 0 1 14.500 4.600A7 7 0 0 1 42 26Z", NS = "http://www.w3.org/2000/svg";
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), css = (c) => `rgb(${c.map((x) => Math.round(x * 255))})`, mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k), RAD = Math.PI / 180;
const dice = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647, calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** places: [{ lat, lon, el }], el rides on the planet and is told with "on" when it is the one in front. at() gives the middle and radius. */
export function planet(host, src, places, at, quiet) {
  const layer = (c) => { const e = document.createElement("canvas"); e.className = c; host.prepend(e); return e; }, ball = layer("ball"), spray = layer("spray"), stones = layer("stones");
  const clouds = [[0, 0.3, 74, 1], [62, 0.8, 58, 1.35], [131, 0.18, 66, 0.8], [190, 0.6, 70, 1.15], [250, 0.93, 50, 1.5], [308, 0.42, 60, 0.9]].map(([g, la, w, v]) => { const s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path"); s.setAttribute("viewBox", "0 0 50 28"); s.setAttribute("class", "cloud"); p.setAttribute("d", CLOUD); s.append(p); s.style.width = w + "px"; host.append(s); return { g, la, w, v, s, front: null }; });
  let W = 0, H = 0, X = 0, Y = 0, R = 0, col, dead = false, raf = 0, seen = true, last = 0, step = 1 / 60, ready = false, up = 0, t = 0, look = 0, next = 0, grab = null, spin = 0, key = "";
  const first = places[0] || { lat: 35, lon: 40 }; let lon = first.lon - (calm() ? 0 : 95), lat = 8, toLon = first.lon, vLon = 0, toLat = Math.max(-60, Math.min(56, first.lat - 38)), vLat = 0;
  const gl = ball.getContext("webgl2", { alpha: true, antialias: false }); let u, tex;
  if (gl) {
    const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) { const x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); } gl.linkProgram(p); gl.useProgram(p);
    u = Object.fromEntries(["uC", "uV", "uR", "uRoll", "uMap", "uCam", "uW", "uW2", "uL", "uL2"].map((n) => [n, gl.getUniformLocation(p, n)]));
    const b = gl.createBuffer(), l = gl.getAttribLocation(p, "a"); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    const i = new Image(); i.onload = () => { if (dead) return; gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, i); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); ready = true; wake(); }; i.onerror = () => { ready = true; wake(); }; i.src = src;
  } else { ready = true; ball.classList.add("plain"); }
  const colors = () => {
    const s = getComputedStyle(document.documentElement), v = (n) => hex(s.getPropertyValue(n).trim()), sp = v("--space"), k = quiet ? 0.45 : 0, w = mix(v("--water"), sp, k), l = mix(v("--land"), sp, k), dark = matchMedia("(prefers-color-scheme:dark)").matches;
    return { w, l, w2: mix(w, [0, 0.1, 0.2], 0.075), l2: mix(l, [0, 0.12, 0.12], 0.085), dust: dark ? mix(sp, [0.72, 0.86, 1], 0.5) : mix(sp, v("--water"), 0.55) };
  };
  const paint = () => {
    const k = Math.min(devicePixelRatio || 1, 2), S = R * 1.62, fit = (e, w, h) => { e.width = Math.round(w * k); e.height = Math.round(h * k); e.style.width = w + "px"; e.style.height = h + "px"; const x = e.getContext("2d"); x.scale(k, k); x.fillStyle = css(col.dust); return x; };
    let r = dice(41), x = fit(stones, W + 40, Y); stones.style.left = "-20px";
    for (let i = 0, n = Math.round((W * Y) / 2300); i < n; i++) { const a = r() * (W + 40), b = r() * Y, q = r(), z = q > 0.94 ? 3.2 + r() * 2 : q > 0.72 ? 1.7 + r() : 0.8 + r() * 0.6, m = 5 + Math.floor(r() * 3), o = r() * 6; x.globalAlpha = 0.5 + r() * 0.5; x.beginPath(); for (let j = 0; j < m; j++) { const g = o + (j / m) * 6.283, l = z * (0.7 + r() * 0.5); x.lineTo(a + Math.cos(g) * l, b + Math.sin(g) * l); } x.fill(); }
    x = fit(spray, S * 2, S); spray.style.left = X - S + "px"; spray.style.top = Y - S + "px"; r = dice(97);
    for (let i = 0; i < R * 12; i++) { const g = Math.PI + r() * Math.PI, far = (-Math.log(1 - r() * 0.985) * 0.105 + r() * 0.03) * R, l = R * 0.985 + far; if (l > S) continue; const z = 0.6 + r() * r() * 2; x.globalAlpha = Math.max(0.1, 0.75 - (far / R) * 1.15); x.fillRect(S + Math.cos(g) * l, S + Math.sin(g) * l, z, z); }
  };
  const size = () => {
    const w = host.clientWidth, h = host.clientHeight; if (!w) return; const q = at(w, h); col = colors(); const n = [w, h, q.x, q.y, q.r, css(col.w), css(col.dust)].join(); if (n === key) return; key = n; W = w; H = h; X = q.x; Y = q.y; R = q.r; paint();
    const k = Math.min(devicePixelRatio || 1, 1.85); if (gl) { ball.width = Math.round(W * k); ball.height = Math.round(H * k); } else Object.assign(ball.style, { left: X - R + "px", top: Y - R + "px", width: R * 2 + "px", height: R * 2 + "px", background: css(col.w) });
    wake();
  };
  const turnTo = (i) => { look = i; const p = places[i]; let d = ((((p.lon - lon) % 360) + 540) % 360) - 180; toLon = lon + d; toLat = Math.max(-60, Math.min(56, p.lat - 38)); };
  const mark = () => places.forEach((p, i) => p.el.classList.toggle("on", i === look && !grab));
  const frame = (ts) => {
    raf = 0; if (dead || !W) return; const gap = last ? Math.min(0.05, (ts - last) / 1000) : step; last = ts; step += (gap - step) * 0.25; const dt = step, still = calm();
    t += still ? 0 : dt; if (ready) up = still ? 1 : Math.min(1, up + dt / 1.1); const rise = 1 - Math.pow(1 - up, 3);
    if (still) { lon = toLon; lat = toLat; }
    else if (!grab) { // a soft spring towards the place, or the speed that the finger left
      if (Math.abs(spin) > 2) { lon += spin * dt; spin *= Math.exp(-2.2 * dt); toLon = lon; vLon = 0; next = t + 1.2; } else { const w = 1.9; vLon += ((toLon - lon) * w * w - vLon * 2 * w) * dt; lon += vLon * dt; vLat += ((toLat - lat) * w * w - vLat * 2 * w) * dt; lat += vLat * dt; }
      if (places.length > 1 && t > next && up === 1) { if (next) turnTo((look + 1) % places.length); next = t + 5.2; mark(); } else if (places.length < 2 && t > next && Math.abs(spin) <= 2 && next) { turnTo(0); next = 1e9; mark(); }
    }
    const k = ball.width / W, r = R * (0.8 + 0.2 * rise), y0 = Y + R * 0.35 * (1 - rise), o = lon * RAD, a = lat * RAD, so = Math.sin(o), co = Math.cos(o), sa = Math.sin(a), ca = Math.cos(a);
    if (gl) { gl.viewport(0, 0, ball.width, ball.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform2f(u.uC, X * k, (H - y0) * k); gl.uniform2f(u.uV, ball.width, ball.height); gl.uniform1f(u.uR, r * k); gl.uniform1f(u.uRoll, lon * 0.035); gl.uniform1f(u.uMap, ready ? 1 : 0); gl.uniform4f(u.uCam, so, co, sa, ca); for (const [n, c] of [["uW", col.w], ["uW2", col.w2], ["uL", col.l], ["uL2", col.l2]]) gl.uniform3f(u[n], c[0], c[1], c[2]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    for (const c of clouds) { const g = (c.g + t * c.v * 3.2 - (lon - 40) * 0.55) * RAD, z = Math.cos(g), x = X + Math.sin(g) * Math.cos(c.la) * 1.09 * r, y = y0 - Math.sin(c.la) * 1.09 * r; if (c.front !== z > 0) { c.front = z > 0; c.s.classList.toggle("back", !c.front); } c.s.style.transform = `translate3d(${(x - c.w / 2).toFixed(1)}px,${(y - c.w * 0.28).toFixed(1)}px,0) scale(${(0.86 + 0.14 * z) * rise})`; }
    for (const p of places) { const la = p.lat * RAD, lo = p.lon * RAD, e = [Math.sin(lo) * Math.cos(la), Math.sin(la), Math.cos(lo) * Math.cos(la)], x = e[0] * co - e[2] * so, m = e[0] * so + e[2] * co, z = e[1] * sa + m * ca; p.el.style.transform = `translate3d(${(X + x * r).toFixed(1)}px,${(y0 - (e[1] * ca - m * sa) * r).toFixed(1)}px,0) scale(${Math.max(0, Math.min(1, z * 5 - 0.4)) * rise})`; }
    if (!still || up < 1 || !ready) wake();
  };
  const wake = () => { if (!raf && !dead && seen && !document.hidden) raf = requestAnimationFrame(frame); };
  // Turning it by hand. Up and down still scrolls the page.
  host.addEventListener("pointerdown", (e) => { if (calm()) return; grab = { x: e.clientX, t: performance.now() }; spin = 0; host.setPointerCapture?.(e.pointerId); mark(); });
  host.addEventListener("pointermove", (e) => { if (!grab) return; const n = performance.now(), d = -((e.clientX - grab.x) / R) * 57; lon += d; spin = spin * 0.6 + (d / Math.max(0.008, (n - grab.t) / 1000)) * 0.4; grab = { x: e.clientX, t: n }; });
  const drop = () => { if (!grab) return; if (performance.now() - grab.t > 90) spin = 0; spin = Math.max(-420, Math.min(420, spin)); grab = null; vLon = 0; toLon = lon; next = t + 1.2; }; for (const n of ["pointerup", "pointercancel"]) host.addEventListener(n, drop);
  const ro = new ResizeObserver(size); ro.observe(host); const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = 0; wake(); }); io.observe(host);
  const vis = () => { last = 0; wake(); }, theme = matchMedia("(prefers-color-scheme:dark)"); document.addEventListener("visibilitychange", vis); theme.addEventListener("change", size); mark(); size();
  return () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener("visibilitychange", vis); theme.removeEventListener("change", size); gl?.getExtension("WEBGL_lose_context")?.loseContext(); };
}
