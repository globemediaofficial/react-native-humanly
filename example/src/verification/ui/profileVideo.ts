import type React from 'react';
import type { CameraVideoOutput, Recorder } from 'react-native-vision-camera';
import type { BackendOptions } from '../core/ChallengeProvider';
import { File } from 'expo-file-system';

/**
 * Creates a profile video recorder that captures face video for verification.
 * 
 * @param output - React ref to the CameraVideoOutput instance
 * @returns Profile video controller with start/mark/finish/dispose API
 */
export function createProfileVideo(
  output: React.RefObject<CameraVideoOutput | null>
): NonNullable<BackendOptions['profileVideo']> {
  
  let recorder: Recorder | null = null;
  let tempFile: File | null = null;
  let disposed = false;
  let startTime = 0;
  
  // Deferred promise for finish() to wait on recording completion
  let finishResolve: ((file: File) => void) | null = null;
  let finishReject: ((error: Error) => void) | null = null;
  let finishTimeout: ReturnType<typeof setTimeout> | null = null;
  
  // Track if we're currently in start phase (for dispose-during-start handling)
  let starting = false;
  
  /**
   * Deletes the temporary file if it exists.
   */
  async function deleteTempFile() {
    if (tempFile) {
      try {
        await tempFile.delete();
      } catch {
        // Ignore deletion errors
      }
      tempFile = null;
    }
  }
  
  /**
   * Cancels the active recording if one is in progress.
   */
  async function cancelActiveRecording() {
    if (recorder?.isRecording) {
      try {
        await recorder.cancelRecording();
      } catch {
        // Ignore cancellation errors
      }
    }
  }
  
  /**
   * Handles recording finished callback.
   */
  function onRecordingFinished(filePath: string, reason: string) {
    // Handle non-stopped reasons or disposal: delete file and reject pending finish
    if (reason !== 'stopped' || disposed) {
      const normalizedPath = filePath.startsWith('file://') ? filePath : `file://${filePath}`;
      const file = new File(normalizedPath);
      file.delete();
      if (finishReject) {
        finishReject(new Error(reason === 'stopped' ? 'Disposed' : reason));
        finishResolve = null;
        finishReject = null;
      }
      return;
    }
    
    // Normalize path to file:// URI
    const normalizedPath = filePath.startsWith('file://') ? filePath : `file://${filePath}`;
    const file = new File(normalizedPath);
    
    if (finishResolve) {
      finishResolve(file);
    } else {
      // No finish() pending, store for later
      tempFile = file;
    }
  }
  
  /**
   * Handles recording error callback.
   */
  function onRecordingError(error: Error) {
    if (finishReject) {
      finishReject(error);
    }
  }
  
  return {
    /**
     * Starts video recording.
     */
    async start(): Promise<void> {
      if (disposed) {
        throw new Error('ProfileVideo already disposed');
      }
      
      if (recorder) {
        throw new Error('ProfileVideo already started');
      }
      
      starting = true;
      
      try {
        const videoOutput = output.current;
        if (!videoOutput) {
          throw new Error('CameraVideoOutput not available');
        }
        
        // Check if h264 codec is supported and set it
        const supportedCodecs = videoOutput.getSupportedVideoCodecs();
        if (supportedCodecs.includes('h264')) {
          await videoOutput.setOutputSettings({ codec: 'h264' });
        }
        
        // Create recorder with 60 second max duration and 32MB max file size
        recorder = await videoOutput.createRecorder({
          maxDuration: 60,
          maxFileSize: 33554432, // 32MB
        });
        
        // Check if disposed during start
        if (disposed) {
          await cancelActiveRecording();
          starting = false;
          return;
        }
        
        // Start recording
        await recorder.startRecording(onRecordingFinished, onRecordingError);
        
        // Check if disposed during startRecording
        if (disposed) {
          await cancelActiveRecording();
          starting = false;
          return;
        }
        
        // Record start time for mark()
        startTime = performance.now();
        starting = false;
        
      } catch (error) {
        starting = false;
        throw error;
      }
    },
    
    /**
     * Returns cumulative elapsed time in milliseconds since recording started.
     */
    mark(): number {
      if (!recorder || startTime === 0) {
        return 0;
      }
      return Math.floor(performance.now() - startTime);
    },
    
    /**
     * Stops recording and returns the recorded video file.
     */
    async finish(): Promise<BodyInit> {
      if (!recorder || !recorder.isRecording) {
        throw new Error('No active recording');
      }
      
      // Create deferred promise with timeout
      const finishPromise = new Promise<File>((resolve, reject) => {
        finishResolve = resolve;
        finishReject = reject;
        
        // Set timeout (90 seconds)
        finishTimeout = setTimeout(() => {
          finishResolve = null;
          finishReject = null;
          reject(new Error('Recording finish timeout'));
        }, 90000);
      });
      
      try {
        // Attach catch handler to avoid unhandled rejection if disposed
        void finishPromise.catch(() => {});
        
        // Stop recording (triggers onRecordingFinished with 'stopped' reason)
        await recorder.stopRecording();
        
        // Wait for file path callback
        const file = await finishPromise;
        
        // Clear timeout
        if (finishTimeout) {
          clearTimeout(finishTimeout);
          finishTimeout = null;
        }
        
        // Store file reference for cleanup
        tempFile = file;
        
        // Reset recorder state
        recorder = null;
        
        // Return as BodyInit for fetch/expo
        return file as unknown as BodyInit;
        
      } catch (error) {
        // Clear timeout
        if (finishTimeout) {
          clearTimeout(finishTimeout);
          finishTimeout = null;
        }
        
        // Delete temp file on error
        await deleteTempFile();
        
        recorder = null;
        throw error;
      }
    },
    
    /**
     * Disposes the profile video controller, cleaning up resources.
     * Idempotent - can be called multiple times.
     */
    dispose(): void {
      if (disposed) {
        return;
      }
      
      disposed = true;
      
      // If we're in the middle of starting, wait for it to complete then cancel
      if (starting) {
        // The start() method will check disposed flag and cancel itself
        return;
      }
      
      // Cancel active recording
      if (recorder?.isRecording) {
        cancelActiveRecording();
      }
      
      // Clear finish promise if pending
      if (finishReject) {
        finishReject(new Error('Disposed'));
        finishResolve = null;
        finishReject = null;
      }
      
      // Clear timeout
      if (finishTimeout) {
        clearTimeout(finishTimeout);
        finishTimeout = null;
      }
      
      // Delete temp file
      deleteTempFile();
      
      recorder = null;
    },
  };
}
