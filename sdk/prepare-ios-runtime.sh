#!/bin/bash
# Optional fallback for hosts where the default CocoaPods ONNX CDN is unavailable.
set -euo pipefail
target="${1:-ios}/vendor/onnxruntime-c"
if [ -e "$target" ]; then echo "Already exists: $target"; exit 1; fi
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
if [ -n "${ONNX_NUGET_ARCHIVE:-}" ]; then
  cp "$ONNX_NUGET_ARCHIVE" "$work/runtime.zip"
else
  curl --retry 2 -fsSL https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.24.3/microsoft.ml.onnxruntime.1.24.3.nupkg -o "$work/runtime.zip"
fi
echo "e4ab3b236c1b803e1e7167fe9a75caa1b82a2fd4ae82abbd130937c07517bcdb  $work/runtime.zip" | shasum -a 256 -c -
unzip -p "$work/runtime.zip" runtimes/ios/native/onnxruntime.xcframework.zip > "$work/ios.zip"
mkdir -p "$work/pod" "$(dirname "$target")"
unzip -q "$work/ios.zip" -d "$work/pod"
unzip -p "$work/runtime.zip" LICENSE > "$work/pod/LICENSE"
cp -R "$work/pod/onnxruntime.xcframework/ios-arm64/onnxruntime.framework/Headers" "$work/pod/Headers"
cp "$(dirname "$0")/onnxruntime-c.podspec.json" "$work/pod/"
mv "$work/pod" "$target"
echo "Prepared ONNX Runtime 1.24.3 at $target"
