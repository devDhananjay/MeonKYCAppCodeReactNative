import React, {useEffect, useState} from 'react';
import {StatusBar, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  FieldLabel,
  GoogleSignInButton,
  InfoCard,
  MobileInputCard,
  OnboardingCta,
  OnboardingFooter,
  OnboardingLogo,
  OnboardingTitle,
  OrDivider,
  ResendRow,
  SixOtpBoxes,
  TermsCheckbox,
} from '../components/onboarding/OnboardingPrimitives';
import {OnboardingLayout as L} from '../theme/onboardingLayout';

const C = L.colors;

type Step = 'mobile' | 'mobile_otp' | 'email' | 'email_otp';

const STEPS: Step[] = ['mobile', 'mobile_otp', 'email', 'email_otp'];

const DEMO_MOBILE = '8655702390';
const DEMO_EMAIL = 'deepak.shah@gmail.com';

function formatInMobile(digits: string): string {
  const d = digits.replace(/\D/g, '').slice(-10);
  if (d.length !== 10) return `+91 ${d}`;
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}

/**
 * Step-wise 1FCTrade onboarding (Figma 1FC Concierge):
 * mobile → mobile OTP → email → email OTP
 */
export function OnboardingFlowPage(_props: {previewAll?: boolean} = {}) {
  return <OnboardingInteractive />;
}

function OnboardingInteractive() {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>('mobile');
  const [mobile, setMobile] = useState(DEMO_MOBILE);
  const [email, setEmail] = useState(DEMO_EMAIL);
  const [editingMobile, setEditingMobile] = useState(false);
  const [terms, setTerms] = useState(true);
  const [otp, setOtp] = useState('');
  const [remaining, setRemaining] = useState(45);

  useEffect(() => {
    if (step !== 'mobile_otp' && step !== 'email_otp') return;
    setOtp('');
    setRemaining(45);
    const t = setInterval(() => setRemaining(r => (r <= 0 ? 0 : r - 1)), 1000);
    return () => clearInterval(t);
  }, [step]);

  const mobileDisplay = formatInMobile(mobile);
  const goNext = () => {
    const i = STEPS.indexOf(step);
    if (i < STEPS.length - 1) setStep(STEPS[i + 1]);
  };
  const goBackTo = (s: Step) => setStep(s);

  let body: React.ReactNode = null;
  let ctaLabel = 'Continue';
  let ctaDisabled = false;
  let onCta: () => void = goNext;

  if (step === 'mobile') {
    ctaDisabled = !(terms && mobile.length === 10);
    body = (
      <>
        <OnboardingTitle line2="Mobile Number" />
        <FieldLabel text="Enter your mobile number" />
        {editingMobile || mobile.length < 10 ? (
          <MobileInputCard
            value={mobile}
            onChangeText={v => {
              setMobile(v);
              if (v.length === 10) setEditingMobile(false);
            }}
          />
        ) : (
          <InfoCard
            label="OTP sent to"
            value={mobileDisplay}
            onChangePress={() => setEditingMobile(true)}
          />
        )}
        <TermsCheckbox checked={terms} onToggle={() => setTerms(t => !t)} />
      </>
    );
  } else if (step === 'mobile_otp') {
    ctaDisabled = otp.length < 6;
    body = (
      <>
        <OnboardingTitle line2="Mobile Number" />
        <FieldLabel text="Enter your mobile number" />
        <InfoCard
          label="OTP sent to"
          value={mobileDisplay}
          onChangePress={() => goBackTo('mobile')}
        />
        <SixOtpBoxes
          value={otp}
          onChange={setOtp}
          length={6}
          fieldLabel="Mobile OTP"
          hint="6-digit code sent to your mobile number"
        />
        <ResendRow remainingSec={remaining} onResend={() => setRemaining(45)} />
      </>
    );
  } else if (step === 'email') {
    ctaLabel = 'Send OTP';
    ctaDisabled = email.length === 0 || !email.includes('@');
    body = (
      <>
        <OnboardingTitle line2="Email Address" />
        <GoogleSignInButton onPress={() => {}} />
        <OrDivider />
        <InfoCard
          label="Enter your Email"
          value={email}
          onChangePress={() => setEmail('')}
          padLeft={L.infoCard.padHEmail}
        />
      </>
    );
  } else {
    ctaDisabled = otp.length < 6;
    onCta = () => {
      setStep('mobile');
      setOtp('');
    };
    body = (
      <>
        <OnboardingTitle line2="Email Address" />
        <GoogleSignInButton onPress={() => {}} />
        <OrDivider />
        <InfoCard
          label="OTP sent to"
          value={email}
          onChangePress={() => goBackTo('email')}
          padLeft={L.infoCard.padHEmail}
        />
        <SixOtpBoxes
          value={otp}
          onChange={setOtp}
          length={6}
          fieldLabel="Email OTP"
          hint="6-digit code"
        />
        <ResendRow remainingSec={remaining} onResend={() => setRemaining(45)} />
      </>
    );
  }

  const logoTop = Math.max(insets.top, 0) + (L.logo.top - 47) + 8;

  return (
    <View style={{flex: 1, backgroundColor: C.white}}>
      <StatusBar barStyle="dark-content" backgroundColor={C.white} />
      <View style={{paddingTop: logoTop, paddingHorizontal: L.padH}}>
        <OnboardingLogo />
      </View>
      <View style={{flex: 1, paddingHorizontal: L.padH, paddingTop: L.title.gapAfterLogo}}>
        {body}
        <View style={{flex: 1}} />
        <View style={{paddingBottom: 12}}>
          <OnboardingCta label={ctaLabel} disabled={ctaDisabled} onPress={onCta} />
        </View>
      </View>
      <View style={{paddingBottom: Math.max(insets.bottom, 0)}}>
        <OnboardingFooter />
      </View>
    </View>
  );
}
