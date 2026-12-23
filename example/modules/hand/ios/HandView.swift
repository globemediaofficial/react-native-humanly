import UIKit
import ExpoModulesCore
import AVFoundation
import Vision

final class HandView: ExpoView, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureFileOutputRecordingDelegate {
  let onPose = EventDispatcher()
  private let session = AVCaptureSession()
  private let queue = DispatchQueue(label: "hand.capture")
  private var previewLayer: AVCaptureVideoPreviewLayer?
  private var output: AVCaptureVideoDataOutput?
  private var movieOutput: AVCaptureMovieFileOutput?
  private var pendingPromise: Promise?
  private var pendingFile: URL?
  private var finishing = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    let preview = AVCaptureVideoPreviewLayer(session: session)
    preview.videoGravity = .resizeAspectFill
    preview.frame = bounds
    layer.addSublayer(preview)
    previewLayer = preview
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    window == nil ? stop() : start()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    previewLayer?.frame = bounds
  }

  private func start() {
    queue.async { [weak self] in
      guard let self else { return }
      switch AVCaptureDevice.authorizationStatus(for: .video) {
      case .authorized: self.configure()
      case .notDetermined:
        AVCaptureDevice.requestAccess(for: .video) { [weak self] ok in
          DispatchQueue.main.async {
            ok ? self?.queue.async { self?.configure() }
              : self?.emitError("camera permission denied")
          }
        }
      default: self.emitError("camera permission denied")
      }
    }
  }

private func stop() {
  let session = self.session
  self.queue.async {
    self.abortVideo()
    if session.isRunning {
      session.stopRunning()
    }
  }
}

  private func configure() {
    if session.isRunning { return }
    if output != nil {
      session.startRunning()
      return
    }
    session.beginConfiguration()
    session.sessionPreset = .hd1280x720
    guard
      let dev = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
      let input = try? AVCaptureDeviceInput(device: dev),
      session.canAddInput(input)
    else { session.commitConfiguration(); emitError("camera unavailable"); return }
    session.addInput(input)

    let out = AVCaptureVideoDataOutput()
    out.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
    out.alwaysDiscardsLateVideoFrames = true
    out.setSampleBufferDelegate(self, queue: queue)
    guard session.canAddOutput(out) else { session.commitConfiguration(); emitError("camera unavailable"); return }
    session.addOutput(out)
    output = out

    let movie = AVCaptureMovieFileOutput()
    movie.maxRecordedDuration = CMTime(seconds: 25, preferredTimescale: 600)
    movie.maxRecordedFileSize = 33554432
    if session.canAddOutput(movie) {
      session.addOutput(movie)
      movieOutput = movie
      movie.connection(with: .video)?.videoOrientation = .portrait
    }

    for conn in [out.connection(with: .video), movieOutput?.connection(with: .video), previewLayer?.connection].compactMap({ $0 })
    where conn.isVideoOrientationSupported { conn.videoOrientation = .portrait }

    session.commitConfiguration()
    session.startRunning()
  }

  func captureOutput(_ output: AVCaptureOutput, didOutput sb: CMSampleBuffer,
                     from connection: AVCaptureConnection) {
    guard let pb = CMSampleBufferGetImageBuffer(sb) else { return }
    let req = VNDetectHumanHandPoseRequest()
    req.maximumHandCount = 2
    let handler = VNImageRequestHandler(cvPixelBuffer: pb, orientation: .up)
    try? handler.perform([req])

    let w = CGFloat(CVPixelBufferGetWidth(pb))
    let h = CGFloat(CVPixelBufferGetHeight(pb))
    var raw: [CGPoint] = []
    if req.results?.count == 1, let obs = req.results?.first {
      for name in HandView.joints {
        guard let j = try? obs.recognizedPoint(name), j.confidence > 0.3 else {
          raw = []
          break
        }
        raw.append(j.location)
      }
    }

    let ts = CMSampleBufferGetPresentationTimeStamp(sb)
    let ms = ts.isValid ? Double(CMTimeGetSeconds(ts) * 1000) : Double.nan
    guard ms.isFinite else { return }

    DispatchQueue.main.async { [weak self] in
      guard let self, self.window != nil else { return }
      let b = self.bounds
      let scale = max(b.width / w, b.height / h)
      let ox = (w * scale - b.width) / 2, oy = (h * scale - b.height) / 2
      let pts: [[String: Double]] = raw.map {
        ["x": Double($0.x * w * scale - ox), "y": Double((1 - $0.y) * h * scale - oy)]
      }
      self.onPose(["ms": ms, "points": pts])
    }
  }
  private static let maxMovieBytes: Int = 32 * 1024 * 1024

  private func abortVideo() {
    pendingPromise?.reject("E_VIDEO", "cancelled")
    pendingPromise = nil
    finishing = false
      if self.movieOutput?.isRecording == true {
        self.movieOutput?.stopRecording()
      }
  }

  func startVideo(_ promise: Promise) {
    queue.async { [weak self] in
      guard let self else { return }
      if self.pendingFile != nil {
        promise.reject("E_VIDEO", "recording unavailable")
        return
      }
      guard let movie = self.movieOutput, movie.isRecording == false else {
        promise.reject("E_VIDEO", "recording unavailable")
        return
      }
      let tmp = URL(fileURLWithPath: NSTemporaryDirectory())
        .appendingPathComponent(UUID().uuidString)
        .appendingPathExtension("mov")
      self.pendingPromise = promise
      self.pendingFile = tmp
      movie.startRecording(to: tmp, recordingDelegate: self)
    }
  }

  func finishVideo(_ promise: Promise) {
    queue.async { [weak self] in
      guard let self else { return }
      guard let movie = self.movieOutput, movie.isRecording else {
        promise.reject("E_VIDEO", "no recording in progress")
        return
      }
      self.finishing = true
      self.pendingPromise = promise
      movie.stopRecording()
    }
  }

  func cancelVideo(_ promise: Promise) {
    queue.async {
        self.abortVideo()
        promise.resolve(nil)
    }
}

  func fileOutput(_ fileOutput: AVCaptureFileOutput,
                         didStartRecordingTo fileURL: URL,
                         from connections: [AVCaptureConnection]) {
    queue.async { [weak self] in
      guard let self, let promise = self.pendingPromise else { return }
      self.pendingPromise = nil
      promise.resolve(fileURL.absoluteString)
    }
  }

  func fileOutput(_ output: AVCaptureFileOutput,
                  didFinishRecordingTo outputFileURL: URL,
                  from connections: [AVCaptureConnection],
                  error: Error?) {
    queue.async { [weak self] in
      guard let self else { return }
      let promise = self.pendingPromise
      let file = self.pendingFile ?? outputFileURL
      let wasFinishing = self.finishing
      self.finishing = false
      self.pendingPromise = nil
      self.pendingFile = nil

      if let error {
        try? FileManager.default.removeItem(at: file)
        promise?.reject("E_VIDEO", error.localizedDescription)
      } else if wasFinishing {
        if let promise {
          promise.resolve(outputFileURL.absoluteString)
        } else {
          try? FileManager.default.removeItem(at: file)
        }
      } else if let promise {
        promise.reject("E_VIDEO", "recording cancelled")
        try? FileManager.default.removeItem(at: file)
      } else if Self.maxMovieBytes > 0,
                (try? outputFileURL.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0 > Self.maxMovieBytes {
        try? FileManager.default.removeItem(at: outputFileURL)
        promise?.reject("E_VIDEO", "recording exceeds 32MiB cap")
      } else {
        try? FileManager.default.removeItem(at: file)
      }
    }
  }

  private func emitError(_ msg: String) {
    DispatchQueue.main.async { [weak self] in self?.onPose(["error": msg]) }
  }

  private static let joints: [VNHumanHandPoseObservation.JointName] = [
    .wrist, .thumbCMC, .thumbMP, .thumbIP, .thumbTip,
    .indexMCP, .indexPIP, .indexDIP, .indexTip,
    .middleMCP, .middlePIP, .middleDIP, .middleTip,
    .ringMCP, .ringPIP, .ringDIP, .ringTip,
    .littleMCP, .littlePIP, .littleDIP, .littleTip
  ]
}
