export class Spring { // exact critically damped spring, independent of frame rate
  constructor(x, w = 9) { this.x = x; this.v = 0; this.to = x; this.w = w; }
  step(dt) { const d = this.x - this.to, e = Math.exp(-this.w * dt), k = (this.v + this.w * d) * dt; this.v = (this.v - this.w * k) * e; this.x = this.to + (d + k) * e; return this.x; }
  get still() { return Math.abs(this.x - this.to) < 0.0005 && Math.abs(this.v) < 0.0005; }
}
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
