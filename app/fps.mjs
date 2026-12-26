// every screen: node v.mjs lang scheme w h [palette] [prefix]
import * as pw from "playwright-core"; import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const W=process.cwd()+"/www/",MT={".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".html":"text/html",".png":"image/png",".woff2":"font/woff2"};
const [,,lang="en",sch="light",w=390,h=844,pal="",pre="v",cb=0]=process.argv, W8=ms=>new Promise(r=>setTimeout(r,ms));
const srv=http.createServer((q,r)=>{const f=W+(q.url.split(/[?#]/)[0].slice(1)||"index.html");try{r.setHeader("content-type",MT[path.extname(f)]||"application/octet-stream");r.end(fs.readFileSync(f))}catch{r.statusCode=404;r.end()}}).listen(0); await W8(100); const port=srv.address().port;
const b=await pw.webkit.launch();
const c=await b.newContext({viewport:{width:+w,height:+h},locale:lang,colorScheme:sch,hasTouch:true,isMobile:true,deviceScaleFactor:1}),p=await c.newPage(); p.on("pageerror",e=>console.log("ERR",e.message));
if(pal)await p.addInitScript(d=>{try{localStorage.pal=d}catch{}},pal); await p.addInitScript(()=>{});
await p.route("https://speed.cloudflare.com/**",async q=>{const u=q.request().url(),hd={"access-control-allow-origin":"*","access-control-expose-headers":"cf-meta-ip,cf-meta-colo","cf-meta-ip":"203.0.113.21","cf-meta-colo":"IST"};if(u.includes("bytes=0")){await W8(20+Math.random()*14);return q.fulfill({headers:hd,body:""}).catch(()=>{})}await W8(150+Math.random()*500);q.fulfill({headers:hd,body:u.includes("__up")?"":Buffer.alloc(9e5)}).catch(()=>{})});
const s=async n=>p.screenshot({path:`shots-${pre}-${n}.png`});

await p.goto(`http://localhost:${port}/`);await W8(3000);await p.click(".slide");await W8(700);await p.fill(".field input","https://example.com/s/demo"); await p.click(".btn"); await p.waitForSelector(".power"); await W8(1500); await p.locator(".power").click(); await W8(6500);
const fps=async(n,css)=>{const st=css?await p.addStyleTag({content:css}):null;await W8(400);const r=await p.evaluate(()=>new Promise(ok=>{let n=0,t=performance.now();const f=()=>{n++;performance.now()-t<4000?requestAnimationFrame(f):ok(n/4)};f()}));console.log('FPS',n,r.toFixed(1));if(st)await st.evaluate(x=>x.remove())};
console.log(await p.evaluate(()=>{const c=document.querySelector(".globe canvas")||document.querySelector("canvas"),r=c.getBoundingClientRect();return [c.width,c.height,r.height]}));
await fps("as is");await fps("no power blur",".power{backdrop-filter:none!important}");await fps("link and label without",".link,.spot span{backdrop-filter:none!important}");await fps("power blur 6",".power{backdrop-filter:blur(6px)!important}");await fps("no blur at all","*{backdrop-filter:none!important}");await fps("no frost",".base{background:#fff!important}");await fps("no shadows","*{box-shadow:none!important}");await fps("as is");
await b.close();process.exit()