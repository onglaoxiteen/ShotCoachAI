import Foundation
import UIKit
import CoreImage
import CoreMedia
import CoreVideo
import ImageIO
@preconcurrency import AVFoundation
@preconcurrency import Vision

final class VisionFrameAnalyzer: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
  let visionQueue = DispatchQueue(
    label: "com.shotcoach.visionAnalyzerQueue",
    qos: .userInitiated,
    autoreleaseFrequency: .workItem
  )

  private let stateLock = NSLock()
  private let ciContext = CIContext(options: [.useSoftwareRenderer: false])
  private var sequenceHandler = VNSequenceRequestHandler()

  private var latestPixelBuffer: CVPixelBuffer?
  private var latestOrientation: CGImagePropertyOrientation = .up
  private var latestUprightSize = CGSize(width: 1080, height: 1440)

  private var isFrontCamera = false
  private var visionEnabled = true
  private var viewSize = CGSize(width: 300, height: 400)
  private var isProcessingFrame = false

  private var lastFullScanTimestamp: CFTimeInterval = 0
  private var lastTrackTimestamp: CFTimeInterval = 0
  private var pendingTrackingBoxView: CGRect?
  private var clearTrackingRequested = false
  private var activeTrackRequest: VNTrackObjectRequest?

  var onTelemetry: (([String: Any]) -> Void)?
  var hardwareTelemetryProvider: (() -> [String: Any])?

  func setVisionEnabled(_ enabled: Bool) {
    stateLock.lock()
    visionEnabled = enabled
    stateLock.unlock()
  }

  func setIsFrontCamera(_ isFront: Bool) {
    stateLock.lock()
    if isFrontCamera != isFront {
      isFrontCamera = isFront
      clearTrackingRequested = true
    }
    stateLock.unlock()
  }

  func updateViewSize(_ size: CGSize) {
    guard size.width > 1, size.height > 1 else { return }
    stateLock.lock()
    viewSize = size
    stateLock.unlock()
  }

  /// Sets or clears a normalized [0..1000] top-left view box for real-time 25fps VNTrackObjectRequest tracking.
  func setTrackingTarget(box: [String: Double]?) {
    stateLock.lock()
    defer { stateLock.unlock() }
    guard let box,
          let xmin = box["xmin"],
          let ymin = box["ymin"],
          let xmax = box["xmax"],
          let ymax = box["ymax"],
          xmax > xmin,
          ymax > ymin else {
      pendingTrackingBoxView = nil
      clearTrackingRequested = true
      return
    }
    pendingTrackingBoxView = CGRect(
      x: xmin,
      y: ymin,
      width: max(24.0, xmax - xmin),
      height: max(24.0, ymax - ymin)
    )
    clearTrackingRequested = false
  }

  func reset() {
    stateLock.lock()
    latestPixelBuffer = nil
    pendingTrackingBoxView = nil
    clearTrackingRequested = true
    stateLock.unlock()
  }

  /// Captures the latest live video buffer silently in <15ms for AI Compose without firing shutter sound.
  func captureFastSnapshot(maxDimension: CGFloat = 1280, quality: CGFloat = 0.78) throws -> [String: Any] {
    stateLock.lock()
    let bufferOpt = latestPixelBuffer
    let orientation = latestOrientation
    let currentViewSize = viewSize
    stateLock.unlock()

    guard let pixelBuffer = bufferOpt else {
      throw NSError(
        domain: "ShotCoachVision",
        code: 101,
        userInfo: [NSLocalizedDescriptionKey: "Chưa có khung hình live trong bộ đệm."]
      )
    }

    var ciImage = CIImage(cvPixelBuffer: pixelBuffer).oriented(orientation)
    let extent = ciImage.extent
    guard extent.width > 0, extent.height > 0 else {
      throw NSError(
        domain: "ShotCoachVision",
        code: 102,
        userInfo: [NSLocalizedDescriptionKey: "Khung hình không hợp lệ."]
      )
    }

    // Crop to match visible resizeAspectFill viewfinder ratio so AI Compose coordinates align 1:1
    if currentViewSize.width > 0, currentViewSize.height > 0 {
      let targetAspect = currentViewSize.width / currentViewSize.height
      let imgAspect = extent.width / extent.height
      var cropRect = extent
      if abs(imgAspect - targetAspect) > 0.015 {
        if imgAspect > targetAspect {
          let newW = extent.height * targetAspect
          cropRect = CGRect(
            x: extent.origin.x + (extent.width - newW) * 0.5,
            y: extent.origin.y,
            width: newW,
            height: extent.height
          )
        } else {
          let newH = extent.width / targetAspect
          cropRect = CGRect(
            x: extent.origin.x,
            y: extent.origin.y + (extent.height - newH) * 0.5,
            width: extent.width,
            height: newH
          )
        }
        ciImage = ciImage.cropped(to: cropRect)
      }
    }

    let croppedExtent = ciImage.extent
    let longest = max(croppedExtent.width, croppedExtent.height)
    if longest > maxDimension {
      let scale = maxDimension / longest
      ciImage = ciImage.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    }

    let finalExtent = ciImage.extent
    guard let cgImage = ciContext.createCGImage(ciImage, from: finalExtent) else {
      throw NSError(
        domain: "ShotCoachVision",
        code: 103,
        userInfo: [NSLocalizedDescriptionKey: "Không thể tạo ảnh nhanh từ khung hình live."]
      )
    }

    let uiImage = UIImage(cgImage: cgImage)
    guard let jpegData = uiImage.jpegData(compressionQuality: quality) else {
      throw NSError(
        domain: "ShotCoachVision",
        code: 104,
        userInfo: [NSLocalizedDescriptionKey: "Không thể nén JPEG từ khung hình live."]
      )
    }

    let tempUrl = FileManager.default.temporaryDirectory
      .appendingPathComponent("sc_fast_\(UUID().uuidString).jpg")
    try jpegData.write(to: tempUrl, options: .atomic)

    return [
      "uri": tempUrl.absoluteString,
      "width": Int(cgImage.width),
      "height": Int(cgImage.height)
    ]
  }

  // MARK: - AVCaptureVideoDataOutputSampleBufferDelegate

  func captureOutput(
    _ output: AVCaptureOutput,
    didOutput sampleBuffer: CMSampleBuffer,
    from connection: AVCaptureConnection
  ) {
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }

    let bufW = CVPixelBufferGetWidth(pixelBuffer)
    let bufH = CVPixelBufferGetHeight(pixelBuffer)
    guard bufW > 0, bufH > 0 else { return }

    stateLock.lock()
    let front = isFrontCamera
    let isPortraitBuffer = bufH >= bufW
    let cgOrientation: CGImagePropertyOrientation = isPortraitBuffer
      ? .up
      : (front ? .leftMirrored : .right)
    let uprightSize = CGSize(
      width: CGFloat(isPortraitBuffer ? bufW : bufH),
      height: CGFloat(isPortraitBuffer ? bufH : bufW)
    )

    latestPixelBuffer = pixelBuffer
    latestOrientation = cgOrientation
    latestUprightSize = uprightSize

    let enabled = visionEnabled
    let currentViewSize = viewSize
    let alreadyBusy = isProcessingFrame
    let pendingBox = pendingTrackingBoxView
    let shouldClearTrack = clearTrackingRequested

    if shouldClearTrack {
      clearTrackingRequested = false
      pendingTrackingBoxView = nil
    } else if pendingBox != nil {
      pendingTrackingBoxView = nil
    }

    if !enabled || alreadyBusy {
      stateLock.unlock()
      return
    }

    let now = CACurrentMediaTime()
    let hasActiveTrack = (activeTrackRequest != nil || pendingBox != nil) && !shouldClearTrack
    let runFullScan = (now - lastFullScanTimestamp) >= 0.11
    let runTrack = hasActiveTrack && (now - lastTrackTimestamp) >= 0.042

    if !runFullScan && !runTrack && !shouldClearTrack {
      stateLock.unlock()
      return
    }

    isProcessingFrame = true
    if runFullScan { lastFullScanTimestamp = now }
    if runTrack { lastTrackTimestamp = now }
    stateLock.unlock()

    defer {
      stateLock.lock()
      isProcessingFrame = false
      stateLock.unlock()
    }

    if shouldClearTrack {
      activeTrackRequest = nil
      sequenceHandler = VNSequenceRequestHandler()
    }

    if let box = pendingBox {
      let visionRect = Self.viewBoxToVisionRect(
        viewBox: box,
        uprightSize: uprightSize,
        viewSize: currentViewSize
      )
      let observation = VNDetectedObjectObservation(boundingBox: visionRect)
      let req = VNTrackObjectRequest(detectedObjectObservation: observation)
      req.trackingLevel = .fast
      activeTrackRequest = req
      sequenceHandler = VNSequenceRequestHandler()
    }

    var trackedPayload: [String: Any]? = nil
    if let trackReq = activeTrackRequest {
      do {
        try sequenceHandler.perform([trackReq], on: pixelBuffer, orientation: cgOrientation)
        if let result = trackReq.results?.first as? VNDetectedObjectObservation,
           result.confidence >= 0.24 {
          trackReq.inputObservation = result
          let mapped = Self.visionRectToViewBox(
            visionRect: result.boundingBox,
            uprightSize: uprightSize,
            viewSize: currentViewSize
          )
          let cx = (mapped.minX + mapped.maxX) * 0.5
          let cy = (mapped.minY + mapped.maxY) * 0.5
          trackedPayload = [
            "confidence": Double(result.confidence),
            "center": ["x": Double(round(cx)), "y": Double(round(cy))],
            "box": [
              "xmin": Double(round(mapped.minX)),
              "ymin": Double(round(mapped.minY)),
              "xmax": Double(round(mapped.maxX)),
              "ymax": Double(round(mapped.maxY))
            ]
          ]
        } else {
          activeTrackRequest = nil
        }
      } catch {
        activeTrackRequest = nil
      }
    }

    guard runFullScan else {
      if let trackedPayload {
        var fastPayload: [String: Any] = ["trackedSubject": trackedPayload, "trackingOnly": true]
        if let hw = hardwareTelemetryProvider?() {
          for (k, v) in hw { fastPayload[k] = v }
        }
        onTelemetry?(fastPayload)
      }
      return
    }

    let faceReq = VNDetectFaceLandmarksRequest()
    let poseReq = VNDetectHumanBodyPoseRequest()
    let humanRectReq = VNDetectHumanRectanglesRequest()
    if #available(iOS 15.0, *) {
      humanRectReq.upperBodyOnly = false
    }
    let handler = VNImageRequestHandler(
      cvPixelBuffer: pixelBuffer,
      orientation: cgOrientation,
      options: [:]
    )

    do {
      try handler.perform([faceReq, poseReq, humanRectReq])
    } catch {
      return
    }

    let faceObservations = faceReq.results ?? []
    var facesList: [[String: Any]] = []
    var anyEyesClosed = false
    var primaryEyeLineY: Double? = nil

    let sortedFaces = faceObservations.sorted {
      ($0.boundingBox.width * $0.boundingBox.height) > ($1.boundingBox.width * $1.boundingBox.height)
    }

    for (idx, face) in sortedFaces.prefix(5).enumerated() {
      let box = Self.visionRectToViewBox(
        visionRect: face.boundingBox,
        uprightSize: uprightSize,
        viewSize: currentViewSize
      )
      let blinked = Self.isFaceBlinking(face)
      if blinked { anyEyesClosed = true }

      let eyeY = box.minY + box.height * 0.38
      if idx == 0 {
        primaryEyeLineY = Double(round(eyeY))
      }

      facesList.append([
        "xmin": Double(round(box.minX)),
        "ymin": Double(round(box.minY)),
        "xmax": Double(round(box.maxX)),
        "ymax": Double(round(box.maxY)),
        "eyesClosed": blinked
      ])
    }

    // Body pose joints for multiple detected people (up to 8 skeletons)
    let trackedJoints: [(String, VNHumanBodyPoseObservation.JointName)] = [
      ("nose", .nose),
      ("neck", .neck),
      ("leftShoulder", .leftShoulder),
      ("rightShoulder", .rightShoulder),
      ("leftElbow", .leftElbow),
      ("rightElbow", .rightElbow),
      ("leftWrist", .leftWrist),
      ("rightWrist", .rightWrist),
      ("root", .root),
      ("leftHip", .leftHip),
      ("rightHip", .rightHip),
      ("leftKnee", .leftKnee),
      ("rightKnee", .rightKnee),
      ("leftAnkle", .leftAnkle),
      ("rightAnkle", .rightAnkle)
    ]

    var poseObservations = poseReq.results ?? []
    var poseUsedOrientation: CGImagePropertyOrientation = .up
    let humanRectCount = (humanRectReq.results ?? []).filter { $0.confidence >= 0.45 }.count

    // Fallback when phone is rotated sideways (landscape) or subject is lying upside-down:
    // VNDetectFaceRectanglesRequest still catches the face while portrait-only body pose returns empty.
    if poseObservations.isEmpty && (!faceObservations.isEmpty || humanRectCount > 0) {
      let fallbackOrientations: [CGImagePropertyOrientation] = [.right, .left, .down]
      for altOrientation in fallbackOrientations {
        let altPoseReq = VNDetectHumanBodyPoseRequest()
        let altHandler = VNImageRequestHandler(
          cvPixelBuffer: pixelBuffer,
          orientation: altOrientation,
          options: [:]
        )
        if (try? altHandler.perform([altPoseReq])) != nil,
           let altResults = altPoseReq.results,
           !altResults.isEmpty {
          poseObservations = altResults
          poseUsedOrientation = altOrientation
          break
        }
      }
    }

    var poseSkeletons: [[[String: Any]]] = []
    var jointsList: [[String: Any]] = []
    var liveWarnings: [String] = []

    if anyEyesClosed {
      liveWarnings.append("Mẫu vừa nhắm/chớp mắt")
    }

    if let primaryFace = facesList.first,
       let ymin = primaryFace["ymin"] as? Double,
       ymin < 28 {
      liveWarnings.append("Đỉnh đầu hơi sát mép trên")
    }

    let mapPosePointToUp: (CGPoint) -> CGPoint = { pt in
      switch poseUsedOrientation {
      case .right:
        return CGPoint(x: 1.0 - pt.y, y: pt.x)
      case .left:
        return CGPoint(x: pt.y, y: 1.0 - pt.x)
      case .down:
        return CGPoint(x: 1.0 - pt.x, y: 1.0 - pt.y)
      default:
        return pt
      }
    }

    for (idx, bodyObs) in poseObservations.prefix(8).enumerated() {
      guard let points = try? bodyObs.recognizedPoints(.all) else { continue }
      var personJoints: [[String: Any]] = []
      var lowestKneeY: Double? = nil
      var lowestAnkleY: Double? = nil

      for (name, key) in trackedJoints {
        guard let pt = points[key], pt.confidence >= 0.24 else { continue }
        let upVisionPt = mapPosePointToUp(pt.location)
        let viewPt = Self.visionPointToViewPoint(
          visionPoint: upVisionPt,
          uprightSize: uprightSize,
          viewSize: currentViewSize
        )
        guard viewPt.x >= -30, viewPt.x <= 1030, viewPt.y >= -30, viewPt.y <= 1030 else { continue }
        let rx = Double(round(max(0, min(1000, viewPt.x))))
        let ry = Double(round(max(0, min(1000, viewPt.y))))

        if idx == 0 {
          if name == "leftKnee" || name == "rightKnee" {
            lowestKneeY = max(lowestKneeY ?? 0, ry)
          }
          if name == "leftAnkle" || name == "rightAnkle" {
            lowestAnkleY = max(lowestAnkleY ?? 0, ry)
          }
        }

        personJoints.append([
          "name": name,
          "x": rx,
          "y": ry,
          "confidence": Double(round(pt.confidence * 100) / 100)
        ])
      }

      if personJoints.count >= 3 {
        poseSkeletons.append(personJoints)
        if jointsList.isEmpty {
          jointsList = personJoints
          if let ankleY = lowestAnkleY, ankleY > 968 {
            liveWarnings.append("Coi chừng cắt sát cổ chân ở mép dưới")
          } else if lowestAnkleY == nil, let kneeY = lowestKneeY, kneeY > 925 {
            liveWarnings.append("Đang cắt ngang ống chân/đầu gối")
          }
        }
      }
    }

    let totalPersonCount = max(sortedFaces.count, poseSkeletons.count, humanRectCount)

    // If no person/face detected, run lightweight attention saliency to locate coffee/food/pet/landmark
    var salientBoxDict: [String: Double]? = nil
    if totalPersonCount == 0 {
      let saliencyReq = VNGenerateAttentionBasedSaliencyImageRequest()
      if (try? handler.perform([saliencyReq])) != nil,
         let salObs = saliencyReq.results?.first,
         let topObj = salObs.salientObjects?.first {
        let mapped = Self.visionRectToViewBox(
          visionRect: topObj.boundingBox,
          uprightSize: uprightSize,
          viewSize: currentViewSize
        )
        salientBoxDict = [
          "xmin": Double(round(mapped.minX)),
          "ymin": Double(round(mapped.minY)),
          "xmax": Double(round(mapped.maxX)),
          "ymax": Double(round(mapped.maxY))
        ]
      }
    }

    var payload: [String: Any] = [
      "trackingOnly": false,
      "faceCount": sortedFaces.count,
      "personCount": totalPersonCount,
      "faces": facesList,
      "eyesClosed": anyEyesClosed,
      "poseJoints": jointsList,
      "poseSkeletons": poseSkeletons,
      "warnings": liveWarnings
    ]
    if let primaryEyeLineY {
      payload["eyeLineY"] = primaryEyeLineY
    }
    if let salientBoxDict {
      payload["salientBox"] = salientBoxDict
    }
    if let trackedPayload {
      payload["trackedSubject"] = trackedPayload
    }
    if let hw = hardwareTelemetryProvider?() {
      for (k, v) in hw { payload[k] = v }
    }

    onTelemetry?(payload)
  }

  // MARK: - Offline Static Photo Audit ("Bạn gái Audit" 40ms Neural Engine check)

  static func auditStaticPhoto(uriString: String) throws -> [String: Any] {
    let fileUrl: URL
    if uriString.hasPrefix("file://"), let parsed = URL(string: uriString) {
      fileUrl = parsed
    } else {
      fileUrl = URL(fileURLWithPath: uriString)
    }

    guard let data = try? Data(contentsOf: fileUrl),
          let image = UIImage(data: data),
          let cgImage = image.cgImage else {
      throw NSError(
        domain: "ShotCoachVision",
        code: 201,
        userInfo: [NSLocalizedDescriptionKey: "Không đọc được file ảnh để kiểm tra trên chip."]
      )
    }

    let orientation = cgOrientation(from: image.imageOrientation)
    let faceLandmarksReq = VNDetectFaceLandmarksRequest()
    let faceQualityReq = VNDetectFaceCaptureQualityRequest()
    let handler = VNImageRequestHandler(cgImage: cgImage, orientation: orientation, options: [:])
    try handler.perform([faceLandmarksReq, faceQualityReq])

    let faces = faceLandmarksReq.results ?? []
    let qualityFaces = faceQualityReq.results ?? []
    let anyBlink = faces.contains { isFaceBlinking($0) }
    let bestFaceQuality: Double? = qualityFaces
      .compactMap { $0.faceCaptureQuality }
      .max()
      .map { Double(round($0 * 100)) }

    let (meanLuma, sharpnessScore) = estimateLumaAndSharpness(cgImage: cgImage)
    let exposureState: String
    if meanLuma < 0.22 {
      exposureState = "underexposed"
    } else if meanLuma > 0.86 {
      exposureState = "overexposed"
    } else {
      exposureState = "balanced"
    }

    var summaryParts: [String] = []
    if anyBlink {
      summaryParts.append("Có người chớp mắt")
    } else if !faces.isEmpty {
      summaryParts.append("\(faces.count) mặt mở mắt rõ")
    }
    if sharpnessScore < 28 {
      summaryParts.append("Hơi rung/mờ nhẹ")
    } else {
      summaryParts.append("Độ nét tốt")
    }
    if exposureState == "underexposed" {
      summaryParts.append("Hơi thiếu sáng")
    } else if exposureState == "overexposed" {
      summaryParts.append("Vùng sáng hơi gắt")
    } else {
      summaryParts.append("Đủ sáng")
    }

    var res: [String: Any] = [
      "faceCount": faces.count,
      "eyesClosed": anyBlink,
      "sharpnessScore": sharpnessScore,
      "meanLuminance": round(meanLuma * 100) / 100,
      "exposureState": exposureState,
      "hasIssue": anyBlink || sharpnessScore < 28 || exposureState != "balanced",
      "summary": summaryParts.joined(separator: " · ")
    ]
    if let bestFaceQuality {
      res["faceQualityScore"] = bestFaceQuality
    }
    return res
  }

  // MARK: - Helpers

  private static func isFaceBlinking(_ face: VNFaceObservation) -> Bool {
    guard face.boundingBox.width >= 0.075 else { return false }
    if let yaw = face.yaw?.doubleValue, abs(yaw) > 0.55 {
      return false
    }
    guard let landmarks = face.landmarks,
          let leftEye = landmarks.leftEye,
          let rightEye = landmarks.rightEye else {
      return false
    }
    guard let leftRatio = eyeAspectRatio(leftEye),
          let rightRatio = eyeAspectRatio(rightEye) else {
      return false
    }
    return ((leftRatio + rightRatio) * 0.5) < 0.145
  }

  private static func eyeAspectRatio(_ region: VNFaceLandmarkRegion2D) -> CGFloat? {
    let pts = region.normalizedPoints
    guard pts.count >= 4 else { return nil }
    var minX = CGFloat.greatestFiniteMagnitude
    var maxX = -CGFloat.greatestFiniteMagnitude
    var minY = CGFloat.greatestFiniteMagnitude
    var maxY = -CGFloat.greatestFiniteMagnitude
    for p in pts {
      if p.x < minX { minX = p.x }
      if p.x > maxX { maxX = p.x }
      if p.y < minY { minY = p.y }
      if p.y > maxY { maxY = p.y }
    }
    let w = maxX - minX
    let h = maxY - minY
    guard w > 0.005 else { return nil }
    return h / w
  }

  private static func estimateLumaAndSharpness(cgImage: CGImage) -> (Double, Int) {
    let sampleW = 96
    let sampleH = 96
    var pixels = [UInt8](repeating: 0, count: sampleW * sampleH)
    let colorSpace = CGColorSpaceCreateDeviceGray()
    guard let ctx = CGContext(
      data: &pixels,
      width: sampleW,
      height: sampleH,
      bitsPerComponent: 8,
      bytesPerRow: sampleW,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.none.rawValue
    ) else {
      return (0.5, 65)
    }
    ctx.interpolationQuality = .low
    ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: sampleW, height: sampleH))

    var sumLuma: Double = 0
    for val in pixels {
      sumLuma += Double(val)
    }
    let meanLuma = sumLuma / (Double(sampleW * sampleH) * 255.0)

    // Discrete Laplacian variance proxy for crispness / motion-blur detection
    var lapSum: Double = 0
    var count: Double = 0
    for y in 1..<(sampleH - 1) {
      let row = y * sampleW
      for x in 1..<(sampleW - 1) {
        let c = Int(pixels[row + x]) * 4
        let neighbors =
          Int(pixels[row + x - 1]) +
          Int(pixels[row + x + 1]) +
          Int(pixels[row - sampleW + x]) +
          Int(pixels[row + sampleW + x])
        let lap = Double(abs(c - neighbors))
        lapSum += lap * lap
        count += 1
      }
    }
    let rmsLap = count > 0 ? sqrt(lapSum / count) : 25.0
    let normalizedSharpness = Int(max(5.0, min(99.0, round(rmsLap * 2.1))))
    return (meanLuma, normalizedSharpness)
  }

  static func cgOrientation(from uiOrientation: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch uiOrientation {
    case .up: return .up
    case .down: return .down
    case .left: return .left
    case .right: return .right
    case .upMirrored: return .upMirrored
    case .downMirrored: return .downMirrored
    case .leftMirrored: return .leftMirrored
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
  }

  static func visionPointToViewPoint(
    visionPoint: CGPoint,
    uprightSize: CGSize,
    viewSize: CGSize
  ) -> CGPoint {
    let imgX = visionPoint.x
    let imgY = 1.0 - visionPoint.y
    guard uprightSize.width > 0, uprightSize.height > 0, viewSize.width > 0, viewSize.height > 0 else {
      return CGPoint(x: imgX * 1000.0, y: imgY * 1000.0)
    }
    let imgAspect = uprightSize.width / uprightSize.height
    let viewAspect = viewSize.width / viewSize.height
    let normX: CGFloat
    let normY: CGFloat
    if viewAspect > imgAspect {
      let visH = imgAspect / viewAspect
      let padY = (1.0 - visH) * 0.5
      normX = imgX
      normY = (imgY - padY) / max(visH, 0.001)
    } else {
      let visW = viewAspect / imgAspect
      let padX = (1.0 - visW) * 0.5
      normX = (imgX - padX) / max(visW, 0.001)
      normY = imgY
    }
    return CGPoint(x: normX * 1000.0, y: normY * 1000.0)
  }

  static func visionRectToViewBox(
    visionRect: CGRect,
    uprightSize: CGSize,
    viewSize: CGSize
  ) -> CGRect {
    let topLeft = visionPointToViewPoint(
      visionPoint: CGPoint(x: visionRect.minX, y: visionRect.maxY),
      uprightSize: uprightSize,
      viewSize: viewSize
    )
    let bottomRight = visionPointToViewPoint(
      visionPoint: CGPoint(x: visionRect.maxX, y: visionRect.minY),
      uprightSize: uprightSize,
      viewSize: viewSize
    )
    let minX = max(0.0, min(1000.0, min(topLeft.x, bottomRight.x)))
    let maxX = max(0.0, min(1000.0, max(topLeft.x, bottomRight.x)))
    let minY = max(0.0, min(1000.0, min(topLeft.y, bottomRight.y)))
    let maxY = max(0.0, min(1000.0, max(topLeft.y, bottomRight.y)))
    return CGRect(x: minX, y: minY, width: max(1.0, maxX - minX), height: max(1.0, maxY - minY))
  }

  static func viewBoxToVisionRect(
    viewBox: CGRect,
    uprightSize: CGSize,
    viewSize: CGSize
  ) -> CGRect {
    let normMinX = viewBox.minX / 1000.0
    let normMaxX = viewBox.maxX / 1000.0
    let normMinY = viewBox.minY / 1000.0
    let normMaxY = viewBox.maxY / 1000.0

    var imgMinX = normMinX
    var imgMaxX = normMaxX
    var imgMinY = normMinY
    var imgMaxY = normMaxY

    if uprightSize.width > 0, uprightSize.height > 0, viewSize.width > 0, viewSize.height > 0 {
      let imgAspect = uprightSize.width / uprightSize.height
      let viewAspect = viewSize.width / viewSize.height
      if viewAspect > imgAspect {
        let visH = imgAspect / viewAspect
        let padY = (1.0 - visH) * 0.5
        imgMinY = padY + normMinY * visH
        imgMaxY = padY + normMaxY * visH
      } else {
        let visW = viewAspect / imgAspect
        let padX = (1.0 - visW) * 0.5
        imgMinX = padX + normMinX * visW
        imgMaxX = padX + normMaxX * visW
      }
    }

    let vxMin = max(0.0, min(0.96, imgMinX))
    let vxMax = max(vxMin + 0.04, min(1.0, imgMaxX))
    let vyTop = max(0.04, min(1.0, 1.0 - imgMinY))
    let vyBottom = max(0.0, min(vyTop - 0.04, 1.0 - imgMaxY))
    return CGRect(x: vxMin, y: vyBottom, width: vxMax - vxMin, height: vyTop - vyBottom)
  }
}
