import Foundation
import UIKit
import CoreImage
import CoreVideo
import ImageIO
@preconcurrency import Vision

enum PoseExtractor {
  private static let ciContext = CIContext(options: [.useSoftwareRenderer: false])

  /// Extracts multi-style pose guides (Xiaohongshu limb angles, group formation,
  /// and on iOS 17+ transparent cutout sticker + outer silhouette + inner white sketch contours)
  /// from a static photo URI strictly on-device using Apple Neural Engine.
  static func extractPose(from uriString: String) throws -> [String: Any] {
    let fileUrl: URL
    if uriString.hasPrefix("file://"), let parsed = URL(string: uriString) {
      fileUrl = parsed
    } else {
      fileUrl = URL(fileURLWithPath: uriString)
    }

    guard let rawData = try? Data(contentsOf: fileUrl),
          let rawImage = UIImage(data: rawData),
          let uprightImage = normalizeOrientation(rawImage, maxDimension: 1080),
          let cgImage = uprightImage.cgImage else {
      throw NSError(
        domain: "ShotCoachVision",
        code: 401,
        userInfo: [NSLocalizedDescriptionKey: "Không đọc được ảnh mẫu để tách dáng."]
      )
    }

    let imgW = CGFloat(cgImage.width)
    let imgH = CGFloat(cgImage.height)
    let baseExtent = CGRect(x: 0, y: 0, width: imgW, height: imgH)

    let poseReq = VNDetectHumanBodyPoseRequest()
    let faceReq = VNDetectFaceRectanglesRequest()
    let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
    try? handler.perform([poseReq, faceReq])

    let bodyObservations = poseReq.results ?? []
    let faceObservations = faceReq.results ?? []

    // Sort detected people largest-first using bounding-box area
    var sortedBodies = bodyObservations.sorted { a, b in
      return estimatedBodyArea(a) > estimatedBodyArea(b)
    }

    // Filter out tiny distant background passersby so street photos stay focused on the main subject(s)
    if let primaryBody = sortedBodies.first {
      let primaryArea = estimatedBodyArea(primaryBody)
      if primaryArea > 0.005 {
        sortedBodies = sortedBodies.filter { b in
          estimatedBodyArea(b) >= primaryArea * 0.28
        }
      }
    }

    var sortedFaces = faceObservations.sorted { a, b in
      let aa = a.boundingBox.width * a.boundingBox.height
      let ab = b.boundingBox.width * b.boundingBox.height
      return aa > ab
    }
    if let primaryFace = sortedFaces.first {
      let primaryFaceArea = primaryFace.boundingBox.width * primaryFace.boundingBox.height
      if primaryFaceArea > 0.001 {
        sortedFaces = sortedFaces.filter { f in
          (f.boundingBox.width * f.boundingBox.height) >= primaryFaceArea * 0.25
        }
      }
    }
    // When we have a clear foreground body (e.g. 1 street model), drop distant faces whose
    // height is tiny compared to the body height (prevents blurry background walkers turning it into a group pose)
    if !sortedBodies.isEmpty {
      let primaryBodyHeight = estimatedBodyHeight(sortedBodies[0])
      if primaryBodyHeight > 0.15 {
        sortedFaces = sortedFaces.filter { f in
          f.boundingBox.height >= primaryBodyHeight * 0.08
        }
      }
    }

    let personCount = max(sortedBodies.count, sortedFaces.count)

    // Build camera-centered SVG shapes in [0..100] x [0..160] coordinate space
    let imgSize = CGSize(width: imgW, height: imgH)
    let cameraAnglesMapper = makeSvgMapper(
      bodies: Array(sortedBodies.prefix(2)),
      faces: sortedFaces,
      imgSize: imgSize
    )
    let cameraFormationMapper = makeSvgMapper(
      bodies: Array(sortedBodies.prefix(10)),
      faces: Array(sortedFaces.prefix(10)),
      imgSize: imgSize
    )
    let anglesShapes = buildLimbAngleShapes(
      bodies: Array(sortedBodies.prefix(2)),
      faces: sortedFaces,
      imgSize: imgSize,
      mapper: cameraAnglesMapper
    )
    let formationShapes = buildFormationShapes(
      bodies: Array(sortedBodies.prefix(10)),
      faces: Array(sortedFaces.prefix(10)),
      imgSize: imgSize,
      mapper: cameraFormationMapper
    )

    // Build 1:1 pixel-aligned preview shapes matching exact source image aspect ratio
    let imgAspect = imgW / max(1.0, imgH)
    let previewViewBoxH: CGFloat = 100.0
    let previewViewBoxW: CGFloat = CGFloat(round1(100.0 * imgAspect))
    let previewMapper: (CGPoint) -> CGPoint = { visionPt in
      return CGPoint(
        x: visionPt.x * previewViewBoxW,
        y: (1.0 - visionPt.y) * previewViewBoxH
      )
    }
    let previewAnglesShapes = buildLimbAngleShapes(
      bodies: Array(sortedBodies.prefix(2)),
      faces: sortedFaces,
      imgSize: imgSize,
      mapper: previewMapper,
      strokeScale: 0.72,
      faceRadiusScale: 0.62
    )
    let previewFormationShapes = buildFormationShapes(
      bodies: Array(sortedBodies.prefix(10)),
      faces: Array(sortedFaces.prefix(10)),
      imgSize: imgSize,
      mapper: previewMapper,
      strokeScale: 0.72,
      faceRadiusScale: 0.62
    )

    // Save compact demo thumbnail JPEG
    let demoUri = saveTempJPEG(
      image: uprightImage,
      maxDimension: 640,
      quality: 0.80,
      prefix: "sc_pose_demo_"
    )

    var cutoutUri: String? = nil
    var silhouetteUri: String? = nil
    var sketchUri: String? = nil
    var hasMaskSupport = false
    var maskAspect: Double = Double(imgW / max(1.0, imgH))

    if #available(iOS 17.0, *) {
      hasMaskSupport = true
      if let maskResult = extractForegroundMasks(
        cgImage: cgImage,
        baseExtent: baseExtent,
        baseImage: uprightImage
      ) {
        cutoutUri = maskResult.cutoutUri
        silhouetteUri = maskResult.silhouetteUri
        sketchUri = maskResult.sketchUri
        maskAspect = maskResult.aspectRatio
      }
    }

    let recommendedMode: String
    if personCount >= 3 {
      recommendedMode = "formation"
    } else if silhouetteUri != nil {
      recommendedMode = "silhouette"
    } else if !anglesShapes.isEmpty {
      recommendedMode = "angles"
    } else {
      recommendedMode = "formation"
    }

    let suggestedCategory = inferSuggestedCategory(
      bodies: sortedBodies,
      personCount: personCount
    )

    var result: [String: Any] = [
      "personCount": personCount,
      "hasMaskSupport": hasMaskSupport,
      "recommendedMode": recommendedMode,
      "suggestedCategory": suggestedCategory,
      "imageAspect": maskAspect,
      "anglesShapes": anglesShapes,
      "formationShapes": formationShapes,
      "previewAnglesShapes": previewAnglesShapes,
      "previewFormationShapes": previewFormationShapes,
      "previewViewBoxW": Double(previewViewBoxW),
      "previewViewBoxH": Double(previewViewBoxH)
    ]
    if let demoUri { result["demoUri"] = demoUri }
    if let cutoutUri { result["cutoutUri"] = cutoutUri }
    if let silhouetteUri { result["silhouetteUri"] = silhouetteUri }
    if let sketchUri { result["sketchUri"] = sketchUri }
    return result
  }

  /// Infers pose category in 0ms offline directly from Apple Vision body joints & person count.
  private static func inferSuggestedCategory(
    bodies: [VNHumanBodyPoseObservation],
    personCount: Int
  ) -> String {
    if personCount >= 3 {
      return "group"
    }
    if personCount == 2 {
      return "couple"
    }
    guard let primary = bodies.first,
          let pts = try? primary.recognizedPoints(.all) else {
      return "portrait"
    }

    func validPoint(_ name: VNHumanBodyPoseObservation.JointName, minConf: VNConfidence = 0.25) -> CGPoint? {
      guard let p = pts[name], p.confidence >= minConf else { return nil }
      return p.location
    }

    let shoulder = validPoint(.neck) ?? validPoint(.leftShoulder) ?? validPoint(.rightShoulder)
    let hip = validPoint(.root) ?? validPoint(.leftHip) ?? validPoint(.rightHip)
    let leftKnee = validPoint(.leftKnee)
    let rightKnee = validPoint(.rightKnee)
    let leftAnkle = validPoint(.leftAnkle)
    let rightAnkle = validPoint(.rightAnkle)

    if let s = shoulder, let h = hip {
      let torsoLen = max(0.05, hypot(s.x - h.x, s.y - h.y))
      // Seated detection: knees visible with clear horizontal fold (small vertical hip->knee drop relative to torso)
      let knees = [leftKnee, rightKnee].compactMap { $0 }
      if !knees.isEmpty {
        let avgKneeY = knees.map { $0.y }.reduce(0, +) / CGFloat(knees.count)
        let avgKneeX = knees.map { $0.x }.reduce(0, +) / CGFloat(knees.count)
        let hipToKneeVert = h.y - avgKneeY // positive when standing (hip above knee in Vision coords)
        let hipToKneeHoriz = abs(avgKneeX - h.x)
        if hipToKneeVert < torsoLen * 0.52 || (hipToKneeHoriz > torsoLen * 0.42 && hipToKneeVert < torsoLen * 0.72) {
          return "seated"
        }
      }

      // Full-body detection: at least one ankle visible with tall vertical body span
      let ankles = [leftAnkle, rightAnkle].compactMap { $0 }
      if !ankles.isEmpty {
        let lowestAnkleY = ankles.map { $0.y }.min() ?? 0
        let totalSpanY = max(0, s.y - lowestAnkleY)
        if totalSpanY >= 0.42 {
          // Stride / dynamic detection: wide ankle horizontal separation relative to torso
          if let la = leftAnkle, let ra = rightAnkle, abs(la.x - ra.x) > torsoLen * 0.85 {
            return "dynamic"
          }
          return "full_body"
        }
      }
    }

    return "portrait"
  }

  // MARK: - iOS 17+ Foreground Mask -> Cutout Sticker + Silhouette + Inner White Sketch

  @available(iOS 17.0, *)
  private struct MaskArtifacts {
    let cutoutUri: String?
    let silhouetteUri: String?
    let sketchUri: String?
    let aspectRatio: Double
  }

  @available(iOS 17.0, *)
  private static func extractForegroundMasks(
    cgImage: CGImage,
    baseExtent: CGRect,
    baseImage: UIImage
  ) -> MaskArtifacts? {
    let maskReq = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
    do {
      try handler.perform([maskReq])
    } catch {
      return nil
    }
    guard let obs = maskReq.results?.first, !obs.allInstances.isEmpty else {
      return nil
    }

    let maskBuffer: CVPixelBuffer
    do {
      maskBuffer = try obs.generateScaledMaskForImage(forInstances: obs.allInstances, from: handler)
    } catch {
      return nil
    }

    let inputCI = CIImage(cgImage: cgImage)
    var maskCI = CIImage(cvPixelBuffer: maskBuffer)
    let sx = baseExtent.width / max(1.0, maskCI.extent.width)
    let sy = baseExtent.height / max(1.0, maskCI.extent.height)
    if abs(sx - 1.0) > 0.01 || abs(sy - 1.0) > 0.01 {
      maskCI = maskCI.transformed(by: CGAffineTransform(scaleX: sx, y: sy))
    }
    maskCI = maskCI.cropped(to: baseExtent)

    // 1. Cutout transparent PNG sticker (like iOS Photos Lift Subject / PoseCam)
    var cutoutUri: String? = nil
    if let blendFilter = CIFilter(name: "CIBlendWithMask") {
      blendFilter.setValue(inputCI, forKey: kCIInputImageKey)
      blendFilter.setValue(CIImage.empty(), forKey: kCIInputBackgroundImageKey)
      blendFilter.setValue(maskCI, forKey: kCIInputMaskImageKey)
      if let cutoutCI = blendFilter.outputImage?.cropped(to: baseExtent) {
        let tightBounds = computeTightMaskRect(maskBuffer: maskBuffer, targetExtent: baseExtent) ?? baseExtent
        let paddedBounds = tightBounds.insetBy(dx: -16, dy: -16).intersection(baseExtent)
        let croppedCutout = cutoutCI.cropped(to: paddedBounds)
        if let cgCut = ciContext.createCGImage(croppedCutout, from: paddedBounds) {
          cutoutUri = saveTempPNG(cgImage: cgCut, maxDimension: 460, prefix: "sc_pose_cut_")
        }
      }
    }

    // Helper: create outer white contour ring & soft translucent white interior fill
    let dilateRadius = max(3.5, min(7.0, Float(max(baseExtent.width, baseExtent.height) / 185.0)))
    let erodeRadius = max(1.5, dilateRadius * 0.36)

    let dilatedMask: CIImage = applyMorphology(maskCI, name: "CIMorphologyMaximum", radius: dilateRadius, extent: baseExtent)
    let erodedMask: CIImage = applyMorphology(maskCI, name: "CIMorphologyMinimum", radius: erodeRadius, extent: baseExtent)

    let invertedEroded: CIImage = applyColorInvert(erodedMask, extent: baseExtent)
    let ringMask: CIImage = applyMultiply(dilatedMask, invertedEroded, extent: baseExtent)

    let whiteRingCI = colorizeGrayscaleAlpha(ringMask, rgb: (1, 1, 1), alphaScale: 0.96, alphaBias: 0, extent: baseExtent)
    let softFillCI = colorizeGrayscaleAlpha(maskCI, rgb: (1, 1, 1), alphaScale: 0.12, alphaBias: 0, extent: baseExtent)

    // 2. Outer Silhouette overlay PNG (soft white fill + crisp outer border)
    var silhouetteUri: String? = nil
    if let comp = CIFilter(name: "CISourceOverCompositing") {
      comp.setValue(whiteRingCI, forKey: kCIInputImageKey)
      comp.setValue(softFillCI, forKey: kCIInputBackgroundImageKey)
      if let silCI = comp.outputImage?.cropped(to: baseExtent),
         let cgSil = ciContext.createCGImage(silCI, from: baseExtent) {
        silhouetteUri = saveTempPNG(cgImage: cgSil, maxDimension: 900, prefix: "sc_pose_sil_")
      }
    }

    // 3. White inner + outer Sketch / Contouring overlay PNG (CIEdges masked strictly inside subject)
    var sketchUri: String? = nil
    if let grayFilter = CIFilter(name: "CIColorControls") {
      grayFilter.setValue(inputCI, forKey: kCIInputImageKey)
      grayFilter.setValue(0.0, forKey: kCIInputSaturationKey)
      grayFilter.setValue(1.18, forKey: kCIInputContrastKey)
      let grayCI = (grayFilter.outputImage ?? inputCI).cropped(to: baseExtent)

      let smoothCI = applyGaussianBlur(grayCI, sigma: 0.9, extent: baseExtent)
      if let edgesFilter = CIFilter(name: "CIEdges") {
        edgesFilter.setValue(smoothCI, forKey: kCIInputImageKey)
        edgesFilter.setValue(5.5, forKey: kCIInputIntensityKey)
        let rawEdges = (edgesFilter.outputImage ?? smoothCI).cropped(to: baseExtent)
        let maskedEdges = applyMultiply(rawEdges, erodedMask, extent: baseExtent)
        let whiteEdges = colorizeGrayscaleAlpha(
          maskedEdges,
          rgb: (1, 1, 1),
          alphaScale: 1.65,
          alphaBias: -0.16,
          extent: baseExtent
        )
        if let comp = CIFilter(name: "CISourceOverCompositing") {
          comp.setValue(whiteRingCI, forKey: kCIInputImageKey)
          comp.setValue(whiteEdges, forKey: kCIInputBackgroundImageKey)
          if let skCI = comp.outputImage?.cropped(to: baseExtent),
             let cgSk = ciContext.createCGImage(skCI, from: baseExtent) {
            sketchUri = saveTempPNG(cgImage: cgSk, maxDimension: 900, prefix: "sc_pose_sk_")
          }
        }
      }
    }

    return MaskArtifacts(
      cutoutUri: cutoutUri,
      silhouetteUri: silhouetteUri,
      sketchUri: sketchUri,
      aspectRatio: Double(baseExtent.width / max(1.0, baseExtent.height))
    )
  }

  private static func applyMorphology(_ input: CIImage, name: String, radius: Float, extent: CGRect) -> CIImage {
    guard let filter = CIFilter(name: name) else { return input }
    filter.setValue(input.clampedToExtent(), forKey: kCIInputImageKey)
    filter.setValue(radius, forKey: kCIInputRadiusKey)
    return (filter.outputImage ?? input).cropped(to: extent)
  }

  private static func applyGaussianBlur(_ input: CIImage, sigma: Float, extent: CGRect) -> CIImage {
    guard let filter = CIFilter(name: "CIGaussianBlur") else { return input }
    filter.setValue(input.clampedToExtent(), forKey: kCIInputImageKey)
    filter.setValue(sigma, forKey: kCIInputRadiusKey)
    return (filter.outputImage ?? input).cropped(to: extent)
  }

  private static func applyColorInvert(_ input: CIImage, extent: CGRect) -> CIImage {
    guard let filter = CIFilter(name: "CIColorInvert") else { return input }
    filter.setValue(input, forKey: kCIInputImageKey)
    return (filter.outputImage ?? input).cropped(to: extent)
  }

  private static func applyMultiply(_ a: CIImage, _ b: CIImage, extent: CGRect) -> CIImage {
    guard let filter = CIFilter(name: "CIMultiplyCompositing") else { return a }
    filter.setValue(a, forKey: kCIInputImageKey)
    filter.setValue(b, forKey: kCIInputBackgroundImageKey)
    return (filter.outputImage ?? a).cropped(to: extent)
  }

  private static func colorizeGrayscaleAlpha(
    _ grayMask: CIImage,
    rgb: (CGFloat, CGFloat, CGFloat),
    alphaScale: CGFloat,
    alphaBias: CGFloat,
    extent: CGRect
  ) -> CIImage {
    guard let matrix = CIFilter(name: "CIColorMatrix") else { return grayMask }
    matrix.setValue(grayMask, forKey: kCIInputImageKey)
    matrix.setValue(CIVector(x: 0, y: 0, z: 0, w: 0), forKey: "inputRVector")
    matrix.setValue(CIVector(x: 0, y: 0, z: 0, w: 0), forKey: "inputGVector")
    matrix.setValue(CIVector(x: 0, y: 0, z: 0, w: 0), forKey: "inputBVector")
    matrix.setValue(CIVector(x: alphaScale, y: 0, z: 0, w: 0), forKey: "inputAVector")
    matrix.setValue(CIVector(x: rgb.0, y: rgb.1, z: rgb.2, w: alphaBias), forKey: "inputBiasVector")
    let out = (matrix.outputImage ?? grayMask).cropped(to: extent)
    if let clamp = CIFilter(name: "CIColorClamp") {
      clamp.setValue(out, forKey: kCIInputImageKey)
      clamp.setValue(CIVector(x: 0, y: 0, z: 0, w: 0), forKey: "inputMinComponents")
      clamp.setValue(CIVector(x: 1, y: 1, z: 1, w: 1), forKey: "inputMaxComponents")
      return (clamp.outputImage ?? out).cropped(to: extent)
    }
    return out
  }

  /// Finds tight foreground bounding box in Core Image coordinate space (origin bottom-left).
  private static func computeTightMaskRect(maskBuffer: CVPixelBuffer, targetExtent: CGRect) -> CGRect? {
    CVPixelBufferLockBaseAddress(maskBuffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(maskBuffer, .readOnly) }

    let w = CVPixelBufferGetWidth(maskBuffer)
    let h = CVPixelBufferGetHeight(maskBuffer)
    let bytesPerRow = CVPixelBufferGetBytesPerRow(maskBuffer)
    guard w > 0, h > 0, let baseAddr = CVPixelBufferGetBaseAddress(maskBuffer) else {
      return nil
    }

    let pixelFormat = CVPixelBufferGetPixelFormatType(maskBuffer)
    let isFloat = (pixelFormat == kCVPixelFormatType_OneComponent32Float)
    let stride = max(2, min(8, max(w, h) / 140))

    var minX = w
    var maxX = 0
    var minY = h
    var maxY = 0
    var found = false

    for y in Swift.stride(from: 0, to: h, by: stride) {
      let rowPtr = baseAddr.advanced(by: y * bytesPerRow)
      for x in Swift.stride(from: 0, to: w, by: stride) {
        let active: Bool
        if isFloat {
          let val = rowPtr.assumingMemoryBound(to: Float.self)[x]
          active = val > 0.25
        } else {
          let val = rowPtr.assumingMemoryBound(to: UInt8.self)[x]
          active = val > 64
        }
        if active {
          found = true
          if x < minX { minX = x }
          if x > maxX { maxX = x }
          if y < minY { minY = y }
          if y > maxY { maxY = y }
        }
      }
    }

    guard found, maxX > minX, maxY > minY else { return nil }
    let scaleX = targetExtent.width / CGFloat(w)
    let scaleY = targetExtent.height / CGFloat(h)
    // CVPixelBuffer row 0 is top; Core Image origin is bottom-left
    let ciMinY = targetExtent.height - CGFloat(maxY) * scaleY
    let ciMaxY = targetExtent.height - CGFloat(minY) * scaleY
    return CGRect(
      x: CGFloat(minX) * scaleX,
      y: ciMinY,
      width: CGFloat(maxX - minX) * scaleX,
      height: ciMaxY - ciMinY
    )
  }

  // MARK: - Vector SVG Builders ([0..100] x [0..160])

  private static func estimatedBodyArea(_ body: VNHumanBodyPoseObservation) -> CGFloat {
    guard let pts = try? body.recognizedPoints(.all) else { return 0 }
    let valid = pts.values.filter { $0.confidence >= 0.25 }
    guard valid.count >= 2 else { return 0 }
    let xs = valid.map { $0.location.x }
    let ys = valid.map { $0.location.y }
    guard let minX = xs.min(), let maxX = xs.max(), let minY = ys.min(), let maxY = ys.max() else {
      return 0
    }
    return (maxX - minX) * (maxY - minY)
  }

  private static func estimatedBodyHeight(_ body: VNHumanBodyPoseObservation) -> CGFloat {
    guard let pts = try? body.recognizedPoints(.all) else { return 0 }
    let valid = pts.values.filter { $0.confidence >= 0.25 }
    guard valid.count >= 2 else { return 0 }
    let ys = valid.map { $0.location.y }
    guard let minY = ys.min(), let maxY = ys.max() else { return 0 }
    return maxY - minY
  }

  /// Xiaohongshu-style outer limb angle paths (arms, legs, subtle torso sides & face-anchored head circle).
  private static func buildLimbAngleShapes(
    bodies: [VNHumanBodyPoseObservation],
    faces: [VNFaceObservation],
    imgSize: CGSize,
    mapper: (CGPoint) -> CGPoint,
    strokeScale: CGFloat = 1.0,
    faceRadiusScale: CGFloat = 1.0
  ) -> [[String: Any]] {
    guard !bodies.isEmpty || !faces.isEmpty else { return [] }
    var shapes: [[String: Any]] = []

    let armChains: [[VNHumanBodyPoseObservation.JointName]] = [
      [.leftShoulder, .leftElbow, .leftWrist],
      [.rightShoulder, .rightElbow, .rightWrist]
    ]
    let legChains: [[VNHumanBodyPoseObservation.JointName]] = [
      [.leftHip, .leftKnee, .leftAnkle],
      [.rightHip, .rightKnee, .rightAnkle]
    ]

    for body in bodies {
      guard let pts = try? body.recognizedPoints(.all) else { continue }

      // Face-anchored head circle (falls back to nose/neck if turned away)
      if let head = headCircle(
        from: pts,
        faces: faces,
        imgSize: imgSize,
        map: mapper,
        faceRadiusScale: faceRadiusScale
      ) {
        shapes.append(head)
      }

      let nosePt = validPt(pts, .nose, minConf: 0.26)
      let neckPt = validPt(pts, .neck, minConf: 0.26)
      let lShoulderPt = validPt(pts, .leftShoulder, minConf: 0.28)
      let rShoulderPt = validPt(pts, .rightShoulder, minConf: 0.28)

      // Nose -> Neck & Neck -> Shoulders (matches live ANE skeleton structure)
      if let n = nosePt, let nk = neckPt {
        let p1 = mapper(n); let p2 = mapper(nk)
        shapes.append([
          "type": "line",
          "x1": round1(p1.x), "y1": round1(p1.y),
          "x2": round1(p2.x), "y2": round1(p2.y),
          "strokeWidth": round1(1.6 * strokeScale)
        ])
      }
      if let nk = neckPt, let ls = lShoulderPt {
        let p1 = mapper(nk); let p2 = mapper(ls)
        shapes.append([
          "type": "line",
          "x1": round1(p1.x), "y1": round1(p1.y),
          "x2": round1(p2.x), "y2": round1(p2.y),
          "strokeWidth": round1(1.7 * strokeScale)
        ])
      }
      if let nk = neckPt, let rs = rShoulderPt {
        let p1 = mapper(nk); let p2 = mapper(rs)
        shapes.append([
          "type": "line",
          "x1": round1(p1.x), "y1": round1(p1.y),
          "x2": round1(p2.x), "y2": round1(p2.y),
          "strokeWidth": round1(1.7 * strokeScale)
        ])
      }

      // Clean shoulder bridge line
      if let ls = lShoulderPt, let rs = rShoulderPt {
        let p1 = mapper(ls)
        let p2 = mapper(rs)
        shapes.append([
          "type": "line",
          "x1": round1(p1.x),
          "y1": round1(p1.y),
          "x2": round1(p2.x),
          "y2": round1(p2.y),
          "strokeWidth": round1(1.8 * strokeScale)
        ])
      }

      // Subtle torso side lines (shoulder -> hip) & hip bridge for natural body reading
      let lHip = validPt(pts, .leftHip, minConf: 0.32)
      let rHip = validPt(pts, .rightHip, minConf: 0.32)
      if let ls = validPt(pts, .leftShoulder, minConf: 0.28), let lh = lHip {
        let p1 = mapper(ls); let p2 = mapper(lh)
        shapes.append([
          "type": "line",
          "x1": round1(p1.x), "y1": round1(p1.y),
          "x2": round1(p2.x), "y2": round1(p2.y),
          "strokeWidth": round1(1.4 * strokeScale)
        ])
      }
      if let rs = validPt(pts, .rightShoulder, minConf: 0.28), let rh = rHip {
        let p1 = mapper(rs); let p2 = mapper(rh)
        shapes.append([
          "type": "line",
          "x1": round1(p1.x), "y1": round1(p1.y),
          "x2": round1(p2.x), "y2": round1(p2.y),
          "strokeWidth": round1(1.4 * strokeScale)
        ])
      }
      if let lh = lHip, let rh = rHip {
        let p1 = mapper(lh); let p2 = mapper(rh)
        shapes.append([
          "type": "line",
          "x1": round1(p1.x), "y1": round1(p1.y),
          "x2": round1(p2.x), "y2": round1(p2.y),
          "strokeWidth": round1(1.5 * strokeScale)
        ])
      }

      // Outer arm chains
      for chain in armChains {
        let mapped = chain.compactMap { validPt(pts, $0, minConf: 0.26) }.map(mapper)
        guard mapped.count >= 2 else { continue }
        var d = "M \(round1(mapped[0].x)) \(round1(mapped[0].y))"
        for i in 1..<mapped.count {
          d += " L \(round1(mapped[i].x)) \(round1(mapped[i].y))"
        }
        shapes.append([
          "type": "path",
          "d": d,
          "strokeWidth": round1(2.3 * strokeScale)
        ])
      }

      // Outer leg chains (stricter confidence >= 0.35 to suppress noisy guesses under long dresses/áo dài)
      for chain in legChains {
        let mapped = chain.compactMap { validPt(pts, $0, minConf: 0.35) }.map(mapper)
        guard mapped.count >= 2 else { continue }
        var d = "M \(round1(mapped[0].x)) \(round1(mapped[0].y))"
        for i in 1..<mapped.count {
          d += " L \(round1(mapped[i].x)) \(round1(mapped[i].y))"
        }
        shapes.append([
          "type": "path",
          "d": d,
          "strokeWidth": round1(2.3 * strokeScale)
        ])
      }
    }

    if bodies.isEmpty {
      for face in faces.prefix(2) {
        let bb = face.boundingBox
        let c = mapper(CGPoint(x: bb.midX, y: bb.midY))
        let rx = abs(mapper(CGPoint(x: bb.maxX, y: bb.midY)).x - mapper(CGPoint(x: bb.minX, y: bb.midY)).x) * 0.5
        let ry = abs(mapper(CGPoint(x: bb.midX, y: bb.maxY)).y - mapper(CGPoint(x: bb.midX, y: bb.minY)).y) * 0.5
        let r = max(4.0, min(20.0, max(rx, ry) * 1.15 * faceRadiusScale))
        shapes.append([
          "type": "circle",
          "cx": round1(c.x),
          "cy": round1(c.y),
          "r": round1(r),
          "strokeWidth": round1(2.0 * strokeScale)
        ])
      }
    }

    return shapes
  }

  /// Minimal group formation: head circles + gentle shoulder arcs for clean spacing & height balance.
  private static func buildFormationShapes(
    bodies: [VNHumanBodyPoseObservation],
    faces: [VNFaceObservation],
    imgSize: CGSize,
    mapper: (CGPoint) -> CGPoint,
    strokeScale: CGFloat = 1.0,
    faceRadiusScale: CGFloat = 1.0
  ) -> [[String: Any]] {
    var shapes: [[String: Any]] = []

    if !bodies.isEmpty {
      for body in bodies {
        guard let pts = try? body.recognizedPoints(.all) else { continue }
        if let head = headCircle(
          from: pts,
          faces: faces,
          imgSize: imgSize,
          map: mapper,
          faceRadiusScale: faceRadiusScale
        ) {
          shapes.append(head)
        }
        if let ls = validPt(pts, .leftShoulder, minConf: 0.28),
           let rs = validPt(pts, .rightShoulder, minConf: 0.28) {
          let p1 = mapper(ls)
          let p2 = mapper(rs)
          let mx = (p1.x + p2.x) * 0.5
          let my = min(p1.y, p2.y) - 3.5 * strokeScale
          shapes.append([
            "type": "path",
            "d": "M \(round1(p1.x)) \(round1(p1.y)) Q \(round1(mx)) \(round1(my)) \(round1(p2.x)) \(round1(p2.y))",
            "strokeWidth": round1(2.0 * strokeScale)
          ])
        }
      }
    } else {
      for face in faces {
        let bb = face.boundingBox
        let center = mapper(CGPoint(x: bb.midX, y: bb.midY))
        let rx = abs(mapper(CGPoint(x: bb.maxX, y: bb.midY)).x - mapper(CGPoint(x: bb.minX, y: bb.midY)).x) * 0.5
        let ry = abs(mapper(CGPoint(x: bb.midX, y: bb.maxY)).y - mapper(CGPoint(x: bb.midX, y: bb.minY)).y) * 0.5
        let r = max(4.0, min(16.0, max(rx, ry) * 1.15 * faceRadiusScale))
        shapes.append([
          "type": "circle",
          "cx": round1(center.x),
          "cy": round1(center.y),
          "r": round1(r),
          "strokeWidth": round1(2.0 * strokeScale)
        ])
        let shoulderY = center.y + r * 1.65
        let halfW = r * 1.75
        shapes.append([
          "type": "path",
          "d": "M \(round1(center.x - halfW)) \(round1(shoulderY + 5 * strokeScale)) Q \(round1(center.x)) \(round1(shoulderY - 3 * strokeScale)) \(round1(center.x + halfW)) \(round1(shoulderY + 5 * strokeScale))",
          "strokeWidth": round1(1.8 * strokeScale)
        ])
      }
    }

    return shapes
  }

  private static func validPt(
    _ pts: [VNHumanBodyPoseObservation.JointName: VNRecognizedPoint],
    _ key: VNHumanBodyPoseObservation.JointName,
    minConf: Float = 0.25
  ) -> CGPoint? {
    guard let p = pts[key], p.confidence >= minConf else { return nil }
    return p.location
  }

  private static func headCircle(
    from pts: [VNHumanBodyPoseObservation.JointName: VNRecognizedPoint],
    faces: [VNFaceObservation],
    imgSize: CGSize,
    map: (CGPoint) -> CGPoint,
    faceRadiusScale: CGFloat = 1.0
  ) -> [String: Any]? {
    let nose = validPt(pts, .nose, minConf: 0.25)
    let neck = validPt(pts, .neck, minConf: 0.25)
    let ls = validPt(pts, .leftShoulder, minConf: 0.28)
    let rs = validPt(pts, .rightShoulder, minConf: 0.28)

    let roughHead: CGPoint? = nose ?? neck.map { CGPoint(x: $0.x, y: min(0.98, $0.y + 0.055)) }
    guard let anchor = roughHead else { return nil }

    // 1. Prefer exact real detected face rectangle when matched close to the body's nose/neck
    if let bestFace = faces.min(by: { a, b in
      let da = hypot(a.boundingBox.midX - anchor.x, a.boundingBox.midY - anchor.y)
      let db = hypot(b.boundingBox.midX - anchor.x, b.boundingBox.midY - anchor.y)
      return da < db
    }) {
      let dist = hypot(bestFace.boundingBox.midX - anchor.x, bestFace.boundingBox.midY - anchor.y)
      if dist <= max(0.14, bestFace.boundingBox.height * 1.35) {
        let bb = bestFace.boundingBox
        let c = map(CGPoint(x: bb.midX, y: bb.midY))
        let rx = abs(map(CGPoint(x: bb.maxX, y: bb.midY)).x - map(CGPoint(x: bb.minX, y: bb.midY)).x) * 0.5
        let ry = abs(map(CGPoint(x: bb.midX, y: bb.maxY)).y - map(CGPoint(x: bb.midX, y: bb.minY)).y) * 0.5
        let r = max(3.5, min(15.0, max(rx, ry) * 1.12 * faceRadiusScale))
        return [
          "type": "circle",
          "cx": round1(c.x),
          "cy": round1(c.y),
          "r": round1(r),
          "strokeWidth": round1(1.8 * max(0.75, faceRadiusScale))
        ]
      }
    }

    // 2. Fallback when person is turned away / face not visible
    let c = map(anchor)
    let radius: CGFloat
    if let ls, let rs {
      let sw = abs(map(rs).x - map(ls).x)
      radius = max(3.8, min(13.0, sw * 0.28 * faceRadiusScale))
    } else {
      radius = 6.5 * faceRadiusScale
    }
    return [
      "type": "circle",
      "cx": round1(c.x),
      "cy": round1(c.y),
      "r": round1(radius),
      "strokeWidth": round1(1.8 * max(0.75, faceRadiusScale))
    ]
  }

  /// Maps normalized Vision coords (origin bottom-left, 0..1) into PoseOverlay SVG viewBox (0..100 x 0..160),
  /// centered cleanly while preserving the source photo's aspect ratio.
  private static func makeSvgMapper(
    bodies: [VNHumanBodyPoseObservation],
    faces: [VNFaceObservation],
    imgSize: CGSize
  ) -> (CGPoint) -> CGPoint {
    let targetW: CGFloat = 100.0
    let targetH: CGFloat = 160.0
    let padX: CGFloat = 8.0
    let padY: CGFloat = 10.0

    var minX: CGFloat = 1.0
    var maxX: CGFloat = 0.0
    var minY: CGFloat = 1.0
    var maxY: CGFloat = 0.0

    for b in bodies {
      guard let pts = try? b.recognizedPoints(.all) else { continue }
      for p in pts.values where p.confidence >= 0.25 {
        let topY = 1.0 - p.location.y
        minX = min(minX, p.location.x)
        maxX = max(maxX, p.location.x)
        minY = min(minY, topY)
        maxY = max(maxY, topY)
      }
    }
    for f in faces {
      let topY = 1.0 - f.boundingBox.maxY
      let botY = 1.0 - f.boundingBox.minY
      minX = min(minX, f.boundingBox.minX)
      maxX = max(maxX, f.boundingBox.maxX)
      minY = min(minY, topY)
      maxY = max(maxY, botY)
    }

    if maxX <= minX || maxY <= minY {
      minX = 0; maxX = 1; minY = 0; maxY = 1
    }

    let imgAspect = imgSize.width / max(1.0, imgSize.height)
    let boxW = max(0.22, (maxX - minX) * imgAspect)
    let boxH = max(0.22, maxY - minY)
    let availW = targetW - padX * 2.0
    let availH = targetH - padY * 2.0
    let scale = min(210.0, min(availW / boxW, availH / boxH))
    let drawnW = boxW * scale
    let drawnH = boxH * scale
    let offsetX = (targetW - drawnW) * 0.5
    let offsetY = (targetH - drawnH) * 0.5

    return { visionPt in
      let topY = 1.0 - visionPt.y
      let x = offsetX + (visionPt.x - minX) * imgAspect * scale
      let y = offsetY + (topY - minY) * scale
      return CGPoint(
        x: max(2.0, min(98.0, x)),
        y: max(4.0, min(156.0, y))
      )
    }
  }

  // MARK: - Image IO Helpers

  private static func normalizeOrientation(_ image: UIImage, maxDimension: CGFloat) -> UIImage? {
    let origW = image.size.width
    let origH = image.size.height
    guard origW > 0, origH > 0 else { return nil }
    let longest = max(origW, origH)
    let scale = longest > maxDimension ? maxDimension / longest : 1.0
    let newSize = CGSize(width: round(origW * scale), height: round(origH * scale))
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = false
    return UIGraphicsImageRenderer(size: newSize, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: newSize))
    }
  }

  private static func saveTempJPEG(
    image: UIImage,
    maxDimension: CGFloat,
    quality: CGFloat,
    prefix: String
  ) -> String? {
    guard let resized = normalizeOrientation(image, maxDimension: maxDimension),
          let data = resized.jpegData(compressionQuality: quality) else {
      return nil
    }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(prefix)\(UUID().uuidString).jpg")
    do {
      try data.write(to: url, options: .atomic)
      return url.absoluteString
    } catch {
      return nil
    }
  }

  private static func saveTempPNG(cgImage: CGImage, maxDimension: CGFloat, prefix: String) -> String? {
    let uiImage = UIImage(cgImage: cgImage)
    guard let resized = normalizeOrientation(uiImage, maxDimension: maxDimension),
          let data = resized.pngData() else {
      return nil
    }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(prefix)\(UUID().uuidString).png")
    do {
      try data.write(to: url, options: .atomic)
      return url.absoluteString
    } catch {
      return nil
    }
  }

  private static func round1(_ value: CGFloat) -> Double {
    return Double(round(value * 10.0) / 10.0)
  }
}
