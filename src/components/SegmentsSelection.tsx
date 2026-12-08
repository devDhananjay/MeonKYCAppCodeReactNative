import React, {useCallback, useMemo, useState} from 'react';
import {Modal, Pressable, Text, View} from 'react-native';
import {KycTheme} from '../theme/kycTheme';
import {AnyMap, toStr, toStrOrNull} from '../utils/dartHelpers';
import {ElevatedButton} from './MaterialButtons';
import {MaterialIcon} from './MaterialIcon';

export interface SegmentListItem {
  key: string;
  title: string;
  locked: boolean;
  isFo: boolean;
}

function coerceBool(value: any): boolean {
  if (typeof value === 'boolean') return value;
  if (value == null) return false;
  const str = toStr(value).toLowerCase();
  return str === 'true' || str === '1' || str === 'yes';
}

function isFieldLocked(field: AnyMap): boolean {
  return (
    field.disabled === true ||
    field.readOnly === true ||
    field.readonly === true ||
    field.isDisabled === true ||
    toStr(field.disabled).toLowerCase() === 'true' ||
    toStr(field.readOnly).toLowerCase() === 'true' ||
    toStr(field.readonly).toLowerCase() === 'true'
  );
}

function isFoField(name: string, displayName: string): boolean {
  const n = name.toLowerCase();
  const d = displayName.toLowerCase();
  return (
    n.includes('_fo') ||
    n.includes('fno') ||
    n.includes('derivative') ||
    d.includes('derivative') ||
    d.includes('f&o') ||
    d.includes('fno')
  );
}

/** Build Groww-style list rows from API checkbox fields (dynamic). */
export function buildSegmentCardsFromFields(fields: AnyMap[]): SegmentListItem[] {
  const items: SegmentListItem[] = [];
  for (const f of fields) {
    const key = (toStrOrNull(f.name) ?? '').trim();
    if (key.length === 0) continue;
    const title =
      (toStrOrNull(f.displayName) ?? '').trim() ||
      (toStrOrNull(f.label) ?? '').trim() ||
      key.replace(/_/g, ' ');
    items.push({
      key,
      title,
      locked: isFieldLocked(f),
      isFo: isFoField(key, title),
    });
  }
  return items;
}

function FoDocBullet({text}: {text: string}) {
  return (
    <View style={{paddingBottom: 8, flexDirection: 'row', alignItems: 'flex-start'}}>
      <View style={{paddingTop: 7, paddingRight: 10, paddingLeft: 4}}>
        <View style={{width: 5, height: 5, borderRadius: 2.5, backgroundColor: KycTheme.textPrimary}} />
      </View>
      <Text style={{flex: 1, fontSize: 14, fontWeight: '500', color: KycTheme.textPrimary, lineHeight: 20}}>
        {text}
      </Text>
    </View>
  );
}

/** Groww checkbox: rounded square, 1FC primary fill when checked. */
function GrowwCheck({checked, locked}: {checked: boolean; locked?: boolean}) {
  return (
    <View
      style={{
        width: 22,
        height: 22,
        borderRadius: 5,
        borderWidth: checked ? 0 : 1.5,
        borderColor: locked ? KycTheme.border : '#9CA3AF',
        backgroundColor: checked ? (locked ? KycTheme.buttonDisabledPurple : KycTheme.primary) : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      {checked ? <MaterialIcon name="check" size={14} color="#FFFFFF" /> : null}
    </View>
  );
}

interface SegmentsSelectionProps {
  /** API checkbox fields for this step (excluding PEP / non-segment controls). */
  fields: AnyMap[];
  formData: AnyMap;
  onChange: (name: string, value: any) => void;
  onViewBrokeragePlan?: (() => void) | null;
  onSubmit?: (() => void) | null;
  submitLoading?: boolean;
  hasBrokeragePlanSelected?: boolean;
  sectionTitle?: string;
  /** When false, parent owns Continue (e.g. after Declarations). */
  showContinue?: boolean;
}

/**
 * Segments — Groww list layout (checkbox rows), 1FC Concierge colors, options from API.
 */
export function SegmentsSelection({
  fields,
  formData,
  onChange,
  onViewBrokeragePlan,
  onSubmit,
  submitLoading = false,
  hasBrokeragePlanSelected = false,
  sectionTitle = 'Segments',
  showContinue = true,
}: SegmentsSelectionProps) {
  const [foPromptFor, setFoPromptFor] = useState<string | null>(null);
  const items = useMemo(() => buildSegmentCardsFromFields(fields), [fields]);

  const getValue = (key: string): boolean => coerceBool(formData[key]);

  const handlePress = (item: SegmentListItem) => {
    if (item.locked) return;
    const selected = getValue(item.key);
    const next = !selected;
    if (item.isFo && next) {
      setFoPromptFor(item.key);
      return;
    }
    onChange(item.key, next);
  };

  const confirmFo = useCallback(() => {
    const name = foPromptFor;
    setFoPromptFor(null);
    if (name == null) return;
    setTimeout(() => onChange(name, true), 0);
  }, [foPromptFor, onChange]);

  const submitDisabled = submitLoading || (onViewBrokeragePlan != null && !hasBrokeragePlanSelected);

  if (items.length === 0) return null;

  return (
    <View style={{alignSelf: 'stretch'}}>
      <Text
        style={{
          fontSize: 20,
          fontWeight: '700',
          color: KycTheme.textPrimary,
          marginBottom: 8,
          letterSpacing: -0.3,
        }}>
        {sectionTitle}
      </Text>

      {items.map(item => {
        const checked = getValue(item.key);
        return (
          <Pressable
            key={item.key}
            disabled={item.locked}
            onPress={() => handlePress(item)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingVertical: 10,
              opacity: item.locked ? 0.85 : 1,
            }}>
            <GrowwCheck checked={checked} locked={item.locked} />
            <Text
              style={{
                flex: 1,
                marginLeft: 12,
                fontSize: 14,
                fontWeight: '500',
                color: KycTheme.textPrimary,
                lineHeight: 20,
              }}>
              {item.title}
            </Text>
          </Pressable>
        );
      })}

      {onViewBrokeragePlan != null ? (
        <View style={{marginTop: 20, alignItems: 'center'}}>
          <Pressable onPress={onViewBrokeragePlan}>
            <Text
              style={{
                fontSize: 15,
                fontWeight: '600',
                color: KycTheme.primary,
                textDecorationLine: 'underline',
              }}>
              View Brokerage Plan
            </Text>
          </Pressable>
          <Text
            style={{
              marginTop: 8,
              textAlign: 'center',
              fontSize: 13,
              fontWeight: '600',
              color: hasBrokeragePlanSelected ? KycTheme.success : '#DC2626',
            }}>
            {hasBrokeragePlanSelected ? 'Brokerage plan applied' : 'Please select brokerage plan'}
          </Text>
        </View>
      ) : null}

      {showContinue && onSubmit != null ? (
        <ElevatedButton
          fullWidth
          minHeight={54}
          paddingVertical={16}
          paddingHorizontal={20}
          borderRadius={12}
          trailingArrow={!submitDisabled && !submitLoading}
          arrowColor={KycTheme.brandAccent}
          loading={submitLoading}
          label={
            hasBrokeragePlanSelected || onViewBrokeragePlan == null ? 'Continue' : 'Select Plan to Continue'
          }
          backgroundColor={submitDisabled ? KycTheme.buttonDisabledPurple : KycTheme.primary}
          disabledBackgroundColor={KycTheme.buttonDisabledPurple}
          style={{marginTop: 24}}
          onPress={submitDisabled ? null : onSubmit}
        />
      ) : null}

      <Modal visible={foPromptFor != null} transparent animationType="fade" onRequestClose={() => setFoPromptFor(null)}>
        <Pressable
          onPress={() => setFoPromptFor(null)}
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 24,
          }}>
          <Pressable
            onPress={() => {}}
            style={{
              alignSelf: 'stretch',
              maxWidth: 560,
              paddingTop: 24,
              paddingHorizontal: 20,
              paddingBottom: 16,
              backgroundColor: '#FFFFFF',
              borderRadius: 16,
            }}>
            <Text
              style={{
                textAlign: 'center',
                fontSize: 15,
                fontWeight: '600',
                color: KycTheme.textPrimary,
                lineHeight: 22,
              }}>
              Please upload any one of the following financial documents (required only if selected):
            </Text>
            <View style={{height: 16}} />
            <FoDocBullet text="Last 6 months bank statement" />
            <FoDocBullet text="Latest Income Tax Return (ITR) acknowledgement" />
            <FoDocBullet text="Form 16 or salary slips for the last 3 months" />
            <FoDocBullet text="CA-certified Net Worth Certificate" />
            <FoDocBullet text="Latest Demat Holding Statement" />
            <View style={{height: 16}} />
            <View style={{alignItems: 'flex-end'}}>
              <Pressable
                onPress={confirmFo}
                style={{
                  paddingHorizontal: 28,
                  paddingVertical: 12,
                  borderRadius: 10,
                  backgroundColor: KycTheme.primary,
                }}>
                <Text style={{fontSize: 15, fontWeight: '600', color: '#FFFFFF'}}>OK</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
