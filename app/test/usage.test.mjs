// Data per day: counted once, over restarts of Xray, a closed app and midnight.
import test from "node:test"; import assert from "node:assert";
const box = {}; globalThis.localStorage = { getItem: (k) => box[k] ?? null, setItem: (k, v) => (box[k] = v), removeItem: (k) => delete box[k] };
const u = await import("../src/usage.js"), at = (d, h = 12) => new Date(2026, 11, d, h).getTime(), day = (d) => { const x = u.recent(1, new Date(2026, 11, d))[0]; return [x.d, x.u]; };
test("usage by day", () => {
  u._set({}); u.restart(); u.count(10, 100, at(1)); u.count(15, 300, at(1)); assert.deepEqual(day(1), [300, 15]);
  u.count(20, 900, at(2)); assert.deepEqual(day(2), [600, 5], "after midnight it is the next day, also when the app was closed in between"); assert.deepEqual(day(1), [300, 15]);
  u.restart(); u.count(1, 50, at(2)); assert.deepEqual(day(2), [650, 6], "a new start counts from zero"); u.count(0, 20, at(2)); assert.deepEqual(day(2), [670, 6], "a restart that was missed");
  u.restart(false); u.count(5000, 90000, at(3)); assert.deepEqual(day(3), [0, 0], "the system's VPN: the first reading is only a start"); u.count(5001, 90010, at(3)); assert.deepEqual(day(3), [10, 1]);
  const w = u.recent(7, new Date(2026, 11, 3)); assert.equal(w.length, 7); assert.equal(w[6].t, 11); assert.equal(w[4].t, 315); assert.equal(w[0].t, 0);
  const y = u.recent(30, new Date(2027, 0, 5)); assert.equal(new Set(y.map((x) => x.k)).size, 30); assert.equal(y[29].k, "2027-01-05");
});
