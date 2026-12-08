import React from 'react';
import {ActivityIndicator, Pressable, StyleProp, Text, TextStyle, View, ViewStyle} from 'react-native';
import {KycTheme} from '../theme/kycTheme';
import {MaterialIcon} from './MaterialIcon';

/** Material 3 `onSurface` for the app's seeded colour scheme (approximation of ColorScheme.fromSeed). */
const onSurface = '#1D1B20';
const onSurface12 = 'rgba(29,27,32,0.12)';
const onSurface38 = 'rgba(29,27,32,0.38)';

export interface MaterialButtonProps {
  onPress?: (() => void) | null;
  /** Text label (inherits the theme text style: 16 / w600). */
  label?: string;
  /** Overrides merged on top of the default label style (Flutter `Text(style: ...)`). */
  labelStyle?: TextStyle;
  /** Custom content (replaces [label]). Text children must set their own colour. */
  children?: React.ReactNode;
  backgroundColor?: string;
  foregroundColor?: string;
  disabledBackgroundColor?: string;
  disabledForegroundColor?: string;
  paddingVertical?: number;
  paddingHorizontal?: number;
  borderRadius?: number;
  borderColor?: string;
  borderWidth?: number;
  minWidth?: number | string;
  minHeight?: number;
  /** Stretch to parent width (Flutter `SizedBox(width: double.infinity)` / minimumSize.width = infinity). */
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Label left + arrow right on one row (Pressable itself is the row). */
  trailingArrow?: boolean;
  arrowColor?: string;
  loading?: boolean;
  loadingLabel?: string;
}

/**
 * Label left + lime arrow right — Pressable-level row so text & arrow never stack.
 * Prefer ElevatedButton `trailingArrow` when possible; this is for custom Pressables.
 */
export function CtaWithArrow({
  label,
  loading = false,
  loadingLabel = 'Processing...',
  showArrow = true,
  arrowColor = KycTheme.brandAccent,
  labelColor = '#FFFFFF',
  labelSize = 15,
}: {
  label: string;
  loading?: boolean;
  loadingLabel?: string;
  showArrow?: boolean;
  arrowColor?: string;
  labelColor?: string;
  labelSize?: number;
}) {
  if (loading) {
    return (
      <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch'}}>
        <ActivityIndicator size="small" color={labelColor} />
        <View style={{width: 10}} />
        <Text numberOfLines={1} style={{color: labelColor, fontSize: labelSize, fontWeight: '600'}}>
          {loadingLabel}
        </Text>
      </View>
    );
  }
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'nowrap',
        alignItems: 'center',
        alignSelf: 'stretch',
        width: '100%',
      }}>
      <Text
        numberOfLines={1}
        ellipsizeMode="tail"
        style={{
          flexShrink: 1,
          color: labelColor,
          fontSize: labelSize,
          fontWeight: '600',
          includeFontPadding: false,
        }}>
        {label}
      </Text>
      {showArrow ? (
        <>
          <View style={{flexGrow: 1, flexShrink: 1, minWidth: 12}} />
          <MaterialIcon name="arrow_forward" size={20} color={arrowColor} />
        </>
      ) : null}
    </View>
  );
}

/**
 * Flutter `ElevatedButton` with this app's `KycTheme.theme.elevatedButtonTheme`
 * (primary bg, white fg, elevation 0, padding 16x24, radius 12, text 16/600).
 */
export function ElevatedButton({
  onPress,
  label,
  labelStyle,
  children,
  backgroundColor = KycTheme.primary,
  foregroundColor = '#FFFFFF',
  disabledBackgroundColor = onSurface12,
  disabledForegroundColor = onSurface38,
  paddingVertical = 16,
  paddingHorizontal = 20,
  borderRadius = KycTheme.button.borderRadius,
  borderColor,
  borderWidth,
  minWidth,
  minHeight = KycTheme.button.minHeight,
  fullWidth = false,
  style,
  trailingArrow = false,
  arrowColor = KycTheme.brandAccent,
  loading = false,
  loadingLabel = 'Processing...',
}: MaterialButtonProps) {
  const disabled = onPress == null;
  const fg = disabled ? disabledForegroundColor : foregroundColor;
  const useArrowRow = trailingArrow && children == null;

  return (
    <Pressable
      disabled={disabled || loading}
      onPress={() => onPress?.()}
      style={({pressed}) => [
        {
          backgroundColor: disabled ? disabledBackgroundColor : backgroundColor,
          paddingVertical,
          paddingHorizontal,
          borderRadius,
          borderColor,
          borderWidth,
          minWidth: minWidth as any,
          minHeight,
          flexDirection: 'row',
          flexWrap: 'nowrap',
          alignItems: 'center',
          justifyContent: useArrowRow ? 'flex-start' : 'center',
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          width: fullWidth ? '100%' : undefined,
          opacity: pressed && !disabled && !loading ? 0.85 : 1,
        },
        style,
      ]}>
      {children != null ? (
        children
      ) : loading ? (
        <>
          <ActivityIndicator size="small" color={fg} />
          <View style={{width: 10}} />
          <Text numberOfLines={1} style={{fontSize: 15, fontWeight: '600', color: fg, ...labelStyle}}>
            {loadingLabel}
          </Text>
        </>
      ) : useArrowRow ? (
        <>
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            style={{
              flexShrink: 1,
              fontSize: 15,
              fontWeight: '600',
              color: fg,
              includeFontPadding: false,
              ...labelStyle,
            }}>
            {label}
          </Text>
          <View style={{flexGrow: 1, flexShrink: 1, minWidth: 12}} />
          <MaterialIcon name="arrow_forward" size={20} color={disabled ? 'rgba(255,255,255,0.55)' : arrowColor} />
        </>
      ) : (
        <Text style={{fontSize: 16, fontWeight: '600', color: fg, textAlign: 'center', ...labelStyle}}>{label}</Text>
      )}
    </Pressable>
  );
}

/** Flutter `OutlinedButton` with this app's outlinedButtonTheme (primary fg + border, radius 12, 16x24). */
export function OutlinedButton({
  onPress,
  label,
  labelStyle,
  children,
  foregroundColor = KycTheme.primary,
  borderColor,
  paddingVertical = 16,
  paddingHorizontal = 24,
  borderRadius = 12,
  fullWidth = false,
  minHeight = 40,
  style,
}: MaterialButtonProps) {
  const disabled = onPress == null;
  const fg = disabled ? onSurface38 : foregroundColor;
  return (
    <Pressable
      disabled={disabled}
      onPress={() => onPress?.()}
      style={({pressed}) => [
        {
          borderWidth: 1,
          borderColor: disabled ? onSurface12 : borderColor ?? KycTheme.primary,
          paddingVertical,
          paddingHorizontal,
          borderRadius,
          minHeight,
          alignItems: 'center',
          justifyContent: 'center',
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          opacity: pressed && !disabled ? 0.7 : 1,
        },
        style,
      ]}>
      {children != null ? (
        children
      ) : (
        <Text style={{fontSize: 14, fontWeight: '500', color: fg, textAlign: 'center', ...labelStyle}}>{label}</Text>
      )}
    </Pressable>
  );
}

/** Flutter `TextButton` (no background; label in [foregroundColor], default primary). */
export function TextButton({
  onPress,
  label,
  labelStyle,
  children,
  foregroundColor = KycTheme.primary,
  paddingVertical = 0,
  paddingHorizontal = 0,
  style,
}: MaterialButtonProps) {
  const disabled = onPress == null;
  return (
    <Pressable
      disabled={disabled}
      onPress={() => onPress?.()}
      style={({pressed}) => [
        {paddingVertical, paddingHorizontal, opacity: pressed && !disabled ? 0.6 : 1},
        style,
      ]}>
      {children != null ? (
        children
      ) : (
        <Text
          style={{
            fontSize: 14,
            fontWeight: '500',
            color: disabled ? onSurface38 : foregroundColor,
            ...labelStyle,
          }}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

interface KycCheckboxProps {
  value: boolean;
  onChanged?: ((v: boolean) => void) | null;
  size?: number;
  borderColor?: string;
  borderWidth?: number;
  activeColor?: string;
  disabled?: boolean;
}

/**
 * Flutter `Checkbox` with `KycTheme.theme.checkboxTheme`
 * (selected -> primary fill, white check, 4px radius, transparent when unselected).
 */
/** Groww-style rounded checkbox with 1FC primary fill. */
export function KycCheckbox({
  value,
  onChanged,
  size = KycTheme.checkSize,
  borderColor = KycTheme.border,
  borderWidth = 1.5,
  activeColor = KycTheme.primary,
  disabled = false,
}: KycCheckboxProps) {
  const body = (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: KycTheme.radiusCheck,
        borderWidth: value ? 0 : borderWidth,
        borderColor: disabled ? KycTheme.border : borderColor,
        backgroundColor: value ? (disabled ? KycTheme.buttonDisabledPurple : activeColor) : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled && !value ? 0.55 : 1,
      }}>
      {value ? <MaterialIcon name="check" size={Math.max(12, size - 8)} color="#FFFFFF" /> : null}
    </View>
  );
  if (onChanged == null || disabled) return body;
  return (
    <Pressable onPress={() => onChanged(!value)} hitSlop={8}>
      {body}
    </Pressable>
  );
}
