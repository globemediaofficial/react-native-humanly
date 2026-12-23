import React from "react";
import { View, Image, Text } from "react-native";

declare const require: (path: string) => number;

export function HumanlyAttribution() {
  return (
    <View
      accessible
      accessibilityLabel="Provided by Humanly"
      testID="humanly-attribution"
      style={{
        flexShrink: 0,
        minHeight: 42,
        backgroundColor: "#09111F",
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: 7,
      }}
    >
      <Image
        accessible={false}
        source={require("../../humanly.png")}
        style={{ width: 24, height: 24 }}
      />
      <Text style={{ color: "#fff", fontSize: 13, fontWeight: "600" }}>
        Provided by Humanly
      </Text>
    </View>
  );
}

