/** SSO mobile/email - static for now; replace when host app passes credentials. */
export interface SsoCredentials {
  mobileNumber: string;
  email: string;
}

/** Static SSO credentials (change here or wire from host app later). */
export const kSsoStaticCredentials: SsoCredentials = {
  mobileNumber: '',
  email: '',
};

export function resolveSsoCredentials(): SsoCredentials {
  return {
    mobileNumber: (kSsoStaticCredentials.mobileNumber ?? '').trim(),
    email: (kSsoStaticCredentials.email ?? '').trim(),
  };
}

/** SSO only when both mobile and email are present; otherwise start from mobile OTP. */
export function hasCompleteSsoCredentials(creds?: SsoCredentials | null): boolean {
  const c = creds ?? resolveSsoCredentials();
  const mobile = (c.mobileNumber ?? '').trim();
  const email = (c.email ?? '').trim();
  return mobile.length > 0 && email.length > 0;
}

/** Hide "securely encrypted" footer on host-app onboarding screens. */
export const kHideOnboardingFormFooter = true;
