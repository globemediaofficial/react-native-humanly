export interface Point { x: number; y: number }
export interface Box extends Point { width: number; height: number }

export function faceInFrame(box: Box, width: number, height: number) {
  const { x, y, width: w, height: h } = box;
  if (!(w > 0 && h > 0 && width > 0 && height > 0)) return false;
  const visibleWidth = Math.min(width, x + w) - Math.max(0, x);
  const visibleHeight = Math.min(height, y + h) - Math.max(0, y);
  return visibleWidth > 0 && visibleHeight > 0 && visibleWidth * visibleHeight >= w * h * 0.65;
}

export function handInFrame(points: readonly Point[]) {
  const inside = (p: Point) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  return points.length === 21 && points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))
    && Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y) > 0
    && [5, 9, 13, 17].every(i => inside(points[i])) && points.filter(inside).length >= 16;
}

/** Use a monotonic clock. Poll expired() even when native callbacks stop. */
export class TrackingWindow {
  private last: number | undefined;
  private missing = false;
  private elapsed = 0;
  private identity?: number;
  readonly graceMs: number;

  constructor(graceMs = 350) {
    if (!Number.isFinite(graceMs) || graceMs <= 0) throw new Error("Invalid grace interval");
    this.graceMs = graceMs;
  }

  get armed() { return this.last !== undefined; }

  expired(now: number) {
    return this.last !== undefined && (now - this.last >= this.graceMs || now < this.last);
  }

  observe(now: number, visible: boolean, identity?: number) {
    if (!Number.isFinite(now) || this.expired(now) ||
        (visible && identity != null && this.identity != null && this.identity !== identity)) {
      return { state: "lost" } as const;
    }
    if (!visible) {
      this.missing = true;
      return { state: "paused" } as const;
    }
    if (this.last !== undefined && !this.missing) this.elapsed += Math.min(now - this.last, 120);
    this.last = now;
    this.missing = false;
    if (identity != null) this.identity = identity;
    return { state: "visible", time: this.elapsed } as const;
  }
}

/** Filter display coordinates only. Inputs are normalized to preview size. */
export class PreviewFilter {
  private previous = new Map<string, Point>();
  private last = 0;

  update(points: Record<string, Point>, now: number) {
    const dt = now - this.last;
    const next = new Map<string, Point>();
    for (const [key, point] of Object.entries(points)) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      const prev = this.previous.get(key);
      if (!prev || dt <= 0 || dt > 220) {
        next.set(key, point);
        continue;
      }
      const dx = point.x - prev.x, dy = point.y - prev.y;
      const motion = Math.min(1, Math.hypot(dx, dy) / 0.045);
      const alpha = 1 - Math.exp(-dt / (90 - 76 * motion));
      next.set(key, { x: prev.x + alpha * dx, y: prev.y + alpha * dy });
    }
    this.last = now;
    this.previous = next;
    return Object.fromEntries(next) as Record<string, Point>;
  }
}
