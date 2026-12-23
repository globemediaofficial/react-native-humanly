const {test}=require("node:test");
const assert=require("node:assert/strict");
const {VerificationAttempt}=require("../dist/ui/session");
const {LocalChallengeProvider}=require("../dist/core/LocalChallengeProvider");
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const face={bounds:{x:5,y:5,width:90,height:90},trackingId:1,yawAngle:13,rollAngle:0,pitchAngle:0};
function remote(status="SERVER_VERIFIED",wait) {
  const calls=[];
  let evidence;
  const backend={baseUrl:"https://example.invalid",fetch:async(url,init)=>{
    const action=url.split("/").pop();
    calls.push(action);
    if(action==="sessions") return Response.json({session:{id:"s",status:"created",provider:"remote",
      verificationType:"face",expiresAt:new Date(Date.now()+60000)},total:1});
    if(action==="next") return Response.json({id:"c",sessionId:"s",type:"turn_left",parameters:{},
      sequenceIndex:0,nonce:"n",issuedAt:new Date(Date.now()-2000),expiresAt:new Date(Date.now()+30000),
      requiredDuration:300,timeout:30000});
    if(action==="evidence") {
      evidence=JSON.parse(init.body);
      if(wait) await wait;
      return Response.json({sessionId:"s",status:"AWAITING_SERVER_VERIFICATION",evidence});
    }
    if(action==="complete") return Response.json({sessionId:"s",status,evidence});
    if(action==="cancel") return new Response(null,{status:204});
    throw Error(action);
  }};
  return {backend,calls};
}
test("remote status is passed through once, with no local fallback",async()=>{
  for(const status of ["SERVER_VERIFIED","REJECTED","EXPIRED","LOCAL_CHALLENGE_PASSED"]){
    const {backend,calls}=remote(status);
    const states=[];
    const a=new VerificationAttempt({mode:"liveness",backend},s=>states.push(s),()=>assert.fail());
    await a.start();
    for(let i=0;i<=400;i+=100) a.face(i,[face],100,100);
    await flush();
    assert.equal(calls.filter(x=>x==="complete").length,1);
    if(status==="LOCAL_CHALLENGE_PASSED") assert.equal(states.at(-1).phase,"error");
    else assert.equal(states.at(-1).result.status,status);
    a.dispose();
  }
});
test("silent loss during submission cancels, discards delayed response and restarts once",async()=>{
  let release;
  const {backend,calls}=remote(undefined,new Promise(resolve=>{release=resolve}));
  let resets=0;
  const states=[];
  const a=new VerificationAttempt({mode:"liveness",backend},s=>states.push(s),()=>resets++);
  await a.start();
  for(let i=0;i<=300;i+=100) a.face(i,[face],100,100);
  await flush();
  a.tick(800);a.tick(900);
  release();await flush();
  assert.equal(resets,1);
  assert.equal(calls.at(-1),"cancel");
  assert.ok(!states.some(s=>s.result));
});
test("local hand attempt publishes a local pass after a complete pinch",async()=>{
  const original=Date.now;
  let time=original();
  Date.now=()=>time;
  try {
    const states=[];
    const a=new VerificationAttempt({mode:"hand",provider:new LocalChallengeProvider(()=>0)},s=>states.push(s),()=>assert.fail());
    await a.start();
    const points=Array.from({length:21},()=>({x:.3,y:.2}));
    points[9]={x:.3,y:.4};points[4]={x:.3,y:.6};
    for(const i of [8,12,16,20]) points[i]={x:.48,y:.6};
    for(let ms=0;ms<=1100;ms+=100){
      time+=100;
      if(ms===500)points[8]={x:.38,y:.6};
      if(ms===600)points[8]={x:.34,y:.6};
      a.hand(ms,points,500,500);
    }
    await flush();
    assert.equal(states.at(-1).result.status,"LOCAL_CHALLENGE_PASSED");
    a.dispose();
  }finally{Date.now=original;}
});
test("face mode fails closed without a profile or with invalid embeddings", async()=>{
  assert.throws(()=>new VerificationAttempt({mode:"face"},()=>{},()=>{}));
  const states=[];
  const a=new VerificationAttempt({mode:"face",profile:{reference:async()=>new Float32Array(0),capture:async()=>assert.fail()}},s=>states.push(s),()=>assert.fail());
  await a.start();
  assert.equal(states.at(-1).phase,"error");
  assert.ok(!states.some(s=>s.result));
});
test("profile backend must acknowledge both the matched profile and live actions", async()=>{
  for(const decision of [{},{profileMatched:true},{livenessPassed:true},{livenessPassed:true,profileMatched:true}]) {
    let i=0,last;
    let completeRaw, completeHeaders;
    const states=[];
    const backend={baseUrl:"https://example.invalid",fetch:async(url,init)=>{
      const op=url.split("/").pop();
      if(op==="sessions"){
        assert.equal(JSON.parse(init.body).purpose,"profile");
        return Response.json({session:{id:"s",status:"created",provider:"remote",capabilities:{faceMatching:true,videoRequired:true},
          verificationType:"face",expiresAt:new Date(Date.now()+60000)},total:4});
      }
      if(op==="next") return Response.json({id:"c"+i,sessionId:"s",type:i%2?"turn_right":"turn_left",parameters:{},
        sequenceIndex:i,nonce:"n"+i,issuedAt:new Date(Date.now()-2000),expiresAt:new Date(Date.now()+30000),
        requiredDuration:300,timeout:30000});
      if(op==="evidence") {
        const {videoMs,...evidence}=JSON.parse(init.body);
        assert.equal(videoMs,(i+1)*1000);
        assert.ok(!("liveJPEG" in JSON.parse(init.body)));
        i++;last=evidence;
        return Response.json({sessionId:"s",status:"AWAITING_SERVER_VERIFICATION",evidence});
      }
      if(op==="complete"){
        completeRaw=init.body;
        completeHeaders=init.headers;
        return new Response(JSON.stringify({status:"SERVER_VERIFIED",sessionId:"s",evidence:last,...decision}),{
          status:200,headers:{"Content-Type":"video/mp4"}});
      }
      return new Response(null,{status:204});
    }};
    const a=new VerificationAttempt({mode:"face",backend,profile:{capture:async()=>assert.fail(),video:{
      start:async()=>{},mark:()=>(i+1)*1000,finish:async()=>new Uint8Array([1,2,3]),dispose(){}
    }}},s=>states.push(s),()=>assert.fail());
    await a.start();
    // Prime video recording with first single-face frame
    a.face(0,[face],100,100);
    await flush();
    // Feed alternating turn_left/turn_right challenges
    let ms=0;
    for(;i<4&&ms<5000;ms+=50) {
      const yaw=i%2===0?13:-13;
      a.face(ms,[{...face,yawAngle:yaw}],100,100);
      await flush();
    }
    assert.equal(i,4);
    assert.equal(completeHeaders["Content-Type"],"video/mp4");
    assert.deepEqual(new Uint8Array(completeRaw),new Uint8Array([1,2,3]));
    assert.equal(states.at(-1).phase,decision.livenessPassed&&decision.profileMatched?"finished":"error");
    a.dispose();
  }
});

test("remote hand challenge extends grace window and ignores post-terminal ticks",async()=>{
  const evidenceCalls=[];
  let starts=0,resets=0;
  const backend={baseUrl:"https://example.test",fetch:async(url,init)=>{
    const action=url.split("/").pop();
    if(action==="sessions") return Response.json({total:2,session:{verificationType:"hand",id:"s",status:"created",provider:"remote",capabilities:{videoRequired:true},expiresAt:new Date(Date.now()+60000).toISOString()}});
    if(action==="next") return Response.json({sessionId:"s",id:"c",nonce:"n",type:"pinch_index",parameters:{targetFinger:8},sequenceIndex:0,issuedAt:new Date(Date.now()).toISOString(),expiresAt:new Date(Date.now()+30000).toISOString(),requiredDuration:800,timeout:35000});
    if(action==="evidence") {evidenceCalls.push(action);return Response.json({sessionId:"s",status:"AWAITING_SERVER_VERIFICATION",evidence:JSON.parse(init.body)});}
    if(action==="cancel") return new Response(null,{status:204});
    throw Error(action);
  }};
  const profile={video:{start:async()=>{starts++},mark:()=>1,finish:async()=>{throw Error()},dispose(){}},capture:async()=>""};
  let state;
  const a=new VerificationAttempt({mode:"hand", backend, profile},s=>{state=s},()=>resets++);
  await a.start();
  for(let ms=0;ms<=6000;ms+=100){a.hand(ms,[],500,500);a.tick(ms);assert(state.progress===0&&starts===0);}
  const pts=Array.from({length:21},()=>({x:.3,y:.2}));
  pts[9]={x:.3,y:.4};
  pts[4]={x:.3,y:.6};
  for(const i of [8,12,16,20])pts[i]={x:.48,y:.6};
  a.hand(6100,pts,500,500);
  await flush();
  for(let ms=6200;ms<=7300;ms+=100){
    if(ms===6800)pts[8].x=.38;
    if(ms===6900)pts[8].x=.34;
    a.hand(ms,pts,500,500);
  }
  assert(starts===1);
  assert(state.points.length===21);
  assert(state.progress>0&&state.progress<1);
  a.hand(7400,[],500,500);
  assert(state.progress===0);
  a.tick(7800);
  assert(resets===1);
  assert(evidenceCalls.length===0);
  a.dispose();
});
