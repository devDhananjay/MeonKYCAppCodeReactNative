import React from 'react';
import {Text, View} from 'react-native';
import {KycTheme} from '../theme/kycTheme';
import {MaterialIcon} from './MaterialIcon';

export function KycCompletionCard({children}: {children: React.ReactNode}) {
  return (
    <View
      style={{
        flexGrow: 1,
        justifyContent: 'center',
        paddingVertical: KycTheme.spacingSection,
      }}>
      <View
        style={{
          alignItems: 'center',
          backgroundColor: KycTheme.white,
          borderRadius: KycTheme.radiusLg,
          paddingHorizontal: KycTheme.spacingXl,
          paddingVertical: KycTheme.spacing3xl,
          ...KycTheme.cardShadow,
        }}>
        <View style={{width: 112, height: 112, alignItems: 'center', justifyContent: 'center'}}>
          <View
            style={{
              position: 'absolute',
              width: 112,
              height: 112,
              borderRadius: 56,
              backgroundColor: 'rgba(34,197,94,0.10)',
            }}
          />
          <View
            style={{
              position: 'absolute',
              width: 92,
              height: 92,
              borderRadius: 46,
              backgroundColor: 'rgba(34,197,94,0.18)',
            }}
          />
          <View
            style={{
              width: 72,
              height: 72,
              borderRadius: 36,
              backgroundColor: KycTheme.success,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <MaterialIcon name="check" size={40} color="#FFFFFF" />
          </View>
        </View>

        <View style={{height: KycTheme.spacingXl}} />

        <Text
          style={{
            fontSize: KycTheme.fontSizeHero,
            fontWeight: '700',
            color: KycTheme.textPrimary,
            letterSpacing: -0.4,
            textAlign: 'center',
          }}>
          Thank You!
        </Text>

        <View style={{height: KycTheme.spacingSm}} />

        <Text
          style={{
            fontSize: KycTheme.fontSizeBodyLg,
            fontWeight: '600',
            color: KycTheme.textPrimary,
            textAlign: 'center',
            lineHeight: 22,
          }}>
          Your account details have been submitted successfully.
        </Text>

        <View style={{height: KycTheme.spacingLg}} />

        <Text
          style={{
            fontSize: KycTheme.fontSizeBody,
            fontWeight: '400',
            color: KycTheme.textSecondary,
            textAlign: 'center',
            lineHeight: 22,
          }}>
          Kindly log in to your account and complete the account opening and OTP verification
          process. Your login credentials have been sent to your registered email address.
        </Text>
        {children}
      </View>
    </View>
  );
}
