import { VerificationFlow } from "../core/LocalVerificationFlow";
import { LiveTracker } from "../core/LiveTracker";
import { RemoteChallengeProvider, type BackendOptions, type PlannedProvider, type VerificationResult } from "../core/ChallengeProvider";
import type { Challenge } from "../core/types";
import type { FaceDetection, FaceObservation } from "../engines/face/FaceChallengeEvaluator";
import type { Point } from "../core/Tracking";

import { compareEmbeddings } from "../profile/alignment";
export type VerificationMode = "face" | "hand" | "liveness";
export interface ProfileCapture {
  video?: BackendOptions["profileVideo"];
  reference?: () => Promise<Float32Array>;
  capture: () => Promise<Float32Array|string>;
}
export type VerificationSource =
  | { backend?: never; provider?: PlannedProvider }
  | { backend: BackendOptions; provider?: never };
export type SessionOptions = VerificationSource & {
  mode: VerificationMode;
  /** Fresh, single-use authorization from the integrating app server. */
  verificationRequest?: string | (() => string | Promise<string>);
  profile?: ProfileCapture;
  mirrored?: boolean;
  mirrorRoll?: boolean;
  graceMs?: number;
};
export interface VerificationState {
  phase: "ready" | "starting" | "active" | "submitting" | "pending" | "finished" | "error";
  challenge?: Challenge;
  total: number;
  progress: number;
  hint: string;
  result?: VerificationResult;
  detection?: FaceDetection | null;
  points?: Point[];
  present?: boolean;
}
export const initialState: VerificationState = { phase: "ready", total: 0, progress: 0, hint: "" };

/** A single attempt owns its flow, tracker and all asynchronous callbacks. */
export class VerificationAttempt {
  private readonly flow: VerificationFlow;
  private readonly tracker: LiveTracker;
  private state = initialState;
  private disposed = false;
  private started = false;
  private reference?: Float32Array;
  private readonly options: SessionOptions;
  private readonly publish: (state: VerificationState) => void;
  private readonly restart: () => void;
  private recordingState: "idle" | "starting" | "ready" = "idle";
  private readonly profileVideo?: BackendOptions["profileVideo"];

  constructor(options: SessionOptions, publish: (state: VerificationState) => void, restart: () => void) {
    this.options = options;
    this.publish = publish;
    this.restart = restart;
    if (options.mode === "face" && (!options.profile || options.provider ||
        (!options.backend && !options.profile.reference))) throw Error("Profile source required");
    const profileVideo = options.mode === "face" && options.backend ? options.profile?.video : undefined;
    this.profileVideo = profileVideo;
    if (options.mode === "face" && options.backend && !profileVideo) throw Error("Profile video required");
    if (options.verificationRequest !== undefined && !options.backend) throw Error("Signed requests require a backend");
    const rawVideo = options.profile?.video;
    const wrappedVideo: BackendOptions["profileVideo"] = rawVideo ? { start: () => rawVideo.start(), mark: () => rawVideo.mark(), dispose: () => rawVideo.dispose(), finish: async () => { const body = await rawVideo.finish(); if (!this.disposed) this.emit({ ...initialState, phase: "pending", hint: "Checking your video…" }); return body; } } : undefined;
    const source = options.backend ? new RemoteChallengeProvider({ ...options.backend, verificationRequest: options.verificationRequest ?? options.backend.verificationRequest, profileVideo: options.mode === "face" ? wrappedVideo : undefined, handVideo: options.mode === "hand" ? wrappedVideo : undefined }) : options.provider;
    this.flow = new VerificationFlow(options.mode === "hand" ? "hand" : "face", source);
    this.tracker = new LiveTracker({ mirrored: options.mirrored, mirrorRoll: options.mirrorRoll,
      graceMs: options.graceMs ?? (options.mode !== "hand" ? 500 : 350) });
  }

  get currentType() { return this.state.challenge?.type; }

  private emit(state: VerificationState) {
    if (this.disposed) return;
    this.state = state;
    this.publish(state);
  }

  handCameraStarted() {
    if (this.options.mode !== "hand" || !this.options.backend || this.disposed ||
        this.recordingState !== "idle" || this.state.phase !== "active") return;
    this.recordingState = "starting";
    void this.options.profile!.video!.start().then(() => {
      if (this.disposed) return;
      this.recordingState = "ready";
    }).catch(() => { this.fail("Could not start video recording."); });
  }

  private issue(challenge: Challenge) {
    this.tracker.setChallenge(this.options.mode==="hand" && this.options.backend ? {...challenge,requiredDuration:Math.max(challenge.requiredDuration+300,1150)} : challenge);
    this.emit({ phase: "active", challenge, total: this.flow.totalCount, progress: 0,
      hint: this.options.mode !== "hand" ? "Center your face in the camera" : "Show an open hand" });
  }

  async start() {
    if (this.started || this.disposed) return;
    this.started = true;
    this.emit({ ...initialState, phase: "starting", hint: "Preparing your check…" });
    try {
      if (this.options.mode === "face" && !this.options.backend) {
        try {
          const ref = await this.options.profile!.reference!();
          if (this.disposed) return;
          if (!compareEmbeddings(ref,ref)) throw Error("Invalid reference");
          this.reference = ref;
        } catch { this.fail("Could not read the profile photo. Use a clear picture of one face."); return; }
      }
      const challenge = await this.flow.start();
      if (!this.disposed) this.issue(challenge);
    } catch { this.fail("Could not start verification. Please try again."); }
  }

  fail(message: string) {
    if (this.disposed || this.state.phase === "finished") return;
    this.emit({ ...initialState, phase: "error", hint: message });
    this.dispose();
  }

  private lost() {
    if (this.disposed) return;
    this.dispose();
    this.restart();
  }

  tick(now: number) {
    if (this.state.phase === "pending") return;
    if (this.options.mode === "hand" && this.recordingState === "ready" &&
        this.state.phase === "submitting") return;

    if (this.options.mode === "face" && this.recordingState !== "idle" &&
        this.state.phase === "submitting" &&
        (this.state.challenge!.sequenceIndex + 1) === this.state.total) return;
    if (this.disposed || !this.state.challenge) return;
    if (this.tracker.expired(now)) this.lost();
    else if (Date.now() >= Date.parse(this.state.challenge.expiresAt)) this.fail("This step expired. Start again.");
  }

  face(now: number, faces: readonly FaceObservation[], width: number, height: number) {
    if (this.options.mode === "hand" || !this.state.challenge || this.disposed) return;
    if (this.recordingState !== "idle" && !this.options.backend) return;
    const profileVideo = this.profileVideo;
    if (profileVideo !== undefined && this.recordingState === "idle" && faces.length === 1) {
      this.recordingState = "starting";
      void profileVideo.start().then(() => {
        if (this.disposed) return;
        this.recordingState = "ready";
      }).catch(() => { this.fail("Could not start video recording."); });
      return;
    }
    if (profileVideo !== undefined && this.recordingState !== "ready") return;
    if (this.state.phase === "submitting" && profileVideo !== undefined &&
        this.state.challenge?.sequenceIndex + 1 === this.state.total) return;
    const frame = this.tracker.observeFace(now, faces, width, height);
    if (frame.state === "lost") return this.lost();
    if (frame.state === "paused") return this.pause(faces.length > 1 ? "Only one face in view, please" : "Center your face in the camera");
    if (this.state.phase !== "active") return;
    const step = frame.challenge;
    this.emit({ ...this.state, detection: frame.display, present: true, progress: step.progress, hint: step.hint });
    if (step.complete && step.startedAt !== null) void this.submit(frame.observedMs - step.startedAt);
  }

  hand(now: number, points: readonly Point[], width: number, height: number) {
    if (this.options.mode !== "hand" || !this.state.challenge || this.disposed) return;
    if(this.options.backend && this.state.phase==="submitting" && this.state.challenge.sequenceIndex+1===this.state.total) return;
    if (this.options.backend && this.recordingState !== "ready") {
      if (points.length === 21) this.handCameraStarted();
      return;
    }
    const frame = this.tracker.observeHand(now, points, width, height);
    if (frame.state === "lost") return this.lost();
    if (frame.state === "paused") return this.emit({ ...this.state, points: [], present: false, progress: 0, hint: "Bring your whole hand into view" });
    if (this.state.phase !== "active") return;
    const step = frame.challenge;
    this.emit({ ...this.state, points: frame.display, present: true, progress: step.progress, hint: step.hint });
    if (step.complete && step.holdStartedAt !== null) void this.submit(frame.observedMs - step.holdStartedAt);
  }

  private pause(hint: string) {
    if (this.state.phase === "active" && this.state.hint !== hint) this.emit({ ...this.state, present: false, hint });
  }

  private async submit(duration: number) {
    if (this.disposed || this.state.phase !== "active") return;
    const end = Date.now();
    this.emit({ ...this.state, phase: "submitting", hint: "Checking your movement…" });
    try {
      if (this.options.mode === "face" && !this.options.backend &&
          (this.flow.completedCount === 0 || this.flow.completedCount + 1 === this.flow.totalCount)) {
        const live = await this.options.profile!.capture();
        if (this.disposed) return;
        if (!this.reference || !(live instanceof Float32Array)) throw Error("Missing comparison");
        const matched = compareEmbeddings(this.reference, live);
        live.fill(0);
        if (!matched) {
          this.emit({ ...initialState, phase: "finished", result: {
            status: "REJECTED", sessionId: this.flow.id!, reason: "PROFILE_MISMATCH" } });
          this.dispose();
          return;
        }
      }
      if (this.disposed) return;
      const outcome = await this.flow.completeCurrentChallenge(end - Math.floor(duration), end);
      if (this.disposed) return;
      if (outcome.finished) {
        this.reference?.fill(0);
        this.emit({ ...initialState, phase: "finished", result: outcome.result });
      } else this.issue(outcome.next);
    } catch (err: unknown) {
      let hint = "We couldn't confirm this step. Please try again.";
      if (err instanceof Error) {
        const msg = err.message;
        if (msg.includes("E_VIDEO")) hint = "Video recording failed. Please try again.";
        else if (msg.includes("cancelled")) hint = "Verification was cancelled.";
        else if (msg.includes("no recording in progress")) hint = "No recording in progress. Please try again.";
        else if (msg.includes("recording unavailable")) hint = "Recording unavailable. Please try again.";
        else if (msg.includes("Verification HTTP 409")) hint = "The server could not confirm the movement sequence. Please try again.";
        else if (msg.includes("network") || msg.includes("timeout")) hint = "Connection issue. Please try again.";
      }
      this.fail(hint);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.reference?.fill(0);
    this.options.profile?.video?.dispose();
    void this.flow.cancel().catch(() => undefined);
  }
}
