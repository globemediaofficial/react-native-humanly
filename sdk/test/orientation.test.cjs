const {test}=require("node:test");
const assert=require("node:assert/strict");
const {cameraOrientation,LiveTracker}={...require("../dist/core/CameraOrientation"),...require("../dist/core/LiveTracker")};
test("iOS selfie tilt left accepts positive detector roll and rejects right tilt",()=>{
  const config=cameraOrientation("ios");
  assert.equal(config.mirrored,true);
  assert.equal(config.mirrorRoll,true);
  const tracker=new LiveTracker(config);
  tracker.setChallenge({type:"tilt_left",requiredDuration:300});
  const frame=(now,rollAngle)=>tracker.observeFace(now,[{bounds:{x:10,y:10,width:50,height:50},
    rollAngle,yawAngle:0,pitchAngle:0}],100,100);
  for(let now=0;now<=400;now+=100) assert.equal(frame(now,-12).challenge.progress,0);
  assert.equal(frame(500,12).display.actions[0],"TILT_LEFT");
  for(let now=600;now<=800;now+=100) assert.equal(frame(now,9).challenge.complete,now===800);
});
test("preview reflection and detector signs are independent for both cameras on both platforms",()=>{
  for(const platform of ["ios","android"]) for(const facing of ["front","back"]) {
    for(const mirrorMode of ["auto","on","off"]){
      const config=cameraOrientation(platform,{facing,mirrorMode});
      assert.equal(config.previewMirrored,mirrorMode==="on"||mirrorMode==="auto"&&facing==="front");
      const sign=platform==="ios"&&facing==="front"?-1:1;
      for(const [type,axis,value] of [["tilt_left","rollAngle",-11*sign],["tilt_right","rollAngle",11*sign],
        ["turn_left","yawAngle",13*sign],["turn_right","yawAngle",-13*sign],["look_up","pitchAngle",12],
        ["smile","smilingProbability",.8]]){
        const tracker=new LiveTracker(config);
        tracker.setChallenge({type,requiredDuration:300});
        const face={bounds:{x:10,y:10,width:50,height:50},rollAngle:0,yawAngle:0,pitchAngle:0,[axis]:value};
        for(let ms=0;ms<=300;ms+=100)assert.equal(tracker.observeFace(ms,[face],100,100).challenge.complete,ms===300);
      }
    }
  }
});
