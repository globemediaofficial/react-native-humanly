Pod::Spec.new do |spec|
  spec.name           = "FingerHand"
  spec.version        = "0.2.1"
  spec.summary        = "Finger Verify hand tracking and profile inference"
  spec.homepage       = "https://www.npmjs.com/package/finger-verify-ui"
  spec.license        = "MIT"
  spec.author         = "CJM"

  spec.platforms      = { :ios => "16.4" }
  spec.swift_version  = "5.9"

  spec.static_framework = true

  spec.source         = { :http => "https://registry.npmjs.org/finger-verify-ui/-/finger-verify-ui-0.2.1.tgz" }
  spec.source_files   = "**/*.{swift,h,mm}"

  spec.dependency "ExpoModulesCore"
  spec.dependency "onnxruntime-c", "1.24.3"
  spec.libraries = "c++"
  spec.pod_target_xcconfig = { "CLANG_CXX_LANGUAGE_STANDARD" => "c++17" }
end
