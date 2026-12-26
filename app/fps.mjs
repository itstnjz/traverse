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
await fps("home");
await p.locator(".field-at").tap(); await W8(1200);
await fps("sheet"); await fps("sheet, flat background",".sheet{background:#eee!important}"); await fps("sheet, no veil blur",".veil{backdrop-filter:none!important}"); await fps("sheet, no blur","*{backdrop-filter:none!important}"); await fps("sheet, no shadows","*{box-shadow:none!important}");
const turn=async(n,css,c)=>{const st=css?await p.addStyleTag({content:css}):null; if(!await p.locator(".sheet.on").count()){await p.locator(".field-at").tap();await W8(1200)} const t=Date.now(); await p.locator(".sheet.on .place",{hasText:c}).first().tap(); await p.waitForFunction(()=>!document.querySelector(".sheet.on")); const a=Date.now()-t; let k=0; const f=await p.evaluate(()=>new Promise(ok=>{let n=0,t=performance.now();const f=()=>{n++;performance.now()-t<1500?requestAnimationFrame(f):ok(n/1.5)};f()})); console.log("FPS turn",n,a,"ms, then",f.toFixed(1)); await W8(6000); if(st)await st.evaluate(x=>x.remove())};
await turn("as is","","Netherlands"); await turn("no shadows","*{box-shadow:none!important}","Sweden"); await turn("no blur","*{backdrop-filter:none!important}","Netherlands"); await turn("power no blur",".power{backdrop-filter:none!important}","Sweden");
await b.close();process.exit()