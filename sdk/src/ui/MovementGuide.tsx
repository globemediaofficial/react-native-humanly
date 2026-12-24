import React, { memo, useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";
import type { ChallengeType } from "../core/types";

export const instructions: Record<ChallengeType,string> = {
  turn_left: "Look to your left", turn_right: "Look to your right",
  tilt_left: "Left ear toward left shoulder", tilt_right: "Right ear toward right shoulder",
  look_up: "Lift your chin", look_down: "Lower your chin", smile: "Give a smile",
  blink: "Blink once", blink_twice: "Blink twice", open_mouth: "Open your mouth",
  pinch_index: "Pinch your index finger", pinch_middle: "Pinch your middle finger",
  pinch_ring: "Pinch your ring finger", pinch_little: "Pinch your little finger",
};
export type GuideProps = { movement: ChallengeType; accent?: string; size?: number; previewMirrored?: boolean; openHand?: boolean; reduceMotion?: boolean };
const ink = "#122137";
const porcelain = "#EDF6FF";
const fingers = ["pinch_index", "pinch_middle", "pinch_ring", "pinch_little"];

export const MovementGuide = memo(function MovementGuide({ movement, accent = "#78EDD1", size = 104, previewMirrored = true, openHand = false, reduceMotion }: GuideProps) {
  const [time] = useState(() => new Animated.Value(0));
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(v => { if (mounted) setReduced(v); });
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => { mounted = false; sub.remove(); };
  }, []);
  useEffect(() => {
    time.stopAnimation();
    if (openHand) { time.setValue(0); return; }
    if (reduceMotion ?? reduced) { time.setValue(0.4); return; }
    time.setValue(0);
    const loop = Animated.loop(Animated.timing(time, {
      toValue: 1, duration: 2500, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [time, movement, reduced, reduceMotion, openHand]);
  const phase = time.interpolate({ inputRange: [0,.1,.36,.62,.89,1], outputRange: [0,0,1,1,0,0] });
  const shift = (v: number) => Animated.multiply(phase,v);
  const side = movement.endsWith("left") ? -1 : 1;
  const tilt = movement.startsWith("tilt") ? side : 0;
  const turn = movement.startsWith("turn") ? side : 0;
  const nod = movement === "look_up" ? -1 : movement === "look_down" ? 1 : 0;
  const target = fingers.indexOf(movement);
  const blink = movement.startsWith("blink");
  const eyes = time.interpolate({inputRange:[0,.31,.39,.43,.50,.57,.65,.69,.76,1],
    outputRange:movement === "blink_twice" ? [1,1,.12,.12,1,1,.12,.12,1,1] : [1,1,.12,.12,1,1,1,1,1,1]});
  const arrow = tilt ? (side < 0 ? "↶" : "↷") : turn ? (side < 0 ? "←" : "→") : nod ? (nod < 0 ? "↑" : "↓") : "";
  return <View accessible accessibilityLabel={openHand ? "Show your open hand with your palm facing the camera" : instructions[movement]} style={{ width:size,height:size,alignItems:"center",justifyContent:"center" }}>
    <View style={{width:112,height:112,transform:[{scale:size/112},{scaleX:target >= 0 || previewMirrored ? 1 : -1}]}}>
      <View style={[s.halo,{borderColor:accent}]} />
      {target < 0 ? <>
        <View style={[s.shoulders,{backgroundColor:accent}]} />
        <View style={s.neck} />
        <Animated.View style={[s.head,{transform:[
          {translateY:shift(nod*5)},
          {rotate:phase.interpolate({inputRange:[0,1],outputRange:["0deg",String(tilt*24)+"deg"]})},
        ]}]}>
          {[-1,1].map(sign=><View key={sign} style={[s.ear,{left:sign<0?-4:49}]}/>)}
          <View style={s.face}>
            <Animated.View style={[StyleSheet.absoluteFill,{transform:[{translateX:shift(turn*13)},{translateY:shift(nod*10)}]}]}>
              {[13,35].map(x=><Animated.View key={x} style={[s.eye,{left:x,transform:[
                {scaleY:blink?eyes:movement==="smile"?phase.interpolate({inputRange:[0,1],outputRange:[1,.54]}):1},
              ]}]}/>)}
              <Animated.View style={[s.nose,{transform:[{translateX:shift(turn*4)}]}]}/>
              <Animated.View style={[s.mouth,{transform:[
                {scaleX:movement==="smile"?phase.interpolate({inputRange:[0,1],outputRange:[1,1.6]}):1},
                {scaleY:movement==="smile"?phase.interpolate({inputRange:[0,1],outputRange:[.35,1.45]}):.38},
              ]}]}/>
              {movement==="open_mouth" && <Animated.View style={[s.open,{opacity:phase}]}/>}
            </Animated.View>
          </View>
        </Animated.View>
        {!!arrow && <Animated.Text style={[s.arrow,{color:accent,left:side<0?0:83,opacity:phase.interpolate({inputRange:[0,1],outputRange:[.5,1]})}]}>{arrow}</Animated.Text>}
      </> : <>
        <View style={s.palm}/>
        <View style={[s.wrist,{backgroundColor:accent}]}/>
        {[29,18,23,36].map((y,i)=>{
          const chosen = target===i;
          const x=31+14*i;
          return <Animated.View key={i} style={[s.digit,{left:x,top:y,height:71-y,
            backgroundColor:chosen?accent:porcelain,
            transform:[{translateY:shift(chosen?(52-y)/2:0)},{scaleY:chosen?phase.interpolate({inputRange:[0,1],outputRange:[1,19/(71-y)]}):1}]}]}>
            {chosen && <View style={s.tip}/>}
          </Animated.View>;
        })}
        <Animated.View style={[s.thumb,{backgroundColor:accent,transform:[
          {translateX:shift(10+target*7)},{translateY:shift(2)},
          {rotate:phase.interpolate({inputRange:[0,1],outputRange:["-40deg",String(10+target*14)+"deg"]})},
          {scaleY:phase.interpolate({inputRange:[0,1],outputRange:[1,1+target*.12]})},
        ]}]}><View style={s.tip}/></Animated.View>
        <Animated.View style={[s.contact,{left:27+14*target,borderColor:accent,opacity:phase.interpolate({inputRange:[0,.9,1],outputRange:[0,0,1]})}]}/>
      </>}
    </View>
  </View>;
});

const s=StyleSheet.create({
  halo:{position:"absolute",inset:2,borderRadius:55,borderWidth:1,opacity:.23},
  shoulders:{position:"absolute",left:19,top:80,width:74,height:22,borderTopLeftRadius:36,borderTopRightRadius:36,borderBottomLeftRadius:10,borderBottomRightRadius:10},
  neck:{position:"absolute",left:46,top:65,width:20,height:23,backgroundColor:"#B9CBDE",borderRadius:8},
  head:{position:"absolute",left:29,top:15,width:54,height:65,transformOrigin:"50% 91%"},
  ear:{position:"absolute",top:29,height:15,width:10,borderRadius:6,backgroundColor:"#B9CBDE"},
  face:{flex:1,backgroundColor:porcelain,borderRadius:27,overflow:"hidden",borderTopWidth:7,borderTopColor:"#92A6C6"},
  eye:{position:"absolute",top:16,width:6,height:9,borderRadius:4,backgroundColor:ink},
  nose:{position:"absolute",left:24,top:26,width:7,height:8,borderBottomWidth:2,borderRightWidth:2,borderColor:"#7C94AE",borderRadius:3},
  mouth:{position:"absolute",left:19,top:38,width:16,height:8,borderBottomWidth:3,borderColor:ink,borderBottomLeftRadius:9,borderBottomRightRadius:9},
  open:{position:"absolute",left:21,top:37,width:12,height:14,borderRadius:7,backgroundColor:ink},
  arrow:{position:"absolute",top:12,fontSize:27,fontWeight:"700"},
  palm:{position:"absolute",left:31,top:55,width:54,height:40,borderRadius:17,backgroundColor:porcelain},
  wrist:{position:"absolute",left:40,top:90,width:35,height:12,borderRadius:5},
  digit:{position:"absolute",width:12,borderRadius:7,alignItems:"center"},
  thumb:{position:"absolute",left:19,top:45,width:15,height:44,borderRadius:10,alignItems:"center"},
  tip:{marginTop:4,width:6,height:6,borderRadius:4,backgroundColor:ink},
  contact:{position:"absolute",top:47,width:21,height:21,borderRadius:12,borderWidth:2},
});
