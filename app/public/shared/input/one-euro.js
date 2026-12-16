// The 1€ filter (Casiez, Roussel and Vogel, CHI 2012): smooths a noisy pointer without making it lag.
// When the point is still it smooths hard (no jitter, so a hand can hold still to tap); when it moves
// fast it smooths little (the cursor keeps up). Pure, no browser needed, so it is unit-tested in Node.
//   minCutoff  Hz: lower = steadier when still
//   beta       how quickly smoothing falls away as the point speeds up: higher = less lag
//   dCutoff    Hz: smoothing of the speed estimate itself

const alpha = (cutoff, dt) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuroFilter {
  constructor({ minCutoff = 1.0, beta = 0.01, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() {
    this.x = null;
    this.dx = 0;
    this.t = null;
  }

  /** value: the new reading; tMs: its time in milliseconds. Returns the filtered value. */
  filter(value, tMs) {
    if (this.x === null || this.t === null || tMs <= this.t) {
      this.x = value;
      this.t = tMs;
      this.dx = 0;
      return value;
    }
    const dt = (tMs - this.t) / 1000;
    this.t = tMs;
    const rawDx = (value - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

/** Two 1€ filters for an (x, y) point. */
export class PointFilter {
  constructor(opts) {
    this.fx = new OneEuroFilter(opts);
    this.fy = new OneEuroFilter(opts);
  }
  reset() {
    this.fx.reset();
    this.fy.reset();
  }
  filter(x, y, tMs) {
    return [this.fx.filter(x, tMs), this.fy.filter(y, tMs)];
  }
}
