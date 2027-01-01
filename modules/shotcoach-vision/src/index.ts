import React from 'react';
import { Platform, ViewProps } from 'react-native';
import { requireNativeView, requireOptionalNativeModule } from 'expo';

export interface VisionFaceBox {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
  eyesClosed: boolean;
}

export interface VisionPoseJoint {
  name: string;
  x: number;
  y: number;
  confidence: number;
}

export interface VisionTrackedSubject {
  confidence: number;
  center: { x: number; y: number };
  box: { xmin: number; ymin: number; xmax: number; ymax: number };
}

export interface VisionTelemetryPayload {
  trackingOnly?: boolean;
  faceCount?: number;
  personCount?: number;
  faces?: VisionFaceBox[];
  eyeLineY?: number;
  eyesClosed?: boolean;
  poseJoints?: VisionPoseJoint[];
  poseSkeletons?: VisionPoseJoint[][];
  salientBox?: { xmin: number; ymin: number; xmax: number; ymax: number };
  trackedSubject?: VisionTrackedSubject;
  warnings?: string[];
  iso?: number;
  exposureMs?: number;
  lensAperture?: number;
  displayZoom?: number;
  isLowLight?: boolean;
  activePhysicalLens?: string;
}

export interface NativeCameraHardwareInfo {
  facing: 'front' | 'back';
  virtualDeviceType: string;
  localizedName: string;
  minZoom: number;
  maxZoom: number;
  neutralZoom: number;
  opticalPresets: number[];
  teleOpticalZoom?: number;
  hasUltraWide: boolean;
  hasTelephoto: boolean;
  hasLiDAR: boolean;
  hasDepthSupport?: boolean;
  physicalLensCount: number;
  minExposureEv: number;
  maxExposureEv: number;
}

export interface CapturedNativeFrame {
  uri: string;
  width: number;
  height: number;
}

export interface OnDevicePhotoAuditResult {
  faceCount: number;
  eyesClosed: boolean;
  sharpnessScore: number;
  meanLuminance: number;
  exposureState: 'underexposed' | 'balanced' | 'overexposed';
  faceQualityScore?: number;
  hasIssue: boolean;
  summary: string;
}

export interface ShotCoachVisionViewRef {
  focusAtPoint(x: number, y: number, lock: boolean): Promise<void>;
  resetFocus(): Promise<void>;
  rampZoom(targetZoom: number): Promise<void>;
  captureFastFrame(): Promise<CapturedNativeFrame>;
  capturePhoto(quality: number, silent: boolean): Promise<CapturedNativeFrame>;
}

export interface ShotCoachVisionViewProps extends ViewProps {
  facing?: 'front' | 'back';
  flash?: 'off' | 'auto' | 'on' | 'screen';
  active?: boolean;
  zoomMultiplier?: number;
  exposureEv?: number;
  /** Optional Core Image CIDepthBlurEffect inputAperture (0 or omitted = off). */
  blurAperture?: number;
  visionEnabled?: boolean;
  trackingTarget?: { xmin: number; ymin: number; xmax: number; ymax: number } | null;
  onCameraReady?: (event: { nativeEvent: Record<string, unknown> }) => void;
  onMountError?: (event: { nativeEvent: { message: string } }) => void;
  onHardwareInfo?: (event: { nativeEvent: NativeCameraHardwareInfo }) => void;
  onVisionTelemetry?: (event: { nativeEvent: VisionTelemetryPayload }) => void;
}

export interface ExtractedPoseShape {
  type: 'circle' | 'line' | 'path';
  cx?: number;
  cy?: number;
  r?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  d?: string;
  strokeWidth?: number;
}

export interface ExtractedPoseResult {
  personCount: number;
  hasMaskSupport: boolean;
  recommendedMode: 'silhouette' | 'sketch' | 'angles' | 'formation';
  suggestedCategory?: 'portrait' | 'full_body' | 'seated' | 'cafe' | 'travel' | 'couple' | 'group' | 'dynamic';
  imageAspect: number;
  demoUri?: string;
  cutoutUri?: string;
  silhouetteUri?: string;
  sketchUri?: string;
  anglesShapes: ExtractedPoseShape[];
  formationShapes: ExtractedPoseShape[];
  previewAnglesShapes?: ExtractedPoseShape[];
  previewFormationShapes?: ExtractedPoseShape[];
  previewViewBoxW?: number;
  previewViewBoxH?: number;
}

interface ShotCoachVisionNativeModuleType {
  isAvailable?: boolean;
  auditPhotoAsync(uri: string): Promise<OnDevicePhotoAuditResult>;
  extractPoseFromPhotoAsync?(uri: string): Promise<ExtractedPoseResult>;
}

const NativeModule =
  Platform.OS === 'ios'
    ? requireOptionalNativeModule<ShotCoachVisionNativeModuleType>('ShotCoachVision')
    : null;

export const IS_NATIVE_VISION_AVAILABLE = Boolean(NativeModule?.isAvailable);

export const ShotCoachVisionView: React.ForwardRefExoticComponent<
  ShotCoachVisionViewProps & React.RefAttributes<ShotCoachVisionViewRef>
> | null = IS_NATIVE_VISION_AVAILABLE
  ? (requireNativeView('ShotCoachVision') as unknown as React.ForwardRefExoticComponent<
      ShotCoachVisionViewProps & React.RefAttributes<ShotCoachVisionViewRef>
    >)
  : null;

export async function auditPhotoOnDeviceAsync(
  uri: string,
): Promise<OnDevicePhotoAuditResult | null> {
  if (!NativeModule) return null;
  try {
    return await NativeModule.auditPhotoAsync(uri);
  } catch {
    return null;
  }
}

export async function extractPoseFromPhotoOnDeviceAsync(
  uri: string,
): Promise<ExtractedPoseResult | null> {
  if (!NativeModule?.extractPoseFromPhotoAsync) return null;
  try {
    return await NativeModule.extractPoseFromPhotoAsync(uri);
  } catch {
    return null;
  }
}
