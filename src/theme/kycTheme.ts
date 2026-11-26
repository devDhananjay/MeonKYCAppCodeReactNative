import {ViewStyle} from 'react-native';
import {AppFonts} from './fonts';

/**
 * Design tokens — 1FC Concierge (Figma CLA5QXdDGbVQAGkD2Tv0vg)
 * Primary teal #155653, soft grey inputs, lime CTA arrow #D6DF91.
 * Typography: Poppins (same as Meon-CRM).
 */
export const KycTheme = {
  primary: '#155653',
  primaryDark: '#093C3D',
  primaryLight: '#1A6B67',

  fontRegular: AppFonts.regular,
  fontMedium: AppFonts.medium,
  fontBold: AppFonts.bold,
  fontExtraBold: AppFonts.extraBold,

  headerDarkPurple: '#155653',
  buttonEnabledPurple: '#155653',
  buttonDisabledPurple: '#9BB3B1',

  background: '#FFFFFF',
  surface: '#FFFFFF',
  inputFill: '#F4F4F4',
  textPrimary: '#123F3D',
  textSecondary: '#526C64',
  border: '#E5E7EB',
  linkBlue: '#2563EB',
  success: '#22C55E',
  white: '#FFFFFF',
  black: '#000000',
  red: '#F44336',
  transparent: 'transparent',

  brandName: '1FCTrade',
  brandAccent: '#D6DF91',
  supportPhone: '+91 86557 02390',
  supportPhoneTel: '+918655702390',
  supportEmail: 'support@1fcsecurities.com',
  copyright: '© 2026 1FC Securities Pvt Ltd',

  /** Design frame — Figma 1FC Concierge */
  frameWidth: 390,
  frameHeight: 844,

  /** Groww-like spacing scale (light theme + 1FC colors) — slight breathing room */
  spacingXs: 6,
  spacingSm: 10,
  spacingMd: 14,
  spacingLg: 18,
  spacingXl: 22,
  spacing2xl: 26,
  spacing3xl: 34,
  spacingSection: 32,

  radiusSm: 6,
  radiusMd: 12,
  radiusLg: 14,
  radiusCheck: 5,

  fontSizeCaption: 12,
  fontSizeBody: 14,
  fontSizeBodyLg: 15,
  fontSizeTitleSm: 18,
  fontSizeTitle: 22,
  fontSizeHero: 26,

  checkSize: 22,

  cardShadow: {
    shadowColor: '#000000',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: {width: 0, height: 3},
    elevation: 2,
  } as ViewStyle,
  cardShadowSm: {
    shadowColor: '#000000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: {width: 0, height: 2},
    elevation: 1,
  } as ViewStyle,

  statusBar: {
    barStyle: 'dark-content' as const,
    backgroundColor: '#FFFFFF',
  },

  input: {
    borderRadius: 12,
    borderColor: '#E5E7EB',
    focusedBorderColor: '#155653',
    focusedBorderWidth: 1.5,
    errorBorderColor: '#F44336',
    paddingHorizontal: 16,
    paddingVertical: 14,
    hintColor: '#9CA3AF',
    hintFontSize: 14,
    minHeight: 52,
    fill: '#F4F4F4',
  },

  button: {
    backgroundColor: '#155653',
    color: '#FFFFFF',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 12,
    fontSize: 15,
    fontWeight: '600' as const,
    minHeight: 54,
  },
};

/** Subset of Flutter's Material palette used by the app. */
export const MaterialColors = {
  white: '#FFFFFF',
  black: '#000000',
  transparent: 'transparent',
  red: '#F44336',
  redShade50: '#FFEBEE',
  redShade100: '#FFCDD2',
  redShade200: '#EF9A9A',
  redShade300: '#E57373',
  redShade400: '#EF5350',
  redShade600: '#E53935',
  redShade700: '#D32F2F',
  redShade800: '#C62828',
  redShade900: '#B71C1C',
  orange: '#FF9800',
  orangeShade50: '#FFF3E0',
  orangeShade100: '#FFE0B2',
  orangeShade200: '#FFCC80',
  orangeShade300: '#FFB74D',
  orangeShade700: '#F57C00',
  orangeShade800: '#EF6C00',
  orangeShade900: '#E65100',
  green: '#4CAF50',
  greenShade50: '#E8F5E9',
  greenShade100: '#C8E6C9',
  greenShade600: '#43A047',
  greenShade700: '#388E3C',
  greenShade800: '#2E7D32',
  blue: '#2196F3',
  blueShade50: '#E3F2FD',
  blueShade700: '#1976D2',
  grey: '#9E9E9E',
  greyShade50: '#FAFAFA',
  greyShade100: '#F5F5F5',
  greyShade200: '#EEEEEE',
  greyShade300: '#E0E0E0',
  greyShade400: '#BDBDBD',
  greyShade500: '#9E9E9E',
  greyShade600: '#757575',
  greyShade700: '#616161',
  greyShade800: '#424242',
  greyShade900: '#212121',
  amber: '#FFC107',
  amberShade700: '#FFA000',
  amberShade800: '#FF8F00',
  deepPurple: '#673AB7',
  purple: '#9C27B0',
  black87: 'rgba(0,0,0,0.87)',
  black54: 'rgba(0,0,0,0.54)',
  black45: 'rgba(0,0,0,0.45)',
  black38: 'rgba(0,0,0,0.38)',
  black26: 'rgba(0,0,0,0.26)',
  black12: 'rgba(0,0,0,0.12)',
  white70: 'rgba(255,255,255,0.7)',
};

export function withOpacity(hex: string, opacity: number): string {
  const h = hex.replace('#', '');
  const full =
    h.length === 3
      ? h
          .split('')
          .map(c => c + c)
          .join('')
      : h.substring(h.length - 6);
  const r = parseInt(full.substring(0, 2), 16);
  const g = parseInt(full.substring(2, 4), 16);
  const b = parseInt(full.substring(4, 6), 16);
  return `rgba(${r},${g},${b},${opacity})`;
}
