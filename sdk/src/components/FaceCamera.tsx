import { cameraOrientation } from "../core/CameraOrientation";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  AppState,
  Platform,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  Camera,
  useCameraDevice,
  usePhotoOutput,
  useVideoOutput,
  useCameraPermission,
  type CameraRef,
} from "react-native-vision-camera";
import {
  createFaceDetectorOutput,
  type Face,
  transformFacesToPreviewCoordinates,
} from "react-native-vision-camera-face-detector";

/** A face-detector package sample. Face coordinates are in preview points. */
export interface FaceCameraObservation {
  readonly faces: readonly Face[];
  readonly previewWidth: number;
  readonly previewHeight: number;
  /** Delivery time in milliseconds. VisionCamera v5 face callbacks do not include a frame timestamp. */
  readonly frameTimestamp: number;
  /** Monotonic delivery time in milliseconds for local liveness timing. */
  readonly receivedAtMs: number;
}

export interface FaceCameraProps {
  photoOutputRef?: RefObject<import("react-native-vision-camera").CameraPhotoOutput | null>;
  videoOutputRef?: RefObject<import("react-native-vision-camera").CameraVideoOutput | null>;
  facing?: "front" | "back";
  mirrorMode?: "on" | "off" | "auto";
  active?: boolean;
  onObservation?: (observation: FaceCameraObservation | null) => void;
  onFacesDetected?: (faces: Face[]) => void;
  onVideoStarted?: () => void;
  onError?: (message: string) => void;
  /** Provide a ref when a caller needs access to the camera view. */
  cameraRef?: RefObject<CameraRef | null>;
  style?: StyleProp<ViewStyle>;
}

class DetectionDispatcher {
  private handlers: DetectionHandlers = {
    size: { width: 0, height: 0 },
    active: false,
    camera: null,
    onError: () => {},
  };

  update(handlers: DetectionHandlers) {
    this.handlers = handlers;
  }

  onFacesDetected = (faces: Face[]) => {
    deliverFaces(faces, this.handlers);
  };

  onError = (error: Error) => {
    this.handlers.onError(error.message);
  };
}

interface DetectionHandlers {
  readonly size: { width: number; height: number };
  readonly active: boolean;
  readonly camera: RefObject<CameraRef | null> | null;
  readonly onObservation?: (observation: FaceCameraObservation | null) => void;
  readonly onFacesDetected?: (faces: Face[]) => void;
  readonly onError: (message: string) => void;
}

function deliverFaces(faces: Face[], handlers: DetectionHandlers) {
  const { width, height } = handlers.size;
  if (!handlers.active || width <= 0 || height <= 0) return;
  // The package maps preview geometry and preserves its Face angles and probabilities.
  const camera = handlers.camera?.current;
  let previewFaces: Face[];
  try {
    previewFaces = camera?.preview == null ? [] : transformFacesToPreviewCoordinates(faces, camera);
  } catch {
    // During camera reconfiguration the preview transform can be unavailable.
    handlers.onObservation?.(null);
    return;
  }
  const receivedAtMs = performance.now();
  handlers.onFacesDetected?.(previewFaces);
  handlers.onObservation?.({
    faces: previewFaces,
    previewWidth: width,
    previewHeight: height,
    frameTimestamp: receivedAtMs,
    receivedAtMs,
  });
}

/** Camera and detection only. Verification decisions belong to the engine. */
export default function FaceCamera(props: FaceCameraProps) {
  const { facing, mirrorMode } = cameraOrientation(Platform.OS, props);
  return <CameraSession key={facing + mirrorMode} {...props} facing={facing} mirrorMode={mirrorMode}/>;
}

function CameraSession({
  facing = "front",
  mirrorMode = "auto",
  active = true,
  onObservation,
  onFacesDetected,
  onVideoStarted,
  onError,
  cameraRef,
  photoOutputRef,
  videoOutputRef,
  style,
}: FaceCameraProps) {
  const device = useCameraDevice(facing);
  const { hasPermission, requestPermission } = useCameraPermission();
  const internalRef = useRef<CameraRef | null>(null);
  const viewRef = cameraRef ?? internalRef;
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const isActive = active && foreground && hasPermission && !!device && !error;

  const [dispatcher] = useState(() => new DetectionDispatcher());

  useEffect(() => {
    dispatcher.update({
      size,
      active: isActive,
      camera: viewRef,
      onObservation,
      onFacesDetected,
      onError: (message) => {
        setError(message);
        onObservation?.(null);
        onError?.(message);
      },
    });
  });

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      setForeground(next === "active");
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!isActive) onObservation?.(null);
  }, [isActive, onObservation]);

  const handleLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const { width, height } = nativeEvent.layout;
    setSize((previous) => previous.width === width && previous.height === height
      ? previous : { width, height });
  }, []);

  const reportError = useCallback((message: string) => {
    setError(message);
    onObservation?.(null);
    onError?.(message);
  }, [onError, onObservation]);

  // The detector output must keep the same identity across renders. VisionCamera
  // reconfigures the capture session whenever an output object changes, which
  // restarts the preview. Detection callbacks update screen state on every
  // frame, so a recreated output makes the camera flicker continuously.
  const [faceDetectorOutput] = useState(() => createFaceDetectorOutput({
    performanceMode: "fast",
    runLandmarks: true,
    runClassifications: true,
    runContours: false,
    trackingEnabled: true,
    cameraFacing: facing,
    mirrorMode,
    autoMode: true,
    minFaceSize: 0.10,
    outputResolution: "preview",
    onFacesDetected: dispatcher.onFacesDetected,
    onError: dispatcher.onError,
  }));
  const still = usePhotoOutput({ targetResolution:{width:768,height:1024}, containerFormat:"jpeg",
    qualityPrioritization:"speed", quality:.92 });
  useEffect(() => {
    if (!photoOutputRef) return;
    photoOutputRef.current = still;
    return () => { if (photoOutputRef.current === still) photoOutputRef.current = null; };
  }, [photoOutputRef,still]);
  const video = useVideoOutput({enableAudio:false,fileType:"mp4",targetResolution:{width:1280,height:720},targetBitRate:2400000});
  useEffect(() => {
    if (!videoOutputRef) return;
    videoOutputRef.current = video;
    return () => { if (videoOutputRef.current === video) videoOutputRef.current = null; };
  }, [videoOutputRef,video]);
  const outputs = useMemo(() => onVideoStarted ? [video] : videoOutputRef ? [faceDetectorOutput,video] : photoOutputRef ? [faceDetectorOutput,still] : [faceDetectorOutput],
    [faceDetectorOutput,onVideoStarted,videoOutputRef,video,photoOutputRef,still]);

  const grantPermission = useCallback(async () => {
    setRequesting(true);
    try {
      await requestPermission();
    } catch (cause) {
      reportError(cause instanceof Error ? cause.message : "Camera permission request failed.");
    } finally {
      setRequesting(false);
    }
  }, [reportError, requestPermission]);

  return (
    <View style={[styles.container, style]} onLayout={handleLayout}>
      {error ? (
        <View style={styles.message}>
          <Text style={styles.title}>Camera unavailable</Text>
          <Text style={styles.description}>{error}</Text>
          <Pressable style={styles.button} accessibilityRole="button" onPress={() => setError(null)}>
            <Text style={styles.buttonText}>Retry</Text>
          </Pressable>
        </View>
      ) : !hasPermission ? (
        <View style={styles.message}>
          <Text style={styles.title}>Camera access required</Text>
          <Text style={styles.description}>Allow camera access to capture your face for verification.</Text>
          <Pressable style={styles.button} accessibilityRole="button" disabled={requesting} onPress={grantPermission}>
            <Text style={styles.buttonText}>{requesting ? "Requesting…" : "Allow camera"}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => { void Linking.openSettings().catch(() => reportError("Could not open camera settings.")); }}>
            <Text style={styles.link}>Open settings</Text>
          </Pressable>
        </View>
      ) : !device ? (
        <View style={styles.message}>
          <Text style={styles.title}>Camera unavailable</Text>
          <Text style={styles.description}>Use a device with a working front camera.</Text>
        </View>
      ) : active && foreground && size.width > 0 && size.height > 0 ? (
        <Camera
          ref={viewRef}
          style={[StyleSheet.absoluteFill,videoOutputRef && mirrorMode==="on" ? {transform:[{scaleX:-1}]} : null]}
          device={device}
          mirrorMode={videoOutputRef?"off":mirrorMode}
          isActive={isActive}
          resizeMode="cover"
          outputs={outputs}
          onError={(nativeError) => reportError(nativeError.message)}
          onStarted={onVideoStarted}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#070A0E", overflow: "hidden" },
  message: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 14 },
  title: { color: "#F3F6FA", fontSize: 18, fontWeight: "600", textAlign: "center" },
  description: { color: "#A8B1BC", fontSize: 14, textAlign: "center", lineHeight: 21 },
  button: { backgroundColor: "#7FFFD4", borderRadius: 18, paddingHorizontal: 24, paddingVertical: 12 },
  buttonText: { color: "#0B1414", fontWeight: "700" },
  link: { color: "#7FFFD4", padding: 8 },
});
