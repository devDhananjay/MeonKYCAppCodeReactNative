import React from 'react';
import {Text, View} from 'react-native';

/**
 * Simple PAN-card style shell — form inputs go inside.
 * Light card look only (not a full dummy PAN preview).
 */
export function PanCardShell({children}: {children: React.ReactNode}) {
  return (
    <View
      style={{
        alignSelf: 'stretch',
        borderRadius: 14,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: '#C5D0E0',
        backgroundColor: '#EEF4FB',
      }}>
      <View
        style={{
          backgroundColor: '#0B3A6E',
          paddingVertical: 8,
          paddingHorizontal: 14,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}>
        <Text style={{color: '#FFFFFF', fontSize: 11, fontWeight: '700', letterSpacing: 0.3}}>
          INCOME TAX DEPARTMENT
        </Text>
        <Text style={{color: '#FFFFFF', fontSize: 11, fontWeight: '700', letterSpacing: 0.8}}>
          PAN
        </Text>
      </View>
      <View style={{paddingHorizontal: 14, paddingTop: 14, paddingBottom: 16}}>{children}</View>
    </View>
  );
}

/** @deprecated use PanCardShell */
export const PanCardDummy = PanCardShell;
