const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { configureVerification } = require("../dist/ui/configureVerification.js");

describe("resolve", () => {
  it("hosted baseUrl resolves to humanly.addrite.uk", () => {
    const cfg = configureVerification({ baseUrl: "default", apiKey: "pk_test" });
    assert.equal(cfg.backend.baseUrl, "https://humanly.addrite.uk");
  });

  it("public key identifies the app only", async () => {
    const cfg = configureVerification({ baseUrl: "default", apiKey: "pk_test" });
    const headers = await cfg.backend.headers();
    assert.deepEqual(headers, {"X-Humanly-Key":"pk_test"});
  });

  it("default forbids custom headers", () => {
    assert.throws(() => {
      configureVerification({
        baseUrl: "default",
        apiKey: "pk_test",
        headers: { "X-Custom": "val" },
      });
    }, /Custom headers require self-hosting/);
  });

  it("invalid key with whitespace throws", () => {
    assert.throws(() => {
      configureVerification({ baseUrl: "default", apiKey: "bad key" });
    }, /Invalid apiKey/);
  });
});
const {RemoteChallengeProvider}=require("../dist/core/ChallengeProvider.js");
it("rejects server secrets and missing request credentials",async()=>{
 assert.throws(()=>configureVerification({baseUrl:"default",apiKey:"sk_private"}))
 const {backend}=configureVerification({baseUrl:"default",apiKey:"pk_demo"})
 await assert.rejects(new RemoteChallengeProvider(backend).createSession("hand",{}),/signed verification/)
});
for (const mode of ["hand","face"]) it("binds a single request throughout "+mode,async()=>{
 let called=0, sent=0;
 const {backend}=configureVerification({baseUrl:"default",apiKey:"pk_example",fetch:async(url,init)=>{
   sent++;
   assert.equal(init.headers["X-Humanly-Key"],"pk_example");
   assert.equal(init.headers.Authorization,"Bearer ticket");
   if(url.endsWith("/next"))return Response.json({});
   return Response.json({total:mode==="hand"?2:4,session:{id:"id",provider:"remote",verificationType:mode,status:"created",expiresAt:new Date(Date.now()+30000),capabilities:{faceMatching:mode==="face",videoRequired:true}}});
 }});
 const provider=new RemoteChallengeProvider({...backend,[mode==="hand"?"handVideo":"profileVideo"]:{},verificationRequest:async()=>{called++;return "ticket"}});
 await provider.createSession(mode,{});
 await provider.getNextChallenge("id");
 assert.equal(sent,2);
 assert.equal(called,1);
});
