import {EnvConfig} from '../config/env';
import {StorageService} from '../services/storageService';
import {debugPrint} from '../utils/debug';
import {ApiClient} from './apiClient';
import {
  HttpResponse,
  MultipartRequestSpec,
  encodeComponent,
  httpGet,
  journeyTokenFromSetCookie,
} from './http';
import {BaseAPI} from './baseApi';

function setCookieHeaderValue(headers: Record<string, string>): string | null {
  const direct = headers['set-cookie'];
  if (direct != null && direct.length > 0) return direct;
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'set-cookie' && v != null && v.length > 0) return v;
  }
  return null;
}

function toBody(dataToSend: any): any {
  if (dataToSend != null && typeof dataToSend === 'object') return dataToSend;
  if (typeof dataToSend === 'string') return JSON.parse(dataToSend);
  return dataToSend;
}

/** A picked local file (what Dart's `File` was in the Flutter app). */
export interface LocalFile {
  path: string;
  name?: string;
  mimeType?: string;
}

function isLocalFile(v: any): v is LocalFile {
  return v != null && typeof v === 'object' && typeof v.path === 'string';
}

function buildFinancialRequest(
  url: string,
  dataToSend: Record<string, any>,
): MultipartRequestSpec {
  const request: MultipartRequestSpec = {
    method: 'POST',
    url,
    fields: {},
    files: [],
    headers: {},
  };
  const financial = dataToSend.financial;
  if (isLocalFile(financial)) {
    request.files.push({
      field: 'financial',
      path: financial.path,
      filename: financial.name,
      contentType: financial.mimeType,
    });
  }
  return request;
}

export const KycAPI = {
  submitKyc(
    urlCompany: string,
    urlWorkflowName: string,
    dataToSend: any,
    headers: Record<string, string>,
    opts: {timeoutMs?: number} = {},
  ): Promise<HttpResponse> {
    // Send OTP must not sit on a hung socket for 30s after SMS already went out.
    return ApiClient.post(`/api/get-user/${urlCompany}/${urlWorkflowName}`, {
      body: toBody(dataToSend),
      headers,
      timeoutMs: opts.timeoutMs ?? 18_000,
      omitCredentials: true,
    });
  },

  /**
   * Web `setOtpAPI` — kept for templates that expose it.
   * Mobile Send OTP / Resend use Flutter paths (`get-user` / `/api/resend-otp`), not this.
   */
  sendOtp(opts: {
    otpFieldValue: string;
    otpFieldName: string;
    uniqueKeys?: Record<string, string>;
  }): Promise<HttpResponse> {
    return ApiClient.post('/api/send-otp', {
      body: {
        otp_field_value: opts.otpFieldValue,
        otp_field_name: opts.otpFieldName,
        uniquekeys: opts.uniqueKeys ?? {[opts.otpFieldName]: opts.otpFieldValue},
      },
      headers: {'Content-Type': 'application/json'},
    });
  },

  /**
   * Flutter Meon-KYC-BP Resend: `POST /api/resend-otp/{position}{page.id}` e.g. mobile_otp2.
   * (Not the web `/resend_otp/{company}/{workflow}/...` route — that 500s on live.)
   */
  resendOtpWeb(
    _company: string,
    _workflowName: string,
    positionWithStep: string,
    payload: Record<string, any> = {},
  ): Promise<HttpResponse> {
    const segment = encodeComponent(positionWithStep);
    return ApiClient.post(`/api/resend-otp/${segment}`, {
      body: payload,
      headers: {'Content-Type': 'application/json; charset=utf-8'},
    });
  },

  /**
   * Clear stored JWT(s). Cookie/session jar is unused — auth is Bearer token only.
   * `clearAllCookies` kept for call-site compat and ignored.
   */
  async clearJourneySession(
    _company?: string,
    _workflowName?: string,
    opts: {keepAuthTokens?: boolean; clearAllCookies?: boolean} = {},
  ): Promise<void> {
    if (!opts.keepAuthTokens) {
      await StorageService.clearAuthTokens();
    }
  },

  /**
   * Bootstrap journey JWT by loading `/{company}/{workflow}` (same as browser first paint),
   * then store `journey_access_token` for Bearer auth. No session cookies.
   */
  async bootstrapJourneyAccessToken(company: string, workflowName: string): Promise<string | null> {
    const origin = EnvConfig.baseUrl.replace(/\/$/, '');
    const path = `/${company}/${workflowName}`;
    const url = `${origin}${path}`;
    debugPrint(`[KycAPI] bootstrapJourney GET ${url}`);
    const res = await httpGet(url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
      timeoutMs: BaseAPI.requestTimeout,
      omitCredentials: true,
    });
    const setCookie = setCookieHeaderValue(res.headers);
    let token = journeyTokenFromSetCookie(setCookie);
    if ((token == null || token.length === 0) && res.body.length > 0) {
      const patterns = [
        /id=["']access_token["']\s+value=["']([^"']+)["']/i,
        /name=["']access_token["']\s+value=["']([^"']+)["']/i,
        /journey_access_token=([^;&\s"']+)/i,
        /"access_token"\s*:\s*"([^"]+)"/i,
      ];
      for (const re of patterns) {
        const m = res.body.match(re);
        if (m != null && m[1] != null && m[1].length > 20) {
          token = m[1];
          break;
        }
      }
    }
    if (token != null && token.length > 0) {
      debugPrint(`[KycAPI] bootstrapJourney tokenLen=${token.length}`);
      await StorageService.setAccessToken(token);
      return token;
    }
    debugPrint(
      `[KycAPI] bootstrapJourney FAILED status=${res.statusCode} headerKeys=${JSON.stringify(
        Object.keys(res.headers),
      )} set-cookie=${setCookie != null ? '(present)' : '(none)'} bodyHead=${res.body.substring(0, 180)}`,
    );
    return null;
  },

  /**
   * Web SaveData('mobile') — this is what actually triggers SMS on STOCKART:
   * `POST /{company}/{workflow}/kyc_post/mobile{step}` with Bearer JWT.
   */
  async submitMobileKycPostWeb(opts: {
    company: string;
    workflowName: string;
    mobileNumber: string;
    pageStepId?: string;
    extraFields?: Record<string, string>;
  }): Promise<HttpResponse> {
    const step = (opts.pageStepId ?? '1').trim() || '1';
    const c = encodeComponent(opts.company);
    const w = encodeComponent(opts.workflowName);
    const path = `/${c}/${w}/kyc_post/mobile${step}`;
    const body: Record<string, string> = {
      mobile_number: opts.mobileNumber,
      customer_name: '',
      select_dependency: '',
      token: '',
      pan_number2: '',
      dob1: '',
      ...(opts.extraFields ?? {}),
    };
    debugPrint(`[KycAPI] web kyc_post ${path} body=${JSON.stringify(body)}`);
    return ApiClient.post(path, {
      body,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Origin: EnvConfig.baseUrl,
        Referer: `${EnvConfig.baseUrl}/${opts.company}/${opts.workflowName}`,
      },
    });
  },

  /**
   * Web `editable_field(fieldname)`:
   * `GET /review_edit_page/{company}/{workflow}/{field}` → then reload/get-context.
   * (Older `/api_review_edit_page/...` kept as fallback.)
   */
  reviewEditPage(
    company: string,
    workflowName: string,
    currentField: string,
  ): Promise<HttpResponse> {
    const c = encodeComponent(company);
    const w = encodeComponent(workflowName);
    const f = encodeComponent(currentField);
    return ApiClient.get(`/review_edit_page/${c}/${w}/${f}`);
  },

  /** Fallback if legacy API route is still wired for some tenants. */
  reviewEditPageApi(
    company: string,
    workflowName: string,
    currentField: string,
  ): Promise<HttpResponse> {
    const c = encodeComponent(company);
    const w = encodeComponent(workflowName);
    const f = encodeComponent(currentField);
    return ApiClient.get(`/api_review_edit_page/${c}/${w}/${f}`);
  },

  submitKycV2(
    urlCompany: string,
    urlWorkflowName: string,
    position: string,
    index: string,
    dataToSend: any,
    headers: Record<string, string>,
  ): Promise<HttpResponse> {
    const body =
      dataToSend != null && typeof dataToSend === 'object'
        ? dataToSend
        : JSON.parse(String(dataToSend));
    return ApiClient.post(
      `/api/kyc-post-v2/${urlCompany}/${urlWorkflowName}/${position}${index}`,
      {body, headers},
    );
  },

  pdfPasswordCheck(
    _urlCompany: string,
    workflowKey: string,
    dataToSend: Record<string, any>,
  ): Promise<HttpResponse> {
    // Match web: /pdfPassCheck/{workflow_Key} (raw key, not double-encoded).
    const url = `${EnvConfig.baseUrl}/pdfPassCheck/${workflowKey}`;
    return ApiClient.postMultipart(async () => buildFinancialRequest(url, dataToSend), {
      skipRefreshOn401: true,
    });
  },

  verifyPdfPassword(
    pdfPassword: string,
    workflowKey: string,
    dataToSend: Record<string, any>,
  ): Promise<HttpResponse> {
    const encodedPassword = encodeComponent(pdfPassword);
    const url = `${EnvConfig.baseUrl}/verifyPdfPassword/${encodedPassword}/${workflowKey}`;
    return ApiClient.postMultipart(async () => buildFinancialRequest(url, dataToSend), {
      skipRefreshOn401: true,
    });
  },

  getUserDetails(): Promise<HttpResponse> {
    return ApiClient.post('/api/user-details', {body: {}});
  },

  positionUpdate(position: string): Promise<HttpResponse> {
    return ApiClient.post('/api/position-update', {body: {position}});
  },

  getStepperWorkflow(company: string, workflowId: string): Promise<HttpResponse> {
    // Admin stepper workflow API (used only for step labels)
    // Backend route (from curl): /kycadmin_getWorkflow/{workflowName}/{workflowId}
    // "company" arg here is actually workflowName (e.g. bp_flow)
    // Short timeout — this must never block the main KYC loader.
    return ApiClient.post(`/kycadmin_getWorkflow/${company}/${workflowId}`, {
      body: {},
      timeoutMs: BaseAPI.stepperTimeout,
    });
  },
};
