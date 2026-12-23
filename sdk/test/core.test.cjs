const { test } = require("node:test");
const assert = require("node:assert/strict");
const { LiveTracker, VerificationFlow, RemoteChallengeProvider, PreviewFilter } = {...require("../dist/core/LiveTracker"),...require("../dist/core/LocalVerificationFlow"),...require("../dist/core/Tracking"),...require("../dist/core/ChallengeProvider")};

const challenge = (type = "turn_left") => ({
  type, id: "c1", sessionId: "s1", nonce: "n1", sequenceIndex: 0,
  parameters: type === "pinch_index" ? { targetFinger: 8 } : {},
  issuedAt: new Date(Date.now() - 2000).toISOString(),
  expiresAt: new Date(Date.now() + 30000).toISOString(), timeout: 30000, requiredDuration: 500,
});
const face = { bounds: {x: 10, y: 10, width: 60, height: 60}, trackingId: 7,
  yawAngle: 11, pitchAngle: 0, rollAngle: 0 };
function tracker(type, opts) {
  const t = new LiveTracker(opts);
  t.setChallenge(challenge(type));
  return t;
}
test("holds tolerate small changes but do not earn time during loss", () => {
  const t = tracker();
  const frame = (ms, yawAngle) => t.observeFace(ms, [{...face, yawAngle}], 100, 100);
  assert.equal(frame(0, 9).challenge.progress, 0);
  frame(100, 11);
  assert.equal(frame(200, 8).challenge.progress, .2);
  assert.equal(t.observeFace(250, [], 100, 100).state, "paused");
  assert.equal(frame(480, 8).challenge.progress, .2);
  assert.equal(frame(580, 5).challenge.progress, 0);
});
test("mirrored turns and completed holds", () => {
  const t = tracker("turn_left", {mirrored: true});
  for (let i=0; i<=500; i+=100) {
    const r = t.observeFace(i, [{...face, yawAngle: -12}], 100, 100);
    assert.equal(r.challenge.complete, i === 500);
  }
});
test("loss across steps is terminal, including silence and late reentry", () => {
  const t = tracker();
  assert.equal(t.expired(1000),false);
  t.observeFace(1000,[face],100,100);
  t.setChallenge(challenge("blink"));
  assert.equal(t.expired(1349),false);
  assert.equal(t.expired(1350),true);
  assert.throws(()=>t.setChallenge(challenge()));
  assert.equal(t.observeFace(1400,[face],100,100).state,"lost");
  const u = tracker();
  u.observeFace(1,[face],100,100);
  assert.equal(u.observeFace(351,[face],100,100).state,"lost");
});
test("offscreen, multiple faces and identity switches cannot carry a hold", () => {
  for (const faces of [[face, face], [{...face, trackingId: 9}]]) {
    const t = tracker();
    t.observeFace(0,[face],100,100);
    assert.equal(t.observeFace(100, faces,100,100).state,"lost");
  }
  const t = tracker();
  t.observeFace(0,[face],100,100);
  assert.equal(t.observeFace(100,[{...face,bounds:{...face.bounds,x:95}}],100,100).state,"paused");
  assert.equal(t.expired(350),true);
});
test("display filter keys dots by name and forgets disappeared points", () => {
  const filter = new PreviewFilter();
  filter.update({a:{x:.1,y:.1}, b:{x:.9,y:.9}},0);
  const out = filter.update({b:{x:.91,y:.91}},30);
  assert.ok(out.b.x > .9 && out.b.x < .91);
  assert.equal(out.a,undefined);
  assert.equal(filter.update({a:{x:.11,y:.1}},60).a.x,.11);
});
test("pinch needs open hand, approach and hold. Losing the hand invalidates it", () => {
  const t = tracker("pinch_index");
  const points = Array.from({length:21},()=>({x:.3,y:.2}));
  points[9]={x:.3,y:.4};
  points[4]={x:.3,y:.6};
  for(const i of [8,12,16,20]) points[i]={x:.48,y:.6};
  const frame = ms => t.observeHand(ms,points,500,500);
  for(let ms=0;ms<=400;ms+=100) frame(ms);
  points[8]={x:.38,y:.6}; frame(500);
  points[8]={x:.34,y:.6}; frame(600);
  points[8]={x:.35,y:.6};
  assert.equal(frame(700).challenge.progress,.2);
  assert.equal(t.observeHand(800,[],500,500).state,"paused");
  assert.equal(frame(900).challenge.progress,.2);
  assert.equal(t.observeHand(1250,[],500,500).state,"lost");
  assert.equal(frame(1300).state,"lost");
});
test("local flow uses its entire provider plan, without HTTP", async () => {
  const flow = new VerificationFlow("face");
  await flow.start();
  const count = flow.totalCount;
  assert.ok(count >= 3);
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  try {
    for(let i=0;i<count;i++) {
      const start = now;
      now += flow.currentChallenge.requiredDuration;
      const outcome = await flow.completeCurrentChallenge(start,now);
      assert.equal(outcome.finished,i===count-1);
    }
    assert.equal(flow.finalResult.status,"LOCAL_CHALLENGE_PASSED");
  } finally { Date.now = real; }
});
function backend(finalStatus, override = {}) {
  let evidence;
  const calls = [];
  const provider = new RemoteChallengeProvider({
    baseUrl:"https://example.invalid/api", headers:async()=>({Authorization:"Bearer test"}),
    fetch:async(url,init)=>{
      assert.equal(init.headers.Authorization,"Bearer test");
      const op=url.split("/").pop();
      calls.push(op);
      if(op==="sessions") return Response.json({session:{id:"s1",provider:"remote",verificationType:"face",
        status:"created",expiresAt:new Date(Date.now()+60000).toISOString()},total:1});
      if(op==="next") return Response.json(challenge());
      if(op==="evidence") {
        evidence=JSON.parse(init.body);
        return Response.json({status:"AWAITING_SERVER_VERIFICATION",sessionId:"s1",evidence});
      }
      if(op==="complete") return Response.json({status:finalStatus,sessionId:"s1",evidence,...override});
      throw Error("Unexpected request");
    },
  });
  return {flow:new VerificationFlow("face",provider), calls};
}
test("backend verification needs explicit final approval bound to this session", async () => {
  for (const status of ["SERVER_VERIFIED","REJECTED","EXPIRED"]) {
    const {flow,calls}=backend(status);
    await flow.start();
    const now=Date.now();
    const result=await flow.completeCurrentChallenge(now-600,now);
    assert.equal(result.result.status,status);
    assert.deepEqual(calls,["sessions","next","evidence","complete"]);
  }
});
test("no backend fallback or cross-session acceptance",async()=>{
  for (const [status, override] of [["LOCAL_CHALLENGE_PASSED"],["AWAITING_SERVER_VERIFICATION"],
    ["SERVER_VERIFIED",{sessionId:"other"}],["SERVER_VERIFIED",{evidence:{nonce:"wrong"}}]]) {
    const {flow}=backend(status,override);
    await flow.start();
    const now=Date.now();
    await assert.rejects(flow.completeCurrentChallenge(now-600,now));
    assert.equal(flow.finalResult,null);
  }
  assert.throws(()=>new RemoteChallengeProvider({baseUrl:"http://insecure.invalid"}));
});
test("three successive turns survive jitter, missing non-yaw axes and short gaps", () => {
  for (const mirrored of [false, true]) {
    const t = tracker("turn_left", { mirrored, graceMs: 500 });
    let now = 0;
    function sample(yaw) {
      now += 100;
      return t.observeFace(now, [{...face, yawAngle: mirrored ? -yaw : yaw,
        pitchAngle: NaN, rollAngle: NaN}],100,100);
    }
    for (const [index, sign] of [1,-1,1].entries()) {
      if (index) {
        t.setChallenge(challenge(sign === 1 ? "turn_left" : "turn_right"));
        assert.match(sample(-12 * sign).challenge.hint, sign === 1 ? /left/ : /right/);
        if (index === 1) assert.equal(sample(1).challenge.progress,0);
      }
      assert.equal(sample(10 * sign).challenge.progress,0);
      assert.equal(sample(6.5 * sign).challenge.progress,.2);
      now += 300;
      assert.equal(t.observeFace(now,[],100,100).state,"paused");
      assert.equal(sample(8 * sign).challenge.progress,.2);
      for (let i=0;i<4;i++) assert.equal(sample(11*sign).challenge.complete,i===3);
    }
  }
});
test("repeating the same turn requires recentering and a fresh hold",()=>{
  const t=tracker();
  const frame=(ms,yawAngle)=>t.observeFace(ms,[{...face,yawAngle}],100,100).challenge;
  for(let ms=0;ms<=500;ms+=100) frame(ms,14);
  t.setChallenge(challenge());
  for(let ms=600;ms<=1200;ms+=100) assert.equal(frame(ms,14).progress,0);
  frame(1300,0);
  for(let ms=1400;ms<=1900;ms+=100) assert.equal(frame(ms,12).complete,ms===1900);
});
test("back-to-back native yaw reversals need no neutral frame or landmark coordinates", () => {
  const t = tracker("turn_right");
  let now=0;
  for(const sign of [-1,1,-1,1]) {
    if(now) t.setChallenge(challenge(sign===1?"turn_left":"turn_right"));
    for(let i=0;i<=5;i++) {
      const frame=t.observeFace(now,[{...face,yawAngle:sign*12}],100,100);
      assert.equal(frame.challenge.progress,i/5);
      assert.equal(frame.challenge.complete,i===5);
      now+=100;
    }
  }
  t.setChallenge(challenge("smile"));
  for(let i=0;i<=5;i++) {
    const frame=t.observeFace(now,[{...face,yawAngle:NaN,smilingProbability:.85}],100,100);
    assert.equal(frame.challenge.complete,i===5);
    now+=100;
  }
});
test("tilt after smile or blink reads native roll and appears on the overlay", () => {
  for (const previous of ["smile", "blink"]) {
    for (const mirrored of [true,false]) {
      for (const sign of [-1,1]) {
        const t=tracker(previous,{mirrored});
        for(let i=0;i<=5;i++){
          const eye = i===2 ? .1 : .9;
          const frame=t.observeFace(i*100,[{...face,smilingProbability:.9,
            leftEyeOpenProbability:eye,rightEyeOpenProbability:eye}],100,100);
          assert.equal(frame.challenge.complete,i===5);
        }
        t.setChallenge(challenge(sign===1?"tilt_right":"tilt_left"));
        const sample=(ms,roll)=>t.observeFace(ms,[{...face,
          rollAngle:roll*sign*(mirrored?-1:1), yawAngle:NaN, pitchAngle:NaN,
          smilingProbability:.9,leftEyeOpenProbability:.1,rightEyeOpenProbability:.1}],100,100);
        assert.equal(sample(600,NaN).challenge.progress,0);
        assert.equal(sample(700,-15).challenge.progress,0);
        const onset=sample(800,12);
        assert.equal(onset.display.actions[0],sign===1?"TILT_RIGHT":"TILT_LEFT");
        for(let i=1;i<=5;i++) assert.equal(sample(800+i*100,9).challenge.complete,i===5);
      }
    }
  }
});
test("custom detector may override roll independently of yaw", () => {
  const t = tracker("blink_twice", {mirrored:true, mirrorRoll:false, graceMs:500});
  let now = 0;
  function sample(rollAngle,eye=.9,yawAngle=0) {
    now+=100;
    return t.observeFace(now,[{...face,rollAngle,yawAngle,leftEyeOpenProbability:eye,
      rightEyeOpenProbability:eye}],100,100);
  }
  for(const eye of [.9,.1,.9,.1,.9]) sample(-4.8,eye);
  assert.equal(sample(-4.8).challenge.complete,true);
  t.setChallenge({...challenge("tilt_left"),requiredDuration:1000});
  for(const roll of [-4.8,-3.9,9.4]) assert.equal(sample(roll).challenge.progress,0);
  // The device log samples every 500 ms. Feed five camera frames per interval.
  let result;
  for(const roll of [-8.7,-9.4,-8.1,-6.3]) {
    for(let i=0;i<5;i++) result=sample(roll);
    if(roll===-8.7) assert.equal(result.display.actions[0],"TILT_LEFT");
  }
  assert.equal(result.challenge.complete,true);
  t.setChallenge(challenge("tilt_right"));
  assert.equal(sample(-9).challenge.progress,0);
  for(let i=0;i<6;i++) result=sample(9);
  assert.equal(result.challenge.complete,true);
  t.setChallenge(challenge("turn_left"));
  for(let i=0;i<6;i++) result=sample(0,.9,-11);
  assert.equal(result.challenge.complete,true);
});
test("package face angles are isolated per challenge, including pitch hold thresholds",()=>{
  for(const [type,axis,entry,release] of [
    ["look_up","pitchAngle",10,7],["look_down","pitchAngle",-10,-7],
    ["turn_left","yawAngle",10,6],["turn_right","yawAngle",-10,-6],
    ["tilt_left","rollAngle",-8,-6],["tilt_right","rollAngle",8,6],
  ]) {
    const t=tracker(type);
    const sample=(now,value)=>t.observeFace(now,[{...face,yawAngle:22,pitchAngle:22,
      rollAngle:22,[axis]:value}],100,100).challenge;
    sample(0,0);
    assert.equal(sample(100,0).progress,0);
    assert.equal(sample(200,entry).progress,0);
    for(let i=1;i<=5;i++) assert.equal(sample(200+i*100,release).complete,i===5);
  }
});
