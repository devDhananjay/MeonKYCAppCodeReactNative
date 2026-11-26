import {Platform, StyleSheet, TextStyle} from 'react-native';

/**
 * Poppins — same families as Meon-CRM (`assets/fonts/Poppins-*.ttf`).
 * Use named files (not System + fontWeight) so Android weight looks correct.
 */
export const AppFonts = {
  thin: 'Poppins-Thin',
  light: 'Poppins-Light',
  regular: 'Poppins-Regular',
  medium: 'Poppins-Medium',
  bold: 'Poppins-Bold',
  extraBold: 'Poppins-ExtraBold',
  black: 'Poppins-Black',
} as const;

/** Meon-CRM style Textstyles. */
export const Textstyles = StyleSheet.create({
  thin: {fontFamily: AppFonts.thin},
  light: {fontFamily: AppFonts.light},
  normal: {fontFamily: AppFonts.regular},
  regular: {fontFamily: AppFonts.regular},
  medium: {fontFamily: AppFonts.medium},
  bold: {fontFamily: AppFonts.bold},
  extraBold: {fontFamily: AppFonts.extraBold},
  black: {fontFamily: AppFonts.black},
});

function isCustomNonPoppinsFamily(fontFamily: unknown): boolean {
  if (fontFamily == null) return false;
  const f = String(fontFamily);
  if (f.length === 0) return false;
  if (f.startsWith('Poppins')) return false;
  if (f === 'System' || f === 'sans-serif' || f === 'sans-serif-medium' || f === 'normal') return false;
  // Material Icons / other icon fonts — leave alone.
  return true;
}

/** Map RN fontWeight → Poppins family (Meon-CRM pattern). */
export function poppinsFamilyForWeight(fontWeight?: TextStyle['fontWeight'] | string | number): string {
  const w = fontWeight == null ? '400' : String(fontWeight).toLowerCase();
  if (w === '100' || w === '200' || w === 'thin') return AppFonts.thin;
  if (w === '300' || w === 'light') return AppFonts.light;
  if (w === '500' || w === 'medium') return AppFonts.medium;
  if (w === '600' || w === 'semibold' || w === 'semi-bold') return AppFonts.medium;
  if (w === '700' || w === 'bold') return AppFonts.bold;
  if (w === '800' || w === 'extrabold' || w === 'extra-bold') return AppFonts.extraBold;
  if (w === '900' || w === 'black') return AppFonts.black;
  return AppFonts.regular;
}

/**
 * Merge Poppins into a Text/TextInput style.
 * Clears fontWeight on Android so the TTF face is used as-is.
 */
export function withPoppinsStyle(style: TextStyle | TextStyle[] | null | undefined): TextStyle[] {
  const flat = (StyleSheet.flatten(style) || {}) as TextStyle;
  if (isCustomNonPoppinsFamily(flat.fontFamily)) {
    return style == null ? [] : Array.isArray(style) ? style : [style];
  }
  const family = poppinsFamilyForWeight(flat.fontWeight);
  const base: TextStyle = {
    fontFamily: family,
    // Named Poppins files already encode weight; keep iOS from synthetic bolding.
    fontWeight: Platform.OS === 'ios' ? 'normal' : undefined,
  };
  if (style == null) return [base];
  return Array.isArray(style) ? [base, ...style] : [base, style];
}
