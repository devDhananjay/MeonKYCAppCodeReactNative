import {NativeModules, Platform} from 'react-native';
import {debugPrint} from '../utils/debug';

type PhoneHintNative = {
  requestPhoneNumberHint: () => Promise<string | null>;
  getSimPhoneNumbers: () => Promise<string[] | null>;
};

function nativeModule(): PhoneHintNative | null {
  if (Platform.OS !== 'android') return null;
  return (NativeModules.PhoneHintModule as PhoneHintNative | undefined) ?? null;
}

/** Last 10 Indian mobile digits, or null. */
export function normalizeIndianMobileDigits(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length >= 12) digits = digits.slice(-10);
  if (digits.length > 10) digits = digits.slice(-10);
  if (digits.length !== 10) return null;
  if (!/^[6-9]/.test(digits)) return null;
  return digits;
}

/**
 * Android: open Google Phone Number Hint sheet (SIM / Google account numbers).
 * User taps a suggestion → returns 10-digit mobile. Cancel → null.
 */
export async function requestAndroidPhoneNumberHint(): Promise<string | null> {
  const mod = nativeModule();
  if (mod == null) return null;
  try {
    const raw = await mod.requestPhoneNumberHint();
    const digits = normalizeIndianMobileDigits(raw);
    debugPrint(`[PhoneHint] hint result=${digits ?? 'null'}`);
    return digits;
  } catch (e) {
    debugPrint(`[PhoneHint] request failed: ${e}`);
    return null;
  }
}

/**
 * Android: best-effort SIM line numbers (often empty — carriers hide MSISDN).
 * If exactly one valid number → usable for silent auto-fill.
 */
export async function getAndroidSimPhoneNumbers(): Promise<string[]> {
  const mod = nativeModule();
  if (mod == null) return [];
  try {
    const list = (await mod.getSimPhoneNumbers()) ?? [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of list) {
      const d = normalizeIndianMobileDigits(raw);
      if (d != null && !seen.has(d)) {
        seen.add(d);
        out.push(d);
      }
    }
    debugPrint(`[PhoneHint] sim numbers count=${out.length}`);
    return out;
  } catch (e) {
    debugPrint(`[PhoneHint] getSim failed: ${e}`);
    return [];
  }
}
