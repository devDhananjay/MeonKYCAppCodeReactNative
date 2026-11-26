/**
 * Global Poppins — same font files / family names as Meon-CRM.
 * Import once from `index.js` before the app mounts.
 */
import React from 'react';
import {Platform, StyleSheet, Text, TextInput} from 'react-native';
import {poppinsFamilyForWeight} from './fonts';

function isCustomNonPoppinsFamily(fontFamily: unknown): boolean {
  if (fontFamily == null) return false;
  const f = String(fontFamily);
  if (f.length === 0) return false;
  if (f.startsWith('Poppins')) return false;
  if (f === 'System' || f === 'sans-serif' || f === 'sans-serif-medium' || f === 'normal') {
    return false;
  }
  return true;
}

function enhanceProps(props: Record<string, any> | null | undefined) {
  const p = props ?? {};
  const flat = StyleSheet.flatten(p.style) || {};
  if (isCustomNonPoppinsFamily(flat.fontFamily)) return p;
  const family = poppinsFamilyForWeight(flat.fontWeight);
  return {
    ...p,
    allowFontScaling: p.allowFontScaling ?? true,
    style: [
      {
        fontFamily: family,
        // Named TTF already encodes weight — avoid synthetic bold on iOS/Android.
        fontWeight: Platform.OS === 'android' ? undefined : 'normal',
      },
      p.style,
    ],
  };
}

const prevCreateElement = React.createElement;
(React as any).createElement = function poppinsCreateElement(
  type: any,
  props: any,
  ...children: any[]
) {
  if (type === Text || type === TextInput) {
    return prevCreateElement(type, enhanceProps(props), ...children);
  }
  return prevCreateElement(type, props, ...children);
};
