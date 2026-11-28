import React from 'react';
import {Linking, Pressable, Text, View} from 'react-native';
import Svg, {Circle, Path} from 'react-native-svg';
import {MaterialIcon} from './MaterialIcon';
import {KycTheme} from '../theme/kycTheme';

/**
 * Web (`kradetails`) parity — "Confirm your address" UIDAI card.
 */
export function AadhaarAddressConfirmCard({address}: {address: string}) {
  const value = address.trim().toUpperCase();
  if (value.length === 0) return null;

  return (
    <View
      style={{
        alignSelf: 'stretch',
        borderRadius: 10,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: '#E5E7EB',
        backgroundColor: '#FFFFFF',
        shadowColor: '#000',
        shadowOpacity: 0.08,
        shadowRadius: 10,
        shadowOffset: {width: 0, height: 3},
        elevation: 3,
      }}>
      {/* Header: building + bilingual title + Aadhaar mark */}
      <View
        style={{
          paddingHorizontal: 14,
          paddingTop: 14,
          paddingBottom: 12,
          flexDirection: 'row',
          alignItems: 'center',
        }}>
        <MaterialIcon name="account_balance_outlined" size={28} color="#1565C0" />
        <View style={{width: 10}} />
        <View style={{flex: 1, paddingRight: 6}}>
          <Text style={{fontSize: 11, fontWeight: '700', color: '#1A237E', lineHeight: 15}}>
            भारतीय विशिष्ट पहचान प्राधिकरण
          </Text>
          <Text style={{fontSize: 10, fontWeight: '700', color: '#2E7D32', lineHeight: 14, marginTop: 2}}>
            Unique Identification Authority of India
          </Text>
        </View>
        <AadhaarMark />
      </View>

      {/* Address body */}
      <View style={{paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18}}>
        <Text
          style={{
            fontSize: 11,
            fontWeight: '700',
            color: '#9CA3AF',
            letterSpacing: 1.6,
            marginBottom: 10,
          }}>
          ADDRESS
        </Text>
        <Text
          style={{
            fontSize: 14,
            fontWeight: '700',
            color: '#111827',
            lineHeight: 21,
            letterSpacing: 0.15,
          }}>
          {value}
        </Text>
      </View>

      {/* Orange rule + support row (web) */}
      <View style={{height: 2, backgroundColor: '#F57C00', opacity: 0.85}} />
      <View
        style={{
          paddingHorizontal: 12,
          paddingVertical: 11,
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: '#FFFFFF',
          gap: 8,
        }}>
        <FooterItem
          icon={<MaterialIcon name="phone_outlined" size={14} color="#6B7280" />}
          label="1947"
          onPress={() => void Linking.openURL('tel:1947')}
        />
        <FooterItem
          icon={<MaterialIcon name="email_outlined" size={14} color="#6B7280" />}
          label="help@uidai.gov.in"
          onPress={() => void Linking.openURL('mailto:help@uidai.gov.in')}
        />
        <FooterItem
          icon={<GlobeIcon />}
          label="www.uidai.gov.in"
          onPress={() => void Linking.openURL('https://www.uidai.gov.in')}
        />
      </View>
    </View>
  );
}

function FooterItem({
  icon,
  label,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={{flexDirection: 'row', alignItems: 'center', maxWidth: '100%'}}>
      {icon}
      <View style={{width: 5}} />
      <Text style={{fontSize: 11, fontWeight: '500', color: '#6B7280'}} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function GlobeIcon() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={9} stroke="#6B7280" strokeWidth={1.6} fill="none" />
      <Path
        d="M3 12h18M12 3c2.5 2.8 3.8 5.8 3.8 9s-1.3 6.2-3.8 9c-2.5-2.8-3.8-5.8-3.8-9S9.5 5.8 12 3z"
        stroke="#6B7280"
        strokeWidth={1.6}
        fill="none"
      />
    </Svg>
  );
}

/** Red/yellow sunburst Aadhaar-style mark (no external asset). */
function AadhaarMark() {
  return (
    <View style={{alignItems: 'center', width: 52}}>
      <Svg width={36} height={22} viewBox="0 0 36 22">
        {/* Yellow rays */}
        <Path
          d="M18 2 L20 10 L18 9 L16 10 Z M26 4 L22 11 L20 9 L24 6 Z M10 4 L12 11 L14 9 L12 6 Z M32 10 L24 12 L23 10 L28 9 Z M4 10 L12 12 L13 10 L8 9 Z"
          fill="#F9A825"
        />
        {/* Red sun */}
        <Circle cx={18} cy={12} r={5.5} fill="#C62828" />
        <Circle cx={18} cy={12} r={2.2} fill="#FFF8E1" />
      </Svg>
      <Text
        style={{
          marginTop: 1,
          fontSize: 11,
          fontWeight: '800',
          color: '#C62828',
          letterSpacing: 0.3,
        }}>
        आधार
      </Text>
    </View>
  );
}

/** Re-export theme primary for callers that style companion buttons. */
export const AddressConfirmPrimary = KycTheme.primary;
