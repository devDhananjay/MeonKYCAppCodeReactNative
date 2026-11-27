/**
 * Environment configuration for API URLs and default workflow.
 * Port of lib/config/env_config.dart
 */
export const EnvConfig = {
  // Infinn KYC host (browser: https://kyc.infinn.in/hkkr/inapp_kyc)
  apiUrlLocal: 'https://kyc.infinn.in',
  apiUrl: 'https://kyc.infinn.in',
  ssoSecretKey: '',

  /** Default company and workflow (static for now) */
  companyName: 'hkkr',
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
