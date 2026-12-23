import type { Challenge } from "../../core/types";

export interface HandPoint {
  x: number;
  y: number;
}

export interface HandPinchState {
  target: 8 | 12 | 16 | 20 | null;
  progress: number;
  hint: string;
  complete: boolean;
  /** Time the successful pinch hold began, used as evidence start. */
  holdStartedAt: number | null;
  /** Time the open-hand preparation began for this challenge. */
  challengeStartedAt: number | null;
}

const TIPS = [8, 12, 16, 20] as const;
const PIPS = [6, 10, 14, 18] as const;
const NAMES: Record<number, string> = {
  8: "index",
  12: "middle",
  16: "ring",
  20: "little",
};

type Phase = "idle" | "stable" | "approach" | "hold" | "complete";

function dist(a: HandPoint, b: HandPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function palm(points: HandPoint[]) {
  return dist(points[0], points[9]);
}

function gap(points: HandPoint[], target: number, scale: number) {
  return dist(points[4], points[target]) / scale;
}

function openHand(points: HandPoint[], scale: number) {
  return TIPS.every((tip) => gap(points, tip, scale) > 0.6);
}

function extended(points: HandPoint[]) {
  return TIPS.every((tip, index) => dist(points[tip], points[0]) > dist(points[PIPS[index]], points[0]));
}

function nearThumb(points: HandPoint[], scale: number, target: number) {
  return TIPS.filter((tip) => tip !== target).some((tip) => gap(points, tip, scale) < 0.32);
}

export function targetFingerForChallenge(challenge: Challenge): 8 | 12 | 16 | 20 | null {
  const parameters = challenge.parameters;
  if ("targetFinger" in parameters) {
    const finger = parameters.targetFinger;
    if (finger === 8 || finger === 12 || finger === 16 || finger === 20) return finger;
  }
  switch (challenge.type) {
    case "pinch_index":
      return 8;
    case "pinch_middle":
      return 12;
    case "pinch_ring":
      return 16;
    case "pinch_little":
      return 20;
    default:
      return null;
  }
}

/**
 * Checks the pinch requested by a local hand challenge.
 * The user holds an open hand steady, then pinches the thumb to the
 * finger named by the challenge and holds it for the required duration.
 */
export class HandPinchEvaluator {
  private phase: Phase = "idle";
  private target: 8 | 12 | 16 | 20 | null = null;
  private requiredDuration = 500;
  private stableStart: number | null = null;
  private holdStart: number | null = null;
  private challengeStartedAt: number | null = null;
  private lastTime: number | null = null;
  private lastPoints: HandPoint[] | null = null;
  private progress = 0;
  private hint = "Show open hand";

  setChallenge(challenge: Challenge): void {
    this.target = targetFingerForChallenge(challenge);
    this.requiredDuration = Math.max(1, challenge.requiredDuration);
    this.resetProgress();
  }

  update(time: number, points: readonly HandPoint[]): HandPinchState {
    if (this.target === null || this.phase === "complete") return this.snapshot();

    if (!Number.isFinite(time)) {
      this.resetProgress();
      return this.snapshot();
    }
    if (
      points.length !== 21 ||
      !points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    ) {
      this.resetProgress();
      return this.snapshot();
    }
    if (this.lastTime !== null && (time < this.lastTime || time - this.lastTime > 180)) {
      this.resetProgress();
      return this.snapshot();
    }

    const scale = palm(points as HandPoint[]);
    if (!(scale > 0)) {
      this.resetProgress();
      return this.snapshot();
    }
    // iOS reports preview pixels; Android reports normalized coordinates.
    // Compare palm size in the same units by requiring a minimum relative size
    // only when coordinates are in pixels.
    const normalized = points.every((point) => Math.abs(point.x) <= 1.5 && Math.abs(point.y) <= 1.5);
    if (!normalized && scale < 35) {
      this.resetProgress();
      return this.snapshot();
    }

    if (this.lastPoints) {
      let maxMove = 0;
      for (let i = 0; i < points.length; i++) {
        const movement = dist(points[i], this.lastPoints[i]) / scale;
        if (movement > maxMove) maxMove = movement;
      }
      if (this.phase === "idle") {
        if (maxMove > 0.17) this.stableStart = null;
      } else if (maxMove > 0.7) {
        this.resetProgress();
        return this.snapshot();
      }
    }

    this.lastTime = time;
    this.lastPoints = points.map((point) => ({ x: point.x, y: point.y }));
    if (this.challengeStartedAt === null) this.challengeStartedAt = time;

    const target = this.target;
    const name = NAMES[target];

    if (this.phase === "idle") {
      if (openHand(points as HandPoint[], scale) && extended(points as HandPoint[])) {
        if (this.stableStart === null) {
          this.stableStart = time;
          this.hint = "Hold steady...";
        } else if (time - this.stableStart >= 400) {
          this.phase = "stable";
          this.stableStart = null;
          this.hint = `Extend ${name}`;
        }
      } else {
        this.stableStart = null;
        this.hint = "Show open hand";
      }
    } else if (this.phase === "stable") {
      const distance = gap(points as HandPoint[], target, scale);
      if (distance >= 0.24 && distance <= 0.6) {
        this.phase = "approach";
        this.hint = `Pinch ${name}`;
      }
    } else if (this.phase === "approach") {
      const distance = gap(points as HandPoint[], target, scale);
      if (distance > 0.6) {
        this.phase = "stable";
        this.hint = `Extend ${name}`;
      } else if (distance >= 0.24) {
        if (nearThumb(points as HandPoint[], scale, target)) {
          this.resetProgress();
          return this.snapshot();
        }
      } else if (nearThumb(points as HandPoint[], scale, target)) {
        this.resetProgress();
        return this.snapshot();
      } else {
        this.phase = "hold";
        this.holdStart = time;
        this.progress = 0;
        this.hint = `Hold ${name}`;
      }
    } else if (this.phase === "hold") {
      const distance = gap(points as HandPoint[], target, scale);
      if (distance > 0.28) {
        this.phase = "approach";
        this.holdStart = null;
        this.progress = 0;
        this.hint = `Pinch ${name}`;
      } else if (nearThumb(points as HandPoint[], scale, target)) {
        this.resetProgress();
        return this.snapshot();
      } else {
        this.progress = Math.min((time - (this.holdStart ?? time)) / this.requiredDuration, 1);
        this.hint = `Hold ${Math.round(this.progress * 100)}%`;
        if (this.progress >= 1) {
          this.phase = "complete";
          this.hint = "Complete!";
        }
      }
    }

    return this.snapshot();
  }

  resetProgress(): void {
    this.phase = "idle";
    this.stableStart = null;
    this.holdStart = null;
    this.lastTime = null;
    this.lastPoints = null;
    this.progress = 0;
    this.hint = "Show open hand";
  }

  private snapshot(): HandPinchState {
    return {
      target: this.target,
      progress: this.progress,
      hint: this.hint,
      complete: this.phase === "complete",
      holdStartedAt: this.holdStart,
      challengeStartedAt: this.challengeStartedAt,
    };
  }
}
