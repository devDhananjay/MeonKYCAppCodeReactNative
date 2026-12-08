/**
 * Environment configuration for API URLs and default workflow.
 * Port of lib/config/env_config.dart
 */
export const EnvConfig = {
  // Must match the configured KYC host and workflow.
  apiUrlLocal: 'https://live.meon.co.in',
  apiUrl: 'https://live.meon.co.in',
  ssoSecretKey: '',

  /** Default company and workflow (static for now) */
  companyName: 'TRUEWEALTH',
  workflowName: 'individual',

  /**
   * Meon PAN export-data (panapi.meon.co.in) — used when PAN/DOB are not
   * auto-filled on the PAN verification step.
   */
  panApiExportUrl: 'https://panapi.meon.co.in/api/pan/export-data',
  panApiCompany: 'TRUEWEALTH',
  panApiSecretToken: '28JZSLPwHdZaK5YazNgATcFZJ6qsZxb9',
  panApiSource: 'kyc',

  get baseUrl(): string {
    return EnvConfig.apiUrl;
  },
};
