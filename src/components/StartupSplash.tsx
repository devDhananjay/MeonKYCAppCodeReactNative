import React from 'react';
import {Image, StatusBar, View} from 'react-native';
import {KycTheme} from '../theme/kycTheme';
import {AppAssets} from '../utils/assets';

export function StartupSplash() {
  return (
    <View style={{flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: KycTheme.background}}>
      <StatusBar barStyle="dark-content" />
      <Image
        source={AppAssets.brandLogo}
        style={{width: 180, height: 50}}
        resizeMode="contain"
        accessibilityLabel={KycTheme.brandName}
      />
    </View>
  );
}
