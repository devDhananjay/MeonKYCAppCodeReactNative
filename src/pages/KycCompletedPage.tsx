import React, {useEffect, useRef} from 'react';
import {StatusBar, Text, View} from 'react-native';
import {KycLayout} from '../components/KycLayout';
import {MaterialIcon} from '../components/MaterialIcon';
import {ElevatedButton} from '../components/MaterialButtons';
import {KycAPI} from '../api/kycApi';
import {EnvConfig} from '../config/env';
import {goTo} from '../navigation/router';
import {StorageService} from '../services/storageService';
import {useAppStore} from '../store/appStore';
import {KycTheme} from '../theme/kycTheme';
import {debugPrint} from '../utils/debug';
import {isMap, toStrOrNull} from '../utils/dartHelpers';

interface Props {
  company: string;
  workflowName: string;
}

/** Port of lib/pages/kyc_completed_page.dart — thank-you success screen. */
export function KycCompletedPage({company: widgetCompany, workflowName: widgetWorkflow}: Props) {
  const store = useAppStore();
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const t = setTimeout(() => loadStepperData(), 0);
    return () => {
      mountedRef.current = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function loadStepperData(): void {
    let workflowId: string | null = null;
    let currentPosition: string | null = null;
    const userDetails = store.userDetails;

    const fieldsWithAuth = store.fieldsWithAuth;
    if (isMap(fieldsWithAuth)) {
      const contextData = isMap(fieldsWithAuth.context) ? fieldsWithAuth.context : null;
      const designTemplate = toStrOrNull(contextData?.design_template);
      if (designTemplate != null && designTemplate.includes('-')) {
        const parts = designTemplate.split('-');
        if (parts.length >= 2) {
          workflowId = parts[1];
          debugPrint(`[KycCompletedPage] Extracted workflowId from design_template: ${workflowId}`);
        }
      }
      currentPosition = store.currentPosition;
    }

    if ((workflowId == null || workflowId.length === 0) && isMap(userDetails)) {
      const data = isMap(userDetails.data) ? userDetails.data : null;
      workflowId =
        toStrOrNull(data?.workflow_id) ?? toStrOrNull(data?.id) ?? toStrOrNull(userDetails.workflow_id);
    }

    const company = store.company ?? EnvConfig.companyName;
    const workflowName = store.workflowName ?? EnvConfig.workflowName;

    debugPrint(
      `[KycCompletedPage] Stepper data - company: ${company}, workflowName: ${workflowName}, workflowId: ${workflowId}, position: ${currentPosition}`,
    );

    if (workflowId != null && workflowId.length > 0) {
      if (store.stepperWorkflow == null && !store.loadingStepperWorkflow) {
        debugPrint(`[KycCompletedPage] Fetching stepper workflow: ${workflowName} / ${workflowId}`);
        store.fetchStepperWorkflow(workflowName, workflowId);
      }
    } else {
      debugPrint(
        `[KycCompletedPage] Missing workflowId or company. workflowId: ${workflowId}, company: ${company}`,
      );
    }
  }

  async function backToHome(): Promise<void> {
    // Clear journey cookies too — otherwise next open hits "session running elsewhere".
    await KycAPI.clearJourneySession(widgetCompany, widgetWorkflow);
    await StorageService.clearAll();
    StorageService.setSsoAutoLoginEnabled(true);
    if (!mountedRef.current) return;
    store.resetState();
    goTo(`/${widgetCompany}/${widgetWorkflow}`);
  }

  return (
    <View style={{flex: 1, backgroundColor: KycTheme.white}}>
      <StatusBar barStyle="dark-content" />
      <KycLayout showFooter={false}>
        <View
          style={{
            flexGrow: 1,
            justifyContent: 'center',
            paddingVertical: KycTheme.spacingSection,
          }}>
          <View
            style={{
              alignItems: 'center',
              backgroundColor: KycTheme.white,
              borderRadius: KycTheme.radiusLg,
              paddingHorizontal: KycTheme.spacingXl,
              paddingVertical: KycTheme.spacing3xl,
              ...KycTheme.cardShadow,
            }}>
            <View style={{width: 112, height: 112, alignItems: 'center', justifyContent: 'center'}}>
              <View
                style={{
                  position: 'absolute',
                  width: 112,
                  height: 112,
                  borderRadius: 56,
                  backgroundColor: 'rgba(34,197,94,0.10)',
                }}
              />
              <View
                style={{
                  position: 'absolute',
                  width: 92,
                  height: 92,
                  borderRadius: 46,
                  backgroundColor: 'rgba(34,197,94,0.18)',
                }}
              />
              <View
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: 36,
                  backgroundColor: KycTheme.success,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <MaterialIcon name="check" size={40} color="#FFFFFF" />
              </View>
            </View>

            <View style={{height: KycTheme.spacingXl}} />

            <Text
              style={{
                fontSize: KycTheme.fontSizeHero,
                fontWeight: '700',
                color: KycTheme.textPrimary,
                letterSpacing: -0.4,
                textAlign: 'center',
              }}>
              Thank You!
            </Text>

            <View style={{height: KycTheme.spacingSm}} />

            <Text
              style={{
                fontSize: KycTheme.fontSizeBodyLg,
                fontWeight: '600',
                color: KycTheme.textPrimary,
                textAlign: 'center',
                lineHeight: 22,
              }}>
              Your account details have been submitted successfully.
            </Text>

            <View style={{height: KycTheme.spacingLg}} />

            <Text
              style={{
                fontSize: KycTheme.fontSizeBody,
                fontWeight: '400',
                color: KycTheme.textSecondary,
                textAlign: 'center',
                lineHeight: 22,
              }}>
              Kindly log in to your account and complete the account opening and OTP verification
              process. Your login credentials have been sent to your registered email address.
            </Text>

            <View style={{height: KycTheme.spacing3xl}} />

            <ElevatedButton
              label="Back To Home Page"
              fullWidth
              backgroundColor={KycTheme.black}
              onPress={() => void backToHome()}
            />
          </View>
        </View>
      </KycLayout>
    </View>
  );
}
