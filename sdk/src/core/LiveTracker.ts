import { FaceChallengeEvaluator, toFaceDetection, type FaceObservation } from "../engines/face/FaceChallengeEvaluator";
import { HandPinchEvaluator } from "../engines/hand/HandPinchEvaluator";
import { faceInFrame, handInFrame, PreviewFilter, TrackingWindow } from "./Tracking";
import type { Challenge } from "./types";

/** One tracker per session. Loss is terminal, including a changed native face ID. */
export class LiveTracker {
  private readonly window: TrackingWindow;
  private readonly filter = new PreviewFilter();
  private readonly face: FaceChallengeEvaluator;
  private readonly hand = new HandPinchEvaluator();
  private lost = false;
  private readonly mirrored: boolean;
  private readonly mirrorRoll: boolean;
  private mode?: "hand" | "face";

  constructor(options: { mirrored?: boolean; mirrorRoll?: boolean; graceMs?: number } = {}) {
    this.mirrored = !!options.mirrored;
    this.mirrorRoll = options.mirrorRoll ?? this.mirrored;
    this.window = new TrackingWindow(options.graceMs);
    this.face = new FaceChallengeEvaluator(this.mirrored, this.mirrorRoll);
  }

  setChallenge(challenge: Challenge) {
    const mode = challenge.type.startsWith("pinch_") ? "hand" : "face";
    if (this.lost || (this.mode && this.mode !== mode)) throw new Error("Start a new tracker");
    this.mode = mode;
    if (mode === "face") this.face.setChallenge(challenge);
    else this.hand.setChallenge(challenge);
  }

  private lose() {
    this.lost = true;
    this.face.reset();
    this.hand.resetProgress();
    return { state: "lost" } as const;
  }

  expired(now: number) {
    if (!this.lost && this.window.expired(now)) this.lose();
    return this.lost;
  }

  observeFace(now: number, faces: readonly FaceObservation[], width: number, height: number) {
    if (this.mode !== "face") throw new Error("Set a face challenge first");
    if (this.lost) return this.lose();
    if (faces.length > 1 && this.window.armed) return this.lose();
    const visible = faces.length === 1 && faceInFrame(faces[0].bounds, width, height);
    const sample = this.window.observe(now, visible, faces[0]?.trackingId);
    if (sample.state === "lost") return this.lose();
    if (sample.state === "paused") return sample;
    return {
      state: "visible" as const,
      display: toFaceDetection(faces, width, height, this.filter, now, this.mirrored, this.mirrorRoll),
      observedMs: sample.time,
      challenge: this.face.update(sample.time, faces),
    };
  }

  observeHand(now: number, points: readonly { x: number; y: number }[], width: number, height: number) {
    if (this.mode !== "hand") throw new Error("Set a hand challenge first");
    if (this.lost) return this.lose();
    const sample = this.window.observe(now, width > 0 && height > 0 && handInFrame(points));
    if (sample.state === "lost") return this.lose();
    if (sample.state === "paused") return sample;
    const pixels = points.map(p => ({ x: p.x * width, y: p.y * height }));
    const filtered = this.filter.update(Object.fromEntries(points.map((p, i) => [i, p])), now);
    return {
      state: "visible" as const,
      display: points.map((_, i) => filtered[i]),
      observedMs: sample.time,
      challenge: this.hand.update(sample.time, pixels),
    };
  }
}
