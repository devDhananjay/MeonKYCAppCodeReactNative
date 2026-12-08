import React from 'react';
import {Image} from 'react-native';

const zoInvestLogo = require('../../assets/images/zo_invest_logo.png');

/** Zo Invest logo artwork shared throughout the app. */
export function ZoInvestLogo({width = 112, height = 74}: {width?: number; height?: number}) {
  return (
    <Image
      source={zoInvestLogo}
      style={{width, height}}
      resizeMode="contain"
      accessibilityLabel="ZO INVEST"
    />
  );
}
