import ExpoModulesCore

public class HandModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FingerHand")

    View(HandView.self) {
      Events("onPose")
      AsyncFunction("startVideo") { (view: HandView, promise: Promise) in
        view.startVideo(promise)
      }
      AsyncFunction("finishVideo") { (view: HandView, promise: Promise) in
        view.finishVideo(promise)
      }
      AsyncFunction("cancelVideo") { (view: HandView, promise: Promise) in
        view.cancelVideo(promise)
      }
    }
  }
}
