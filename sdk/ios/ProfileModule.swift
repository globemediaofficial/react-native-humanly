import ExpoModulesCore

public class ProfileModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FingerProfile")
    AsyncFunction("embed") { (path: String, pixels: [Double]) -> [Double] in
      FVModel.embedding(path, pixels: pixels.map { NSNumber(value: $0) }).map { $0.doubleValue }
    }
  }
}
