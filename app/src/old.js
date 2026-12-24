// What older web engines lack. Android 10 phones that never update their WebView still have Chrome 74.
globalThis.oldEngine = /Android/.test(navigator.userAgent) && +(navigator.userAgent.match(/Chrome\/(\d+)/) || [0, 99])[1] < 84;
if (typeof structuredClone !== "function") globalThis.structuredClone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
if (typeof ResizeObserver !== "function") globalThis.ResizeObserver = class { constructor(f) { this.f = () => f(); } observe() { addEventListener("resize", this.f); setTimeout(this.f); } disconnect() { removeEventListener("resize", this.f); } };
if (!Element.prototype.replaceChildren) Element.prototype.replaceChildren = function (...a) { this.textContent = ""; this.append(...a); };
