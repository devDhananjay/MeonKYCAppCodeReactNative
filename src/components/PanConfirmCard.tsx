import React from 'react';
import {Text, View} from 'react-native';
import {GradientView} from './GradientView';
import {KycTheme} from '../theme/kycTheme';

export interface PanConfirmRow {
  label: string;
  value: string;
}

const CARD_BORDER = '#D8D2EC';
const CARD_COLORS = ['#F3F0FF', '#EEF4FB', '#F7F9FC'];
const LABEL_PURPLE = '#7C6FAF';

/** Shared soft lavender shell used by Confirm (values) + Edit (inputs) PAN UI. */
export function PanFormCard({children}: {children: React.ReactNode}) {
  return (
    <View
      style={{
        alignSelf: 'stretch',
        borderRadius: 16,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: CARD_BORDER,
      }}>
      <GradientView
        colors={CARD_COLORS}
        begin={{x: -1, y: -1}}
        end={{x: 1, y: 1}}
        style={{alignSelf: 'stretch'}}>
        <View style={{paddingHorizontal: 20, paddingTop: 20, paddingBottom: 20}}>{children}</View>
      </GradientView>
    </View>
  );
}

/**
 * Web-style filled review: purple labels + bold values (after DigiLocker / export).
 */
export function PanConfirmCard({rows}: {rows: PanConfirmRow[]}) {
  const visible = rows.filter(r => r.value.trim().length > 0);
  if (visible.length === 0) return null;

  return (
    <PanFormCard>
      {visible.map((row, i) => (
        <View
          key={`${row.label}-${i}`}
          style={{marginBottom: i < visible.length - 1 ? 20 : 0}}>
          <Text
            style={{
              fontSize: 13,
              fontWeight: '500',
              color: LABEL_PURPLE,
              marginBottom: 6,
              letterSpacing: 0.1,
            }}>
            {row.label}
          </Text>
          <Text
            style={{
              fontSize: 20,
              fontWeight: '700',
              color: KycTheme.textPrimary,
              letterSpacing: 0.2,
              lineHeight: 26,
            }}>
            {row.value}
          </Text>
        </View>
      ))}
    </PanFormCard>
  );
}

export const PanWebLabelColor = LABEL_PURPLE;
