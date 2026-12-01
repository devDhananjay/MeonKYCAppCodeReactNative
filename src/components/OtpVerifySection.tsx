import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Platform, Pressable, Text, View} from 'react-native';
import {startAndroidSmsOtpListener} from '../native/smsOtp';
import {KycTheme} from '../theme/kycTheme';
import {AnyMap, intTryParse} from '../utils/dartHelpers';
import {ElevatedButton} from './MaterialButtons';
import {OtpInputSixBoxes} from './OtpInput';

/** Fallback when API does not specify length (Flutter OtpVerifySection default). */
const DEFAULT_OTP_LENGTH = 6;
function formatMmSs(seconds: number): string {
  const m = Math.trunc(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Resend cooldown driven by API `otpExpiry.time` (seconds).
 */
function useResendCooldown(otpExpiry: AnyMap | null | undefined) {
  const [remaining, setRemaining] = useState(0);
  const [enabled, setEnabled] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearTimer();
    setRemaining(0);
    setEnabled(false);

    const expiry = otpExpiry;
    if (expiry == null) return;
    if (expiry.isExpiryEnabled === false) return;

    const resendSec = intTryParse(expiry.time == null ? '0' : String(expiry.time)) ?? 0;
    if (resendSec <= 0) return;

    setEnabled(true);
    setRemaining(resendSec);
    timerRef.current = setInterval(() => {
      setRemaining(prev => {
        if (prev <= 1) {
          clearTimer();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return clearTimer;
  }, [otpExpiry, clearTimer]);

  return {remaining, enabled};
}

function ResendRow({
  remaining,
  enabled,
  resendLoading,
  onResendOtp,
}: {
  remaining: number;
  enabled: boolean;
  resendLoading: boolean;
  onResendOtp?: (() => void) | null;
}) {
  const canResend = onResendOtp != null && (!enabled || remaining === 0);
  const small = {fontSize: 13, color: KycTheme.textSecondary};
  return (
    <View style={{flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center'}}>
      <Text style={small}>{"Didn't receive it?"}</Text>
      {resendLoading ? (
        <View style={{flexDirection: 'row', alignItems: 'center'}}>
          <View style={{width: 12, height: 12, alignItems: 'center', justifyContent: 'center'}}>
            <ActivityIndicator size="small" color={KycTheme.primary} style={{transform: [{scale: 0.6}]}} />
          </View>
          <View style={{width: 6}} />
          <Text style={small}>Resending...</Text>
        </View>
      ) : remaining > 0 ? (
        <Text style={small}>{`Resend OTP in ${formatMmSs(remaining)}`}</Text>
      ) : canResend ? (
        <Pressable onPress={onResendOtp ?? undefined}>
          <Text
            style={{
              fontSize: 13,
              fontWeight: '600',
              color: KycTheme.primary,
              textDecorationLine: 'underline',
            }}>
            Resend OTP
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

interface OtpVerifySectionProps {
  /** Destination line, e.g. "+91 9291929192" or email — shown inside "OTP sent to" card */
  sentToText: string;
  /** Optional short label above boxes: "Mobile OTP" / "Email OTP" */
  otpFieldLabel?: string | null;
  /** Hint under label, e.g. "6-digit code sent to your mobile number" */
  otpFieldHint?: string | null;
  onEdit?: (() => void) | null;
  onVerify: (otp: string) => void;
  onResendOtp?: (() => void) | null;
  /** OTP config from API: {time, isExpiryEnabled, ...} - only `time` drives resend countdown. */
  otpExpiry?: AnyMap | null;
  verifyLoading?: boolean;
  resendLoading?: boolean;
  otpLength?: number;
  /** Kept for call-site compat; Figma always uses 6 boxes. */
  useSixBoxes?: boolean;
  /** Mobile OTP: Android SMS User Consent + OS sms-otp / oneTimeCode hints. */
  enableSmsAutofill?: boolean;
  /**
   * When true, Continue is not rendered inline — parent shows it in a sticky footer.
   * Still auto-submits on complete / SMS autofill.
   */
  hideContinueButton?: boolean;
  /** Fired whenever OTP digits / canSubmit change (for sticky CTA enablement). */
  onOtpProgress?: ((state: {otp: string; canSubmit: boolean}) => void) | null;
}

/** OTP verify block — Figma Mobile Individual card + six boxes + Continue→ */
export function OtpVerifySection({
  sentToText,
  otpFieldLabel = 'ENTER OTP',
  otpFieldHint,
  onEdit,
  onVerify,
  onResendOtp,
  otpExpiry,
  verifyLoading = false,
  resendLoading = false,
  otpLength = DEFAULT_OTP_LENGTH,
  enableSmsAutofill = false,
  hideContinueButton = false,
  onOtpProgress = null,
}: OtpVerifySectionProps) {
  const [otp, setOtp] = useState('');
  const [autofillCode, setAutofillCode] = useState<string | null>(null);
  const {remaining, enabled} = useResendCooldown(otpExpiry);
  const requiredLength = otpLength > 0 ? otpLength : DEFAULT_OTP_LENGTH;
  const canSubmit = otp.length >= requiredLength;
  const autoSubmittedRef = useRef<string | null>(null);
  const verifyLoadingRef = useRef(verifyLoading);
  verifyLoadingRef.current = verifyLoading;
  const onOtpProgressRef = useRef(onOtpProgress);
  onOtpProgressRef.current = onOtpProgress;

  useEffect(() => {
    onOtpProgressRef.current?.({otp, canSubmit});
  }, [otp, canSubmit]);

  const submitOtp = useCallback(
    (value: string) => {
      if (value.length < requiredLength) return;
      if (verifyLoadingRef.current) return;
      if (autoSubmittedRef.current === value) return;
      autoSubmittedRef.current = value;
      onVerify(value);
    },
    [onVerify, requiredLength],
  );

  useEffect(() => {
    if (!verifyLoading) {
      // Allow retry with a new code after verify finishes (e.g. wrong OTP).
      autoSubmittedRef.current = null;
    }
  }, [verifyLoading]);

  // Android: SMS User Consent → fill boxes + auto-verify.
  useEffect(() => {
    if (!enableSmsAutofill || Platform.OS !== 'android') return;
    return startAndroidSmsOtpListener({
      otpLength: requiredLength,
      onOtp: code => {
        setAutofillCode(code);
        setOtp(code);
        submitOtp(code);
      },
    });
  }, [enableSmsAutofill, requiredLength, submitOtp, otpExpiry]);

  return (
    <View style={{alignSelf: 'stretch'}}>
      {/* Groww-style destination card + 1FC colors */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: 14,
          paddingHorizontal: 16,
          borderRadius: KycTheme.input.borderRadius,
          backgroundColor: KycTheme.input.fill,
        }}>
        <View style={{flex: 1}}>
          <Text style={{fontSize: 12, color: KycTheme.textSecondary, marginBottom: 4}}>OTP sent to</Text>
          <Text style={{fontSize: 16, fontWeight: '600', color: KycTheme.textPrimary}}>{sentToText}</Text>
        </View>
        {onEdit != null ? (
          <Pressable onPress={onEdit} hitSlop={8} style={{paddingLeft: 8}}>
            <Text
              style={{
                fontSize: 14,
                fontWeight: '600',
                color: KycTheme.primary,
                textDecorationLine: 'underline',
                textDecorationStyle: 'dotted',
              }}>
              Change
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View style={{height: 28}} />

      <View style={{flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 14}}>
        <Text
          style={{
            fontSize: 15,
            fontWeight: '700',
            color: KycTheme.textPrimary,
          }}>
          {otpFieldLabel ?? 'Enter OTP'}
        </Text>
        {otpFieldHint != null && otpFieldHint.length > 0 ? (
          <Text style={{flexShrink: 1, marginLeft: 8, fontSize: 12, color: KycTheme.textSecondary, textAlign: 'right'}}>
            {otpFieldHint}
          </Text>
        ) : null}
      </View>

      <OtpInputSixBoxes
        key={`otp-boxes-${requiredLength}`}
        length={requiredLength}
        autofillCode={autofillCode}
        onChanged={v => {
          setOtp(v);
          if (v.length < requiredLength) autoSubmittedRef.current = null;
        }}
        onComplete={v => {
          setOtp(v);
          submitOtp(v);
        }}
      />
      <View style={{height: 16}} />
      <ResendRow remaining={remaining} enabled={enabled} resendLoading={resendLoading} onResendOtp={onResendOtp} />
      {!hideContinueButton ? (
        <>
          <View style={{height: 28}} />
          <ElevatedButton
            fullWidth
            minHeight={KycTheme.button.minHeight}
            borderRadius={KycTheme.button.borderRadius}
            paddingVertical={16}
            paddingHorizontal={20}
            trailingArrow={canSubmit && !verifyLoading}
            arrowColor={KycTheme.brandAccent}
            loading={verifyLoading}
            loadingLabel="Verifying..."
            label="Continue"
            backgroundColor={!canSubmit || verifyLoading ? KycTheme.buttonDisabledPurple : KycTheme.primary}
            disabledBackgroundColor={KycTheme.buttonDisabledPurple}
            onPress={!canSubmit || verifyLoading ? null : () => submitOtp(otp)}
          />
        </>
      ) : null}
    </View>
  );
}

OtpVerifySection.minOtpLength = DEFAULT_OTP_LENGTH;

interface OtpResendControlsProps {
  otpExpiry?: AnyMap | null;
  onResendOtp?: (() => void) | null;
  resendLoading?: boolean;
}

/** Resend OTP link + cooldown (nominee opt-out uses normal form + this bar). */
export function OtpResendControls({otpExpiry, onResendOtp, resendLoading = false}: OtpResendControlsProps) {
  const {remaining, enabled} = useResendCooldown(otpExpiry);
  return <ResendRow remaining={remaining} enabled={enabled} resendLoading={resendLoading} onResendOtp={onResendOtp} />;
}
