import {base64ToBytes, utf8Decode} from '../utils/base64';
import {debugPrint} from '../utils/debug';
import {StorageService} from './storageService';

export type AuthTokenPair = {
  accessToken: string | null;
  refreshToken: string | null;
};

const ACCESS_KEYS = ['access_token', 'accessToken', 'token', 'journey_access_token'];
const REFRESH_KEYS = ['refresh_token', 'refreshToken', 'refresh'];

function isPlainMap(v: unknown): v is Record<string, any> {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

function readString(map: Record<string, any>, keys: string[]): string | null {
  for (const k of keys) {
    const v = map[k];
    if (typeof v === 'string' && v.trim().length > 0) return v.trim();
  }
  return null;
}

function findStringDeep(node: unknown, keys: string[], depth = 0): string | null {
  if (depth > 6 || node == null) return null;
  if (isPlainMap(node)) {
    const direct = readString(node, keys);
    if (direct != null) return direct;
    for (const v of Object.values(node)) {
      const found = findStringDeep(v, keys, depth + 1);
      if (found != null) return found;
    }
    return null;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findStringDeep(item, keys, depth + 1);
      if (found != null) return found;
    }
  }
  return null;
}

/** Pull access + refresh from any KYC/SSO/login JSON shape (nested OK). */
export function extractAuthTokensFromBody(body: unknown): AuthTokenPair {
  if (body == null) return {accessToken: null, refreshToken: null};
  let root: unknown = body;
  if (typeof body === 'string') {
    try {
      root = JSON.parse(body);
    } catch (_) {
      return {accessToken: null, refreshToken: null};
    }
  }
  return {
    accessToken: findStringDeep(root, ACCESS_KEYS),
    refreshToken: findStringDeep(root, REFRESH_KEYS),
  };
}

export async function persistAuthTokens(opts: {
  accessToken?: string | null;
  refreshToken?: string | null;
}): Promise<void> {
  const access = opts.accessToken?.trim() ?? '';
  const refresh = opts.refreshToken?.trim() ?? '';
  if (access.length > 0) {
    await StorageService.setAccessToken(access);
  }
  if (refresh.length > 0) {
    await StorageService.setRefreshToken(refresh);
  }
}

export async function persistAuthTokensFromBody(body: unknown): Promise<AuthTokenPair> {
  const pair = extractAuthTokensFromBody(body);
  await persistAuthTokens(pair);
  if (pair.accessToken != null || pair.refreshToken != null) {
    debugPrint(
      `[AuthSession] persisted access=${pair.accessToken != null} refresh=${pair.refreshToken != null}`,
    );
    if (pair.accessToken != null && pair.accessToken.length > 0) {
      debugPrint(`[AuthSession] access_token FULL: ${pair.accessToken}`);
    }
    if (pair.accessToken != null && pair.refreshToken == null) {
      debugPrint(
        '[AuthSession] WARNING: access_token without refresh_token — expiry may require re-login until refresh is issued',
      );
    }
  }
  return pair;
}

function jwtPayloadMap(token: string): Record<string, any> | null {
  const firstDot = token.indexOf('.');
  const secondDot = token.indexOf('.', firstDot + 1);
  if (firstDot <= 0 || secondDot <= firstDot) return null;
  const segment = token.substring(firstDot + 1, secondDot);
  const pad = (4 - (segment.length % 4)) % 4;
  const padded = segment + '='.repeat(pad);
  try {
    const std = padded.replace(/-/g, '+').replace(/_/g, '/');
    const jsonStr = utf8Decode(base64ToBytes(std));
    const decoded = JSON.parse(jsonStr);
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
      return decoded as Record<string, any>;
    }
    return null;
  } catch (_) {
    return null;
  }
}

/** JWT `exp` in epoch seconds, or null if missing/malformed. */
export function accessTokenExpiresAtSec(token: string | null | undefined): number | null {
  if (token == null || token.length === 0) return null;
  const exp = jwtPayloadMap(token)?.exp;
  if (typeof exp === 'number' && Number.isFinite(exp)) return exp;
  if (typeof exp === 'string' && exp.trim().length > 0) {
    const n = Number(exp);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** True when access JWT is missing exp or expires within [skewSec]. */
export function accessTokenNeedsRefresh(
  token: string | null | undefined,
  skewSec = 90,
): boolean {
  if (token == null || token.length === 0) return true;
  const exp = accessTokenExpiresAtSec(token);
  if (exp == null) return false;
  const now = Math.floor(Date.now() / 1000);
  return exp <= now + skewSec;
}
