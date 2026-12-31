@preconcurrency import ExpoModulesCore

public final class ShotCoachVisionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ShotCoachVision")

    Property("isAvailable") {
      return true
    }

    AsyncFunction("auditPhotoAsync") { (uri: String) -> [String: Any] in
      return try VisionFrameAnalyzer.auditStaticPhoto(uriString: uri)
    }

    AsyncFunction("extractPoseFromPhotoAsync") { (uri: String) -> [String: Any] in
      return try PoseExtractor.extractPose(from: uri)
    }

    View(ShotCoachVisionView.self) {
      Events("onCameraReady", "onMountError", "onHardwareInfo", "onVisionTelemetry")

      Prop("facing") { (view: ShotCoachVisionView, facing: String?) in
        view.facingPosition = (facing == "front") ? .front : .back
      }

      Prop("flash") { (view: ShotCoachVisionView, flash: String?) in
        view.flashModeString = flash ?? "off"
      }

      Prop("active") { (view: ShotCoachVisionView, active: Bool?) in
        view.isActive = active ?? true
      }

      Prop("zoomMultiplier") { (view: ShotCoachVisionView, zoom: Double?) in
        view.zoomMultiplier = zoom ?? 1.0
      }

      Prop("exposureEv") { (view: ShotCoachVisionView, ev: Double?) in
        view.exposureEv = ev ?? 0.0
      }

      Prop("blurAperture") { (view: ShotCoachVisionView, aperture: Double?) in
        view.blurApertureValue = aperture ?? 0.0
      }

      Prop("visionEnabled") { (view: ShotCoachVisionView, enabled: Bool?) in
        view.visionEnabled = enabled ?? true
      }

      Prop("trackingTarget") { (view: ShotCoachVisionView, box: [String: Double]?) in
        view.setTrackingTarget(box: box)
      }

      AsyncFunction("focusAtPoint") { (view: ShotCoachVisionView, x: Double, y: Double, lock: Bool) in
        view.focusAtNormalizedPoint(normX: x, normY: y, lock: lock)
      }

      AsyncFunction("resetFocus") { (view: ShotCoachVisionView) in
        view.resetFocusAndExposure()
      }

      AsyncFunction("rampZoom") { (view: ShotCoachVisionView, targetZoom: Double) in
        view.rampZoom(to: targetZoom)
      }

      AsyncFunction("captureFastFrame") { (view: ShotCoachVisionView) -> [String: Any] in
        return try view.captureFastFrameAsync()
      }

      AsyncFunction("capturePhoto") { (view: ShotCoachVisionView, quality: Double, silent: Bool, promise: Promise) in
        Task {
          do {
            let result = try await view.capturePhotoAsync(quality: quality, silent: silent)
            promise.resolve(result)
          } catch {
            promise.reject(error)
          }
        }
      }
    }
  }
}
