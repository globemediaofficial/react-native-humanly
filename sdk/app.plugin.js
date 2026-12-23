const { withPodfile } = require("expo/config-plugins");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

function patchPodfile(contents) {
  const declaration = "  pod 'onnxruntime-c', :path => '../.expo/onnx-1.24.3/vendor/onnxruntime-c'";
  const existing = /^[ \t]*pod\s+['"]onnxruntime-c['"].*$/m;
  if (existing.test(contents)) return contents.replace(existing, declaration);
  const anchor = /^[ \t]*use_expo_modules!.*$/m;
  if (!anchor.test(contents)) throw Error("Cannot find use_expo_modules! in the app Podfile");
  return contents.replace(anchor, line => declaration + "\n" + line);
}

module.exports = function withProfileRuntime(config) {
  return withPodfile(config, mod => {
    const cache = path.join(mod.modRequest.projectRoot, ".expo", "onnx-1.24.3");
    const folder = path.join(cache, "vendor", "onnxruntime-c");
    if (!fs.existsSync(path.join(folder, "onnxruntime-c.podspec.json")) ||
        !fs.existsSync(path.join(folder, "onnxruntime.xcframework", "Info.plist"))) {
      execFileSync("/bin/bash", [path.join(__dirname, "prepare-ios-runtime.sh"), cache], {stdio:"inherit"});
    }
    mod.modResults.contents = patchPodfile(mod.modResults.contents);
    return mod;
  });
};
module.exports.patchPodfile = patchPodfile;
