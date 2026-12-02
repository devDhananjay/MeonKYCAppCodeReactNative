import {EnvConfig} from '../config/env';
import {
  accessTokenNeedsRefresh,
  extractAuthTokensFromBody,
  persistAuthTokens,
} from '../services/authSession';
import {StorageService} from '../services/storageService';
import {debugPrint} from '../utils/debug';
import {Fluttertoast} from '../utils/toast';
import {BaseAPI} from './baseApi';
import {HttpResponse, httpPost} from './http';

let isRefreshing = false;
const onRefreshComplete: Array<(ok: boolean) => void> = [];

function waitForRefresh(): Promise<boolean> {
  return new Promise<boolean>(resolve => {
    onRefreshComplete.push(ok => resolve(ok));
  });
}

function finishRefreshWaiters(ok: boolean): void {
  for (const cb of onRefreshComplete) cb(ok);
  onRefreshComplete.length = 0;
}

type RefreshResult = 'ok' | 'rejected' | 'unavailable';

/**
 * Call `/api/user/refresh` with the stored refresh JWT.
 * - ok: new access token stored
 * - rejected: refresh token invalid (401/403)
 * - unavailable: no refresh token, network/5xx, or bad body — keep session
 */
async function refreshToken(): Promise<RefreshResult> {
  const refresh = await StorageService.getRefreshToken();
  if (refresh == null || refresh.length === 0) {
    debugPrint('[ApiInterceptor] No refresh token in storage - cannot refresh');
    return 'unavailable';
  }

  const url = `${EnvConfig.baseUrl}/api/user/refresh`;
  debugPrint(`[ApiInterceptor] Calling refresh API: ${url}`);
  let res: HttpResponse;
  try {
    res = await httpPost(url, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${refresh}`,
      },
      timeoutMs: BaseAPI.requestTimeout,
      omitCredentials: true,
    });
  } catch (e) {
    debugPrint(`[ApiInterceptor] Refresh network error (keeping session): ${e}`);
    return 'unavailable';
  }

  debugPrint(`[ApiInterceptor] Refresh API response: ${res.statusCode}`);
  debugPrint(`[ApiInterceptor] Refresh response body:\n${res.body}`);

  if (res.statusCode === 401 || res.statusCode === 403) {
    debugPrint('[ApiInterceptor] Refresh token rejected by server');
    return 'rejected';
  }
  if (res.statusCode !== 200 && res.statusCode !== 201) {
    debugPrint(`[ApiInterceptor] Refresh failed status=${res.statusCode} (keeping session)`);
    return 'unavailable';
  }

  const pair = extractAuthTokensFromBody(res.body);
  if (pair.accessToken != null && pair.accessToken.length > 0) {
    await persistAuthTokens({
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
    });
    debugPrint('[ApiInterceptor] New access token stored successfully');
    debugPrint(`[ApiInterceptor] access_token FULL: ${pair.accessToken}`);
    return 'ok';
  }
  debugPrint('[ApiInterceptor] Refresh response missing access_token/token');
  return 'unavailable';
}

/**
 * Refresh access JWT when missing/near-expiry.
 * Returns true when an access token is usable afterwards.
 */
export async function ensureFreshAccessToken(opts: {force?: boolean} = {}): Promise<boolean> {
  const access = await StorageService.getAccessToken();
  const refresh = await StorageService.getRefreshToken();
  if (refresh == null || refresh.length === 0) {
    return access != null && access.length > 0;
  }
  if (!opts.force && access != null && !accessTokenNeedsRefresh(access)) {
    return true;
  }
  if (isRefreshing) {
    return waitForRefresh();
  }
  isRefreshing = true;
  try {
    const result = await refreshToken();
    const ok = result === 'ok';
    finishRefreshWaiters(ok);
    if (result === 'rejected') {
      // Refresh JWT itself is dead — only then force re-login.
      debugPrint('[ApiInterceptor] Refresh rejected — clearing tokens');
      await StorageService.clearAll();
      Fluttertoast.showToast({
        msg: 'Session expired. Please sign in again.',
        gravity: 'TOP',
      });
      return false;
    }
    if (ok) return true;
    return access != null && access.length > 0;
  } finally {
    isRefreshing = false;
  }
}

export const ApiInterceptor = {
  ensureFreshAccessToken,

  async request(fn: () => Promise<HttpResponse>): Promise<HttpResponse> {
    try {
      await ensureFreshAccessToken();
    } catch (e) {
      debugPrint(`[ApiInterceptor] proactive refresh skipped: ${e}`);
    }

    let response = await fn();
    debugPrint(`[ApiInterceptor] Response status: ${response.statusCode}`);
    if (response.statusCode === 401 || response.statusCode === 422) {
      debugPrint('[ApiInterceptor] 401/422 - token expired or invalid, attempting refresh');
      if (isRefreshing) {
        debugPrint('[ApiInterceptor] Refresh already in progress - waiting then retrying');
        const ok = await waitForRefresh();
        if (ok) return fn();
        return response;
      }
      isRefreshing = true;
      try {
        const result = await refreshToken();
        finishRefreshWaiters(result === 'ok');
        if (result === 'ok') {
          debugPrint('[ApiInterceptor] Refresh success - retrying original request with new token');
          response = await fn();
          debugPrint(`[ApiInterceptor] Retry response status: ${response.statusCode}`);
        } else if (result === 'rejected') {
          debugPrint('[ApiInterceptor] Refresh rejected - clearing session');
          await StorageService.clearAll();
          Fluttertoast.showToast({
            msg: 'Session expired. Please sign in again.',
            gravity: 'TOP',
          });
        } else {
          debugPrint(
            '[ApiInterceptor] Refresh unavailable — keeping session (no logout on transient fail)',
          );
        }
      } catch (e) {
        debugPrint(`[ApiInterceptor] Refresh exception (keeping session): ${e}`);
        finishRefreshWaiters(false);
      } finally {
        isRefreshing = false;
      }
    }
    return response;
  },
};
