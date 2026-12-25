// The iPhone Home Screen app against stand-ins: connecting, stopping, another location, and everything that can go wrong.
// CHROME=path node test/clip.mjs, or ENGINE=webkit for the engine that iPhones use.
import { open, st, b, s, n } from "./clip-phone.mjs"; const OUT=process.env.SHOT||"/tmp/clip";import fs from "node:fs";fs.mkdirSync(OUT,{recursive:true}); let bad=0; const ok=(t,v,x="")=>{console.log(v?"ok  ":"FAIL",t,v?"":x);if(!v)bad++},W=ms=>new Promise(r=>setTimeout(r,ms));
const back=async p=>p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
const p=await open(); await p.waitForSelector(".power.off",{timeout:15000}); await p.waitForFunction(()=>!document.getElementById("boot")); await W(1500);
ok("opens as the app, no start screen",await p.locator(".slide").count()===0); ok("real address shown",/5\.160\.139\.27/.test(await p.innerText(".link")),await p.innerText(".link"));
await p.screenshot({path:OUT+"/h-off.png"}); await p.click(".power"); await W(500); ok("connecting",await p.locator(".power.connecting").count()===1); await p.waitForSelector(".power.on",{timeout:15000}); ok("connected through the trigger",n().knocks>=1);
await W(7000); const u=await p.innerText(".usage"); ok("speed and usage from the server",/Mbps/.test(u)&&!/^\s*0 (GB|MB)/m.test(u.split("\n")[1]||""),u); console.log("    ",u.replace(/\n+/g," | ")); ok("location field",/Frankfurt|Fastest/.test(await p.innerText(".field-at")),await p.innerText(".field-at")); ok("pin over the place",+(await p.evaluate(()=>document.querySelector(".spot").style.opacity))>.9&&/Frankfurt/.test(await p.innerText(".spot")));
await p.screenshot({path:OUT+"/h-on.png"});
await p.click(".link"); await W(700); const d=await p.innerText(".sheet.on"); ok("details",/203\.0\.113\.21/.test(d)&&/IKEv2/.test(d)&&/Uploaded/.test(d),d); await p.screenshot({path:OUT+"/h-det.png"}); await p.keyboard.press("Escape"); await W(400);
// another location: guide, then the tick is moved in Settings
await p.click(".field-at"); await W(900); await p.screenshot({path:OUT+"/h-places.png"}); await p.locator(".sheet.on .place",{hasText:"United States"}).click(); await W(900); const g=await p.innerText(".sheet.on"); ok("guide to New York",/New York/.test(g)&&/Frankfurt/.test(g),g); await p.screenshot({path:OUT+"/h-guide.png"});
st.tick=2; st.on=false; await back(p); await p.waitForSelector(".power.connecting",{timeout:9000}); await p.waitForSelector(".power.on",{timeout:15000}); await W(5000); ok("connects by itself after Settings",/New York/.test(await p.innerText(".link, .spot >> nth=0"))||/New York/.test(await p.innerText(".spot")),await p.innerText(".spot")); ok("guide closed",await p.locator(".sheet.on").count()===0);
// came back without moving the tick, old one still on
await p.click(".field-at"); await W(700); await p.locator(".sheet.on .place",{hasText:"Netherlands"}).click(); await W(600); await back(p); await W(5200); ok("no tick moved: still connected, guide again",await p.locator(".power.on").count()===1&&/Amsterdam/.test(await p.innerText(".sheet.on").catch(()=>"")),await p.locator(".power").getAttribute("class")); await p.locator(".sheet.on .btn").first().click(); await W(500);
// off
await p.click(".power"); await p.waitForSelector(".power.off"); await W(2500); ok("disconnected on the server",!st.on&&n().offs>=1); ok("still off",await p.locator(".power.off").count()===1);
// started and stopped in the iPhone's Settings
st.on=true; st.t0=Date.now()-65000; await back(p); await p.waitForSelector(".power.on",{timeout:9000}); ok("follows Settings: on",/00:01:0/.test(await p.innerText(".info p")),await p.innerText(".info p")); st.on=false; await p.waitForSelector(".power.off",{timeout:14000}); ok("follows Settings: off",true);
// does not start
st.works=false; await p.click(".power"); await p.waitForSelector(".power.error",{timeout:25000}); await W(600); ok("says why it did not start",/didn't start/.test(await p.innerText(".sheet.on"))); await p.screenshot({path:OUT+"/h-tick.png"}); await p.locator(".sheet.on .btn").first().click(); await W(500); st.works=true;
// cancel while connecting
st.works=false; await p.click(".power"); await W(1500); await p.click(".power"); await W(2500); ok("cancelled",await p.locator(".power.off").count()===1); st.works=true;
// does not stop
await p.click(".power"); await p.waitForSelector(".power.on",{timeout:15000}); st.ends=false; await p.click(".power"); await W(13500); ok("says when it did not stop",await p.locator(".power.on").count()===1&&/still connected/.test(await p.innerText(".sheet.on"))); await p.locator(".sheet.on .btn").first().click(); st.ends=true; await W(400);
// server unreachable for a while: stays as it is
st.down=true; await W(7000); ok("server away: nothing breaks",await p.locator(".power.on").count()===1); st.down=false; await W(1500);
await p.click(".t-gear"); await W(700); const t=await p.innerText(".page.on"); ok("settings without dead rows",!/DNS|Websites|Your own configs|Replace link/.test(t)&&/Colors/.test(t),t); await p.screenshot({path:OUT+"/h-set.png"});
await p.locator(".row",{hasText:"shortcut"}).click(); await W(700); ok("shortcut steps",/Set VPN/.test(await p.innerText(".sheet.on"))); await p.keyboard.press("Escape"); await W(500); await p.locator(".row",{has:p.locator(".five")}).click(); await W(800); await p.locator(".sheet.on .swatch").nth(4).click(); await W(500); ok("colors change",await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue("--page").trim())==="#10232b"); await p.locator(".sheet.on .swatch").nth(0).click(); await p.keyboard.press("Escape"); await W(400);
await p.locator(".page.on .seg button",{hasText:"فارسی"}).click(); await W(900); ok("Persian in Kalameh",await p.evaluate(async()=>{await document.fonts.ready;return [...document.fonts].some(f=>f.family==="Kalameh"&&f.status==="loaded")})); await p.click(".t-home"); await W(1200); await p.screenshot({path:OUT+"/h-fa.png"}); await p.click(".t-globe"); await W(700); await p.click(".t-speed"); await W(700); await p.screenshot({path:OUT+"/h-speed.png"});
ok("no errors",!p.errs.length,p.errs.join("\n")); await p.close(); 
// plan ended
st.on=false; st.can=false; const e=await open(); await e.waitForSelector(".power.off",{timeout:15000}); await W(2500); await e.click(".power"); await W(900); ok("ended plan says so",/ended/.test(await e.innerText(".info")),await e.innerText(".info")); await e.screenshot({path:OUT+"/h-end.png"}); ok("no errors (ended)",!e.errs.length,e.errs.join()); await e.close(); st.can=true;
// install page, and opening without the server from the kept copy
for(const [l,c] of [["en","light"],["fa","dark"]]){const i=await open({lang:l,sch:c,app:0}); await W(3500); await i.screenshot({path:OUT+`/h-get-${l}.png`,fullPage:true}); ok("install page "+l,await i.locator('a[href$="/traverse.mobileconfig?l='+l+'"]').count()===1&&!i.errs.length,i.errs.join()); await i.close()}
const o=await open({sw:"allow"}); await o.waitForSelector(".power.off",{timeout:15000}); await W(3500); await o.reload(); await W(3500); st.down=true; await o.reload(); await o.waitForSelector(".power",{timeout:20000}).catch(()=>{}); ok("opens while the server is blocked",await o.locator(".power").count()===1); st.down=false;
console.log(bad?"BAD "+bad:"ALL OK"); await b.close(); s.close(); process.exit(bad?1:0);
