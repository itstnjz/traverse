// Data per day: counted once, over restarts of Xray, a closed app and midnight.
import test from "node:test"; import assert from "node:assert";
const box = {}; globalThis.localStorage = { getItem: (k) => box[k] ?? null, setItem: (k, v) => (box[k] = v), removeItem: (k) => delete box[k] };
const u = await import("../src/usage.js"), at = (d, h = 12) => new Date(2026, 11, d, h).getTime(), day = (d) => { const x = u.recent(1, new Date(2026, 11, d))[0]; return x.t; };
test("usage by day", () => {
  u._set({}); u.restart(); u.count(10, 100, at(1)); u.count(15, 300, at(1)); assert.deepEqual(day(1), 315);
  u.count(20, 900, at(2)); assert.deepEqual(day(2), 605, "after midnight it is the next day, also when the app was closed in between"); assert.deepEqual(day(1), 315);
  u.restart(); u.count(1, 50, at(2)); assert.deepEqual(day(2), 656, "a new start counts from zero"); u.count(0, 20, at(2)); assert.deepEqual(day(2), 676, "a restart that was missed");
  u.restart(false); u.count(5000, 90000, at(3)); assert.deepEqual(day(3), 0, "the system's VPN: the first reading is only a start"); u.count(5001, 90010, at(3)); assert.deepEqual(day(3), 11);
  const w = u.recent(7, new Date(2026, 11, 3)); assert.equal(w.length, 7); assert.equal(w[6].t, 11); assert.equal(w[4].t, 315); assert.equal(w[0].t, 0);
  const y = u.recent(30, new Date(2027, 0, 5)); assert.equal(new Set(y.map((x) => x.k)).size, 30); assert.equal(y[29].k, "2027-01-05");
});
test("the panel counts for all devices", () => {
  const today = u.dayKey(), id = "https://p/s/x", n = (k = 0) => u.recent(3)[2 - k].t; u._set({ [today]: [5, 5] }); u.restart(); assert.equal(n(), 10);
  u.server(today + ";" + (1000).toString(36) + "," + (70).toString(36), id); assert.ok(u.shared()); assert.equal(n(), 1000, "not what this device alone counted"); assert.equal(n(1), 70); assert.equal(n(2), 0);
  u.count(10, 40); assert.equal(n(), 1050, "it moves while data flows"); u.server(today + ";" + (1020).toString(36), id); assert.equal(n(), 1050, "the panel is a little late, and it does not go back"); u.server(today + ";" + (5000).toString(36), id); assert.equal(n(), 5000, "another device used some");
  u.server(today + ";3", "https://p/s/other"); assert.equal(n(), 3, "another subscription"); u.server("", "own"); assert.ok(!u.shared()); assert.equal(n(), 60);
});
