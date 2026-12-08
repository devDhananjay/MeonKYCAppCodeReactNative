import React from 'react';
import {Linking, Pressable, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {KycTheme} from '../theme/kycTheme';

/** Infinn-blue support footer from the vendor onboarding design. */
export function KycSupportFooter() {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        backgroundColor: KycTheme.primaryDark,
        paddingTop: 14,
        paddingBottom: Math.max(insets.bottom, 13),
        paddingHorizontal: 16,
        gap: 8,
        alignItems: 'center',
      }}>
      <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10}}>
        <Pressable onPress={() => void Linking.openURL(`tel:${KycTheme.supportPhoneTel}`)}>
          <Text style={{fontSize: 11, lineHeight: 16, color: '#FFFFFF', fontWeight: '400'}}>
            {KycTheme.supportPhone}
          </Text>
        </Pressable>
        <View style={{width: 1, height: 12, backgroundColor: '#BDCECA'}} />
        <Pressable onPress={() => void Linking.openURL(`mailto:${KycTheme.supportEmail}`)}>
          <Text style={{fontSize: 11, lineHeight: 16, color: '#FFFFFF', fontWeight: '400'}}>
            {KycTheme.supportEmail}
          </Text>
        </Pressable>
      </View>
      <Text
        style={{
          textAlign: 'center',
          fontSize: 10,
          lineHeight: 14,
          color: '#BDCECA',
          fontWeight: '400',
        }}>
        {KycTheme.copyright}
      </Text>
    </View>
  );
}
