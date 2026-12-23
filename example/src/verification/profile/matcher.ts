import { requireNativeModule } from "expo";
import sfaceModel from "./sface.onnx";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { manipulateAsync, SaveFormat, FlipType } from "expo-image-manipulator";
import { decode } from "jpeg-js";
import { createImageFaceDetector } from "react-native-vision-camera-face-detector";
import type { CameraPhotoOutput } from "react-native-vision-camera";
import { alignedInput } from "./alignment";

function remove(uri:string){
  const file=new File(uri);
  if(file.exists) file.delete();
}
export async function embedding(uri:string){
  if(!uri.startsWith("file://")) throw Error("A local photo is required");
  const detector=createImageFaceDetector({runLandmarks:true, performanceMode:"accurate",minFaceSize:0.1});
  const faces=detector.detectFaces({uri});
  if(faces.length!==1) throw Error("Use a photo with exactly one face.");
  const p=faces[0].landmarks;
  if(!p?.LEFT_EYE||!p.RIGHT_EYE||!p.NOSE_BASE||!p.MOUTH_LEFT||!p.MOUTH_RIGHT)
    throw Error("Use a photo with both eyes and mouth visible.");
  const eyes=[p.LEFT_EYE,p.RIGHT_EYE].sort((a,b)=>a.x-b.x);
  const mouth=[p.MOUTH_LEFT,p.MOUTH_RIGHT].sort((a,b)=>a.x-b.x);
  const image=decode(await new File(uri).bytes(),{useTArray:true,maxResolutionInMP:5,maxMemoryUsageInMB:96});
  const input=alignedInput(image,[...eyes,p.NOSE_BASE,...mouth]);
  const asset=await Asset.fromModule(sfaceModel).downloadAsync();
  if (!asset.localUri) throw Error("Face model unavailable");
  const model = requireNativeModule<{embed(path:string,pixels:number[]):Promise<number[]>}>("FingerProfile");
  const path=decodeURIComponent(asset.localUri.replace(/^file:\/\//,""));
  const vector=Float32Array.from(await model.embed(path,Array.from(input)));
  if(!(vector instanceof Float32Array)||vector.length!==128||!vector.every(Number.isFinite)) throw Error("Invalid model output");
  return vector.slice();
}

async function withJPEG<T>(uri:string, flip:boolean, read:(path:string)=>Promise<T>){
  const photo=await manipulateAsync(uri,[{resize:{width:640}},...(flip?[{flip:FlipType.Horizontal}]:[])],
    {format:SaveFormat.JPEG,compress:.92});
  try { return await read(photo.uri); } finally { if(photo.uri!==uri) remove(photo.uri); }
}
export function referenceEmbedding(uri:string){
  if(!uri.startsWith("file://")) throw Error("Select a local profile image.");
  return withJPEG(uri,false,embedding);
}
export async function captureLive(output:CameraPhotoOutput,remote:boolean){
  const photo=await output.capturePhotoToFile({flashMode:"off"},{});
  const uri=photo.filePath.startsWith("file:")?photo.filePath:"file://"+photo.filePath;
  try {
    return await withJPEG<string|Float32Array>(uri,photo.isMirrored,async path=>
      remote ? new File(path).base64() : embedding(path));
  } finally { remove(uri); }
}
