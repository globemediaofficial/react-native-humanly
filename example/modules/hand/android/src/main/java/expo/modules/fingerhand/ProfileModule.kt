package expo.modules.fingerhand

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.FloatBuffer

class ProfileModule : Module() {
  private val env by lazy { OrtEnvironment.getEnvironment() }
  private var session: OrtSession? = null

  override fun definition() = ModuleDefinition {
    Name("FingerProfile")
    AsyncFunction("embed") { path: String, pixels: List<Double> ->
      require(pixels.size == 3 * 112 * 112)
      synchronized(this@ProfileModule) {
        val model = session ?: OrtSession.SessionOptions().use { options ->
          options.setIntraOpNumThreads(2)
          env.createSession(path, options).also { session = it }
        }
        val values = FloatBuffer.wrap(FloatArray(pixels.size) { pixels[it].toFloat() })
        OnnxTensor.createTensor(env, values, longArrayOf(1, 3, 112, 112)).use { input ->
          model.run(mapOf("data" to input)).use { output ->
            val result = (output[0] as OnnxTensor).floatBuffer
            require(result.remaining() == 128)
            List(128) { result.get().toDouble() }
          }
        }
      }
    }
    OnDestroy { synchronized(this@ProfileModule) { session?.close(); session = null } }
  }
}
