import {AnyMap, intTryParse, toStr, toStrOrNull} from './dartHelpers';

/** Flutter `OtpVerifySection` default — Meon workflows commonly send 6-digit OTPs. */
const DEFAULT_OTP_LENGTH = 6;
const MIN_OTP_LENGTH = 4;
const MAX_OTP_LENGTH = 8;

function clampOtpLength(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_OTP_LENGTH;
  return Math.min(MAX_OTP_LENGTH, Math.max(MIN_OTP_LENGTH, Math.trunc(n)));
}

function fromUnknown(raw: any): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return clampOtpLength(raw);
  const s = toStr(raw).trim();
  if (s.length === 0) return null;
  // e.g. "{4}", "length:4", "maxLength=4"
  const m = s.match(/(\d+)/);
  if (m != null) {
    const n = intTryParse(m[1]);
    if (n != null && n >= MIN_OTP_LENGTH && n <= MAX_OTP_LENGTH) return n;
  }
  const n = intTryParse(s);
  if (n != null && n >= MIN_OTP_LENGTH && n <= MAX_OTP_LENGTH) return n;
  return null;
}

function isPlainMap(v: any): v is AnyMap {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

const DIRECT_KEYS = [
  'otpLength',
  'otp_length',
  'otpDigits',
  'otp_digits',
  'length',
  'maxLength',
  'maxlength',
  'max_length',
  'minLength',
  'minlength',
  'min_length',
  'size',
] as const;

/** Read otpLength (and aliases) from a single map. */
function lengthFromMap(map: AnyMap | null | undefined): number | null {
  if (!isPlainMap(map)) return null;
  for (const key of DIRECT_KEYS) {
    if (key in map) {
      const n = fromUnknown(map[key]);
      if (n != null) return n;
    }
  }

  const validation = map.validation;
  if (isPlainMap(validation)) {
    for (const key of ['otpLength', 'length', 'maxLength', 'maxlength', 'size', 'minLength']) {
      const n = fromUnknown(validation[key]);
      if (n != null) return n;
    }
  } else {
    // Avoid treating validation:"otp" / "mobile" as a length.
    const vs = toStr(validation).trim().toLowerCase();
    if (vs.length > 0 && vs !== 'otp' && !/^[a-z_]+$/.test(vs)) {
      const n = fromUnknown(validation);
      if (n != null) return n;
    }
  }

  const expiry = map.otpExpiry;
  if (isPlainMap(expiry)) {
    for (const key of ['otpLength', 'length', 'size', 'digits']) {
      const n = fromUnknown(expiry[key]);
      if (n != null) return n;
    }
  }

  const hint = toStrOrNull(map.placeholder ?? map.displayName ?? map.label);
  if (hint != null) {
    const m = hint.match(/(\d+)\s*-?\s*digit/i) ?? hint.match(/(\d+)\s*boxes?/i);
    if (m != null) {
      const n = intTryParse(m[1]);
      if (n != null && n >= MIN_OTP_LENGTH && n <= MAX_OTP_LENGTH) return n;
    }
  }

  return null;
}

function fieldsOf(pageOrWorkflow: any): AnyMap[] {
  if (!isPlainMap(pageOrWorkflow)) return [];
  const raw = pageOrWorkflow.fields;
  if (!Array.isArray(raw)) return [];
  return raw.filter(isPlainMap) as AnyMap[];
}

/**
 * STOCKART / Meon often put `otpLength` on the Send-OTP field (e.g. `mobile_number`)
 * rather than on the verify-OTP field (`otp`) returned by get-context.
 */
function lengthFromRelatedFields(
  fields: AnyMap[],
  otpFieldName: string | null,
  pageModuleName: string | null,
): number | null {
  const otpName = (otpFieldName ?? '').trim().toLowerCase();
  const moduleName = (pageModuleName ?? '').trim().toLowerCase();

  for (const f of fields) {
    const n = lengthFromMap(f);
    if (n == null) continue;

    const pointsToOtp =
      toStr(f.otpField ?? f.otp_field).trim().toLowerCase() === moduleName ||
      toStr(f.otpField ?? f.otp_field).trim().toLowerCase() === otpName ||
      f.setOtp === true ||
      f.setOtp === 'true' ||
      toStr(f.validation).toLowerCase() === 'otp' ||
      toStr(f.type).toLowerCase() === 'otp' ||
      toStr(f.name).toLowerCase().includes('otp');

    if (pointsToOtp) return n;
  }

  // Any field on this page that declares otpLength (last resort within list).
  for (const f of fields) {
    const n = fromUnknown(f.otpLength ?? f.otp_length);
    if (n != null) return n;
  }

  return null;
}

/**
 * Resolve OTP input box count from get-context / workflow definitions.
 *
 * Priority:
 * 1. OTP field itself (size / maxLength / otpLength / …)
 * 2. Active page (get-context `context.page`)
 * 3. Sibling / prior workflow fields (e.g. `mobile_number.otpLength` + `otpField: mobile_otp`)
 * 4. Default 6 (Flutter parity)
 */
export function resolveOtpLengthFromField(
  field: AnyMap | null | undefined,
  pageOrExtras?: AnyMap | null | {page?: AnyMap | null; workflowFields?: AnyMap | null},
): number {
  const page =
    pageOrExtras != null && 'page' in (pageOrExtras as object)
      ? ((pageOrExtras as {page?: AnyMap | null}).page ?? null)
      : isPlainMap(pageOrExtras) && Array.isArray((pageOrExtras as AnyMap).fields)
        ? (pageOrExtras as AnyMap)
        : isPlainMap(pageOrExtras) && !('workflowFields' in (pageOrExtras as object))
          ? (pageOrExtras as AnyMap)
          : null;
  const workflowFields =
    pageOrExtras != null && typeof pageOrExtras === 'object' && 'workflowFields' in pageOrExtras
      ? ((pageOrExtras as {workflowFields?: AnyMap | null}).workflowFields ?? null)
      : null;

  const fromField = lengthFromMap(field ?? null);
  if (fromField != null) return fromField;

  const fromPage = lengthFromMap(page);
  if (fromPage != null) return fromPage;

  const otpName = field != null ? toStrOrNull(field.name) : null;
  const moduleName =
    toStrOrNull(page?.moduleName ?? page?.name ?? page?.data?.label) ??
    toStrOrNull(workflowFields?.moduleName ?? workflowFields?.name);

  const fromPageFields = lengthFromRelatedFields(fieldsOf(page), otpName, moduleName);
  if (fromPageFields != null) return fromPageFields;

  const fromWorkflow = lengthFromRelatedFields(fieldsOf(workflowFields), otpName, moduleName);
  if (fromWorkflow != null) return fromWorkflow;

  // Unauth workflow object may still hold the Send-OTP step after get-context advances.
  if (workflowFields != null && !Array.isArray(workflowFields.fields) && isPlainMap(workflowFields)) {
    const nested = lengthFromMap(workflowFields);
    if (nested != null) return nested;
  }

  // Module-aware fallback when API omits length on the verify step.
  const mod = (moduleName ?? '').toLowerCase();
  if (mod.includes('email')) return 4;
  if (mod.includes('mobile')) return 6;

  return DEFAULT_OTP_LENGTH;
}

export const OTP_LENGTH_DEFAULT = DEFAULT_OTP_LENGTH;
