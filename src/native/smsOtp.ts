import {NativeEventEmitter, NativeModules, Platform} from 'react-native';
import {debugPrint} from '../utils/debug';

type SmsOtpNative = {
  startListening: (otpLength: number) => Promise<boolean>;
  stopListening: () => Promise<boolean>;
  addListener: (eventName: string) => void;
  removeListeners: (count: number) => void;
};

function nativeModule(): SmsOtpNative | null {
  if (Platform.OS !== 'android') return null;
  return (NativeModules.SmsOtpModule as SmsOtpNative | undefined) ?? null;
}

/** Digits only, preferred length; falls back to 4–8 digit run. */
export function extractOtpDigits(
  raw: string | null | undefined,
  preferredLength: number,
): string | null {
  if (raw == null) return null;
  const text = String(raw);
  const len = preferredLength > 0 ? preferredLength : 6;
  const preferred = new RegExp(`(?<!\\d)\\d{${len}}(?!\\d)`);
  const m = text.match(preferred);
  if (m?.[0]) return m[0];
  const any = text.match(/(?<!\d)\d{4,8}(?!\d)/g) ?? [];
  const exact = any.find(x => x.length === len);
  if (exact) return exact;
  if (any.length === 0) return null;
  return any.reduce((a, b) => (a.length >= b.length ? a : b));
}

/**
 * Android: start SMS User Consent listener. User taps Allow on the system sheet → OTP.
 * Returns unsubscribe. No-op on iOS (use TextInput oneTimeCode instead).
 */
export function startAndroidSmsOtpListener(opts: {
  otpLength: number;
  onOtp: (otp: string) => void;
}): () => void {
  const mod = nativeModule();
  if (mod == null) return () => {};

  let sub: {remove: () => void} | null = null;
  const emitter = new NativeEventEmitter(NativeModules.SmsOtpModule);

  void (async () => {
    try {
      const ok = await mod.startListening(opts.otpLength);
      debugPrint(`[SmsOtp] startListening ok=${ok} len=${opts.otpLength}`);
    } catch (e) {
      debugPrint(`[SmsOtp] startListening failed: ${e}`);
    }
  })();

  sub = emitter.addListener('SmsOtpReceived', (payload: {otp?: string} | null) => {
    const otp = extractOtpDigits(payload?.otp, opts.otpLength);
    debugPrint(`[SmsOtp] received otp=${otp ?? 'null'}`);
    if (otp != null && otp.length > 0) opts.onOtp(otp);
  });

  return () => {
    try {
      sub?.remove();
    } catch (_) {}
    void mod.stopListening().catch(() => {});
  };
}
