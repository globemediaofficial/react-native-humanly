/**
 * Hand video recorder backed by expo-file-system.
 */
import { File } from "expo-file-system";
import type { BackendOptions } from "../core/ChallengeProvider";

export interface HandRecorder {
  startVideo(): Promise<void>;
  finishVideo(): Promise<string>;
  cancelVideo(): Promise<void>;
}

export function createHandVideo(
  ref: { current: HandRecorder | null },
): NonNullable<BackendOptions["handVideo"]> {
  let view: HandRecorder | null = null;
  let file: File | null = null;
  let disposed = false;
  let startTime = 0;

  return {
    async start() {
      view = ref.current;
      if (!view) throw new Error("handVideo: no recorder available");
      if (disposed) throw new Error("handVideo: already disposed");
      await view.startVideo();
      startTime = performance.now();
    },

    mark() {
      return Math.floor(performance.now() - startTime);
    },

    async finish(): Promise<BodyInit> {
      if (!view || disposed) throw new Error("handVideo: not recording");
      const uri = await view.finishVideo();
      view = null;
      file = new File(uri);
      if (disposed) {
        file.delete();
        throw new Error("handVideo: disposed during finish");
      }
      return file as unknown as BodyInit;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      void view?.cancelVideo().catch(() => {});
      if (file?.exists) file.delete();
    },
  };
}

