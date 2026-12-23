const {it}=require("node:test");
const assert=require("node:assert/strict");
const {configureVerification}=require("../dist/ui/configureVerification.js");
const {RemoteChallengeProvider}=require("../dist/core/ChallengeProvider.js");
it("rejects server secrets and missing request credentials",async()=>{
 assert.throws(()=>configureVerification({backend:"hosted",apiKey:"sk_private"}))
 const {backend}=configureVerification({backend:"hosted",apiKey:"pk_demo"})
 await assert.rejects(new RemoteChallengeProvider(backend).createSession("hand",{}),/signed verification/)
});
for (const mode of ["hand","face"]) it("binds a single request throughout "+mode,async()=>{
 let called=0, sent=0;
 const {backend}=configureVerification({backend:"hosted",apiKey:"pk_example"});
 const transport=async(url,init)=>{
   sent++;
   assert.equal(init.headers["X-Humanly-Key"],"pk_example");
   assert.equal(init.headers.Authorization,"Bearer ticket");
   if(url.endsWith("/next"))return Response.json({});
   return Response.json({total:mode==="hand"?2:4,session:{id:"id",provider:"remote",verificationType:mode,status:"created",expiresAt:new Date(Date.now()+30000),capabilities:{faceMatching:mode==="face",videoRequired:true}}});
 };
 const provider=new RemoteChallengeProvider({...backend,fetch:transport,[mode==="hand"?"handVideo":"profileVideo"]:{},verificationRequest:async()=>{called++;return "ticket"}});
 await provider.createSession(mode,{});
 await provider.getNextChallenge("id");
 assert.equal(sent,2);
 assert.equal(called,1);
});
it("requires a custom processor and rejects obsolete configuration",()=>{
 for(const options of [{backend:"custom"},{backend:"custom",apiKey:"pk_a",processVerification:async()=>{}},{baseUrl:"default",apiKey:"pk_a"},{backend:"hosted",apiKey:"pk_a",processVerification:async()=>{}}])
   assert.throws(()=>configureVerification(options));
});
for(const type of ["face","hand"]) it("custom receives the hosted transport object including unmodified "+type+" video",async()=>{
 const video=new Blob(["test"],{type:"video/mp4"});
 const calls=[];
 const config=configureVerification({backend:"custom",processVerification:async req=>{
   calls.push(req);
   assert.ok(req.signal instanceof AbortSignal);
   assert.equal(req.headers["X-Humanly-Key"],undefined);
   if(req.path==="/sessions") return Response.json({total:type==="face"?4:2,session:{id:"id",provider:"remote",verificationType:type,status:"created",expiresAt:new Date(Date.now()+60000),capabilities:{faceMatching:type==="face",videoRequired:true}}});
   if(req.path.endsWith("cancel"))return new Response(null,{status:204});
   if(req.path.endsWith("complete"))return Response.json({sessionId:"id",status:"REJECTED",reason:"NO_VERIFIER"});
   return Response.json({status:"active"});
 }});
 const provider=new RemoteChallengeProvider({...config.backend,[type==="face"?"profileVideo":"handVideo"]:{mark:()=>2000,finish:async()=>video,dispose(){}}});
 await provider.createSession(type,{});
 await provider.getNextChallenge("id");
 await provider.submitChallengeEvidence({sessionId:"id",nonce:"abc"});
 await provider.getSessionStatus("id");
 assert.equal((await provider.completeSession("id")).status,"REJECTED");
 await provider.cancelSession("id");
 assert.deepEqual(calls.map(r=>r.path),["/sessions","/sessions/id/next","/sessions/id/evidence","/sessions/id","/sessions/id/complete","/sessions/id/cancel"]);
 assert.equal(calls[0].body.type,type);
 assert.equal(calls[2].body.videoMs,2000);
 assert.equal(calls[3].method,"GET");
 assert.equal(calls[4].body,video);
 assert.equal(calls[4].kind,"video");
});
