# Third-party notices

Humanly contributions are subject to LICENSE. The original Expo code retains its MIT terms in EXPO-LICENSE.

The Android hand adapter uses Google's MediaPipe Tasks Vision library and the project's existing hand_landmarker.task model. The model is a separate third-party asset, not covered by the JavaScript license. Verify its licensing and distribution requirements before public release.

Model SHA-256: fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1

Native camera and face detector packages are peer dependencies and retain their own licenses.

The bundled face_recognition_sface_2021dec.onnx model is from OpenCV Zoo. The Apache 2.0 license accompanies the model in dist/profile/SFace-LICENSE. SHA-256 0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79.

## MediaPipe model sources

- [Hand Landmarker](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) for Android and the server
- [Face Landmarker](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) for the server

See the server models directory for the YuNet and SFace licenses.
