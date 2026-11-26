import {EnvConfig} from '../config/env';
import {debugPrint} from '../utils/debug';
import {isMap} from '../utils/dartHelpers';
import {httpPost} from './http';
import {BaseAPI} from './baseApi';

export interface PanExportData {
  pan: string;
  fullName: string | null;
  fatherName: string | null;
  /** ISO `yyyy-MM-dd` when available. */
  dobIso: string | null;
  raw: Record<string, any>;
}

function pickString(obj: Record<string, any>, keys: string[]): string | null {
  for (const key of keys) {
    const v = obj[key];
    if (v == null) continue;
    const s = String(v).trim();
    if (s.length > 0) return s;
  }
  return null;
}

/** Normalize export-data response into pan / name / DOB fields. */
export function parsePanExportResponse(body: string): PanExportData | null {
  let decoded: any;
  try {
    decoded = JSON.parse(body);
  } catch (_) {
    return null;
  }
  const root = isMap(decoded) ? decoded : null;
  if (root == null) return null;
  const data = isMap(root.data) ? root.data : root;

  const status = pickString(root, ['status', 'Status'])?.toLowerCase() ?? '';
  const successFlag = root.success;
  if (
    status === 'fail' ||
    status === 'failed' ||
    status === 'error' ||
    successFlag === false
  ) {
    return null;
  }

  const pan = pickString(data, ['pan', 'pan_number', 'panNumber', 'PAN']) ?? '';
  const fullName = pickString(data, [
    'full_name',
    'fullName',
    'name',
    'pan_name',
    'registered_name',
  ]);
  const fatherName = pickString(data, ['father_name', 'fatherName', 'father']);
  const dobRaw = pickString(data, [
    'dob',
    'date_of_birth',
    'dateOfBirth',
    'pan_dob',
    'pan_dob_for_match',
  ]);

  let dobIso: string | null = null;
  if (dobRaw != null) {
    if (/^\d{4}-\d{2}-\d{2}/.test(dobRaw)) {
      dobIso = dobRaw.substring(0, 10);
    } else {
      const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(dobRaw);
      if (m != null) {
        const day = m[1].padStart(2, '0');
        const month = m[2].padStart(2, '0');
        const year = m[3];
        dobIso = `${year}-${month}-${day}`;
      }
    }
  }

  if (pan.length === 0 && fullName == null && dobIso == null) return null;
  return {
    pan: pan.toUpperCase(),
    fullName,
    fatherName,
    dobIso,
    raw: data,
  };
}

/**
 * POST https://panapi.meon.co.in/api/pan/export-data
 * Fills PAN identity when DigiLocker / get-context did not prefill PAN+DOB.
 */
export async function fetchPanExportData(pan: string): Promise<PanExportData | null> {
  const panNorm = pan.trim().toUpperCase();
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNorm)) {
    debugPrint(`[PanAPI] Invalid PAN, skip export-data: ${panNorm}`);
    return null;
  }

  const url = EnvConfig.panApiExportUrl;
  const body = {
    pan: panNorm,
    company: EnvConfig.panApiCompany,
    secret_token: EnvConfig.panApiSecretToken,
    source: EnvConfig.panApiSource,
  };

  debugPrint(`[PanAPI] export-data REQUEST pan=${panNorm}`);
  try {
    const res = await httpPost(url, {
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
      timeoutMs: Math.min(BaseAPI.requestTimeout, 20_000),
    });
    debugPrint(`[PanAPI] export-data status=${res.statusCode}`);
    if (res.statusCode < 200 || res.statusCode >= 300) {
      debugPrint(
        `[PanAPI] export-data failed body=${res.body.length > 400 ? res.body.substring(0, 400) + '...' : res.body}`,
      );
      return null;
    }
    const parsed = parsePanExportResponse(res.body);
    if (parsed == null) {
      debugPrint('[PanAPI] export-data: could not parse useful fields');
      return null;
    }
    debugPrint(
      `[PanAPI] export-data OK pan=${parsed.pan} name=${parsed.fullName ?? ''} dob=${parsed.dobIso ?? ''}`,
    );
    return parsed;
  } catch (e) {
    debugPrint(`[PanAPI] export-data exception: ${e}`);
    return null;
  }
}
