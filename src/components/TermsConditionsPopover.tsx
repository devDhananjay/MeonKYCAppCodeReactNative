import React from 'react';
import {Modal, Pressable, ScrollView, Text, View, useWindowDimensions} from 'react-native';
import {KycTheme} from '../theme/kycTheme';

/** Live 1FC (`onefc/inapp_kyc`) Terms & Conditions popover copy. */
export const ONEFC_TERMS_BULLETS = [
  'I voluntarily provide my mobile number for communication related to my Trading Account and Demat Account.',
  'I confirm that the mobile number provided belongs exclusively to me.',
  'I give my explicit consent to receive transactional, regulatory, service-related, and promotional communications through call, SMS, WhatsApp, or other electronic modes on this number.',
  'I understand that my Trading Account will be opened and maintained with 1FC SECURITIES PRIVATE LIMITED.',
] as const;

interface TermsConditionsPopoverProps {
  visible: boolean;
  onClose: () => void;
  /** Optional: Y of the Terms link (window coords) to place bubble below it */
  anchorY?: number | null;
  bullets?: readonly string[];
}

/**
 * Premium web-style Terms popover (Bootstrap popover look from live.meon.co.in/onefc).
 * On phone width the bubble sits below the Terms row with an upward arrow.
 */
export function TermsConditionsPopover({
  visible,
  onClose,
  anchorY = null,
  bullets = ONEFC_TERMS_BULLETS,
}: TermsConditionsPopoverProps) {
  const {width: winW, height: winH} = useWindowDimensions();
  const cardMaxW = Math.min(320, winW - 32);
  const top = Math.min(Math.max((anchorY ?? winH * 0.32) + 10, 72), winH * 0.45);

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.18)'}}>
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top,
            left: (winW - cardMaxW) / 2,
            width: cardMaxW,
          }}>
          {/* Upward arrow (matches web popover-arrow) */}
          <View style={{alignItems: 'center', marginBottom: -1, zIndex: 2}}>
            <View
              style={{
                width: 14,
                height: 14,
                backgroundColor: '#FFFFFF',
                borderLeftWidth: 1,
                borderTopWidth: 1,
                borderColor: 'rgba(0,0,0,0.16)',
                transform: [{rotate: '45deg'}],
              }}
            />
          </View>
          <Pressable
            onPress={e => e.stopPropagation?.()}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: 8,
              borderWidth: 1,
              borderColor: 'rgba(0,0,0,0.16)',
              paddingHorizontal: 16,
              paddingVertical: 16,
              shadowColor: '#0F172A',
              shadowOpacity: 0.12,
              shadowRadius: 18,
              shadowOffset: {width: 0, height: 8},
              elevation: 8,
            }}>
            <ScrollView style={{maxHeight: Math.min(220, winH * 0.35)}} bounces={false}>
              {bullets.map((line, i) => (
                <Text
                  key={i}
                  style={{
                    fontSize: 11,
                    lineHeight: 16,
                    color: '#212529',
                    marginBottom: i === bullets.length - 1 ? 0 : 10,
                  }}>
                  <Text style={{color: KycTheme.primary, fontWeight: '700'}}>* </Text>
                  {line}
                </Text>
              ))}
            </ScrollView>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}
