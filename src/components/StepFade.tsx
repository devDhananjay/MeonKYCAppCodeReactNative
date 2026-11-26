import React, {useEffect, useRef} from 'react';
import {Animated, Easing, StyleSheet, ViewStyle} from 'react-native';

interface StepFadeProps {
  /** When this changes, content eases in gently (never blanks the screen). */
  stepKey: string;
  children: React.ReactNode;
  durationMs?: number;
  style?: ViewStyle;
}

/**
 * Soft step transition for in-place KYC screens.
 * Keeps content visible (no full-screen flash / reload feel).
 */
export function StepFade({stepKey, children, durationMs = 220, style}: StepFadeProps) {
  const opacity = useRef(new Animated.Value(1)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const prevKey = useRef(stepKey);

  useEffect(() => {
    if (prevKey.current === stepKey) return;
    prevKey.current = stepKey;

    // Soft settle only — never drop to 0 (that felt like a full reload).
    opacity.setValue(0.92);
    translateY.setValue(6);
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: durationMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: durationMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [stepKey, durationMs, opacity, translateY]);

  return (
    <Animated.View
      style={[
        styles.wrap,
        style,
        {
          opacity,
          transform: [{translateY}],
        },
      ]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'stretch',
  },
});
