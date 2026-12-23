export interface Point {
  x: number;
  y: number;
}
export interface GestureState {
  target: number | null;
  progress: number;
  hint: string;
}

const TIPS = [8, 12, 16, 20] as const;
const PIPS = [6, 10, 14, 18] as const;
const NAMES: Record<number, string> = {
  4: "thumb",
  8: "index",
  12: "middle",
  16: "ring",
  20: "pinky",
};

type Phase = "idle" | "stable" | "approach" | "hold" | "complete";

function dist(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function palm(p: Point[]) {
  return dist(p[0], p[9]);
}
function gap(p: Point[], t: number, s: number) {
  return dist(p[4], p[t]) / s;
}
function openHand(p: Point[], s: number) {
  return TIPS.every((t) => gap(p, t, s) > 0.6);
}
function extended(p: Point[]) {
  return TIPS.every((t, i) => dist(p[t], p[0]) > dist(p[PIPS[i]], p[0]));
}
function nearThumb(p: Point[], s: number, tgt: number) {
  return TIPS.filter((t) => t !== tgt).some((t) => gap(p, t, s) < 0.32);
}

export class GestureStateMachine {
  private phase: Phase = "idle";
  private target: number | null = null;
  private remembered: number | null = null;
  private stableStart: number | null = null;
  private holdStart: number | null = null;
  private lastTime: number | null = null;
  private lastPts: Point[] | null = null;
  private progress = 0;
  private hint = "Show open hand";

  update(time: number, points: Point[]): GestureState {
    if (!Number.isFinite(time)) {
      this.reset();
      return this.snap();
    }
    if (
      !points ||
      points.length !== 21 ||
      !points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    ) {
      this.reset();
      return this.snap();
    }
    if (this.lastTime !== null && time < this.lastTime) {
      this.reset();
      return this.snap();
    }
    if (this.lastTime !== null && time - this.lastTime > 180) {
      this.reset();
      return this.snap();
    }
    const s = palm(points);
    if (s < 35) {
      this.reset();
      return this.snap();
    }
    if (this.lastPts) {
      let maxMove = 0;
      for (let i = 0; i < points.length; i++) {
        const d = dist(points[i], this.lastPts[i]) / s;
        if (d > maxMove) maxMove = d;
      }
      if (this.phase === "idle") {
        if (maxMove > 0.17) this.stableStart = null;
      } else if (maxMove > 0.7) {
        this.reset();
        return this.snap();
      }
    }
    this.lastTime = time;
    this.lastPts = points;

    if (this.phase === "idle") {
      if (openHand(points, s) && extended(points)) {
        if (this.stableStart === null) {
          this.stableStart = time;
          this.hint = "Hold steady...";
        } else if (time - this.stableStart >= 400) {
          this.phase = "stable";
          const pool = TIPS.filter((t) => t !== this.remembered);
          this.target = pool[Math.floor(Math.random() * pool.length)];
          this.remembered = null;
          this.stableStart = null;
          this.hint = `Extend ${NAMES[this.target]}`;
        }
      } else {
        this.stableStart = null;
        this.hint = "Show open hand";
      }
    } else if (this.phase === "stable") {
      const g = gap(points, this.target!, s);
      if (g >= 0.24 && g <= 0.6) {
        this.phase = "approach";
        this.hint = `Pinch ${NAMES[this.target!]}`;
      }
    } else if (this.phase === "approach") {
      const g = gap(points, this.target!, s);
      if (g > 0.6) {
        this.phase = "stable";
        this.hint = `Extend ${NAMES[this.target!]}`;
      } else if (g >= 0.24) {
        if (nearThumb(points, s, this.target!)) {
          this.reset();
          return this.snap();
        }
      } else if (g <= 0.23) {
        if (nearThumb(points, s, this.target!)) {
          this.reset();
          return this.snap();
        }
        this.phase = "hold";
        this.holdStart = time;
        this.progress = 0;
        this.hint = `Hold ${NAMES[this.target!]}`;
      }
    } else if (this.phase === "hold") {
      const g = gap(points, this.target!, s);
      if (g > 0.23) {
        this.phase = "approach";
        this.holdStart = null;
        this.progress = 0;
        this.hint = `Pinch ${NAMES[this.target!]}`;
      } else if (nearThumb(points, s, this.target!)) {
        this.reset();
        return this.snap();
      } else {
        this.progress = Math.min((time - this.holdStart!) / 500, 1);
        this.hint = `Hold ${Math.round(this.progress * 100)}%`;
        if (this.progress >= 1) {
          this.phase = "complete";
          this.hint = "Complete!";
        }
      }
    }
    return this.snap();
  }

  reset(): void {
    if (this.target !== null) this.remembered = this.target;
    this.phase = "idle";
    this.target = null;
    this.stableStart = null;
    this.holdStart = null;
    this.lastTime = null;
    this.lastPts = null;
    this.progress = 0;
    this.hint = "Show open hand";
  }

  private snap(): GestureState {
    return { target: this.target, progress: this.progress, hint: this.hint };
  }
}
