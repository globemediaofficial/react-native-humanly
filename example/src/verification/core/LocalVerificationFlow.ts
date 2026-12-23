import type {
  ChallengeEvidence,
  PlannedProvider,
  VerificationResult,
} from "./ChallengeProvider";
import { LocalChallengeProvider } from "./LocalChallengeProvider";

import type {
  Challenge,
  VerificationCapabilities,
  VerificationType,
} from "./types";

export const HAND_CAPABILITIES: VerificationCapabilities = {
  camera: true,
  faceDetection: false,
  faceMatching: false,
  handTracking: true,
  supportedFaceChallenges: [],
  serverVerification: false,
};

export const FACE_CAPABILITIES: VerificationCapabilities = {
  camera: true,
  faceDetection: true,
  faceMatching: false,
  handTracking: false,
  supportedFaceChallenges: [
    "blink",
    "blink_twice",
    "smile",
    "turn_left",
    "turn_right",
    "look_up",
    "tilt_left",
    "tilt_right",
  ],
  serverVerification: false,
};

/** One active session. The configured provider owns challenge issuance and final approval. */
export class VerificationFlow {
  readonly provider: PlannedProvider;
  private readonly type: Extract<VerificationType, "hand" | "face">;
  private sessionId: string | null = null;
  private challenge: Challenge | null = null;
  private planLength = 0;
  private completed = 0;
  private result: VerificationResult | null = null;
  private generation = 0;
  private submitting = false;
  private expires = 0;

  constructor(type: "hand" | "face", provider: PlannedProvider = new LocalChallengeProvider()) {
    this.type = type;
    this.provider = provider;
  }

  get currentChallenge() { return this.challenge; }
  get id() { return this.sessionId; }
  get completedCount() { return this.completed; }
  get totalCount() { return this.planLength; }
  get finalResult() { return this.result; }

  private check(generation: number) {
    if (generation !== this.generation) throw new Error("Session superseded");
  }

  async start(): Promise<Challenge> {
    const cancellation = this.cancel();
    const generation = this.generation;
    await cancellation;
    this.check(generation);
    const capabilities = this.type === "hand" ? HAND_CAPABILITIES : FACE_CAPABILITIES;
    const session = await this.provider.createSession(this.type, {
      ...capabilities, serverVerification: this.provider.kind === "remote",
    });
    if (generation !== this.generation) {
      await this.provider.cancelSession(session.id);
      throw new Error("Session superseded");
    }
    this.sessionId = session.id;
    this.expires = Date.parse(session.expiresAt);
    this.planLength = this.provider.getPlanLength(session.id);
    if (!(this.planLength > 0)) throw new Error("Empty challenge plan");
    return this.issueNext(session.id, generation);
  }

  private async issueNext(id: string, generation: number) {
    const next = await this.provider.getNextChallenge(id);
    this.check(generation);
    const supported: readonly string[] = this.type === "hand"
      ? ["pinch_index", "pinch_middle", "pinch_ring", "pinch_little"]
      : FACE_CAPABILITIES.supportedFaceChallenges;
    if (next.sessionId !== id || next.sequenceIndex !== this.completed || !next.id || !next.nonce ||
        !supported.includes(next.type) || !next.parameters ||
        (this.type === "hand" && next.parameters.targetFinger !== 8 + 4 * supported.indexOf(next.type)) ||
        !Number.isFinite(next.requiredDuration) || next.requiredDuration <= 0 ||
        !Number.isFinite(next.timeout) || next.timeout < next.requiredDuration ||
        !Number.isFinite(Date.parse(next.issuedAt)) || !(Date.parse(next.expiresAt) > Date.now()) ||
        !(this.expires > Date.now())) throw new Error("Invalid or expired challenge");
    this.challenge = next;
    return next;
  }

  async completeCurrentChallenge(startedAt: number, completedAt: number) {
    const current = this.challenge;
    const id = this.sessionId;
    const generation = this.generation;
    if (!current || !id || this.submitting || this.result) throw new Error("No available challenge");
    const durationMs = completedAt - startedAt;
    if (!Number.isFinite(durationMs) || durationMs < current.requiredDuration ||
        durationMs > current.timeout || startedAt < Date.parse(current.issuedAt) ||
        completedAt > Date.now() || Date.now() >= Math.min(this.expires, Date.parse(current.expiresAt))) {
      throw new Error("Invalid challenge timing");
    }
    const evidence: ChallengeEvidence = {
      sessionId: id, challengeId: current.id, nonce: current.nonce,
      sequenceIndex: current.sequenceIndex, durationMs, completedAt: new Date(completedAt).toISOString(),
    };
    const remote = this.provider.kind === "remote";
    const validate = (result: VerificationResult, final: boolean) => {
      this.check(generation);
      if (result.sessionId !== id) throw new Error("Session mismatch");
      if (result.status === "REJECTED" || result.status === "EXPIRED") return false;
      const expected = remote ? (final ? "SERVER_VERIFIED" : "AWAITING_SERVER_VERIFICATION")
        : "LOCAL_CHALLENGE_PASSED";
      if (result.status !== expected || result.evidence?.sessionId !== id ||
          result.evidence.challengeId !== current.id || result.evidence.nonce !== current.nonce ||
          result.evidence.sequenceIndex !== current.sequenceIndex ||
          result.evidence.durationMs !== durationMs || result.evidence.completedAt !== evidence.completedAt ||
          Date.now() >= this.expires) {
        throw new Error("Invalid verification response");
      }
      return true;
    };
    this.submitting = true;
    try {
      const submitted = await this.provider.submitChallengeEvidence(evidence);
      const accepted = validate(submitted, false);
      this.challenge = null;
      if (accepted) this.completed++;
      if (accepted && this.completed < this.planLength) {
        const next = await this.issueNext(id, generation);
        return { finished: false, result: null, next } as const;
      }
      const result = accepted ? await this.provider.completeSession(id) : submitted;
      validate(result, true);
      this.result = result;
      return { finished: true, result, next: null } as const;
    } finally {
      if (generation === this.generation) this.submitting = false;
    }
  }

  async cancel() {
    const id = this.sessionId;
    const terminal = this.result !== null;
    this.generation++;
    this.challenge = null;
    this.sessionId = null;
    this.completed = this.planLength = 0;
    this.result = null;
    this.submitting = false;
    if (id && !terminal) await this.provider.cancelSession(id);
  }

  async isExpired() {
    if (!this.sessionId || !this.challenge) return false;
    return Date.now() >= Math.min(this.expires, Date.parse(this.challenge.expiresAt)) ||
      await this.provider.getSessionStatus(this.sessionId) === "expired";
  }
}

export { VerificationFlow as LocalVerificationFlow };
