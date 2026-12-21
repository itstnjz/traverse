const { contextBridge, ipcRenderer: i } = require("electron");
const c = (n) => (...a) => i.invoke("t:" + n, ...a);
contextBridge.exposeInMainWorld("traverse", { platform: process.platform, fetchText: c("fetchText"), ping: c("ping"), ports: c("ports"), start: c("start"), stop: c("stop"), status: c("status"), metrics: c("metrics"), clipboard: c("clipboard"), testRoute: c("testRoute"), openUrl: c("openUrl"), theme: c("theme"), onChange: (f) => { i.on("t:state", (_, x) => f(x)); }, back() {}, exit() {} });
