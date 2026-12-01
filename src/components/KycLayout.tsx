import React, {useId, useState} from 'react';
import {
  LayoutChangeEvent,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, {Defs, LinearGradient, Rect, Stop} from 'react-native-svg';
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
  /**
   * Sticky primary actions (Continue / Submit / Confirm) pinned above the support
   * footer so long forms stay scrollable without hiding the CTA.
   */
  stickyFooter?: React.ReactNode | null;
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

/** Soft veil so scrolled form dissolves into the CTA instead of a hard white slab. */
function StickyFadeVeil({width, height}: {width: number; height: number}) {
  const reactId = useId().replace(/:/g, '');
  const gradId = `stickyFade_${reactId}`;
  if (width <= 0 || height <= 0) return null;
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={KycTheme.white} stopOpacity="0" />
          <Stop offset="0.35" stopColor={KycTheme.white} stopOpacity="0.55" />
          <Stop offset="0.7" stopColor={KycTheme.white} stopOpacity="0.92" />
          <Stop offset="1" stopColor={KycTheme.white} stopOpacity="1" />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={width} height={height} fill={`url(#${gradId})`} />
    </Svg>
  );
}

/**
 * Premium sticky CTA: overlays the scroll edge with a soft white dissolve,
 * no border line, light lift shadow — Groww / fintech app feel.
 */
function StickyActionsBar({
  children,
  onHeight,
}: {
  children: React.ReactNode;
  onHeight: (height: number) => void;
}) {
  const [fadeSize, setFadeSize] = useState({w: 0, h: 0});

  const onBarLayout = (e: LayoutChangeEvent) => {
    onHeight(e.nativeEvent.layout.height);
  };

  const onFadeLayout = (e: LayoutChangeEvent) => {
    const {width, height} = e.nativeEvent.layout;
    setFadeSize({w: width, h: height});
  };

  return (
    <View pointerEvents="box-none" style={stickyStyles.overlay} onLayout={onBarLayout}>
      <View pointerEvents="none" style={stickyStyles.fade} onLayout={onFadeLayout}>
        <StickyFadeVeil width={fadeSize.w} height={fadeSize.h} />
      </View>
      <View style={stickyStyles.solid}>
        <View style={stickyStyles.inner}>{children}</View>
      </View>
    </View>
  );
}

const FADE_HEIGHT = 36;

const stickyStyles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 4,
  },
  fade: {
    height: FADE_HEIGHT,
    marginBottom: -1,
  },
  solid: {
    backgroundColor: KycTheme.white,
    paddingHorizontal: KycTheme.spacing2xl,
    paddingTop: 4,
    paddingBottom: 14,
    ...Platform.select({
      ios: {
        shadowColor: '#0F2E2C',
        shadowOpacity: 0.06,
        shadowRadius: 16,
        shadowOffset: {width: 0, height: -6},
      },
      android: {
        // Soft lift without a hard elevation slab.
        elevation: 0,
      },
      default: {},
    }),
  },
  inner: {
    maxWidth: 390,
    width: '100%',
    alignSelf: 'center',
  },
});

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
  stickyFooter = null,
}: KycLayoutProps) {
  const fadeKey = (contentKey ?? '').trim().length > 0 ? contentKey!.trim() : 'kyc-step';
  const hasSticky = stickyFooter != null;
  const [stickyHeight, setStickyHeight] = useState(96);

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
        <View style={{flex: 1}}>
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
              // Overlay CTA — reserve space so last fields clear the dissolve + button.
              paddingBottom: hasSticky
                ? Math.max(stickyHeight + 8, KycTheme.spacing2xl + 48)
                : KycTheme.spacing2xl + 40,
            }}>
            <View style={{maxWidth: 390, alignSelf: 'stretch', width: '100%'}}>
              <StepFade stepKey={fadeKey} durationMs={260}>
                <TitleBlock title={title} subtitle={subtitle} />
                {children}
              </StepFade>
            </View>
          </ScrollView>
          {hasSticky ? (
            <StickyActionsBar onHeight={setStickyHeight}>{stickyFooter}</StickyActionsBar>
          ) : null}
        </View>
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
