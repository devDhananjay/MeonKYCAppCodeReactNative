/** Maps raw API / gateway bodies to short, user-friendly copy. */
export function friendlyApiErrorMessage(
  raw?: string | null,
  options: {statusCode?: number | null} = {},
): string {
  const statusCode = options.statusCode ?? null;
  if (raw == null || raw.trim().length === 0) {
    return defaultForStatus(statusCode);
  }

  const text = raw.trim();
  const lower = text.toLowerCase();

  // RN fetch / OkHttp: SSL trust or offline → "TypeError: Network request failed"
  if (
    lower.includes('network request failed') ||
    lower.includes('failed to connect') ||
    lower.includes('unable to resolve host') ||
    lower.includes('connection reset') ||
    lower.includes('sslhandshakeexception') ||
    lower.includes('certpathvalidatorexception')
  ) {
    return 'Unable to reach the server. Check your internet connection and tap Try Again.';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'The request took too long. Please check your connection and try again.';
  }

  if (lower.includes('<!doctype') || lower.includes('<html') || lower.includes('<body')) {
    return defaultForStatus(statusCode);
  }

  if (lower.includes('502') || lower.includes('bad gateway')) {
    return 'Our servers are temporarily unavailable. Please wait a moment and tap Try Again.';
  }
  if (lower.includes('503') || lower.includes('service unavailable')) {
    return 'The service is temporarily busy. Please try again in a little while.';
  }
  if (
    lower.includes('429') ||
    lower.includes('too many requests') ||
    lower.includes('rate limit') ||
    lower.includes('processing your journey')
  ) {
    return 'The service is temporarily busy. Please wait a moment and try again.';
  }
  if (lower.includes('504') || lower.includes('gateway timeout')) {
    return 'The request took too long. Please check your connection and try again.';
  }
  if (lower.includes('internal server error') || statusCode === 500) {
    return 'Something went wrong on our end. Please tap Try Again.';
  }

  // Backend often returns snake_case tokens for OTP — never show "Something went wrong".
  const otpFriendly = otpFriendlyMessage(lower, text);
  if (otpFriendly != null) return otpFriendly;

  if (isMultipleTabsSessionError(text)) {
    return 'This journey was open in another session. Refreshing your latest step — please continue from here.';
  }

  if (isTechnicalBackendToken(lower)) {
    return "We couldn't load this step right now. Please tap Try Again.";
  }

  if (text.length > 280 || (text.startsWith('{') && text.endsWith('}'))) {
    return defaultForStatus(statusCode);
  }

  if (looksLikeUserFacingMessage(text)) {
    return text;
  }

  return defaultForStatus(statusCode);
}

/** Maps invalid_otp / wrong otp tokens to clear copy. */
function otpFriendlyMessage(lower: string, original: string): string | null {
  if (
    lower === 'invalid_otp' ||
    lower === 'wrong_otp' ||
    lower === 'incorrect_otp' ||
    lower === 'otp_invalid' ||
    lower === 'otp_mismatch' ||
    lower === 'invalid otp' ||
    lower === 'wrong otp' ||
    lower === 'incorrect otp'
  ) {
    return 'Invalid OTP. Please try again.';
  }
  if (lower.includes('invalid') && lower.includes('otp')) {
    return original.length <= 80 && original.includes(' ')
      ? original.trim()
      : 'Invalid OTP. Please try again.';
  }
  if (lower.includes('otp') && (lower.includes('expire') || lower.includes('expired'))) {
    return 'OTP expired. Please resend and try again.';
  }
  return null;
}

function isTechnicalBackendToken(lower: string): boolean {
  if (lower.startsWith('from ')) return true;
  if (lower.includes('render_time_diverge')) return true;
  if (lower.includes('traceback')) return true;
  // Allow known OTP tokens through otpFriendlyMessage first; other snake_case stay technical.
  if (/^[a-z][a-z0-9_]*$/.test(lower)) return true;
  return false;
}

function looksLikeUserFacingMessage(text: string): boolean {
  if (text.includes('<') || text.includes('>')) return false;
  if (isTechnicalBackendToken(text.toLowerCase())) return false;
  if (text.length < 8) return false;
  return text.includes(' ') || text.includes('.');
}

function defaultForStatus(statusCode: number | null): string {
  switch (statusCode) {
    case 502:
      return 'Our servers are temporarily unavailable. Please wait a moment and tap Try Again.';
    case 503:
    case 429:
      return 'The service is temporarily busy. Please wait a moment and try again.';
    case 504:
      return 'The request took too long. Please check your connection and try again.';
    case 500:
    case 501:
      return 'Something went wrong on our end. Please tap Try Again.';
    case 401:
    case 403:
      return 'Your session may have expired. Please refresh or sign in again.';
    default:
      return 'Something went wrong. Please check your connection and tap Try Again.';
  }
}

/** Backend rejects get-context when an old journey cookie / parallel session is still active. */
export function isMultipleTabsSessionError(raw?: string | null): boolean {
  if (raw == null || raw.trim().length === 0) return false;
  const lower = raw.toLowerCase();
  return (
    lower.includes('multiple tabs') ||
    lower.includes('multiple tab') ||
    lower.includes('another tab') ||
    lower.includes('other tab') ||
    lower.includes('another browser') ||
    lower.includes('another device') ||
    lower.includes('another session') ||
    lower.includes('session overlap') ||
    lower.includes('overlap detected') ||
    lower.includes('session is already') ||
    lower.includes('session already') ||
    lower.includes('already open') ||
    lower.includes('open elsewhere') ||
    lower.includes('running elsewhere') ||
    lower.includes('completing this journey in another') ||
    (lower.includes('session') &&
      (lower.includes('somewhere else') ||
        lower.includes('kahin') ||
        lower.includes('another place') ||
        lower.includes('other place')))
  );
}

/** Backend get-context / process error when uploaded PDF is still locked. */
export function isPdfDocumentEncryptedError(raw?: string | null): boolean {
  if (raw == null || raw.trim().length === 0) return false;
  const lower = raw.toLowerCase();
  return lower.includes('document closed or encrypted') || lower.includes('closed or encrypted');
}

export const kPdfDocumentEncryptedUserMessage =
  'This PDF is password protected or could not be opened. Please upload again and enter the correct password.';

/** get-context / KRA PAN validation failed — keep user on PAN step to retry. */
export function isInvalidPanContextError(raw?: string | null): boolean {
  if (raw == null || raw.trim().length === 0) return false;
  const lower = raw.toLowerCase();
  return (
    lower.includes('invalid pan') ||
    lower.includes('weberr-999') ||
    lower.includes('getpanstatus') ||
    lower.includes('kra_fetch_failed') ||
    (lower.includes('pan') &&
      (lower.includes('format') || lower.includes('invalid') || lower.includes('not valid')))
  );
}

export function invalidPanUserFacingMessage(raw?: string | null): string {
  if (raw == null || raw.trim().length === 0) {
    return 'Invalid PAN. Please enter a valid PAN and try again.';
  }
  const lower = raw.toLowerCase();
  if (lower.includes('invalid pan') || lower.includes('weberr-999')) {
    const trimmed = raw.trim();
    if (trimmed.length <= 120 && !trimmed.startsWith('{')) {
      return trimmed.includes('Invalid PAN') || trimmed.includes('invalid pan')
        ? lower.includes('format')
          ? 'Invalid PAN format. Please enter a valid PAN.'
          : trimmed
        : 'Invalid PAN format. Please enter a valid PAN.';
    }
    return 'Invalid PAN format. Please enter a valid PAN.';
  }
  return friendlyApiErrorMessage(raw);
}
