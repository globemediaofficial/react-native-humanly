package expo.modules.fingerhand

import android.graphics.Matrix
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import expo.modules.kotlin.Promise
import java.io.File
import kotlin.math.max
import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.os.SystemClock
import android.util.Log
import android.view.View
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarkerResult
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.types.Enumerable
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class HandView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {

  private val videoCapture = VideoCapture.withOutput(
    Recorder.Builder()
      .setQualitySelector(QualitySelector.from(Quality.HD))
      .build()
  )
  private var pendingRotateDegrees = 0
  @Volatile private var rotatedWidth = 0
  @Volatile private var rotatedHeight = 0


  private var recording: Recording? = null
  private var starting: Promise? = null
  private var finishing: Promise? = null


fun startVideo(promise: Promise) {
    if (recording != null) {
        promise.reject("IN_PROGRESS","Recording already in progress",null)
        return
    }
    starting = promise
    val file = File.createTempFile("hand", ".mp4", context.cacheDir)
    recording = videoCapture.output
        .prepareRecording(context, FileOutputOptions.Builder(file)
            .setDurationLimitMillis(25000L)
            .setFileSizeLimit(33554432L)
            .build())
        .start(ContextCompat.getMainExecutor(context)) { event ->
            when (event) {
                is VideoRecordEvent.Start -> {
                    starting?.resolve(null)
                    starting = null
                }
                is VideoRecordEvent.Finalize -> {
                    if (!event.hasError() && finishing != null) {
                        finishing?.resolve(android.net.Uri.fromFile(file).toString())
                    } else {
                        file.delete()
                        (starting ?: finishing)?.reject("RECORDING_FAILED",event.cause?.message,event.cause)
                    }
                    recording = null
                    starting = null
                    finishing = null
                }
                else -> Unit
            }
        }
}
fun finishVideo(promise: Promise) {
    if (recording == null) {
        promise.reject("NOT_RECORDING","No recording in progress",null)
        return
    }
    finishing = promise
    recording?.stop()
}
  fun cancelVideo(promise: Promise) {
    abortVideo()
    promise.resolve(null)
  }

  private fun abortVideo() {
    val pending = finishing ?: starting
    pending?.reject("E_VIDEO", "Video cancelled", null)
    finishing = null
    starting = null
    recording?.stop()
    recording = null
  }

  val onPose by EventDispatcher()

  private val previewView = PreviewView(context)
  private var cameraProvider: ProcessCameraProvider? = null
  private var handLandmarker: HandLandmarker? = null
  private var analysisExecutor: ExecutorService? = null
  private var isAnalyzing = false

  init {
    addView(previewView)
    previewView.layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    startCamera()
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    stopCamera()
  }

  private fun startCamera() {
    val context = this.context
    val appContext = this.appContext

    // Get lifecycle owner from current activity
    val lifecycleOwner = appContext.currentActivity as? LifecycleOwner
    if (lifecycleOwner == null) {
      Log.e(TAG, "No lifecycle owner available")
      return
    }

    // Check CAMERA permission
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA)
        != PackageManager.PERMISSION_GRANTED) {
      Log.e(TAG, "CAMERA permission not granted")
      return
    }

    // Initialize executor for image analysis
    analysisExecutor = Executors.newSingleThreadExecutor()

    // Initialize MediaPipe HandLandmarker
    val baseOptions = BaseOptions.builder()
      .setModelAssetPath("hand_landmarker.task")
      .build()

    val options = HandLandmarker.HandLandmarkerOptions.builder()
      .setBaseOptions(baseOptions)
      .setRunningMode(RunningMode.LIVE_STREAM)
      .setNumHands(1)
      .setMinHandDetectionConfidence(0.5f)
      .setMinHandPresenceConfidence(0.5f)
      .setMinTrackingConfidence(0.5f)
      .setResultListener { result, inputImage ->
        handleHandLandmarkerResult(result)
        inputImage.close()
      }
      .setErrorListener { error ->
        handleError(error)
      }
      .build()

    handLandmarker = HandLandmarker.createFromOptions(context, options)
    isAnalyzing = true

    // Bind camera
    val cameraProviderFuture = ProcessCameraProvider.getInstance(context)
    cameraProviderFuture.addListener({
      try {
        cameraProvider = cameraProviderFuture.get()

        // Preview use case
        val preview = Preview.Builder().build()
        preview.setSurfaceProvider(previewView.surfaceProvider)

        // Image analysis use case
        val imageAnalysis = ImageAnalysis.Builder()
          .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
          .build()

        imageAnalysis.setAnalyzer(analysisExecutor!!) { imageProxy ->
          processImage(imageProxy)
        }

        // Bind to lifecycle
        cameraProvider?.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, imageAnalysis, videoCapture)
      } catch (e: Exception) {
        Log.e(TAG, "Camera binding failed", e)
      }
    }, ContextCompat.getMainExecutor(context))
  }

  private fun stopCamera() {
  abortVideo()
    cameraProvider?.unbindAll()
    cameraProvider = null

    handLandmarker?.close()
    handLandmarker = null

    analysisExecutor?.shutdown()
    analysisExecutor = null

    isAnalyzing = false
  }

  private fun processImage(imageProxy: ImageProxy) {
    if (!isAnalyzing) {
      imageProxy.close()
      return
    }

    try {
      // Convert ImageProxy to Bitmap
      val rotationDegrees = imageProxy.imageInfo.rotationDegrees
    val rawBitmap = imageProxy.toBitmap()
    val matrix = Matrix()
    matrix.postRotate(rotationDegrees.toFloat())
    val bitmap = Bitmap.createBitmap(
      rawBitmap, 0, 0, rawBitmap.width, rawBitmap.height, matrix, true
    )
    pendingRotateDegrees = rotationDegrees
    rotatedWidth = bitmap.width
    rotatedHeight = bitmap.height
      val mpImage = BitmapImageBuilder(bitmap).build()

      // Get timestamp in milliseconds
      val timestamp = SystemClock.uptimeMillis()

      // Detect hand landmarks (async, result delivered via listener)
      handLandmarker?.detectAsync(mpImage, timestamp)
    } catch (e: Exception) {
      Log.e(TAG, "Error processing image", e)
    } finally {
      imageProxy.close()
    }
  }

  private fun handleHandLandmarkerResult(result: HandLandmarkerResult) {
    try {
      if (result.landmarks().isEmpty()) {
        // No hands detected — emit empty points
        onPose(
          mapOf(
            "points" to emptyList<Map<String, Float>>(),
            "ms" to SystemClock.uptimeMillis().toDouble()
          )
        )
        return
      }

      // Use first hand only (numHands=1)
      val landmarks = result.landmarks()[0]
      val w = width.toFloat().coerceAtLeast(1f)
val h = height.toFloat().coerceAtLeast(1f)
val scale = max(w / rotatedWidth, h / rotatedHeight)
val points = landmarks.map { landmark ->
    mapOf(
        "x" to (0.5f + (landmark.x() - 0.5f) * rotatedWidth * scale / w),
        "y" to (0.5f + (landmark.y() - 0.5f) * rotatedHeight * scale / h)
    )
}

      onPose(
        mapOf(
          "points" to points,
          "ms" to SystemClock.uptimeMillis().toDouble()
        )
      )
    } catch (e: Exception) {
      Log.e(TAG, "Error handling hand landmarks", e)
      onPose(
        mapOf(
          "points" to emptyList<Map<String, Float>>(),
          "ms" to SystemClock.uptimeMillis().toDouble(),
          "error" to (e.message ?: "Hand tracking failed")
        )
      )
    }
  }

  private fun handleError(error: Throwable) {
    Log.e(TAG, "HandLandmarker error", error)
    onPose(
      mapOf(
        "points" to emptyList<Map<String, Float>>(),
        "ms" to SystemClock.uptimeMillis().toDouble(),
        "error" to (error.message ?: "Hand tracking failed")
      )
    )
  }

  companion object {
    private const val TAG = "HandView"
  }
}
