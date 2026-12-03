import React, {useRef, useState} from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, {Path, Rect} from 'react-native-svg';
import {KycTheme} from '../../theme/kycTheme';
import {OnboardingLayout as L} from '../../theme/onboardingLayout';
import {AppAssets} from '../../utils/assets';
import {ElevatedButton} from '../MaterialButtons';
import {TermsConditionsPopover} from '../TermsConditionsPopover';

const C = L.colors;

/** Figma Accepted checkbox 22×22 rx6 */
function AcceptedCheck({size = L.terms.checkbox}: {size?: number}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 22 22" fill="none">
      <Rect width="22" height="22" rx="6" fill={C.primary} />
      <Path
        d="M17 6.5L8.75 15.5L5 11.4091"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function OnboardingLogo() {
  return (
    <Image
      source={AppAssets.brandLogo}
      style={{height: L.logo.height, width: L.logo.width}}
      resizeMode="contain"
      accessibilityLabel={KycTheme.brandName}
    />
  );
}

/** Two-line title: "Verify Your" + bold second line */
export function OnboardingTitle({
  line1 = 'Verify Your',
  line2,
}: {
  line1?: string;
  line2: string;
}) {
  return (
    <View style={{paddingBottom: L.title.introPadBottom}}>
      <Text
        style={{
          fontSize: L.title.line1Size,
          fontWeight: '500',
          color: C.text,
          lineHeight: L.title.line1LineHeight,
        }}>
        {line1}
      </Text>
      <Text
        style={{
          fontSize: L.title.line2Size,
          fontWeight: '600',
          color: C.text,
          lineHeight: L.title.line2LineHeight,
          letterSpacing: L.title.line2Tracking,
        }}>
        {line2}
      </Text>
    </View>
  );
}

export function FieldLabel({text}: {text: string}) {
  return (
    <Text
      style={{
        marginTop: L.fieldLabel.marginTop,
        fontSize: L.fieldLabel.fontSize,
        lineHeight: L.fieldLabel.lineHeight,
        color: L.fieldLabel.color,
        fontWeight: L.fieldLabel.fontWeight,
      }}>
      {text}
    </Text>
  );
}

/** Soft grey destination card: label + value + Change */
export function InfoCard({
  label,
  value,
  onChangePress,
  changeLabel = 'Change',
  padLeft,
}: {
  label: string;
  value: string;
  onChangePress?: (() => void) | null;
  changeLabel?: string;
  padLeft?: number;
}) {
  return (
    <View
      style={{
        marginTop: L.infoCard.marginTop,
        minHeight: L.infoCard.height,
        backgroundColor: L.infoCard.fill,
        borderRadius: L.infoCard.radius,
        paddingLeft: padLeft ?? L.infoCard.padH,
        paddingRight: L.infoCard.padRight,
        paddingVertical: L.infoCard.padV,
        flexDirection: 'row',
        alignItems: 'center',
      }}>
      <View style={{flex: 1, justifyContent: 'center', gap: 4}}>
        <Text
          style={{
            fontSize: L.infoCard.labelSize,
            lineHeight: L.infoCard.labelLineHeight,
            color: L.infoCard.labelColor,
            fontWeight: '400',
          }}>
          {label}
        </Text>
        <Text
          style={{
            fontSize: L.infoCard.valueSize,
            lineHeight: L.infoCard.valueLineHeight,
            letterSpacing: L.infoCard.valueTracking,
            fontWeight: '600',
            color: C.text,
          }}
          numberOfLines={1}>
          {value}
        </Text>
      </View>
      {onChangePress != null ? (
        <Pressable
          onPress={onChangePress}
          hitSlop={8}
          style={{
            height: 44,
            paddingHorizontal: 10,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Text
            style={{
              fontSize: L.infoCard.changeSize,
              fontWeight: '600',
              color: C.change,
              textDecorationLine: 'underline',
            }}>
            {changeLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function MobileInputCard({
  value,
  onChangeText,
  placeholder = 'Enter mobile number',
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={{
        marginTop: L.infoCard.marginTop,
        height: L.infoCard.height,
        backgroundColor: L.infoCard.fill,
        borderRadius: L.infoCard.radius,
        borderWidth: focused ? 1.5 : 0,
        borderColor: C.primary,
        paddingHorizontal: L.infoCard.padH,
        flexDirection: 'row',
        alignItems: 'center',
      }}>
      <Text
        style={{
          fontSize: L.infoCard.valueSize,
          fontWeight: '600',
          color: C.text,
          marginRight: 10,
          letterSpacing: L.infoCard.valueTracking,
        }}>
        +91
      </Text>
      <TextInput
        value={value}
        onChangeText={t => onChangeText(t.replace(/\D/g, '').slice(0, 10))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        placeholderTextColor="#9CA3AF"
        keyboardType="number-pad"
        maxLength={10}
        style={{
          flex: 1,
          fontSize: L.infoCard.valueSize,
          fontWeight: '600',
          color: C.text,
          paddingVertical: 0,
          letterSpacing: L.infoCard.valueTracking,
        }}
      />
    </View>
  );
}

export function TermsCheckbox({
  checked,
  onToggle,
  onOpenTerms,
}: {
  checked: boolean;
  onToggle: () => void;
  onOpenTerms?: (anchorY?: number) => void;
}) {
  const linkRef = useRef<View>(null);
  const [popoverVisible, setPopoverVisible] = useState(false);
  const [anchorY, setAnchorY] = useState<number | null>(null);

  const openTerms = () => {
    const show = (nextY?: number) => {
      if (onOpenTerms != null) {
        onOpenTerms(nextY);
        return;
      }
      setAnchorY(nextY ?? null);
      setPopoverVisible(true);
    };
    const node = linkRef.current;
    if (node?.measureInWindow != null) {
      node.measureInWindow((_x, y, _w, height) => show(y + height));
    } else {
      show();
    }
  };

  return (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          marginTop: L.terms.marginTop,
          minHeight: L.terms.height,
          paddingTop: L.terms.padTop,
          gap: L.terms.gap,
        }}>
        <Pressable onPress={onToggle} hitSlop={8}>
          {checked ? (
            <AcceptedCheck />
          ) : (
            <View
              style={{
                width: L.terms.checkbox,
                height: L.terms.checkbox,
                borderRadius: L.terms.checkboxRadius,
                borderWidth: 1.5,
                borderColor: C.border,
                backgroundColor: 'transparent',
              }}
            />
          )}
        </Pressable>
        <View
          ref={linkRef}
          collapsable={false}
          style={{flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}>
          <Pressable onPress={onToggle}>
            <Text style={{fontSize: L.terms.fontSize, color: C.text, lineHeight: L.terms.lineHeight}}>
              Please accept the{' '}
            </Text>
          </Pressable>
          <Pressable onPress={openTerms}>
            <Text
              style={{
                fontSize: L.terms.fontSize,
                lineHeight: L.terms.lineHeight,
                color: C.primary,
                fontWeight: '600',
                textDecorationLine: 'underline',
              }}>
              Terms & Conditions
            </Text>
          </Pressable>
          <Text style={{fontSize: L.terms.fontSize, color: C.text, lineHeight: L.terms.lineHeight}}>*</Text>
        </View>
      </View>
      {onOpenTerms == null ? (
        <TermsConditionsPopover
          visible={popoverVisible}
          anchorY={anchorY}
          onClose={() => setPopoverVisible(false)}
        />
      ) : null}
    </>
  );
}

export function GoogleSignInButton({
  loading,
  onPress,
}: {
  loading?: boolean;
  onPress?: (() => void) | null;
}) {
  const disabled = loading || onPress == null;
  return (
    <Pressable
      disabled={disabled}
      onPress={() => onPress?.()}
      style={{
        marginTop: L.googleBtn.marginTop,
        height: L.googleBtn.height,
        borderRadius: L.googleBtn.radius,
        borderWidth: 1,
        borderColor: L.googleBtn.borderColor,
        backgroundColor: C.white,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.85 : 1,
      }}>
      {loading ? (
        <ActivityIndicator size="small" color={C.primary} />
      ) : (
        <Image
          source={AppAssets.googleSignInMark}
          style={{width: L.googleBtn.markW, height: L.googleBtn.markH}}
          resizeMode="contain"
          accessibilityLabel="Sign in with Google"
        />
      )}
    </Pressable>
  );
}

export function OrDivider() {
  return (
    <View
      style={{
        height: L.orDivider.circle,
        justifyContent: 'center',
        marginVertical: L.orDivider.marginV,
      }}>
      <View style={{height: 1, backgroundColor: '#E5E5E5', width: '100%'}} />
      <View
        style={{
          position: 'absolute',
          alignSelf: 'center',
          width: L.orDivider.circle,
          height: L.orDivider.circle,
          borderRadius: L.orDivider.circle / 2,
          backgroundColor: C.white,
          borderWidth: 1,
          borderColor: '#E5E5E5',
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <Text
          style={{
            fontSize: L.orDivider.fontSize,
            fontWeight: '600',
            color: L.orDivider.color,
          }}>
          OR
        </Text>
      </View>
    </View>
  );
}

export function SixOtpBoxes({
  length = 6,
  value,
  onChange,
  fieldLabel = 'Mobile OTP',
  hint,
}: {
  length?: number;
  value: string;
  onChange: (v: string) => void;
  fieldLabel?: string;
  hint?: string;
}) {
  const refs = useRef<Array<{focus: () => void} | null>>([]);
  const chars = value.padEnd(length, ' ').slice(0, length).split('');

  const setAt = (index: number, digit: string) => {
    const clean = digit.replace(/\D/g, '').slice(-1);
    const arr = value.padEnd(length, ' ').slice(0, length).split('');
    arr[index] = clean.length > 0 ? clean : ' ';
    const next = arr.join('').replace(/ /g, '');
    onChange(next.slice(0, length));
    if (clean.length > 0 && index < length - 1) {
      refs.current[index + 1]?.focus();
    }
  };

  return (
    <View style={{marginTop: L.otp.marginTop}}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: L.otp.headingGap,
        }}>
        <Text
          style={{
            fontSize: L.otp.labelSize,
            fontWeight: '600',
            color: C.text,
            lineHeight: 18,
          }}>
          {fieldLabel}
        </Text>
        {hint != null && hint.length > 0 ? (
          <Text
            style={{
              fontSize: L.otp.hintSize,
              fontWeight: '400',
              color: C.textSecondary,
              lineHeight: 18,
              flexShrink: 1,
              textAlign: 'right',
              marginLeft: 8,
            }}
            numberOfLines={1}>
            {hint}
          </Text>
        ) : null}
      </View>
      <View style={{flexDirection: 'row', gap: L.otp.gap}}>
        {chars.map((ch, i) => {
          const filled = ch.trim().length > 0;
          return (
            <TextInput
              key={i}
              ref={r => {
                refs.current[i] = r;
              }}
              value={filled ? ch : ''}
              onChangeText={t => setAt(i, t)}
              onKeyPress={({nativeEvent}) => {
                if (nativeEvent.key === 'Backspace' && !filled && i > 0) {
                  refs.current[i - 1]?.focus();
                }
              }}
              keyboardType="number-pad"
              maxLength={1}
              selectTextOnFocus
              style={{
                flex: 1,
                height: L.otp.boxH,
                borderRadius: L.otp.radius,
                borderWidth: L.otp.borderWidth,
                borderColor: C.primary,
                backgroundColor: C.white,
                textAlign: 'center',
                fontSize: L.otp.digitSize,
                fontWeight: '500',
                color: C.text,
                lineHeight: L.otp.digitLineHeight,
                paddingVertical: 0,
              }}
            />
          );
        })}
      </View>
    </View>
  );
}

export function ResendRow({
  remainingSec,
  onResend,
  loading,
}: {
  remainingSec: number;
  onResend?: (() => void) | null;
  loading?: boolean;
}) {
  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: L.resend.marginTop,
      }}>
      <Text style={{fontSize: L.resend.fontSize, lineHeight: L.resend.lineHeight, color: C.textSecondary}}>
        {"Didn't receive it?"}
      </Text>
      {loading ? (
        <ActivityIndicator size="small" color={C.primary} />
      ) : remainingSec > 0 ? (
        <Text style={{fontSize: L.resend.fontSize, lineHeight: L.resend.lineHeight, color: C.textSecondary}}>
          {'Resend OTP in '}
          <Text style={{fontWeight: '600', color: C.text}}>
            {mm}:{ss}
          </Text>
        </Text>
      ) : (
        <Pressable onPress={onResend ?? undefined}>
          <Text
            style={{
              fontSize: L.resend.fontSize,
              fontWeight: '600',
              color: C.primary,
              textDecorationLine: 'underline',
            }}>
            Resend OTP
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** Continue / Send OTP — label + arrow always one row */
export function OnboardingCta({
  label,
  disabled,
  loading,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  loading?: boolean;
  onPress?: (() => void) | null;
}) {
  const inactive = disabled || loading || onPress == null;
  return (
    <ElevatedButton
      fullWidth
      minHeight={L.cta.height}
      paddingVertical={0}
      paddingHorizontal={20}
      borderRadius={L.cta.radius}
      trailingArrow={!inactive}
      arrowColor={C.arrowAccent}
      loading={!!loading}
      loadingLabel="Please wait..."
      label={label}
      labelStyle={{fontSize: L.cta.labelSize}}
      backgroundColor={inactive ? KycTheme.buttonDisabledPurple : C.primaryBtn}
      disabledBackgroundColor={KycTheme.buttonDisabledPurple}
      onPress={inactive ? null : onPress}
    />
  );
}

export function OnboardingFooter() {
  return (
    <View
      style={{
        backgroundColor: C.footerBg,
        paddingTop: L.footer.padTop,
        paddingBottom: L.footer.padBottom,
        paddingHorizontal: L.footer.padH,
        gap: L.footer.gap,
        alignItems: 'center',
      }}>
      <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10}}>
        <Pressable onPress={() => void Linking.openURL(`tel:${KycTheme.supportPhoneTel}`)}>
          <Text
            style={{
              fontSize: L.footer.phoneEmailSize,
              lineHeight: L.footer.phoneEmailLineHeight,
              color: '#FFFFFF',
              fontWeight: '400',
            }}>
            {KycTheme.supportPhone}
          </Text>
        </Pressable>
        <View style={{width: 1, height: 12, backgroundColor: L.footer.dividerColor}} />
        <Pressable onPress={() => void Linking.openURL(`mailto:${KycTheme.supportEmail}`)}>
          <Text
            style={{
              fontSize: L.footer.phoneEmailSize,
              lineHeight: L.footer.phoneEmailLineHeight,
              color: '#FFFFFF',
              fontWeight: '400',
            }}>
            {KycTheme.supportEmail}
          </Text>
        </Pressable>
      </View>
      <Text
        style={{
          textAlign: 'center',
          fontSize: L.footer.copyrightSize,
          lineHeight: L.footer.copyrightLineHeight,
          color: L.footer.copyrightColor,
          fontWeight: '400',
        }}>
        {KycTheme.copyright}
      </Text>
    </View>
  );
}

/**
 * Fixed chrome matching Figma Concierge:
 * logo → title → body → (flex spacer) → CTA → footer
 */
export function OnboardingShell({
  children,
  cta,
  framed = false,
}: {
  children: React.ReactNode;
  cta: React.ReactNode;
  framed?: boolean;
}) {
  return (
    <View
      style={{
        width: L.frameW,
        height: L.frameH,
        backgroundColor: C.white,
        overflow: 'hidden',
        borderRadius: framed ? 20 : 0,
        borderWidth: framed ? 1 : 0,
        borderColor: framed ? '#CBD5E1' : 'transparent',
        alignSelf: 'center',
      }}>
      <View style={{paddingTop: L.logo.top, paddingHorizontal: L.padH}}>
        <OnboardingLogo />
      </View>
      <View style={{flex: 1, paddingHorizontal: L.padH, paddingTop: L.title.gapAfterLogo}}>
        {children}
      </View>
      <View style={{paddingHorizontal: L.cta.padH, paddingBottom: 12}}>{cta}</View>
      <OnboardingFooter />
    </View>
  );
}
