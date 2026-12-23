import type { Box, Point, PreviewFilter } from "../../core/Tracking";
import type { Challenge, FaceChallengeType } from "../../core/types";

export interface FaceObservation {
  bounds: Box;
  landmarks?: Partial<Record<"LEFT_CHEEK" | "LEFT_EAR" | "LEFT_EYE" | "MOUTH_BOTTOM" | "MOUTH_LEFT" | "MOUTH_RIGHT" | "NOSE_BASE" | "RIGHT_CHEEK" | "RIGHT_EAR" | "RIGHT_EYE", Point>>;
  trackingId?: number;
  yawAngle: number;
  rollAngle: number;
  pitchAngle: number;
  smilingProbability?: number;
  leftEyeOpenProbability?: number;
  rightEyeOpenProbability?: number;
}
type Face = FaceObservation;
export type FaceAction =
  | 'BLINK_LEFT'
  | 'BLINK_RIGHT'
  | 'SMILE'
  | 'RAISE_EYEBROWS'
  | 'TURN_LEFT'
  | 'TURN_RIGHT'
  | 'TILT_LEFT'
  | 'TILT_RIGHT'
  | 'NODE_UP'
  | 'NODE_DOWN'
  | 'MOUTH_OPEN'
  | 'NEUTRAL';

/**
 * Face landmark point (normalized 0–1 coordinates).
 */
export interface FaceLandmark {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly name?: string;
}

/**
 * Full face detection result from the local detector.
 */
export interface FaceDetection {
  readonly actions: readonly FaceAction[];
  readonly landmarks: readonly FaceLandmark[];
  readonly confidence: number; // 0–1
  readonly faceCount: number;
  readonly boundingBox: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface FaceChallengeState {
  progress: number;
  hint: string;
  complete: boolean;
  startedAt: number | null;
}

const PROMPTS: Record<FaceChallengeType, string> = {
  blink: "Blink",
  blink_twice: "Blink twice",
  smile: "Smile",
  turn_left: "Turn slightly to your left",
  turn_right: "Turn slightly to your right",
  look_up: "Look up",
  look_down: "Look down",
  tilt_left: "Tilt your head to your left",
  tilt_right: "Tilt your head to your right",
  open_mouth: "Open your mouth",
};

const FACE_TYPES = new Set<string>(Object.keys(PROMPTS));

export function facePrompt(challenge: Challenge | null): string {
  if (!challenge) return "Position your face in the frame";
  if (FACE_TYPES.has(challenge.type)) return PROMPTS[challenge.type as FaceChallengeType];
  return challenge.prompt ?? "Follow the face challenge";
}

function probability(value: number | undefined): number | null {
  if (value === undefined || !Number.isFinite(value) || value < 0 || value > 1) return null;
  return value;
}

// Relax the release threshold only after an action has begun.
const TURN_THRESHOLD = 10;
const TURN_RELEASE = 6;
export const CENTER_HINT = "Look straight ahead";
const isTurn = (type?: string) => type === "turn_left" || type === "turn_right";
const LOOK_THRESHOLD = 10;
const SMILE_THRESHOLD = 0.35;

/** Native roll is in degrees. Positive normalized roll means the user's right. */
export function tiltSignal(rawRoll: number, mirrored: boolean, holding = false) {
  const roll = mirrored ? -rawRoll : rawRoll;
  const threshold = holding ? 6 : 8;
  const direction = !Number.isFinite(roll) ? "unavailable"
    : roll <= -threshold ? "tilt_left" : roll >= threshold ? "tilt_right" : "neutral";
  return { direction, threshold, roll };
}

/** Use the detector package's angles directly, without estimating pose from landmarks. */
export function poseSignal(face: Pick<Face, "yawAngle" | "pitchAngle" | "rollAngle">,
  type: string, mirrored: boolean, mirrorRoll = mirrored, holding = false) {
  if (type === "tilt_left" || type === "tilt_right") {
    const tilt = tiltSignal(face.rollAngle, mirrorRoll, holding);
    return { axis: "rollAngle", angle: tilt.roll, direction: tilt.direction, threshold: tilt.threshold };
  }
  const turn = isTurn(type);
  if (!turn && type !== "look_up" && type !== "look_down") return null;
  const angle = turn ? (mirrored ? -face.yawAngle : face.yawAngle) : face.pitchAngle;
  const threshold = turn ? (holding ? TURN_RELEASE : TURN_THRESHOLD) : (holding ? 7 : LOOK_THRESHOLD);
  const direction = !Number.isFinite(angle) ? "unavailable"
    : angle >= threshold ? (turn ? "turn_left" : "look_up")
    : angle <= -threshold ? (turn ? "turn_right" : "look_down") : "neutral";
  return { axis: turn ? "yawAngle" : "pitchAngle", angle, threshold, direction };
}

function actionsFor(face: Face, mirrored: boolean, mirrorRoll: boolean): FaceAction[] {
  const actions: FaceAction[] = [];
  const tilt = tiltSignal(face.rollAngle, mirrorRoll).direction;
  if (tilt === "tilt_left") actions.push("TILT_LEFT");
  if (tilt === "tilt_right") actions.push("TILT_RIGHT");
  const left = probability(face.leftEyeOpenProbability);
  const right = probability(face.rightEyeOpenProbability);
  const smile = probability(face.smilingProbability);
  if (left !== null && left < 0.3) actions.push("BLINK_LEFT");
  if (right !== null && right < 0.3) actions.push("BLINK_RIGHT");
  if (smile !== null && smile > SMILE_THRESHOLD) actions.push("SMILE");
  const turn = poseSignal(face, "turn_left", mirrored)?.direction;
  const nod = poseSignal(face, "look_up", mirrored)?.direction;
  if (turn === "turn_left") actions.push("TURN_LEFT");
  if (turn === "turn_right") actions.push("TURN_RIGHT");
  if (nod === "look_up") actions.push("NODE_UP");
  if (nod === "look_down") actions.push("NODE_DOWN");
  if (actions.length === 0) actions.push("NEUTRAL");
  return actions;
}

export function toFaceDetection(
  faces: readonly Face[],
  previewWidth: number,
  previewHeight: number,
  filter?: PreviewFilter,
  now = Date.now(),
  mirrored = false,
  mirrorRoll = mirrored,
): FaceDetection | null {
  const face = faces[0];
  if (!face || previewWidth <= 0 || previewHeight <= 0) return null;

  const points: Record<string, Point> = {
    "$origin": { x: face.bounds.x / previewWidth, y: face.bounds.y / previewHeight },
    "$size": { x: face.bounds.width / previewWidth, y: face.bounds.height / previewHeight },
  };
  for (const [name, point] of Object.entries(face.landmarks ?? {})) {
    if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
      points[name] = { x: point.x / previewWidth, y: point.y / previewHeight };
    }
  }
  const display = filter ? filter.update(points, now) : points;
  const landmarks = Object.entries(display).filter(([key]) => !key.startsWith("$"))
    .map(([name, point]) => ({ ...point, name, z: 0 }));
  return {
    actions: actionsFor(face, mirrored, mirrorRoll),
    landmarks,
    confidence: 1, // Presence flag only. ML Kit supplies no confidence score.
    faceCount: faces.length,
    boundingBox: { ...display.$origin, width: display.$size.x, height: display.$size.y },
  };
}

/**
 * Tracks whether the live face performs the action requested by a local challenge.
 */
export class FaceChallengeEvaluator {
  private challenge: Challenge | null = null;
  private holdStart: number | null = null;
  private startedAt: number | null = null;
  private progress = 0;
  private complete = false;
  private blinkCount = 0;
  private eyesClosed = false;
  private sawOpenEyes = false;
  private hint = "Position your face in the frame";
  private readonly direction: number;
  private centerBeforeTurn = false;

  private readonly mirrorRoll: boolean;

  constructor(mirrored = false, mirrorRoll = mirrored) {
    this.direction = mirrored ? -1 : 1;
    this.mirrorRoll = mirrorRoll;
  }

  setChallenge(challenge: Challenge): void {
    // Opposite turns already require a new native yaw sign. Never wait for
    // a neutral frame between them: fast reversals can skip that frame.
    const repeated = this.complete && isTurn(challenge.type) && this.challenge?.type === challenge.type;
    this.challenge = challenge;
    this.reset();
    this.centerBeforeTurn = repeated;
    this.hint = repeated ? CENTER_HINT : facePrompt(challenge);
  }

  update(time: number, faces: readonly Face[]): FaceChallengeState {
    const challenge = this.challenge;
    if (!challenge || this.complete) return this.snapshot();
    if (faces.length !== 1) {
      this.reset();
      this.hint = faces.length ? "Only one face should be in the frame" : "Position your face in the frame";
      return this.snapshot();
    }
    if (this.startedAt === null) this.startedAt = time;

    const face = faces[0];
    if (isTurn(challenge.type)) {
      const yaw = face.yawAngle;
      if (!Number.isFinite(yaw)) {
        this.clearHold();
        this.hint = CENTER_HINT;
        return this.snapshot();
      }
      if (this.centerBeforeTurn && Math.abs(yaw) > 5) {
        this.hint = CENTER_HINT;
        return this.snapshot();
      }
      this.centerBeforeTurn = false;
    }
    const prompt = facePrompt(challenge);
    const required = Math.max(1, challenge.requiredDuration);

    if (challenge.type === "blink" || challenge.type === "blink_twice") {
      this.updateBlink(face, challenge.type === "blink_twice" ? 2 : 1, time, required, prompt);
      return this.snapshot();
    }

    if (this.matches(face, challenge.type)) {
      if (this.holdStart === null) this.holdStart = time;
      this.progress = Math.min((time - this.holdStart) / required, 1);
      this.hint = `${prompt} · ${Math.round(this.progress * 100)}%`;
      if (this.progress >= 1 && time - (this.startedAt ?? time) >= required) {
        this.complete = true;
        this.hint = "Complete!";
      }
    } else {
      this.clearHold();
      this.hint = prompt;
    }
    return this.snapshot();
  }

  reset(): void {
    this.holdStart = null;
    this.startedAt = null;
    this.progress = 0;
    this.complete = false;
    this.centerBeforeTurn = false;
    this.blinkCount = 0;
    this.eyesClosed = false;
    this.sawOpenEyes = false;
    this.hint = facePrompt(this.challenge);
  }

  private updateBlink(
    face: Face,
    needed: number,
    time: number,
    required: number,
    prompt: string,
  ) {
    const left = probability(face.leftEyeOpenProbability);
    const right = probability(face.rightEyeOpenProbability);
    if (left === null || right === null) {
      this.hint = "Keep your eyes visible";
      return;
    }
    const closed = left < 0.3 && right < 0.3;
    const open = left > 0.6 && right > 0.6;

    if (open && !this.eyesClosed) this.sawOpenEyes = true;
    if (closed && this.sawOpenEyes && !this.eyesClosed) {
      this.eyesClosed = true;
    } else if (open && this.eyesClosed) {
      this.eyesClosed = false;
      this.blinkCount += 1;
    }

    this.progress = Math.min(this.blinkCount / needed, 1);
    this.hint = needed > 1 ? `${prompt} · ${Math.min(this.blinkCount, needed)} of ${needed}` : prompt;

    if (
      this.blinkCount >= needed &&
      time - (this.startedAt ?? time) >= required
    ) {
      this.complete = true;
      this.progress = 1;
      this.hint = "Complete!";
    }
  }

  private matches(face: Face, type: string): boolean {
    const holding = this.holdStart !== null;
    if (type === "smile") {
      const smile = probability(face.smilingProbability);
      return smile !== null && smile > SMILE_THRESHOLD * (holding ? 0.75 : 1);
    }
    return poseSignal(face, type, this.direction === -1, this.mirrorRoll, holding)?.direction === type;
  }

  private clearHold(): void {
    this.holdStart = null;
    this.progress = 0;
  }

  private snapshot(): FaceChallengeState {
    return {
      progress: this.progress,
      hint: this.hint,
      complete: this.complete,
      startedAt: this.holdStart ?? this.startedAt,
    };
  }
}
