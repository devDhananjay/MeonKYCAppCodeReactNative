import React from 'react';
import {Image, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {KycTheme} from '../theme/kycTheme';
import {AppAssets} from '../utils/assets';

interface KycBrandHeaderProps {
  trailing?: React.ReactNode;
}

/**
 * Figma Mobile Individual header:
 * white bar + green logo badge left (logo asset already has green fill).
 */
export function KycBrandHeader({trailing}: KycBrandHeaderProps) {
  const insets = useSafeAreaInsets();
  // Extra breathing room below status bar so logo isn't flush to the top.
  const topPad = Math.max(insets.top, 0) + 14;
  return (
    <View
      style={{
        backgroundColor: KycTheme.white,
        paddingTop: topPad,
        borderBottomWidth: 0,
      }}>
      <View
        style={{
          height: 72,
          paddingHorizontal: KycTheme.spacing2xl,
          paddingBottom: 10,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'flex-start',
        }}>
        <Image
          source={AppAssets.brandLogo}
          style={{height: 52, width: 154}}
          resizeMode="contain"
          accessibilityLabel={KycTheme.brandName}
        />
        {trailing != null ? (
          <View
            style={{
              position: 'absolute',
              right: KycTheme.spacingSm,
              top: 0,
              bottom: 0,
              flexDirection: 'row',
              alignItems: 'center',
            }}>
            {trailing}
          </View>
        ) : null}
      </View>
    </View>
  );
}
