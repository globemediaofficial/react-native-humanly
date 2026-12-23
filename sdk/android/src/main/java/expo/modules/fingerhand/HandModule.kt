package expo.modules.fingerhand

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class HandModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FingerHand")

    View(HandView::class) {
      Events("onPose")
      AsyncFunction("startVideo") { view: HandView, promise: expo.modules.kotlin.Promise ->
          view.startVideo(promise)
      }
      
      AsyncFunction("finishVideo") { view: HandView, promise: expo.modules.kotlin.Promise ->
          view.finishVideo(promise)
      }
      
      AsyncFunction("cancelVideo") { view: HandView, promise: expo.modules.kotlin.Promise ->
          view.cancelVideo(promise)
      }
    }
  }
}
