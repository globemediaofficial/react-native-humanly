import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GestureStateMachine } from "../src/pinch.ts";

const hand = (target = 8, x = 90) => {
  const p = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  p[9] = { x: 0, y: 100 };
  p[4] = { x: 0, y: 160 };
  [8, 12, 16, 20].forEach((i) => {
    p[i] = { x: 90, y: 160 };
  });
  p[target] = { x, y: 160 };
  return p;
};

const start = (sm) => {
  for (const t of [0, 100, 200, 300]) {
    assert.equal(sm.update(t, hand()).target, null);
  }
  const target = sm.update(400, hand()).target;
  assert.ok([8, 12, 16, 20].includes(target));
  return target;
};

describe("GestureStateMachine", () => {
  it("selects target only at 400ms", () => {
    const sm = new GestureStateMachine();
    const target = start(sm);
    assert.ok([8, 12, 16, 20].includes(target));
  });

  it("progress reaches 1 at 1100ms", () => {
    const sm = new GestureStateMachine();
    const target = start(sm);
    sm.update(500, hand(target, 45));
    for (const t of [600, 700, 800, 900, 1000, 1099]) {
      assert.ok(sm.update(t, hand(target, 15)).progress < 1);
    }
    assert.equal(sm.update(1100, hand(target, 15)).progress, 1);
  });

  it("reset then reopen different target", () => {
    const sm = new GestureStateMachine();
    const first = start(sm);
    sm.update(500, hand(first, 45));
    sm.reset();
    const second = start(sm);
    assert.notEqual(second, first);
  });

  it("gap >180ms resets", () => {
    const sm = new GestureStateMachine();
    const target = start(sm);
    sm.update(500, hand(target, 45));
    assert.equal(sm.update(700, hand(target, 15)).target, null);
  });

  it("wrong finger resets", () => {
    const sm = new GestureStateMachine();
    const target = start(sm);
    sm.update(500, hand(target, 45));
    sm.update(600, hand(target, 15));
    const other = target === 8 ? 12 : 8;
    const pts = hand(target, 15);
    pts[other] = { x: 28, y: 160 };
    assert.equal(sm.update(700, pts).target, null);
  });

  it("jump >70px resets", () => {
    const sm = new GestureStateMachine();
    const target = start(sm);
    sm.update(500, hand(target, 45));
    sm.update(600, hand(target, 15));
    assert.equal(sm.update(700, hand(target, 150)).target, null);
  });

  it("release to x45 mid hold clears progress", () => {
    const sm = new GestureStateMachine();
    const target = start(sm);
    sm.update(500, hand(target, 45));
    sm.update(600, hand(target, 15));
    for (const t of [700, 800, 900]) sm.update(t, hand(target, 15));
    assert.equal(sm.update(1000, hand(target, 45)).progress, 0);
  });
});
it("prevents target when hand moves continuously", () => {
  const sm = new GestureStateMachine();
  const target = 8;
  const base = hand(target, 90);
  for (let ms = 0; ms <= 500; ms += 100) {
    const pts = base.map((p) => ({ x: p.x + ms / 4, y: p.y }));
    const state = sm.update(ms, pts);
    assert(state.target === null);
  }
});
it("loss clears hold", () => {
  const sm = new GestureStateMachine();
  const target = start(sm);
  const s500 = sm.update(500, hand(target, 45));
  assert(s500.target === target);
  const s600 = sm.update(600, hand(target, 15));
  assert(s600.progress === 0);
  const s700 = sm.update(700, hand(target, 15));
  assert(s700.progress === 0.2);
  const s800 = sm.update(800, []);
  assert(s800.target === null);
  assert(s800.progress === 0);
});
