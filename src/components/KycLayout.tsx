import React from 'react';
import {ScrollView, StatusBar, Text, View} from 'react-native';
import {KycTheme} from '../theme/kycTheme';
import {KycBrandHeader} from './KycBrandHeader';
import {KycSupportFooter} from './KycSupportFooter';
import {StepFade} from './StepFade';

interface KycLayoutProps {
  children?: React.ReactNode;
  title?: string | null;
  subtitle?: string | null;
  stepperSteps?: string[] | null;
  stepperIndex?: number | null;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  showDocumentsSection?: boolean;
  showFooter?: boolean;
  showHeader?: boolean;
  /** When true, skip outer StatusBar wrapper (HomePage already scaffolds). */
  skipScaffold?: boolean;
  /** Bumps fade transition when the KYC step / overlay changes. */
  contentKey?: string | null;
}

/**
 * Groww-style page title (large bold) with 1FC "Verify Your" split when present.
 */
function PageTitleText({title}: {title: string}) {
  const m = title.match(/^Verify Your\s+(.+)$/i);
  if (m != null) {
    return (
      <View>
        <Text
          style={{
            fontSize: 15,
            fontWeight: '500',
            color: KycTheme.textSecondary,
            lineHeight: 20,
          }}>
          Verify Your
        </Text>
        <Text
          style={{
            fontSize: KycTheme.fontSizeTitle,
            fontWeight: '700',
            color: KycTheme.textPrimary,
            lineHeight: 28,
            letterSpacing: -0.4,
            marginTop: 2,
          }}>
          {m[1]}
        </Text>
      </View>
    );
  }
  return (
    <Text
      style={{
        fontSize: KycTheme.fontSizeTitle,
        fontWeight: '700',
        color: KycTheme.textPrimary,
        lineHeight: 28,
        letterSpacing: -0.4,
      }}>
      {title}
    </Text>
  );
}

function TitleBlock({title, subtitle}: {title?: string | null; subtitle?: string | null}) {
  if (title == null && subtitle == null) return null;
  return (
    <View style={{marginBottom: KycTheme.spacingLg}}>
      {title != null ? <PageTitleText title={title} /> : null}
      {subtitle != null ? (
        <>
          <View style={{height: 6}} />
          <Text style={{fontSize: 14, fontWeight: '400', color: KycTheme.textSecondary, lineHeight: 20}}>
            {subtitle}
          </Text>
        </>
      ) : null}
    </View>
  );
}

/** KYC screen chrome: Groww layout density + 1FC colors. */
export function KycLayout({
  children,
  title,
  subtitle,
  leading,
  trailing,
  showFooter = true,
  showHeader = true,
  skipScaffold = false,
  contentKey = null,
}: KycLayoutProps) {
  const fadeKey = (contentKey ?? '').trim().length > 0 ? contentKey!.trim() : 'kyc-step';
  const body = (
    <View style={{flex: 1, backgroundColor: KycTheme.white}}>
      {showHeader ? <KycBrandHeader trailing={trailing} /> : null}
      <View style={{flex: 1, backgroundColor: KycTheme.background}}>
        {leading != null ? (
          <View
            style={{
              paddingHorizontal: KycTheme.spacingSm,
              paddingTop: KycTheme.spacingXs,
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: KycTheme.background,
            }}>
            {leading}
          </View>
        ) : null}
        <ScrollView
          style={{flex: 1, backgroundColor: KycTheme.background}}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          nestedScrollEnabled
          showsVerticalScrollIndicator
          bounces
          // flexGrow (not flex) so short pages still fill; content can grow past viewport and scroll.
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: KycTheme.spacing2xl,
            paddingTop: KycTheme.spacingLg,
            paddingBottom: KycTheme.spacing2xl + 40,
          }}>
          <View style={{maxWidth: 390, alignSelf: 'stretch', width: '100%'}}>
            <StepFade stepKey={fadeKey} durationMs={260}>
              <TitleBlock title={title} subtitle={subtitle} />
              {children}
            </StepFade>
          </View>
        </ScrollView>
      </View>
      {showFooter ? <KycSupportFooter /> : null}
    </View>
  );

  if (skipScaffold) {
    return body;
  }

  return (
    <View style={{flex: 1, backgroundColor: KycTheme.white}}>
      <StatusBar barStyle="dark-content" />
      {body}
    </View>
  );
}
