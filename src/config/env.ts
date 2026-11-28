/**
 * Environment configuration for API URLs and default workflow.
 * Port of lib/config/env_config.dart
 */
export const EnvConfig = {
  // Must match web KYC host (browser: https://live.meon.co.in/onefc/inapp_kyc)
  apiUrlLocal: 'https://live.meon.co.in',
  apiUrl: 'https://live.meon.co.in',
  ssoSecretKey: '',

  /** Default company and workflow (static for now) */
  companyName: 'onefc',
  workflowName: 'inapp_kyc',

  /**
   * Meon PAN export-data (panapi.meon.co.in) — used when PAN/DOB are not
   * auto-filled on the PAN verification step.
   */
  panApiExportUrl: 'https://panapi.meon.co.in/api/pan/export-data',
  panApiCompany: 'Mukul Pratap Singh',
  panApiSecretToken: 'NETETbFVoz8HvGKVE9UrTZvjljPy52Bw',
  panApiSource: 'MeonKYCApp',

  get baseUrl(): string {
    return EnvConfig.apiUrl;
  },
};
