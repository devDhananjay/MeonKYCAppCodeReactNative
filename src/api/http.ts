/**
 * Thin fetch wrapper that mimics the `http.Response` surface used by the
 * Flutter app (statusCode + body string) so the ported logic stays 1:1.
 */
export interface HttpResponse {
  statusCode: number;
  body: string;
  headers: Record<string, string>;
}

export class TimeoutError extends Error {
  constructor(message = 'Request timed out') {
    super(message);
    this.name = 'TimeoutException';
  }
}

export interface MultipartFileSpec {
  field: string;
  /** Local file path or file:// uri */
  path: string;
  filename?: string;
  contentType?: string;
}

export interface MultipartRequestSpec {
  method: 'POST';
  url: string;
  fields: Record<string, string>;
  files: MultipartFileSpec[];
  headers: Record<string, string>;
}

function headersToRecord(h: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  h.forEach((v, k) => {
    out[k.toLowerCase()] = v;
  });
  // RN / undici: Set-Cookie is often omitted from forEach; recover via getSetCookie().
  const anyH = h as Headers & {getSetCookie?: () => string[]};
  if (typeof anyH.getSetCookie === 'function') {
    const cookies = anyH.getSetCookie();
    if (cookies != null && cookies.length > 0) {
      out['set-cookie'] = cookies.join('\n');
    }
  }
  return out;
}

/** Pull `journey_access_token` from Set-Cookie header text (one or many). */
export function journeyTokenFromSetCookie(setCookieHeader: string | null | undefined): string | null {
  if (setCookieHeader == null || setCookieHeader.length === 0) return null;
  const m = setCookieHeader.match(/journey_access_token=([^;\s]+)/i);
  if (m == null || m[1] == null || m[1].length === 0) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch (_) {
    return m[1];
  }
}

/**
 * Pull Flask `session_id` from Set-Cookie (separate from the JWT).
 * Web KYC requires this cookie on kyc_post; without it the API returns
 * "Looks like your session expired".
 */
export function sessionIdFromSetCookie(setCookieHeader: string | null | undefined): string | null {
  if (setCookieHeader == null || setCookieHeader.length === 0) return null;
  const m = setCookieHeader.match(/(?:^|[,\n\r])\s*session_id=([^;\s]+)/i);
  if (m == null || m[1] == null || m[1].length === 0) {
    // Fallback when header is a single cookie line / joined without leading boundary.
    const m2 = setCookieHeader.match(/session_id=([^;\s]+)/i);
    if (m2 == null || m2[1] == null || m2[1].length === 0) return null;
    try {
      return decodeURIComponent(m2[1]);
    } catch (_) {
      return m2[1];
    }
  }
  try {
    return decodeURIComponent(m[1]);
  } catch (_) {
    return m[1];
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout();
      reject(new TimeoutError(`Future not completed in ${ms}ms`));
    }, ms);
    promise.then(
      v => {
        clearTimeout(timer);
        resolve(v);
      },
      e => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

export async function httpRequest(
  method: 'GET' | 'POST',
  url: string,
  options: {
    headers?: Record<string, string>;
    body?: string | FormData;
    timeoutMs?: number;
  } = {},
): Promise<HttpResponse> {
  const controller = new AbortController();
  const run = async (): Promise<HttpResponse> => {
    const res = await fetch(url, {
      method,
      headers: options.headers,
      body: options.body as any,
      signal: controller.signal,
    });
    const text = await res.text();
    return {
      statusCode: res.status,
      body: text,
      headers: headersToRecord(res.headers),
    };
  };
  if (options.timeoutMs && options.timeoutMs > 0) {
    return withTimeout(run(), options.timeoutMs, () => controller.abort());
  }
  return run();
}

export function httpGet(
  url: string,
  options: {headers?: Record<string, string>; timeoutMs?: number} = {},
): Promise<HttpResponse> {
  return httpRequest('GET', url, options);
}

export function httpPost(
  url: string,
  options: {
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  } = {},
): Promise<HttpResponse> {
  return httpRequest('POST', url, options);
}

export async function sendMultipart(
  spec: MultipartRequestSpec,
  timeoutMs?: number,
): Promise<HttpResponse> {
  const form = new FormData();
  Object.keys(spec.fields).forEach(k => {
    form.append(k, spec.fields[k]);
  });
  spec.files.forEach(f => {
    const uri = f.path.startsWith('file://') || f.path.includes('://') ? f.path : `file://${f.path}`;
    const name = f.filename || f.path.split('/').pop() || 'file';
    form.append(f.field, {
      uri,
      name,
      type: f.contentType || 'application/octet-stream',
    } as any);
  });
  // Do NOT set Content-Type: fetch adds the multipart boundary itself.
  const headers = {...spec.headers};
  Object.keys(headers).forEach(k => {
    if (k.toLowerCase() === 'content-type') delete headers[k];
  });
  return httpRequest('POST', spec.url, {headers, body: form, timeoutMs});
}

/** Dart: Uri.encodeComponent (same unreserved set as JS encodeURIComponent). */
export function encodeComponent(s: string): string {
  return encodeURIComponent(s);
}
