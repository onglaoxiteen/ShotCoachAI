import UIKit
import QuartzCore
import AudioToolbox
import CoreImage
import ImageIO
import UniformTypeIdentifiers
@preconcurrency import AVFoundation
@preconcurrency import ExpoModulesCore

private final class SinglePhotoCaptureDelegate: NSObject, AVCapturePhotoCaptureDelegate {
  private static let encodeQueue = DispatchQueue(
    label: "com.shotcoach.photoEncodeQueue",
    qos: .userInitiated,
    autoreleaseFrequency: .workItem
  )
  private static let depthCIContext = CIContext(options: [.useSoftwareRenderer: false])

  private let quality: Float
  private let silent: Bool
  private let blurAperture: Float
  private let completion: (SinglePhotoCaptureDelegate, Result<[String: Any], Error>) -> Void

  init(
    quality: Double,
    silent: Bool,
    blurAperture: Double = 0.0,
    completion: @escaping (SinglePhotoCaptureDelegate, Result<[String: Any], Error>) -> Void
  ) {
    self.quality = Float(max(0.2, min(1.0, quality)))
    self.silent = silent
    self.blurAperture = Float(max(0.0, blurAperture))
    self.completion = completion
    super.init()
  }

  func photoOutput(
    _ output: AVCapturePhotoOutput,
    willCapturePhotoFor resolvedSettings: AVCaptureResolvedPhotoSettings
  ) {
    if silent {
      AudioServicesDisposeSystemSoundID(1108)
    }
  }

  func photoOutput(
    _ output: AVCapturePhotoOutput,
    didFinishProcessingPhoto photo: AVCapturePhoto,
    error: Error?
  ) {
    if let error {
      completion(self, .failure(error))
      return
    }
    guard let rawData = photo.fileDataRepresentation() else {
      completion(self, .failure(NSError(
        domain: "ShotCoachVision",
        code: 301,
        userInfo: [NSLocalizedDescriptionKey: "Không nhận được dữ liệu ảnh từ cảm biến."]
      )))
      return
    }

    let metadata = photo.metadata
    let depthData = photo.depthData
    let targetAperture = blurAperture
    let q = quality
    let done = completion
    let owner = self

    Self.encodeQueue.async {
      guard let uiImage = UIImage(data: rawData),
            let baseCGImage = uiImage.cgImage else {
        done(owner, .failure(NSError(
          domain: "ShotCoachVision",
          code: 302,
          userInfo: [NSLocalizedDescriptionKey: "Không giải mã được ảnh chụp."]
        )))
        return
      }

      var cgImage = baseCGImage
      if targetAperture > 0.1,
         let depthData,
         let blurred = Self.renderDepthBokehIfPossible(
           baseCGImage: baseCGImage,
           depthData: depthData,
           aperture: targetAperture
         ) {
        cgImage = blurred
      }

      let exifOrientation = Self.exifOrientation(for: uiImage.imageOrientation)
      let mutableMeta = NSMutableDictionary(dictionary: metadata)
      mutableMeta[kCGImagePropertyOrientation as NSString] = NSNumber(value: exifOrientation)
      mutableMeta[kCGImageDestinationLossyCompressionQuality as NSString] = NSNumber(value: q)

      let destData = NSMutableData()
      guard let dest = CGImageDestinationCreateWithData(
        destData,
        UTType.jpeg.identifier as CFString,
        1,
        nil
      ) else {
        done(owner, .failure(NSError(
          domain: "ShotCoachVision",
          code: 303,
          userInfo: [NSLocalizedDescriptionKey: "Không khởi tạo được bộ ghi JPEG."]
        )))
        return
      }

      CGImageDestinationAddImage(dest, cgImage, mutableMeta)
      guard CGImageDestinationFinalize(dest) else {
        done(owner, .failure(NSError(
          domain: "ShotCoachVision",
          code: 304,
          userInfo: [NSLocalizedDescriptionKey: "Không hoàn tất được file JPEG."]
        )))
        return
      }

      let outUrl = FileManager.default.temporaryDirectory
        .appendingPathComponent("sc_photo_\(UUID().uuidString).jpg")
      do {
        try (destData as Data).write(to: outUrl, options: .atomic)
        let uprightWidth = Int(round(uiImage.size.width * uiImage.scale))
        let uprightHeight = Int(round(uiImage.size.height * uiImage.scale))
        done(owner, .success([
          "uri": outUrl.absoluteString,
          "width": uprightWidth,
          "height": uprightHeight
        ]))
      } catch {
        done(owner, .failure(error))
      }
    }
  }

  private static func exifOrientation(for orientation: UIImage.Orientation) -> Int {
    switch orientation {
    case .up: return 1
    case .down: return 3
    case .left: return 8
    case .right: return 6
    case .upMirrored: return 2
    case .downMirrored: return 4
    case .leftMirrored: return 5
    case .rightMirrored: return 7
    @unknown default: return 1
    }
  }

  private static func renderDepthBokehIfPossible(
    baseCGImage: CGImage,
    depthData: AVDepthData,
    aperture: Float
  ) -> CGImage? {
    let convertedDepth: AVDepthData
    if depthData.depthDataType != kCVPixelFormatType_DisparityFloat32 {
      convertedDepth = depthData.converting(toDepthDataType: kCVPixelFormatType_DisparityFloat32)
    } else {
      convertedDepth = depthData
    }
    let inputImage = CIImage(cgImage: baseCGImage)
    let disparityImage = CIImage(
      cvPixelBuffer: convertedDepth.depthDataMap,
      options: [.auxiliaryDisparity: true]
    )
    let scaleX = inputImage.extent.width / max(1.0, disparityImage.extent.width)
    let scaleY = inputImage.extent.height / max(1.0, disparityImage.extent.height)
    let scaledDisparity = disparityImage.transformed(by: CGAffineTransform(scaleX: scaleX, y: scaleY))

    guard let filter = CIFilter(name: "CIDepthBlurEffect") else {
      return nil
    }
    filter.setValue(inputImage, forKey: kCIInputImageKey)
    filter.setValue(scaledDisparity, forKey: "inputDisparityImage")
    let clampedAperture = max(1.4, min(8.0, aperture))
    filter.setValue(NSNumber(value: clampedAperture), forKey: "inputAperture")
    filter.setValue(NSNumber(value: 0.75), forKey: "inputLumaNoiseScale")
    guard let output = filter.outputImage else {
      return nil
    }
    return depthCIContext.createCGImage(output, from: inputImage.extent)
  }
}

public final class ShotCoachVisionView: ExpoView {
  public override class var layerClass: AnyClass {
    AVCaptureVideoPreviewLayer.self
  }

  private var previewLayer: AVCaptureVideoPreviewLayer {
    // swiftlint:disable:next force_cast
    layer as! AVCaptureVideoPreviewLayer
  }

  private let session = AVCaptureSession()
  private let sessionQueue = DispatchQueue(label: "com.shotcoach.captureSessionQueue")
  private let analyzer = VisionFrameAnalyzer()
  private let hwLock = NSLock()

  private var currentInput: AVCaptureDeviceInput?
  private let photoOutput = AVCapturePhotoOutput()
  private let videoDataOutput = AVCaptureVideoDataOutput()
  private var isConfigured = false
  private var isPausedForBackground = false
  private var inFlightPhotoDelegates = Set<SinglePhotoCaptureDelegate>()

  private var rotationCoordinator: Any?
  private var previewRotationObservation: NSKeyValueObservation?
  private var focusResetWorkItem: DispatchWorkItem?

  // Cached hardware zoom metrics (guarded by hwLock)
  private var neutralZoomFactor: Double = 1.0
  private var minDisplayZoom: Double = 1.0
  private var maxDisplayZoom: Double = 10.0
  private var hasUltraWideLens = false
  private var teleOpticalDisplayZoom: Double? = nil
  private var isAeAfLocked = false

  // Auto Face AF/AE hysteresis state (accessed exclusively on sessionQueue)
  private var lastManualFocusTime: CFTimeInterval = 0
  private var lastAutoFacePoint: CGPoint? = nil
  private var lastAutoFaceUpdateTime: CFTimeInterval = 0
  private var lastFaceSeenTime: CFTimeInterval = 0

  // MARK: - Props

  var facingPosition: AVCaptureDevice.Position = .back {
    didSet {
      if oldValue != facingPosition {
        analyzer.setIsFrontCamera(facingPosition == .front)
        sessionQueue.async { [weak self] in
          self?.reconfigureCameraDevice()
        }
      }
    }
  }

  var flashModeString: String = "off"

  var isActive: Bool = true {
    didSet {
      if oldValue != isActive {
        sessionQueue.async { [weak self] in
          self?.updateRunningState()
        }
      }
    }
  }

  var zoomMultiplier: Double = 1.0 {
    didSet {
      if abs(oldValue - zoomMultiplier) > 0.001 {
        sessionQueue.async { [weak self] in
          self?.applyHardwareZoom(smooth: false)
        }
      }
    }
  }

  var exposureEv: Double = 0.0 {
    didSet {
      if abs(oldValue - exposureEv) > 0.002 {
        sessionQueue.async { [weak self] in
          self?.applyExposureBias()
        }
      }
    }
  }

  /// Core Image CIDepthBlurEffect aperture value (0 = disabled / sharp photo).
  var blurApertureValue: Double = 0.0

  var visionEnabled: Bool = true {
    didSet {
      analyzer.setVisionEnabled(visionEnabled)
    }
  }

  // MARK: - Events

  let onCameraReady = EventDispatcher()
  let onMountError = EventDispatcher()
  let onHardwareInfo = EventDispatcher()
  let onVisionTelemetry = EventDispatcher()

  // MARK: - Lifecycle

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)

    previewLayer.session = session
    previewLayer.videoGravity = .resizeAspectFill
    previewLayer.needsDisplayOnBoundsChange = true

    analyzer.onTelemetry = { [weak self] payload in
      DispatchQueue.main.async {
        self?.handleVisionTelemetryOnMain(payload)
      }
    }

    analyzer.hardwareTelemetryProvider = { [weak self] in
      return self?.readLiveHardwareTelemetry() ?? [:]
    }

    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleDidEnterBackground),
      name: UIApplication.didEnterBackgroundNotification,
      object: nil
    )
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleWillEnterForeground),
      name: UIApplication.willEnterForegroundNotification,
      object: nil
    )

    ensurePermissionAndInitialize()
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    analyzer.updateViewSize(bounds.size)
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      analyzer.updateViewSize(bounds.size)
      configurePreviewRotation()
      sessionQueue.async { [weak self] in
        self?.updateRunningState()
      }
    }
  }

  public override func removeFromSuperview() {
    super.removeFromSuperview()
    NotificationCenter.default.removeObserver(self)
    previewRotationObservation?.invalidate()
    previewRotationObservation = nil
    rotationCoordinator = nil
    analyzer.reset()

    let capturedSession = session
    let layer = previewLayer
    sessionQueue.async {
      if capturedSession.isRunning {
        capturedSession.stopRunning()
      }
      DispatchQueue.main.async {
        layer.session = nil
      }
    }
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
    previewRotationObservation?.invalidate()
    analyzer.reset()
  }

  @objc private func handleDidEnterBackground() {
    sessionQueue.async { [weak self] in
      guard let self else { return }
      if self.session.isRunning {
        self.isPausedForBackground = true
        self.session.stopRunning()
      }
    }
  }

  @objc private func handleWillEnterForeground() {
    sessionQueue.async { [weak self] in
      guard let self else { return }
      if self.isPausedForBackground && self.isActive && !self.session.isRunning {
        self.isPausedForBackground = false
        self.session.startRunning()
      }
    }
  }

  // MARK: - Camera Setup (Virtual Triple-Camera Zero-Black-Flash)

  private func ensurePermissionAndInitialize() {
    let status = AVCaptureDevice.authorizationStatus(for: .video)
    switch status {
    case .authorized:
      sessionQueue.async { [weak self] in
        self?.setupSessionIfNeeded()
      }
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
        guard let self else { return }
        if granted {
          self.sessionQueue.async {
            self.setupSessionIfNeeded()
          }
        } else {
          DispatchQueue.main.async {
            self.onMountError(["message": "Chưa cấp quyền truy cập Camera."])
          }
        }
      }
    default:
      DispatchQueue.main.async { [weak self] in
        self?.onMountError(["message": "Quyền Camera đang bị tắt trong Cài đặt iOS."])
      }
    }
  }

  private func selectBestCameraDevice(position: AVCaptureDevice.Position) -> AVCaptureDevice? {
    if position == .front {
      if let trueDepth = AVCaptureDevice.default(.builtInTrueDepthCamera, for: .video, position: .front) {
        return trueDepth
      }
      return AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front)
    }

    // Prefer Apple's virtual multi-camera devices so 0.5x <-> 1x <-> 2x <-> 3x/5x never flickers black!
    let preferredBackTypes: [AVCaptureDevice.DeviceType] = [
      .builtInTripleCamera,
      .builtInDualWideCamera,
      .builtInDualCamera,
      .builtInWideAngleCamera
    ]
    for type in preferredBackTypes {
      if let device = AVCaptureDevice.default(type, for: .video, position: .back) {
        return device
      }
    }
    return AVCaptureDevice.default(for: .video)
  }

  private func setupSessionIfNeeded() {
    guard !isConfigured else {
      updateRunningState()
      return
    }
    guard let device = selectBestCameraDevice(position: facingPosition) else {
      DispatchQueue.main.async { [weak self] in
        self?.onMountError(["message": "Không tìm thấy phần cứng Camera trên thiết bị."])
      }
      return
    }

    session.beginConfiguration()
    if session.canSetSessionPreset(.photo) {
      session.sessionPreset = .photo
    } else {
      session.sessionPreset = .high
    }

    do {
      let input = try AVCaptureDeviceInput(device: device)
      if session.canAddInput(input) {
        session.addInput(input)
        currentInput = input
      }
    } catch {
      session.commitConfiguration()
      DispatchQueue.main.async { [weak self] in
        self?.onMountError(["message": "Lỗi khởi tạo Camera: \(error.localizedDescription)"])
      }
      return
    }

    photoOutput.isLivePhotoCaptureEnabled = false
    if session.canAddOutput(photoOutput) {
      session.addOutput(photoOutput)
      if photoOutput.isDepthDataDeliverySupported {
        photoOutput.isDepthDataDeliveryEnabled = true
      }
      if #available(iOS 17.0, *), photoOutput.isResponsiveCaptureSupported {
        photoOutput.isResponsiveCaptureEnabled = true
        if photoOutput.isFastCapturePrioritizationSupported {
          photoOutput.isFastCapturePrioritizationEnabled = true
        }
        photoOutput.isAutoDeferredPhotoDeliveryEnabled = false
      }
    }

    videoDataOutput.videoSettings = [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
    ]
    videoDataOutput.alwaysDiscardsLateVideoFrames = true
    videoDataOutput.setSampleBufferDelegate(analyzer, queue: analyzer.visionQueue)
    if session.canAddOutput(videoDataOutput) {
      session.addOutput(videoDataOutput)
    }

    configureVideoDataConnection()
    session.commitConfiguration()

    isConfigured = true
    updateDeviceMetricsAndNotify(device)
    applyHardwareZoom(smooth: false)
    applyExposureBias()
    configurePreviewRotation()
    updateRunningState()

    DispatchQueue.main.async { [weak self] in
      self?.onCameraReady([:])
    }
  }

  private func reconfigureCameraDevice() {
    guard isConfigured else {
      setupSessionIfNeeded()
      return
    }
    guard let device = selectBestCameraDevice(position: facingPosition) else { return }
    if currentInput?.device.uniqueID == device.uniqueID {
      return
    }

    session.beginConfiguration()
    if let existing = currentInput {
      session.removeInput(existing)
      currentInput = nil
    }
    do {
      let nextInput = try AVCaptureDeviceInput(device: device)
      if session.canAddInput(nextInput) {
        session.addInput(nextInput)
        currentInput = nextInput
      }
    } catch {
      session.commitConfiguration()
      return
    }
    if photoOutput.isDepthDataDeliverySupported {
      photoOutput.isDepthDataDeliveryEnabled = true
    } else {
      photoOutput.isDepthDataDeliveryEnabled = false
    }
    configureVideoDataConnection()
    session.commitConfiguration()

    isAeAfLocked = false
    lastManualFocusTime = 0
    lastAutoFacePoint = nil
    lastAutoFaceUpdateTime = 0
    analyzer.reset()
    updateDeviceMetricsAndNotify(device)
    applyHardwareZoom(smooth: false)
    applyExposureBias()
    configurePreviewRotation()
  }

  private func configureVideoDataConnection() {
    guard let conn = videoDataOutput.connection(with: .video) else { return }
    if #available(iOS 17.0, *) {
      if conn.isVideoRotationAngleSupported(90) {
        conn.videoRotationAngle = 90
      }
    } else if conn.isVideoOrientationSupported {
      conn.videoOrientation = .portrait
    }
    if conn.isVideoMirroringSupported {
      conn.automaticallyAdjustsVideoMirroring = false
      conn.isVideoMirrored = (facingPosition == .front)
    }
  }

  private func updateDeviceMetricsAndNotify(_ device: AVCaptureDevice) {
    let constituents = device.constituentDevices
    let hasUltraWide = constituents.contains { $0.deviceType == .builtInUltraWideCamera }
    let hasTele = constituents.contains { $0.deviceType == .builtInTelephotoCamera }
      || device.deviceType == .builtInTelephotoCamera
    let switchOvers = device.virtualDeviceSwitchOverVideoZoomFactors.map { $0.doubleValue }

    let neutral: Double = (hasUltraWide && !switchOvers.isEmpty) ? switchOvers[0] : 1.0
    let minDisp = max(0.5, round((Double(device.minAvailableVideoZoomFactor) / neutral) * 10) / 10)
    let maxCap = facingPosition == .front ? 3.0 : 15.0
    let maxDisp = min(maxCap, round((Double(device.maxAvailableVideoZoomFactor) / neutral) * 10) / 10)

    var teleDisp: Double? = nil
    if hasTele {
      if hasUltraWide && switchOvers.count >= 2 {
        teleDisp = round((switchOvers[1] / neutral) * 10) / 10
      } else if !hasUltraWide && !switchOvers.isEmpty {
        teleDisp = round((switchOvers[0] / neutral) * 10) / 10
      } else {
        teleDisp = 2.0
      }
    }

    var presets: [Double] = []
    if facingPosition == .front {
      presets = [1.0, 1.5]
    } else {
      if hasUltraWide {
        presets.append(0.5)
      }
      presets.append(1.0)
      presets.append(2.0)
      if let tele = teleDisp, tele > 2.1 {
        presets.append(tele)
      }
    }

    let hasLiDAR = AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back) != nil
    let hasDepthSupport = photoOutput.isDepthDataDeliverySupported && !device.activeFormat.supportedDepthDataFormats.isEmpty

    hwLock.lock()
    neutralZoomFactor = neutral
    minDisplayZoom = minDisp
    maxDisplayZoom = max(minDisp, maxDisp)
    hasUltraWideLens = hasUltraWide
    teleOpticalDisplayZoom = teleDisp
    hwLock.unlock()

    var info: [String: Any] = [
      "facing": facingPosition == .front ? "front" : "back",
      "virtualDeviceType": device.deviceType.rawValue,
      "localizedName": device.localizedName,
      "minZoom": minDisp,
      "maxZoom": max(minDisp, maxDisp),
      "neutralZoom": 1.0,
      "opticalPresets": presets,
      "hasUltraWide": hasUltraWide,
      "hasTelephoto": hasTele,
      "hasLiDAR": hasLiDAR,
      "hasDepthSupport": hasDepthSupport,
      "physicalLensCount": max(1, constituents.count),
      "minExposureEv": Double(device.minExposureTargetBias),
      "maxExposureEv": Double(device.maxExposureTargetBias)
    ]
    if let teleDisp {
      info["teleOpticalZoom"] = teleDisp
    }

    DispatchQueue.main.async { [weak self] in
      self?.onHardwareInfo(info)
    }
  }

  private func updateRunningState() {
    guard isConfigured else { return }
    if isActive && !isPausedForBackground {
      if !session.isRunning {
        session.startRunning()
      }
    } else {
      if session.isRunning {
        session.stopRunning()
      }
    }
  }

  // MARK: - Hardware Controls (Zoom, Focus, AE/AF Lock, EV Exposure)

  private func applyHardwareZoom(smooth: Bool, targetOverride: Double? = nil) {
    guard let device = currentInput?.device else { return }
    hwLock.lock()
    let neutral = neutralZoomFactor
    hwLock.unlock()

    let desiredDisplay = targetOverride ?? zoomMultiplier
    let rawFactor = CGFloat(desiredDisplay * neutral)
    let clampedFactor = max(
      device.minAvailableVideoZoomFactor,
      min(device.maxAvailableVideoZoomFactor, rawFactor)
    )

    do {
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      if smooth {
        device.ramp(toVideoZoomFactor: clampedFactor, withRate: 8.0)
      } else {
        if device.isRampingVideoZoom {
          device.cancelVideoZoomRamp()
        }
        device.videoZoomFactor = clampedFactor
      }
    } catch {
      // Ignore transient lock failure
    }
  }

  func rampZoom(to nextDisplayZoom: Double) {
    zoomMultiplier = nextDisplayZoom
    sessionQueue.async { [weak self] in
      self?.applyHardwareZoom(smooth: true, targetOverride: nextDisplayZoom)
    }
  }

  private func applyExposureBias() {
    guard let device = currentInput?.device else { return }
    let target = Float(exposureEv)
    let clamped = max(device.minExposureTargetBias, min(device.maxExposureTargetBias, target))
    do {
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      device.setExposureTargetBias(clamped, completionHandler: nil)
    } catch {
      // Ignore transient lock failure
    }
  }

  func focusAtNormalizedPoint(normX: Double, normY: Double, lock: Bool) {
    let clampedX = max(0.0, min(1.0, normX))
    let clampedY = max(0.0, min(1.0, normY))

    let computeAndFocus = { [weak self] in
      guard let self else { return }
      let b = self.previewLayer.bounds
      guard b.width > 0, b.height > 0 else { return }
      let layerPoint = CGPoint(x: clampedX * b.width, y: clampedY * b.height)
      let devicePoint = self.previewLayer.captureDevicePointConverted(fromLayerPoint: layerPoint)

      self.sessionQueue.async { [weak self] in
        guard let self, let device = self.currentInput?.device else { return }
        self.focusResetWorkItem?.cancel()
        self.focusResetWorkItem = nil
        self.isAeAfLocked = lock
        self.lastManualFocusTime = CACurrentMediaTime()
        self.lastAutoFacePoint = nil

        do {
          try device.lockForConfiguration()
          defer { device.unlockForConfiguration() }

          if device.isFocusPointOfInterestSupported {
            device.focusPointOfInterest = devicePoint
          }
          if device.isFocusModeSupported(.autoFocus) {
            device.focusMode = .autoFocus
          } else if !lock && device.isFocusModeSupported(.continuousAutoFocus) {
            device.focusMode = .continuousAutoFocus
          }

          if device.isExposurePointOfInterestSupported {
            device.exposurePointOfInterest = devicePoint
          }
          // Force an immediate spot-metering pass on the tapped point (setting only
          // exposurePointOfInterest while staying in .continuousAutoExposure is lazy on iOS).
          if device.isExposureModeSupported(.autoExpose) {
            device.exposureMode = .autoExpose
          } else if device.isExposureModeSupported(.continuousAutoExposure) {
            device.exposureMode = .continuousAutoExposure
          }
          device.isSubjectAreaChangeMonitoringEnabled = !lock
        } catch {
          return
        }

        if !lock {
          let work = DispatchWorkItem { [weak self] in
            guard let self, !self.isAeAfLocked, let dev = self.currentInput?.device else { return }
            self.lastAutoFacePoint = nil
            let center = CGPoint(x: 0.5, y: 0.5)
            do {
              try dev.lockForConfiguration()
              defer { dev.unlockForConfiguration() }
              if dev.isFocusPointOfInterestSupported {
                dev.focusPointOfInterest = center
              }
              if dev.isFocusModeSupported(.continuousAutoFocus) {
                dev.focusMode = .continuousAutoFocus
              }
              if dev.isExposurePointOfInterestSupported {
                dev.exposurePointOfInterest = center
              }
              if dev.isExposureModeSupported(.continuousAutoExposure) {
                dev.exposureMode = .continuousAutoExposure
              }
            } catch {}
          }
          self.focusResetWorkItem = work
          // Slightly longer than JS focusHideTimer (3.6s) so JS drives the normal reset cleanly
          self.sessionQueue.asyncAfter(deadline: .now() + 4.5, execute: work)
        }
      }
    }

    if Thread.isMainThread {
      computeAndFocus()
    } else {
      DispatchQueue.main.async(execute: computeAndFocus)
    }
  }

  func resetFocusAndExposure() {
    sessionQueue.async { [weak self] in
      guard let self, let device = self.currentInput?.device else { return }
      self.focusResetWorkItem?.cancel()
      self.focusResetWorkItem = nil
      self.isAeAfLocked = false
      self.lastAutoFacePoint = nil
      let center = CGPoint(x: 0.5, y: 0.5)
      do {
        try device.lockForConfiguration()
        defer { device.unlockForConfiguration() }
        if device.isFocusPointOfInterestSupported {
          device.focusPointOfInterest = center
        }
        if device.isFocusModeSupported(.continuousAutoFocus) {
          device.focusMode = .continuousAutoFocus
        }
        if device.isExposurePointOfInterestSupported {
          device.exposurePointOfInterest = center
        }
        if device.isExposureModeSupported(.continuousAutoExposure) {
          device.exposureMode = .continuousAutoExposure
        }
        device.setExposureTargetBias(0, completionHandler: nil)
      } catch {}
    }
  }

  // MARK: - Auto Face AF/AE (Apple Vision Primary Face -> Continuous AF/AE)

  private func handleVisionTelemetryOnMain(_ payload: [String: Any]) {
    onVisionTelemetry(payload)

    // Skip 25fps object-tracker-only frames; evaluate Auto Face AF/AE on full Vision scans
    if (payload["trackingOnly"] as? Bool) == true {
      return
    }

    let b = previewLayer.bounds
    guard b.width > 0, b.height > 0 else { return }

    if let faces = payload["faces"] as? [[String: Any]],
       let primary = faces.first,
       let xmin = primary["xmin"] as? Double,
       let ymin = primary["ymin"] as? Double,
       let xmax = primary["xmax"] as? Double,
       let ymax = primary["ymax"] as? Double,
       xmax > xmin,
       ymax > ymin {
      // Target eye-bridge (~44% from top of face box) for crisp eye focus & balanced skin exposure
      let normX = CGFloat(max(0.04, min(0.96, ((xmin + xmax) * 0.5) / 1000.0)))
      let normY = CGFloat(max(0.04, min(0.96, (ymin + (ymax - ymin) * 0.44) / 1000.0)))
      let normViewPt = CGPoint(x: normX, y: normY)
      let layerPt = CGPoint(x: normX * b.width, y: normY * b.height)
      let devicePt = previewLayer.captureDevicePointConverted(fromLayerPoint: layerPt)

      sessionQueue.async { [weak self] in
        self?.applyAutoFaceAfAeIfEligible(normViewPoint: normViewPt, devicePoint: devicePt)
      }
    } else {
      sessionQueue.async { [weak self] in
        self?.clearAutoFaceAfAeIfStale()
      }
    }
  }

  private func applyAutoFaceAfAeIfEligible(normViewPoint: CGPoint, devicePoint: CGPoint) {
    let now = CACurrentMediaTime()
    lastFaceSeenTime = now

    guard isConfigured,
          session.isRunning,
          !isAeAfLocked,
          (now - lastManualFocusTime) >= 4.5,
          (now - lastAutoFaceUpdateTime) >= 0.65,
          let device = currentInput?.device else {
      return
    }

    if let prev = lastAutoFacePoint {
      let moved = hypot(Double(normViewPoint.x - prev.x), Double(normViewPoint.y - prev.y))
      if moved <= 0.06 {
        return
      }
    }

    do {
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }

      if device.isFocusPointOfInterestSupported {
        device.focusPointOfInterest = devicePoint
      }
      if device.isFocusModeSupported(.continuousAutoFocus) {
        device.focusMode = .continuousAutoFocus
      }
      if device.isExposurePointOfInterestSupported {
        device.exposurePointOfInterest = devicePoint
      }
      if device.isExposureModeSupported(.continuousAutoExposure) {
        device.exposureMode = .continuousAutoExposure
      }
      lastAutoFacePoint = normViewPoint
      lastAutoFaceUpdateTime = now
    } catch {
      // Ignore transient lock failure during zoom/capture
    }
  }

  private func clearAutoFaceAfAeIfStale() {
    guard lastAutoFacePoint != nil else { return }
    let now = CACurrentMediaTime()
    guard !isAeAfLocked,
          (now - lastManualFocusTime) >= 4.5,
          (now - lastFaceSeenTime) >= 2.2,
          let device = currentInput?.device else {
      return
    }

    let center = CGPoint(x: 0.5, y: 0.5)
    do {
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }

      if device.isFocusPointOfInterestSupported {
        device.focusPointOfInterest = center
      }
      if device.isFocusModeSupported(.continuousAutoFocus) {
        device.focusMode = .continuousAutoFocus
      }
      if device.isExposurePointOfInterestSupported {
        device.exposurePointOfInterest = center
      }
      if device.isExposureModeSupported(.continuousAutoExposure) {
        device.exposureMode = .continuousAutoExposure
      }
      lastAutoFacePoint = nil
      lastAutoFaceUpdateTime = now
    } catch {}
  }

  func setTrackingTarget(box: [String: Double]?) {
    analyzer.setTrackingTarget(box: box)
  }

  // MARK: - Capture (Fast Silent Snapshot + High-Res Still)

  func captureFastFrameAsync() throws -> [String: Any] {
    return try analyzer.captureFastSnapshot(maxDimension: 1280, quality: 0.78)
  }

  func capturePhotoAsync(quality: Double, silent: Bool) async throws -> [String: Any] {
    return try await withCheckedThrowingContinuation { continuation in
      sessionQueue.async { [weak self] in
        guard let self, self.isConfigured else {
          continuation.resume(throwing: NSError(
            domain: "ShotCoachVision",
            code: 300,
            userInfo: [NSLocalizedDescriptionKey: "Camera chưa sẵn sàng để chụp."]
          ))
          return
        }

        if let conn = self.photoOutput.connection(with: .video) {
          if #available(iOS 17.0, *) {
            if conn.isVideoRotationAngleSupported(90) {
              conn.videoRotationAngle = 90
            }
          } else if conn.isVideoOrientationSupported {
            conn.videoOrientation = .portrait
          }
          if conn.isVideoMirroringSupported {
            conn.automaticallyAdjustsVideoMirroring = false
            conn.isVideoMirrored = (self.facingPosition == .front)
          }
        }

        var settings = AVCapturePhotoSettings()
        if self.photoOutput.availablePhotoCodecTypes.contains(.hevc) {
          settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.hevc])
        }

        let desiredFlash: AVCaptureDevice.FlashMode
        switch self.flashModeString {
        case "on": desiredFlash = .on
        case "auto": desiredFlash = .auto
        default: desiredFlash = .off
        }
        if self.photoOutput.supportedFlashModes.contains(desiredFlash) {
          settings.flashMode = desiredFlash
        }

        if #available(iOS 16.0, *) {
          settings.maxPhotoDimensions = self.photoOutput.maxPhotoDimensions
        } else if self.photoOutput.isHighResolutionCaptureEnabled {
          settings.isHighResolutionPhotoEnabled = true
        }
        settings.photoQualityPrioritization = .balanced
        let requestedBlur = self.blurApertureValue
        if requestedBlur > 0.1,
           self.photoOutput.isDepthDataDeliveryEnabled,
           self.photoOutput.isDepthDataDeliverySupported,
           let dev = self.currentInput?.device,
           !dev.activeFormat.supportedDepthDataFormats.isEmpty {
          settings.isDepthDataDeliveryEnabled = true
          settings.embedsDepthDataInPhoto = true
        } else {
          settings.isDepthDataDeliveryEnabled = false
        }

        let delegate = SinglePhotoCaptureDelegate(
          quality: quality,
          silent: silent,
          blurAperture: requestedBlur
        ) { [weak self] delegateRef, res in
          self?.sessionQueue.async {
            self?.inFlightPhotoDelegates.remove(delegateRef)
          }
          switch res {
          case .success(let dict):
            continuation.resume(returning: dict)
          case .failure(let err):
            continuation.resume(throwing: err)
          }
        }
        self.inFlightPhotoDelegates.insert(delegate)
        self.photoOutput.capturePhoto(with: settings, delegate: delegate)
      }
    }
  }

  // MARK: - Live Hardware Telemetry & Preview Rotation

  private func readLiveHardwareTelemetry() -> [String: Any] {
    guard let device = currentInput?.device else { return [:] }
    hwLock.lock()
    let neutral = neutralZoomFactor
    let hasUW = hasUltraWideLens
    let teleOpt = teleOpticalDisplayZoom
    hwLock.unlock()

    let isoVal = Int(round(device.iso))
    let expSec = CMTimeGetSeconds(device.exposureDuration)
    let expMs = expSec.isFinite ? round(expSec * 10000.0) / 10.0 : 0.0
    let dispZoom = round((Double(device.videoZoomFactor) / max(0.1, neutral)) * 100.0) / 100.0
    let isLowLight = (isoVal >= 620) || (expSec.isFinite && expSec >= 0.038)

    let activeLensLabel: String
    if facingPosition == .front {
      activeLensLabel = "TrueDepth Trước"
    } else if hasUW && dispZoom < 0.98 {
      activeLensLabel = "0.5x Siêu rộng (13mm)"
    } else if let tele = teleOpt, dispZoom >= tele - 0.05 && !isLowLight {
      activeLensLabel = "\(Int(tele))x Tele (\(tele >= 4.5 ? "120mm" : "77mm"))"
    } else if dispZoom >= 1.95 && dispZoom < (teleOpt ?? 99.0) {
      activeLensLabel = "2x Quang học (48mm)"
    } else {
      activeLensLabel = "1x Chính (24mm)"
    }

    return [
      "iso": isoVal,
      "exposureMs": expMs,
      "lensAperture": Double(round(Double(device.lensAperture) * 10.0) / 10.0),
      "displayZoom": dispZoom,
      "isLowLight": isLowLight,
      "activePhysicalLens": activeLensLabel
    ]
  }

  private func configurePreviewRotation() {
    if #available(iOS 17.0, *) {
      DispatchQueue.main.async { [weak self] in
        self?.setupRotationCoordinator()
      }
    } else {
      DispatchQueue.main.async { [weak self] in
        if self?.previewLayer.connection?.isVideoOrientationSupported == true {
          self?.previewLayer.connection?.videoOrientation = .portrait
        }
      }
    }
  }

  @available(iOS 17.0, *)
  private func setupRotationCoordinator() {
    previewRotationObservation?.invalidate()
    previewRotationObservation = nil
    guard let device = currentInput?.device else {
      rotationCoordinator = nil
      return
    }
    let coordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: previewLayer)
    rotationCoordinator = coordinator
    applyPreviewAngle(from: coordinator)
    previewRotationObservation = coordinator.observe(
      \.videoRotationAngleForHorizonLevelPreview,
      options: [.new]
    ) { [weak self] coord, _ in
      DispatchQueue.main.async {
        self?.applyPreviewAngle(from: coord)
      }
    }
  }

  @available(iOS 17.0, *)
  private func applyPreviewAngle(from coordinator: AVCaptureDevice.RotationCoordinator) {
    guard let connection = previewLayer.connection else { return }
    let angle = coordinator.videoRotationAngleForHorizonLevelPreview
    if connection.isVideoRotationAngleSupported(angle) {
      connection.videoRotationAngle = angle
    }
  }
}
