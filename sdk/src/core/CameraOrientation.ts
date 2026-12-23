export interface FaceCameraSettings {
  facing?: "front" | "back";
  mirrorMode?: "auto" | "on" | "off";
  /** Override when a custom detector supplies horizontally mirrored angles. */
  mirrored?: boolean;
  /** Override only if a custom detector has a separate roll convention. */
  mirrorRoll?: boolean;
}

/** The preview and the detector input are distinct outputs. Detector 2.1 uses
 * mirrored front orientation metadata on iOS and a rotation-only image on Android. */
export function cameraOrientation(platform: string, options: FaceCameraSettings = {}) {
  const facing = options.facing ?? "front";
  const previewMirrored = options.mirrorMode === "on" ||
    ((options.mirrorMode ?? "auto") === "auto" && facing === "front");
  const mirrored = options.mirrored ?? (platform === "ios" && facing === "front");
  return {
    facing, previewMirrored, mirrored, mirrorRoll: options.mirrorRoll ?? mirrored,
    mirrorMode: previewMirrored ? "on" as const : "off" as const,
  };
}

