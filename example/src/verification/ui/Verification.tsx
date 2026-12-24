import { HumanlyAttribution } from "./HumanlyAttribution";

import React, { useCallback, useState, type ReactNode } from "react";
import * as ImagePicker from "expo-image-picker";
import { ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
  type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import FaceCamera from "../components/FaceCamera";
import HandCamera from "../components/HandCamera";
import { HandOverlay } from "../components/HandOverlay";
import { targetFingerForChallenge } from "../engines/hand/HandPinchEvaluator";
import { CENTER_HINT } from "../engines/face/FaceChallengeEvaluator";
import { MovementGuide, instructions, type GuideProps } from "./MovementGuide";
import { useVerification, type VerificationController, type VerificationOptions } from "./useVerification";
import type { VerificationMode } from "./session";

export const defaultTheme = {
  background:"#09111E", surface:"#152338", text:"#F4F8FF", secondary:"#B6C7DE",
  accent:"#79EED1", onAccent:"#072D29", radius:24,
};
export type VerificationTheme = Partial<typeof defaultTheme>;
export type VerificationProps = VerificationOptions & {
  onClose: () => void;
  canClose?: boolean;
  theme?: VerificationTheme;
  brand?: string;
  logo?: ReactNode;
  title?: string;
  description?: string;
  startLabel?: string;
  showLandmarks?: boolean;
  renderGuide?: (props: GuideProps) => ReactNode;
  renderContent?: (controller: VerificationController, extras: { canClose: boolean; close: () => void }) => ReactNode;
};
export type VerificationModalProps = VerificationProps & {
  visible: boolean;
  presentation?: "formSheet" | "fullScreen" | "pageSheet";
  animationType?: "slide" | "fade" | "none";
};

export function VerificationCamera({ controller: c, mode, showLandmarks=true, style, accent=defaultTheme.accent }: {
  controller: VerificationController; mode: VerificationMode; showLandmarks?: boolean;
  style?: StyleProp<ViewStyle>; accent?: string;
}) {
  const [size,setSize]=useState({width:0,height:0});
  const layout=useCallback((e: LayoutChangeEvent)=>{
    const {width,height}=e.nativeEvent.layout;
    setSize(old=> old.width===width && old.height===height ? old : {width,height});
  },[]);
  if (!c.active) return null;
  return <View onLayout={layout} style={[styles.camera,style]}>
    {mode!=="hand" ? <>
      <FaceCamera active videoOutputRef={c.videoOutputRef} photoOutputRef={mode==="face"&&!c.videoOutputRef?c.photoOutputRef:undefined} facing={c.orientation.facing} mirrorMode={c.orientation.mirrorMode} onObservation={c.onObservation} onError={c.cameraError} style={StyleSheet.absoluteFill}/>
      {showLandmarks && c.present && <View pointerEvents="none" style={[StyleSheet.absoluteFill, c.videoOutputRef && c.orientation.mirrorMode==="on" ? {transform:[{scaleX:-1}]} : null]}>
        {c.detection?.landmarks.map((p,i)=><View key={p.name??i}
          style={[styles.dot,{backgroundColor:accent,left:p.x*size.width-3,top:p.y*size.height-3}]}/>)}
      </View>}
    </> : <>
      <HandCamera active recorderRef={c.handRef} onPose={event=>c.onPose(event,size.width,size.height)} onError={c.cameraError} style={StyleSheet.absoluteFill}/>
      {showLandmarks && c.present && <HandOverlay points={c.points??[]}
        targetFinger={c.challenge ? targetFingerForChallenge(c.challenge)??undefined : undefined}/>}
    </>}
  </View>;
}

export function VerificationScreen(props: VerificationProps) {
  const [picked,setPicked]=useState<string>();
  const [pickerError,setPickerError]=useState("");
  const localProfile=props.mode==="face"&&!props.backend;
  const uri=localProfile ? props.profilePhotoUri??picked : undefined;
  const c=useVerification({...props,profilePhotoUri:uri});
  async function choose(){
    try {
      const selection=await ImagePicker.launchImageLibraryAsync({mediaTypes:["images"],quality:1,allowsMultipleSelection:false});
      if(!selection.canceled && selection.assets[0]) {
        setPicked(selection.assets[0].uri);
        setPickerError("");
      }
    } catch { setPickerError("Could not open your photos. Check your photo permissions."); }
  }
  const theme={...defaultTheme,...props.theme};
  const remote=!!props.backend || props.provider?.kind==="remote";
  const [height,setHeight]=useState(740);
  const compact=height<610;
  const passed=c.result?.status==="SERVER_VERIFIED" || (!remote && c.result?.status==="LOCAL_CHALLENGE_PASSED");
  const canClose=props.canClose!==false || passed;
  const close=()=>{
    if (!canClose) return;
    c.cancel();
    props.onClose();
  };
  if (props.renderContent) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
        <View style={{ flex: 1, overflow: "hidden" }}>
          {props.renderContent(c,{canClose,close})}
        </View>
        <HumanlyAttribution />
      </SafeAreaView>
    );
  }
  const hand=props.mode==="hand";
  const finished=c.phase==="finished";
  const failed=c.phase==="error" || (finished&&!passed);
  const step=(c.challenge?.sequenceIndex??0)+1;
  const pending=c.phase==="pending";
  const movement=c.challenge?.type ?? (hand?"pinch_index":"turn_left");
  const opening = hand && c.active && (!c.present || c.hint === "Show open hand" || c.hint === "Hold steady...");
  const guide=(size:number)=>{
    const config={movement,accent:theme.accent,size,openHand:opening, previewMirrored:hand || c.orientation.previewMirrored};
    return props.renderGuide ? props.renderGuide(config) : <MovementGuide {...config}/>;
  };
  const button=(label:string,action:()=>void)=><Pressable accessibilityRole="button" onPress={action}
    style={({pressed})=>[styles.primary,{backgroundColor:theme.accent,borderRadius:theme.radius,opacity:pressed ? 0.78 : 1}]}>
    <Text style={[styles.buttonText,{color:theme.onAccent}]}>{label}</Text></Pressable>;
  const profile=props.mode==="face";
  const needsPhoto=localProfile&&!uri;
  const title=passed && profile ? "Profile photo matched" : passed ? (remote?"Verification complete":"Check complete") : failed ? "Let's try again"
    : props.title??(hand?"Human verification":profile?"Match your profile photo":"Check face movements");
  const description=passed && profile ? (remote?"Your live captures matched the account photo on the server.":"Your live captures matched the selected photo on this device.")
    : c.result?.status==="REJECTED" ? rejectionMessage(c.result.reason)
    : passed ? (remote?"The server confirmed your check.":"You completed all movements on this device.")
    : failed ? c.hint || (c.result?.status==="EXPIRED"?"This check expired.":"This check could not be verified.")
    : props.description??(profile ? (needsPhoto?"Choose a clear photo of yourself with only one face. Then follow the live camera guide.":remote ? "Follow the guide for video verification." : "Follow the guide for on-device matching.") : hand?"Hold your hand open with your palm facing the camera. Touch your thumb to the highlighted fingertip."
    :"Face the camera in good light. Follow the moving guide and hold each pose until the bar fills.");
  const prompt=c.phase==="submitting"&&profile ? "Hold still" : opening ? "Palm facing the camera" : c.hint===CENTER_HINT ? CENTER_HINT : instructions[movement];
  const hint=opening && !c.present ? "Open your hand and keep all five fingers in view." : c.phase==="submitting"||!c.present||hand ? c.hint
    : c.progress>0 && !movement.startsWith("blink") ? "Hold that position"
    : movement.startsWith("tilt") ? "Keep your nose facing the camera"
    : movement.startsWith("turn") ? "Keep your head level"
    : movement.startsWith("look_") ? "Move your chin, keeping your head straight"
    : movement==="blink_twice" ? c.hint : "Keep your face in view";
  return <SafeAreaView style={{flex:1,backgroundColor:theme.background}} onLayout={e=>setHeight(e.nativeEvent.layout.height)}>
    <View style={[styles.header,{height:compact?48:62}]}>
      {props.logo}
      <Text numberOfLines={1} style={[styles.brand,{color:theme.text}]}>{props.brand ?? "Humanly"}</Text>
      {canClose && <Pressable accessibilityLabel="Close verification" accessibilityRole="button" onPress={close} style={[styles.close,{backgroundColor:theme.surface}]}><Text style={{fontSize:24,color:theme.text}}>×</Text></Pressable>}
    </View>
    {c.active ? <View style={styles.body}>
      <View style={styles.row}>
        <Text style={[styles.small,{color:theme.secondary}]}>Step {step} of {c.total}</Text>
        <Text style={[styles.small,{color:theme.accent}]}>{Math.round(c.progress*100)}%</Text>
      </View>
      <View accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:Math.round(c.progress*100)}} style={styles.trackRow}>
        {Array.from({length:Math.min(c.total,20)},(_,i)=><View key={i} style={[styles.track,{backgroundColor:theme.surface}]}>
          <View style={{height:5,backgroundColor:theme.accent,width:
            `${100*Math.max(0,Math.min(1,(step-1+c.progress)*Math.min(c.total,20)/c.total-i))}%`}}/>
        </View>)}
      </View>
      <VerificationCamera controller={c} mode={props.mode} showLandmarks={props.showLandmarks}
        accent={theme.accent} style={{borderRadius:theme.radius}}/>
      <View style={[styles.card,{backgroundColor:theme.surface,borderRadius:theme.radius,padding:compact?8:14}]}>
        {guide(compact?76:102)}
        <View style={{flex:1,gap:5}}>
          <Text accessibilityLiveRegion="polite" style={[styles.prompt,{color:theme.text,fontSize:compact?17:20}]}>{prompt}</Text>
          <Text style={{color:theme.secondary,fontSize:14,lineHeight:19}}>{hint}</Text>
        </View>
      </View>
    </View> : c.phase==="starting" ? <View style={styles.center}><ActivityIndicator color={theme.accent}/>
      <Text style={{color:theme.secondary}}>{c.hint}</Text></View> :
    <ScrollView contentContainerStyle={styles.intro}>
      <View style={styles.center}>
        <View style={[styles.hero,{backgroundColor:theme.surface,borderRadius:theme.radius}]}>
          {pending ? <ActivityIndicator size="large" color={theme.accent} accessibilityRole="progressbar" accessibilityState={{busy:true}}/> : passed||failed ? <Text style={{color:theme.accent,fontSize:64}}>{passed?"✓":"↻"}</Text> : uri ? <Image source={{uri}} accessibilityLabel="Selected profile photo" style={{height:158,width:158,borderRadius:theme.radius}}/> : guide(142)}
        </View>
        <Text accessibilityRole="header" style={[styles.title,{color:theme.text}]} accessibilityLiveRegion="polite">{pending?"Pending":title}</Text>
        <Text style={[styles.description,{color:theme.secondary}]}>{pending ? (hand?"Your hand movements are being checked. You can relax now.":"Your video is being checked against your profile photo. You can relax now.") : description}</Text>
      </View>
      {localProfile&&!props.profilePhotoUri&&uri&&!passed&&<Pressable onPress={choose} accessibilityRole="button">
        <Text style={[styles.disclosure,{color:theme.accent}]}>Choose another photo</Text></Pressable>}
      {!!pickerError&&<Text style={[styles.disclosure,{color:theme.secondary}]}>{pickerError}</Text>}
      {!pending && !passed && <Text style={[styles.disclosure,{color:theme.secondary}]}>
        {profile && remote && props.verificationRequest ? "Humanly compares a silent video with your profile photo. If you pass, this app receives a face image from the video." : profile && remote ? "Continuing records one silent video and sends it to your verification server for comparison with the account photo." : profile ? "On-device check · No camera images are uploaded." : hand && props.backend ? "Continuing sends one silent video to the server. The ring fills as you hold the requested pinch. Keep your palm facing the camera for each pinch." : remote ? (props.provider ? "Your verification provider will process this check." : "Movement timing is sent to the server. Camera images stay on this device.")
        : "On-device check · No camera images are uploaded."}</Text>}
      {pending ? null : passed ? button("Done",close) : needsPhoto ? button("Choose profile photo",choose) : button(failed?"Try again":props.startLabel??"Continue",c.start)}
    </ScrollView>}
    <HumanlyAttribution />
  </SafeAreaView>;
}

export function VerificationModal({visible,presentation="formSheet",animationType="slide",...props}: VerificationModalProps) {
  if (!visible) return null;
  const sheet=Platform.OS==="android" && presentation!=="fullScreen";
  return <Modal visible animationType={animationType} allowSwipeDismissal={false} onRequestClose={()=>{if(props.canClose!==false) props.onClose();}}
    transparent={sheet} presentationStyle={sheet?"overFullScreen":presentation}>
    <SafeAreaProvider>
      <View style={sheet?styles.backdrop:styles.full}>
        <View style={sheet?[styles.sheet,{borderTopLeftRadius:props.theme?.radius??28,borderTopRightRadius:props.theme?.radius??28}]:styles.full}>
          <VerificationScreen key={props.mode} {...props}/>
        </View>
      </View>
    </SafeAreaProvider>
  </Modal>;
}

const styles=StyleSheet.create({
  full:{flex:1},backdrop:{flex:1,backgroundColor:"rgba(1,7,16,.65)",justifyContent:"flex-end"},
  sheet:{height:"94%",overflow:"hidden"},header:{flexDirection:"row",paddingHorizontal:20,gap:10,alignItems:"center"},
  brand:{flex:1,fontSize:17,fontWeight:"700",letterSpacing:-.4},close:{width:44,height:44,borderRadius:22,alignItems:"center",justifyContent:"center"},
  body:{flex:1,gap:12,paddingHorizontal:18,paddingBottom:14},row:{flexDirection:"row",justifyContent:"space-between"},
  small:{fontSize:14,fontWeight:"600",fontVariant:["tabular-nums"]},trackRow:{flexDirection:"row",gap:5},track:{flex:1,borderRadius:5,overflow:"hidden"},
  camera:{flex:1,overflow:"hidden",backgroundColor:"#030913"},dot:{position:"absolute",height:6,width:6,borderRadius:3,borderWidth:1,borderColor:"#182935"},
  card:{flexDirection:"row",alignItems:"center",gap:12},prompt:{fontWeight:"700",letterSpacing:-.4},
  intro:{flexGrow:1,padding:24,gap:20},center:{flex:1,alignItems:"center",justifyContent:"center",gap:16},
  hero:{width:174,height:174,alignItems:"center",justifyContent:"center",marginBottom:12},
  title:{fontSize:30,lineHeight:36,letterSpacing:-1,fontWeight:"700",textAlign:"center"},
  description:{fontSize:17,lineHeight:25,textAlign:"center",maxWidth:360},disclosure:{textAlign:"center",fontSize:13,lineHeight:19},
  primary:{minHeight:56,alignItems:"center",justifyContent:"center",padding:12},buttonText:{fontSize:17,fontWeight:"700"},
});

function rejectionMessage(reason: string): string {
  const messages: Record<string, string> = {
    PROFILE_MISMATCH: "This photo doesn't match your profile picture. Use a clear, recent selfie.",
    FACE_UNCLEAR: "Your face wasn't clear enough. Retry in bright, even lighting.",
    FACE_LOST: "Face left the frame. Keep your face visible during the check.",
    MULTIPLE_FACES: "More than one face was detected. Make sure only you are in frame.",
    VIDEO_AUDIO: "The video includes audio. Record again with the microphone off.",
    VIDEO_RESOLUTION: "Video resolution exceeds 4K. Try recording at 720p.",
    VIDEO_CODEC: "Unsupported video format. Re-record using a standard codec.",
    VIDEO_TIMING: "Video timing was off. Try again at a steady pace.",
    VIDEO_DECODE: "Video couldn't be decoded. Re-record and upload again.",
    INVALID_VIDEO: "Video file was invalid. Upload a fresh recording.",
    SMILE_MISSED: "Smile wasn't detected. Make sure to smile during the video.",
    BLINK_MISSED: "Blink wasn't detected. Blink naturally during the video.",
    TILT_LEFT_MISSED: "Left tilt wasn't detected. Tilt your head left when prompted.",
    TILT_RIGHT_MISSED: "Right tilt wasn't detected. Tilt your head right when prompted.",
    HAND_GESTURE_MISSED: "Hand gesture wasn't detected. Follow the guide and hold your hand steady.",
    MULTIPLE_HANDS: "More than one hand was detected. Make sure only your hand is in frame.",
  };
  return messages[reason] ?? "Verification failed. Please try again.";
}
