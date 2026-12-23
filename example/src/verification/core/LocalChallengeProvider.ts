import type {
  ChallengeEvidence,
  ChallengeProvider,
  VerificationResult,
} from "./ChallengeProvider";
import type {
  Challenge,
  HandChallengeType,
  SessionStatus,
  VerificationCapabilities,
  VerificationSession,
  VerificationType,
} from "./types";

type Rng = (max: number) => number;
type Entry = {
  session: VerificationSession;
  plan: Challenge[];
  last?: ChallengeEvidence;
};
const FINGERS: HandChallengeType[] = [
  "pinch_index",
  "pinch_middle",
  "pinch_ring",
  "pinch_little",
];
const HOLD = 500,
  CH_TIMEOUT = 30_000,
  SESSION_TTL = 300_000;

function randomBytes(length: number): Uint8Array {
  const b = new Uint8Array(length);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(b);
    return b;
  }
  // React Native runtimes without Web Crypto still need local session ids and nonces.
  for (let i = 0; i < length; i++) b[i] = Math.floor(Math.random() * 256);
  return b;
}
function rng(): Rng {
  return (max: number) => {
    const b = randomBytes(4);
    const value = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
    return value % max;
  };
}
function uid(): string {
  const b = randomBytes(16);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
function iso(ms = 0): string {
  return new Date(Date.now() + ms).toISOString();
}
function pick<T>(a: T[], n: number, r: Rng): T[] {
  const p = [...a],
    o: T[] = [];
  for (let i = 0; i < n && p.length; i++) o.push(p.splice(r(p.length), 1)[0]);
  return o;
}

function buildPlan(
  type: VerificationType,
  caps: VerificationCapabilities,
  r: Rng,
): Challenge[] {
  if (type === "human" || type === "hand") {
    if (!caps.handTracking) throw new Error("handTracking required");
    return pick(FINGERS, 1, r).map((f, i) => ({
      id: uid(),
      sessionId: "",
      type: f,
      parameters: {
        targetFinger: 8 + 4 * FINGERS.indexOf(f),
        holdDuration: HOLD,
      },
      sequenceIndex: i,
      issuedAt: "",
      expiresAt: "",
      nonce: uid(),
      requiredDuration: HOLD,
      timeout: CH_TIMEOUT,
    }));
  }
  if (!caps.faceDetection || !caps.supportedFaceChallenges?.length)
    throw new Error("faceDetection + supportedFaceChallenges required");
  const unique = [...new Set(caps.supportedFaceChallenges)];
  if (unique.length < 3) throw new Error("At least 3 face challenges required");
  return pick(unique, Math.min(unique.length, 3 + r(3)), r).map((f, i) => ({
    id: uid(),
    sessionId: "",
    type: f,
    parameters: { faceChallengeType: f },
    sequenceIndex: i,
    issuedAt: "",
    expiresAt: "",
    nonce: uid(),
    requiredDuration: f === "turn_left" || f === "turn_right" ? 650 : 1000,
    timeout: CH_TIMEOUT,
  }));
}

export class LocalChallengeProvider implements ChallengeProvider {
  readonly kind = "local" as const;
  private store = new Map<string, Entry>();
  private r: Rng;

  constructor(r?: Rng) {
    this.r = r ?? rng();
  }

  async createSession(
    type: VerificationType,
    capabilities: VerificationCapabilities,
  ): Promise<VerificationSession> {
    const plan = buildPlan(type, capabilities, this.r);
    const id = uid();
    const session: VerificationSession = {
      id,
      verificationType: type,
      status: "created",
      currentChallenge: null,
      completedChallenges: [],
      createdAt: iso(),
      expiresAt: iso(SESSION_TTL),
      provider: "local",
      capabilities: { ...capabilities },
    };
    plan.forEach((c) => {
      c.sessionId = id;
    });
    this.store.set(id, { session, plan });
    return JSON.parse(JSON.stringify(session));
  }

  async getNextChallenge(sessionId: string): Promise<Challenge> {
    const e = this.get(sessionId);
    this.assertMutable(e);
    const idx = e.session.completedChallenges.length;
    if (idx >= e.plan.length) throw new Error("Plan exhausted");
    if (e.session.currentChallenge) return { ...e.session.currentChallenge, parameters: { ...e.session.currentChallenge.parameters } };
    const c = { ...e.plan[idx], issuedAt: iso(), expiresAt: iso(CH_TIMEOUT) };
    e.session.currentChallenge = c;
    e.session.status = "active";
    return { ...c, parameters: { ...c.parameters } };
  }

  async submitChallengeEvidence(
    ev: ChallengeEvidence,
  ): Promise<VerificationResult> {
    const e = this.get(ev.sessionId);
    this.assertMutable(e);
    const c = e.session.currentChallenge;
    if (!c) throw new Error("No active challenge");
    if (
      c.id !== ev.challengeId ||
      c.nonce !== ev.nonce ||
      c.sequenceIndex !== ev.sequenceIndex
    )
      throw new Error("Mismatch");
    if (e.last?.nonce === ev.nonce) throw new Error("Replay");
    if (!Number.isFinite(ev.durationMs) || ev.durationMs < c.requiredDuration)
      throw new Error("Duration too short");
    if (ev.durationMs > c.timeout) throw new Error("Duration exceeds timeout");
    const t = new Date(ev.completedAt).getTime();
    if (isNaN(t)) throw new Error("Invalid completedAt");
    const issued = new Date(c.issuedAt).getTime();
    const expires = new Date(c.expiresAt).getTime();
    if (Date.now() >= expires) throw new Error("Challenge expired");
    if (t < issued) throw new Error("completedAt before issuedAt");
    if (t > Date.now()) throw new Error("completedAt in future");
    if (t - issued < ev.durationMs)
      throw new Error("Elapsed time < durationMs");
    if (t > expires) throw new Error("completedAt after expiresAt");
    e.last = { ...ev };
    e.session.completedChallenges.push({ ...c });
    e.session.currentChallenge = null;
    return {
      status: "LOCAL_CHALLENGE_PASSED",
      sessionId: ev.sessionId,
      evidence: ev,
    };
  }

  async completeSession(sessionId: string): Promise<VerificationResult> {
    const e = this.get(sessionId);
    this.assertMutable(e);
    if (e.session.currentChallenge) throw new Error("Unfinished challenge");
    if (e.session.completedChallenges.length < e.plan.length)
      throw new Error("Plan not exhausted");
    e.session.status = "completed";
    if (!e.last) throw new Error("No evidence submitted");
    return {
      status: "LOCAL_CHALLENGE_PASSED",
      sessionId,
      evidence: { ...e.last },
    };
  }

  async cancelSession(sessionId: string): Promise<void> {
    const e = this.get(sessionId);
    this.assertMutable(e);
    e.session.status = "cancelled";
  }

  async getSessionStatus(sessionId: string): Promise<SessionStatus> {
    const e = this.get(sessionId);
    if (
      (e.session.status === "active" || e.session.status === "created") &&
      new Date(e.session.expiresAt).getTime() < Date.now()
    )
      e.session.status = "expired";
    return e.session.status;
  }

  /** Number of challenges planned for a local session. */
  getPlanLength(sessionId: string): number {
    return this.get(sessionId).plan.length;
  }

  /** Number of challenges that already have accepted evidence. */
  getCompletedCount(sessionId: string): number {
    return this.get(sessionId).session.completedChallenges.length;
  }

  private get(id: string): Entry {
    const e = this.store.get(id);
    if (!e) throw new Error(`Session not found: ${id}`);
    return e;
  }

  private assertMutable(e: Entry): void {
    if (
      (e.session.status === "active" || e.session.status === "created") &&
      new Date(e.session.expiresAt).getTime() < Date.now()
    )
      e.session.status = "expired";
    if (
      e.session.status === "expired" ||
      e.session.status === "cancelled" ||
      e.session.status === "completed"
    )
      throw new Error(`Session ${e.session.status}`);
  }
}
