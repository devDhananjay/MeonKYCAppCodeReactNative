/**
 * Human titles / subtitles from Figma Mobile Individual
 * (https://www.figma.com/design/CLA5QXdDGbVQAGkD2Tv0vg/1FC?node-id=17-801)
 */
export type FigmaTitle = {title: string; subtitle?: string};

export function figmaTitleForStep(position: string | null | undefined, pageLabel: string | null | undefined): FigmaTitle | null {
  const p = (position ?? '').toLowerCase().trim();
  const l = (pageLabel ?? '').toLowerCase().trim();
  const key = p || l;

  if (key === 'mobile' || (l === 'mobile' && !key.includes('otp'))) {
    return {title: 'Verify Your Mobile Number', subtitle: 'Enter your mobile number'};
  }
  if (key.startsWith('mobile_otp') || key === 'mobile_otp' || l === 'mobile_otp') {
    return {title: 'Enter OTP', subtitle: 'Enter the code sent to your mobile number'};
  }
  if (key === 'email' || key === 'emailid' || key === 'email_id' || (l === 'email' && !key.includes('otp'))) {
    return {title: 'Verify Your Email Address', subtitle: undefined};
  }
  if (key.startsWith('email_otp') || key === 'email_otp' || l === 'email_otp') {
    return {title: 'Enter OTP', subtitle: 'Enter the code sent to your email'};
  }
  if (key === 'segments' || l === 'segments') {
    return {title: 'Confirm details'};
  }
  if (key.includes('pan') && !key.includes('upload')) {
    return {
      title: 'Pan Verification',
      subtitle: 'Your name will be taken as per ITD (Income Tax Department).',
    };
  }
  if (key.includes('kra')) {
    return {title: 'KRA Details', subtitle: 'Please verify your KRA registered details'};
  }
  if (key.includes('personal') || key.includes('profile') || key.includes('occupation')) {
    return {title: 'Personal & Financial Details', subtitle: 'All fields marked with * are mandatory.'};
  }
  if (key.includes('nominee')) {
    return {title: 'Nominee Details', subtitle: 'Would you like to add a nominee?'};
  }
  if (key.includes('bank')) {
    return {title: 'Bank Verification', subtitle: 'Verify your bank account to continue'};
  }
  if (key.includes('upload') || key.includes('sign') || key.includes('document') || key.includes('cheque')) {
    return {title: 'Upload Documents', subtitle: 'Upload the required documents to complete KYC'};
  }
  if (key.includes('digilocker')) {
    return {title: 'Aadhaar Verification', subtitle: 'Continue with DigiLocker to fetch Aadhaar'};
  }
  return null;
}
