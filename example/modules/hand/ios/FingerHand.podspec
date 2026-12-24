Pod::Spec.new do |spec|
  spec.name           = "FingerHand"
  spec.version        = "0.6.1"
  spec.summary        = "Humanly hand tracking and profile photo matching"
  spec.homepage       = "https://github.com/globemediaofficial/react-native-humanly"
  spec.license        = "Humanly Attribution License 1.0"
  spec.author         = "CJM"

  spec.platforms      = { :ios => "16.4" }
  spec.swift_version  = "5.9"

  spec.static_framework = true

  spec.source         = { :http => "https://github.com/globemediaofficial/react-native-humanly/releases/download/v0.6.1/react-native-humanly-0.6.1.tgz" }
  spec.source_files   = "**/*.{swift,h,mm}"

  spec.dependency "ExpoModulesCore"
  spec.dependency "onnxruntime-c", "1.24.3"
  spec.libraries = "c++"
  spec.pod_target_xcconfig = { "CLANG_CXX_LANGUAGE_STANDARD" => "c++17" }
end
