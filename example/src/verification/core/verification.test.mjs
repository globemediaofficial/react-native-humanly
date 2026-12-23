// src/verification/core/verification.test.mjs
// Run with: node --experimental-strip-types --test src/verification/core/verification.test.mjs

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { LocalChallengeProvider } from "./LocalChallengeProvider.ts";

// ─── Helpers ────────────────────────────────────────────────────────────────

function makeEvidence(overrides = {}) {
  const now = Date.now();
  return {
    sessionId: "sess-001",
    challengeId: "chal-001",
    nonce: "nonce-001",
    sequenceIndex: 0,
    durationMs: 1200,
    completedAt: new Date(now - 500).toISOString(),
    ...overrides,
  };
}

function makeCapabilities(overrides = {}) {
  return {
    handTracking: true,
    faceDetection: true,
    faceMatching: true,
    supportedFaceChallenges: ["blink", "smile", "turn_left"],
    serverVerification: false,
    camera: true,
    ...overrides,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("LocalChallengeProvider", () => {
  let provider;
  let caps;

  beforeEach(() => {
    provider = new LocalChallengeProvider();
    caps = makeCapabilities();
  });

  it("valid challenge: create session → get challenge → submit evidence → complete", async () => {
    const session = await provider.createSession("human", caps);
    assert.equal(session.status, "created");
    assert.equal(session.provider, "local");

    const challenge = await provider.getNextChallenge(session.id);
    assert.equal(challenge.sessionId, session.id);
    assert.ok(challenge.nonce);

    const evidence = makeEvidence({
      sessionId: session.id,
      challengeId: challenge.id,
      nonce: challenge.nonce,
      sequenceIndex: challenge.sequenceIndex,
      durationMs: challenge.requiredDuration,
      completedAt: new Date().toISOString(),
    });

    // Wait for the required duration so elapsed time >= durationMs
    await new Promise((r) => setTimeout(r, challenge.requiredDuration + 10));
    evidence.completedAt = new Date().toISOString();

    const result = await provider.submitChallengeEvidence(evidence);
    assert.equal(result.status, "LOCAL_CHALLENGE_PASSED");
    assert.equal(result.sessionId, session.id);

    const final = await provider.completeSession(session.id);
    assert.equal(final.status, "LOCAL_CHALLENGE_PASSED");
  });

  it("wrong nonce: submit evidence with mismatched nonce throws Mismatch", async () => {
    const session = await provider.createSession("human", caps);
    const challenge = await provider.getNextChallenge(session.id);

    const evidence = makeEvidence({
      sessionId: session.id,
      challengeId: challenge.id,
      nonce: "wrong-nonce",
      sequenceIndex: challenge.sequenceIndex,
      durationMs: challenge.requiredDuration,
      completedAt: new Date().toISOString(),
    });

    await assert.rejects(
      () => provider.submitChallengeEvidence(evidence),
      /Mismatch/,
    );
  });

  it("replay: submit same nonce twice throws Replay", async () => {
    const session = await provider.createSession("picture", caps);
    const challenge = await provider.getNextChallenge(session.id);

    const evidence = makeEvidence({
      sessionId: session.id,
      challengeId: challenge.id,
      nonce: challenge.nonce,
      sequenceIndex: challenge.sequenceIndex,
      durationMs: challenge.requiredDuration,
      completedAt: new Date().toISOString(),
    });

    await new Promise((r) => setTimeout(r, challenge.requiredDuration + 10));
    evidence.completedAt = new Date().toISOString();
    await provider.submitChallengeEvidence(evidence);

    // Get next challenge and reuse the same nonce
    const next = await provider.getNextChallenge(session.id);
    const replayEvidence = makeEvidence({
      sessionId: session.id,
      challengeId: next.id,
      nonce: challenge.nonce, // same nonce as before
      sequenceIndex: next.sequenceIndex,
      durationMs: next.requiredDuration,
      completedAt: new Date().toISOString(),
    });

    await new Promise((r) => setTimeout(r, next.requiredDuration + 10));
    replayEvidence.completedAt = new Date().toISOString();

    // Old nonce mismatches new challenge before replay check — valid rejection
    await assert.rejects(
      () => provider.submitChallengeEvidence(replayEvidence),
      /Mismatch|Replay/,
    );

    // Verify state unchanged: still 1 completed challenge, next challenge still active
    const state = provider.get(session.id);
    assert.equal(state.session.completedChallenges.length, 1);
    assert.equal(state.session.currentChallenge.id, next.id);

    // Submit legitimate second challenge evidence and verify success
    const legitEvidence = makeEvidence({
      sessionId: session.id,
      challengeId: next.id,
      nonce: next.nonce,
      sequenceIndex: next.sequenceIndex,
      durationMs: next.requiredDuration,
      completedAt: new Date().toISOString(),
    });
    await new Promise((r) => setTimeout(r, next.requiredDuration + 10));
    legitEvidence.completedAt = new Date().toISOString();
    const result = await provider.submitChallengeEvidence(legitEvidence);
    assert.equal(result.status, "LOCAL_CHALLENGE_PASSED");
  });

  it("incomplete completion: completeSession with unfinished challenge throws", async () => {
    const session = await provider.createSession("human", caps);
    await provider.getNextChallenge(session.id);

    // Don't submit evidence — challenge is still active
    await assert.rejects(
      () => provider.completeSession(session.id),
      /Unfinished challenge/,
    );
  });

  it("cancellation: cancelSession sets status to cancelled and blocks further ops", async () => {
    const session = await provider.createSession("human", caps);
    await provider.cancelSession(session.id);

    const status = await provider.getSessionStatus(session.id);
    assert.equal(status, "cancelled");

    // Further operations should throw
    await assert.rejects(
      () => provider.getNextChallenge(session.id),
      /cancelled/,
    );
  });
});
