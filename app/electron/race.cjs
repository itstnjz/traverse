// Measures how fast each route really downloads: a short download through every one, one after the other.
const net = require("node:net"), tls = require("node:tls");
const HOST = "speed.cloudflare.com";
/** Bytes per second through the route that `user` names, or 0. */
function lane(port, user, pass, ms, cap) {
  return new Promise((done) => {
    let bytes = 0, first = 0, last = 0, over = false; const socks = [];
    const end = () => { if (over) return; over = true; clearTimeout(stop); socks.forEach((s) => s.destroy()); done(first && last > first ? Math.round(bytes / ((last - first) / 1000)) : 0); };
    const stop = setTimeout(end, ms + 2500); let left = 3;
    for (let i = 0; i < 3; i++) {
      const s = net.connect(port, "127.0.0.1"); socks.push(s); const bad = () => { if (!--left) end(); }; s.once("error", bad);
      s.write(`CONNECT ${HOST}:443 HTTP/1.1\r\nHost: ${HOST}:443\r\nProxy-Authorization: Basic ${Buffer.from(user + ":" + pass).toString("base64")}\r\n\r\n`);
      s.once("data", (d) => {
        if (!/^HTTP\/1\.[01] 200/.test(d.toString("latin1"))) return bad();
        const t = tls.connect({ socket: s, servername: HOST }, () => t.write(`GET /__down?bytes=${cap} HTTP/1.1\r\nHost: ${HOST}\r\nUser-Agent: Mozilla/5.0\r\nAccept: */*\r\nConnection: close\r\n\r\n`));
        t.once("error", bad); let ok = null;
        t.on("data", (d) => { if (ok === null) { ok = /^HTTP\/1\.1 200/.test(d.toString("latin1", 0, 15)); if (!ok) return bad(); } const now = Date.now(); if (!first) { first = now; clearTimeout(stop0); setTimeout(end, ms); } bytes += d.length; last = now; if (bytes >= cap) end(); });
      });
    }
    const stop0 = setTimeout(() => { if (!first) end(); }, 2500);
  });
}
module.exports = async (port, pass, users, { ms = 1100, cap = 8e6 } = {}) => { const out = []; for (const u of users) out.push(await lane(port, u, pass, ms, cap)); return out; };
