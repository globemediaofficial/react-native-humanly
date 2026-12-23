// src/verification/core/ChallengeProvider.ts

import type {
  VerificationType,
  VerificationCapabilities,
  VerificationSession,
  Challenge,
  SessionStatus,
} from './types';

// ─── Evidence & Result Types ────────────────────────────────────────────────

export interface ChallengeEvidence {
  readonly sessionId: string;
  readonly challengeId: string;
  readonly nonce: string;
  readonly sequenceIndex: number;
  readonly durationMs: number;
  readonly completedAt: string; // ISO 8601
}

export type VerificationResult =
  | { readonly status: 'LOCAL_CHALLENGE_PASSED'; readonly sessionId: string; readonly evidence: ChallengeEvidence }
  | { readonly status: 'AWAITING_SERVER_VERIFICATION'; readonly sessionId: string; readonly evidence: ChallengeEvidence }
  | { readonly status: 'SERVER_VERIFIED'; readonly sessionId: string; readonly evidence: ChallengeEvidence }
  | { readonly status: 'REJECTED'; readonly sessionId: string; readonly reason: string }
  | { readonly status: 'EXPIRED'; readonly sessionId: string };

// ─── Provider Interface ─────────────────────────────────────────────────────

export interface ChallengeProvider {
  readonly kind: 'local' | 'remote';

  createSession(
    type: VerificationType,
    capabilities: VerificationCapabilities,
  ): Promise<VerificationSession>;

  getNextChallenge(sessionId: string): Promise<Challenge>;

  submitChallengeEvidence(evidence: ChallengeEvidence): Promise<VerificationResult>;

  completeSession(sessionId: string): Promise<VerificationResult>;

  cancelSession(sessionId: string): Promise<void>;

  getSessionStatus(sessionId: string): Promise<SessionStatus>;
}

export interface PlannedProvider extends ChallengeProvider {
  getPlanLength(sessionId: string): number;
}

export type VerificationRequest = {
  path: string;
  method: "GET" | "POST";
  headers: Record<string,string>;
  signal: AbortSignal;
} & (
  | { kind: "json"; body?: unknown }
  | { kind: "video"; body: BodyInit }
);

export type ProcessVerification = (request: VerificationRequest) => Promise<Response>;

/** Serialize exactly once, preserving native video file bodies. */
export function sendVerificationRequest(origin: string, request: VerificationRequest, transport: typeof fetch = fetch) {
  return transport(origin.replace(/\/+$/, "") + request.path, {
    method: request.method, headers: request.headers, signal: request.signal, redirect: "error",
    body: request.kind === "video" ? request.body : JSON.stringify(request.body),
  });
}

export interface BackendOptions {
  processVerification?: ProcessVerification;
  verificationRequest?: string | (() => string | Promise<string>);
  handVideo?: BackendOptions["profileVideo"];
  baseUrl?: string;
  headers?: () => Promise<Record<string, string>> | Record<string, string>;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Allow HTTP (not HTTPS) for private 192.168.x.x origins in __DEV__ builds. */
  allowInsecureDevelopment?: boolean;
  /** Internal capture boundary for profile sessions. Never put images in the result. */
  profileVideo?: {start(): Promise<void>; mark(): number; finish(): Promise<BodyInit>; dispose(): void};
}

/** JSON transport. The host supplies short-lived credentials, never server keys. */
export class RemoteChallengeProvider implements PlannedProvider {
  readonly kind = "remote" as const;
  private readonly options: BackendOptions;
  private ticket?: Promise<string>;
  private readonly plans = new Map<string, number>();

  constructor(options: BackendOptions) {
    if (options.processVerification) {
      if (typeof options.processVerification !== "function" || options.baseUrl) throw Error("Ambiguous custom transport");
      this.options = options;
      return;
    }
    if (!options.baseUrl) throw Error("Missing verification transport");
    const isPrivateDevHttp =
      typeof __DEV__ !== 'undefined' &&
      __DEV__ === true &&
      options.allowInsecureDevelopment === true &&
      /^http:\/\/192\.168\.\d{1,3}\.\d{1,3}:\d+$/.test(options.baseUrl);

    if (!isPrivateDevHttp && !/^https:\/\/[^/?#\s@]+(?:\/[^?#\s]*)?$/i.test(options.baseUrl)) {
      throw new Error("Expected an HTTPS backend URL");
    }
    this.options = options;
  }

  private async request<T>(path: string, body?: unknown, raw?: BodyInit): Promise<T> {
    const controller = new AbortController();
    const headers = { ...await this.options.headers?.() };
    const request = this.options.verificationRequest;
    if (request !== undefined) {
      if (Object.keys(headers).some(k => k.toLowerCase() === "authorization")) throw Error("Duplicate authorization");
      this.ticket ??= Promise.resolve(typeof request === "function" ? request() : request);
      const token = await this.ticket;
      if (!token || /\s/.test(token) || token.startsWith("sk_")) throw Error("Invalid verification request");
      headers.Authorization = "Bearer " + token;
    } else if (headers["X-Humanly-Key"] && this.options.baseUrl === "https://humanly.addrite.uk") {
      throw Error("A signed verification request is required");
    }
    const isVideo = raw !== undefined;
    const timer = setTimeout(() => controller.abort(), isVideo ? 90000 : this.options.timeoutMs ?? 12000);
    try {
      const requestData: VerificationRequest = {
        path: "/sessions" + path,
        method: body === undefined && raw === undefined ? "GET" : "POST",
        headers: { ...headers, "Content-Type": isVideo ? "video/mp4" : "application/json" },
        signal: controller.signal,
        ...(raw !== undefined ? { kind: "video" as const, body: raw } : { kind: "json" as const, body }),
      };
      const send = this.options.processVerification ??
        ((data: VerificationRequest) => sendVerificationRequest(this.options.baseUrl!, data, this.options.fetch));
      const response = await Promise.race([
        send(requestData),
        new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(Error("Verification timeout")), { once: true })),
      ]);
      if (!response.ok) throw new Error("Verification HTTP " + response.status);
      return response.status === 204 ? undefined as T : await response.json() as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async createSession(type: VerificationType, capabilities: VerificationCapabilities) {
    const { session, total } = await this.request<{session: VerificationSession; total: number}>(
      "", { type, capabilities, ...(this.options.profileVideo ? { purpose: "profile" } : {}) },
    );
    if (!Number.isSafeInteger(total) || total < 1 || session.provider !== "remote" ||
        session.verificationType !== type || !session.id || session.status !== "created" ||
        !(Date.parse(session.expiresAt) > Date.now())) throw new Error("Invalid backend session");
    if (type === "hand") {
      if (!this.options.handVideo || total !== 2 || (session.capabilities as any).videoRequired !== true) throw Error("Hand verification requires video");
    }
    if (this.options.profileVideo) {
      if (total !== 4 || !(session.capabilities as any).faceMatching || (session.capabilities as any).videoRequired !== true) throw Error("Profile comparison is required");
    }
    this.plans.set(session.id, total);
    return session;
  }

  getPlanLength(id: string) { return this.plans.get(id) ?? 0; }

  private path(id: string) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("Invalid session ID");
    return "/" + id;
  }

  getNextChallenge(id: string) {
    return this.request<Challenge>(this.path(id) + "/next", {});
  }

  async submitChallengeEvidence(evidence: ChallengeEvidence) {
    const videoMs = (this.options.handVideo ?? this.options.profileVideo)?.mark();
    return this.request<VerificationResult>(this.path(evidence.sessionId) + "/evidence",
      videoMs !== undefined ? { ...evidence, videoMs } : evidence);
  }

  async completeSession(id: string) {
    let rawBody: BodyInit | undefined;
    const video = this.options.handVideo ?? this.options.profileVideo;
    if (video) {
      try {
        rawBody = await video.finish();
        if (!rawBody) throw Error("Missing video body");
        const result = await this.request<VerificationResult>(this.path(id) + "/complete",
          undefined, rawBody);
        this.plans.delete(id);
        if (result.status === "SERVER_VERIFIED") {
          if (this.options.handVideo) {
            if (!("handVerified" in result.evidence) || (result.evidence as any).handVerified !== true) throw Error("Missing hand verification");
          } else {
            if (!("profileMatched" in result) || (result as any).profileMatched !== true ||
                !("livenessPassed" in result) || (result as any).livenessPassed !== true) throw Error("Missing profile decision");
          }
        }
        return result;
      } finally {
        video.dispose();
      }
    }
    const result = await this.request<VerificationResult>(this.path(id) + "/complete",
      rawBody ? undefined : {}, rawBody);
    this.plans.delete(id);
    return result;
  }

  async cancelSession(id: string) {
    this.plans.delete(id);
    await this.request<void>(this.path(id) + "/cancel", {});
  }

  async getSessionStatus(id: string) {
    return (await this.request<{status: SessionStatus}>(this.path(id))).status;
  }
}
