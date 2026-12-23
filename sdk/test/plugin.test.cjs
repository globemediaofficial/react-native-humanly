const {test}=require('node:test');
const assert=require('node:assert/strict');
const {patchPodfile}=require('../app.plugin.js');
test('Expo regenerates one local ONNX pod and replaces obsolete in-tree overrides',()=>{
  for(const old of ["", "  pod 'onnxruntime-c', :path => './vendor/onnxruntime-c'\n"]){
    const patched=patchPodfile("target 'sample' do\n"+old+"  use_expo_modules!\nend\n");
    assert.equal(patched,patchPodfile(patched));
    assert.equal(patched.split("pod 'onnxruntime-c'").length,2);
    assert.match(patched,/\.\.\/.expo\/onnx-1\.24\.3\/vendor\/onnxruntime-c/);
  }
  assert.throws(()=>patchPodfile("target 'unknown' do\nend"));
});
