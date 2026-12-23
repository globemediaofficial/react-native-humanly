import type { CameraPhotoOutput, CameraVideoOutput } from "react-native-vision-camera";
import { captureLive, referenceEmbedding } from "../profile/matcher";
import { cameraOrientation, type FaceCameraSettings } from "../core/CameraOrientation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import type { VerificationResult } from "../core/ChallengeProvider";
import { fetch as expoFetch } from "expo/fetch";
import type { FaceCameraObservation } from "../components/FaceCamera";
import type { PoseEvent } from "../components/HandCamera";
import { VerificationAttempt, initialState, type SessionOptions } from "./session";
import { createProfileVideo } from "./profileVideo";
import { createHandVideo, type HandRecorder } from "./handVideo";

export type VerificationOptions = SessionOptions & FaceCameraSettings & {
  profilePhotoUri?: string;
  onResult?: (result: VerificationResult) => void;
  onError?: (message: string) => void;
  onTrackingLost?: () => void;
};
export function useVerification(options: VerificationOptions) {
  const orientation = cameraOrientation(Platform.OS, options);
  const handRef = useRef<HandRecorder | null>(null);
  const photoOutputRef = useRef<CameraPhotoOutput | null>(null);
  const videoOutputRef = useRef<CameraVideoOutput | null>(null);
  const [state, setState] = useState(initialState);
  const [attempt, setAttempt] = useState(0);
  const lastTrace = useRef(-Infinity);
  const session = useRef<VerificationAttempt | null>(null);
  const latest = useRef(options);
  useEffect(() => { latest.current = options; });
  const cancel = useCallback(() => {
    session.current?.dispose();
    session.current = null;
    setAttempt(0);
    setState(initialState);
  }, []);
  const start = useCallback(() => {
    session.current?.dispose();
    setState({ ...initialState, phase: "starting", hint: "Preparing your check…" });
    setAttempt(n => n + 1);
  }, []);
  useEffect(() => {
    if (!attempt) return;
    const config = latest.current;
    let current: VerificationAttempt;
    try {
      const profile = (config.mode === "face" || config.mode === "hand") ? {
        video: config.backend ? (config.mode === "hand" ? createHandVideo(handRef) : createProfileVideo(videoOutputRef)) : undefined,
        reference: config.profilePhotoUri ? () => referenceEmbedding(config.profilePhotoUri!) : undefined,
        capture: async () => {
          const camera = photoOutputRef.current;
          if (!camera) throw Error("Camera is unavailable");
          return captureLive(camera, !!config.backend);
        },
      } : undefined;
      const source = config.backend && (config.mode==="face"||config.mode==="hand") ? {...config,backend:{...config.backend,fetch:config.backend.fetch ?? (expoFetch as unknown as typeof fetch)}} : config;
      current = new VerificationAttempt({...source,profile,...cameraOrientation(Platform.OS,config)}, update => {
        setState(update);
        if (update.result) latest.current.onResult?.(update.result);
        if (update.phase === "error") latest.current.onError?.(update.hint);
      }, () => { start(); latest.current.onTrackingLost?.(); });
    } catch {
      const hint = "Check your verification configuration.";
      const notify = setTimeout(() => {
        setState({ ...initialState, phase: "error", hint });
        latest.current.onError?.(hint);
      }, 0);
      return () => clearTimeout(notify);
    }
    session.current = current;
    void current.start();
    const timer = setInterval(() => current.tick(performance.now()), 80);
    const sub = AppState.addEventListener("change", value => {
      if (value === "background") current.fail("Verification paused. Start again when you're ready.");
    });
    return () => {
      clearInterval(timer);
      sub.remove();
      current.dispose();
      if (session.current === current) session.current = null;
    };
  }, [attempt, start, options.mode, options.profilePhotoUri, orientation.facing, orientation.mirrorMode, orientation.mirrored, orientation.mirrorRoll]);
  const onObservation = useCallback((sample: FaceCameraObservation | null) => {
    const now = performance.now();
    if (__DEV__ && latest.current.mode==="liveness" && now - lastTrace.current >= 500) {
      lastTrace.current = now;
      const first = sample?.faces[0];
      console.info("[FaceVerify]", JSON.stringify({ faces: sample?.faces.length ?? 0,
        challenge: session.current?.currentType, rawYaw: first?.yawAngle, rawPitch: first?.pitchAngle, rawRoll: first?.rollAngle }));
    }
    session.current?.face(now, sample?.faces ?? [], sample?.previewWidth ?? 0, sample?.previewHeight ?? 0);
  }, []);
  const onPose = useCallback(({ nativeEvent }: PoseEvent, width: number, height: number) => {
    if (nativeEvent.error) return session.current?.fail(nativeEvent.error);
    if (width <= 0 || height <= 0) return;
    const raw = nativeEvent.points ?? [];
    const points = Platform.OS === "ios" ? raw.map(p => ({ x: p.x / width, y: p.y / height })) : raw;
    session.current?.hand(performance.now(), points, width, height);
  }, []);
  const cameraError = useCallback((message: string) => session.current?.fail(message), []);
  return { ...state, photoOutputRef, handRef, videoOutputRef: options.mode==='face' && options.backend ? videoOutputRef : undefined, orientation, start, cancel, onObservation, onPose, cameraError,
    active: state.phase === "active" || state.phase === "submitting" };
}
export type VerificationController = ReturnType<typeof useVerification>;
