import React from 'react';
import {StatusBar, View} from 'react-native';
import {KycTheme} from '../theme/kycTheme';
import {ZoInvestLogo} from './ZoInvestLogo';

export function StartupSplash() {
  return (
    <View style={{flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: KycTheme.background}}>
      <StatusBar barStyle="dark-content" />
      <ZoInvestLogo width={190} height={126} />
    </View>
  );
}
