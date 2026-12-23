/**
 * Shared verification types for cross-platform verification system.
 * Supports both human (hand gesture) and picture (face) verification.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Verification Types
// ─────────────────────────────────────────────────────────────────────────────

export type VerificationType = "human" | "picture" | "face" | "hand";

// ─────────────────────────────────────────────────────────────────────────────
// Challenge Types
// ─────────────────────────────────────────────────────────────────────────────

export type HandChallengeType =
  | "pinch_index"
  | "pinch_middle"
  | "pinch_ring"
  | "pinch_little";

export type FaceChallengeType =
  | "blink"
  | "blink_twice"
  | "smile"
  | "turn_left"
  | "turn_right"
  | "look_up"
  | "look_down"
  | "tilt_left"
  | "tilt_right"
  | "open_mouth";

export type ChallengeType = HandChallengeType | FaceChallengeType;

// ─────────────────────────────────────────────────────────────────────────────
// Challenge Parameters
// ─────────────────────────────────────────────────────────────────────────────

export interface HandChallengeParameters {
  /** Which finger to pinch with thumb (8=index, 12=middle, 16=ring, 20=little) */
  targetFinger: 8 | 12 | 16 | 20;
  /** Required hold duration in milliseconds */
  holdDuration: number;
}

export interface FaceChallengeParameters {
  /** Challenge-specific parameters */
  [key: string]: unknown;
}

export type ChallengeParameters = HandChallengeParameters | FaceChallengeParameters;

// ─────────────────────────────────────────────────────────────────────────────
// Challenge
// ─────────────────────────────────────────────────────────────────────────────

export interface Challenge<T extends ChallengeType = ChallengeType> {
  /** Unique challenge identifier */
  id: string;
  /** Session this challenge belongs to */
  sessionId: string;
  /** Challenge type */
  type: T;
  /** Type-specific parameters */
  parameters: ChallengeParameters;
  /** Position in challenge sequence (0-indexed) */
  sequenceIndex: number;
  /** ISO timestamp when challenge was issued */
  issuedAt: string;
  /** ISO timestamp when challenge expires */
  expiresAt: string;
  /** One-time nonce for replay prevention */
  nonce: string;
  /** Required duration for challenge completion (ms) */
  requiredDuration: number;
  /** Maximum time allowed before timeout (ms) */
  timeout: number;
  /** Human-readable prompt for the user */
  prompt?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Verification Session
// ─────────────────────────────────────────────────────────────────────────────

export type SessionStatus =
  | "created"
  | "active"
  | "completed"
  | "failed"
  | "expired"
  | "cancelled";

export interface VerificationCapabilities {
  /** Whether hand tracking is available */
  handTracking: boolean;
  /** Whether face detection is available */
  faceDetection: boolean;
  /** Whether face embedding/matching is available */
  faceMatching: boolean;
  /** Supported face challenge types */
  supportedFaceChallenges: FaceChallengeType[];
  /** Whether server verification is configured */
  serverVerification: boolean;
  /** Whether camera is available */
  camera: boolean;
}

export interface VerificationSession<T extends VerificationType = VerificationType> {
  /** Unique session identifier */
  id: string;
  /** Type of verification */
  verificationType: T;
  /** Current session status */
  status: SessionStatus;
  /** Currently active challenge (null if none) */
  currentChallenge: Challenge | null;
  /** Completed challenges in order */
  completedChallenges: Challenge[];
  /** ISO timestamp when session was created */
  createdAt: string;
  /** ISO timestamp when session expires */
  expiresAt: string;
  /** Provider that issued this session */
  provider: "local" | "remote";
  /** Platform capabilities for this session */
  capabilities: VerificationCapabilities;
}