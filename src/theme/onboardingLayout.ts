import {KycTheme} from './kycTheme';

/**
 * Pixel layout tokens from Figma 1FC Concierge
 * https://www.figma.com/design/CLA5QXdDGbVQAGkD2Tv0vg/1FC?node-id=17-801
 * Frame: 390×844 — do not "improve"; match reference.
 */
export const OnboardingLayout = {
  frameW: 390,
  frameH: 844,

  padH: 24,

  logo: {top: 78, height: 52, width: 154},

  /** Welcome header block height in Figma */
  headerH: 180,

  /** Content sheet starts overlapping header by 20px */
  sheetOverlap: 20,
  sheetRadius: 32,
  sheetPadTop: 32,

  title: {
    line1Size: 15,
    line1LineHeight: 20,
    line2Size: 22,
    line2LineHeight: 28,
    line2Tracking: -0.4,
    gapAfterLogo: 52,
    introPadBottom: 24,
  },

  fieldLabel: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    color: KycTheme.textSecondary,
    fontWeight: '500' as const,
  },

  infoCard: {
    marginTop: 12,
    height: 64,
    radius: 14,
    fill: '#F4F4F4',
    padH: 14,
    padHEmail: 21,
    padRight: 8,
    padV: 10,
    labelSize: 11,
    labelLineHeight: 15,
    labelColor: KycTheme.textSecondary,
    valueSize: 17,
    valueLineHeight: 22,
    valueTracking: -0.4,
    changeSize: 13,
  },

  terms: {
    marginTop: 10,
    height: 49,
    padTop: 8,
    checkbox: 22,
    checkboxRadius: 6,
    gap: 12,
    fontSize: 12,
    lineHeight: 18,
  },

  googleBtn: {
    height: 44,
    radius: 7,
    marginTop: 0,
    borderColor: '#5D5D5D',
    markW: 183,
    markH: 40,
  },
  orDivider: {marginV: 12, circle: 25, fontSize: 11, color: '#BCBCBC'},

  otp: {
    marginTop: 16,
    boxH: 56,
    gap: 10,
    radius: 10,
    borderWidth: 1.5,
    digitSize: 25,
    digitLineHeight: 32,
    labelSize: 13,
    hintSize: 11,
    headingGap: 14,
  },

  resend: {marginTop: 14, fontSize: 11, lineHeight: 18},

  cta: {
    height: 54,
    radius: 14,
    padH: 24,
    labelSize: 15,
    arrow: 20,
  },

  footer: {
    height: 65,
    padTop: 14,
    padBottom: 13,
    padH: 16,
    gap: 8,
    phoneEmailSize: 11,
    phoneEmailLineHeight: 16,
    copyrightSize: 10,
    copyrightLineHeight: 14,
    copyrightColor: KycTheme.footerMuted,
    dividerColor: KycTheme.footerMuted,
  },

  colors: {
    primary: KycTheme.primary,
    primaryBtn: KycTheme.button.backgroundColor,
    footerBg: KycTheme.primaryDark,
    arrowAccent: KycTheme.brandAccent,
    text: KycTheme.textPrimary,
    textSecondary: KycTheme.textSecondary,
    change: KycTheme.primary,
    card: '#F4F4F4',
    border: '#E5E7EB',
    white: '#FFFFFF',
    pageBg: KycTheme.background,
  },
} as const;
