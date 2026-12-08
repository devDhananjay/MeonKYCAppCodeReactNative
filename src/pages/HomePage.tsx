/* eslint-disable @typescript-eslint/no-unused-vars */
import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {getAuth, signInWithCredential, GoogleAuthProvider} from '@react-native-firebase/auth';
import {GoogleSignin} from '@react-native-google-signin/google-signin';
import {
  CachesDirectoryPath,
  DocumentDirectoryPath,
  exists,
  mkdir,
  writeFile,
  downloadFile,
  copyFileAssets,
} from '@dr.pogodin/react-native-fs';
import {viewDocument} from '@react-native-documents/viewer';
import {ApiClient} from '../api/apiClient';
import type {HttpResponse} from '../api/http';
import {KycAPI} from '../api/kycApi';
import {fetchPanExportData} from '../api/panApi';
import {SsoAPI} from '../api/ssoApi';
import {
  resolveSsoCredentials,
  hasCompleteSsoCredentials,
  kHideOnboardingFormFooter,
} from '../sso/ssoTempCredentialsGate';
import {
  FormFieldWidget,
  commitPendingDateInputs,
  handleTapOutsideForDateInputs,
} from '../components/FormFieldWidget';
import {AadharImagePreview} from '../components/AadharImagePreview';
import {PanConfirmCard, PanFormCard} from '../components/PanConfirmCard';
import {AadhaarAddressConfirmCard} from '../components/AadhaarAddressConfirmCard';
import {
  getAndroidSimPhoneNumbers,
  requestAndroidPhoneNumberHint,
} from '../native/phoneHint';
import {OtpResendControls} from '../components/OtpVerifySection';
import {ExpansionTile} from '../components/ExpansionTile';
import {BpWealthTariffPdfPreviewDialog} from '../components/BpWealthTariffPdfPreviewDialog';
import {Spinner, IconButton} from '../components/Spinner';
import {goTo, navigationRef} from '../navigation/router';
import {isPickedFile} from '../types/pickedFile';
import type {PickedFile} from '../types/pickedFile';
import {MaterialColors} from '../theme/kycTheme';
import {base64ToBytes, utf8Decode} from '../utils/base64';
import {DefaultFirebaseOptions} from '../config/firebaseOptions';
import {KycLayout} from '../components/KycLayout';
import {KycCompletionCard} from '../components/KycCompletionCard';
import {KycStepperBar} from '../components/KycStepperBar';
import {KycNoteBox} from '../components/KycNoteBox';
import {Loader} from '../components/Loader';
import {NomineeStepSection, OptOutDeclarationDialog} from '../components/NomineeStepSection';
import {OtpVerifySection} from '../components/OtpVerifySection';
import {SegmentsSelection} from '../components/SegmentsSelection';
import {BrokeragePlanDialog} from '../components/BrokeragePlanDialog';
import {TermsConditionsPopover} from '../components/TermsConditionsPopover';
import {MaterialIcon} from '../components/MaterialIcon';
import {ElevatedButton, OutlinedButton, TextButton, KycCheckbox} from '../components/MaterialButtons';
import {AlertDialogView} from '../components/AlertDialogView';
import {EnvConfig} from '../config/env';
import {useConditionalForm} from '../hooks/conditionalForm';
import {useConnectivityRead} from '../services/connectivityController';
import {persistAuthTokensFromBody} from '../services/authSession';
import {StorageService} from '../services/storageService';
import {ensureFreshAccessToken} from '../api/interceptor';
import {useAppStore} from '../store/appStore';
import {KycTheme} from '../theme/kycTheme';
import {figmaTitleForStep} from '../theme/figmaTitles';
import {resolveOtpLengthFromField} from '../utils/otpLength';
import {
  friendlyApiErrorMessage,
  invalidPanUserFacingMessage,
  isMultipleTabsSessionError,
  kPdfDocumentEncryptedUserMessage,
} from '../utils/apiErrorMessage';
import * as CF from '../utils/conditionalFlow';
import * as FV from '../utils/fieldValidators';
import * as KD from '../utils/kycDateUtils';
import {AnyMap, delay, isMap, toStr, toStrOrNull, intTryParse} from '../utils/dartHelpers';
import {debugPrint} from '../utils/debug';
import {encodeComponent, uriTryParse} from '../utils/dartUri';
import {Fluttertoast} from '../utils/toast';
import type {AppStore} from '../store/appStore';

interface Props {
  company: string;
  workflowName: string;
  queryParams?: Record<string, string>;
}

const EMPTY_QUERY: Record<string, string> = {};

const RED_700 = '#D32F2F';
const GREEN_700 = '#388E3C';
const GREEN_300 = '#81C784';
const GREEN_900 = '#1B5E20';
const YELLOW_50 = '#FFFDE7';
const YELLOW_200 = '#FFF59D';
const YELLOW_900 = '#F57F17';

/**
 * Unauth get-workflow-details: `position` is often canvas `{x,y}`, not the step id.
 * Step key lives in `name` / `data.label` (e.g. "mobile").
 */
function resolveUnauthWorkflowStep(workflow: AnyMap | null | undefined): {
  position: string;
  pageLabel: string;
} {
  if (!isMap(workflow)) return {position: '', pageLabel: ''};
  const labelRaw =
    (isMap(workflow.data) ? toStrOrNull(workflow.data.label) : null) ?? toStrOrNull(workflow.name) ?? '';
  const pageLabel = labelRaw.trim().toLowerCase();
  const rawPos = workflow.position;
  let position = '';
  if (typeof rawPos === 'string' && rawPos.trim().length > 0) {
    position = rawPos.trim().toLowerCase();
  } else {
    const name = toStrOrNull(workflow.name)?.trim() ?? '';
    position = (name.length > 0 ? name : pageLabel).toLowerCase();
  }
  return {position, pageLabel};
}
const GREY_600 = '#757575';
const GREY_700 = '#616161';
const ORANGE_400 = '#FFA726';
const BP_WEALTH_TARIFF_PDF_ANDROID_ASSET = 'bpwealth_tariff_plan.pdf';
/** Temporarily hide View Brokerage Plan + segments brokerage gate. Flip to true to restore. */
const kShowViewBrokeragePlan = false;
/**
 * Stepper UI is off — never await stepper API during loadWorkflow.
 * That call was hanging ~45s and kept "Setting up your KYC journey..." spinning.
 */
const kShowKycStepper = false;

type Timer = ReturnType<typeof setTimeout> | null;

/** Exchange / product segment checkboxes only (NSE/BSE/MCX/MF/… — not declarations). */
function isSegmentOptionCheckboxField(f: AnyMap): boolean {
  if ((toStrOrNull(f.type) ?? '').toLowerCase() !== 'checkbox') return false;
  const n = (toStrOrNull(f.name) ?? '').toLowerCase();
  const d = (toStrOrNull(f.displayName) ?? '').toLowerCase();
  if (n.length === 0) return false;
  if (n === 'brokerage_plan' || n.includes('brokerage')) return false;
  if (isSegmentDeclarationCheckboxField(f)) return false;
  // Product / exchange style options (StockKart + Groww naming).
  const blob = `${n} ${d}`;
  return (
    /\bnse\b/.test(blob) ||
    /\bbse\b/.test(blob) ||
    /\bmcx\b/.test(blob) ||
    n.includes('nse_') ||
    n.includes('bse_') ||
    n.includes('_cash') ||
    n.includes('_fo') ||
    n.includes('_currency') ||
    n.includes('_commodity') ||
    n.includes('slbm') ||
    n === 'mf' ||
    n.includes('mutual') ||
    d.includes('mutual fund') ||
    d.includes('cash') ||
    d.includes('equity') ||
    d.includes('f&o') ||
    d.includes('fno') ||
    d.includes('derivative') ||
    d.includes('commodit') ||
    d.includes('currency') ||
    d.includes('debt') ||
    /\bmcx\b/.test(d)
  );
}

/** Declarations on segments step (PEP, FATCA, ECN, running account, … — not exchange options). */
function isSegmentDeclarationCheckboxField(f: AnyMap): boolean {
  if ((toStrOrNull(f.type) ?? '').toLowerCase() !== 'checkbox') return false;
  const n = (toStrOrNull(f.name) ?? '').toLowerCase();
  const d = (toStrOrNull(f.displayName) ?? '').toLowerCase();
  if (n.length === 0) return false;
  if (n === 'brokerage_plan' || n.includes('brokerage')) return false;
  const blob = `${n} ${d}`;
  if (
    n === 'politically_exposed' ||
    n === 'pep' ||
    n.includes('politically_exposed') ||
    n.includes('political_exposed') ||
    d.includes('politically exposed') ||
    d.includes('political exposed')
  ) {
    return true;
  }
  return (
    n.includes('fatca') ||
    n.includes('crs') ||
    n.includes('ecn') ||
    n.includes('running_account') ||
    n.includes('runningaccount') ||
    n.includes('regulatory') ||
    n.includes('declaration') ||
    n.includes('authorisation') ||
    n.includes('authorization') ||
    d.includes('fatca') ||
    d.includes('crs') ||
    d.includes('ecn') ||
    d.includes('running account') ||
    d.includes('regulatory') ||
    d.includes('sebi') ||
    d.includes('declaration') ||
    d.includes('authorisation') ||
    d.includes('authorization') ||
    d.includes('communications on email') ||
    (blob.includes('politically') && blob.includes('expos'))
  );
}

/** Instance fields of Flutter's `_HomePageState`. */
function createFields() {
  return {
    mounted: true,
    submitLoading: false,
    /** While submit is in flight, keep the previous step's fields/values on screen. */
    submitFrozenPage: null as AnyMap | null,
    submitFrozenFormSnapshot: null as AnyMap | null,
    submitFrozenContext: null as AnyMap | null,
    resendOtpLoading: false,
    /** Bumped after successful resend so OtpVerifySection restarts cooldown/expiry timers. */
    otpResendTimerEpoch: 0,
    /** Bumped on invalid OTP so digit boxes clear without resetting resend cooldown. */
    otpInputClearEpoch: 0,
    /** Sticky OTP Continue — mirrored from OtpVerifySection progress. */
    otpStickyValue: '',
    otpStickyCanSubmit: false,
    webViewTransitionActive: false,
    logoutLoading: false,
    /**
     * Non-null when an API call fails while we're returning from WebView.
     * Triggers the retry UI instead of the old step's form UI.
     */
    webViewReturnError: null as string | null,
    /** True while loadWorkflow() is actively running — prevents concurrent calls. */
    loadWorkflowActive: false,
    /** Message shown in the partial loader during WebView return flow. */
    returnFlowMessage: 'Loading your next step...',
    /** One-shot timers: 5 s → slow-network message, 20 s → show retry UI. */
    returnFlowWatchdogTimer: null as Timer,
    /** 5 s periodic: auto-retries loadWorkflow() if stuck with no active call. */
    returnFlowPollingTimer: null as ReturnType<typeof setInterval> | null,
    refreshLoading: false,
    backLoading: false,
    submitError: '',
    submitSuccess: '',
    /** PAN step (`pan10`): last `kyc-post-v2` `msg` / `message` from API (shown on form). */
    panStepApiFeedback: '',
    panStepApiFeedbackIsError: false,
    /** PAN export-data fallback when DigiLocker / context did not prefill PAN+DOB. */
    panExportLoading: false,
    panExportLastPan: null as string | null,
    panExportStepKey: null as string | null,
    /** Bumped after export-data fill so TextInputs remount with new values. */
    panExportUiEpoch: 0,
    /** Guarantees UI shows export-data values even if coalesce/seed fights formData. */
    panExportDisplayOverride: null as Record<string, string> | null,
    /** Web-style Confirm PAN: false = review card; true = editable inputs after "No, Edit PAN". */
    panConfirmEditMode: false,
    /** DigiLocker / KRA address confirm: false = UIDAI card; true = field list after "No, Edit". */
    digilockerConfirmEditMode: false,
    addressConfirmEditMode: false,
    /**
     * After KRA "No, Edit" save, confirm card must show the edited address.
     * get-context redirect often wipes formData / returns empty fields and would
     * otherwise fall back to the stale DigiLocker UIDAI blob.
     */
    addressConfirmDisplayOverride: null as string | null,
    /**
     * kyc-post already succeeded (e.g. OTP verify) but get-context failed (502/429).
     * Re-POST would cause "Session overlap / another tab" — only refresh context.
     */
    postSubmitContextPending: false,
    /** Only wipe leftover OTP JWT once per HomePage mount (true cold start). */
    coldStartOtpResetDone: false,
    termsAccepted: true, // Terms & Conditions checkbox (mobile step) — auto-selected
    showTermsError: false, // Show validation message under T&C checkbox
    /** Mobile step: auto-tick Terms & Conditions once per visit. */
    mobileTermsAutoSelectedStepKey: null as string | null,
    /** Android: one-shot SIM auto-fill + Phone Number Hint on login. */
    mobilePhoneHintStepKey: null as string | null,
    mobilePhoneHintBusy: false,
    /** Nominee landing: ensure No + opt-out checkbox ticked once per visit. */
    nomineeLandingDefaultsStepKey: null as string | null,
    /** `nominee_percentage` step: auto-fill shares to 100% once per visit. */
    nomineePercentageDefaultsStepKey: null as string | null,
    showMobileError: false, // Show error below mobile input when invalid on submit
    googleSignInLoading: false,
    /** Next email-step continue must send isgooglesignin=yes + googlesigninmail. */
    googleSignInSubmitPending: false,
    /** Google profile display name → backend `customer_name1`. */
    persistedGoogleCustomerName: null as string | null,
    /** One fetch of `/api/user-details` per DigiLocker step visit (fresh Aadhaar photo URL). */
    digilockerUserDetailsFetchStarted: false,
    /** One-shot guard: if we already attempted SSO for this widget instance, don't retry on rebuild. */
    ssoAttempted: false,
    ssoInProgress: false,
    navigatingToKycCompleted: false,
    /**
     * Kept when rehydrating after get-context (see `handleSubmitResponse`): `mobile_otp`
     * resend + header text still know the number (get-context fields often omit it).
     */
    persistedMobileDigitsForOtp: null as string | null,
    persistedEmailForOtp: null as string | null,
    /**
     * STOCKART `api_review_edit_page` often stays on `mobile_otp`/`email_otp` after Change.
     * Enter local edit mode so the user can update destination + resend OTP (web inline Edit).
     */
    otpEditDestination: null as 'mobile' | 'email' | null,
    otpEditDraft: '',
    /** Segments step only: user must open brokerage dialog and tap Done — never default-apply. */
    segmentsBrokerageStepKey: null as string | null,
    segmentsBrokerageUserConfirmed: false,
    segmentsBpDefaultsStepKey: null as string | null,
    /**
     * otpLength from Send-OTP fields (e.g. email.otpLength=4, mobile_number.otpLength=6).
     * get-context OTP verify pages often omit length — keyed by otpField / module name.
     */
    cachedOtpLengthByTarget: {} as Record<string, number>,
    /** Last good authenticated step — avoids flashing unauth "Start your KYC" during get-context. */
    cachedAuthenticatedPageFields: null as any,
    cachedPageTitle: null as string | null,
    cachedPosition: null as string | null,
    /** Sticky header step name — stays visible during submit until the next step is synced. */
    headerDisplayPosition: null as string | null,
    /** Set when user picks Yes on tax residency; cleared only after they select No. */
    fatcaTaxResidencyMustPickNo: false,
    lastReconnectToken: 0,
    /** Prevents post-frame form sync from re-running on every rebuild (same step). */
    activeFieldsSyncKey: null as string | null,
    /** Max-3 product: auto-submit through unwanted additional_nominee* steps. */
    autoSkipAdditionalNomineeDepth: 0,
    /** Bridge `continue` step: auto-click submit once per page id; keep loader on screen. */
    continueAutoSubmitKey: null as string | null,
    continueAutoSubmitDepth: 0,
    autoSubmittingContinue: false,
    /** Flutter BP: allow at most one RPD WebView reopen after payment success. */
    rpdSuccessReopenDone: false,
    // ---- State that Flutter kept in local dialog routes (modals here are state-driven) ----
    fatcaModalVisible: false,
    ddpiModalVisible: false,
    optOutDeclarationVisible: false,
    pennyDialog: null as null | {
      title: string;
      message: string;
      isVerifiedSuccess: boolean;
      resolve: (v: 'save' | 'retake' | null) => void;
    },
    termsModalVisible: false,
    termsPopoverAnchorY: null as number | null,
    brokeragePlanDialogVisible: false,
    tariffPdfPreviewVisible: false,
    bpWealthTariffPdfOpening: false,
    /** Latest `FutureBuilder<bool>(StorageService.hasAccessToken())` value. */
    isAuthenticated: false,
  };
}

/** Port of lib/pages/home_page.dart (`HomePage` + `_HomePageState`). */
export function HomePage(props: Props) {
  const queryParams = props.queryParams ?? EMPTY_QUERY;
  const store = useAppStore();
  const connectivity = useConnectivityRead();
  const formNotifier = useConditionalForm();
  const [h] = useState(() => createFields());
  const [, setTick] = useState(0);
  const rerender = () => {
    if (h.mounted) setTick(t => t + 1);
  };
  /** Flutter `setState(() { ... })`. */
  const setState = (fn?: () => void) => {
    fn?.();
    rerender();
  };
  const {height: windowHeight} = useWindowDimensions();
  const termsLinkRef = useRef<View>(null);
  const widget = props;
  const mounted = () => h.mounted;
  /** Mirrors `widget.queryParams.entries.map(...).join('&')` building (`?a=b&c=d`). */
  const queryStringOf = (m: Record<string, string>): string => {
    const entries = Object.entries(m);
    return entries.length === 0
      ? ''
      : `?${entries.map(([k, v]) => `${k}=${encodeComponent(v)}`).join('&')}`;
  };

  const responseIndicatesKycCompleted = (response: any): boolean => {
    return isMap(response) && response.is_admin === true;
  };

  async function navigateToKycCompletedIfNeeded(s: AppStore): Promise<void> {
    if (!mounted() || !responseIndicatesKycCompleted(s.fieldsWithAuth)) {
      return;
    }
    if (h.navigatingToKycCompleted) return;

    h.navigatingToKycCompleted = true;
    if (mounted()) rerender();

    debugPrint('[HomePage] Navigating to KYC completed page (is_admin=true)');
    try {
      await s.fetchUserDetails();
      if (!mounted()) return;
      if (s.userDetails != null) {
        goTo(`/${widget.company}/${widget.workflowName}/completed`);
        return;
      }
      debugPrint(`[HomePage] KYC completed but user details missing: ${s.errorUserDetails}`);
      if (mounted()) {
        Fluttertoast.showToast({msg: 'Error loading completion details', gravity: 'TOP'});
      }
    } finally {
      if (mounted() && s.userDetails == null) {
        h.navigatingToKycCompleted = false;
        rerender();
      }
    }
  }

  function onInternetRestored(): void {
    if (!mounted()) return;
    if (connectivity.reconnectToken === h.lastReconnectToken) return;
    h.lastReconnectToken = connectivity.reconnectToken;
    if (!connectivity.isConnected) return;
    debugPrint('[HomePage] Internet restored — refreshing workflow');
    void refreshAfterInternetRestored();
  }

  async function refreshAfterInternetRestored(): Promise<void> {
    if (!mounted()) return;
    const queryString = queryStringOf(queryParams);
    const hasToken = await StorageService.hasAccessToken();
    if (!hasToken) {
      void loadWorkflow();
      return;
    }
    const ok = await fetchContextAndRecoverIfNeeded(store, queryString);
    if (!mounted() || !ok) return;
    if (responseIndicatesKycCompleted(store.fieldsWithAuth)) {
      await navigateToKycCompletedIfNeeded(store);
      return;
    }
    const response = store.fieldsWithAuth;
    if (isMap(response)) {
      const ctx = isMap(response.context) ? response.context : null;
      const designTemplate = toStrOrNull(ctx?.design_template);
      if (designTemplate != null && designTemplate.includes('-')) {
        const parts = designTemplate.split('-');
        if (parts.length >= 2 && kShowKycStepper) {
          // Never block internet-restore refresh on stepper metadata.
          void store.fetchStepperWorkflow(widget.workflowName, parts[1]);
        }
      }
    }
    const activeFields = getActiveFields(store);
    const fieldList = (activeFields?.fields as any[] | null | undefined) ?? [];
    formNotifier.updateFields(fieldList, activeFields?.conditionalFlow as any[] | null | undefined, {
      fieldsWithAuth: store.fieldsWithAuth,
    });
    if (mounted()) rerender();
  }

  // ---------- Return-flow timer helpers ----------

  /**
   * Starts a two-stage watchdog (5 s → slow-network msg, 20 s → retry UI)
   * and a background 5-second polling timer that auto-retries when not active.
   */
  function startReturnFlowTimers(): void {
    if (h.returnFlowWatchdogTimer != null) clearTimeout(h.returnFlowWatchdogTimer);
    if (h.returnFlowPollingTimer != null) clearInterval(h.returnFlowPollingTimer);

    // Stage 1 – 5 seconds: update loading message
    h.returnFlowWatchdogTimer = setTimeout(() => {
      if (!mounted()) return;
      setState(() => {
        h.returnFlowMessage = 'This is taking longer than usual, please wait...';
      });
      debugPrint('[HomePage] Return-flow: slow-network message shown');

      // Stage 2 – 15 more seconds (20 s total): show retry UI
      h.returnFlowWatchdogTimer = setTimeout(() => {
        if (!mounted()) return;
        if (!store.isReturningFromWebView || h.webViewReturnError != null) {
          return;
        }
        if (h.loadWorkflowActive) {
          debugPrint('[HomePage] Return-flow watchdog: still loading, waiting...');
          return;
        }
        if (shouldOpenRedirectImmediately(store.fieldsWithAuth)) {
          debugPrint('[HomePage] Return-flow watchdog: redirect ready — opening WebView');
          void loadWorkflow();
          return;
        }
        debugPrint('[HomePage] Return-flow watchdog fired — showing retry UI');
        setState(() => {
          h.webViewReturnError =
            'Connection is taking too long. Please check your network and try again.';
          h.returnFlowMessage = 'Loading your next step...';
        });
      }, 15000);
    }, 5000);

    // Background poll every 5 seconds: auto-retry if no active call and still stuck
    h.returnFlowPollingTimer = setInterval(() => {
      if (!mounted()) {
        if (h.returnFlowPollingTimer != null) clearInterval(h.returnFlowPollingTimer);
        h.returnFlowPollingTimer = null;
        return;
      }
      if (!store.isReturningFromWebView) {
        if (h.returnFlowPollingTimer != null) clearInterval(h.returnFlowPollingTimer);
        h.returnFlowPollingTimer = null;
        return;
      }
      if (!h.loadWorkflowActive) {
        debugPrint('[HomePage] Return-flow polling: auto-retrying (no active call, still returning)');
        store.clearAuthError();
        if (h.webViewReturnError != null) {
          setState(() => {
            h.webViewReturnError = null;
            h.returnFlowMessage = 'Loading your next step...';
          });
        }
        void loadWorkflow();
      }
    }, 5000);
  }

  function stopReturnFlowTimers(): void {
    if (h.returnFlowWatchdogTimer != null) clearTimeout(h.returnFlowWatchdogTimer);
    h.returnFlowWatchdogTimer = null;
    if (h.returnFlowPollingTimer != null) clearInterval(h.returnFlowPollingTimer);
    h.returnFlowPollingTimer = null;
  }

  // ------------------------------------------------
  function leadQueryParam(keys: string[]): string {
    const qp = queryParams;
    for (const key of keys) {
      const direct = qp[key];
      if (direct != null && direct.trim().length > 0) return direct.trim();
      const lower = key.toLowerCase();
      for (const [k, v] of Object.entries(qp)) {
        if (k.toLowerCase() === lower && v.trim().length > 0) {
          return v.trim();
        }
      }
    }
    return '';
  }

  async function recoverInvalidSessionViaSso(
    s: AppStore,
    opts: {force?: boolean} = {},
  ): Promise<boolean> {
    if (!opts.force && !s.invalidUserSession) return false;
    debugPrint('[HomePage] Invalid session — clearing token and loading unauth workflow step');
    await StorageService.clearAuthTokens();
    s.clearLoadErrors();
    clearAuthenticatedStepCache();
    h.ssoAttempted = true;
    h.ssoInProgress = false;
    // Do not auto-SSO: that resumes the previous mobile into mobile_otp even after
    // the backend entry was deleted. Load get-workflow-details instead.
    StorageService.setSsoAutoLoginEnabled(false);
    if (!mounted()) return false;
    await s.fetchWorkflowFields(widget.company, widget.workflowName);
    return isMap(s.fields);
  }

  function isStaleSessionTransportError(message: string | null | undefined): boolean {
    const lower = (message ?? '').toLowerCase();
    return (
      lower.includes('took too long') ||
      lower.includes('timeout') ||
      lower.includes('timed out') ||
      lower.includes('unable to reach') ||
      lower.includes('network request failed') ||
      lower.includes('check your internet connection') ||
      lower.includes('check your connection')
    );
  }

  /** get-user often returns FPR=`{special_json:{msg:"OTP set"}}` with no page fields. */
  function isOtpSetLoginSignal(body: AnyMap | null, fpr: AnyMap | null): boolean {
    const special =
      (isMap(fpr) && isMap(fpr.special_json) ? fpr.special_json : null) ??
      (isMap(body) && isMap(body.special_json) ? body.special_json : null);
    const blob = `${toStr(special?.msg)} ${toStr(body?.msg)} ${toStr(fpr?.msg)}`.toLowerCase();
    return (
      blob.includes('otp set') ||
      blob.includes('otp sent') ||
      blob.includes('otp generated') ||
      blob.includes('successfully logged in')
    );
  }

  /**
   * After "Session overlap / another tab" from kyc-post: keep JWT,
   * pull latest get-context and continue from that step (do not leave user stuck).
   */
  async function recoverFromSessionOverlap(s: AppStore): Promise<void> {
    debugPrint('[HomePage] Session overlap — refreshing latest step via get-context');
    Fluttertoast.showToast({
      msg: h.postSubmitContextPending
        ? 'Step already saved. Loading your next screen…'
        : 'Refreshing your latest step…',
      gravity: 'TOP',
    });
    try {
      s.clearLoadErrors();
      // Overlap often follows a successful post + failed get-context. Retry with
      // backoff — hammering immediately after 502 triggers 429 rate limits.
      let ok = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt > 0) {
          const wait = 800 * attempt;
          debugPrint(`[HomePage] overlap recover get-context retry ${attempt} after ${wait}ms`);
          await delay(wait);
        }
        if (!mounted()) return;
        s.clearLoadErrors();
        await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '', {
          timeoutMs: 25_000,
        });
        if (!mounted()) return;
        if (isMap(s.fieldsWithAuth) && s.errorWithAuth == null) {
          ok = true;
          break;
        }
        if (!isTransientContextError(s.errorWithAuth) && !isMultipleTabsSessionError(s.errorWithAuth)) {
          break;
        }
      }
      if (ok) {
        h.postSubmitContextPending = false;
        h.activeFieldsSyncKey = null;
        await applyFreshStepAfterSuccessfulSubmit(s);
        clearSubmitFreeze();
        setState(() => {
          h.submitLoading = false;
        });
        await checkAndHandleRedirect(s);
        Fluttertoast.showToast({
          msg: 'Continue from your latest step',
          gravity: 'TOP',
        });
        return;
      }
    } catch (e) {
      debugPrint(`[HomePage] recoverFromSessionOverlap failed: ${e}`);
    }
    if (!mounted()) return;
    Fluttertoast.showToast({
      msg: 'Could not refresh your progress. Please wait a moment and try again.',
      gravity: 'TOP',
    });
    clearSubmitFreeze();
    setState(() => {
      h.submitLoading = false;
    });
  }

  /**
   * When get-context hangs after a successful Send OTP, still open the OTP screen
   * so the user can enter the SMS code (resend/get-context can catch up later).
   */
  function synthesizeLoginOtpContext(kind: 'mobile' | 'email'): AnyMap {
    const position = kind === 'mobile' ? 'mobile_otp' : 'email_otp';
    const cacheKeys =
      kind === 'mobile'
        ? ['otp', 'mobile_otp', 'mobile_number', 'mobile']
        : ['otp', 'email_otp', 'email'];
    let otpLen = kind === 'mobile' ? 6 : 4;
    for (const k of cacheKeys) {
      const cached = h.cachedOtpLengthByTarget[k];
      if (cached != null && cached >= 4 && cached <= 8) {
        otpLen = cached;
        break;
      }
    }
    return {
      success: true,
      context: {
        position,
        page: {
          id: kind === 'mobile' ? '2' : '3',
          name: position,
          data: {label: position},
          fields: [
            {
              name: 'otp',
              type: 'otp',
              validation: 'otp',
              displayName: 'OTP',
              otpLength: otpLen,
              size: otpLen,
              setOtp: true,
            },
          ],
        },
      },
    };
  }

  async function fetchContextAndRecoverIfNeeded(s: AppStore, queryString: string): Promise<boolean> {
    await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, queryString);
    if (!mounted()) return false;

    // Backend may still report "multiple tabs" — keep JWT and retry get-context once.
    const multiTabsRaw = `${s.errorWithAuth ?? ''} ${s.lastGetContextRawBody ?? ''}`;
    if (!isMap(s.fieldsWithAuth) && isMultipleTabsSessionError(multiTabsRaw)) {
      debugPrint('[HomePage] get-context multiple-tabs/session-elsewhere — retry once with same token');
      if (!mounted()) return false;
      s.clearLoadErrors();
      await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, queryString);
      if (!mounted()) return false;
    }

    // Timeout/network on refresh while we already have a step cached (e.g. detailspan):
    // keep the journey — do NOT wipe tokens (that was kicking users to OTP/login).
    if (
      isMap(s.fieldsWithAuth) &&
      s.errorWithAuth != null &&
      isTransientContextError(s.errorWithAuth)
    ) {
      debugPrint(
        '[HomePage] get-context transient error but cached step still valid — keeping session',
      );
      s.clearLoadErrors();
      return true;
    }

    // Transient get-context fail with no cached step: KEEP token (refresh must not → login).
    if (
      !isMap(s.fieldsWithAuth) &&
      (await StorageService.hasAccessToken()) &&
      (isTransientContextError(s.errorWithAuth) || isStaleSessionTransportError(s.errorWithAuth)) &&
      !s.isReturningFromWebView &&
      !s.rpdSuccessReturn
    ) {
      debugPrint(
        `[HomePage] get-context transient/timeout with no cached step — keeping token (err=${s.errorWithAuth})`,
      );
      return false;
    }

    if (s.invalidUserSession) {
      // After RPD/payment WebView return, do not clear tokens → login screen.
      // Keep the return/retry UI so the user can refresh without losing the journey.
      if (s.isReturningFromWebView || s.rpdSuccessReturn) {
        debugPrint(
          '[HomePage] Invalid session during WebView/RPD return — not clearing to login',
        );
        return false;
      }
      const recovered = await recoverInvalidSessionViaSso(s);
      if (!mounted()) return false;
      // Unauth workflow loaded — callers should treat this as no authenticated context.
      return recovered ? false : false;
    }
    return isMap(s.fieldsWithAuth);
  }

  async function trySsoLoginIfNeeded(s: AppStore): Promise<boolean> {
    if (h.ssoAttempted || h.ssoInProgress) return h.ssoAttempted;

    if (await StorageService.hasAccessToken()) {
      debugPrint('[HomePage] SSO skipped — access token already present');
      h.ssoAttempted = true;
      return true;
    }

    const creds = resolveSsoCredentials();
    const mobileNumber = creds.mobileNumber;
    const email = creds.email;

    // Only SSO when both mobile + email are provided; otherwise start from mobile number step.
    if (!hasCompleteSsoCredentials(creds)) {
      debugPrint(
        `[HomePage] SSO skipped — need both mobile and email (mobile=${mobileNumber.length > 0} email=${email.length > 0}); starting mobile flow`,
      );
      h.ssoAttempted = true;
      return false;
    }

    if (mounted()) {
      setState(() => {
        h.ssoInProgress = true;
      });
    } else {
      h.ssoInProgress = true;
    }
    try {
      debugPrint(`[HomePage] SSO credentials mobile=${mobileNumber} email=${email}`);
      debugPrint('[HomePage] No access token - attempting SSO login...');

      const tokens = await SsoAPI.getSsoRouteTokens({
        company: widget.company,
        workflowName: widget.workflowName,
        mobileNumber,
        email,
        firstName: leadQueryParam(['firstname', 'first_name', 'FirstName']),
        ageGroup: leadQueryParam(['age_group', 'mx_Lead_Age_Group']),
      });

      if (tokens == null) {
        debugPrint('[HomePage] SSO token fetch failed - fallback to OTP flow');
        return false;
      }

      await persistAuthTokensFromBody({
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
      });
      await StorageService.setAuthSuccess('true');

      // Safety fallback in case backend still returns an OTP step.
      h.persistedMobileDigitsForOtp = mobileNumber;
      h.persistedEmailForOtp = email;

      s.clearAuthError();
      debugPrint('[HomePage] SSO tokens stored successfully');

      // Give backend a moment to persist session before first get-context (avoids intermittent 500).
      await delay(600);
      return true;
    } catch (e) {
      debugPrint(`[HomePage] SSO login exception: ${e}`);
      return false;
    } finally {
      if (mounted()) {
        setState(() => {
          h.ssoInProgress = false;
          h.ssoAttempted = true;
        });
      } else {
        h.ssoInProgress = false;
        h.ssoAttempted = true;
      }
    }
  }

  async function loadWorkflow(opts: {force?: boolean} = {}): Promise<void> {
    // Prevent concurrent calls — a second call while one is in flight is a no-op.
    // `force` is for Try Again / header refresh after a stuck guard (unmounted finally).
    if (h.loadWorkflowActive && !opts.force) {
      debugPrint('[HomePage] _loadWorkflow already running, skipping duplicate call');
      return;
    }
    if (!mounted()) return;
    // Set synchronously before any notifyListeners so clearing errors does not flash old UI.
    h.loadWorkflowActive = true;
    h.digilockerUserDetailsFetchStarted = false;
    if (mounted()) rerender();

    debugPrint(`[HomePage] _loadWorkflow START: ${widget.company} / ${widget.workflowName}`);
    debugPrint(`[HomePage] _loadWorkflow queryParams: ${toStr(queryParams)}`);
    const s = store;
    // Tracks whether we navigated away inside this call so the finally block
    // knows not to prematurely clear isReturningFromWebView.
    let navigatingAway = false;

    // Start watchdog + polling timers only when in the WebView return flow.
    if (s.isReturningFromWebView) startReturnFlowTimers();

    try {
      s.setParams({company: widget.company, workflowName: widget.workflowName});
      let hasToken = await StorageService.hasAccessToken();
      debugPrint(`[HomePage] _loadWorkflow hasToken=${hasToken}`);

      // Auto-SSO only when both mobile + email are set; otherwise start from mobile number.
      const hasSsoCreds = hasCompleteSsoCredentials();
      const shouldTrySso =
        !h.ssoAttempted &&
        StorageService.ssoAutoLoginEnabled &&
        hasSsoCreds &&
        !s.isReturningFromWebView &&
        !hasToken;
      if (shouldTrySso) {
        debugPrint(`[HomePage] First-load: forcing SSO attempt (hasToken=${hasToken})`);
        // Do not set _submitLoading — SSO dialog is separate; avoids Processing under modal.
        const ssoOk = mounted() ? await trySsoLoginIfNeeded(s) : false;
        hasToken = hasToken || ssoOk;
      } else if (!h.ssoAttempted) {
        debugPrint(
          `[HomePage] Skipping auto-SSO (returnFromWebView=${s.isReturningFromWebView}, ssoAutoEnabled=${StorageService.ssoAutoLoginEnabled}, hasSsoCreds=${hasSsoCreds})`,
        );
        h.ssoAttempted = true;
      }

      if (hasToken) {
        // Soft refresh before get-context so an near-expired access JWT does not force login.
        try {
          await ensureFreshAccessToken();
        } catch (e) {
          debugPrint(`[HomePage] ensureFreshAccessToken before get-context: ${e}`);
        }
        // Flutter BP: pass Digio/query params as-is (success, tr_id, transaction_id, …).
        const queryString = queryStringOf(queryParams);

        await fetchContextAndRecoverIfNeeded(s, queryString);

        const stillHasToken = await StorageService.hasAccessToken();
        const hasAuthContext =
          isMap(s.fieldsWithAuth) || h.cachedAuthenticatedPageFields != null;

        // Token cleared / session invalid → show unauth workflow current step.
        // Never do this while returning from RPD/WebView — that flashes the login screen
        // right after payment instead of advancing to the next KYC step.
        if (!stillHasToken || !hasAuthContext) {
          if (s.isReturningFromWebView || s.rpdSuccessReturn || isRpdSuccessCompletionReturn()) {
            debugPrint(
              '[HomePage] Auth/context missing during WebView/RPD return — keeping return UI (not login)',
            );
            setState(() => {
              h.webViewReturnError = friendlyApiErrorMessage(
                s.errorWithAuth ?? 'Something went wrong after payment. Please try again.',
              );
            });
            return;
          }

          // 502/429/"temporarily busy" ≠ expired token. Keep JWT and show Try Again.
          if (stillHasToken && isTransientContextError(s.errorWithAuth)) {
            debugPrint(
              `[HomePage] get-context transient fail (err=${s.errorWithAuth}) — keeping token, not login`,
            );
            h.isAuthenticated = true;
            debugPrint('[HomePage] _loadWorkflow DONE (token kept, retry UI)');
            return;
          }

          // Real auth failure only (invalid user / 401). Never wipe on infra blips.
          if (stillHasToken && s.invalidUserSession) {
            debugPrint(
              `[HomePage] get-context invalid session (err=${s.errorWithAuth ?? 'n/a'}) — clearing for login`,
            );
            await KycAPI.clearJourneySession(widget.company, widget.workflowName);
            clearAuthenticatedStepCache();
            h.isAuthenticated = false;
            await delay(300);
            s.clearLoadErrors();
            if (!isMap(s.fields)) {
              await s.fetchWorkflowFields(widget.company, widget.workflowName);
            }
            debugPrint(`[HomePage] _loadWorkflow DONE (unauth fallback), store.error=${s.error}`);
            return;
          }

          if (stillHasToken) {
            debugPrint(
              `[HomePage] get-context failed without context (err=${s.errorWithAuth ?? 'n/a'}) — keeping token for Try Again`,
            );
            h.isAuthenticated = true;
            debugPrint('[HomePage] _loadWorkflow DONE (token kept, no context yet)');
            return;
          }

          s.clearLoadErrors();
          if (!isMap(s.fields)) {
            await s.fetchWorkflowFields(widget.company, widget.workflowName);
          }
          debugPrint(`[HomePage] _loadWorkflow DONE (unauth fallback), store.error=${s.error}`);
          return;
        }

        // True cold start only: leftover JWT parked on OTP with no in-progress Send OTP.
        // Never wipe mid-journey (OTP just verified + get-context 502/429 looked like
        // "another tab" after a forced reload cleared the session).
        if (
          !h.coldStartOtpResetDone &&
          !opts.force &&
          !h.postSubmitContextPending &&
          !s.isReturningFromWebView &&
          !s.rpdSuccessReturn &&
          !isRpdSuccessCompletionReturn() &&
          (h.persistedMobileDigitsForOtp == null || h.persistedMobileDigitsForOtp.length < 10) &&
          (h.persistedEmailForOtp == null || !h.persistedEmailForOtp.includes('@'))
        ) {
          const bootCtx =
            isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
          const bootPos = (toStrOrNull(bootCtx?.position) ?? '').toLowerCase();
          const stuckOnLoginOtp =
            bootPos === 'mobile_otp' ||
            bootPos.startsWith('mobile_otp') ||
            bootPos === 'email_otp' ||
            bootPos.startsWith('email_otp');
          h.coldStartOtpResetDone = true;
          if (stuckOnLoginOtp) {
            debugPrint(
              `[HomePage] Cold start on ${bootPos} — clearing leftover auth for mobile login`,
            );
            await KycAPI.clearJourneySession(widget.company, widget.workflowName);
            await StorageService.clearAuthTokens();
            clearAuthenticatedStepCache();
            h.persistedMobileDigitsForOtp = null;
            h.persistedEmailForOtp = null;
            h.otpEditDestination = null;
            h.otpEditDraft = '';
            h.isAuthenticated = false;
            s.resetState();
            s.setParams({company: widget.company, workflowName: widget.workflowName});
            await s.fetchWorkflowFields(widget.company, widget.workflowName);
            debugPrint('[HomePage] _loadWorkflow DONE (reset OTP session → mobile login)');
            return;
          }
        } else if (!h.coldStartOtpResetDone) {
          h.coldStartOtpResetDone = true;
        }

        // Extract workflowId from design_template (format: "company-workflowId-number")
        // Example: "mandotsecurities-2321998632-76" -> workflowId = "2321998632"
        let workflowId: string | null = null;
        const response = s.fieldsWithAuth;
        if (isMap(response)) {
          const ctx = isMap(response.context) ? response.context : null;
          const designTemplate = toStrOrNull(ctx?.design_template);
          if (designTemplate != null && designTemplate.includes('-')) {
            const parts = designTemplate.split('-');
            if (parts.length >= 2) {
              workflowId = parts[1]; // Second part is workflowId
              debugPrint(`[HomePage] Extracted workflowId from design_template: ${workflowId}`);
            }
          }

          // Also try extracting from user details if available
          if (workflowId == null || workflowId.length === 0) {
            // Will be fetched later if needed
          }
        }

        if (workflowId != null && workflowId.length > 0 && kShowKycStepper) {
          // Fire-and-forget: stepper must not hold the main KYC loader.
          debugPrint(`[HomePage] Fetching stepper workflow (bg): ${widget.workflowName} / ${workflowId}`);
          void s.fetchStepperWorkflow(widget.workflowName, workflowId);
        } else if (workflowId != null && workflowId.length > 0) {
          debugPrint('[HomePage] Skipping stepper fetch (kShowKycStepper=false)');
        }

        // Check if KYC is completed (is_admin: true)
        if (responseIndicatesKycCompleted(response)) {
          navigatingAway = true;
          await navigateToKycCompletedIfNeeded(s);
          return;
        }

        // Check for redirect after get-context
        // Skip redirect if step completion params present (IPV, RPD, eSign, DigiLocker, etc.)
        // Prevents infinite loop when backend returns redirect despite completed step
        const isDigilockerVerifyReturn = queryParams.verify === 'digilocker';
        // Flutter BP: completion = success=yes | transaction_id | reversepennydrop | esign | AA
        // (tr_id alone is NOT a completion key in BP — only if Digio also sent success=yes)
        const hasCompletionParams =
          queryParams.success === 'yes' ||
          queryParams.verifyCompleted === 'true' ||
          queryParams.esign === 'yes' ||
          'transaction_id' in queryParams ||
          'reversepennydrop' in queryParams ||
          'reverse_pennydrop' in queryParams ||
          'meon_reverse_pennydrop' in queryParams ||
          'account_aggregator' in queryParams;
        if (mounted() && isDigilockerVerifyReturn) {
          await handleDigilockerVerifyReturn(s);
        } else if (mounted() && !hasCompletionParams) {
          await checkAndHandleRedirect(s);
          // If _checkAndHandleRedirect navigated to WebView, mounted will be false
          if (!mounted()) navigatingAway = true;
        } else if (hasCompletionParams) {
          debugPrint('[HomePage] Step completed (success/transaction_id/esign) - handling redirect');
          // eslint-disable-next-line no-console
          console.warn('[RPD-DEBUG] Home completion params → get-context query:', {
            ...queryParams,
            hasCompletionParams: true,
            fieldsRedirect: isMap(s.fieldsWithAuth) ? s.fieldsWithAuth.redirect : null,
            fieldsUrl: isMap(s.fieldsWithAuth) ? s.fieldsWithAuth.url : null,
            fieldsMsg: isMap(s.fieldsWithAuth) ? s.fieldsWithAuth.msg : null,
            position: isMap(s.fieldsWithAuth) ? s.fieldsWithAuth?.context?.position : null,
          });

          // After RPD success: give Meon a moment to settle before reopening a *new* RPD tr_id.
          if (
            mounted() &&
            isRpdSuccessCompletionReturn() &&
            isMap(s.fieldsWithAuth) &&
            s.fieldsWithAuth.redirect === true &&
            isRpdRedirectUrl(toStrOrNull(s.fieldsWithAuth.url) ?? '')
          ) {
            debugPrint('[HomePage] RPD success but still RPD redirect — waiting then empty get-context');
            // eslint-disable-next-line no-console
            console.warn('[RPD-DEBUG] Still RPD after success — delay + empty get-context before reopen');
            await delay(2000);
            if (!mounted()) return;
            await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '');
            // eslint-disable-next-line no-console
            console.warn('[RPD-DEBUG] After settle get-context:', {
              redirect: isMap(s.fieldsWithAuth) ? s.fieldsWithAuth.redirect : null,
              url: isMap(s.fieldsWithAuth) ? s.fieldsWithAuth.url : null,
              position: isMap(s.fieldsWithAuth) ? s.fieldsWithAuth?.context?.position : null,
              fields: isMap(s.fieldsWithAuth)
                ? (s.fieldsWithAuth?.context?.page?.fields?.length ?? 0)
                : 0,
            });
          }

          // Flutter BP: if get-context still returns external URL (incl. RPD), open WebView now.
          if (mounted() && shouldOpenRedirectImmediately(s.fieldsWithAuth)) {
            debugPrint('[HomePage] External redirect on completion response — opening WebView now');
            const redirectNow = toStrOrNull(s.fieldsWithAuth?.url) ?? '';
            // eslint-disable-next-line no-console
            console.warn('[RPD-DEBUG] Opening redirect WebView:', redirectNow);
            stopReturnFlowTimers();
            await checkAndHandleRedirect(s);
            // Mark after open attempt — setting before caused checkAndHandleRedirect to skip.
            if (isRpdRedirectUrl(redirectNow)) {
              h.rpdSuccessReopenDone = true;
            }
            if (!mounted()) {
              navigatingAway = true;
              return;
            }
          }

          // Refresh context without completion params to update in-app state.
          await s.fetchWorkflowFieldsWithAuth(
            widget.company,
            widget.workflowName,
            '', // Call without completion params to get fresh state
          );

          // Some flows can trigger multiple get-context calls back-to-back (WebView close + route rebuild).
          // Avoid blocking progress just because `errorWithAuth` was set by an earlier call while the latest
          // `fieldsWithAuth` succeeded.
          let refreshed = s.fieldsWithAuth;
          if (mounted() && !isMap(refreshed)) {
            const err = toStr(s.errorWithAuth ?? '');
            const shouldRetryMultipleTabs = isMultipleTabsSessionError(
              `${err} ${s.lastGetContextRawBody ?? ''}`,
            );

            if (shouldRetryMultipleTabs) {
              debugPrint('[HomePage] get-context failed due to multiple tabs — retry with same token');
              await delay(400);
              await s.fetchWorkflowFieldsWithAuth(
                widget.company,
                widget.workflowName,
                '', // Retry without completion params
              );
              refreshed = s.fieldsWithAuth;
            }

            if (mounted() && !isMap(refreshed)) {
              debugPrint(
                `[HomePage] Error refreshing context after step completion: ${s.errorWithAuth ?? 'fieldsWithAuth not a Map'}`,
              );
              if (shouldOpenRedirectImmediately(s.fieldsWithAuth)) {
                debugPrint('[HomePage] Refresh failed but redirect still available — opening WebView');
                stopReturnFlowTimers();
                await checkAndHandleRedirect(s);
                if (!mounted()) {
                  navigatingAway = true;
                  return;
                }
              } else if (s.isReturningFromWebView) {
                // Show retry UI — never fall back to the old step's form
                setState(() => {
                  h.webViewReturnError = friendlyApiErrorMessage(
                    s.errorWithAuth ?? 'Something went wrong, please try again.',
                  );
                });
              } else {
                Fluttertoast.showToast({msg: s.errorWithAuth ?? 'Error refreshing page', gravity: 'TOP'});
              }
              return;
            }
          }

          // Check if KYC is completed (is_admin: true)
          if (responseIndicatesKycCompleted(refreshed)) {
            navigatingAway = true;
            await navigateToKycCompletedIfNeeded(s);
            return;
          }

          // After refreshing context, check for redirects (backend may redirect to next step).
          if (mounted()) {
            await checkAndHandleRedirect(s);
            if (!mounted()) navigatingAway = true;
            // If no redirect, navigate to refresh the page with updated data
            if (mounted()) {
              const resp = s.fieldsWithAuth;
              const stillRpd =
                isMap(resp) &&
                resp.redirect === true &&
                isRpdRedirectUrl(toStrOrNull(resp.url) ?? '');
              if (stillRpd && h.rpdSuccessReopenDone) {
                debugPrint(
                  '[HomePage] Still on RPD after one reopen — waiting once then refreshing',
                );
                await delay(1500);
                if (!mounted()) return;
                await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '');
                const again = s.fieldsWithAuth;
                if (
                  isMap(again) &&
                  again.redirect === true &&
                  !isRpdRedirectUrl(toStrOrNull(again.url) ?? '')
                ) {
                  await checkAndHandleRedirect(s);
                  if (!mounted()) navigatingAway = true;
                  return;
                }
                if (!isMap(again) || again.redirect !== true) {
                  navigatingAway = true;
                  goTo(`/${widget.company}/${widget.workflowName}`);
                  return;
                }
                setState(() => {
                  h.webViewReturnError = friendlyApiErrorMessage(
                    'Payment is processing. Please try again in a moment.',
                  );
                });
                return;
              }
              if (!isMap(resp) || resp.redirect !== true) {
                debugPrint('[HomePage] Navigating to refresh page after step completion');
                navigatingAway = true;
                goTo(`/${widget.company}/${widget.workflowName}`);
              }
            }
          }
        }
      } else {
        await s.fetchWorkflowFields(widget.company, widget.workflowName);
      }
      debugPrint(`[HomePage] _loadWorkflow DONE, store.error=${s.error}`);
    } finally {
      // Cancel the one-shot watchdog (polling timer keeps running until the flag clears).
      if (h.returnFlowWatchdogTimer != null) clearTimeout(h.returnFlowWatchdogTimer);
      h.returnFlowWatchdogTimer = null;

      // Always clear — if we only clear when mounted(), a Strict Mode / navigate race
      // leaves loadWorkflowActive=true forever and Try Again becomes a permanent no-op.
      h.loadWorkflowActive = false;
      if (mounted()) {
        rerender();
      }

      // Always clear the WebView-return loader once get-context finished successfully.
      // Skipping clear when `navigatingAway` (same-route goTo refresh after eSign/AA)
      // left isReturningFromWebView=true and blocked activate_fno / next-step UI forever.
      if (
        mounted() &&
        s.isReturningFromWebView &&
        h.webViewReturnError == null &&
        s.error == null &&
        (isMap(s.fieldsWithAuth) || isMap(s.fields))
      ) {
        s.setReturningFromWebView(false);
        stopReturnFlowTimers();
      }
    }
  }

  function isInternalWorkflowRedirectUrl(redirectUrl: string): boolean {
    // `/onefc/inapp_kyc?reversepennydrop=meon` looks like the workflow path but is an
    // RPD handoff — must open WebView. Treating it as "internal" left an empty form
    // (get-context fields=0, position blank) after "redirect on render diverge".
    if (isRpdRedirectUrl(redirectUrl)) return false;

    const lower = redirectUrl.toLowerCase();
    const internalWorkflowPath = `/${widget.company.toLowerCase()}/${widget.workflowName.toLowerCase()}`;
    if (
      lower === internalWorkflowPath ||
      lower === `${internalWorkflowPath}/` ||
      lower.startsWith(`${internalWorkflowPath}?`)
    ) {
      return true;
    }
    const uri = uriTryParse(redirectUrl);
    if (uri == null) return false;
    const path = uri.path.toLowerCase();
    return (
      path === internalWorkflowPath ||
      path === `${internalWorkflowPath}/` ||
      path.startsWith(`${internalWorkflowPath}?`)
    );
  }

  /** True when get-context already has a non-internal redirect URL (open WebView now). */
  function shouldOpenRedirectImmediately(response: any): boolean {
    if (!isMap(response) || response.redirect !== true) return false;
    const redirectUrl = toStrOrNull(response.url) ?? '';
    if (redirectUrl.length === 0) return false;
    if (isInternalWorkflowRedirectUrl(redirectUrl)) return false;
    // Avoid infinite RPD loop: after one success→RPD reopen, do not reopen again.
    if (
      h.rpdSuccessReopenDone &&
      isRpdSuccessCompletionReturn() &&
      isRpdRedirectUrl(redirectUrl)
    ) {
      return false;
    }
    return (
      redirectUrl.startsWith('http://') || redirectUrl.startsWith('https://') || redirectUrl.startsWith('/')
    );
  }

  function isRpdSuccessCompletionReturn(): boolean {
    if (store.rpdSuccessReturn) return true;
    const success = (queryParams.success ?? '').toLowerCase();
    if (success !== 'yes' && success !== 'true' && success !== '1') return false;
    return (
      'tr_id' in queryParams ||
      'transaction_id' in queryParams ||
      'reversepennydrop' in queryParams ||
      'reverse_pennydrop' in queryParams ||
      'meon_reverse_pennydrop' in queryParams ||
      store.isReturningFromWebView
    );
  }

  function getContextQueryFromRedirectUrl(redirectUrl: string): string {
    let uri = uriTryParse(redirectUrl);
    if (uri == null || (uri.host.length === 0 && !redirectUrl.startsWith('/'))) {
      return '?verify=digilocker';
    }
    if (uri.host.length === 0) {
      const parsed = uriTryParse(
        `${EnvConfig.baseUrl}${redirectUrl.startsWith('/') ? redirectUrl : `/${redirectUrl}`}`,
      );
      if (parsed == null) throw new Error('FormatException: Invalid URI');
      uri = parsed;
    }
    return uri.query.length > 0 ? `?${uri.query}` : '?verify=digilocker';
  }

  function getContextResponseHasStepContext(response: any): boolean {
    return isMap(response) && isMap(response.context);
  }

  /**
   * After DigiLocker WebView: pass 1 = save (`verify=digilocker`), pass 2 = verify reload.
   * Must not call empty get-context (that brings back `render diverge` + breaks the form).
   */
  async function handleDigilockerVerifyReturn(s: AppStore): Promise<void> {
    debugPrint('[HomePage] DigiLocker verify return flow');
    let response = s.fieldsWithAuth;

    if (
      isMap(response) &&
      response.redirect === true &&
      (toStrOrNull(response.msg) ?? '') === 'redirect on verify is true'
    ) {
      const redirectUrl = toStrOrNull(response.url) ?? '';
      const queryString = getContextQueryFromRedirectUrl(redirectUrl);
      debugPrint(`[HomePage] DigiLocker verify pass 2 — get-context${queryString}`);
      await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, queryString);
      response = s.fieldsWithAuth;
    }

    if (getContextResponseHasStepContext(response)) {
      const pos = (response as AnyMap).context?.position;
      debugPrint(`[HomePage] DigiLocker verify OK — step context position=${toStr(pos)}`);
      if (mounted()) {
        stopReturnFlowTimers();
        goTo(`/${widget.company}/${widget.workflowName}`);
        rerender();
      }
      return;
    }

    if (isMap(response) && response.redirect === true) {
      const url = toStrOrNull(response.url)?.toLowerCase() ?? '';
      if (url.includes('digilocker')) {
        debugPrint('[HomePage] DigiLocker still pending on backend — not opening WebView again');
        if (mounted()) rerender();
        return;
      }
    }

    if (mounted()) {
      await checkAndHandleRedirect(s);
    }
  }

  /** Builds the absolute URL for a backend redirect (`redirectUrl` may be relative). */
  function buildRedirectFinalUrl(redirectUrl: string): string {
    if (redirectUrl.startsWith('http://') || redirectUrl.startsWith('https://')) {
      return redirectUrl;
    }
    // Relative URL - prepend baseUrl and preserve query params
    let relativeUrl = redirectUrl.startsWith('/') ? redirectUrl : `/${redirectUrl}`;

    // Append existing query params if not already present
    if (Object.keys(queryParams).length > 0 && !relativeUrl.includes('state')) {
      const separator = relativeUrl.includes('?') ? '&' : '?';
      const preservedParams = Object.entries(queryParams)
        .filter(([k]) => k !== 'verifyCompleted')
        .map(([k, v]) => `${k}=${encodeComponent(v)}`)
        .join('&');
      if (preservedParams.length > 0) {
        relativeUrl = `${relativeUrl}${separator}${preservedParams}`;
      }
    }

    return `${EnvConfig.baseUrl}${relativeUrl}`;
  }

  async function checkAndHandleRedirect(s: AppStore): Promise<void> {
    const response = s.fieldsWithAuth;
    if (isMap(response)) {
      const shouldRedirect = response.redirect === true;
      const redirectUrl = toStrOrNull(response.url);
      const msg = toStrOrNull(response.msg) ?? '';

      // Check if already processed
      const alreadyHasVerifyParam = 'verify' in queryParams || 'verifyCompleted' in queryParams;

      // User pressed back on Reverse Penny Drop — do not reopen RPD WebView.
      // Flutter BP: payment success may still reopen RPD once (Digio finishes → Bank).
      if (s.rpdReturn && shouldRedirect && redirectUrl != null && isRpdRedirectUrl(redirectUrl)) {
        debugPrint('[HomePage] Skipping RPD WebView redirect — rpd_return is true');
        return;
      }
      if (
        h.rpdSuccessReopenDone &&
        isRpdSuccessCompletionReturn() &&
        shouldRedirect &&
        redirectUrl != null &&
        isRpdRedirectUrl(redirectUrl)
      ) {
        debugPrint('[HomePage] Skipping repeat RPD WebView after one post-success reopen');
        return;
      }

      // DigiLocker just completed — get-context already ran with verify=digilocker + save.
      if (
        shouldRedirect &&
        queryParams.verify === 'digilocker' &&
        (redirectUrl?.toLowerCase().includes('digilocker') ?? false)
      ) {
        debugPrint('[HomePage] Skipping repeat DigiLocker WebView after verify=digilocker return');
        return;
      }

      if (shouldRedirect && redirectUrl != null && redirectUrl.length > 0) {
        // SPECIAL CASE: "redirect on verify is true" - call get-context API (no WebView)
        if (msg === 'redirect on verify is true') {
          const digilockerNeedsSecondVerifyPass = queryParams.verify === 'digilocker';
          if (alreadyHasVerifyParam && !digilockerNeedsSecondVerifyPass) {
            debugPrint('[HomePage] Skipping verify API redirect - already processed');
            return;
          }

          const queryString = getContextQueryFromRedirectUrl(redirectUrl);
          if (digilockerNeedsSecondVerifyPass || redirectUrl.toLowerCase().includes('verify=digilocker')) {
            debugPrint(`[HomePage] DigiLocker verify reload via get-context${queryString}`);
            await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, queryString);
            if (getContextResponseHasStepContext(s.fieldsWithAuth) && mounted()) {
              goTo(`/${widget.company}/${widget.workflowName}`);
              rerender();
            }
            return;
          }

          // Extract query params from URL (e.g., verify=digilocker) — IPV / other verify flows
          const uri = uriTryParse(
            redirectUrl.startsWith('http')
              ? redirectUrl
              : `${EnvConfig.baseUrl}${redirectUrl.startsWith('/') ? redirectUrl : `/${redirectUrl}`}`,
          );
          if (uri == null) throw new Error('FormatException: Invalid URI');
          {
            const queryFromUri = uri.query;
            const lowerHost = uri.host.toLowerCase();
            const lowerPath = uri.path.toLowerCase();
            const isIpvOrFace =
              lowerHost.includes('ipv') ||
              lowerPath.includes('/ipv/') ||
              lowerPath.includes('face') ||
              lowerPath.includes('facefinder') ||
              lowerHost.includes('face');

            debugPrint('[HomePage] Special case: "redirect on verify is true" - calling get-context API');
            debugPrint(`[HomePage] Extracted query from URL: ${queryFromUri}`);

            // Call get-context API with verify param
            setState(() => {
              h.submitLoading = true;
            });
            await s.fetchWorkflowFieldsWithAuth(
              widget.company,
              widget.workflowName,
              queryFromUri.length === 0 ? '' : `?${queryFromUri}`,
            );
            setState(() => {
              h.submitLoading = false;
            });

            // Check for errors
            if (s.errorWithAuth != null) {
              debugPrint(`[HomePage] Error after verify get-context: ${s.errorWithAuth}`);
              Fluttertoast.showToast({msg: s.errorWithAuth ?? 'Error', gravity: 'TOP'});
            } else {
              debugPrint('[HomePage] Verify get-context completed successfully - data loaded in app');
            }

            // IPV/Face KYC case:
            // Backend provides a direct return URL (often with EMPTY query params).
            // In that scenario, we must open WebView automatically; otherwise user gets stuck on the non-IPV screen.
            if (isIpvOrFace && queryFromUri.length === 0 && mounted()) {
              const ensuredRedirectUrl = forceHttpsForRpd(redirectUrl);
              const friendlyTitle = deriveWebViewTitle(msg, ensuredRedirectUrl);
              debugPrint(`[HomePage] Auto-opening WebView for IPV/Face after verify reload: ${redirectUrl}`);
              await openWebViewWithTransitionLoader(ensuredRedirectUrl, friendlyTitle);
              return;
            }

            // If backend after verify-reload asks to redirect to some external page (often IPV),
            // handle it now. Otherwise user gets stuck until manual reload.
            const refreshed = s.fieldsWithAuth;
            if (
              isMap(refreshed) &&
              refreshed.redirect === true &&
              (toStrOrNull(refreshed.url)?.length ?? 0) > 0
            ) {
              const refreshedRedirectUrl = toStr(refreshed.url);
              const refreshedMsg = toStrOrNull(refreshed.msg) ?? msg;

              let refreshedFinalUrl = buildRedirectFinalUrl(refreshedRedirectUrl);

              refreshedFinalUrl = forceHttpsForRpd(refreshedFinalUrl);
              const friendlyTitle = deriveWebViewTitle(refreshedMsg, refreshedFinalUrl);
              debugPrint(`[HomePage] Opening WebView after verify reload (refreshed redirect): ${refreshedFinalUrl}`);
              await openWebViewWithTransitionLoader(refreshedFinalUrl, friendlyTitle);
              return;
            }

            return; // Don't open WebView for other verify modes (e.g. digilocker handled by backend via fields)
          }
        }

        // For all OTHER redirects - open WebView (like DigiLocker)
        // But if backend returns internal workflow path first (e.g. /bpwealth/individual),
        // do not open that URL in WebView. Refresh context once and open only external URL.
        if (isInternalWorkflowRedirectUrl(redirectUrl)) {
          debugPrint(
            `[HomePage] Internal workflow redirect received - refreshing context once instead of opening WebView: ${redirectUrl}`,
          );
          await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '');
          const refreshed = s.fieldsWithAuth;
          if (
            isMap(refreshed) &&
            refreshed.redirect === true &&
            (toStrOrNull(refreshed.url)?.length ?? 0) > 0
          ) {
            const nextRedirectUrl = toStr(refreshed.url);
            const refreshedMsg = toStrOrNull(refreshed.msg) ?? msg;
            if (isInternalWorkflowRedirectUrl(nextRedirectUrl)) {
              // Safety: RPD query on workflow URL must never leave a blank in-app form.
              if (isRpdRedirectUrl(nextRedirectUrl)) {
                let rpdUrl = forceHttpsForRpd(buildRedirectFinalUrl(nextRedirectUrl));
                const rpdTitle = deriveWebViewTitle(refreshedMsg, rpdUrl);
                debugPrint(`[HomePage] Internal URL is RPD — opening WebView: ${rpdUrl}`);
                await openWebViewWithTransitionLoader(rpdUrl, rpdTitle);
                return;
              }
              debugPrint('[HomePage] Refreshed redirect is still internal workflow URL - staying in app flow');
              return;
            }

            let refreshedFinalUrl = buildRedirectFinalUrl(nextRedirectUrl);

            refreshedFinalUrl = forceHttpsForRpd(refreshedFinalUrl);
            const friendlyTitle = deriveWebViewTitle(refreshedMsg, refreshedFinalUrl);
            debugPrint(`[HomePage] Opening WebView after internal-redirect refresh: ${refreshedFinalUrl}`);
            await openWebViewWithTransitionLoader(refreshedFinalUrl, friendlyTitle);
          }
          return;
        }

        let finalUrl = buildRedirectFinalUrl(redirectUrl);

        finalUrl = forceHttpsForRpd(finalUrl);
        const friendlyTitle = deriveWebViewTitle(msg, finalUrl);
        debugPrint(`[HomePage] Opening WebView for redirect (msg: ${msg}, title: ${friendlyTitle}): ${finalUrl}`);
        await openWebViewWithTransitionLoader(finalUrl, friendlyTitle);
      }
    }
  }

  /**
   * RPD/reverse_pennydrop sometimes returns `http://...` URLs.
   * Force `https://...` before opening the WebView.
   */
  function isRpdRedirectUrl(url: string): boolean {
    const lower = url.toLowerCase();
    return (
      lower.includes('meon_reverse_pennydrop') ||
      lower.includes('reverse_pennydrop') ||
      lower.includes('reversepennydrop') ||
      lower.includes('rpd.meon')
    );
  }

  function forceHttpsForRpd(url: string): string {
    const uri = uriTryParse(url);
    if (uri == null) {
      const lower = url.toLowerCase();
      const isRpd = lower.includes('reverse_pennydrop') || lower.includes('reversepennydrop');
      if (isRpd && lower.startsWith('http://')) {
        return `https://${url.substring('http://'.length)}`;
      }
      return url;
    }

    const pathLower = uri.path.toLowerCase();
    const queryLower = uri.query.toLowerCase();
    const hostLower = uri.host.toLowerCase();
    const isRpd =
      pathLower.includes('reverse_pennydrop') ||
      pathLower.includes('reversepennydrop') ||
      pathLower.includes('meon_reverse_pennydrop') ||
      queryLower.includes('reverse_pennydrop') ||
      queryLower.includes('reversepennydrop') ||
      queryLower.includes('meon_reverse_pennydrop') ||
      hostLower.includes('rpd.meon');

    if (isRpd && uri.scheme.toLowerCase() === 'http') {
      // Uri.replace(scheme: 'https')
      return `https${url.substring(url.indexOf(':'))}`;
    }

    return url;
  }

  /**
   * Prevents "previous step/login screen" flash between redirect API completion
   * and the actual WebView route rendering.
   */
  async function openWebViewWithTransitionLoader(finalUrl: string, friendlyTitle: string): Promise<void> {
    if (!mounted()) return;

    stopReturnFlowTimers();
    store.setReturningFromWebView(false);
    // Fresh WebView open — clear one-shot RPD success flag (Flutter has no sticky suppress).
    if (store.rpdSuccessReturn) store.setRpdSuccessReturn(false);

    // Show a fully opaque white overlay so no home-page UI is visible during
    // the route transition.
    setState(() => {
      h.webViewTransitionActive = true;
      h.webViewReturnError = null;
    });
    // Ensure the white overlay is painted before navigating (WidgetsBinding.endOfFrame).
    await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

    const encodedUrl = encodeComponent(finalUrl);
    const title = encodeComponent(friendlyTitle);
    goTo(`/${widget.company}/${widget.workflowName}/webview?url=${encodedUrl}&title=${title}`);

    // If this widget remains mounted (rare edge-case), clear the overlay so a
    // back-navigation doesn't leave the screen blank.
    setTimeout(() => {
      if (!mounted()) return;
      setState(() => {
        h.webViewTransitionActive = false;
      });
    }, 600);
  }

  /**
   * Derives a user-friendly WebView title based on redirect message and URL.
   * Avoids showing internal messages like "redirect on render diverge" to the user.
   */
  function deriveWebViewTitle(msg: string, url: string): string {
    let module: string | null = null;
    const uri = uriTryParse(url);
    if (uri != null) {
      const host = uri.host.toLowerCase();
      const path = uri.path.toLowerCase();
      const query = uri.query.toLowerCase();

      if (path.includes('esign') || query.includes('esign')) {
        module = 'Proceed to eSign';
      } else if (
        host.includes('digilocker') ||
        host.includes('digitallocker') ||
        path.includes('digilocker') ||
        path.includes('digitallocker') ||
        query.includes('digilocker') ||
        query.includes('digitallocker')
      ) {
        module = 'Digilocker';
      } else if (
        path.includes('reverse_pennydrop') ||
        path.includes('reversepennydrop') ||
        query.includes('reverse_pennydrop') ||
        query.includes('reversepennydrop')
      ) {
        module = 'Bank Verification';
      } else if (path.includes('account_aggregator') || query.includes('account_aggregator')) {
        module = 'Account Aggregator';
      } else if (host.includes('standardjourney.camsfinserv.com')) {
        module = 'Account Aggregator';
      } else if (host.includes('ipv') || path.includes('ipv') || path.includes('face')) {
        module = 'Face Verification';
      }
    }

    if (module != null) return module;

    const lowerMsg = msg.toLowerCase();
    if (lowerMsg.length > 0 && !lowerMsg.startsWith('redirect on ')) {
      return msg;
    }

    return 'Verification';
  }

  function getStepperIndex(s: AppStore, isAuth: boolean): number {
    if (!isAuth) return 0;

    const currentIndex = s.getCurrentStepIndex();
    if (currentIndex != null) {
      debugPrint(`[HomePage] Stepper index from AppStore: ${currentIndex}`);
      return currentIndex;
    }

    const displayedSteps = getStepperSteps(s);
    const ctx = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth.context : undefined;
    let pageKey: string | null | undefined = s.currentPageId;
    if (pageKey == null || pageKey.length === 0) {
      if (isMap(ctx)) {
        const page = ctx.page;
        if (isMap(page)) {
          pageKey = toStrOrNull(page.id);
        }
        pageKey = pageKey ?? toStrOrNull(ctx.index);
      }
    }

    // Never map duplicate positions (e.g. mobile_otp) without page id — that hits step 2.
    if (pageKey != null && pageKey.length > 0) {
      const keyNum = intTryParse(pageKey);
      if (keyNum != null && keyNum >= 1 && displayedSteps.length > 0) {
        const idx = Math.min(Math.max(keyNum - 1, 0), displayedSteps.length - 1);
        debugPrint(`[HomePage] Stepper index from page key ${pageKey}: ${idx}`);
        return idx;
      }
      debugPrint(`[HomePage] Stepper index: page key ${pageKey} present but not mapped`);
      return 0;
    }

    return 0;
  }

  function getStepperSteps(s: AppStore): string[] {
    // Get dynamic steps from stepper workflow API
    const steps = s.getStepperSteps();
    if (steps.length > 0) {
      return steps;
    }
    // Fallback to default steps
    return KycStepperBar.defaultSteps;
  }

  /** True when the user is mid authenticated KYC (never fall back to unauth workflow UI). */
  function isMidAuthenticatedJourney(s: AppStore): boolean {
    return s.fieldsWithAuth != null || h.cachedAuthenticatedPageFields != null;
  }

  function cacheAuthenticatedStepUi(opts: {
    store: AppStore;
    ctx: AnyMap | null | undefined;
    pageTitle?: string | null;
    activePage?: any;
  }): void {
    const {ctx, pageTitle, activePage} = opts;
    if (!isMidAuthenticatedJourney(opts.store) && ctx == null) {
      return;
    }
    const position = toStrOrNull(ctx?.position);
    if (position != null && position.length > 0) {
      h.cachedPosition = position;
      if (!opts.store.loadingWithAuth && !h.submitLoading) {
        h.headerDisplayPosition = position;
      }
    }
    if (pageTitle != null && !pageTitle.toLowerCase().includes('start your kyc')) {
      h.cachedPageTitle = pageTitle;
    }
    if (isMap(activePage)) {
      h.cachedAuthenticatedPageFields = activePage;
    }
  }

  function clearAuthenticatedStepCache(): void {
    h.cachedAuthenticatedPageFields = null;
    h.cachedPageTitle = null;
    h.cachedPosition = null;
    h.headerDisplayPosition = null;
    h.fatcaTaxResidencyMustPickNo = false;
  }

  /** Position from get-context only when AppStore and context agree (fully settled). */
  function resolveSyncedPositionFromStore(s: AppStore): string | null {
    const ctx = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
    const fromCtx = toStrOrNull(ctx?.position)?.trim();
    if (fromCtx == null || fromCtx.length === 0) {
      return null;
    }
    const fromStore = s.currentPosition?.trim();
    if (fromStore != null && fromStore.length > 0 && fromStore.toLowerCase() !== fromCtx.toLowerCase()) {
      return null;
    }
    return fromCtx;
  }

  /** Pin current step in header before submit so the label does not vanish mid-save. */
  function captureHeaderPositionForSubmit(s: AppStore): void {
    const p =
      resolveSyncedPositionFromStore(s) ?? h.cachedPosition?.trim() ?? s.currentPosition?.trim();
    if (p != null && p.length > 0) {
      h.headerDisplayPosition = p;
    }
  }

  function beginSubmitTransition(s: AppStore): void {
    captureHeaderPositionForSubmit(s);
    const page = getActiveFields(s);
    if (isMap(page)) {
      h.submitFrozenPage = {...page};
    }
    h.submitFrozenFormSnapshot = {...formNotifier.formData};
    const ctx = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth.context : undefined;
    if (isMap(ctx)) {
      h.submitFrozenContext = {...ctx};
    }
  }

  function clearSubmitFreeze(): void {
    h.submitFrozenPage = null;
    h.submitFrozenFormSnapshot = null;
    h.submitFrozenContext = null;
  }

  function activeFieldsForUi(s: AppStore): any {
    if (h.submitLoading && h.submitFrozenPage != null) {
      return h.submitFrozenPage;
    }
    return getActiveFields(s);
  }

  function contextForUi(s: AppStore): AnyMap | null {
    if (h.submitLoading && h.submitFrozenContext != null) {
      return h.submitFrozenContext;
    }
    const c = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth.context : null;
    return isMap(c) ? c : null;
  }

  function displayFormValue(name: string): any {
    if (h.submitLoading && h.submitFrozenFormSnapshot != null) {
      if (name in h.submitFrozenFormSnapshot) {
        return h.submitFrozenFormSnapshot[name];
      }
    }
    if (h.panExportDisplayOverride != null && name in h.panExportDisplayOverride) {
      return h.panExportDisplayOverride[name];
    }
    return formNotifier.formData[name];
  }

  async function applyFreshStepAfterSuccessfulSubmit(s: AppStore): Promise<void> {
    const activeAfter = getActiveFields(s);
    const listAfter = (activeAfter?.fields as any[] | null | undefined) ?? [];
    const flowAfter = activeAfter?.conditionalFlow as any[] | null | undefined;
    formNotifier.updateFields(listAfter, flowAfter, {
      fieldsWithAuth: s.fieldsWithAuth,
      replaceFormData: true,
    });
    applyApiDefaultValues(listAfter);
    runPersonalDetailsBpWealthPipeline(s, listAfter);
    applyRpdReturnFieldIfNeeded(s, listAfter);
    const ctx = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
    syncDigilockerAadharImage(s, listAfter, {
      position: toStrOrNull(ctx?.position),
      pageLabel: toStrOrNull(ctx?.page?.data?.label),
    });
    h.otpStickyValue = '';
    h.otpStickyCanSubmit = false;
  }

  function finishSubmitTransition(opts: {store: AppStore; applyFreshStep: boolean}): void {
    if (opts.applyFreshStep) {
      void applyFreshStepAfterSuccessfulSubmit(opts.store);
    }
    clearSubmitFreeze();
    if (mounted()) {
      h.submitLoading = false;
      rerender();
    }
  }

  function getActiveFields(s: AppStore): any {
    if (responseIndicatesKycCompleted(s.fieldsWithAuth)) {
      return null;
    }
    const withAuth = s.fieldsWithAuth;
    if (withAuth != null && isMap(withAuth) && withAuth.context != null) {
      const page = withAuth.context.page;
      if (isMap(page)) {
        const fields = page.fields as any[] | null | undefined;
        if (fields != null && fields.length > 0) {
          h.cachedAuthenticatedPageFields = page;
          return page;
        }
        // Authenticated journey: keep auth page even if fields are momentarily empty.
        if (isMidAuthenticatedJourney(s)) {
          return page;
        }
      }
    }
    if (isMidAuthenticatedJourney(s) && h.cachedAuthenticatedPageFields != null) {
      return h.cachedAuthenticatedPageFields;
    }
    return s.fields;
  }

  function buildStepTransitionScaffold(opts: {
    showStepper: boolean;
    stepperWidget: React.ReactNode;
    message: string;
  }): React.ReactElement {
    return (
      <View style={{flex: 1, backgroundColor: KycTheme.background}}>
        <SafeAreaView style={{flex: 1}}>
          {opts.showStepper ? (
            <View style={{flex: 1}}>
              {opts.stepperWidget}
              <View style={{flex: 1}}>
                <Loader message={opts.message} minimal />
              </View>
            </View>
          ) : (
            <Loader message={opts.message} />
          )}
        </SafeAreaView>
      </View>
    );
  }

  /** Position + page label for form validation (same resolution as [_buildForm]). */
  function submitValidationStep(s: AppStore): {position: string | null; pageLabel: string | null} {
    const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
    const c = isMap(withAuth?.context) ? withAuth!.context : null;
    // Auth context.position is a step string; ignore non-string canvas leftovers.
    let position: string | null = typeof c?.position === 'string' ? c.position.toLowerCase() : null;
    let pageLabel: string | null = toStrOrNull(c?.page?.data?.label)?.toLowerCase() ?? null;
    if ((position ?? '').length === 0 || (pageLabel ?? '').length === 0) {
      const unauth = resolveUnauthWorkflowStep(isMap(s.fields) ? s.fields : null);
      if ((position ?? '').length === 0) position = unauth.position;
      if ((pageLabel ?? '').length === 0) pageLabel = unauth.pageLabel;
    }
    return {position, pageLabel};
  }

  /** Silent bridge page after AA / other redirects — auto-submit, no form UI. */
  function isContinueKycStep(position: string | null | undefined, pageLabel: string | null | undefined): boolean {
    const p = (position ?? '').toLowerCase().trim();
    const l = (pageLabel ?? '').toLowerCase().trim();
    return p === 'continue' || l === 'continue';
  }

  /**
   * When workflow lands on `continue`, auto-press submit (skip validation) and keep
   * a full-screen loader — user should never interact with this bridge step.
   */
  async function maybeAutoSubmitContinueStep(s: AppStore): Promise<boolean> {
    if (!mounted()) return false;
    if (h.continueAutoSubmitDepth >= 3) return false;
    if (h.autoSubmittingContinue) return false;

    const step = submitValidationStep(s);
    if (!isContinueKycStep(step.position, step.pageLabel)) return false;

    const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
    const pageId = toStrOrNull(withAuth?.context?.page?.id) ?? '';
    const stepKey = `continue|${pageId}|${step.position ?? ''}`;
    if (h.continueAutoSubmitKey === stepKey) return false;
    h.continueAutoSubmitKey = stepKey;

    debugPrint(`[HomePage] continue step — auto-submitting (key=${stepKey})`);
    h.autoSubmittingContinue = true;
    h.continueAutoSubmitDepth++;
    rerender();
    try {
      // Bridge page: no user fields — skip validation like Submit Anyway.
      await handleCommonSubmit(true);
    } finally {
      h.continueAutoSubmitDepth--;
      const next = submitValidationStep(s);
      if (!isContinueKycStep(next.position, next.pageLabel)) {
        h.autoSubmittingContinue = false;
        h.continueAutoSubmitKey = null;
      }
      if (mounted()) rerender();
    }
    return true;
  }

  /** Schedule continue auto-submit from render (covers get-context / AA return paths). */
  function scheduleContinueAutoSubmitIfNeeded(s: AppStore): void {
    const step = submitValidationStep(s);
    if (!isContinueKycStep(step.position, step.pageLabel)) {
      if (h.continueAutoSubmitKey != null && !h.autoSubmittingContinue) {
        h.continueAutoSubmitKey = null;
      }
      return;
    }
    if (h.submitLoading || h.autoSubmittingContinue) return;
    if (h.continueAutoSubmitDepth >= 3) return;

    const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
    const pageId = toStrOrNull(withAuth?.context?.page?.id) ?? '';
    const stepKey = `continue|${pageId}|${step.position ?? ''}`;
    // Reserve immediately so re-renders do not enqueue multiple submits.
    if (h.continueAutoSubmitKey === stepKey || h.continueAutoSubmitKey === `sched:${stepKey}`) {
      return;
    }
    h.continueAutoSubmitKey = `sched:${stepKey}`;

    postFrame.push(() => {
      if (!mounted()) return;
      if (h.continueAutoSubmitKey !== `sched:${stepKey}`) return;
      h.continueAutoSubmitKey = null;
      void maybeAutoSubmitContinueStep(s);
    });
  }

  /** `additional_nominee*`: toast only — submit button stays enabled. */
  function toastAndBlockIfAdditionalNomineeTotalNot100(s: AppStore): boolean {
    const step = submitValidationStep(s);
    if (!FV.isAdditionalNomineeKycStep(step.position, step.pageLabel)) {
      return false;
    }
    const activeFields = getActiveFields(s);
    const fieldList = (activeFields?.fields as any[] | null | undefined) ?? [];
    const msg = FV.validateAdditionalNomineeSubmitPercentageRequired100({
      fields: fieldList,
      formData: formNotifier.formData,
      runtimeFieldVisibility: formNotifier.fieldVisibility,
      company: widget.company,
      position: step.position,
      pageLabel: step.pageLabel,
    });
    if (msg == null) return false;
    Fluttertoast.showToast({
      msg,
      long: true,
      gravity: 'TOP',
      backgroundColor: '#F57C00', // Colors.orange.shade700
      textColor: '#FFFFFF',
    });
    return true;
  }


  async function maybeAutoSkipAdditionalNomineeForMaxThree(s: AppStore): Promise<boolean> {
    if (!FV.kNomineeMaxThreeOnly) return false;
    // Allow nested skip for additional_nominee → additional_nominee_second (max 2).
    if (h.autoSkipAdditionalNomineeDepth >= 2) return false;
    if (!mounted()) return false;

    const step = submitValidationStep(s);
    if (!FV.isAdditionalNomineeKycStep(step.position, step.pageLabel)) {
      return false;
    }

    const fieldList = (getActiveFields(s)?.fields as any[] | null | undefined) ?? [];
    const prior = FV.readPriorNomineeAllocatedPercent({
      formData: formNotifier.formData,
      fields: fieldList,
      position: step.position,
      pageLabel: step.pageLabel,
    });
    if (prior < 99.999) {
      debugPrint(`[HomePage] Max-3: additional_nominee prior=${prior} — not auto-skipping`);
      return false;
    }

    debugPrint(
      `[HomePage] Max-3: auto-skipping ${step.position}/${step.pageLabel} ` +
        `(prior=${prior} depth=${h.autoSkipAdditionalNomineeDepth})`,
    );
    formNotifier.formData[FV.kExtraSecondNomineeField] = 'No';
    if (findFieldDefByName(fieldList, FV.kRemainNomineePercentField) != null) {
      formNotifier.formData[FV.kRemainNomineePercentField] = '100';
    }
    if (findFieldDefByName(fieldList, FV.kRemainNomineePercent2Field) != null) {
      formNotifier.formData[FV.kRemainNomineePercent2Field] = '100';
    }
    if (findFieldDefByName(fieldList, FV.kTotalNomineePercentage2Field) != null) {
      formNotifier.formData[FV.kTotalNomineePercentage2Field] = '100';
    }

    h.autoSkipAdditionalNomineeDepth++;
    try {
      await handleCommonSubmit(true);
    } finally {
      h.autoSkipAdditionalNomineeDepth--;
    }
    return true;
  }

  function showValidationFailureToast(): void {
    const formToast = formNotifier.validationToastMessage;
    if (formToast != null && formToast.trim().length > 0) {
      Fluttertoast.showToast({
        msg: formToast,
        long: true,
        gravity: 'TOP',
        backgroundColor: RED_700,
        textColor: '#FFFFFF',
      });
      return;
    }
    const errors = formNotifier.errors;
    const errorValues = Object.values(errors);
    if (errorValues.length > 0) {
      const firstError = errorValues[0];
      if (firstError != null && toStr(firstError).length > 0) {
        Fluttertoast.showToast({
          msg: toStr(firstError),
          long: true,
          gravity: 'TOP',
          backgroundColor: RED_700,
          textColor: '#FFFFFF',
        });
        return;
      }
    }
    Fluttertoast.showToast({
      msg: 'Please fill all required fields correctly',
      long: true,
      gravity: 'TOP',
      backgroundColor: RED_700,
      textColor: '#FFFFFF',
    });
  }

  /** BP Wealth personal-details: UI grouping for standing-instruction fields (collapsed by default). */
  function bpWealthPersonalDetailsStandingUi(position: string | null | undefined, pageLabel: string | null | undefined): boolean {
    return isBpWealthCompany() && ((position ?? '') === 'personal_details' || (pageLabel ?? '') === 'personal_details');
  }

  function isOnboardingAuthStep(position: string | null | undefined, pageLabel: string | null | undefined): boolean {
    const p = (position ?? '').toLowerCase();
    const l = (pageLabel ?? '').toLowerCase();
    if (p === 'mobile' || l === 'mobile') return true;
    if (p === 'mobile_otp' || p.startsWith('mobile_otp')) return true;
    if (p === 'email_otp' || p.startsWith('email_otp')) return true;
    return isEmailCaptureStep(position, pageLabel);
  }

  /** Mobile login Send OTP must always hit `/api/get-user` — never kyc-post-v2. */
  function isMobileLoginSendOtpStep(
    position: string | null | undefined,
    pageLabel: string | null | undefined,
  ): boolean {
    const p = (position ?? '').toLowerCase();
    const l = (pageLabel ?? '').toLowerCase();
    return p === 'mobile' || l === 'mobile';
  }

  /**
   * Stale JWT on the login screen used to flip `isAuth=true` and route Continue to
   * `handleCommonSubmit` (no get-user → no SMS). Force the Send-OTP path instead.
   */
  async function submitPrimaryAction(opts: {
    isAuth: boolean;
    position: string | null | undefined;
    pageLabel: string | null | undefined;
    skipValidation?: boolean;
  }): Promise<void> {
    const skipValidation = opts.skipValidation ?? false;
    const forceGetUser = isMobileLoginSendOtpStep(opts.position, opts.pageLabel);
    if (opts.isAuth && !forceGetUser) {
      await handleCommonSubmit(skipValidation);
      return;
    }
    if (forceGetUser && opts.isAuth) {
      debugPrint(
        '[HomePage] Mobile Send OTP — forcing get-user path (ignoring stale isAuth token)',
      );
    }
    await handleSubmit(skipValidation);
  }

  function isEmailCaptureStep(position: string | null | undefined, pageLabel: string | null | undefined): boolean {
    const p = (position ?? '').toLowerCase();
    const l = (pageLabel ?? '').toLowerCase();
    if (p === 'email_otp' || p.startsWith('email_otp')) return false;
    if (p === 'email' || l === 'email' || p === 'emailid' || p === 'email_id') {
      return true;
    }
    return p.startsWith('email') && !p.startsWith('email_otp');
  }

  function isPersonalDetailsStep(position: string | null | undefined, pageLabel: string | null | undefined): boolean {
    return (position ?? '') === 'personal_details' || (pageLabel ?? '') === 'personal_details';
  }

  function isRpdBankConfirmStep(position: string | null | undefined, pageLabel: string | null | undefined): boolean {
    return position === 'rpd' || pageLabel?.toLowerCase() === 'rpd';
  }

  /** When user returns from RPD via back, backend expects `rpd_return: true` on personal_details submit. */
  function applyRpdReturnFieldIfNeeded(s: AppStore, fieldList: any[]): void {
    const ctx = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
    const position = toStrOrNull(ctx?.position)?.toLowerCase() ?? '';
    const pageLabel = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? '';
    if (!isPersonalDetailsStep(position, pageLabel)) return;

    if (!s.rpdReturn) {
      const stale = formNotifier.formData.rpd_return;
      if (stale === true || (typeof stale === 'string' && stale.toLowerCase() === 'true')) {
        delete formNotifier.formData.rpd_return;
        h.activeFieldsSyncKey = null;
        debugPrint('[HomePage] personal_details: removed stale rpd_return form value');
      }
      return;
    }

    const existing = formNotifier.formData.rpd_return;
    if (existing === true || (typeof existing === 'string' && existing.toLowerCase() === 'true')) {
      return;
    }

    for (const f of fieldList) {
      if (!isMap(f)) continue;
      if (toStrOrNull(f.name) !== 'rpd_return') continue;
      const type = toStrOrNull(f.type) ?? 'hidden';
      formNotifier.handleChange('rpd_return', true, {
        type,
        validationType: toStrOrNull(f.validation),
      });
      debugPrint('[HomePage] personal_details: rpd_return form field set to true');
      return;
    }
  }

  function submissionIncludedRpdReturn(
    s: AppStore,
    submissionData: AnyMap,
    opts: {position: string | null; pageLabel: string | null},
  ): boolean {
    if (!isPersonalDetailsStep(opts.position, opts.pageLabel)) return false;
    if (s.rpdReturn) return true;
    const v = submissionData.rpd_return;
    return v === true || (v != null && toStr(v).toLowerCase() === 'true');
  }

  /** After personal_details submit with RPD return — stop passing `rpd_return` on later steps. */
  function clearRpdReturnState(s: AppStore): void {
    const hadGlobal = s.rpdReturn;
    const hadForm = Object.prototype.hasOwnProperty.call(formNotifier.formData, 'rpd_return');
    if (!hadGlobal && !hadForm) return;
    s.setRpdReturn(false);
    delete formNotifier.formData.rpd_return;
    h.activeFieldsSyncKey = null;
    debugPrint('[HomePage] rpd_return cleared after personal_details submit');
  }

  /** Personal details fields currently set to Yes for tax residency outside India. */
  function fatcaTaxResidencyYesFields(fieldList: any[]): AnyMap[] {
    const out: AnyMap[] = [];
    for (const raw of fieldList) {
      if (!isMap(raw)) continue;
      const f: AnyMap = {...raw};
      if (!CF.isTaxResidencyOutsideIndiaField(f)) continue;
      const name = toStrOrNull(f.name) ?? '';
      if (name.length === 0) continue;
      if (CF.isAffirmativeYesValue(formNotifier.formData[name])) {
        out.push(f);
      }
    }
    return out;
  }

  function resetFatcaTaxResidencyFieldsToNo(fields: AnyMap[]): void {
    for (const f of fields) {
      const name = toStrOrNull(f.name) ?? '';
      if (name.length === 0) continue;
      const values = f.values as any[] | null | undefined;
      const vNo = matchRadioOption(values, 'No');
      formNotifier.handleChange(name, vNo ?? 'No', {
        type: toStrOrNull(f.type) ?? 'select',
        validationType: toStrOrNull(f.validation),
        validateWith: toStrOrNull(f.validateWith),
      });
    }
  }

  /** After header refresh / get-context reload, unblock submit if form is not Yes. */
  function clearFatcaTaxResidencySubmitBlockIfFormAllows(fieldList: any[]): void {
    if (fatcaTaxResidencyYesFields(fieldList).length > 0) return;
    if (!h.fatcaTaxResidencyMustPickNo) return;
    if (mounted()) {
      setState(() => {
        h.fatcaTaxResidencyMustPickNo = false;
      });
    } else {
      h.fatcaTaxResidencyMustPickNo = false;
    }
  }

  async function refreshWorkflowFromHeader(s: AppStore): Promise<void> {
    s.clearLoadErrors();
    if (!mounted()) return;
    setState(() => {
      h.webViewReturnError = null;
      h.returnFlowMessage = 'Loading your next step...';
      h.fatcaTaxResidencyMustPickNo = false;
      h.refreshLoading = true;
    });
    try {
      await loadWorkflow({force: true});
      if (!mounted()) return;
      const active = getActiveFields(s);
      const list = (active?.fields as any[] | null | undefined) ?? [];
      const flow = active?.conditionalFlow as any[] | null | undefined;
      formNotifier.updateFields(list, flow, {fieldsWithAuth: s.fieldsWithAuth});
      runPersonalDetailsBpWealthPipeline(s, list);
      applyRpdReturnFieldIfNeeded(s, list);
      clearFatcaTaxResidencySubmitBlockIfFormAllows(list);
      if (mounted()) rerender();
    } finally {
      // Always clear — same stuck-guard race as loadWorkflowActive.
      h.refreshLoading = false;
      if (mounted()) rerender();
    }
  }

  /** Resets tax residency to No, shows modal + toast. Returns true if submit must stop. */
  function enforceFatcaTaxResidencyNoOnSubmit(opts: {
    position: string | null;
    pageLabel: string | null;
    fieldList: any[];
  }): boolean {
    if (!isPersonalDetailsStep(opts.position, opts.pageLabel)) return false;
    const yesFields = fatcaTaxResidencyYesFields(opts.fieldList);
    if (!h.fatcaTaxResidencyMustPickNo && yesFields.length === 0) return false;

    if (yesFields.length > 0) {
      resetFatcaTaxResidencyFieldsToNo(yesFields);
    }
    if (mounted()) {
      setState(() => {
        h.fatcaTaxResidencyMustPickNo = true;
      });
    } else {
      h.fatcaTaxResidencyMustPickNo = true;
    }
    if (mounted()) rerender();

    Fluttertoast.showToast({
      msg: 'Tax Residency outside India must be marked as No to continue.',
      long: true,
      gravity: 'TOP',
      backgroundColor: RED_700,
      textColor: '#FFFFFF',
    });
    // WidgetsBinding.instance.addPostFrameCallback
    setTimeout(() => {
      if (!mounted()) return;
      showFatcaTaxResidencyBlockedModal();
    }, 0);
    return true;
  }

  /** FATCA: eKYC cannot proceed when tax residency outside India is Yes. */
  function showFatcaTaxResidencyBlockedModal(): void {
    h.fatcaModalVisible = true;
    rerender();
  }

  function showDdpiSebiCircularModal(): void {
    h.ddpiModalVisible = true;
    rerender();
  }

  /** PAN capture (`detailspan`), PAN verify (`pan`/`pan10`), and KRA details (`kradetails`): **DD/MM/YYYY**. */
  function usesDdMmYyyyPanDateStep(position: string | null | undefined, pageLabel: string | null | undefined): boolean {
    if (CF.isKraDetailsStep(position, pageLabel)) return true;
    const p = (position ?? '').toLowerCase();
    const l = (pageLabel ?? '').toLowerCase();
    if (p.startsWith('detailspan') || l.startsWith('detailspan')) return true;
    if (p.startsWith('pan_upload') || l.startsWith('pan_upload')) return false;
    // Match pan / pan10 / pan_verify (not pan_upload).
    return (
      p === 'pan' ||
      l === 'pan' ||
      (p.startsWith('pan') && !p.includes('upload')) ||
      (l.startsWith('pan') && !l.includes('upload'))
    );
  }

  /** Primary submit text: strip trailing arrows/chevrons from API `buttonName` (avoids double-arrow UI). */
  function primarySubmitLabel(opts: {
    isMobileStep: boolean;
    isEmailStep?: boolean;
    submitButton: AnyMap | null | undefined;
  }): string {
    // Login steps use Continue; the backend handles email OTP after the email submit.
    if (opts.isMobileStep) return 'Continue';
    if (opts.isEmailStep) return 'Continue';
    let s = toStr(opts.submitButton?.buttonName ?? 'Continue').trim();
    if (s.length === 0) s = 'Continue';
    for (;;) {
      const t = s.replace(/[\s→➜➤▶›>]+$/, '');
      if (t === s || t.length === 0) break;
      s = t.trim();
    }
    return s.length === 0 ? 'Continue' : s;
  }

  function isNomineeSubmitDisabled(position: string | null | undefined, pageLabel: string | null | undefined): boolean {
    return FV.isNomineeSubmitCtaDisabled({
      formData: formNotifier.formData,
      position,
      pageLabel,
    });
  }

  function findFieldDefByName(fieldList: any[], name: string): AnyMap | null {
    for (const f of fieldList) {
      if (isMap(f) && toStrOrNull(f.name) === name) {
        return f;
      }
    }
    return null;
  }

  function setAddNomineeSelection(opts: {
    fieldList: any[];
    yes: boolean;
    position: string | null;
    pageLabel: string | null;
  }): void {
    const def = findFieldDefByName(opts.fieldList, FV.kAddNomineeField);
    if (def == null) return;
    const values = def.values as any[] | null | undefined;
    const pick = FV.resolveKycYesNoOptionValue(values, opts.yes ? 'Yes' : 'No');
    if (!opts.yes) {
      FV.clearMainNomineeBlockFormData({
        formData: formNotifier.formData,
        fields: opts.fieldList,
      });
    }
    formNotifier.handleChange(FV.kAddNomineeField, pick, {
      type: toStrOrNull(def.type) ?? 'select',
      validationType: toStrOrNull(def.validation),
      validateWith: toStrOrNull(def.validateWith),
    });
    // Web: Yes → Nominee1 Name = father's name, Relation = Father.
    if (opts.yes) {
      FV.syncNomineeFatherNameAutofill({
        formData: formNotifier.formData,
        fields: opts.fieldList,
        fieldsWithAuth: store.fieldsWithAuth,
        position: opts.position,
        pageLabel: opts.pageLabel,
      });
    }
    if (mounted()) rerender();
  }

  function buildNomineeKycFormLayout(opts: {
    visibleFieldsForDisplay: any[];
    otpField: AnyMap | null;
    otpFieldName: string | null;
    hasAadharImage: boolean;
    activeFields: any;
    store: AppStore;
    fieldList: any[];
    position: string | null;
    pageLabel: string | null;
    ctx: AnyMap | null;
  }): React.ReactNode[] {
    const {fieldList, position, pageLabel} = opts;
    const addingNominee = FV.isAddNomineeSelectedYes(formNotifier.formData);
    const rows: React.ReactNode[] = [];

    // Always show Add Nominee Details Yes/No (API field) — was hidden by custom landing.
    const addNomineeField = findFieldDefByName(fieldList, FV.kAddNomineeField);
    if (addNomineeField != null) {
      rows.push(
        <React.Fragment key="nominee-add-nominee-field">
          {buildFormFieldRow({
            field: {...addNomineeField},
            otpField: opts.otpField,
            otpFieldName: opts.otpFieldName,
            hasAadharImage: opts.hasAadharImage,
            activeFields: opts.activeFields,
            store: opts.store,
            fieldList,
            position,
            pageLabel,
            ctx: opts.ctx,
          })}
        </React.Fragment>,
      );
    }

    if (addingNominee) {
      // Same fields as web only: nominee1_* → add_2_nominee → nominee2_* → add_3 → nominee3_*.
      // No dashed "+ Add" chrome / extra hints — API checkboxes + inputs as-is.
      for (const raw of opts.visibleFieldsForDisplay) {
        if (!isMap(raw)) continue;
        const fieldMap: AnyMap = {...raw};
        const name = toStrOrNull(fieldMap.name) ?? '';
        if (!NomineeStepSection.isNomineeFormContentField(name)) continue;

        // Additional-nominee steps (4–10) still use dashed "+ Add" chrome.
        if (
          FV.isAdditionalNomineeKycStep(position, pageLabel) &&
          NomineeStepSection.shouldRenderStyledAddCheckbox({
            name,
            formData: formNotifier.formData,
          })
        ) {
          rows.push(
            <NomineeStepSection.optionalAddCheckboxButton
              key={`nominee-add-${name}`}
              onTap={() => {
                formNotifier.handleChange(name, true, {
                  type: toStrOrNull(fieldMap.type) ?? 'checkbox',
                  validationType: toStrOrNull(fieldMap.validation),
                  validateWith: toStrOrNull(fieldMap.validateWith),
                });
                if (mounted()) rerender();
              }}
            />,
          );
          continue;
        }

        if (
          FV.isAdditionalNomineeKycStep(position, pageLabel) &&
          FV.isNomineeStyledAddCheckboxField(name) &&
          CF.isCheckboxCheckedValue(formNotifier.formData[name])
        ) {
          continue;
        }

        rows.push(
          <React.Fragment key={`nominee-row-${name}`}>
            {buildFormFieldRow({
              field: fieldMap,
              otpField: opts.otpField,
              otpFieldName: opts.otpFieldName,
              hasAadharImage: opts.hasAadharImage,
              activeFields: opts.activeFields,
              store: opts.store,
              fieldList,
              position,
              pageLabel,
              ctx: opts.ctx,
            })}
          </React.Fragment>,
        );
      }
    }

    return rows;
  }

  /** One dynamic form row (shared by main list and Standing Instructions expansion). */
  function buildFormFieldRow(opts: {
    field: AnyMap;
    otpField: AnyMap | null;
    otpFieldName: string | null;
    hasAadharImage: boolean;
    activeFields: any;
    store: AppStore;
    fieldList: any[];
    position: string | null;
    pageLabel: string | null;
    ctx: AnyMap | null;
  }): React.ReactElement {
    const {field, otpField, otpFieldName, hasAadharImage, activeFields, fieldList, position, pageLabel, ctx} = opts;
    const name = toStrOrNull(field.name) ?? '';
    const type = toStrOrNull(field.type) ?? 'text';
    const lowerName = name.toLowerCase();
    const isAadharImageField = lowerName === 'aadhar_image' || lowerName === 'aadhaar_image';
    if (isAadharImageField && hasAadharImage) {
      return <View />;
    }
    if (otpField != null && name === otpFieldName) {
      return <View style={{paddingBottom: 20}}>{buildOtpVerifyCard(otpField, activeFields)}</View>;
    }

    if (
      FV.isAdditionalNomineeKycStep(position, pageLabel) &&
      NomineeStepSection.shouldRenderStyledAddCheckbox({
        name,
        formData: formNotifier.formData,
      })
    ) {
      return (
        <NomineeStepSection.optionalAddCheckboxButton
          onTap={() => {
            formNotifier.handleChange(name, true, {
              type,
              validationType: toStrOrNull(field.validation),
              validateWith: toStrOrNull(field.validateWith),
            });
            if (mounted()) rerender();
          }}
        />
      );
    }

    if (
      FV.isAdditionalNomineeKycStep(position, pageLabel) &&
      FV.isNomineeStyledAddCheckboxField(name) &&
      CF.isCheckboxCheckedValue(formNotifier.formData[name])
    ) {
      return <View />;
    }

    const label = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? null;
    const isBankScreen = position === 'bank' || position === 'bank_details' || label === 'bank';
    const isIfscField = isBankScreen && (name === 'ifsc' || name.toLowerCase().includes('ifsc'));
    const isBankAccountNumberInput =
      isBankScreen &&
      (lowerName === 'account_number' ||
        lowerName.replace(/[\s_-]+/g, '') === 'reenteraccountnumber' ||
        (toStrOrNull(field.validateWith) ?? '').trim().toLowerCase() === 'account_number');

    const editableFields = formNotifier.editableFieldsList;
    const disableFromConditionalFlow = editableFields.some(e => isMap(e) && e.name === name);
    // After address-confirm "No, Edit", allow changing fields (web parity).
    const disableOnFetchedDataReview =
      isAddressConfirmStep(position, pageLabel) &&
      (h.addressConfirmEditMode || h.digilockerConfirmEditMode)
        ? false
        : CF.fetchedDataReviewFieldReadOnly(position, pageLabel, field);
    const isKraContinueChoice = CF.isKraDetailsStep(position, pageLabel) && CF.kraDetailsContinueWithKraChoiceField(field);
    const isRpdBankConfirm = isRpdBankConfirmStep(position, pageLabel);
    const disable =
      isRpdBankConfirm || (!isKraContinueChoice && (disableFromConditionalFlow || disableOnFetchedDataReview));

    const isEmailStep = position === 'email' || position === 'emailid' || position === 'email_id' || label === 'email';
    const isEmailField =
      (name.toLowerCase() === 'email' ||
        name.toLowerCase() === 'email_id' ||
        name.toLowerCase() === 'emailid' ||
        name.toLowerCase().includes('email')) &&
      type === 'text';

    const isSegmentsCb =
      ((position ?? '').toLowerCase() === 'segments' || (pageLabel ?? '').toLowerCase() === 'segments') &&
      type.toLowerCase() === 'checkbox';
    const isFileFieldRow = type.toLowerCase() === 'file';

    const isPanExportField =
      lowerName.includes('pan') ||
      lowerName.includes('dob') ||
      lowerName.includes('birth') ||
      lowerName === 'name' ||
      lowerName === 'full_name' ||
      lowerName.includes('father');

    // PAN web card only (never KRA/DigiLocker — those use UIDAI address card).
    const isPanWebStep =
      (isPanKycStep(position, pageLabel) || KD.isDetailspanKycStep(position, pageLabel)) &&
      !CF.isKraDetailsStep(position, pageLabel) &&
      !CF.isDigilockerStep(position, pageLabel);
    const isFetchedReviewTight =
      CF.isDigilockerStep(position, pageLabel) || CF.isKraDetailsStep(position, pageLabel);
    const rowPadBottom = isSegmentsCb
      ? 10
      : isFileFieldRow
        ? 0
        : isPanWebStep
          ? 16
          : isFetchedReviewTight
            ? 10
            : 14;
    return (
      <View
        style={{
          paddingBottom: rowPadBottom,
          alignItems: 'stretch',
          // Never flex-grow file rows outside upload grid — stretches gaps / kills scroll.
          flex: undefined,
        }}>
        <FormFieldWidget
          key={isPanExportField ? `${name}|pe${h.panExportUiEpoch}` : name}
          name={name}
          displayName={field.displayName ?? name}
          type={type}
          secureNumeric={isBankAccountNumberInput}
          fileType={field.fileType as any[] | null | undefined}
          size={field.size}
          mandatory={field.mandatory === true}
          validation={field.validation}
          appearance={isPanWebStep ? 'panWeb' : 'default'}
          popupAfterSubmit={activeFields?.popupAfterSubmit as any[] | null | undefined}
          value={
            h.panExportDisplayOverride != null && name in h.panExportDisplayOverride
              ? h.panExportDisplayOverride[name]
              : coalesceFormFieldValue(
                  displayFormValue(name),
                  // Trading experience: never paint API defaultValue as selected (StockKart).
                  (() => {
                    const ln = name.toLowerCase();
                    const ld = (toStrOrNull(field.displayName) ?? '').toLowerCase();
                    const isTe =
                      ln.includes('trading_experience') ||
                      ln.includes('tradingexperience') ||
                      ld.includes('trading experience');
                    return isTe ? null : CF.resolveApiFieldSeedValue(field);
                  })(),
                  {type},
                )
          }
          onGoogleSignIn={handleGoogleSignIn}
          googleSignInLoading={h.googleSignInLoading}
          onChange={(n: string, v: any) => {
            if (isRpdBankConfirm) return;
            const f = fieldList.find(x => isMap(x) && x.name === n) ?? null;
            const previousValue = formNotifier.formData[n];
            const changedField: AnyMap = f ?? field;
            const isTaxResidencyYesOnPersonalDetails =
              isPersonalDetailsStep(position, pageLabel) &&
              CF.isTaxResidencyOutsideIndiaField(changedField) &&
              CF.isAffirmativeYesValue(v);
            if (
              isPersonalDetailsStep(position, pageLabel) &&
              CF.isTaxResidencyOutsideIndiaField(changedField) &&
              !CF.isAffirmativeYesValue(v)
            ) {
              if (h.fatcaTaxResidencyMustPickNo && mounted()) {
                setState(() => {
                  h.fatcaTaxResidencyMustPickNo = false;
                });
              }
            }
            if (isTaxResidencyYesOnPersonalDetails) {
              const values = changedField.values as any[] | null | undefined;
              const vNo = matchRadioOption(values, 'No');
              if (mounted()) {
                setState(() => {
                  h.fatcaTaxResidencyMustPickNo = true;
                });
              } else {
                h.fatcaTaxResidencyMustPickNo = true;
              }
              formNotifier.handleChange(n, vNo ?? 'No', {
                type: toStrOrNull(f?.type) ?? toStrOrNull(changedField.type) ?? 'select',
                validationType: toStrOrNull(f?.validation),
                validateWith: toStrOrNull(f?.validateWith),
              });
              if (mounted()) rerender();
              setTimeout(() => {
                if (!mounted()) return;
                showFatcaTaxResidencyBlockedModal();
              }, 0);
              return;
            }

            const isDdpiYesOnPersonalDetails =
              isPersonalDetailsStep(position, pageLabel) &&
              CF.isDdpiFormField(changedField) &&
              CF.isDdpiAffirmativeValue(v) &&
              !CF.isDdpiAffirmativeValue(previousValue);
            formNotifier.handleChange(n, v, {
              type: toStrOrNull(f?.type) ?? 'text',
              validationType: toStrOrNull(f?.validation),
              validateWith: toStrOrNull(f?.validateWith),
            });
            if (n === 'sebi_3years' || n === 'sebi_3year') {
              const pastVal = formNotifier.formData.past_action;
              if (typeof pastVal === 'boolean') {
                formNotifier.handleChange('past_action', '', {type: 'text'});
              }
            }
            if (isDdpiYesOnPersonalDetails) {
              setTimeout(() => {
                if (!mounted()) return;
                showDdpiSebiCircularModal();
              }, 0);
            }
            if (pageLabel === 'mobile' && (n === 'mobile' || n === 'phone' || n === 'mobile_number')) {
              setState(() => {
                h.showMobileError = false;
              });
            }
            const nLc = n.toLowerCase();
            const fieldValidation = (toStrOrNull(f?.validation) ?? '').toLowerCase();
            const isPanNumberField =
              nLc === 'pan_number' ||
              nLc === 'temp_pan_no' ||
              nLc === 'pan_no' ||
              fieldValidation === 'pan';
            if (
              isPanNumberField &&
              (isPanKycStep(position, pageLabel) || KD.isDetailspanKycStep(position, pageLabel))
            ) {
              // Prefer processed form value (uppercased / capped) over raw keystroke.
              const panValue = toStr(formNotifier.formData[n] ?? v ?? '')
                .trim()
                .toUpperCase();
              // Auto-fetch as soon as PAN length/format is complete — no keyboard Done needed.
              if (panValue.length === 10 && isValidIndianPan(panValue)) {
                void maybeFetchPanExportData({pan: panValue});
              }
            }
          }}
          onBlur={(n: string) => {
            formNotifier.handleBlur(n, {position, pageLabel});
            if (isIfscField) {
              const ifscValue = toStr(formNotifier.formData[n] ?? '');
              if (ifscValue.length === 11) {
                void fetchBankDetailsByIfsc(ifscValue);
              }
            }
            const nLc = n.toLowerCase();
            const blurField = fieldList.find(x => isMap(x) && x.name === n) ?? null;
            const fieldValidation = (toStrOrNull(blurField?.validation) ?? '').toLowerCase();
            const isPanNumberField =
              nLc === 'pan_number' ||
              nLc === 'temp_pan_no' ||
              nLc === 'pan_no' ||
              fieldValidation === 'pan';
            if (
              isPanNumberField &&
              (isPanKycStep(position, pageLabel) || KD.isDetailspanKycStep(position, pageLabel))
            ) {
              const panValue = toStr(formNotifier.formData[n] ?? '').trim().toUpperCase();
              if (panValue.length === 10 && isValidIndianPan(panValue)) {
                void maybeFetchPanExportData({pan: panValue});
              }
            }
          }}
          values={field.values as any[] | null | undefined}
          visible
          errorField={formNotifier.errors[name]}
          rows={typeof field.rows === 'number' && Number.isInteger(field.rows) ? field.rows : intTryParse(toStr(field.rows ?? ''))}
          cols={typeof field.cols === 'number' && Number.isInteger(field.cols) ? field.cols : intTryParse(toStr(field.cols ?? ''))}
          urlCompany={widget.company}
          workflowKey={opts.store.resolveWorkflowKey()}
          disable={disable}
          apiFieldMeta={field}
          useDdMmYyyyDateDisplay={usesDdMmYyyyPanDateStep(position, pageLabel)}
          onFieldFocus={
            Platform.OS === 'android' &&
            pageLabel === 'mobile' &&
            (name === 'mobile' || name === 'phone' || name === 'mobile_number')
              ? () => {
                  if (loginMobileAlreadyFilled()) return;
                  void maybeAutofillAndroidLoginMobile({
                    openHintIfEmpty: true,
                    forceHint: true,
                  });
                }
              : null
          }
        />
        {isEmailStep && isEmailField ? (
          <>
            <View style={{height: 12}} />
            <OutlinedButton
              fullWidth
              paddingVertical={12}
              paddingHorizontal={16}
              onPress={h.googleSignInLoading ? null : handleGoogleSignIn}>
              <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'center'}}>
                <MaterialIcon name="g_mobiledata" size={20} color={h.googleSignInLoading ? 'rgba(29,27,32,0.38)' : KycTheme.primary} />
                <View style={{width: 8}} />
                <Text style={{fontSize: 14, fontWeight: '500', color: h.googleSignInLoading ? 'rgba(29,27,32,0.38)' : KycTheme.primary}}>
                  {h.googleSignInLoading ? 'Signing in...' : 'Sign in with Google'}
                </Text>
              </View>
            </OutlinedButton>
          </>
        ) : null}
        {pageLabel === 'mobile' &&
        (name === 'mobile' || name === 'phone' || name === 'mobile_number') &&
        h.showMobileError ? (
          <>
            <View style={{height: 8}} />
            <View style={{flexDirection: 'row', alignItems: 'flex-start'}}>
              <MaterialIcon name="error_outline" size={16} color={RED_700} />
              <View style={{width: 4}} />
              <View style={{flex: 1}}>
                <Text style={{fontSize: 12, color: RED_700}}>Please enter a valid 10-digit mobile number</Text>
              </View>
            </View>
          </>
        ) : null}
      </View>
    );
  }

  async function prepareFormData(skipValidation: boolean): Promise<AnyMap> {
    const data: AnyMap = {...formNotifier.formData};
    // Do not send `save` in kyc-post-v2 body (backend expectation).

    const s = store;
    const activeFields = getActiveFields(s);
    const fieldList = activeFields?.fields as any[] | null | undefined;
    const ctx = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth.context : null;
    const nomineePos = toStrOrNull(ctx?.position);
    const nomineeLbl = toStrOrNull(ctx?.page?.data?.label);
    FV.applyNomineeStepSubmitPayload({
      data,
      fields: fieldList,
      runtimeFieldVisibility: formNotifier.fieldVisibility,
      company: widget.company,
      position: nomineePos,
      pageLabel: nomineeLbl,
    });

    // Add brokerage_plan for segments screen
    let panPos = typeof ctx?.position === 'string' ? ctx.position.toLowerCase() : '';
    let panLbl = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? '';
    if (panPos.length === 0 || panLbl.length === 0) {
      const unauth = resolveUnauthWorkflowStep(isMap(s.fields) ? s.fields : null);
      if (panPos.length === 0) panPos = unauth.position;
      if (panLbl.length === 0) panLbl = unauth.pageLabel;
    }
    const pathSegment = getKycPostPathSegment(ctx);
    if (KD.isPanVerifyKycPostStep(panPos, pathSegment)) {
      const normalized = KD.buildPanVerifyKycPostBody(data);
      for (const k of Object.keys(data)) delete data[k];
      Object.assign(data, normalized);
      syncPanVerifyFieldsToForm(normalized);
    } else if (usesDdMmYyyyPanDateStep(panPos, panLbl)) {
      const apiPanDob = KD.tryFormatKycPanDobForMatchApi(data.pan_dob_for_match);
      if (apiPanDob != null) data.pan_dob_for_match = apiPanDob;
      const rawName = data.name != null ? toStr(data.name) : null;
      if (rawName != null && rawName.trim().length > 0) {
        data.name = rawName.trim().toUpperCase();
      }
      const rawPan = data.pan_number != null ? toStr(data.pan_number) : null;
      if (rawPan != null && rawPan.trim().length > 0) {
        data.pan_number = rawPan.trim().toUpperCase();
      }
    }
    const position = toStrOrNull(ctx?.position)?.toLowerCase() ?? null;
    const rpdEditChoice = data.is_edit;
    if (position === 'segments' && widget.company.toLowerCase() === 'bpwealth') {
      // Legacy BP Wealth card UI forced these; keep submit parity for that company only.
      data.mtf = false;
      data.nse_slbm = false;
    }

    // Only send fields for the active step — not entire accumulated formData.
    if (fieldList != null) {
      const filtered = FV.isNomineeExtendedUiStep(nomineePos, nomineeLbl)
        ? FV.buildNomineeKycPostV2Body({data, fields: fieldList})
        : CF.filterKycPostV2BodyForStep({
            data,
            fields: fieldList,
            runtimeFieldVisibility: formNotifier.fieldVisibility,
            company: widget.company,
            position: nomineePos,
            pageLabel: nomineeLbl,
          });
      for (const k of Object.keys(data)) delete data[k];
      Object.assign(data, filtered);
      FV.syncExtraNomineeSubmitPayload({
        data,
        fields: fieldList,
        runtimeFieldVisibility: formNotifier.fieldVisibility,
        company: widget.company,
        position: nomineePos,
        pageLabel: nomineeLbl,
      });
      // After filter: re-inject step % total (filter drops hidden computed fields).
      FV.syncNomineeStepPercentTotalsSubmitPayload({
        data,
        fields: fieldList,
        position: nomineePos,
        pageLabel: nomineeLbl,
      });
    }

    // The RPD buttons own this choice even if the workflow hides the field.
    if (isRpdBankConfirmStep(position, nomineeLbl) && (rpdEditChoice === 'yes' || rpdEditChoice === 'no')) {
      data.is_edit = rpdEditChoice;
    }

    // Step filter drops companion keys like `{fileField}_pass` (not in API field list).
    // Web sends them with the upload — re-inject from formData for every File on this step.
    for (const [key, value] of Object.entries({...data})) {
      if (!isPickedFile(value)) continue;
      const passKey = `${key}_pass`;
      const passVal = formNotifier.formData[passKey];
      if (passVal == null) continue;
      const passStr = toStr(passVal);
      if (passStr.length === 0) continue;
      data[passKey] = passStr;
      debugPrint(`[HomePage] Re-injected PDF password field: ${passKey} (len=${passStr.length})`);
    }

    if (s.rpdReturn && isPersonalDetailsStep(nomineePos, nomineeLbl)) {
      data.rpd_return = true;
    }

    // Dart built an unused http.MultipartRequest here for file steps and returned [data]
    // (caller uses multipart separately); nothing observable, so it is not replicated.
    return data;
  }

  async function handleSubmit(skipValidation: boolean): Promise<void> {
    h.submitError = '';
    h.submitSuccess = '';
    const s = store;
    // RN-only: a focused DD/MM/YYYY text input must be committed before reading form data.
    commitPendingDateInputs();

    // Enforce Terms & Conditions on mobile login step
    if (!skipValidation) {
      const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
      const ctx = isMap(withAuth?.context) ? withAuth!.context : null;

      let position = typeof ctx?.position === 'string' ? ctx.position.toLowerCase() : '';
      let label = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? '';

      if (position.length === 0 || label.length === 0) {
        const unauth = resolveUnauthWorkflowStep(isMap(s.fields) ? s.fields : null);
        if (position.length === 0) position = unauth.position;
        if (label.length === 0) label = unauth.pageLabel;
      }

      debugPrint(`[HomePage] _handleSubmit position=${position} label=${label}`);

      const isMobileScreen = position === 'mobile' || label === 'mobile';
      if (isMobileScreen) {
        if (!h.termsAccepted) {
          setState(() => {
            h.showTermsError = true;
            h.showMobileError = false;
          });
          Fluttertoast.showToast({
            msg: 'Please accept the Terms & Conditions to continue',
            long: true,
            gravity: 'TOP',
            backgroundColor: RED_700,
            textColor: '#FFFFFF',
          });
          return;
        }
        const mobile = formNotifier.formData.mobile ?? formNotifier.formData.phone ?? formNotifier.formData.mobile_number ?? '';
        const digits = toStr(mobile).replace(/\D/g, '');
        if (digits.length !== 10 || !/^[6-9]/.test(digits)) {
          setState(() => {
            h.showMobileError = true;
            h.showTermsError = false;
          });
          Fluttertoast.showToast({
            msg: 'Please enter a valid 10-digit mobile number',
            long: true,
            gravity: 'TOP',
            backgroundColor: RED_700,
            textColor: '#FFFFFF',
          });
          return;
        }
      }
    }

    if (!skipValidation) {
      const step = submitValidationStep(s);
      const isValid = formNotifier.validate({
        company: widget.company,
        position: step.position,
        pageLabel: step.pageLabel,
      });
      if (!isValid) {
        debugPrint('[HomePage] Send OTP / Submit: validation failed');
        debugPrint(`[HomePage] Validation errors: ${JSON.stringify(formNotifier.errors)}`);
        showValidationFailureToast();
        return;
      }
      if (toastAndBlockIfAdditionalNomineeTotalNot100(s)) return;
    }
    Keyboard.dismiss();
    debugPrint('[HomePage] Send OTP / Submit START');
    setState(() => {
      beginSubmitTransition(s);
      h.submitLoading = true;
    });

    try {
      s.clearAuthError();

      const data = await prepareFormData(skipValidation);
      // Mobile login: API expects only mobile_number (10 digits). Extra keys / wrong names break SMS.
      const sendStep = submitValidationStep(s);
      const sendPos = (sendStep.position ?? '').toLowerCase();
      const sendLabel = (sendStep.pageLabel ?? '').toLowerCase();
      const isMobileSend = sendPos === 'mobile' || sendLabel === 'mobile';
      if (isMobileSend) {
        const raw =
          data.mobile_number ?? data.mobile ?? data.phone ?? formNotifier.formData.mobile_number ?? '';
        const digits = toStr(raw).replace(/\D/g, '').slice(-10);
        for (const k of Object.keys(data)) delete data[k];
        data.mobile_number = digits;
        h.persistedMobileDigitsForOtp = digits;
        // Fresh mobile login: drop any previous JWT before unauth get-user.
        debugPrint('[HomePage] Mobile Send OTP — clearing previous tokens before get-user');
        await KycAPI.clearJourneySession(widget.company, widget.workflowName);
        clearAuthenticatedStepCache();
        h.isAuthenticated = false;
        s.clearLoadErrors();
      }
      debugPrint(`[HomePage] Form data (Send OTP): ${JSON.stringify(data)}`);
      const activeFields = getActiveFields(s);
      const fieldList = (activeFields?.fields as any[] | null | undefined) ?? [];
      const hasFile = fieldList.some(f => isMap(f) && f.type === 'file') || Object.values(data).some(v => isPickedFile(v));

      // Check saveFilesAPI flag from context.page (check both fieldsWithAuth and fields)
      const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
      const workflow = isMap(s.fields) ? s.fields : null;
      const ctx = (withAuth?.context ?? workflow?.context) as AnyMap | null | undefined;
      const page = isMap(ctx?.page) ? ctx!.page : null;
      const saveFilesAPI = page?.saveFilesAPI === true;
      debugPrint(`[HomePage] _handleSubmit saveFilesAPI flag: ${saveFilesAPI}`);

      // Flutter parity (Meon-KYC-BP `_handleSubmit`):
      // - Mobile Send OTP / login submit → `/api/get-user/...` (NOT web `kyc_post`)
      // - Later authenticated steps use `/api/kyc-post-v2/...` via the step submit path
      const endpoint = `/api/get-user/${widget.company}/${widget.workflowName}`;
      const fullUrl = `${EnvConfig.baseUrl}${endpoint}`;
      debugPrint(`[HomePage] _handleSubmit hasFile=${hasFile}`);
      debugPrint(`[HomePage] _handleSubmit FULL URL: ${fullUrl}`);
      debugPrint(`[HomePage] _handleSubmit ENDPOINT: ${endpoint}`);
      if (isMobileSend) {
        debugPrint(
          `[HomePage] Mobile Send OTP via get-user (Flutter parity) mobile=${toStr(data.mobile_number)}`,
        );
      }

      // If saveFilesAPI is true, upload files separately first
      if (hasFile && saveFilesAPI) {
        debugPrint('[HomePage] _handleSubmit saveFilesAPI=true: Uploading files separately to /api/upload_files_new');
        const filesToUpload: Array<[string, PickedFile]> = [];

        // Extract files from data
        for (const [k, v] of Object.entries(data)) {
          if (isPickedFile(v)) {
            filesToUpload.push([k, v]);
          }
        }

        // Upload each file separately to /api/upload_files_new
        for (const [fileKey, file] of filesToUpload) {
          // e.g., signature_upload, pan_upload, etc.
          try {
            debugPrint(`[HomePage] _handleSubmit Uploading file: ${fileKey} = ${file.path}`);
            const uploadRes = await ApiClient.postMultipart(
              async () => ({
                method: 'POST' as const,
                url: `${EnvConfig.baseUrl}/api/upload_files_new`,
                fields: {},
                files: [{field: fileKey, path: file.path, filename: file.name, contentType: file.mimeType}],
                headers: {accept: '*/*'},
              }),
              {skipRefreshOn401: true},
            );
            debugPrint(`[HomePage] _handleSubmit File upload response for ${fileKey}: ${uploadRes.statusCode}`);

            if (uploadRes.statusCode < 200 || uploadRes.statusCode >= 300) {
              debugPrint(`[HomePage] _handleSubmit File upload failed for ${fileKey}: ${uploadRes.body}`);
              Fluttertoast.showToast({
                msg: `Failed to upload ${fileKey}`,
                gravity: 'TOP',
              });
              if (mounted()) {
                clearSubmitFreeze();
                setState(() => {
                  h.submitLoading = false;
                });
              }
              return;
            }
          } catch (e) {
            debugPrint(`[HomePage] _handleSubmit Error uploading file ${fileKey}: ${e}`);
            Fluttertoast.showToast({
              msg: `Error uploading file: ${e}`,
              gravity: 'TOP',
            });
            if (mounted()) {
              clearSubmitFreeze();
              setState(() => {
                h.submitLoading = false;
              });
            }
            return;
          }
        }

        // Remove files from data after successful upload
        for (const [key] of filesToUpload) {
          delete data[key];
        }
        debugPrint('[HomePage] _handleSubmit Files uploaded successfully, continuing with form submission');
      }

      const postGetUser = async (timeoutMs?: number): Promise<HttpResponse> => {
        if (hasFile && !saveFilesAPI) {
          return ApiClient.postMultipart(async () => {
            const fields: Record<string, string> = {};
            const files: Array<{field: string; path: string; filename?: string; contentType?: string}> = [];
            for (const [k, v] of Object.entries(data)) {
              if (isPickedFile(v)) {
                files.push({field: k, path: v.path, filename: v.name, contentType: v.mimeType});
              } else if (typeof v === 'boolean') {
                fields[k] = String(v);
              } else if (v != null) {
                fields[k] = toStr(v);
              }
            }
            return {method: 'POST' as const, url: fullUrl, fields, files, headers: {}};
          });
        }
        const headers = {'Content-Type': 'application/json'};
        return KycAPI.submitKyc(widget.company, widget.workflowName, data, headers, {
          timeoutMs: timeoutMs ?? (isMobileSend ? 18_000 : undefined),
        });
      };

      let res: HttpResponse;
      try {
        res = await postGetUser();
      } catch (firstErr: any) {
        // SMS often already went out while the HTTP socket hung. One clean retry —
        // better a possible second SMS than a stuck mobile screen.
        const msg = toStr(firstErr);
        const timedOut =
          msg.toLowerCase().includes('timeout') ||
          msg.toLowerCase().includes('timed out') ||
          msg.toLowerCase().includes('aborted');
        if (isMobileSend && timedOut) {
          debugPrint(`[HomePage] get-user timed out after SMS likely sent — retry once: ${msg}`);
          Fluttertoast.showToast({
            msg: 'OTP may have been sent. Retrying…',
            gravity: 'TOP',
          });
          await delay(800);
          res = await postGetUser(15_000);
        } else {
          throw firstErr;
        }
      }
      const bodyLower = res.body.toLowerCase();
      const needsFreshSession =
        res.statusCode === 401 ||
        res.statusCode === 404 ||
        bodyLower.includes('user not found') ||
        bodyLower.includes('invalid token') ||
        bodyLower.includes('token expired') ||
        bodyLower.includes('unauthorized');
      if (needsFreshSession) {
        debugPrint(
          `[HomePage] get-user failed (${res.statusCode}) — clearing tokens and retrying once for SMS`,
        );
        await StorageService.clearAuthTokens();
        clearAuthenticatedStepCache();
        s.clearAuthError();
        res = await postGetUser(15_000);
      }

      await handleSubmitResponse(res, s);
    } catch (e: any) {
      debugPrint(`[HomePage] Send OTP / Submit Exception: ${e}\n${e?.stack ?? ''}`);
      const msg = toStr(e);
      const timedOut =
        msg.toLowerCase().includes('timeout') ||
        msg.toLowerCase().includes('timed out') ||
        msg.toLowerCase().includes('aborted');
      Fluttertoast.showToast({
        msg: timedOut
          ? 'Request timed out. If you got the OTP SMS, tap Send OTP again to open the OTP screen.'
          : msg,
        gravity: 'TOP',
        long: timedOut,
      });
    } finally {
      if (mounted() && h.submitFrozenPage != null) {
        clearSubmitFreeze();
        setState(() => {
          h.submitLoading = false;
        });
      }
      debugPrint('[HomePage] Send OTP / Submit DONE');
    }
  }


  /** `jsonDecode(body) as Map<String, dynamic>?` — anything that is not an object (or null) throws in Dart. */
  function decodeJsonMapOrNull(text: string): AnyMap | null {
    const v = JSON.parse(text);
    if (v === null) return null;
    if (isMap(v)) return v;
    throw new Error('not a map');
  }

  async function handleSubmitResponse(res: HttpResponse, s: AppStore): Promise<void> {
    debugPrint(
      `[HomePage] _handleSubmitResponse status=${res.statusCode} body=${res.body.length > 300 ? res.body.substring(0, 300) + '...' : res.body}`,
    );
    let body: AnyMap | null;
    try {
      body = decodeJsonMapOrNull(res.body);
    } catch (_) {
      body = null;
    }
    try {
      if (res.statusCode >= 200 && res.statusCode < 300 && body?.success === true) {
        const fpr = isMap(body.first_page_response) ? body.first_page_response : null;
        const fprSpecial = fpr != null && isMap(fpr.special_json) ? fpr.special_json : null;
        debugPrint(
          `[HomePage] get-user first_page_response=${JSON.stringify(fpr)} special=${JSON.stringify(fprSpecial)} msg=${toStr(body.msg)}`,
        );
        const ctxBeforeRefresh = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
        const submitPosition = toStrOrNull(ctxBeforeRefresh?.position)?.toLowerCase() ?? '';
        const submitLabel = toStrOrNull(ctxBeforeRefresh?.page?.data?.label)?.toLowerCase() ?? '';
        const submittedPersonalDetailsWithRpdReturn = s.rpdReturn && isPersonalDetailsStep(submitPosition, submitLabel);

        // Tokens must be stored before get-context (Authorization header).
        // Nested / alternate keys (refresh_token, refresh, token) handled in authSession.
        const persistedTokens = await persistAuthTokensFromBody(body);
        const token =
          persistedTokens.accessToken ?? (await StorageService.getAccessToken());
        void StorageService.setAuthSuccess('true');
        void StorageService.setMessage(toStrOrNull(body?.msg) ?? '');
        void StorageService.setUserStep(toStrOrNull(body?.position) ?? '');
        const formSnapshot: AnyMap = {...formNotifier.formData};
        const digitsBeforeReset = digitsFromFormMapOnly(formSnapshot);
        if (digitsBeforeReset.length === 10) {
          h.persistedMobileDigitsForOtp = digitsBeforeReset;
        }
        const emailBeforeReset = resolveEmailForOtpUi(formSnapshot);
        if (emailBeforeReset.includes('@')) {
          h.persistedEmailForOtp = emailBeforeReset;
        }
        if (submittedPersonalDetailsWithRpdReturn) {
          clearRpdReturnState(s);
        }

        const otpSetSignal = isOtpSetLoginSignal(body, fpr);
        const loginKind: 'mobile' | 'email' | null =
          digitsBeforeReset.length === 10
            ? 'mobile'
            : emailBeforeReset.includes('@')
              ? 'email'
              : null;

        // Fast path: get-user often embeds the next step in first_page_response.
        // For onefc, FPR is often only `{special_json:{msg:"OTP set"}}` — no page fields.
        let skippedBlockingContext = false;
        if (isMap(fpr) && s.applyAuthContextPayload(fpr)) {
          skippedBlockingContext = true;
          debugPrint('[HomePage] Applied first_page_response — skipping blocking get-context');
          void s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '', {
            silent: true,
            timeoutMs: 20_000,
          });
        } else {
          // Keep filled values visible until get-context returns; then clear and apply new step.
          const contextResult = await refreshContextAfterSubmitOrKeepSession(s, {
            timeoutMs: 25_000,
            retryTimeoutMs: 20_000,
          });
          if (contextResult !== 'ok') {
            // OTP SMS already sent but get-context hung — do NOT stay on mobile login.
            if (otpSetSignal && loginKind != null && token != null && token.length > 0) {
              debugPrint(
                `[HomePage] get-context failed after OTP set — synthesizing ${loginKind}_otp step`,
              );
              s.applyAuthContextPayload(synthesizeLoginOtpContext(loginKind));
              // Replace synthetic page with real get-context when network recovers.
              void s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '', {
                silent: true,
                timeoutMs: 30_000,
              });
              Fluttertoast.showToast({
                msg:
                  loginKind === 'mobile' && digitsBeforeReset.length === 10
                    ? `OTP sent to +91 ${digitsBeforeReset.slice(0, 5)} ${digitsBeforeReset.slice(5)}`
                    : 'OTP sent',
                gravity: 'TOP',
              });
            } else {
              return;
            }
          } else if (otpSetSignal && loginKind != null && token != null && token.length > 0) {
            const freshContext =
              isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
            const freshPosition = toStrOrNull(freshContext?.position)?.toLowerCase() ?? '';
            const freshLabel = toStrOrNull(freshContext?.page?.data?.label)?.toLowerCase() ?? '';
            const stillOnLoginStep =
              loginKind === 'mobile'
                ? freshPosition === 'mobile' || freshLabel === 'mobile'
                : isEmailCaptureStep(freshPosition, freshLabel);
            if (stillOnLoginStep) {
              // OTP was accepted by get-user, but some workflows return the same login
              // page from get-context. Move the UI to OTP entry so the user can proceed.
              debugPrint(`[HomePage] get-context still on ${loginKind} after OTP set — synthesizing ${loginKind}_otp step`);
              s.applyAuthContextPayload(synthesizeLoginOtpContext(loginKind));
              Fluttertoast.showToast({
                msg:
                  loginKind === 'mobile' && digitsBeforeReset.length === 10
                    ? `OTP sent to +91 ${digitsBeforeReset.slice(0, 5)} ${digitsBeforeReset.slice(5)}`
                    : 'OTP sent',
                gravity: 'TOP',
              });
            }
          }
        }
        if (mounted()) {
          const authResponse = s.fieldsWithAuth;
          if (responseIndicatesKycCompleted(authResponse)) {
            clearSubmitFreeze();
            setState(() => {
              h.submitLoading = false;
            });
            await navigateToKycCompletedIfNeeded(s);
            return;
          }
        }
        if (mounted()) {
          if (!skippedBlockingContext) await delay(150);
          // Match Flutter: apply fresh step first, then unfreeze + clear loading.
          h.activeFieldsSyncKey = null;
          await applyFreshStepAfterSuccessfulSubmit(s);
          const ctx = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
          const pos = toStrOrNull(ctx?.context?.position)?.toLowerCase() ?? '';
          debugPrint(`[HomePage] _handleSubmitResponse applied next position=${pos}`);
          if (pos === 'mobile_otp') {
            applyPersistedMobileToForm();
            h.persistedEmailForOtp = null;
            const sentTo = resolveMobileDigitsForOtpUi(formNotifier.formData);
            Fluttertoast.showToast({
              msg:
                sentTo.length === 10
                  ? `OTP sent to +91 ${sentTo.slice(0, 5)} ${sentTo.slice(5)}`
                  : 'OTP sent',
              gravity: 'TOP',
            });
          } else if (pos === 'email_otp') {
            h.persistedMobileDigitsForOtp = null;
            applyPersistedEmailToForm();
          } else {
            h.persistedMobileDigitsForOtp = null;
            h.persistedEmailForOtp = null;
          }
          clearSubmitFreeze();
          setState(() => {
            h.submitLoading = false;
          });
          // Bridge `continue` page — auto-submit with loader (no form flash).
          if (await maybeAutoSubmitContinueStep(s)) {
            return;
          }
          // Workflow still opens additional_nominee even with extra_nominee=No —
          // auto-advance those steps when product caps at 3 nominees.
          if (await maybeAutoSkipAdditionalNomineeForMaxThree(s)) {
            return;
          }
          await checkAndHandleRedirect(s);
        }
      } else {
        const ctx = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
        const position = toStrOrNull(ctx?.position)?.toLowerCase() ?? '';
        const pageLabel = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? '';
        const pathSegment = getKycPostPathSegment(ctx).toLowerCase();
        const errMsg = resolveSubmitErrorMessage({
          position,
          pageLabel,
          pathSegment,
          statusCode: res.statusCode,
          bodyStr: res.body,
          body,
        });
        if (isPanKycStep(position, pageLabel)) {
          showPanStepKycPostFeedback(errMsg, {isError: true});
        } else {
          Fluttertoast.showToast({
            msg: errMsg,
            gravity: 'TOP',
            backgroundColor: isOtpVerifyStep(position, pathSegment) ? RED_700 : undefined,
            textColor: isOtpVerifyStep(position, pathSegment) ? '#FFFFFF' : undefined,
          });
        }
        if (mounted()) {
          clearSubmitFreeze();
          if (isOtpVerifyStep(position, pathSegment)) {
            clearOtpInputsAfterFailedVerify();
          } else {
            setState(() => {
              h.submitLoading = false;
            });
          }
        }
      }
    } catch (_) {
      Fluttertoast.showToast({msg: 'Submission failed', gravity: 'TOP'});
      if (mounted()) {
        clearSubmitFreeze();
        setState(() => {
          h.submitLoading = false;
        });
      }
    }
  }

  /**
   * PAN capture/verify UI only — NOT KRA/DigiLocker.
   * (usesDdMmYyyyPanDateStep also returns true for kradetails for date format only.)
   */
  function isPanKycStep(position: string | null | undefined, pageLabel: string | null | undefined): boolean {
    if (CF.isKraDetailsStep(position, pageLabel) || CF.isDigilockerStep(position, pageLabel)) {
      return false;
    }
    const p = (position ?? '').toLowerCase();
    const l = (pageLabel ?? '').toLowerCase();
    if (p.startsWith('detailspan') || l.startsWith('detailspan')) return true;
    if (p.startsWith('pan_upload') || l.startsWith('pan_upload')) return false;
    return (
      p === 'pan' ||
      l === 'pan' ||
      (p.startsWith('pan') && !p.includes('upload')) ||
      (l.startsWith('pan') && !l.includes('upload'))
    );
  }

  /** `kyc-post-v2` body: prefer API `msg` / `message` as returned (e.g. PAN step). */
  function kycPostV2UserMessage(body: AnyMap | null | undefined): string | null {
    if (body == null) return null;
    for (const key of ['msg', 'message', 'error']) {
      const v = body[key];
      if (typeof v === 'string' && v.trim().length > 0) return v.trim();
    }
    return null;
  }

  function isOtpVerifyStep(position: string, pathSegment: string): boolean {
    const p = position.toLowerCase();
    const path = pathSegment.toLowerCase();
    return (
      p === 'mobile_otp' ||
      p.startsWith('mobile_otp') ||
      p === 'email_otp' ||
      p.startsWith('email_otp') ||
      path.startsWith('mobile_otp') ||
      path.startsWith('email_otp')
    );
  }

  /** Clear OTP digits in form + remount boxes after failed verify. */
  function clearOtpInputsAfterFailedVerify(): void {
    const data = {...formNotifier.formData};
    for (const key of Object.keys(data)) {
      const k = key.toLowerCase();
      if (k.includes('otp') && !k.includes('expiry')) {
        formNotifier.handleChange(key, '');
      }
    }
    setState(() => {
      h.otpInputClearEpoch++;
      h.submitLoading = false;
    });
  }

  function resolveSubmitErrorMessage(opts: {
    position: string;
    pageLabel: string;
    pathSegment: string;
    statusCode: number;
    bodyStr: string;
    body?: AnyMap | null;
  }): string {
    const errMsg = kycPostV2UserMessage(opts.body) ?? errorMessageFromResponse(opts.statusCode, opts.bodyStr);
    if (KD.isDetailspanKycStep(opts.position, opts.pageLabel) || opts.pathSegment.toLowerCase().startsWith('detailspan')) {
      return KD.detailspanPanDuplicateFriendlyMessage(kycPostV2UserMessage(opts.body)) ?? errMsg;
    }
    if (isOtpVerifyStep(opts.position, opts.pathSegment)) {
      const raw = kycPostV2UserMessage(opts.body) ?? errMsg;
      const friendly = friendlyApiErrorMessage(raw, {statusCode: opts.statusCode});
      const lower = `${raw} ${friendly}`.toLowerCase();
      if (
        lower.includes('otp') ||
        lower.includes('something went wrong') ||
        lower.includes("couldn't load this step")
      ) {
        return friendly.includes('OTP') || friendly.toLowerCase().includes('otp')
          ? friendly
          : 'Invalid OTP. Please try again.';
      }
      return 'Invalid OTP. Please try again.';
    }
    return errMsg;
  }

  /** PAN already saved on this session — refresh workflow and continue (web parity). */
  async function tryRecoverPanVerifyAlreadyExists(s: AppStore, opts: {submissionData: AnyMap}): Promise<boolean> {
    await s.fetchUserDetails();
    const ud = CF.userDetailsDataMap(s.userDetails);
    if (!KD.panNumberMatchesUserDetails(opts.submissionData, ud)) {
      debugPrint('[HomePage] PAN already exists but user-details PAN mismatch — not recovering');
      return false;
    }
    debugPrint('[HomePage] PAN already on this journey — refreshing get-context to advance');
    await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '');
    return s.errorWithAuth == null;
  }

  function showPanStepKycPostFeedback(message: string, opts: {isError: boolean}): void {
    if (!mounted()) return;
    // API often returns message "working" on success — not user-facing copy.
    if (message.trim().toLowerCase() === 'working') return;
    setState(() => {
      h.panStepApiFeedback = message;
      h.panStepApiFeedbackIsError = opts.isError;
    });
    Fluttertoast.showToast({
      msg: message,
      long: true,
      gravity: 'TOP',
      backgroundColor: opts.isError ? RED_700 : GREEN_700,
      textColor: '#FFFFFF',
    });
  }

  /**
   * Extract user-facing error message from API response body.
   * Supports common keys: msg, message, error, detail (string or list).
   */
  function errorMessageFromResponse(statusCode: number, bodyStr: string): string {
    if (bodyStr.trim().length === 0) {
      return friendlyApiErrorMessage(null, {statusCode});
    }
    try {
      const body = decodeJsonMapOrNull(bodyStr);
      if (body == null) {
        return friendlyApiErrorMessage(bodyStr, {statusCode});
      }
      const msg = body.msg ?? body.message ?? body.error;
      if (msg != null) {
        if (typeof msg === 'string') {
          return friendlyApiErrorMessage(msg, {statusCode});
        }
        if (Array.isArray(msg) && msg.length > 0) {
          return friendlyApiErrorMessage(toStr(msg[0]), {statusCode});
        }
      }
      const detail = body.detail;
      if (typeof detail === 'string') {
        return friendlyApiErrorMessage(detail, {statusCode});
      }
      if (Array.isArray(detail) && detail.length > 0) {
        return friendlyApiErrorMessage(toStr(detail[0]), {statusCode});
      }
    } catch (_) {
      return friendlyApiErrorMessage(bodyStr, {statusCode});
    }
    return friendlyApiErrorMessage(bodyStr, {statusCode});
  }

  /** Builds kyc-post-v2 path segment from get-context page: page.name + page.id (e.g. mobile_otp2, email3). */
  function getKycPostPathSegment(ctx: AnyMap | null | undefined): string {
    const page = isMap(ctx?.page) ? ctx!.page : null;
    if (page != null) {
      const name = page.name != null ? toStr(page.name) : '';
      const id = page.id != null ? toStr(page.id) : '';
      if (name.length > 0 || id.length > 0) return `${name}${id}`;
    }
    const pos = ctx?.position != null ? toStr(ctx.position) : '';
    const idx = ctx?.index != null ? toStr(ctx.index) : '';
    return pos.length > 0 || idx.length > 0 ? `${pos}${idx}` : '';
  }

  /**
   * Bank `kyc-post-v2` can return HTTP 200 with `success: false` and either:
   * - `msg` containing "Penny Drop Verified" (confirm save), or
   * - eKYC name-mismatch / retry flow with top-level `pennydrop` (e.g. unsuccessful message).
   */
  function isBankKycPostStep(position: string, lowerPath: string): boolean {
    return lowerPath.startsWith('bank') || position === 'bank' || position === 'bank_details';
  }

  function isSignUploadKycPostStep(position: string, lowerPath: string): boolean {
    return lowerPath.startsWith('sign_upload') || position === 'sign_upload';
  }

  function isPanUploadKycPostStep(position: string, lowerPath: string): boolean {
    return lowerPath.startsWith('pan_upload') || position === 'pan_upload';
  }

  const forcedBlankRejectionFields = new Set<string>([
    'reject_reason_pan_upload',
    'rejected_by_pan_upload',
    'reject_reason_signature_upload',
    'rejected_by_signature_upload',
  ]);

  function isSaveFilesApiDocumentUploadStep(position: string, lowerPath: string): boolean {
    return isSignUploadKycPostStep(position, lowerPath) || isPanUploadKycPostStep(position, lowerPath);
  }

  const signUploadBoidValue = 'CDSL';

  function signUploadPrepopulateSourceKeys(prepopulateValue: any): string[] {
    if (prepopulateValue == null) return [];
    if (typeof prepopulateValue === 'string') {
      const s = prepopulateValue.trim();
      return s.length === 0 ? [] : [s];
    }
    if (Array.isArray(prepopulateValue)) {
      const keys: string[] = [];
      for (const item of prepopulateValue) {
        if (isMap(item)) {
          const v = item.value != null ? toStr(item.value).trim() : item.label != null ? toStr(item.label).trim() : null;
          if (v != null && v.length > 0) keys.push(v);
        } else if (item != null && toStr(item).trim().length > 0) {
          keys.push(toStr(item).trim());
        }
      }
      return keys;
    }
    return [];
  }

  function resolveSignUploadFieldValue(field: AnyMap, formData: AnyMap): string {
    const name = toStrOrNull(field.name) ?? '';
    const formValue = formData[name];
    if (formValue != null && toStr(formValue).trim().length > 0) {
      return toStr(formValue);
    }

    const fieldValue = field.value;
    if (fieldValue != null && toStr(fieldValue).trim().length > 0) {
      return toStr(fieldValue);
    }

    if (field.isPrepopulate === true) {
      for (const source of signUploadPrepopulateSourceKeys(field.prepopulateValue)) {
        const v = formData[source];
        if (v != null && toStr(v).trim().length > 0) {
          return toStr(v);
        }
      }
    }

    return '';
  }

  function buildSignUploadKycPostBody(opts: {fieldList: any[]; formData: AnyMap}): AnyMap {
    const payload: AnyMap = {};

    for (const raw of opts.fieldList) {
      if (!isMap(raw)) continue;
      const field: AnyMap = {...raw};
      const name = toStrOrNull(field.name);
      if (name == null || name.length === 0) continue;

      const type = (toStrOrNull(field.type) ?? '').toLowerCase();
      if (type === 'file' || type === 'button' || type === 'hidden') continue;

      if (name === 'boid') {
        payload[name] = signUploadBoidValue;
        continue;
      }

      if (forcedBlankRejectionFields.has(name)) {
        payload[name] = '';
        continue;
      }

      payload[name] = resolveSignUploadFieldValue(field, opts.formData);
    }

    return payload;
  }

  /** Bank step Proceed (penny drop confirm) — web parity payload. */
  function buildBankProceedConfirmPayload(formData: AnyMap): AnyMap {
    const fieldKeys = ['ifsc', 'micr1', 'account_number', 'reenter_account_number', 'bank_add', 'account_type'];
    const payload: AnyMap = {
      save: true,
      middlewareCall: false,
    };
    for (const key of fieldKeys) {
      if (Object.prototype.hasOwnProperty.call(formData, key) && formData[key] != null) {
        payload[key] = formData[key];
      }
    }
    return payload;
  }

  const bank18LogTag = '[Bank18]';

  function logBank18Api(opts: {
    phase: string;
    endpoint: string;
    payload?: AnyMap | null;
    statusCode?: number | null;
    responseBody?: string | null;
    responseJson?: AnyMap | null;
  }): void {
    debugPrint('');
    debugPrint(`════ ${bank18LogTag} ${opts.phase} ════`);
    debugPrint(`${bank18LogTag} URL: ${opts.endpoint}`);
    if (opts.payload != null) {
      debugPrint(`${bank18LogTag} PAYLOAD: ${JSON.stringify(opts.payload)}`);
    }
    if (opts.statusCode != null) {
      debugPrint(`${bank18LogTag} HTTP: ${opts.statusCode}`);
      if (opts.responseBody != null && opts.responseBody.length > 0) {
        debugPrint(`${bank18LogTag} RESPONSE: ${opts.responseBody}`);
      } else if (opts.responseJson != null) {
        const rj = opts.responseJson;
        debugPrint(
          `${bank18LogTag} RESPONSE: success=${toStr(rj.success)} ` +
            `index=${toStr(isMap(rj.context) ? rj.context.index : null)} ` +
            `position=${toStr(isMap(rj.context) ? rj.context.position : null)}`,
        );
      }
    }
    debugPrint('════════════════════════════════');
    debugPrint('');
  }

  function isPennyDropVerifiedAwaitingSaveOrRetake(body: AnyMap | null | undefined): boolean {
    if (body == null) return false;
    const msg = body.msg != null ? toStr(body.msg).toLowerCase().trim() : '';
    if (msg.includes('penny drop verified')) return true;
    const pennydrop = body.pennydrop != null ? toStr(body.pennydrop).trim() : '';
    if (pennydrop.length > 0) return true;
    return false;
  }

  function pennyDropSaveRetakeDialogTitle(body: AnyMap): string {
    const msg = body.msg != null ? toStr(body.msg).toLowerCase().trim() : '';
    if (msg.includes('penny drop verified')) {
      return 'Penny drop verification successful';
    }
    return 'Penny drop failed';
  }

  function formatPennyDropApiMessage(raw: string): string {
    return raw
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .trim();
  }

  function pennyDropVerifiedDialogMessage(body: AnyMap): string {
    const data = body.data;
    const pennyRaw = isMap(data) ? (data.pennydrop_accountholder_name != null ? toStr(data.pennydrop_accountholder_name).trim() : '') : '';
    const panSrc = formNotifier.formData.name ?? formNotifier.formData.full_name ?? formNotifier.formData.pan_name;
    const panRaw = panSrc != null ? toStr(panSrc).trim() : '';

    const pennyName = pennyRaw.toUpperCase();
    const panName = panRaw.toUpperCase();

    if (pennyName.length === 0 && panName.length === 0) {
      return 'Proceed with These Bank Details or Modify Penny Drop Verification';
    }

    const bankHolder = pennyName.length > 0 ? pennyName : panName;
    const panPageName = panName.length > 0 ? panName : bankHolder;

    return `Your Pennydrop name "${bankHolder}" and the name on PAN page "${panPageName}" are verified.\n\nPenny Drop Verified`;
  }

  function pennyDropDialogMessage(body: AnyMap): string {
    const msg = body.msg != null ? toStr(body.msg).trim() : '';
    const pennydrop = body.pennydrop != null ? toStr(body.pennydrop).trim() : '';
    const raw = msg.length > 0 ? msg : pennydrop;

    if (raw.length === 0) {
      return 'Proceed with These Bank Details or Modify Penny Drop Verification';
    }

    if (raw.toLowerCase().includes('penny drop verified')) {
      return pennyDropVerifiedDialogMessage(body);
    }

    const formatted = formatPennyDropApiMessage(raw);
    if (formatted.toLowerCase() === 'error') {
      return 'Bank Penny Drop Verification failed. Please upload valid bank proof to proceed';
    }

    return formatted;
  }

  function showPennyDropVerifiedSaveRetakeDialog(title: string, opts: {message: string}): Promise<string | null> {
    const isVerifiedSuccess = title.toLowerCase().includes('verification successful');
    return new Promise<string | null>(resolve => {
      h.pennyDialog = {
        title,
        message: opts.message,
        isVerifiedSuccess,
        resolve: (v: string | null) => {
          h.pennyDialog = null;
          rerender();
          resolve(v);
        },
      };
      rerender();
    });
  }

  async function afterKycPostV2Success(
    s: AppStore,
    body: AnyMap | null | undefined,
    submissionData: AnyMap,
    opts: {getContextPostBody?: AnyMap | null; logBank18GetContext?: boolean} = {},
  ): Promise<void> {
    const {getContextPostBody} = opts;
    const logBank18GetContext = opts.logBank18GetContext ?? false;
    debugPrint(
      `[HomePage] afterKycPostV2Success START step=${toStrOrNull(body?.step) ?? ''} position=${toStrOrNull(body?.position) ?? ''}`,
    );
    // Some steps rotate JWTs in the kyc-post body — keep refresh pair in sync.
    if (body != null) {
      void persistAuthTokensFromBody(body);
    }
    const ctxBeforeRefresh = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
    const submitPosition = toStrOrNull(ctxBeforeRefresh?.position)?.toLowerCase() ?? '';
    const submitLabel = toStrOrNull(ctxBeforeRefresh?.page?.data?.label)?.toLowerCase() ?? '';
    // Persist edited confirm-step values before get-context (redirects often return empty fields).
    retainEditedConfirmStepValues(submissionData, submitPosition, submitLabel);
    if (submissionIncludedRpdReturn(s, submissionData, {position: submitPosition, pageLabel: submitLabel})) {
      clearRpdReturnState(s);
    }

    // Flutter does not await setUserStep — awaiting Keychain here blocked get-context after OTP.
    void StorageService.setUserStep(toStrOrNull(body?.step) ?? '');
    // Persist email for OTP UI before any reset (payload + snapshot still valid here).
    const formSnapshot: AnyMap = {...formNotifier.formData};
    const emailSrc = submissionData.email ?? submissionData.email_id ?? submissionData.emailId;
    const emailFromPayload = emailSrc != null ? toStr(emailSrc).trim() : '';
    if (emailFromPayload.includes('@')) {
      h.persistedEmailForOtp = emailFromPayload;
    } else {
      const resolved = resolveEmailForOtpUi(formSnapshot);
      if (resolved.includes('@')) h.persistedEmailForOtp = resolved;
    }
    // Do not reset the form before get-context: the UI would show empty fields while the
    // request is in flight even though the save succeeded. Clear + rehydrate only after fresh context.
    const getContextPath = `/api/get-context/${widget.company}/${widget.workflowName}`;
    const contextPayload = getContextPostBody ?? {};
    if (logBank18GetContext) {
      logBank18Api({
        phase: 'STEP-3 → get-context REQUEST',
        endpoint: getContextPath,
        payload: contextPayload,
      });
    }
    const contextResult = await refreshContextAfterSubmitOrKeepSession(s, {
      postBody: getContextPostBody,
    });
    if (logBank18GetContext) {
      logBank18Api({
        phase: 'STEP-3 → get-context RESPONSE',
        endpoint: getContextPath,
        statusCode: contextResult === 'ok' ? 200 : 0,
        responseJson: isMap(s.fieldsWithAuth) ? {...s.fieldsWithAuth} : null,
      });
    }
    if (contextResult === 'kept_session') {
      // Post saved but get-context failed (502/429). Do NOT leave user to re-submit
      // the same OTP/step — that produces "Session overlap / another tab".
      h.postSubmitContextPending = true;
      debugPrint('[HomePage] post succeeded, context pending — will refresh instead of re-POST');
      Fluttertoast.showToast({
        msg: 'Saved. Loading your next step…',
        gravity: 'TOP',
      });
      // Background retries so we advance without another OTP tap.
      void (async () => {
        for (let i = 1; i <= 3; i++) {
          await delay(1200 * i);
          if (!mounted() || !h.postSubmitContextPending) return;
          s.clearLoadErrors();
          await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '', {
            timeoutMs: 20_000,
          });
          if (!mounted()) return;
          if (isMap(s.fieldsWithAuth) && s.errorWithAuth == null) {
            h.postSubmitContextPending = false;
            h.activeFieldsSyncKey = null;
            await applyFreshStepAfterSuccessfulSubmit(s);
            clearSubmitFreeze();
            setState(() => {
              h.submitLoading = false;
            });
            await checkAndHandleRedirect(s);
            return;
          }
        }
      })();
      return;
    }
    if (contextResult !== 'ok') return;
    h.postSubmitContextPending = false;
    if (mounted()) {
      const authResponse = s.fieldsWithAuth;
      if (responseIndicatesKycCompleted(authResponse)) {
        clearSubmitFreeze();
        setState(() => {
          h.submitLoading = false;
        });
        await navigateToKycCompletedIfNeeded(s);
        return;
      }
    }
    if (mounted()) {
      await delay(300);
      // Match Flutter: apply fresh step first, then unfreeze + clear loading.
      h.activeFieldsSyncKey = null;
      await applyFreshStepAfterSuccessfulSubmit(s);
      const ctx = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
      const contextMap = isMap(ctx?.context) ? ctx!.context : null;
      const pos = toStrOrNull(contextMap?.position)?.toLowerCase() ?? '';
      debugPrint(`[HomePage] afterKycPostV2Success applied next position=${pos}`);
      if (pos === 'bank' || pos === 'bank_details') {
        formNotifier.applyFullConditionalFlowEvaluation();
        debugPrint('[Bank18] Still on bank — bank_upload path via conditional flow');
      }
      if (pos === 'email_otp') {
        applyPersistedEmailToForm();
        debugPrint(`[HomePage] email_otp: applied persisted email for UI: ${h.persistedEmailForOtp}`);
      }
      clearSubmitFreeze();
      setState(() => {
        h.submitLoading = false;
      });
      // Bridge `continue` page — auto-submit with loader (no form flash).
      if (await maybeAutoSubmitContinueStep(s)) {
        return;
      }
      // Same as handleSubmitResponse: auto-skip additional_nominee when max-3 caps apply.
      if (await maybeAutoSkipAdditionalNomineeForMaxThree(s)) {
        return;
      }
      await checkAndHandleRedirect(s);
    }
  }


  async function handleCommonSubmit(skipValidation: boolean): Promise<void> {
    debugPrint(`[HomePage] _handleCommonSubmit CALLED - skipValidation=${skipValidation}`);
    if (h.submitLoading) {
      debugPrint('[HomePage] _handleCommonSubmit ignored — already submitting');
      return;
    }
    const s = store;
    h.panStepApiFeedback = '';
    h.panStepApiFeedbackIsError = false;

    const submitStep = submitValidationStep(s);
    const submitActiveFields = getActiveFields(s);
    const submitFieldList = (submitActiveFields?.fields as any[] | null | undefined) ?? [];
    if (
      enforceFatcaTaxResidencyNoOnSubmit({
        position: submitStep.position,
        pageLabel: submitStep.pageLabel,
        fieldList: submitFieldList,
      })
    ) {
      return;
    }

    // RN-only: commit a focused DD/MM/YYYY text input before reading form data.
    commitPendingDateInputs();

    // Enforce Terms & Conditions on mobile step for authenticated flows
    if (!skipValidation) {
      const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
      const ctx = isMap(withAuth?.context) ? withAuth!.context : null;

      let position = typeof ctx?.position === 'string' ? ctx.position.toLowerCase() : '';
      let label = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? '';

      if (position.length === 0 || label.length === 0) {
        const unauth = resolveUnauthWorkflowStep(isMap(s.fields) ? s.fields : null);
        if (position.length === 0) position = unauth.position;
        if (label.length === 0) label = unauth.pageLabel;
      }

      debugPrint(`[HomePage] _handleCommonSubmit position=${position} label=${label}`);

      const isMobileScreen = position === 'mobile' || label === 'mobile';
      if (isMobileScreen) {
        if (!h.termsAccepted) {
          setState(() => {
            h.showTermsError = true;
            h.showMobileError = false;
          });
          Fluttertoast.showToast({
            msg: 'Please accept the Terms & Conditions to continue',
            long: true,
            gravity: 'TOP',
            backgroundColor: RED_700,
            textColor: '#FFFFFF',
          });
          return;
        }
        const mobile = formNotifier.formData.mobile ?? formNotifier.formData.phone ?? formNotifier.formData.mobile_number ?? '';
        const digits = toStr(mobile).replace(/\D/g, '');
        if (digits.length !== 10 || !/^[6-9]/.test(digits)) {
          setState(() => {
            h.showMobileError = true;
            h.showTermsError = false;
          });
          Fluttertoast.showToast({
            msg: 'Please enter a valid 10-digit mobile number',
            long: true,
            gravity: 'TOP',
            backgroundColor: RED_700,
            textColor: '#FFFFFF',
          });
          return;
        }
      }
    }

    if (!skipValidation) {
      const step = submitValidationStep(s);
      const isValid = formNotifier.validate({
        company: widget.company,
        position: step.position,
        pageLabel: step.pageLabel,
      });
      debugPrint(`[HomePage] Form validation result: ${isValid}`);
      if (!isValid) {
        debugPrint('[HomePage] Validation failed, returning early');
        debugPrint(`[HomePage] Validation errors: ${JSON.stringify(formNotifier.errors)}`);
        showValidationFailureToast();
        return;
      }
      if (toastAndBlockIfAdditionalNomineeTotalNot100(s)) return;
    }
    Keyboard.dismiss();
    debugPrint('[HomePage] _handleCommonSubmit START');
    // Set sync before any await so a second tap / Google auto-continue cannot double-post.
    h.submitLoading = true;
    setState(() => {
      beginSubmitTransition(s);
    });
    // Prior kyc-post already succeeded; get-context failed. Re-POST → "another tab" overlap.
    if (h.postSubmitContextPending) {
      debugPrint('[HomePage] postSubmitContextPending — refresh context only (skip re-POST)');
      await recoverFromSessionOverlap(s);
      return;
    }
    let currentPosition = '';
    let lowerPath = '';
    try {
      const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
      const ctx = isMap(withAuth?.context) ? withAuth!.context : null;
      const pathSegment = getKycPostPathSegment(ctx);
      if (pathSegment.length === 0) {
        Fluttertoast.showToast({msg: 'Invalid step. Please refresh.', gravity: 'TOP'});
        if (mounted()) {
          clearSubmitFreeze();
          setState(() => {
            h.submitLoading = false;
          });
        }
        return;
      }

      currentPosition = (toStrOrNull(ctx?.position)?.toLowerCase() ?? '').trim();
      lowerPath = pathSegment.toLowerCase();

      const data = await prepareFormData(skipValidation);
      delete data.save;

      // PAN verify (`pan10`): curl/web body only — trim name/PAN (trailing space breaks verify).
      if (KD.isPanVerifyKycPostStep(currentPosition, lowerPath)) {
        const normalized = KD.buildPanVerifyKycPostBody(data);
        for (const k of Object.keys(data)) delete data[k];
        Object.assign(data, normalized);
        debugPrint(`[HomePage] PAN verify POST body: ${JSON.stringify(data)}`);
      }

      // Initial email capture step: backend expects a trimmed body (email + a few fields).
      // Must NOT run on `email_otp` — pathSegment e.g. `email_otp4` still starts with `email`,
      // and clearing here would drop the OTP field and break verify_otp on the server.
      const isEmailOtpStep = currentPosition === 'email_otp' || lowerPath.startsWith('email_otp');
      const isEmailOnlySubmitStep =
        !isEmailOtpStep &&
        (currentPosition === 'email' || (lowerPath.startsWith('email') && !lowerPath.startsWith('email_otp')));
      if (isEmailOnlySubmitStep) {
        const emailSrc = data.email ?? data.email_id ?? data.emailId;
        const resolvedEmail = emailSrc != null ? toStr(emailSrc).trim() : '';
        const selectDependency = toStr(data.select__dependency ?? 'Self').trim();
        const branchReferenceCode = toStr(data.branch_reference_code ?? '');
        const panNumber1 = toStr(data.pan_number1 ?? '');
        const googleMail =
          toStr(data.googlesigninmail ?? formNotifier.formData.googlesigninmail ?? h.persistedEmailForOtp ?? '')
            .trim() || resolvedEmail;
        const fromGoogleSignIn =
          h.googleSignInSubmitPending ||
          toStr(data.isgooglesignin ?? formNotifier.formData.isgooglesignin)
            .trim()
            .toLowerCase() === 'yes';
        // Google profile display name for `customer_name1` (same injection style as googlesigninmail).
        let googleUserName = (
          toStr(h.persistedGoogleCustomerName ?? '').trim() ||
          toStr(
            formNotifier.formData.customer_name1 ??
              data.customer_name1 ??
              formNotifier.formData.customer_name ??
              data.customer_name ??
              '',
          ).trim()
        );
        // Last-chance: if sign-in left name empty, pull it from Google before POST.
        if (fromGoogleSignIn && googleUserName.length === 0) {
          try {
            const retryTokens = await GoogleSignin.getTokens();
            googleUserName =
              (await fetchGoogleUserInfoName(retryTokens.accessToken)) ||
              nameFromGoogleIdToken(retryTokens.idToken) ||
              '';
            if (googleUserName.length > 0) {
              h.persistedGoogleCustomerName = googleUserName;
              formNotifier.formData.customer_name1 = googleUserName;
              debugPrint(`[HomePage] Email continue: recovered customer_name1="${googleUserName}" via userinfo`);
            }
          } catch (nameRetryErr) {
            debugPrint(`[HomePage] Email continue: customer_name1 retry failed: ${nameRetryErr}`);
          }
        }
        for (const k of Object.keys(data)) delete data[k];
        data.email = resolvedEmail;
        data.select__dependency = selectDependency.length === 0 ? 'Self' : selectDependency;
        data.branch_reference_code = branchReferenceCode;
        data.pan_number1 = panNumber1;
        if (fromGoogleSignIn && googleMail.length > 0) {
          data.isgooglesignin = 'yes';
          data.googlesigninmail = googleMail;
          // Workflow field key is `customer_name1`.
          data.customer_name1 = googleUserName;
          h.googleSignInSubmitPending = false;
          debugPrint(
            `[HomePage] Email continue (Google) FINAL body=${JSON.stringify(data)}`,
          );
        }
      }

      // OTP verify: only send the OTP value — companion Edit fields (change_mobile / change_email)
      // are for review-edit navigation, not kyc-post verify.
      const isMobileOtpStep = currentPosition === 'mobile_otp' || lowerPath.startsWith('mobile_otp');
      if (isMobileOtpStep || isEmailOtpStep) {
        const otpKey =
          Object.keys(data).find(k => {
            const lk = k.toLowerCase();
            return lk === 'otp' || lk.endsWith('_otp') || lk.startsWith('otp');
          }) ?? 'otp';
        const otpVal = data[otpKey];
        for (const k of Object.keys(data)) delete data[k];
        if (otpVal != null) data[otpKey] = otpVal;
        debugPrint(`[HomePage] OTP verify trimmed body keys=${JSON.stringify(Object.keys(data))}`);
      }

      // DigiLocker: backend expects `save: true` on kyc-post-v2 (e.g. `/digilocker9`).
      // Do not require `?verify=digilocker` on the app route — that flag is often only sent to
      // get-context, so `widget.queryParams` is empty here even after a successful verify flow.
      const onDigilockerStep = currentPosition === 'digilocker' || lowerPath.startsWith('digilocker');
      if (onDigilockerStep) {
        data.save = true;
        debugPrint('[HomePage] DigiLocker step: save=true on kyc-post-v2');
      }

      const pageLabelForSubmit = toStrOrNull(ctx?.page?.data?.label);
      if (FV.isNomineeExtendedUiStep(currentPosition, pageLabelForSubmit)) {
        FV.logNomineeKycPostPayloadDiagnostics({
          data,
          position: currentPosition,
          pageLabel: pageLabelForSubmit,
        });
      }

      debugPrint(`[HomePage] _handleCommonSubmit data keys=${Object.keys(data).length} pathSegment=${pathSegment}`);

      // Check saveFilesAPI flag from context.page
      const page = isMap(ctx?.page) ? ctx!.page : null;
      const saveFilesAPI = page?.saveFilesAPI === true;
      debugPrint(`[HomePage] saveFilesAPI flag: ${saveFilesAPI}`);

      // Check if form has file fields - if yes, use multipart/form-data
      const activeFields = getActiveFields(s);
      const fieldList = (activeFields?.fields as any[] | null | undefined) ?? [];
      const hasFile = fieldList.some(f => isMap(f) && f.type === 'file') || Object.values(data).some(v => isPickedFile(v));

      const endpoint = `/api/kyc-post-v2/${widget.company}/${widget.workflowName}/${pathSegment}`;
      const fullUrl = `${EnvConfig.baseUrl}${endpoint}`;
      debugPrint(`[HomePage] _handleCommonSubmit hasFile=${hasFile}`);
      debugPrint(`[HomePage] _handleCommonSubmit FULL URL: ${fullUrl}`);
      debugPrint(`[HomePage] _handleCommonSubmit ENDPOINT: ${endpoint}`);

      // If saveFilesAPI is true, upload files separately first
      if (hasFile && saveFilesAPI) {
        debugPrint('[HomePage] saveFilesAPI=true: Uploading files separately to /api/upload_files_new');
        const filesToUpload: Array<[string, PickedFile]> = [];

        // Extract files from data
        for (const [k, v] of Object.entries(data)) {
          if (isPickedFile(v)) {
            filesToUpload.push([k, v]);
          }
        }

        // Upload each file separately to /api/upload_files_new (token set in ApiClient; 401 triggers refresh + retry)
        for (const [fileKey, file] of filesToUpload) {
          // e.g., signature_upload, pan_upload, etc.
          try {
            debugPrint(`[HomePage] Uploading file: ${fileKey} = ${file.path}`);
            const uploadRes = await ApiClient.postMultipart(
              async () => ({
                method: 'POST' as const,
                url: `${EnvConfig.baseUrl}/api/upload_files_new`,
                fields: {},
                files: [{field: fileKey, path: file.path, filename: file.name, contentType: file.mimeType}],
                headers: {accept: '*/*'},
              }),
              {skipRefreshOn401: true},
            );
            debugPrint(`[HomePage] File upload response for ${fileKey}: ${uploadRes.statusCode}`);

            if (uploadRes.statusCode < 200 || uploadRes.statusCode >= 300) {
              debugPrint(`[HomePage] File upload failed for ${fileKey}: ${uploadRes.body}`);
              Fluttertoast.showToast({
                msg: `Failed to upload ${fileKey}`,
                gravity: 'TOP',
              });
              if (mounted()) {
                clearSubmitFreeze();
                setState(() => {
                  h.submitLoading = false;
                });
              }
              return;
            }
          } catch (e) {
            debugPrint(`[HomePage] Error uploading file ${fileKey}: ${e}`);
            Fluttertoast.showToast({
              msg: `Error uploading file: ${e}`,
              gravity: 'TOP',
            });
            if (mounted()) {
              clearSubmitFreeze();
              setState(() => {
                h.submitLoading = false;
              });
            }
            return;
          }
        }

        // Remove files from data after successful upload
        for (const [key] of filesToUpload) {
          delete data[key];
        }
        debugPrint('[HomePage] Files uploaded successfully, continuing with form submission');
      }

      if (isSaveFilesApiDocumentUploadStep(currentPosition, lowerPath)) {
        const documentUploadBody = buildSignUploadKycPostBody({
          fieldList,
          formData: {...formNotifier.formData},
        });
        for (const k of Object.keys(data)) delete data[k];
        Object.assign(data, documentUploadBody);
        debugPrint(`[HomePage] document upload step payload: ${JSON.stringify(data)}`);
      }

      let res: HttpResponse;
      if (hasFile && !saveFilesAPI) {
        // Use multipart/form-data for file uploads (existing flow when saveFilesAPI=false)
        debugPrint('[HomePage] Using multipart/form-data (file upload detected, saveFilesAPI=false)');
        res = await ApiClient.postMultipart(async () => {
          const fields: Record<string, string> = {};
          const files: Array<{field: string; path: string; filename?: string; contentType?: string}> = [];
          const nomineeStep = FV.isNomineeExtendedUiStep(currentPosition, pageLabelForSubmit);
          for (const [k, v] of Object.entries(data)) {
            if (isPickedFile(v)) {
              files.push({field: k, path: v.path, filename: v.name, contentType: v.mimeType});
              debugPrint(`[HomePage] Added file: ${k} = ${v.path}`);
            } else if (typeof v === 'boolean') {
              fields[k] = String(v);
            } else if (v != null && (toStr(v).length > 0 || nomineeStep || FV.shouldSendEmptyNomineeKycPostField(k))) {
              fields[k] = toStr(v);
            }
          }
          debugPrint(`[HomePage] multipart fields keys=${JSON.stringify(Object.keys(fields))} files=${JSON.stringify(files.map(f => f.field))}`);
          if (nomineeStep) {
            FV.logNomineeKycPostPayloadDiagnostics({
              data,
              position: currentPosition,
              pageLabel: pageLabelForSubmit,
              wireMultipartFields: fields,
            });
          }
          return {method: 'POST' as const, url: fullUrl, fields, files, headers: {}};
        });
      } else {
        // Use JSON for non-file submissions (or after files uploaded separately)
        debugPrint('[HomePage] Using application/json (no files or files already uploaded)');
        if (FV.isNomineeExtendedUiStep(currentPosition, pageLabelForSubmit)) {
          const wire: Record<string, string> = {};
          for (const [k, v] of Object.entries(data)) {
            if (isPickedFile(v)) continue;
            wire[k] = v != null ? toStr(v) : '';
          }
          FV.logNomineeKycPostPayloadDiagnostics({
            data,
            position: currentPosition,
            pageLabel: pageLabelForSubmit,
            wireMultipartFields: wire,
          });
        }
        if (isBankKycPostStep(currentPosition, lowerPath)) {
          logBank18Api({
            phase: 'STEP-1 → kyc-post-v2 REQUEST',
            endpoint,
            payload: {...data},
          });
        }
        try {
          res = await ApiClient.post(endpoint, {
            body: data,
            headers: {'Content-Type': 'application/json'},
          });
        } catch (postErr: any) {
          const errMsg = toStr(postErr).toLowerCase();
          const timedOut =
            errMsg.includes('timeout') ||
            errMsg.includes('timed out') ||
            errMsg.includes('aborted');
          if (!timedOut) throw postErr;
          // Blind re-POST after timeout causes "Session overlap" — the first request may
          // still be running / already succeeded on the server. Sync get-context first.
          debugPrint(`[HomePage] kyc-post timed out — syncing get-context before retry: ${postErr}`);
          Fluttertoast.showToast({msg: 'Checking your progress…', gravity: 'TOP'});
          await delay(800);
          s.clearLoadErrors();
          try {
            await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '', {
              timeoutMs: 20_000,
            });
          } catch (syncErr) {
            debugPrint(`[HomePage] get-context sync after kyc-post timeout failed: ${syncErr}`);
          }
          if (!mounted()) return;
          const syncedPos =
            (toStrOrNull(
              isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context)
                ? s.fieldsWithAuth.context.position
                : null,
            ) ?? '')
              .toLowerCase()
              .trim();
          if (
            isMap(s.fieldsWithAuth) &&
            s.errorWithAuth == null &&
            syncedPos.length > 0 &&
            syncedPos !== currentPosition
          ) {
            debugPrint(
              `[HomePage] kyc-post timeout but step already advanced ${currentPosition} → ${syncedPos}`,
            );
            h.activeFieldsSyncKey = null;
            await applyFreshStepAfterSuccessfulSubmit(s);
            clearSubmitFreeze();
            setState(() => {
              h.submitLoading = false;
            });
            await checkAndHandleRedirect(s);
            return;
          }
          debugPrint('[HomePage] Still on same step after timeout — one careful kyc-post retry');
          res = await ApiClient.post(endpoint, {
            body: data,
            headers: {'Content-Type': 'application/json'},
            timeoutMs: 25_000,
          });
        }
      }
      let body: AnyMap | null;
      try {
        body = decodeJsonMapOrNull(res.body);
      } catch (_) {
        body = null;
      }
      if (isBankKycPostStep(currentPosition, lowerPath)) {
        logBank18Api({
          phase: 'STEP-1 → kyc-post-v2 RESPONSE',
          endpoint,
          statusCode: res.statusCode,
          responseBody: res.body,
          responseJson: body,
        });
      }
      const currentPageLabel = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? '';
      const isPanStep = isPanKycStep(currentPosition, currentPageLabel) || lowerPath.startsWith('pan');
      const isSuccess = res.statusCode >= 200 && res.statusCode < 300 && body?.success === true;
      debugPrint(
        `[HomePage] kyc-post-v2 result status=${res.statusCode} success=${String(body?.success)} isSuccess=${isSuccess} position=${currentPosition}`,
      );
      if (isSuccess) {
        if (isPanStep) {
          const apiMsg = kycPostV2UserMessage(body);
          if (apiMsg != null && apiMsg.length > 0) {
            showPanStepKycPostFeedback(apiMsg, {isError: false});
          }
        }
        await afterKycPostV2Success(s, body, data);
      } else if (res.statusCode >= 200 && res.statusCode < 300 && isPennyDropVerifiedAwaitingSaveOrRetake(body)) {
        if (mounted()) {
          setState(() => {
            h.submitLoading = false;
          });
        }
        const dialogTitle = pennyDropSaveRetakeDialogTitle(body!);
        const dialogMessage = pennyDropDialogMessage(body!);
        const choice = await showPennyDropVerifiedSaveRetakeDialog(dialogTitle, {message: dialogMessage});
        if (!mounted()) {
          clearSubmitFreeze();
          return;
        }
        if (choice == null) {
          clearSubmitFreeze();
          return;
        }
        setState(() => {
          h.submitLoading = true;
        });
        const retryPayload: AnyMap = {...data};
        delete retryPayload.save;
        delete retryPayload.retake;
        delete retryPayload.middlewareCall;

        let postPayload: AnyMap;
        if (choice === 'save') {
          postPayload = buildBankProceedConfirmPayload(data);
        } else {
          retryPayload.retake = true;
          postPayload = retryPayload;
        }
        logBank18Api({
          phase: choice === 'save' ? 'STEP-2 PROCEED → kyc-post-v2 REQUEST' : 'STEP-2 MODIFY → kyc-post-v2 REQUEST',
          endpoint,
          payload: postPayload,
        });
        const res2 = await ApiClient.post(endpoint, {
          body: postPayload,
          headers: {'Content-Type': 'application/json'},
        });
        let body2: AnyMap | null;
        try {
          body2 = decodeJsonMapOrNull(res2.body);
        } catch (_) {
          body2 = null;
        }
        logBank18Api({
          phase: choice === 'save' ? 'STEP-2 PROCEED → kyc-post-v2 RESPONSE' : 'STEP-2 MODIFY → kyc-post-v2 RESPONSE',
          endpoint,
          statusCode: res2.statusCode,
          responseBody: res2.body,
          responseJson: body2,
        });
        const httpOk = res2.statusCode >= 200 && res2.statusCode < 300;
        if (choice === 'save' && httpOk) {
          await afterKycPostV2Success(s, body2 ?? {success: true}, postPayload, {logBank18GetContext: true});
        } else if (choice === 'retake' && httpOk && body2?.success === true) {
          await afterKycPostV2Success(s, body2, postPayload);
        } else {
          const err2 = kycPostV2UserMessage(body2) ?? errorMessageFromResponse(res2.statusCode, res2.body);
          Fluttertoast.showToast({msg: err2, gravity: 'TOP'});
          if (mounted()) {
            clearSubmitFreeze();
            setState(() => {
              h.submitLoading = false;
            });
          }
        }
      } else if (
        isPanStep &&
        KD.isPanNumberAlreadyExistsResponse(body) &&
        (await tryRecoverPanVerifyAlreadyExists(s, {submissionData: data}))
      ) {
        debugPrint('[HomePage] PAN verify: already exists — treated as success, advancing');
        showPanStepKycPostFeedback('PAN verified successfully', {isError: false});
        await afterKycPostV2Success(s, {success: true, message: 'working'}, data);
      } else if (
        isMultipleTabsSessionError(`${toStr(body?.msg)} ${res.body}`)
      ) {
        // Timeout retry / parallel tabs → "Session overlap detected… another tab"
        await recoverFromSessionOverlap(s);
      } else {
        const errMsg = resolveSubmitErrorMessage({
          position: currentPosition,
          pageLabel: currentPageLabel,
          pathSegment: lowerPath,
          statusCode: res.statusCode,
          bodyStr: res.body,
          body,
        });
        if (isPanStep) {
          showPanStepKycPostFeedback(errMsg, {isError: true});
        } else if (isOtpVerifyStep(currentPosition, lowerPath)) {
          Fluttertoast.showToast({
            msg: errMsg,
            gravity: 'TOP',
            backgroundColor: RED_700,
            textColor: '#FFFFFF',
          });
        } else {
          Fluttertoast.showToast({msg: errMsg, gravity: 'TOP'});
        }
        if (mounted()) {
          clearSubmitFreeze();
          if (isOtpVerifyStep(currentPosition, lowerPath)) {
            debugPrint(`[HomePage] OTP verify failed — clearing inputs: ${errMsg}`);
            clearOtpInputsAfterFailedVerify();
          } else {
            setState(() => {
              h.submitLoading = false;
            });
          }
        }
      }
    } catch (e) {
      const otpFail = isOtpVerifyStep(currentPosition, lowerPath);
      Fluttertoast.showToast({
        msg: otpFail ? 'Invalid OTP. Please try again.' : 'Something went wrong. Please try again.',
        gravity: 'TOP',
        backgroundColor: otpFail ? RED_700 : undefined,
        textColor: otpFail ? '#FFFFFF' : undefined,
      });
      if (mounted()) {
        clearSubmitFreeze();
        if (otpFail) {
          clearOtpInputsAfterFailedVerify();
        } else {
          setState(() => {
            h.submitLoading = false;
          });
        }
      }
    }
  }

  /**
   * When [AppStore.errorWithAuth] is set to an HTML/5xx page, the session is usually still valid;
   * wiping storage only forces an unauthenticated workflow load (`hasToken=false`).
   *
   * NOTE: AppStore stores the *friendly* message (e.g. "Our servers are temporarily
   * unavailable"), not raw "502 Bad Gateway" — match both.
   */
  function isHtmlOrInfraErrorBody(err: string | null | undefined): boolean {
    if (err == null || err.length === 0) return false;
    const t = err.trim().toLowerCase();
    return (
      t.startsWith('<!doctype') ||
      t.includes('<html') ||
      t.includes('internal server error') ||
      t.includes('502') ||
      t.includes('503') ||
      t.includes('504') ||
      t.includes('bad gateway') ||
      t.includes('service unavailable') ||
      t.includes('gateway timeout') ||
      t.includes('temporarily unavailable') ||
      t.includes('temporarily busy') ||
      t.includes('something went wrong on our end') ||
      t.includes("couldn't load this step right now") ||
      t.includes('could not load this step right now') ||
      t.includes('too many requests') ||
      t.includes('rate limit') ||
      t.includes('429') ||
      t.includes('processing your journey')
    );
  }

  /** Timeout/network/5xx — keep JWT + current step; never kick user to login/OTP. */
  function isTransientContextError(err: string | null | undefined): boolean {
    return isHtmlOrInfraErrorBody(err) || isStaleSessionTransportError(err);
  }

  /**
   * After submit, get-context sometimes times out on a slow network.
   * Retry once; if still failing, keep the session and stay on the current step.
   */
  async function refreshContextAfterSubmitOrKeepSession(
    s: AppStore,
    opts: {postBody?: AnyMap | null; timeoutMs?: number; retryTimeoutMs?: number} = {},
  ): Promise<'ok' | 'kept_session' | 'fatal'> {
    const timeoutMs = opts.timeoutMs ?? 15_000;
    const retryTimeoutMs = opts.retryTimeoutMs ?? 10_000;
    await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '', {
      postBody: opts.postBody,
      timeoutMs,
    });
    if (!mounted()) return 'fatal';
    if (s.errorWithAuth == null) return 'ok';

    if (s.hasPdfDocumentEncryptedContextError) {
      recoverFromPdfDocumentEncryptedError(s);
      finishSubmitTransition({store: s, applyFreshStep: false});
      return 'fatal';
    }
    if (s.hasInvalidPanContextError) {
      recoverFromInvalidPanContextError(s);
      return 'fatal';
    }

    if (isTransientContextError(s.errorWithAuth)) {
      debugPrint(
        `[HomePage] get-context transient error after submit — retry once (${s.errorWithAuth})`,
      );
      s.clearLoadErrors();
      await delay(300);
      if (!mounted()) return 'fatal';
      await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '', {
        postBody: opts.postBody,
        timeoutMs: retryTimeoutMs,
      });
      if (!mounted()) return 'fatal';
      if (s.errorWithAuth == null) return 'ok';

      if (s.hasPdfDocumentEncryptedContextError) {
        recoverFromPdfDocumentEncryptedError(s);
        finishSubmitTransition({store: s, applyFreshStep: false});
        return 'fatal';
      }
      if (s.hasInvalidPanContextError) {
        recoverFromInvalidPanContextError(s);
        return 'fatal';
      }
      if (isTransientContextError(s.errorWithAuth)) {
        debugPrint(
          '[HomePage] get-context still failing after retry — keeping session on current step',
        );
        Fluttertoast.showToast({
          msg: 'Could not refresh your progress. Please try again.',
          gravity: 'TOP',
        });
        s.clearLoadErrors();
        finishSubmitTransition({store: s, applyFreshStep: false});
        return 'kept_session';
      }
    }

    // Real session/auth failure only — wipe and restart login.
    const errMsg = s.errorWithAuth ?? 'Session updated. Please continue.';
    await clearCookiesAndRefresh(s);
    Fluttertoast.showToast({msg: errMsg, gravity: 'TOP'});
    finishSubmitTransition({store: s, applyFreshStep: false});
    return 'fatal';
  }

  /** Keep user on the current upload step after backend rejects encrypted/closed PDF. */
  function recoverFromPdfDocumentEncryptedError(s: AppStore): void {
    debugPrint('[HomePage] PDF document closed/encrypted — staying on upload step (not clearing session)');
    s.clearAuthError();

    // Clear file + companion password fields so user can re-upload.
    const active = getActiveFields(s);
    const fieldList = (active?.fields as any[] | null | undefined) ?? [];
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      if (toStrOrNull(f.type) !== 'file') continue;
      const name = toStrOrNull(f.name);
      if (name == null || name.length === 0) continue;
      formNotifier.handleChange(name, null, {type: 'file'});
      formNotifier.handleChange(`${name}_pass`, null, {type: 'text'});
    }

    Fluttertoast.showToast({
      msg: kPdfDocumentEncryptedUserMessage,
      gravity: 'TOP',
      long: true,
    });
    if (mounted()) rerender();
  }

  /** Invalid PAN from get-context / KRA — stay on PAN details so user can correct it. */
  function recoverFromInvalidPanContextError(s: AppStore): void {
    const raw = s.errorWithAuth ?? s.lastGetContextRawBody;
    const msg = invalidPanUserFacingMessage(raw);
    debugPrint(`[HomePage] Invalid PAN from get-context — staying on PAN step: ${msg}`);
    s.clearAuthError();
    setState(() => {
      h.panStepApiFeedback = msg;
      h.panStepApiFeedbackIsError = true;
    });
    finishSubmitTransition({store: s, applyFreshStep: false});
  }

  /** Previous nominee landing: `add_nominee` = No + opt-out checkbox ticked. */
  function ensureNomineeLandingDefaultNoChecked(fieldList: any[]): void {
    const addDef = findFieldDefByName(fieldList, FV.kAddNomineeField);
    if (addDef == null) return;

    if (
      FV.isAddNomineeSelectedYes(formNotifier.formData) &&
      FV.nomineeDropoffHasSlot1Data({formData: formNotifier.formData, fields: fieldList})
    ) {
      return;
    }

    const values = addDef.values as any[] | null | undefined;
    const no = FV.resolveKycYesNoOptionValue(values, 'No');
    const currentAdd = toStr(formNotifier.formData[FV.kAddNomineeField] ?? '').trim();
    if (
      currentAdd.length === 0 ||
      CF.isApiFieldPlaceholderValue(currentAdd) ||
      FV.isAddNomineeSelectedYes(formNotifier.formData)
    ) {
      formNotifier.handleChange(FV.kAddNomineeField, no, {
        type: toStrOrNull(addDef.type) ?? 'select',
        validationType: toStrOrNull(addDef.validation),
        validateWith: toStrOrNull(addDef.validateWith),
      });
    }

    if (!CF.isCheckboxCheckedValue(formNotifier.formData[FV.kNomineeOptOutTermsField])) {
      const optOut = findFieldDefByName(fieldList, FV.kNomineeOptOutTermsField);
      formNotifier.handleChange(FV.kNomineeOptOutTermsField, true, {
        type: toStrOrNull(optOut?.type) ?? 'checkbox',
        validationType: toStrOrNull(optOut?.validation),
        validateWith: toStrOrNull(optOut?.validateWith),
      });
    }
    if (mounted()) rerender();
  }

  /** `nominee_percentage` step: auto-assign remaining share so total is 100%. */
  function ensureNomineePercentageStepAuto100(fieldList: any[]): void {
    const pctDefs: AnyMap[] = [];
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      const name = toStrOrNull(f.name) ?? '';
      if (!FV.isNomineePercentageFieldName(name)) continue;
      pctDefs.push({...f});
    }
    if (pctDefs.length === 0) {
      for (const f of fieldList) {
        if (!isMap(f)) continue;
        const name = (toStrOrNull(f.name) ?? '').toLowerCase();
        if (name.length === 0) continue;
        if (
          name === FV.kTotalNomineePercentageField ||
          name === FV.kTotalNomineePercentage2Field ||
          name === FV.kRemainNomineePercentField ||
          name === FV.kRemainNomineePercent2Field
        ) {
          continue;
        }
        if (name.includes('percentage') || name.endsWith('_percent')) {
          pctDefs.push({...f});
        }
      }
    }
    if (pctDefs.length === 0) return;

    let filledSum = 0;
    const emptyNames: string[] = [];
    for (const def of pctDefs) {
      const name = toStrOrNull(def.name) ?? '';
      if (name.length === 0) continue;
      const raw = toStr(formNotifier.formData[name] ?? '').trim();
      if (raw.length === 0 || CF.isApiFieldPlaceholderValue(raw)) {
        emptyNames.push(name);
        continue;
      }
      filledSum += Number.parseFloat(raw) || 0;
    }

    if (emptyNames.length > 0) {
      const remain = Math.max(0, Math.min(100, 100 - filledSum));
      const targetName = emptyNames[0];
      const def = pctDefs.find(d => toStrOrNull(d.name) === targetName) ?? pctDefs[0];
      const value = Number.isInteger(remain) ? String(remain) : String(remain);
      formNotifier.handleChange(targetName, value, {
        type: toStrOrNull(def.type) ?? 'number',
        validationType: toStrOrNull(def.validation),
        validateWith: toStrOrNull(def.validateWith),
      });
      filledSum += remain;
    }

    if (findFieldDefByName(fieldList, FV.kTotalNomineePercentageField) != null) {
      const totalVal = Number.isInteger(filledSum) ? String(filledSum) : String(filledSum);
      const current = toStr(formNotifier.formData[FV.kTotalNomineePercentageField] ?? '').trim();
      if (current !== totalVal) {
        formNotifier.handleChange(FV.kTotalNomineePercentageField, totalVal, {type: 'text'});
      }
    }

    debugPrint(
      `[HomePage] nominee_percentage auto-100 applied (filledSum=${filledSum}, empty=${emptyNames.length})`,
    );
    if (mounted()) rerender();
  }

  /** Apply API `defaultValue` (and dropoff `value`) on unset checkbox / choice fields. */
  function applyApiDefaultValues(fieldList: any[]): void {
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      const name = toStrOrNull(f.name);
      if (name == null || name.length === 0) continue;
      const type = (toStrOrNull(f.type) ?? '').toLowerCase();
      const isChoice = CF.isKycChoiceFieldType(type);
      const isCheckbox = type === 'checkbox';
      if (!isChoice && !isCheckbox) continue;

      const existing = formNotifier.formData[name];
      const forceAddNominee = name === FV.kAddNomineeField;
      if (!forceAddNominee && !shouldApplyPersonalDetailsDefault(existing)) {
        continue;
      }
      if (
        forceAddNominee &&
        existing != null &&
        toStr(existing).trim().length > 0 &&
        !CF.isApiFieldPlaceholderValue(existing)
      ) {
        continue;
      }

      const seed = CF.resolveApiFieldSeedValue(f);
      if (seed == null) continue;
      if (typeof seed === 'string' && seed.trim().length === 0) continue;

      const validation = toStrOrNull(f.validation);
      if (isCheckbox) {
        formNotifier.handleChange(name, CF.isCheckboxCheckedValue(seed), {
          type: 'checkbox',
          validationType: validation,
        });
      } else {
        const values = f.values as any[] | null | undefined;
        const normalized = normalizeRadioToOptions(seed, values);
        formNotifier.handleChange(name, normalized, {
          type: toStrOrNull(f.type) ?? type,
          validationType: validation,
        });
      }
    }
  }

  async function clearCookiesAndRefresh(s?: AppStore): Promise<void> {
    await KycAPI.clearJourneySession(widget.company, widget.workflowName);
    await StorageService.clearAll();
    s?.clearLoadErrors();
    if (mounted()) void loadWorkflow({force: true});
  }

  function readFormPanNumber(): string {
    const o = h.panExportDisplayOverride;
    const raw =
      o?.pan_number ??
      o?.temp_pan_no ??
      o?.pan_no ??
      o?.pan_number2 ??
      formNotifier.formData.pan_number ??
      formNotifier.formData.temp_pan_no ??
      formNotifier.formData.pan_no ??
      formNotifier.formData.pan_number2 ??
      '';
    return toStr(raw).trim().toUpperCase();
  }

  /**
   * Web detailspan / pan:
   * 1) Prefer API `value` when already dropoff-filled (e.g. temp_pan_no="KTNPS3781J").
   * 2) Else resolve `isPrepopulate` source keys (pan_number2 / dob1 / customer_name).
   * Returns the best PAN found so export-data can fill any missing DOB/name.
   */
  function applyPanStepPrepopulateFromSources(s: AppStore, fieldList: any[]): string | null {
    let changed = false;
    let resolvedPan: string | null = null;
    const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;

    const isPanIdentityName = (nl: string): boolean =>
      nl === 'temp_pan_no' ||
      nl === 'pan_number' ||
      nl === 'pan_no' ||
      nl === 'pan_number2' ||
      (nl.includes('pan') && !nl.includes('dob') && !nl.includes('name') && !nl.includes('father'));

    for (const f of fieldList) {
      if (!isMap(f)) continue;
      const name = toStrOrNull(f.name);
      if (name == null || name.length === 0) continue;
      const nl = name.toLowerCase();
      const existing = formNotifier.formData[name];
      const existingStr = existing == null ? '' : toStr(existing).trim();
      const existingUsable =
        existingStr.length > 0 &&
        !CF.looksLikePrepopulateSourceKey(existingStr) &&
        !CF.isApiFieldPlaceholderValue(existing);

      // Dropoff `value` wins on step enter (even over a stale non-empty form value for PAN keys).
      const apiValueRaw = f.value;
      const apiLiteral =
        apiValueRaw != null &&
        !CF.isApiFieldPlaceholderValue(apiValueRaw) &&
        !(typeof apiValueRaw === 'string' && CF.looksLikePrepopulateSourceKey(apiValueRaw))
          ? toStr(apiValueRaw).trim()
          : '';

      let next: string | null = null;
      if (apiLiteral.length > 0) {
        // Always apply API dropoff for identity fields; for others only if form empty.
        if (isPanIdentityName(nl) || !existingUsable) {
          next = apiLiteral;
        }
      } else if (f.isPrepopulate === true && !existingUsable) {
        next = CF.resolveFieldPrepopulateFromSources({
          field: f,
          formData: formNotifier.formData,
          stepFields: fieldList,
          fieldsWithAuth: withAuth,
          userDetails: s.userDetails,
        });
      }

      if (next == null || next.trim().length === 0) {
        if (existingUsable && isPanIdentityName(nl) && isValidIndianPan(existingStr.toUpperCase())) {
          resolvedPan = existingStr.toUpperCase();
        }
        continue;
      }

      const nextTrim = next.trim();
      if (existingStr !== nextTrim) {
        formNotifier.handleChange(name, nextTrim, {
          type: toStrOrNull(f.type) ?? 'text',
          validationType: toStrOrNull(f.validation),
        });
        changed = true;
        debugPrint(
          `[HomePage] PAN step seed ${name} ← ${apiLiteral.length > 0 ? 'api.value' : 'prepopulate'} (len=${nextTrim.length})`,
        );
      }
      if (isPanIdentityName(nl) && isValidIndianPan(nextTrim.toUpperCase())) {
        resolvedPan = nextTrim.toUpperCase();
      }
    }

    if (changed) {
      // Keep confirm-card readers in sync when API already sent DOB/name with the PAN.
      const display: Record<string, string> = {...(h.panExportDisplayOverride ?? {})};
      for (const key of ['temp_pan_no', 'pan_number', 'pan_no', 'dob', 'reference_dob', 'pan_name', 'name']) {
        const v = formNotifier.formData[key];
        if (v != null && toStr(v).trim().length > 0) display[key] = toStr(v).trim();
      }
      if (Object.keys(display).length > 0) {
        h.panExportDisplayOverride = display;
        h.panExportUiEpoch += 1;
      }
    }

    if (resolvedPan == null) {
      const fromForm = readFormPanNumber();
      if (isValidIndianPan(fromForm)) resolvedPan = fromForm;
    }
    return resolvedPan;
  }

  function readFormPanDob(): string {
    const o = h.panExportDisplayOverride;
    const raw =
      o?.pan_dob_for_match ??
      o?.pan_dob ??
      o?.dob ??
      o?.date_of_birth ??
      formNotifier.formData.pan_dob_for_match ??
      formNotifier.formData.pan_dob ??
      formNotifier.formData.dob ??
      formNotifier.formData.date_of_birth ??
      '';
    return toStr(raw).trim();
  }

  function readFormPanName(): string {
    const o = h.panExportDisplayOverride;
    const raw =
      o?.name ??
      o?.full_name ??
      o?.pan_name ??
      formNotifier.formData.name ??
      formNotifier.formData.full_name ??
      formNotifier.formData.pan_name ??
      '';
    return toStr(raw).trim();
  }

  function formatPanConfirmDobDisplay(raw: string): string {
    const s = raw.trim();
    if (s.length === 0) return '';
    const fromOverride = h.panExportDisplayOverride;
    if (fromOverride != null) {
      for (const [k, v] of Object.entries(fromOverride)) {
        const kl = k.toLowerCase();
        if ((kl.includes('dob') || kl.includes('birth')) && toStr(v).trim().length > 0) {
          return toStr(v).trim().replace(/\//g, '-');
        }
      }
    }
    const ddMm = KD.tryFormatKycDateValueAsDdMmYyyy(s);
    if (ddMm != null && ddMm.length > 0) return ddMm.replace(/\//g, '-');
    return s.replace(/\//g, '-');
  }

  /** Ready for web-style Confirm PAN card (PAN + DOB + Name filled). */
  function canShowPanConfirmReview(
    position: string | null | undefined,
    pageLabel: string | null | undefined,
  ): boolean {
    if (!isPanKycStep(position, pageLabel) && !KD.isDetailspanKycStep(position, pageLabel)) {
      return false;
    }
    if (h.panConfirmEditMode) return false;
    const pan = readFormPanNumber();
    const dob = readFormPanDob();
    const name = readFormPanName();
    return isValidIndianPan(pan) && dob.length > 0 && name.length > 0;
  }

  function isUsableAddressText(v: string): boolean {
    const s = v.trim();
    if (s.length < 6) return false;
    if (CF.looksLikePrepopulateSourceKey(s)) return false;
    // Reject bare keys / tiny tokens.
    if (/^[a-z0-9_]+$/i.test(s) && s.length < 24) return false;
    return true;
  }

  /** Keep edited confirm-card values across get-context replace / empty redirects. */
  function retainEditedConfirmStepValues(
    submissionData: AnyMap,
    position: string | null | undefined,
    pageLabel: string | null | undefined,
  ): void {
    if (CF.isKraDetailsStep(position, pageLabel) || CF.isDigilockerStep(position, pageLabel)) {
      const addrKeys = [
        'kraaddress',
        'kra_address',
        'kra_addr',
        'kra_full_address',
        'aadhar_address',
        'aadhaar_address',
        'address',
        'permanent_address',
        'residential_address',
        'full_address',
        'user_address',
        'correspondence_address',
      ];
      let best = '';
      for (const k of addrKeys) {
        const v = toStr(submissionData[k] ?? '').trim();
        if (isUsableAddressText(v) && v.length >= best.length) best = v;
      }
      if (best.length > 0) {
        h.addressConfirmDisplayOverride = best;
        formNotifier.formData.kraaddress = best;
        if (toStr(submissionData.aadhar_address ?? '').trim().length > 0) {
          formNotifier.formData.aadhar_address = toStr(submissionData.aadhar_address).trim();
        } else if (toStr(submissionData.aadhaar_address ?? '').trim().length > 0) {
          formNotifier.formData.aadhaar_address = toStr(submissionData.aadhaar_address).trim();
        }
        debugPrint(`[HomePage] Address override kept after edit len=${best.length}`);
      }
    }

    if (isPanKycStep(position, pageLabel) || KD.isDetailspanKycStep(position, pageLabel)) {
      const pan = toStr(
        submissionData.pan_number ?? submissionData.temp_pan_no ?? submissionData.pan_no ?? '',
      )
        .trim()
        .toUpperCase();
      const dob = toStr(
        submissionData.pan_dob_for_match ??
          submissionData.pan_dob ??
          submissionData.dob ??
          submissionData.date_of_birth ??
          '',
      ).trim();
      const name = toStr(
        submissionData.name ?? submissionData.full_name ?? submissionData.pan_name ?? '',
      ).trim();
      if (pan.length > 0 || dob.length > 0 || name.length > 0) {
        const next = {...(h.panExportDisplayOverride ?? {})};
        if (pan.length > 0) {
          next.pan_number = pan;
          next.temp_pan_no = pan;
          next.pan_no = pan;
          formNotifier.formData.pan_number = pan;
        }
        if (dob.length > 0) {
          next.pan_dob_for_match = dob;
          next.pan_dob = dob;
          next.dob = dob;
          formNotifier.formData.pan_dob_for_match = dob;
        }
        if (name.length > 0) {
          next.name = name;
          next.full_name = name;
          next.pan_name = name;
          formNotifier.formData.name = name;
        }
        h.panExportDisplayOverride = next;
        debugPrint(
          `[HomePage] PAN override kept after edit panLen=${pan.length} dobLen=${dob.length} nameLen=${name.length}`,
        );
      }
    }
  }

  function readDigilockerAddress(): string {
    const override = (h.addressConfirmDisplayOverride ?? '').trim();
    if (isUsableAddressText(override)) return override;

    const kraKeys = [
      'kraaddress',
      'kra_address',
      'kra_addr',
      'kra_full_address',
      'kradetails_address',
    ];
    const keys = [
      'aadhar_address',
      'aadhaar_address',
      'address',
      'permanent_address',
      'residential_address',
      'user_address',
      'correspondence_address',
      'address_line1',
      'address_line_1',
      'full_address',
      'care_of',
    ];
    const pick = (src: AnyMap | null | undefined, k: string): string => {
      if (src == null) return '';
      const v = toStr(src[k] ?? '').trim();
      return isUsableAddressText(v) ? v : '';
    };

    // Prefer explicit KRA / edited address over DigiLocker UIDAI blob.
    for (const k of kraKeys) {
      const v = pick(formNotifier.formData as AnyMap, k);
      if (v.length > 0) return v;
    }
    for (const k of keys) {
      const v = pick(formNotifier.formData as AnyMap, k);
      if (v.length > 0) return v;
    }
    const ud = CF.userDetailsDataMap(store.userDetails);
    if (ud != null) {
      for (const k of keys) {
        const v = pick(ud, k);
        if (v.length > 0) return v;
      }
    }

    // Any DigiLocker field whose name/label mentions address.
    const fields = (getActiveFields(store)?.fields as any[] | null | undefined) ?? [];
    let best = '';
    for (const f of fields) {
      if (!isMap(f)) continue;
      const n = (toStrOrNull(f.name) ?? '').toLowerCase();
      const d = (toStrOrNull(f.displayName) ?? '').toLowerCase();
      if (n.includes('image') || n.includes('photo')) continue;
      if (!(n.includes('address') || d.includes('address') || n === 'care_of' || n.includes('add'))) continue;
      const name = toStrOrNull(f.name) ?? '';
      const candidates = [
        toStr(formNotifier.formData[name] ?? '').trim(),
        toStr(f.value ?? '').trim(),
        h.panExportDisplayOverride != null ? toStr(h.panExportDisplayOverride[name] ?? '').trim() : '',
      ];
      for (const c of candidates) {
        if (isUsableAddressText(c) && c.length > best.length) best = c;
      }
    }
    if (best.length > 0) return best;

    // Compose from line1 + city/state/pin if split across fields.
    const parts: string[] = [];
    for (const k of [
      'address_line1',
      'address_line_1',
      'address1',
      'aadhar_dist',
      'aadhar_city',
      'city',
      'state',
      'aadhar_state',
      'pincode',
      'pin_code',
      'aadhar_pincode',
    ]) {
      const v = toStr(formNotifier.formData[k] ?? ud?.[k] ?? '').trim();
      if (isUsableAddressText(v) || /^\d{6}$/.test(v)) {
        if (!parts.includes(v)) parts.push(v);
      }
    }
    const composed = parts.join(' ').trim();
    if (isUsableAddressText(composed)) return composed;

    // Last resort: longest plain-text DigiLocker field (usually the address blob).
    let longest = '';
    for (const f of fields) {
      if (!isMap(f)) continue;
      const n = (toStrOrNull(f.name) ?? '').toLowerCase();
      const t = (toStrOrNull(f.type) ?? '').toLowerCase();
      if (n.includes('image') || n.includes('photo') || n.includes('otp')) continue;
      if (t === 'file' || t === 'checkbox' || t === 'button' || t === 'hidden') continue;
      const name = toStrOrNull(f.name) ?? '';
      const v = toStr(formNotifier.formData[name] ?? f.value ?? '').trim();
      if (!isUsableAddressText(v)) continue;
      // Prefer lines that look like postal addresses (digits / state-ish length).
      if (v.length > longest.length) longest = v;
    }
    return longest.length >= 12 ? longest : '';
  }

  /** Web: DigiLocker OR KRA (`kradetails`) — UIDAI "Confirm your address" card. */
  function isAddressConfirmStep(
    position: string | null | undefined,
    pageLabel: string | null | undefined,
  ): boolean {
    return CF.isDigilockerStep(position, pageLabel) || CF.isKraDetailsStep(position, pageLabel);
  }

  function canShowDigilockerAddressConfirm(
    position: string | null | undefined,
    pageLabel: string | null | undefined,
  ): boolean {
    if (!isAddressConfirmStep(position, pageLabel)) return false;
    if (h.addressConfirmEditMode || h.digilockerConfirmEditMode) return false;
    const addr = readDigilockerAddress();
    if (addr.length > 0) {
      debugPrint(
        `[AddressConfirm-UI] Showing UIDAI address card position=${position} label=${pageLabel} len=${addr.length}`,
      );
      return true;
    }
    debugPrint(
      `[AddressConfirm-UI] skipped — no address position=${position} label=${pageLabel}`,
    );
    return false;
  }

  /** KRA Yes/No field for "continue with KRA" — used by Yes Confirm / No Edit. */
  function findKraContinueChoiceField(): AnyMap | null {
    const fields = (getActiveFields(store)?.fields as any[] | null | undefined) ?? [];
    for (const f of fields) {
      if (!isMap(f)) continue;
      if (CF.kraDetailsContinueWithKraChoiceField(f)) return f;
    }
    return null;
  }

  function applyKraContinueChoice(yes: boolean): void {
    const field = findKraContinueChoiceField();
    if (field == null) return;
    const name = toStrOrNull(field.name);
    if (name == null || name.length === 0) return;
    const values = field.values as any[] | null | undefined;
    const pick = FV.resolveKycYesNoOptionValue(values, yes ? 'Yes' : 'No');
    formNotifier.handleChange(name, pick, {
      type: toStrOrNull(field.type) ?? 'select',
      validationType: toStrOrNull(field.validation),
      validateWith: toStrOrNull(field.validateWith),
    });
  }

  function isValidIndianPan(pan: string): boolean {
    return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan.trim().toUpperCase());
  }

  /** Clear DOB / name / father fields filled from a previous PAN export. */
  function clearPanDerivedIdentityFields(): void {
    const fieldList = (getActiveFields(store)?.fields as any[] | null | undefined) ?? [];
    const clears: AnyMap = {};
    const known = [
      'pan_dob_for_match',
      'pan_dob',
      'dob',
      'date_of_birth',
      'reference_dob',
      'name',
      'full_name',
      'pan_name',
      'father_name',
    ];
    for (const k of known) {
      if (toStr(formNotifier.formData[k] ?? '').trim().length > 0) clears[k] = '';
    }
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      const name = toStrOrNull(f.name);
      if (name == null || name.length === 0) continue;
      const nl = name.toLowerCase();
      const isPanNumber =
        nl === 'pan_number' || nl === 'temp_pan_no' || nl === 'pan_no';
      if (isPanNumber) continue;
      const isDob =
        nl.includes('dob') ||
        nl.includes('date_of_birth') ||
        nl.includes('birth_date') ||
        nl === 'reference_dob';
      const isName =
        nl === 'name' ||
        nl === 'full_name' ||
        nl === 'pan_name' ||
        (nl.endsWith('_name') && !nl.includes('pan_number'));
      if (isDob || isName || nl.includes('father')) {
        if (toStr(formNotifier.formData[name] ?? '').trim().length > 0) clears[name] = '';
      }
    }
    if (Object.keys(clears).length === 0) return;
    formNotifier.applyExternalFormValues(clears);
    h.panExportDisplayOverride = null;
    h.panExportUiEpoch += 1;
  }

  /**
   * When PAN verification fields were not auto-filled (DigiLocker / get-context),
   * hit panapi export-data and fill PAN / DOB / name.
   * Re-fetches when the user edits to a different valid PAN.
   */
  async function maybeFetchPanExportData(opts: {pan?: string | null; force?: boolean} = {}): Promise<void> {
    if (!mounted()) return;
    const step = submitValidationStep(store);
    if (!isPanKycStep(step.position, step.pageLabel) && !KD.isDetailspanKycStep(step.position, step.pageLabel)) {
      return;
    }
    if (h.panExportLoading) return;

    let pan = (opts.pan ?? readFormPanNumber()).trim().toUpperCase();
    if (!isValidIndianPan(pan)) {
      const ud = CF.userDetailsDataMap(store.userDetails);
      const fromUd = toStr(
        ud?.pan_number ?? ud?.temp_pan_no ?? ud?.pan_no ?? ud?.pan_number2 ?? '',
      )
        .trim()
        .toUpperCase();
      if (isValidIndianPan(fromUd)) pan = fromUd;
    }
    if (!isValidIndianPan(pan)) {
      debugPrint('[HomePage] PAN export-data skipped — no valid PAN yet');
      return;
    }

    const previousPan = h.panExportLastPan;
    const panChanged = previousPan != null && previousPan !== pan;
    const shouldOverwrite = opts.force === true || panChanged;

    const dobExisting = readFormPanDob();
    const nameExisting = toStr(
      formNotifier.formData.name ?? formNotifier.formData.full_name ?? formNotifier.formData.pan_name ?? '',
    ).trim();
    // Same PAN already filled — skip. Different PAN (or force) always re-fetches.
    if (!shouldOverwrite && dobExisting.length > 0 && nameExisting.length > 0 && readFormPanNumber().length === 10) {
      debugPrint('[HomePage] PAN export-data skipped — PAN/DOB/name already present');
      return;
    }
    if (!shouldOverwrite && previousPan === pan && dobExisting.length > 0) {
      return;
    }

    if (panChanged) {
      debugPrint(`[HomePage] PAN changed ${previousPan} → ${pan}; clearing prior DOB/name and re-fetching`);
      clearPanDerivedIdentityFields();
    }

    h.panExportLoading = true;
    h.panExportLastPan = pan;
    rerender();
    try {
      const result = await fetchPanExportData(pan);
      if (!mounted()) return;
      if (result == null) {
        if (panChanged && mounted()) rerender();
        return;
      }

      const fieldList = (getActiveFields(store)?.fields as any[] | null | undefined) ?? [];
      const updates: AnyMap = {};

      const isEmptyFormValue = (name: string): boolean => {
        const cur = formNotifier.formData[name];
        if (cur == null) return true;
        const s = toStr(cur).trim();
        if (s.length === 0) return true;
        // API sometimes seeds the source key itself (`dob`, `name`) — treat as empty.
        if (CF.looksLikePrepopulateSourceKey(s)) return true;
        return false;
      };

      const putField = (name: string, value: string): void => {
        if (value.length === 0) return;
        if (!shouldOverwrite && !isEmptyFormValue(name)) return;
        updates[name] = value;
      };

      const isDobFieldName = (nl: string): boolean =>
        nl.includes('dob') ||
        nl.includes('date_of_birth') ||
        nl.includes('birth_date') ||
        nl === 'dob' ||
        nl === 'reference_dob';

      // Always write known keys (even if field list naming differs, submit body reads these).
      putField('pan_number', result.pan);
      putField('temp_pan_no', result.pan);
      putField('pan_no', result.pan);

      // Date fields store ISO; UI formats to DD/MM/YYYY. Display override uses DD/MM.
      const isoDob = (result.dobIso ?? '').trim();
      const uiDob =
        isoDob.length > 0
          ? (KD.tryFormatKycDateValueAsDdMmYyyy(isoDob) ??
            (() => {
              const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDob);
              return m != null ? `${m[3]}/${m[2]}/${m[1]}` : isoDob;
            })())
          : '';
      if (isoDob.length > 0) {
        putField('pan_dob_for_match', isoDob);
        putField('pan_dob', isoDob);
        putField('dob', isoDob);
        putField('date_of_birth', isoDob);
        putField('reference_dob', isoDob);
      }

      const nm =
        result.fullName != null && result.fullName.trim().length > 0
          ? result.fullName.trim().toUpperCase()
          : '';
      if (nm.length > 0) {
        putField('name', nm);
        putField('full_name', nm);
        putField('pan_name', nm);
      }
      if (result.fatherName != null && result.fatherName.trim().length > 0) {
        putField('father_name', result.fatherName.trim().toUpperCase());
      }

      // Map onto whatever names this step actually uses (API field list).
      for (const f of fieldList) {
        if (!isMap(f)) continue;
        const name = toStrOrNull(f.name);
        if (name == null || name.length === 0) continue;
        const nl = name.toLowerCase();
        if (!shouldOverwrite && !isEmptyFormValue(name)) continue;

        if (
          result.pan.length > 0 &&
          (nl === 'pan_number' ||
            nl === 'temp_pan_no' ||
            nl === 'pan_no' ||
            (nl.includes('pan') && !nl.includes('dob') && !nl.includes('name') && !nl.includes('father')))
        ) {
          updates[name] = result.pan;
        } else if (isoDob.length > 0 && isDobFieldName(nl) && !nl.includes('format')) {
          updates[name] = isoDob;
        } else if (nm.length > 0 && (nl === 'name' || nl === 'full_name' || nl === 'pan_name' || nl.endsWith('_name'))) {
          if (!nl.includes('father')) updates[name] = nm;
        } else if (
          result.fatherName != null &&
          result.fatherName.trim().length > 0 &&
          nl.includes('father')
        ) {
          updates[name] = result.fatherName.trim().toUpperCase();
        }
      }

      const keys = Object.keys(updates);
      if (keys.length === 0) {
        debugPrint('[HomePage] PAN export-data: nothing to write (fields already filled or no matches)');
        return;
      }

      try {
        Keyboard.dismiss();
      } catch (_) {}

      // Same as IFSC auto-fill: write raw values + notify (avoid handleChange truncation).
      formNotifier.applyExternalFormValues(updates);

      // Display override: DOB as DD/MM/YYYY for the text box; other fields as stored.
      // Fresh map on PAN change so previous PAN's DOB/name labels do not linger.
      const displayMap: Record<string, string> = shouldOverwrite
        ? {}
        : {...(h.panExportDisplayOverride ?? {})};
      for (const [k, v] of Object.entries(updates)) {
        const kl = k.toLowerCase();
        if (isDobFieldName(kl) && !kl.includes('format') && uiDob.length > 0) {
          displayMap[k] = uiDob;
        } else {
          displayMap[k] = toStr(v);
        }
      }
      h.panExportDisplayOverride = displayMap;
      h.panExportUiEpoch += 1;
      debugPrint(
        `[HomePage] PAN export-data applied keys=[${keys.join(',')}] isoDob=${isoDob} uiDob=${uiDob} epoch=${h.panExportUiEpoch}`,
      );
      if (mounted()) rerender();
      // Second tick beats any blur/commit race that cleared the DOB TextInput.
      setTimeout(() => {
        if (!mounted()) return;
        h.panExportDisplayOverride = {...displayMap};
        h.panExportUiEpoch += 1;
        rerender();
      }, 50);
    } finally {
      h.panExportLoading = false;
      if (mounted()) rerender();
    }
  }

  /** On PAN / detailspan step enter: seed API values, then export-data for any gaps. */
  function schedulePanExportIfNeeded(s: AppStore): void {
    const step = submitValidationStep(s);
    if (!isPanKycStep(step.position, step.pageLabel) && !KD.isDetailspanKycStep(step.position, step.pageLabel)) {
      h.panExportStepKey = null;
      return;
    }
    const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
    const pageId = toStrOrNull(withAuth?.context?.page?.id) ?? '';
    const stepKey = `pan-export|${pageId}|${step.position ?? ''}`;
    if (h.panExportStepKey === stepKey) return;
    h.panExportStepKey = stepKey;
    postFrame.push(() => {
      if (!mounted()) return;
      void (async () => {
        const active = getActiveFields(s);
        const list = (active?.fields as any[] | null | undefined) ?? [];
        // 1) Seed dropoff `value` (KTNPS3781J / DOB / name) or prepopulate sources.
        let pan = applyPanStepPrepopulateFromSources(s, list);
        if (s.userDetails == null) {
          await s.fetchUserDetails();
          if (!mounted()) return;
          pan = applyPanStepPrepopulateFromSources(s, list) ?? pan;
        }
        if (mounted()) rerender();

        // 2) If PAN is known (prepopulated) but DOB/name missing → fetch via panapi.
        //    If API already sent all three values, maybeFetchPanExportData no-ops.
        const panForFetch = pan ?? readFormPanNumber();
        debugPrint(
          `[HomePage] PAN step after seed pan=${isValidIndianPan(panForFetch) ? panForFetch : '(none)'} dobLen=${readFormPanDob().length} nameLen=${readFormPanName().length}`,
        );
        await maybeFetchPanExportData({
          pan: isValidIndianPan(panForFetch) ? panForFetch : null,
        });
      })();
    });
  }

  /** Fetch bank details by IFSC code and auto-fill bank fields */
  async function fetchBankDetailsByIfsc(ifsc: string): Promise<void> {
    if (ifsc.length !== 11) {
      debugPrint(`[HomePage] IFSC invalid length: ${ifsc.length}`);
      return;
    }

    try {
      debugPrint(`[HomePage] Fetching bank details for IFSC: ${ifsc}`);
      const res = await ApiClient.post('/get_bank_address_by_ifsc', {
        body: {ifsc},
        headers: {'Content-Type': 'application/json'},
      });

      if (res.statusCode === 200) {
        const data = decodeJsonMapOrNull(res.body);
        debugPrint(`[HomePage] Bank details response: ${JSON.stringify(data)}`);

        if (data != null && mounted()) {
          const bankName = data.bank_name != null ? toStr(data.bank_name).trim() : '';
          if (bankName.length === 0) {
            debugPrint('[HomePage] IFSC lookup returned empty bank_name — invalid IFSC');
            Fluttertoast.showToast({
              msg: 'Invalid IFSC code',
              gravity: 'TOP',
            });
            return;
          }

          // Ensure we are on a bank / bank_details screen before auto-fill
          const s = store;
          const ctx = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
          const position = toStrOrNull(ctx?.position)?.toLowerCase() ?? null;
          const label = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? null;
          const isBankScreen = position === 'bank' || position === 'bank_details' || label === 'bank';
          if (!isBankScreen) {
            debugPrint(`[HomePage] IFSC response received but not on bank screen (position=${position}, label=${label})`);
            return;
          }

          // Build list of current field names (for this workflow / company)
          const activeFields = getActiveFields(s);
          const fieldList = (activeFields?.fields as any[] | null | undefined) ?? [];
          const fieldNames = new Set<string>();
          for (const f of fieldList) {
            if (isMap(f) && f.name != null) {
              fieldNames.add(toStr(f.name));
            }
          }

          // Map API response fields to actual field names present in current screen
          const updates: AnyMap = {};

          // bank_name → bank_name / bankName
          if (data.bank_name != null) {
            const v = data.bank_name;
            if (fieldNames.has('bank_name')) updates.bank_name = v;
            if (fieldNames.has('bankName')) updates.bankName = v;
          }

          // BRANCH → branch_name / branchName
          if (data.BRANCH != null) {
            const v = data.BRANCH;
            if (fieldNames.has('branch_name')) updates.branch_name = v;
            if (fieldNames.has('branchName')) updates.branchName = v;
          }

          // address → bank_address / bankAddress / bank_add (payload alias on some workflows)
          if (data.address != null) {
            const v = data.address;
            if (fieldNames.has('bank_address')) updates.bank_address = v;
            if (fieldNames.has('bankAddress')) updates.bankAddress = v;
            if (fieldNames.has('bank_add')) updates.bank_add = v;
          }

          // city → bank_city
          if (data.city != null && fieldNames.has('bank_city')) {
            updates.bank_city = data.city;
          }

          // district → bank_district
          if (data.district != null && fieldNames.has('bank_district')) {
            updates.bank_district = data.district;
          }

          // state → bank_state
          if (data.state != null && fieldNames.has('bank_state')) {
            updates.bank_state = data.state;
          }

          // micr → micr / micr1
          if (data.micr != null) {
            const v = data.micr;
            if (fieldNames.has('micr')) updates.micr = v;
            if (fieldNames.has('micr1')) updates.micr1 = v;
          }

          // pincode → bank_pincode
          if (data.pincode != null && fieldNames.has('bank_pincode')) {
            updates.bank_pincode = data.pincode;
          }

          debugPrint(`[HomePage] Bank fields to update (after position & field filter): ${JSON.stringify(updates)}`);

          if (Object.keys(updates).length === 0) {
            debugPrint('[HomePage] No matching bank fields found to update for this screen.');
          } else {
            for (const [k, v] of Object.entries(updates)) {
              debugPrint(`[HomePage] Updating field: ${k} = ${v}`);
            }
            // Use notifier API (not raw map + notifyListeners) so the form rebuilds;
            // avoid handleChange here — it runs processValue and truncates generic text to 35 chars.
            formNotifier.applyExternalFormValues(updates);
            if (mounted()) rerender();
            Fluttertoast.showToast({msg: 'Bank details fetched successfully', gravity: 'TOP'});
            debugPrint(`[HomePage] Auto-filled ${Object.keys(updates).length} bank fields - UI should update now`);
          }
        }
      } else {
        debugPrint(`[HomePage] IFSC lookup failed: ${res.statusCode}`);
        Fluttertoast.showToast({msg: 'Invalid IFSC code', gravity: 'TOP'});
      }
    } catch (e) {
      debugPrint(`[HomePage] IFSC lookup error: ${e}`);
      Fluttertoast.showToast({msg: 'Failed to fetch bank details', gravity: 'TOP'});
    }
  }

  /** Clear local session + reload unauth workflow (works on login screen too). */
  async function clearSessionAndRestart(opts: {callLogoutApi?: boolean} = {}): Promise<void> {
    const callLogoutApi = opts.callLogoutApi !== false;
    setState(() => {
      h.logoutLoading = true;
    });
    try {
      const token = callLogoutApi ? await StorageService.getAccessToken() : null;
      if (callLogoutApi && token != null) {
        try {
          await ApiClient.post('/api/user/logout', {headers: {Authorization: `Bearer ${token}`}});
          debugPrint('[HomePage] Logout API called successfully');
        } catch (e) {
          debugPrint(`[HomePage] Logout API error (continuing anyway): ${e}`);
        }
      }

      await KycAPI.clearJourneySession(widget.company, widget.workflowName);
      await StorageService.clearAll();
      debugPrint('[HomePage] Tokens cleared');
      clearAuthenticatedStepCache();
      StorageService.setSsoAutoLoginEnabled(false);
      h.ssoAttempted = true;
      h.ssoInProgress = false;
      h.isAuthenticated = false;
      h.persistedMobileDigitsForOtp = null;
      h.persistedEmailForOtp = null;
      h.addressConfirmDisplayOverride = null;
      h.addressConfirmEditMode = false;
      h.digilockerConfirmEditMode = false;
      h.panConfirmEditMode = false;
      h.panExportDisplayOverride = null;
      h.postSubmitContextPending = false;
      formNotifier.resetForm();

      const s = store;
      s.resetState();

      if (!mounted()) return;
      setState(() => {
        h.logoutLoading = false;
      });
      await s.fetchWorkflowFields(widget.company, widget.workflowName);
      if (!mounted()) return;
      const activeAfter = getActiveFields(s);
      const listAfter = (activeAfter?.fields as any[] | null | undefined) ?? [];
      const flowAfter = activeAfter?.conditionalFlow as any[] | null | undefined;
      formNotifier.updateFields(listAfter, flowAfter, {fieldsWithAuth: s.fieldsWithAuth});
      Fluttertoast.showToast({msg: 'Session cleared — enter mobile again', gravity: 'TOP'});
      rerender();
    } catch (e) {
      debugPrint(`[HomePage] clearSessionAndRestart error: ${e}`);
      Fluttertoast.showToast({msg: 'Error clearing session', gravity: 'TOP'});
    } finally {
      if (mounted()) {
        setState(() => {
          h.logoutLoading = false;
        });
      }
    }
  }

  async function handleLogout(): Promise<void> {
    await clearSessionAndRestart({callLogoutApi: true});
  }

  // ---------- WebView-return partial-loader helpers ----------

  function buildWebViewReturnLoaderContent(): React.ReactElement {
    return <Loader minimal />;
  }

  /** Header step label: sticky during submit, updates only when the next step is synced. */
  function headerPositionLabel(s: AppStore): string | null {
    if (h.ssoInProgress) {
      return null;
    }

    const settled = resolveSyncedPositionFromStore(s);
    const inTransition = h.submitLoading || s.loadingWithAuth;

    if (!inTransition && settled != null) {
      h.headerDisplayPosition = settled;
      return settled;
    }

    if (inTransition && (h.headerDisplayPosition ?? '').length > 0) {
      return h.headerDisplayPosition;
    }

    if (settled != null) {
      h.headerDisplayPosition = settled;
      return settled;
    }

    return h.headerDisplayPosition;
  }

  /** Workflow position → centered header title. */
  function formatPositionDisplayText(position: string): string {
    return KycStepperBar.formatLabel(position);
  }

  function buildHeaderPositionText(position: string): React.ReactElement {
    return (
      <Text
        numberOfLines={2}
        ellipsizeMode="tail"
        style={{
          textAlign: 'center',
          fontSize: KycTheme.fontSizeBodyLg,
          fontWeight: '600',
          color: KycTheme.textPrimary,
        }}>
        {formatPositionDisplayText(position)}
      </Text>
    );
  }

  function buildAuthenticatedHeaderActions(
    s: AppStore,
    opts: {onRefreshOverride?: (() => void) | null; refreshBusyOverride?: boolean} = {},
  ): React.ReactElement {
    const {onRefreshOverride} = opts;
    const refreshBusyOverride = opts.refreshBusyOverride ?? false;
    const position = headerPositionLabel(s);
    const refreshBusy = refreshBusyOverride || h.refreshLoading || (h.loadWorkflowActive && !h.ssoInProgress);
    const refreshDisabled = refreshBusy || h.logoutLoading;

    // Trailing actions for green brand header (white icons — no white strip above logo).
    void position;
    return (
      <View style={{flexDirection: 'row', alignItems: 'center'}}>
        <IconButton
          disabled={refreshDisabled}
          onPress={async () => {
            if (onRefreshOverride != null) {
              s.clearAuthError();
              if (mounted()) {
                setState(() => {
                  h.fatcaTaxResidencyMustPickNo = false;
                });
              }
              onRefreshOverride();
              return;
            }
            await refreshWorkflowFromHeader(s);
          }}>
          {refreshBusy ? (
            <Spinner size={22} strokeWidth={2} color="#FFFFFF" />
          ) : (
            <MaterialIcon name="refresh" size={22} color="#FFFFFF" />
          )}
        </IconButton>
        <IconButton disabled={h.logoutLoading} onPress={() => void handleLogout()}>
          {h.logoutLoading ? (
            <Spinner size={22} strokeWidth={2} color="#FFFFFF" />
          ) : (
            <MaterialIcon name="logout" size={22} color="#FFFFFF" />
          )}
        </IconButton>
      </View>
    );
  }

  /**
   * `centerVertically`: Flutter `Center` inside an `Expanded` fills the space; inside a scroll view
   * (KycLayout) it shrink-wraps, so the content stays at the top.
   */
  function buildApiErrorRetryContent(
    s: AppStore,
    opts: {message: string; onRetry?: (() => void) | null; centerVertically?: boolean},
  ): React.ReactElement {
    // Visual busy only — never permanently disable. Stuck refreshLoading/loadWorkflowActive
    // used to set onPress=null forever after an unmounted load finished.
    const retryBusy = h.refreshLoading || h.loadWorkflowActive;
    return (
      <View style={opts.centerVertically ? {flex: 1, alignItems: 'center', justifyContent: 'center'} : {alignItems: 'center'}}>
        <View style={{paddingHorizontal: 32, alignItems: 'center'}}>
          <MaterialIcon name="cloud_off_rounded" size={64} color={ORANGE_400} />
          <View style={{height: 16}} />
          <Text style={{textAlign: 'center', fontSize: 15, fontWeight: '500', color: GREY_700, lineHeight: 22.5}}>
            {opts.message}
          </Text>
          <View style={{height: 24}} />
          <ElevatedButton
            paddingHorizontal={32}
            paddingVertical={14}
            borderRadius={10}
            onPress={() => {
              // Force-unstick guards so a second tap always starts a real reload.
              h.refreshLoading = false;
              setState(() => {
                h.webViewReturnError = null;
              });
              if (opts.onRetry != null) {
                void opts.onRetry();
              } else {
                s.clearLoadErrors();
                void loadWorkflow({force: true});
              }
            }}>
            <View style={{flexDirection: 'row', alignItems: 'center'}}>
              {retryBusy ? (
                <Spinner size={18} strokeWidth={2} color="#FFFFFF" />
              ) : (
                <MaterialIcon name="refresh_rounded" size={18} color="#FFFFFF" />
              )}
              <View style={{width: 8}} />
              <Text style={{fontSize: 15, fontWeight: '600', color: '#FFFFFF'}}>
                Try Again
              </Text>
            </View>
          </ElevatedButton>
        </View>
      </View>
    );
  }

  function buildApiErrorScaffold(opts: {
    store: AppStore;
    message: string;
    isAuthenticated: boolean;
    onRetry?: (() => void) | null;
  }): React.ReactElement {
    const friendly = friendlyApiErrorMessage(opts.message);
    return (
      <View style={{flex: 1, backgroundColor: KycTheme.white}}>
        <KycLayout
          title="Unable to load"
          stepperSteps={null}
          stepperIndex={null}
          skipScaffold
          trailing={opts.isAuthenticated ? buildAuthenticatedHeaderActions(opts.store) : undefined}
          showDocumentsSection={false}>
          {buildApiErrorRetryContent(opts.store, {message: friendly, onRetry: opts.onRetry})}
        </KycLayout>
      </View>
    );
  }

  function buildWebViewReturnRetryContent(s: AppStore): React.ReactElement {
    return buildApiErrorRetryContent(s, {
      centerVertically: true,
      message: friendlyApiErrorMessage(h.webViewReturnError),
      onRetry: () => {
        s.clearLoadErrors();
        setState(() => {
          h.returnFlowMessage = 'Loading your next step...';
          h.webViewReturnError = null;
          h.rpdSuccessReopenDone = false;
          h.refreshLoading = false;
        });
        void loadWorkflow({force: true});
      },
    });
  }

  // ----------------------------------------------------------


  // --- BP Wealth bugfixes (BugFixes → segmentBugResolved) ---
  // Personal-details step: merge get-context `field.value` (dropoff) into formData,
  // normalize radio/select option strings, apply PEP/citizen/tax/tariff defaults.
  // Segments step: `prepareFormData` forces mtf / NSE-BSE currency off when UI hides them.
  // ---------------------------------------------------------------------------

  /** Matches workflow option labels (radio or **select** dropdown). Exact match first, then Yes/No prefix. */
  function matchRadioOption(values: any[] | null | undefined, desired: string): string | null {
    if (values == null || values.length === 0) return null;
    const want = desired.toLowerCase().trim();
    for (const o of values) {
      const s = toStr(o);
      if (s.toLowerCase().trim() === want) return s;
    }
    if (want === 'yes') {
      for (const o of values) {
        const sl = toStr(o).toLowerCase().trim();
        if (sl.startsWith('y')) return toStr(o);
      }
    }
    if (want === 'no') {
      for (const o of values) {
        const sl = toStr(o).toLowerCase().trim();
        if (sl.startsWith('n')) return toStr(o);
      }
    }
    return null;
  }

  /** Map API/dropoff value to the exact option string (radio or **select**). */
  function normalizeRadioToOptions(raw: any, options: any[] | null | undefined): string {
    if (raw == null || options == null || options.length === 0) {
      return raw != null ? toStr(raw) : '';
    }
    const want = toStr(raw).trim().toLowerCase();
    for (const o of options) {
      const s = toStr(o);
      if (s.toLowerCase().trim() === want) return s;
    }
    if (want === 'yes' || want === 'y') {
      const m = matchRadioOption(options, 'Yes');
      if (m != null) return m;
    }
    if (want === 'no' || want === 'n') {
      const m = matchRadioOption(options, 'No');
      if (m != null) return m;
    }
    if (want.startsWith('y')) {
      const m = matchRadioOption(options, 'Yes');
      if (m != null) return m;
    }
    if (want.startsWith('n')) {
      const m = matchRadioOption(options, 'No');
      if (m != null) return m;
    }
    return toStr(raw);
  }

  function findAadharImageFieldDef(fieldList: any[]): AnyMap | null {
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      if (CF.isAadharImageFieldName(toStrOrNull(f.name))) return f;
    }
    return null;
  }

  function applyDigilockerAadharImageToForm(s: AppStore, fieldList: any[]): void {
    const aadharField = findAadharImageFieldDef(fieldList);
    if (aadharField == null) return;
    const name = toStrOrNull(aadharField.name);
    if (name == null || name.length === 0) return;

    const resolved = CF.resolveDigilockerAadharImageRaw({
      userDetails: s.userDetails,
      fieldValue: aadharField.value,
      formValue: formNotifier.formData[name],
    });
    if (resolved == null) return;
    const cur = formNotifier.formData[name];
    const current = cur != null ? toStr(cur).trim() : '';
    if (resolved.trim() === current) return;

    debugPrint(`[HomePage] DigiLocker aadhar_image sync: ${current} → ${resolved.trim()}`);
    formNotifier.handleChange(name, resolved, {
      type: toStrOrNull(aadharField.type) ?? 'text',
      validationType: toStrOrNull(aadharField.validation),
    });
  }

  function syncDigilockerAadharImage(
    s: AppStore,
    fieldList: any[],
    opts: {position?: string | null; pageLabel?: string | null} = {},
  ): void {
    if (!CF.isDigilockerStep(opts.position, opts.pageLabel)) return;

    applyDigilockerAadharImageToForm(s, fieldList);

    if (h.digilockerUserDetailsFetchStarted) return;
    h.digilockerUserDetailsFetchStarted = true;
    void s.fetchUserDetails().then(() => {
      if (!mounted()) return;
      applyDigilockerAadharImageToForm(s, fieldList);
      rerender();
    });
  }

  function syncPanVerifyFieldsToForm(normalized: AnyMap): void {
    for (const [key, value] of Object.entries(normalized)) {
      const cur = formNotifier.formData[key];
      const current = cur != null ? toStr(cur) : '';
      const next = value != null ? toStr(value) : '';
      if (current === next) continue;
      formNotifier.handleChange(key, value, {type: 'text'});
    }
  }

  /**
   * Prefer in-memory value; if unset (`null` / blank), use workflow seed
   * (`value` → literal prepopulate → `defaultValue`).
   */
  function coalesceFormFieldValue(formValue: any, fieldValue: any, opts: {type?: string | null} = {}): any {
    const fieldType = (opts.type ?? '').toLowerCase();
    if (
      typeof formValue === 'boolean' &&
      (fieldType === 'text' || fieldType === 'textarea' || fieldType === 'number' || fieldType === 'password')
    ) {
      formValue = '';
    }
    // Never show prepopulate source mappings / key names in inputs.
    // Keep uploaded files (PickedFile is an object → isMap would wrongly wipe it).
    if (isPickedFile(formValue)) {
      // keep selected income proof / file upload
    } else if (Array.isArray(formValue) || isMap(formValue)) {
      formValue = null;
    } else if (
      typeof formValue === 'string' &&
      CF.looksLikePrepopulateSourceKey(formValue) &&
      !CF.isKycChoiceFieldType(fieldType) &&
      fieldType !== 'checkbox'
    ) {
      formValue = null;
    }
    if (isPickedFile(fieldValue)) {
      // keep
    } else if (Array.isArray(fieldValue) || isMap(fieldValue)) {
      fieldValue = null;
    } else if (
      typeof fieldValue === 'string' &&
      CF.looksLikePrepopulateSourceKey(fieldValue) &&
      !CF.isKycChoiceFieldType(fieldType) &&
      fieldType !== 'checkbox'
    ) {
      fieldValue = null;
    }
    if (formValue == null) return fieldValue;
    const isChoiceOrCheckbox = CF.isKycChoiceFieldType(fieldType) || fieldType === 'checkbox';
    if (
      typeof formValue === 'string' &&
      (formValue.trim().length === 0 || CF.isApiFieldPlaceholderValue(formValue))
    ) {
      return isChoiceOrCheckbox ? fieldValue : formValue;
    }
    return formValue;
  }

  /**
   * True when [formData] has no meaningful value yet (merge dropoff/API into form).
   * Blank string means the user cleared the field — do not merge API prepopulate again.
   */
  function shouldMergeFromApi(existing: any): boolean {
    if (existing == null) return true;
    if (typeof existing === 'string' && existing.trim().length === 0) return false;
    return false;
  }

  /** Personal-details defaults (PEP, tax residency): apply when null or still empty. */
  function shouldApplyPersonalDetailsDefault(existing: any): boolean {
    if (existing == null) return true;
    if (typeof existing === 'string' && existing.trim().length === 0) return true;
    return false;
  }

  /**
   * Push seed from get-context (`value` → literal prepopulate → `defaultValue`) into [formData]
   * so radios/checkboxes match option strings. Skips source-key mappings (reverse_*).
   */
  function mergePersonalDetailsFromFieldDefinitions(fieldList: any[]): void {
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      const name = toStrOrNull(f.name);
      if (name == null || name.length === 0) continue;
      const existing = formNotifier.formData[name];
      if (!shouldMergeFromApi(existing)) continue;

      const apiValue = CF.resolveApiFieldSeedValue(f);
      if (apiValue == null) continue;
      if (typeof apiValue === 'string' && apiValue.trim().length === 0) continue;

      const type = toStrOrNull(f.type) ?? '';
      const validation = toStrOrNull(f.validation);
      const values = f.values as any[] | null | undefined;

      if (CF.isKycChoiceFieldType(type)) {
        const normalized = normalizeRadioToOptions(apiValue, values);
        formNotifier.handleChange(name, normalized, {type, validationType: validation});
      } else if (type === 'checkbox') {
        const v = CF.isCheckboxCheckedValue(apiValue);
        formNotifier.handleChange(name, v, {type: 'checkbox', validationType: validation});
      } else {
        formNotifier.handleChange(name, apiValue, {type: type.length === 0 ? 'text' : type, validationType: validation});
      }
    }
  }

  /** Fix casing mismatch for radio and **select** (dropdown) option lists. */
  function normalizePersonalDetailRadios(fieldList: any[]): void {
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      const type = toStrOrNull(f.type) ?? '';
      if (type !== 'radio' && type !== 'select') continue;
      const name = toStrOrNull(f.name);
      if (name == null || name.length === 0) continue;
      const values = f.values as any[] | null | undefined;
      const raw = formNotifier.formData[name];
      if (raw == null) continue;
      const fixed = normalizeRadioToOptions(raw, values);
      if (fixed !== toStr(raw)) {
        formNotifier.handleChange(name, fixed, {type, validationType: toStrOrNull(f.validation)});
      }
    }
  }

  function isBpWealthCompany(): boolean {
    return widget.company.toLowerCase().trim() === 'bpwealth';
  }

  /** BP Wealth only: merge dropoff, normalize radios, then PEP/citizen/tax/tariff defaults. */
  function runPersonalDetailsBpWealthPipeline(s: AppStore, fieldList: any[]): void {
    if (!isBpWealthCompany()) return;
    const ctx = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
    let position = typeof ctx?.position === 'string' ? ctx.position.toLowerCase() : '';
    let pageLabel = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? '';
    if (position.length === 0 || pageLabel.length === 0) {
      const unauth = resolveUnauthWorkflowStep(isMap(s.fields) ? s.fields : null);
      if (position.length === 0) position = unauth.position;
      if (pageLabel.length === 0) pageLabel = unauth.pageLabel;
    }
    const isPersonalDetails = position === 'personal_details' || pageLabel === 'personal_details';
    if (!isPersonalDetails) return;

    debugPrint(`[HomePage] personal_details BP Wealth pipeline: fields=${fieldList.length}`);
    mergePersonalDetailsFromFieldDefinitions(fieldList);
    normalizePersonalDetailRadios(fieldList); // radio + select (dropdowns)
    applyPersonalDetailsDefaults(fieldList);
    applyBpWealthStandingInstructionScreenshotDefaults(fieldList);
  }

  /** Web standing-instructions accordion defaults (screenshot parity) when value still unset. */
  function applyBpWealthStandingInstructionScreenshotDefaults(fieldList: any[]): void {
    if (!isBpWealthCompany()) return;

    const pickElectronic = (values: any[] | null | undefined): string | null => {
      if (values == null) return null;
      for (const o of values) {
        const s = toStr(o);
        if (s.toLowerCase().includes('elect')) return s;
      }
      return null;
    };

    const pickSebiRegulations = (values: any[] | null | undefined): string | null => {
      if (values == null) return null;
      for (const o of values) {
        const s = toStr(o);
        const sl = s.toLowerCase();
        if (sl.includes('sebi') && sl.includes('regul')) return s;
        if (sl.includes('as per')) return s;
      }
      return null;
    };

    const applyYesNo = (fieldName: string, yesOrNo: string): void => {
      for (const f of fieldList) {
        if (!isMap(f)) continue;
        if (toStrOrNull(f.name) !== fieldName) continue;
        const type = toStrOrNull(f.type) ?? '';
        if (type !== 'radio' && type !== 'select') return;
        if (!shouldMergeFromApi(formNotifier.formData[fieldName])) return;
        const values = f.values as any[] | null | undefined;
        const pick = matchRadioOption(values, yesOrNo);
        if (pick != null) {
          formNotifier.handleChange(fieldName, pick, {type, validationType: toStrOrNull(f.validation)});
        }
        return;
      }
    };

    const applyElectronic = (fieldName: string): void => {
      for (const f of fieldList) {
        if (!isMap(f)) continue;
        if (toStrOrNull(f.name) !== fieldName) continue;
        const type = toStrOrNull(f.type) ?? '';
        if (type !== 'radio' && type !== 'select') return;
        if (!shouldMergeFromApi(formNotifier.formData[fieldName])) return;
        const values = f.values as any[] | null | undefined;
        const raw = pickElectronic(values);
        if (raw == null) return;
        const normalized = normalizeRadioToOptions(raw, values);
        formNotifier.handleChange(fieldName, normalized, {type, validationType: toStrOrNull(f.validation)});
        return;
      }
    };

    const pickQuarterly = (values: any[] | null | undefined): string | null => {
      if (values == null) return null;
      for (const o of values) {
        const s = toStr(o);
        if (s.toLowerCase().includes('quarter')) return s;
      }
      return matchRadioOption(values, 'Quarterly');
    };

    const applyStatementFrequencyByDisplayName = (): void => {
      for (const f of fieldList) {
        if (!isMap(f)) continue;
        const name = toStrOrNull(f.name);
        if (name == null) continue;
        if (!CF.bpWealthPersonalDetailsHoldingStatementFrequencyField(f)) continue;
        const type = toStrOrNull(f.type) ?? '';
        if (type !== 'radio' && type !== 'select') continue;
        if (!shouldMergeFromApi(formNotifier.formData[name])) continue;
        const values = f.values as any[] | null | undefined;
        const raw = pickSebiRegulations(values);
        if (raw == null) continue;
        const normalized = normalizeRadioToOptions(raw, values);
        formNotifier.handleChange(name, normalized, {type, validationType: toStrOrNull(f.validation)});
      }
    };

    const applyDisBookletFrequencyDefault = (): void => {
      for (const f of fieldList) {
        if (!isMap(f)) continue;
        if (!CF.bpWealthPersonalDetailsDisBookletFrequencyField(f)) continue;
        const name = toStrOrNull(f.name);
        if (name == null || name.length === 0) continue;
        const type = toStrOrNull(f.type) ?? '';
        if (type !== 'radio' && type !== 'select') continue;
        if (!shouldMergeFromApi(formNotifier.formData[name])) continue;
        const values = f.values as any[] | null | undefined;
        const raw = pickQuarterly(values);
        if (raw == null) continue;
        const normalized = normalizeRadioToOptions(raw, values);
        formNotifier.handleChange(name, normalized, {type, validationType: toStrOrNull(f.validation)});
      }
    };

    const applyRunningAccountAuthorizationDefault = (): void => {
      for (const f of fieldList) {
        if (!isMap(f)) continue;
        if (!CF.bpWealthPersonalDetailsRunningAccountAuthorizationField(f)) {
          continue;
        }
        const name = toStrOrNull(f.name);
        if (name == null || name.length === 0) continue;
        const type = toStrOrNull(f.type) ?? '';
        if (type !== 'radio' && type !== 'select') continue;
        if (!shouldMergeFromApi(formNotifier.formData[name])) continue;
        const values = f.values as any[] | null | undefined;
        const raw = pickQuarterly(values);
        if (raw == null) continue;
        const normalized = normalizeRadioToOptions(raw, values);
        formNotifier.handleChange(name, normalized, {type, validationType: toStrOrNull(f.validation)});
      }
    };

    applyYesNo('sebi_3years', 'No');
    applyYesNo('directly_bank_account', 'Yes');
    applyYesNo('credit_account', 'Yes');
    applyYesNo('rta', 'Yes');
    applyYesNo('dp_accept', 'No');
    applyYesNo('electronic_transaction', 'Yes');
    applyElectronic('receive_contract');
    applyElectronic('annual_report');
    applyStatementFrequencyByDisplayName();
    applyYesNo('debitbalance', 'Yes');
    applyYesNo('dis_booklet', 'No');
    applyYesNo('dis_book', 'No');
    applyYesNo('dis', 'No');
    applyYesNo('delivery_instruction_slip', 'No');
    applyYesNo('dis_slip', 'No');
    applyDisBookletFrequencyDefault();
    applyRunningAccountAuthorizationDefault();
    applyBpWealthPersonalDetailsPepAndTaxDefaults(fieldList);
  }

  function applyBpWealthPersonalDetailsPepAndTaxDefaults(fieldList: any[]): void {
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      const map: AnyMap = {...f};
      const name = toStrOrNull(map.name);
      if (name == null || name.length === 0) continue;
      const isPep = CF.bpWealthPersonalDetailsPoliticallyExposedField(map);
      const isTax = CF.isTaxResidencyOutsideIndiaField(map);
      if (!isPep && !isTax) continue;

      const type = toStrOrNull(map.type) ?? '';
      if (type !== 'radio' && type !== 'select') continue;
      if (!shouldApplyPersonalDetailsDefault(formNotifier.formData[name])) {
        continue;
      }

      const values = map.values as any[] | null | undefined;
      const pick = matchRadioOption(values, 'No');
      if (pick == null) continue;
      formNotifier.handleChange(name, pick, {type, validationType: toStrOrNull(map.validation)});
    }
  }

  /** Personal details step: defaults when API/dropoff did not pre-fill. */
  function applyPersonalDetailsDefaults(fieldList: any[]): void {
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      const name = toStrOrNull(f.name);
      if (name == null || name.length === 0) continue;
      if (!shouldApplyPersonalDetailsDefault(formNotifier.formData[name])) {
        continue;
      }

      const map: AnyMap = {...f};
      const dn = (f.displayName != null ? toStr(f.displayName) : '').toLowerCase();
      const nl = name.toLowerCase();
      const type = toStrOrNull(f.type) ?? '';
      const values = f.values as any[] | null | undefined;
      const validation = toStrOrNull(f.validation);

      if (type === 'radio' || type === 'select') {
        const vYes = matchRadioOption(values, 'Yes');
        const vNo = matchRadioOption(values, 'No');

        if (CF.bpWealthPersonalDetailsPoliticallyExposedField(map) && vNo != null) {
          formNotifier.handleChange(name, vNo, {type, validationType: validation});
          continue;
        }

        const citizenIndia =
          (dn.includes('citizen') && dn.includes('india')) || (nl.includes('citizen') && (nl.includes('india') || nl.includes('indian')));
        if (citizenIndia && vYes != null) {
          formNotifier.handleChange(name, vYes, {type, validationType: validation});
          continue;
        }

        if (CF.isTaxResidencyOutsideIndiaField(map) && vNo != null) {
          formNotifier.handleChange(name, vNo, {type, validationType: validation});
          continue;
        }

        // Tariff / "continue your journey" style dropdown — pick default/tariff option if any.
        const journeyTariff =
          dn.includes('tariff') ||
          nl.includes('tariff') ||
          (dn.includes('journey') && dn.includes('continue')) ||
          (dn.includes('please select') && dn.includes('continue')) ||
          (dn.includes('option') && dn.includes('continue'));
        if (journeyTariff && values != null && values.length > 0) {
          let pick: string | null = null;
          for (const o of values) {
            const s = toStr(o);
            const sl = s.toLowerCase();
            if (sl.includes('default') || sl.includes('tariff') || sl.includes('brokerage') || sl.includes('stoxbox')) {
              pick = s;
              break;
            }
          }
          pick ??= toStr(values[0]);
          formNotifier.handleChange(name, pick, {type, validationType: validation});
          continue;
        }
        continue;
      }

      if (type === 'checkbox') {
        const tariff = dn.includes('tariff') || nl.includes('tariff');
        if (tariff) {
          formNotifier.handleChange(name, true, {type: 'checkbox', validationType: validation});
        }
      }
    }
  }

  /**
   * Dart VM `String.hashCode` (Jenkins one-at-a-time over UTF-16 code units, 30-bit result).
   * Only used to reproduce the pseudo-random-but-stable order of unlisted BP Wealth fields.
   */
  function dartStringHashCode(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash + str.charCodeAt(i)) >>> 0;
      hash = (hash + ((hash << 10) >>> 0)) >>> 0;
      hash = (hash ^ (hash >>> 6)) >>> 0;
    }
    hash = (hash + ((hash << 3) >>> 0)) >>> 0;
    hash = (hash ^ (hash >>> 11)) >>> 0;
    hash = (hash + ((hash << 15) >>> 0)) >>> 0;
    hash = hash & ((1 << 30) - 1);
    return hash === 0 ? 1 : hash;
  }

  const bpWealthPersonalMainOrder = [
    'fathers_name',
    'father_name',
    'father',
    'fathername',
    'mothers_name',
    'mother_name',
    'mother',
    'mothername',
    'gender',
    'marital_status',
    'maritalstatus',
    'spouse_name',
    'spouse',
    'education',
    'annual_income',
    'income',
    'gross_annual_income',
    'annualincome',
    'trading_experience',
    'tradingexperience',
    'politically_exposed',
    'pep',
    'political_exposed',
    'occupation',
    'citizen_of_india',
    'citizen',
    'indian_citizen',
    'citizenindia',
    'ddpi',
    'execute_ddpi',
    'demat_debit_pledge',
    'tax_residency',
    'tax_residency_outside_india',
    'taxresidency',
    'penny_drop_condition',
  ];

  function bpWealthPersonalMainSortKey(name: string | null | undefined): number {
    if (name == null) return 99999;
    const n = name.toLowerCase();
    const i = bpWealthPersonalMainOrder.indexOf(n);
    if (i >= 0) return i;
    return 9000 + (dartStringHashCode(n) % 10000);
  }

  const bpWealthStandingOrder = [
    'sebi_3years',
    'past_action',
    'past_actions',
    'directly_bank_account',
    'credit_account',
    'rta',
    'dp_accept',
    'electronic_transaction',
    'receive_contract',
    'annual_report',
    'holding_cum_transaction_statement',
    'holding_transaction_statement',
    'transaction_statement_frequency',
    'cum_holding_statement',
    'debitbalance',
    'running_account_authorization',
    'running_account',
    'running_ac_authorization',
    'raa',
    'dis_booklet',
    'dis_book',
    'dis',
    'delivery_instruction_slip',
    'dis_slip',
  ];

  function bpWealthStandingSortKey(f: AnyMap): number {
    if (CF.bpWealthPersonalDetailsPastActionField(f)) {
      return 1;
    }
    if (CF.bpWealthPersonalDetailsHoldingStatementFrequencyField(f)) {
      return 8;
    }
    if (CF.bpWealthPersonalDetailsDisBookletFrequencyField(f)) {
      return 14;
    }
    if (CF.bpWealthPersonalDetailsRunningAccountAuthorizationField(f)) {
      return 13;
    }
    const name = toStrOrNull(f.name);
    if (name == null) return 99999;
    const i = bpWealthStandingOrder.indexOf(name);
    if (i >= 0) return i;
    return 8000 + (dartStringHashCode(name) % 1000);
  }

  /**
   * Opens the bundled tariff PDF.
   * iOS: in-app WebView preview dialog.
   * Android: system viewer.
   */
  async function openBpWealthTariffPdf(): Promise<void> {
    if (h.bpWealthTariffPdfOpening) return;
    h.bpWealthTariffPdfOpening = true;
    try {
      if (Platform.OS === 'ios') {
        if (!mounted()) return;
        h.tariffPdfPreviewVisible = true;
        rerender();
        return;
      }

      const dest = `${CachesDirectoryPath}/bpwealth_tariff_plan_${Date.now()}.pdf`;
      await copyFileAssets(BP_WEALTH_TARIFF_PDF_ANDROID_ASSET, dest);
      await viewDocument({uri: `file://${dest}`, mimeType: 'application/pdf'});
      debugPrint(`[HomePage] Tariff PDF open: done path=${dest}`);
    } catch (e: any) {
      debugPrint(`[HomePage] Tariff PDF open failed: ${e}`);
      const msg = toStr(e?.message ?? e);
      if (/No Activity found|ActivityNotFound|no app/i.test(msg)) {
        Fluttertoast.showToast({
          msg: 'Unable to open PDF. Please install a PDF viewer and try again.',
          gravity: 'TOP',
          long: true,
        });
      } else {
        Fluttertoast.showToast({
          msg: 'Unable to open PDF. Please try again later.',
          gravity: 'TOP',
        });
      }
    } finally {
      h.bpWealthTariffPdfOpening = false;
    }
  }


  /**
   * BP Wealth personal_details: web-like header, single-column main (2nd screenshot fields only),
   * Standing accordion, then tariff consent + View (PDF) **below** accordion.
   */
  function buildBpWealthPersonalWebFormLayout(opts: {
    visibleFieldsForDisplay: any[];
    otpField: AnyMap | null;
    otpFieldName: string | null;
    hasAadharImage: boolean;
    activeFields: any;
    store: AppStore;
    fieldList: any[];
    position: string | null;
    pageLabel: string | null;
    ctx: AnyMap | null;
  }): React.ReactNode[] {
    const {fieldList} = opts;
    const maps: AnyMap[] = opts.visibleFieldsForDisplay.filter(e => isMap(e)).map(e => ({...e}));

    const main: AnyMap[] = [];
    const standing: AnyMap[] = [];
    let consentField: AnyMap | null = null;

    for (const f of maps) {
      if (CF.bpWealthPersonalDetailsTariffConsentCheckboxField(f)) {
        consentField = f;
        continue;
      }
      // Must use [bpWealthPersonalDetailsStandingSectionField] — not only
      // [kBpWealthPersonalDetailsStandingFieldNames], so displayName-based
      // rows (e.g. holding cum transaction statement frequency) land here.
      if (CF.bpWealthPersonalDetailsStandingSectionField(f)) {
        standing.push(f);
      } else {
        // Main grid: whitelisted fields + conditionally revealed rows (e.g. spouse_name).
        main.push(f);
      }
    }

    if (consentField == null) {
      for (const raw of fieldList) {
        if (!isMap(raw)) continue;
        const f: AnyMap = {...raw};
        if (CF.bpWealthPersonalDetailsTariffConsentCheckboxField(f)) {
          consentField = f;
          break;
        }
      }
    }

    main.sort((a, b) => bpWealthPersonalMainSortKey(toStrOrNull(a.name)) - bpWealthPersonalMainSortKey(toStrOrNull(b.name)));
    standing.sort((a, b) => bpWealthStandingSortKey(a) - bpWealthStandingSortKey(b));

    const rowArgs = {
      otpField: opts.otpField,
      otpFieldName: opts.otpFieldName,
      hasAadharImage: opts.hasAadharImage,
      activeFields: opts.activeFields,
      store: opts.store,
      fieldList,
      position: opts.position,
      pageLabel: opts.pageLabel,
      ctx: opts.ctx,
    };

    const out: React.ReactNode[] = [
      <View key="bpw-top-gap" style={{height: 8}} />,
      ...main.map((f, i) => (
        <View key={`bpw-main-${toStr(f.name)}-${i}`} style={{paddingBottom: 16}}>
          {buildFormFieldRow({field: f, ...rowArgs})}
        </View>
      )),
    ];

    if (standing.length > 0) {
      out.push(<View key="bpw-standing-gap" style={{height: 8}} />);
      out.push(
        <View key="bpw-standing" style={{paddingBottom: 16}}>
          <ExpansionTile
            key="bpwealth_standing_instructions"
            initiallyExpanded={false}
            tilePaddingHorizontal={12}
            tilePaddingVertical={4}
            borderRadius={KycTheme.radiusSm}
            borderColor={KycTheme.border}
            title="Standing instructions"
            titleStyle={{fontSize: KycTheme.fontSizeBodyLg, fontWeight: '600', color: KycTheme.textPrimary}}
            subtitle="DP preferences & statement options"
            subtitleStyle={{fontSize: KycTheme.fontSizeCaption, color: KycTheme.textSecondary}}>
            <View style={{paddingLeft: 12, paddingRight: 12, paddingBottom: 12, alignItems: 'stretch'}}>
              {standing.map(g => (
                <React.Fragment key={`bp-standing-${toStrOrNull(g.name) ?? ''}`}>
                  {buildFormFieldRow({field: g, ...rowArgs})}
                </React.Fragment>
              ))}
            </View>
          </ExpansionTile>
        </View>,
      );
    }

    if (consentField != null) {
      out.push(<View key="bpw-consent-gap" style={{height: 8}} />);
      out.push(
        <React.Fragment key="bpw-consent">{buildFormFieldRow({field: consentField, ...rowArgs})}</React.Fragment>,
      );
    } else {
      out.push(<View key="bpw-consent-gap" style={{height: 8}} />);
      out.push(
        <Text
          key="bpw-consent-text"
          style={{fontSize: KycTheme.fontSizeBody, color: KycTheme.textPrimary, lineHeight: KycTheme.fontSizeBody * 1.35}}>
          I have read and understood the contents pertaining to the DP Standing Instructions and Tariff Structure details. I hereby
          agree and give my consent to the same.
        </Text>,
      );
    }

    out.push(<View key="bpw-view-gap" style={{height: 12}} />);
    out.push(
      <View key="bpw-view-btn" style={{alignItems: 'flex-start'}}>
        <ElevatedButton
          borderRadius={20}
          paddingHorizontal={24}
          paddingVertical={12}
          labelStyle={{fontSize: 14, fontWeight: '500'}}
          label="View"
          onPress={() => void openBpWealthTariffPdf()}
        />
      </View>,
    );

    return out;
  }

  /** Default: sequential rows + BP Wealth standing expansion (non–personal_details). */
  function buildSequencedFormRowsWithStandingExpansion(opts: {
    visibleFieldsForDisplay: any[];
    otpField: AnyMap | null;
    otpFieldName: string | null;
    hasAadharImage: boolean;
    activeFields: any;
    store: AppStore;
    fieldList: any[];
    position: string | null;
    pageLabel: string | null;
    ctx: AnyMap | null;
  }): React.ReactNode[] {
    const {visibleFieldsForDisplay, position, pageLabel} = opts;
    const rowArgs = {
      otpField: opts.otpField,
      otpFieldName: opts.otpFieldName,
      hasAadharImage: opts.hasAadharImage,
      activeFields: opts.activeFields,
      store: opts.store,
      fieldList: opts.fieldList,
      position,
      pageLabel,
      ctx: opts.ctx,
    };
    const isSegmentsTwoCol =
      (position ?? '').toLowerCase() === 'segments' || (pageLabel ?? '').toLowerCase() === 'segments';
    const posLc = (position ?? '').toLowerCase();
    const labelLc = (pageLabel ?? '').toLowerCase();
    const isUploadDocsStep =
      posLc.includes('upload') ||
      labelLc.includes('upload') ||
      posLc.includes('document') ||
      labelLc.includes('document') ||
      posLc.includes('sign') ||
      labelLc.includes('cheque');
    const isFileField = (f: AnyMap): boolean => (toStrOrNull(f.type) ?? '').toLowerCase() === 'file';
    const isCheckboxField = (f: AnyMap): boolean => (toStrOrNull(f.type) ?? '').toLowerCase() === 'checkbox';
    const rows: React.ReactNode[] = [];
    let idx = 0;
    while (idx < visibleFieldsForDisplay.length) {
      const raw = visibleFieldsForDisplay[idx];
      if (!isMap(raw)) {
        idx++;
        continue;
      }
      const fieldMap: AnyMap = {...raw};
      if (bpWealthPersonalDetailsStandingUi(position, pageLabel) && CF.bpWealthPersonalDetailsStandingSectionField(fieldMap)) {
        const group: AnyMap[] = [];
        while (idx < visibleFieldsForDisplay.length) {
          const r2 = visibleFieldsForDisplay[idx];
          if (!isMap(r2)) break;
          const m2: AnyMap = {...r2};
          if (!bpWealthPersonalDetailsStandingUi(position, pageLabel) || !CF.bpWealthPersonalDetailsStandingSectionField(m2)) {
            break;
          }
          group.push(m2);
          idx++;
        }
        rows.push(
          <View key={`bpw-seq-standing-${idx}`} style={{paddingBottom: 16}}>
            <ExpansionTile
              key="bpwealth_standing_instructions"
              initiallyExpanded={false}
              tilePaddingHorizontal={12}
              tilePaddingVertical={4}
              borderRadius={KycTheme.radiusSm}
              borderColor={KycTheme.border}
              title="Standing instructions & declarations"
              titleStyle={{fontSize: KycTheme.fontSizeBodyLg, fontWeight: '600', color: KycTheme.textPrimary}}
              subtitle="Tap to expand (same as website)"
              subtitleStyle={{fontSize: KycTheme.fontSizeCaption, color: KycTheme.textSecondary}}>
              <View style={{paddingLeft: 12, paddingRight: 12, paddingBottom: 12, alignItems: 'stretch'}}>
                {group.map(g => (
                  <React.Fragment key={`bp-standing-${toStrOrNull(g.name) ?? ''}`}>
                    {buildFormFieldRow({field: g, ...rowArgs})}
                  </React.Fragment>
                ))}
              </View>
            </ExpansionTile>
          </View>,
        );
        continue;
      }

      // Upload Documents (Figma): pair consecutive file fields into a 2×2 grid.
      if (isUploadDocsStep && isFileField(fieldMap)) {
        const pair: AnyMap[] = [fieldMap];
        const next = visibleFieldsForDisplay[idx + 1];
        if (isMap(next) && isFileField(next as AnyMap)) {
          pair.push({...(next as AnyMap)});
          idx += 2;
        } else {
          idx += 1;
        }
        const pairKey = pair.map(p => toStrOrNull(p.name) ?? '').join('-');
        rows.push(
          <View
            key={`upload-grid-${pairKey}-${idx}`}
            style={{flexDirection: 'row', alignItems: 'stretch', marginBottom: 12}}>
            {pair.map((p, col) => (
              <View
                key={`upload-cell-${toStrOrNull(p.name) ?? col}`}
                style={{flex: 1, paddingRight: col === 0 && pair.length > 1 ? 6 : 0, paddingLeft: col === 1 ? 6 : 0}}>
                {buildFormFieldRow({field: p, ...rowArgs})}
              </View>
            ))}
            {pair.length === 1 ? <View style={{flex: 1}} /> : null}
          </View>,
        );
        continue;
      }

      // Segments: option checkboxes → SegmentsSelection; PEP → Declarations (after Segments).
      if (isSegmentsTwoCol && isCheckboxField(fieldMap)) {
        idx += 1;
        continue;
      }

      rows.push(
        <React.Fragment key={`seq-row-${toStrOrNull(fieldMap.name) ?? ''}-${idx}`}>
          {buildFormFieldRow({field: fieldMap, ...rowArgs})}
        </React.Fragment>,
      );
      idx++;
    }
    return rows;
  }


  function buildForm(
    fieldList: any[],
    activeFields: any,
    submitButton: AnyMap | null | undefined,
    s: AppStore,
    isAuth: boolean,
  ): {content: React.ReactElement; stickyFooter: React.ReactNode; useCompletionLayout?: boolean} {
    // Check if this is segments screen / mobile screen
    const withAuth = isMap(s.fieldsWithAuth) ? s.fieldsWithAuth : null;
    const ctx: AnyMap | null = contextForUi(s) ?? (isMap(withAuth?.context) ? withAuth!.context : null);

    let position: string | null = typeof ctx?.position === 'string' ? ctx.position.toLowerCase() : null;
    let pageLabel: string | null = toStrOrNull(ctx?.page?.data?.label)?.toLowerCase() ?? null;

    // Fallback for unauthenticated flow where context may be null:
    // use workflow root from store.fields (get-workflow-details response)
    if (position == null || position.length === 0 || pageLabel == null || pageLabel.length === 0) {
      if (isMidAuthenticatedJourney(s) && (h.cachedPosition ?? '').length > 0) {
        position = h.cachedPosition!.toLowerCase();
      } else {
        const unauth = resolveUnauthWorkflowStep(isMap(s.fields) ? s.fields : null);
        if (position == null || position.length === 0) position = unauth.position;
        if (pageLabel == null || pageLabel.length === 0) pageLabel = unauth.pageLabel;
      }
    }

    debugPrint(`[HomePage] _buildForm position=${position} pageLabel=${pageLabel}`);

    // PAN verify / detailspan: if PAN+DOB were not auto-filled, hit panapi export-data.
    if (isPanKycStep(position, pageLabel) || KD.isDetailspanKycStep(position, pageLabel)) {
      schedulePanExportIfNeeded(s);
    } else {
      if (h.panExportStepKey != null) h.panExportStepKey = null;
      if (h.panExportDisplayOverride != null) h.panExportDisplayOverride = null;
    }

    // Mobile T&C: auto-tick once when this step is shown.
    if (position === 'mobile' || pageLabel === 'mobile') {
      const pageId = toStrOrNull(ctx?.page?.id) ?? '';
      const termsKey = `mobile|${pageId}`;
      if (h.mobileTermsAutoSelectedStepKey !== termsKey) {
        h.mobileTermsAutoSelectedStepKey = termsKey;
        h.termsAccepted = true;
        h.showTermsError = false;
        postFrame.push(() => {
          if (!mounted()) return;
          if (h.mobileTermsAutoSelectedStepKey !== termsKey) return;
          setState(() => {
            h.termsAccepted = true;
            h.showTermsError = false;
          });
        });
      }
      // Android: single SIM number → auto-fill; then open Phone Number Hint once.
      if (Platform.OS === 'android' && h.mobilePhoneHintStepKey !== termsKey) {
        h.mobilePhoneHintStepKey = termsKey;
        postFrame.push(() => {
          if (!mounted()) return;
          if (h.mobilePhoneHintStepKey !== termsKey) return;
          void maybeAutofillAndroidLoginMobile({openHintIfEmpty: true});
        });
      }
    } else if (h.mobileTermsAutoSelectedStepKey != null) {
      h.mobileTermsAutoSelectedStepKey = null;
      h.mobilePhoneHintStepKey = null;
    }

    const isNomineeStepForDefaults = FV.isNomineeKycStep(position, pageLabel);
    const isNomineePercentageStep = FV.isNomineePercentageKycStep(position, pageLabel);

    if (isNomineePercentageStep) {
      const pageId = toStrOrNull(ctx?.page?.id) ?? '';
      const stepKey = `${position ?? ''}|${pageId}`;
      if (stepKey !== h.nomineePercentageDefaultsStepKey) {
        h.nomineePercentageDefaultsStepKey = stepKey;
        postFrame.push(() => {
          if (!mounted()) return;
          if (h.nomineePercentageDefaultsStepKey !== stepKey) return;
          ensureNomineePercentageStepAuto100(fieldList);
        });
      }
    } else if (h.nomineePercentageDefaultsStepKey != null) {
      h.nomineePercentageDefaultsStepKey = null;
    }

    if (isNomineeStepForDefaults) {
      const pageId = toStrOrNull(ctx?.page?.id) ?? '';
      const stepKey = `${position ?? ''}|${pageId}`;
      if (stepKey !== h.nomineeLandingDefaultsStepKey) {
        h.nomineeLandingDefaultsStepKey = stepKey;
        postFrame.push(() => {
          if (!mounted()) return;
          if (h.nomineeLandingDefaultsStepKey !== stepKey) return;
          ensureNomineeLandingDefaultNoChecked(fieldList);
        });
      }
    } else if (h.nomineeLandingDefaultsStepKey != null) {
      h.nomineeLandingDefaultsStepKey = null;
    }

    const isSegmentsScreen = position === 'segments';
    const isRpdBankConfirm = isAuth && isRpdBankConfirmStep(position, pageLabel);

    if (kShowViewBrokeragePlan) {
      if (isSegmentsScreen) {
        const pageId = toStrOrNull(ctx?.page?.id) ?? '';
        const stepKey = `${position ?? ''}|${pageId}`;
        if (stepKey !== h.segmentsBrokerageStepKey) {
          h.segmentsBrokerageStepKey = stepKey;
          postFrame.push(() => {
            if (!mounted()) return;
            if (h.segmentsBrokerageStepKey !== stepKey) return;
            h.segmentsBrokerageUserConfirmed = false;
            const bpv = formNotifier.formData.brokerage_plan;
            const bp = bpv != null ? toStr(bpv).trim() : '';
            if (bp.length > 0) {
              formNotifier.handleChange('brokerage_plan', '');
            }
            rerender();
          });
        }
      } else if (h.segmentsBrokerageStepKey != null) {
        h.segmentsBrokerageStepKey = null;
        postFrame.push(() => {
          if (!mounted()) return;
          h.segmentsBrokerageUserConfirmed = false;
          rerender();
        });
      }
    }

    // Cache otpLength from Send-OTP fields while they are on-screen (email.otpLength → email_otp).
    for (const f of fieldList) {
      if (!isMap(f)) continue;
      const rawLen = f.otpLength ?? f.otp_length;
      if (rawLen == null || toStr(rawLen).trim().length === 0) continue;
      const n = intTryParse(toStr(rawLen).trim());
      if (n == null || n < 4 || n > 8) continue;
      const target = toStrOrNull(f.otpField ?? f.otp_field);
      if (target != null && target.length > 0) {
        h.cachedOtpLengthByTarget[target.toLowerCase()] = n;
      }
      const fname = toStrOrNull(f.name);
      if (fname != null && fname.length > 0) {
        h.cachedOtpLengthByTarget[fname.toLowerCase()] = n;
      }
    }

    // Segment defaults from get-context only (e.g. declaration checkboxes defaultValue=true).
    // Do not force NSE/BSE/MF on — web STOCKART shows unchecked segment boxes until the user picks.
    // Trading experience: never keep API defaultValue selection (StockKart = nothing selected).
    if (isSegmentsScreen) {
      const pageId = toStrOrNull(ctx?.page?.id) ?? '';
      const defaultsStepKey = `${position ?? ''}|${pageId}`;
      if (defaultsStepKey !== h.segmentsBpDefaultsStepKey) {
        h.segmentsBpDefaultsStepKey = defaultsStepKey;
        postFrame.push(() => {
          if (!mounted()) return;
          if (h.segmentsBpDefaultsStepKey !== defaultsStepKey) return;
          let didApplyDefaults = false;
          for (const f of fieldList) {
            if (!isMap(f)) continue;
            const name = toStrOrNull(f.name);
            if (name == null) continue;
            const type = (toStrOrNull(f.type) ?? '').toLowerCase();
            const n = name.toLowerCase();
            const d = (toStrOrNull(f.displayName) ?? '').toLowerCase();
            const isTe =
              n.includes('trading_experience') ||
              n.includes('tradingexperience') ||
              d.includes('trading experience');
            if (isTe) {
              // StockKart: never land with a pre-selected trading experience chip.
              const cur = formNotifier.formData[name];
              const curStr = cur == null ? '' : toStr(cur).trim();
              if (curStr.length > 0) {
                formNotifier.handleChange(name, '', {
                  type: toStrOrNull(f.type) ?? type,
                  validationType: toStrOrNull(f.validation),
                });
                didApplyDefaults = true;
              }
              continue;
            }
            if (formNotifier.formData[name] != null) continue;
            if (type !== 'checkbox') continue;
            if (f.defaultValue === true || f.defaultValue === 'true' || f.defaultValue === 1) {
              formNotifier.handleChange(name, true, {type: 'checkbox', validationType: toStrOrNull(f.validation)});
              didApplyDefaults = true;
            }
          }
          if (widget.company.toLowerCase() === 'bpwealth') {
            if (formNotifier.formData.nse_slbm !== false) {
              formNotifier.handleChange('nse_slbm', false);
              didApplyDefaults = true;
            }
          }
          if (didApplyDefaults) {
            debugPrint(`[HomePage] Applied segment defaults for ${widget.company}`);
            rerender();
          }
        });
      }
    } else if (h.segmentsBpDefaultsStepKey != null) {
      h.segmentsBpDefaultsStepKey = null;
    }

    // Segments: Figma 2×2 cards (SegmentsSelection); other fields still render as widgets.
    const visibleFields = fieldList.filter(f => {
      if (!isMap(f)) return false;
      const name = toStrOrNull(f.name);
      const initialShow = CF.kycFieldVisibleForFormStep(f, {
        company: widget.company,
        position,
        pageLabel,
      });

      // If conditional flow has explicitly set visibility, use that (takes precedence)
      // Otherwise, use API visibility (+ BP Wealth personal_details standing override)
      const dynamicVisibility = name != null ? formNotifier.fieldVisibility[name] : undefined;
      const show = dynamicVisibility ?? initialShow;

      return show;
    });
    const isSegmentsTradingExperienceField = (f: AnyMap): boolean => {
      const n = (toStrOrNull(f.name) ?? '').toLowerCase();
      const d = (toStrOrNull(f.displayName) ?? '').toLowerCase();
      return n.includes('trading_experience') || n.includes('tradingexperience') || d.includes('trading experience');
    };
    const segmentOptionFields = isSegmentsScreen
      ? visibleFields.filter(f => isMap(f) && isSegmentOptionCheckboxField(f as AnyMap))
      : [];
    // StockKart: declaration checkboxes (PEP / FATCA / ECN / …) under Declarations — not Segments.
    const segmentDeclarationFields = isSegmentsScreen
      ? visibleFields.filter(f => {
          if (!isMap(f)) return false;
          const fm = f as AnyMap;
          if ((toStrOrNull(fm.type) ?? '').toLowerCase() !== 'checkbox') return false;
          const n = (toStrOrNull(fm.name) ?? '').toLowerCase();
          if (n.length === 0 || n.includes('brokerage')) return false;
          // Any non-product checkbox on this step belongs under Declarations.
          return !isSegmentOptionCheckboxField(fm);
        })
      : [];
    const segmentOptionKeys = new Set(
      segmentOptionFields
        .map(f => (toStrOrNull((f as AnyMap).name) ?? '').toLowerCase())
        .filter(k => k.length > 0),
    );
    const segmentDeclarationKeys = new Set(
      segmentDeclarationFields
        .map(f => (toStrOrNull((f as AnyMap).name) ?? '').toLowerCase())
        .filter(k => k.length > 0),
    );

    if (isSegmentsScreen) {
      debugPrint(
        `[HomePage] segments visible=${visibleFields.length}/${fieldList.length} cardFields=${JSON.stringify(
          [...segmentOptionKeys],
        )} names=${JSON.stringify(
          visibleFields.map(f => toStrOrNull(isMap(f) ? f.name : null)).filter(Boolean),
        )} hiddenByFlow=${JSON.stringify(
          Object.entries(formNotifier.fieldVisibility)
            .filter(([, v]) => v === false)
            .map(([k]) => k),
        )}`,
      );
    }

    const pageId = toStrOrNull(ctx?.page?.id);
    const pickedOtpField = isRpdBankConfirm ? null : pickOtpFieldForContext(visibleFields, position, pageId);
    const nomineeOptOutOtp = isNomineeOptOutOtpStep({
      fields: visibleFields,
      otpField: pickedOtpField,
    });
    // Nominee opt-out OTP: normal labelled field + Submit (not SMS OtpVerify card).
    const otpField = nomineeOptOutOtp ? null : pickedOtpField;
    const otpFieldName = toStrOrNull(pickedOtpField?.name);

    // Hide sirf "confirm OTP" / re-enter OTP type field – design: one OTP entry
    // Account number jaise "Confirm Account Number" fields ko HIDE mat karo
    // Filter step-specific fields: no mobile inputs on mobile_otp, no email input on email_otp
    const isMobileOtpScreen = position === 'mobile_otp';
    const isEmailOtpScreen = position === 'email_otp';

    const isMobileLoginScreen =
      (position === 'mobile' || pageLabel === 'mobile') && !isMobileOtpScreen;
    const isEmailLoginScreen =
      (position === 'email' ||
        position === 'emailid' ||
        position === 'email_id' ||
        pageLabel === 'email') &&
      !isEmailOtpScreen;

    const visibleFieldsForDisplay = visibleFields.filter(f => {
      if (!isMap(f)) return false;
      if (isRpdBankConfirm && f.name === 'is_edit') return false;

      // Login / mobile-entry: never show OTP digit boxes (only the phone field).
      if (isMobileLoginScreen && isOtpFormField(f)) {
        return false;
      }
      // Login / email-entry: never show OTP digit boxes.
      if (isEmailLoginScreen && isOtpFormField(f)) {
        return false;
      }

      // On mobile_otp screen: hide mobile number inputs, keep OTP fields (e.g. otp_nom).
      // While Change→edit is open, also hide OTP boxes (edit card replaces them).
      if (isMobileOtpScreen && !isOtpFormField(f)) {
        const fieldName = (toStrOrNull(f.name) ?? '').toLowerCase();
        if (
          fieldName === 'mobile' ||
          fieldName === 'phone' ||
          fieldName === 'mobile_number' ||
          fieldName === 'phone_number' ||
          fieldName.includes('mobile') ||
          fieldName.includes('phone')
        ) {
          return false;
        }
      }
      // On email_otp screen: HIDE email input field (OTP only; no email field below)
      if (isEmailOtpScreen) {
        const fieldName = (toStrOrNull(f.name) ?? '').toLowerCase();
        const isOtpField = isOtpFormField(f);
        if (!isOtpField && (fieldName === 'email' || fieldName === 'email_id' || fieldName === 'emailid' || fieldName.includes('email'))) {
          return false; // Hide email input on OTP verify screen
        }
      }

      // Agar OTP field identified hai aur yeh field usi OTP ko validateWith kar rahi hai
      // (confirm OTP / re-enter OTP), tabhi hide karo
      if (otpFieldName != null && (f.validateWith != null ? toStr(f.validateWith) : '') === otpFieldName) {
        return false;
      }

      // Nominee: hide ghost PAN/Aadhaar boxes (nominee 2 / 3) with no label.
      if (
        FV.isNomineeExtendedUiStep(position, pageLabel) &&
        FV.shouldHideNomineeGhostInputField({
          field: f,
          formData: formNotifier.formData,
          fields: fieldList,
        })
      ) {
        return false;
      }

      // Segments: hide option checkboxes (SegmentsSelection) + PEP (Declarations after Segments)
      if (isSegmentsScreen) {
        const key = (toStrOrNull(f.name) ?? '').toLowerCase();
        if (segmentOptionKeys.has(key) || segmentDeclarationKeys.has(key)) return false;
      }

      // Baaki sab fields (including reenter_account_number) dikhao
      return true;
    });

    // Segments sequence: Trading experience first, then (Segments UI), then Declarations.
    if (isSegmentsScreen) {
      visibleFieldsForDisplay.sort((a, b) => {
        const aTe = isMap(a) && isSegmentsTradingExperienceField(a as AnyMap) ? 0 : 1;
        const bTe = isMap(b) && isSegmentsTradingExperienceField(b as AnyMap) ? 0 : 1;
        return aTe - bTe;
      });
    }

    // Sequence: OTP field pahle dikhao, phir baaki fields
    if (otpField != null) {
      visibleFieldsForDisplay.sort((a, b) => {
        const aIsOtp = a.name === otpFieldName;
        const bIsOtp = b.name === otpFieldName;
        if (aIsOtp && !bIsOtp) return -1;
        if (!aIsOtp && bIsOtp) return 1;
        return 0;
      });
    }

    // Extract Aadhaar image (Digilocker success) from "aadhar_image" field
    let aadharImageBase64: string | null = null;
    let aadharImageUrl: string | null = null;
    let hasAadharImage = false;

    const isDigilockerScreen = CF.isDigilockerStep(position, pageLabel);
    if (isDigilockerScreen) {
      const aadharField =
        visibleFieldsForDisplay.find(f => {
          if (f == null) return false;
          const n = (toStrOrNull(f.name) ?? '').toLowerCase();
          return n === 'aadhar_image' || n === 'aadhaar_image';
        }) ?? null;

      if (aadharField != null) {
        const aName = toStrOrNull(aadharField.name) ?? '';
        const rawValue = CF.resolveDigilockerAadharImageRaw({
          userDetails: s.userDetails,
          fieldValue: aadharField.value,
          formValue: formNotifier.formData[aName],
        });
        const valueStr = rawValue != null ? toStr(rawValue) : '';
        if (valueStr.length > 0) {
          if (valueStr.startsWith('http')) {
            aadharImageUrl = CF.cacheBustDocumentUrl(valueStr, {
              version: CF.digilockerAadharImageCacheBustVersion(s.userDetails),
            });
          } else {
            let base64Data = valueStr.trim();
            const match = /data:image\/[^;]+;base64,/i.exec(base64Data);
            if (match != null) {
              base64Data = base64Data.substring(match.index + match[0].length);
            }
            try {
              base64ToBytes(base64Data);
              aadharImageBase64 = base64Data.replace(/[\r\n\s]/g, '');
            } catch (_) {
              aadharImageBase64 = null;
            }
          }
        }
        hasAadharImage = aadharImageBase64 != null || (aadharImageUrl != null && aadharImageUrl.length > 0);
      }
    }

    // Generic submit: hide when OTP card or SegmentsSelection owns the CTA
    const showGenericSubmit = otpField == null && !isSegmentsScreen;
    const isOnboardingAuth = isOnboardingAuthStep(position, pageLabel);
    const hideOnboardingFooter = kHideOnboardingFormFooter && isOnboardingAuth;
    const showSecurityFooter =
      !hideOnboardingFooter &&
      !canShowDigilockerAddressConfirm(position, pageLabel) &&
      !canShowPanConfirmReview(position, pageLabel);
    const isMobileStep = position === 'mobile' || pageLabel === 'mobile';
    const isEmailStep =
      position === 'email' ||
      position === 'emailid' ||
      position === 'email_id' ||
      pageLabel === 'email';
    const isNomineeStep = FV.isNomineeKycStep(position, pageLabel);
    const addingNominee = isNomineeStep && FV.isAddNomineeSelectedYes(formNotifier.formData);
    const nomineeBlocksSubmit = isNomineeSubmitDisabled(position, pageLabel);
    const fatcaBlocksSubmit =
      isPersonalDetailsStep(position, pageLabel) &&
      (h.fatcaTaxResidencyMustPickNo || fatcaTaxResidencyYesFields(fieldList).length > 0);
    const panStepFetching =
      (isPanKycStep(position, pageLabel) || KD.isDetailspanKycStep(position, pageLabel)) &&
      h.panExportLoading;
    const submitCtaDisabled =
      h.submitLoading ||
      h.googleSignInLoading ||
      h.ssoInProgress ||
      panStepFetching ||
      fatcaBlocksSubmit ||
      isSendOtpDisabled(position, pageLabel) ||
      nomineeBlocksSubmit;

    const isFnoActivationStep = isAuth && (position === 'activate_fno' || pageLabel === 'activate_fno');
    const fnoField = isFnoActivationStep
      ? visibleFieldsForDisplay.find(f => {
          const name = (toStrOrNull(f.name) ?? '').trim();
          const label = (toStrOrNull(f.displayName) ?? '').trim();
          const type = (toStrOrNull(f.type) ?? '').trim().toLowerCase();
          return (
            name.length > 0 &&
            /^(radio_?button|radio|select)$/.test(type) &&
            (/^activate_fno(?:_?\d+)?$/i.test(name) || /^activate\s+f\s*&\s*o$/i.test(label))
          );
        })
      : undefined;
    const fnoOptions = Array.isArray(fnoField?.values) ? fnoField.values : [];
    const fnoChoices = new Map<boolean, string>();
    for (const option of fnoOptions) {
      const label =
        toStrOrNull(isMap(option) ? option.label ?? option.displayName ?? option.text ?? option.value : option) ?? '';
      const value = toStrOrNull(isMap(option) ? option.key ?? option.value ?? option.label : option) ?? '';
      const choice = [label, value].find(text => /^(yes|no|y|n)$/i.test(text.trim()));
      if (choice != null && value.trim().length > 0) fnoChoices.set(/^y/i.test(choice.trim()), value);
    }
    const useCompletionLayout =
      fnoField != null &&
      fnoOptions.length === 2 &&
      fnoChoices.size === 2 &&
      fnoChoices.get(true) !== fnoChoices.get(false) &&
      !formNotifier.editableFieldsList.some(e => isMap(e) && e.name === fnoField.name);

    const rowsArgs = {
      visibleFieldsForDisplay: useCompletionLayout
        ? visibleFieldsForDisplay.filter(field => field !== fnoField)
        : visibleFieldsForDisplay,
      otpField,
      otpFieldName,
      hasAadharImage,
      activeFields,
      store: s,
      fieldList,
      position,
      pageLabel,
      ctx,
    };
    const formRows: React.ReactNode[] = bpWealthPersonalDetailsStandingUi(position, pageLabel)
      ? buildBpWealthPersonalWebFormLayout(rowsArgs)
      : isNomineeStep
        ? buildNomineeKycFormLayout(rowsArgs)
        : buildSequencedFormRowsWithStandingExpansion(rowsArgs);

    if (useCompletionLayout) {
      const submitFnoChoice = (activate: boolean) => {
        const value = fnoChoices.get(activate);
        if (value == null || h.submitLoading || h.logoutLoading) return;
        formNotifier.handleChange(fnoField.name, value, {
          type: 'select',
          validationType: toStrOrNull(fnoField.validation),
          validateWith: toStrOrNull(fnoField.validateWith),
        });
        rerender();
        submitPrimaryAction({isAuth, position, pageLabel});
      };
      const fnoSubmitDisabled = submitCtaDisabled || h.logoutLoading;

      return {
        useCompletionLayout,
        stickyFooter: null,
        content: (
          <KycCompletionCard
            showThankYou={false}
            message="Your account details have been submitted successfully. You're one step closer to starting your trading journey."
            description="Would you like to continue with the activation of the Futures &amp; Options (F&amp;O) segment?">
            {formRows.length > 0 ? (
              <View style={{alignSelf: 'stretch', marginTop: KycTheme.spacingLg}}>{formRows}</View>
            ) : null}
            <View style={{alignSelf: 'stretch', marginTop: KycTheme.spacing3xl, gap: KycTheme.spacingSm}}>
              <ElevatedButton
                fullWidth
                label="Continue with F&O"
                backgroundColor={KycTheme.black}
                loading={h.submitLoading}
                onPress={fnoSubmitDisabled ? null : () => submitFnoChoice(true)}
              />
              <OutlinedButton
                fullWidth
                minHeight={KycTheme.button.minHeight}
                foregroundColor={KycTheme.black}
                borderColor={KycTheme.black}
                label="Maybe Later"
                onPress={fnoSubmitDisabled ? null : () => submitFnoChoice(false)}
              />
            </View>
          </KycCompletionCard>
        ),
      };
    }

    const formBody = (
      <View
        // Figma Mobile Individual: flat white body (no bordered card)
        style={{
          paddingHorizontal: 0,
          paddingVertical: 0,
          backgroundColor: KycTheme.surface,
        }}>
        <View style={{alignItems: 'stretch'}}>
          {(() => {
            const panStepCard =
              isPanKycStep(position, pageLabel) || KD.isDetailspanKycStep(position, pageLabel);
            const panFeedback =
              isPanKycStep(position, pageLabel) && h.panStepApiFeedback.trim().length > 0 ? (
                <View
                  style={{
                    alignSelf: 'stretch',
                    marginBottom: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    backgroundColor: h.panStepApiFeedbackIsError
                      ? MaterialColors.redShade50
                      : MaterialColors.greenShade50,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: h.panStepApiFeedbackIsError ? MaterialColors.redShade300 : GREEN_300,
                  }}>
                  <Text
                    style={{
                      color: h.panStepApiFeedbackIsError ? MaterialColors.redShade900 : GREEN_900,
                      fontSize: 14,
                      fontWeight: '500',
                    }}>
                    {h.panStepApiFeedback}
                  </Text>
                </View>
              ) : null;
            const aadharBlock = hasAadharImage ? (
              <>
                <AadharImagePreview base64={aadharImageBase64} url={aadharImageUrl} />
                <View style={{height: 12}} />
              </>
            ) : null;

            if (isSegmentsScreen) {
              return (
                <>
                  {panFeedback}
                  {aadharBlock}
                  {formRows}
                  {formRows.length > 0 ? <View style={{height: 28}} /> : null}
                  <SegmentsSelection
                    fields={segmentOptionFields as AnyMap[]}
                    formData={formNotifier.formData}
                    onChange={(name, value) => {
                      formNotifier.handleChange(name, value, {type: 'checkbox'});
                      rerender();
                    }}
                    onViewBrokeragePlan={
                      kShowViewBrokeragePlan
                        ? () => {
                            h.brokeragePlanDialogVisible = true;
                            rerender();
                          }
                        : null
                    }
                    hasBrokeragePlanSelected={
                      !kShowViewBrokeragePlan ||
                      h.segmentsBrokerageUserConfirmed ||
                      toStr(formNotifier.formData.brokerage_plan).trim().length > 0
                    }
                    showContinue={false}
                  />
                  {segmentDeclarationFields.length > 0 ? (
                    <View style={{marginTop: 28}}>
                      <SegmentsSelection
                        fields={segmentDeclarationFields as AnyMap[]}
                        formData={formNotifier.formData}
                        onChange={(name, value) => {
                          formNotifier.handleChange(name, value, {type: 'checkbox'});
                          rerender();
                        }}
                        showContinue={false}
                        sectionTitle="Declarations"
                      />
                    </View>
                  ) : null}
                </>
              );
            }

            // KRA / DigiLocker address confirm MUST run before PAN card — kradetails
            // used to be mis-classified as pan and got the lavender PanFormCard.
            if (canShowDigilockerAddressConfirm(position, pageLabel)) {
              return <AadhaarAddressConfirmCard address={readDigilockerAddress()} />;
            }

            if (panStepCard && canShowPanConfirmReview(position, pageLabel)) {
              return (
                <>
                  {panFeedback}
                  <PanConfirmCard
                    rows={[
                      {label: 'Permanent Account Number', value: readFormPanNumber()},
                      {label: 'Date of Birth', value: formatPanConfirmDobDisplay(readFormPanDob())},
                      {label: 'Name', value: readFormPanName().toUpperCase()},
                    ]}
                  />
                </>
              );
            }

            if (panStepCard) {
              return (
                <>
                  {panFeedback}
                  <PanFormCard>{formRows}</PanFormCard>
                </>
              );
            }

            return (
              <>
                {panFeedback}
                {aadharBlock}
                {formRows}
              </>
            );
          })()}
          {nomineeOptOutOtp && pickedOtpField != null ? (
            <>
              <View style={{height: 4}} />
              <OtpResendControls
                key={`nominee-otp-resend-${h.otpResendTimerEpoch}`}
                otpExpiry={resolveOtpExpiryConfig(visibleFields, pickedOtpField)}
                onResendOtp={() => void resendMobileOtp()}
                resendLoading={h.resendOtpLoading}
              />
              <View style={{height: 8}} />
            </>
          ) : null}
          {/* Terms & Conditions and Aadhaar note (mobile login step only) */}
          {isMobileStep ? (
            <>
              <View style={{height: 20}} />
              {/* Groww-style consent row + 1FC Terms popover */}
              <View style={{flexDirection: 'row', alignItems: 'flex-start'}}>
                <Pressable
                  onPress={() =>
                    setState(() => {
                      h.termsAccepted = !h.termsAccepted;
                      if (h.termsAccepted) h.showTermsError = false;
                    })
                  }
                  hitSlop={8}
                  style={{paddingTop: 1, paddingRight: 2}}>
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      backgroundColor: h.termsAccepted ? KycTheme.primary : 'transparent',
                      borderRadius: 5,
                      borderWidth: h.termsAccepted ? 0 : 1.5,
                      borderColor: KycTheme.border,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}>
                    {h.termsAccepted ? <MaterialIcon name="check" size={14} color="#FFFFFF" /> : null}
                  </View>
                </Pressable>
                <View style={{width: 12}} />
                <View
                  ref={termsLinkRef}
                  collapsable={false}
                  style={{flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}>
                  <Pressable
                    onPress={() =>
                      setState(() => {
                        h.termsAccepted = !h.termsAccepted;
                        if (h.termsAccepted) h.showTermsError = false;
                      })
                    }>
                    <Text style={{fontSize: 14, color: KycTheme.textPrimary, lineHeight: 20}}>
                      Please accept the{' '}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      const node = termsLinkRef.current;
                      if (node?.measureInWindow != null) {
                        node.measureInWindow((_x, y, _w, height) => showTermsModal(y + height));
                      } else {
                        showTermsModal();
                      }
                    }}>
                    <Text
                      style={{
                        fontSize: 14,
                        lineHeight: 20,
                        color: KycTheme.primary,
                        fontWeight: '700',
                        textDecorationLine: 'underline',
                        textDecorationStyle: 'dotted',
                      }}>
                      Terms & Conditions
                    </Text>
                  </Pressable>
                  <Text style={{fontSize: 14, color: KycTheme.textPrimary, lineHeight: 20}}>*</Text>
                </View>
              </View>
              {h.showTermsError && !h.termsAccepted ? (
                <>
                  <View style={{height: 4}} />
                  <View style={{paddingLeft: 28, flexDirection: 'row', alignItems: 'flex-start'}}>
                    <MaterialIcon name="error_outline" size={14} color={RED_700} />
                    <View style={{width: 4}} />
                    <View style={{flex: 1}}>
                      <Text style={{fontSize: 11, color: RED_700}}>
                        Please accept the Terms & Conditions to continue
                      </Text>
                    </View>
                  </View>
                </>
              ) : null}
              {/* Figma login: Terms only — no Aadhaar note on this screen */}
              <View style={{height: 24}} />
            </>
          ) : null}
          {/* Primary CTAs live in KycLayout stickyFooter — see stickyActions below. */}
          {showSecurityFooter ? (
            <>
              <View style={{height: 24}} />
              <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'center'}}>
                <MaterialIcon name="lock" size={16} color={KycTheme.textSecondary} />
                <View style={{width: 8}} />
                <Text style={{fontSize: 12, color: KycTheme.textSecondary}}>Your information is securely encrypted</Text>
              </View>
            </>
          ) : null}
        </View>
      </View>
    );

    const isPanOrAddressConfirm =
      canShowPanConfirmReview(position, pageLabel) || canShowDigilockerAddressConfirm(position, pageLabel);
    const otpEditKind =
      otpField != null
        ? h.otpEditDestination === 'mobile' || h.otpEditDestination === 'email'
          ? h.otpEditDestination
          : null
        : null;

    let stickyActions: React.ReactNode = null;
    if (otpEditKind != null) {
      stickyActions = buildOtpDestinationEditStickyActions();
    } else if (otpField != null && otpFieldName != null) {
      const otpBusy = h.submitLoading;
      const otpReady = h.otpStickyCanSubmit && !otpBusy;
      stickyActions = (
        <ElevatedButton
          fullWidth
          minHeight={54}
          paddingVertical={16}
          paddingHorizontal={20}
          borderRadius={12}
          trailingArrow={otpReady}
          arrowColor={KycTheme.brandAccent}
          loading={otpBusy}
          loadingLabel="Verifying..."
          label="Continue"
          backgroundColor={!otpReady ? KycTheme.buttonDisabledPurple : KycTheme.primary}
          disabledBackgroundColor={KycTheme.buttonDisabledPurple}
          onPress={
            !otpReady
              ? null
              : () => {
                  const code = h.otpStickyValue;
                  if (code.length === 0) return;
                  formNotifier.handleChange(otpFieldName, code);
                  void handleCommonSubmit(false);
                }
          }
        />
      );
    } else if (isSegmentsScreen) {
      stickyActions = (
        <ElevatedButton
          fullWidth
          minHeight={54}
          paddingVertical={16}
          paddingHorizontal={20}
          borderRadius={12}
          trailingArrow={!submitCtaDisabled && !h.submitLoading}
          arrowColor={KycTheme.brandAccent}
          loading={h.submitLoading}
          label="Continue"
          backgroundColor={submitCtaDisabled ? KycTheme.buttonDisabledPurple : KycTheme.primary}
          disabledBackgroundColor={KycTheme.buttonDisabledPurple}
          onPress={
            submitCtaDisabled
              ? null
              : () => {
                  debugPrint(`[HomePage] Segments Continue clicked! isAuth=${isAuth}`);
                  submitPrimaryAction({isAuth, position, pageLabel});
                }
          }
        />
      );
    } else if (isRpdBankConfirm) {
      const submitBankChoice = (edit: 'yes' | 'no') => {
        if (h.submitLoading || h.logoutLoading) return;
        formNotifier.handleChange('is_edit', edit, {type: 'select'});
        submitPrimaryAction({isAuth, position, pageLabel});
      };
      const bankChoiceDisabled = submitCtaDisabled || h.logoutLoading;
      stickyActions = (
        <View style={{gap: KycTheme.spacingSm}}>
          <Text style={{textAlign: 'center', fontSize: KycTheme.fontSizeBody, fontWeight: '700', color: KycTheme.textPrimary}}>
            Are your bank details correct?
          </Text>
          <View style={{flexDirection: 'row', alignItems: 'stretch', gap: KycTheme.spacingSm}}>
            <View style={{flex: 1}}>
              <OutlinedButton
                fullWidth
                minHeight={54}
                paddingHorizontal={8}
                label="No, change bank"
                onPress={bankChoiceDisabled ? null : () => submitBankChoice('yes')}
              />
            </View>
            <View style={{flex: 1}}>
              <ElevatedButton
                fullWidth
                minHeight={54}
                paddingHorizontal={8}
                label="Yes, confirm"
                loading={h.submitLoading}
                disabledBackgroundColor={KycTheme.buttonDisabledPurple}
                onPress={bankChoiceDisabled ? null : () => submitBankChoice('no')}
              />
            </View>
          </View>
        </View>
      );
    } else if (isPanOrAddressConfirm) {
      stickyActions = (
        <View style={{flexDirection: 'row', alignItems: 'stretch'}}>
          <View style={{flex: 1}}>
            <OutlinedButton
              fullWidth
              minHeight={50}
              paddingVertical={13}
              borderRadius={10}
              borderColor={KycTheme.primary}
              foregroundColor={KycTheme.primary}
              label={
                canShowDigilockerAddressConfirm(position, pageLabel) ? 'No, Edit' : 'No, Edit PAN'
              }
              onPress={
                h.submitLoading || panStepFetching
                  ? null
                  : () => {
                      if (canShowDigilockerAddressConfirm(position, pageLabel)) {
                        // KRA web: "No, Edit" = decline continue-with-KRA + show fields.
                        if (CF.isKraDetailsStep(position, pageLabel)) {
                          applyKraContinueChoice(false);
                        }
                        h.addressConfirmEditMode = true;
                        h.digilockerConfirmEditMode = true;
                      } else {
                        // Allow a different PAN to re-trigger export-data after edit.
                        h.panConfirmEditMode = true;
                        h.panExportLastPan = readFormPanNumber() || null;
                      }
                      rerender();
                    }
              }
            />
          </View>
          <View style={{width: 12}} />
          <View style={{flex: 1}}>
            <ElevatedButton
              fullWidth
              minHeight={50}
              paddingVertical={13}
              borderRadius={10}
              loading={(h.submitLoading && !h.ssoInProgress) || panStepFetching}
              loadingLabel={panStepFetching ? 'Fetching details...' : 'Processing...'}
              label="Yes, Confirm"
              backgroundColor={submitCtaDisabled ? KycTheme.buttonDisabledPurple : KycTheme.primary}
              disabledBackgroundColor={KycTheme.buttonDisabledPurple}
              onPress={
                submitCtaDisabled
                  ? null
                  : () => {
                      if (canShowDigilockerAddressConfirm(position, pageLabel)) {
                        // KRA web: "Yes, Confirm" = continue with KRA details.
                        if (CF.isKraDetailsStep(position, pageLabel)) {
                          applyKraContinueChoice(true);
                        }
                        debugPrint(
                          `[HomePage] Address Yes Confirm position=${position} label=${pageLabel}`,
                        );
                      } else {
                        debugPrint('[HomePage] PAN Yes Confirm clicked');
                      }
                      submitPrimaryAction({isAuth, position, pageLabel});
                    }
              }
            />
          </View>
        </View>
      );
    } else if (showGenericSubmit) {
      stickyActions = (
        <View style={{alignItems: 'stretch'}}>
          <ElevatedButton
            fullWidth
            minHeight={54}
            paddingVertical={16}
            paddingHorizontal={20}
            borderRadius={12}
            trailingArrow={!submitCtaDisabled && !panStepFetching}
            arrowColor={KycTheme.brandAccent}
            loading={(h.submitLoading && !h.ssoInProgress) || panStepFetching}
            loadingLabel={panStepFetching ? 'Fetching details...' : 'Processing...'}
            label={primarySubmitLabel({isMobileStep, isEmailStep, submitButton})}
            backgroundColor={submitCtaDisabled ? KycTheme.buttonDisabledPurple : KycTheme.primary}
            disabledBackgroundColor={KycTheme.buttonDisabledPurple}
            onPress={
              submitCtaDisabled
                ? null
                : () => {
                    debugPrint(`[HomePage] Submit button clicked! isAuth=${isAuth}, position=${position}`);
                    if (
                      isAuth &&
                      !isMobileLoginSendOtpStep(position, pageLabel) &&
                      enforceFatcaTaxResidencyNoOnSubmit({position, pageLabel, fieldList})
                    ) {
                      return;
                    }
                    submitPrimaryAction({isAuth, position, pageLabel});
                  }
            }
          />
          {submitButton?.showSubmitAnywayButton === true ? (
            <>
              <View style={{height: 12}} />
              <View
                style={{
                  padding: 12,
                  backgroundColor: YELLOW_50,
                  borderWidth: 1,
                  borderColor: YELLOW_200,
                  borderRadius: 12,
                  alignItems: 'stretch',
                }}>
                <Text style={{color: YELLOW_900}}>You can submit the form without filling field.</Text>
                <View style={{height: 12}} />
                <ElevatedButton
                  fullWidth
                  paddingVertical={16}
                  paddingHorizontal={0}
                  label={toStr(submitButton?.submitAnywayButtonName ?? 'Submit Anyway')}
                  onPress={
                    h.submitLoading || fatcaBlocksSubmit
                      ? null
                      : () => {
                          if (
                            isAuth &&
                            !isMobileLoginSendOtpStep(position, pageLabel) &&
                            enforceFatcaTaxResidencyNoOnSubmit({position, pageLabel, fieldList})
                          ) {
                            return;
                          }
                          submitPrimaryAction({isAuth, position, pageLabel, skipValidation: true});
                        }
                  }
                />
              </View>
            </>
          ) : null}
        </View>
      );
    }

    return {content: formBody, stickyFooter: stickyActions};
  }

  /** Disable Continue on mobile step until 10 digits entered AND terms accepted */
  function isSendOtpDisabled(position: string | null | undefined, pageLabel?: string | null): boolean {
    if (position !== 'mobile' && pageLabel !== 'mobile') return false;
    if (!h.termsAccepted) return true;
    const fd = formNotifier.formData;
    let digits = '';
    for (const key of Object.keys(fd)) {
      const kl = key.toLowerCase();
      if (!(kl.includes('mobile') || kl.includes('phone'))) continue;
      const d = toStr(fd[key]).replace(/\D/g, '');
      if (d.length >= digits.length) digits = d;
    }
    if (digits.length === 0) {
      digits = toStr(fd.mobile ?? fd.phone ?? fd.mobile_number ?? '').replace(/\D/g, '');
    }
    if (digits.length > 10) digits = digits.slice(-10);
    return digits.length !== 10 || !/^[6-9]/.test(digits);
  }

  function showTermsModal(anchorY?: number): void {
    h.termsPopoverAnchorY = anchorY ?? null;
    h.termsModalVisible = true;
    rerender();
  }

  function buildAadhaarNote(): React.ReactElement {
    return (
      <View
        style={{
          alignSelf: 'stretch',
          padding: KycTheme.spacingLg,
          backgroundColor: '#F1F5F9',
          borderRadius: KycTheme.radiusMd,
          borderWidth: 1,
          borderColor: KycTheme.border,
          flexDirection: 'row',
          alignItems: 'flex-start',
        }}>
        <View style={{width: 12}} />
        <View style={{flex: 1}}>
          <Text style={{fontSize: 13, color: KycTheme.textPrimary, lineHeight: 13 * 1.4}}>
            Note: Online account opening requires your number to be linked with Aadhaar. You can check if your mobile number is linked
            to Aadhaar{' '}
            <Text
              style={{color: KycTheme.primary, fontWeight: '600', textDecorationLine: 'underline'}}
              onPress={async () => {
                const url = 'https://resident.uidai.gov.in/verify';
                if (await Linking.canOpenURL(url)) {
                  await Linking.openURL(url);
                }
              }}>
              here
            </Text>
            . If your mobile number isn't linked to Aadhaar, please open your account offline.
          </Text>
        </View>
      </View>
    );
  }

  /** Extract 10-digit Indian mobile from form map only (no persisted fallback). */
  function digitsFromFormMapOnly(fd: AnyMap): string {
    const keys = ['change_mobile', 'mobile_number', 'mobile', 'phone'];
    for (const key of keys) {
      const raw = fd[key];
      if (raw == null) continue;
      const digits = toStr(raw).replace(/\D/g, '');
      if (digits.length === 10 && /^[6-9]/.test(digits)) {
        return digits;
      }
    }
    for (const key of keys) {
      const raw = fd[key];
      if (raw == null) continue;
      const digits = toStr(raw).replace(/\D/g, '');
      if (digits.length >= 10) {
        const last10 = digits.substring(digits.length - 10);
        if (/^[6-9]/.test(last10)) return last10;
      }
    }
    return '';
  }

  /** Prefer live form data; fall back to persistedMobileDigitsForOtp after get-context reset. */
  function resolveMobileDigitsForOtpUi(fd: AnyMap): string {
    const fromForm = digitsFromFormMapOnly(fd);
    if (fromForm.length === 10) return fromForm;
    const p = h.persistedMobileDigitsForOtp;
    if (p != null && p.length === 10 && /^[6-9]/.test(p)) {
      return p;
    }
    return '';
  }

  function applyPersistedMobileToForm(): void {
    const m = h.persistedMobileDigitsForOtp;
    if (m == null || m.length !== 10) return;
    formNotifier.handleChange('mobile_number', m, {validationType: 'mobile'});
    formNotifier.handleChange('phone', m, {validationType: 'mobile'});
    formNotifier.handleChange('mobile', m, {validationType: 'mobile'});
    formNotifier.handleChange('change_mobile', m, {validationType: 'mobile'});
  }

  /** Login mobile field already has a valid 10-digit value. */
  function loginMobileAlreadyFilled(): boolean {
    return resolveMobileDigitsForOtpUi(formNotifier.formData).length === 10;
  }

  function applyAndroidPhoneDigitsToLogin(digits: string): void {
    if (digits.length !== 10) return;
    formNotifier.handleChange('mobile_number', digits, {
      type: 'text',
      validationType: 'mobile',
    });
    formNotifier.handleChange('phone', digits, {type: 'text', validationType: 'mobile'});
    formNotifier.handleChange('mobile', digits, {type: 'text', validationType: 'mobile'});
    if (mounted()) {
      setState(() => {
        h.showMobileError = false;
      });
    }
  }

  /**
   * Android login: single readable SIM number → silent auto-fill;
   * otherwise open Google Phone Number Hint so user can tap a suggestion.
   */
  async function maybeAutofillAndroidLoginMobile(opts?: {
    openHintIfEmpty?: boolean;
    forceHint?: boolean;
  }): Promise<void> {
    if (Platform.OS !== 'android') return;
    if (!mounted()) return;
    if (h.mobilePhoneHintBusy) return;
    if (!opts?.forceHint && loginMobileAlreadyFilled()) return;

    h.mobilePhoneHintBusy = true;
    try {
      if (!opts?.forceHint) {
        const sims = await getAndroidSimPhoneNumbers();
        if (!mounted()) return;
        if (sims.length === 1) {
          applyAndroidPhoneDigitsToLogin(sims[0]!);
          return;
        }
      }

      if (opts?.openHintIfEmpty === false && !opts?.forceHint) return;
      if (!opts?.forceHint && loginMobileAlreadyFilled()) return;

      const picked = await requestAndroidPhoneNumberHint();
      if (!mounted()) return;
      if (picked != null && picked.length === 10) {
        applyAndroidPhoneDigitsToLogin(picked);
      }
    } finally {
      h.mobilePhoneHintBusy = false;
    }
  }

  function resolveEmailForOtpUi(fd: AnyMap): string {
    const keys = ['email', 'email_id', 'emailId'];
    for (const key of keys) {
      const raw = fd[key] != null ? toStr(fd[key]).trim() : '';
      if (raw.includes('@')) return raw;
    }
    const p = h.persistedEmailForOtp?.trim() ?? '';
    return p.includes('@') ? p : '';
  }

  function applyPersistedEmailToForm(): void {
    const e = h.persistedEmailForOtp?.trim() ?? '';
    if (!e.includes('@')) return;
    formNotifier.handleChange('email', e, {validationType: 'email'});
    formNotifier.handleChange('email_id', e, {validationType: 'email'});
    formNotifier.handleChange('emailId', e, {validationType: 'email'});
  }

  function nameFromGoogleIdToken(idToken: string | null | undefined): string {
    if (idToken == null || idToken.length === 0) return '';
    const firstDot = idToken.indexOf('.');
    const secondDot = idToken.indexOf('.', firstDot + 1);
    if (firstDot <= 0 || secondDot <= firstDot) return '';
    const segment = idToken.substring(firstDot + 1, secondDot);
    const pad = (4 - (segment.length % 4)) % 4;
    const padded = segment + '='.repeat(pad);
    try {
      const std = padded.replace(/-/g, '+').replace(/_/g, '/');
      const decoded = JSON.parse(utf8Decode(base64ToBytes(std)));
      if (decoded == null || typeof decoded !== 'object') return '';
      const full = toStr((decoded as AnyMap).name ?? '').trim();
      if (full.length > 0) return full;
      const given = toStr((decoded as AnyMap).given_name ?? '').trim();
      const family = toStr((decoded as AnyMap).family_name ?? '').trim();
      return [given, family].filter(Boolean).join(' ').trim();
    } catch {
      return '';
    }
  }

  /** Reliable fallback when SDK/Firebase leave display name null. */
  async function fetchGoogleUserInfoName(
    accessToken: string | null | undefined,
  ): Promise<string> {
    const token = (accessToken ?? '').trim();
    if (token.length === 0) return '';
    try {
      const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        method: 'GET',
        headers: {Authorization: `Bearer ${token}`, Accept: 'application/json'},
      });
      const raw = await res.text();
      if (!res.ok) {
        debugPrint(`[GoogleSignIn] userinfo HTTP ${res.status}: ${raw.slice(0, 180)}`);
        return '';
      }
      let json: AnyMap | null = null;
      try {
        const parsed = JSON.parse(raw);
        json = isMap(parsed) ? parsed : null;
      } catch {
        json = null;
      }
      debugPrint(`[GoogleSignIn] userinfo=${raw.slice(0, 300)}`);
      if (json == null) return '';
      const full = toStr(json.name ?? '').trim();
      if (full.length > 0) return full;
      return [toStr(json.given_name ?? ''), toStr(json.family_name ?? '')]
        .map(s => s.trim())
        .filter(Boolean)
        .join(' ')
        .trim();
    } catch (e) {
      debugPrint(`[GoogleSignIn] userinfo error: ${e}`);
      return '';
    }
  }

  function applyGoogleCustomerNameToForm(name: string): void {
    const trimmed = name.trim();
    debugPrint(`[GoogleSignIn] apply customer_name1="${trimmed || '(empty)'}"`);
    if (trimmed.length === 0) return;
    // Persist for email continue body — same pattern as googlesigninmail.
    h.persistedGoogleCustomerName = trimmed;
    formNotifier.formData.customer_name1 = trimmed;
  }

  async function handleGoogleSignIn(): Promise<void> {
    if (h.googleSignInLoading || h.submitLoading) return;
    // Set the guard synchronously so rapid taps cannot start parallel sign-in flows.
    h.googleSignInLoading = true;
    setState(() => {
      h.googleSignInLoading = true;
    });
    try {
      GoogleSignin.configure({
        // openid+profile needed so idToken / userinfo include the account display name.
        scopes: ['openid', 'profile', 'email'],
        // Web client ID is required so Google returns an ID token for Firebase Auth.
        webClientId: DefaultFirebaseOptions.googleOAuthWebClientId,
        iosClientId: DefaultFirebaseOptions.ios.iosClientId || undefined,
      });
      if (Platform.OS === 'android') {
        await GoogleSignin.hasPlayServices();
      }
      const signInResult = await GoogleSignin.signIn();
      if (signInResult.type !== 'success') {
        Fluttertoast.showToast({
          msg: 'Sign-in cancelled',
          gravity: 'TOP',
        });
        return;
      }
      const googleUser = signInResult.data.user;
      const selectedAccountEmail = googleUser.email;
      const googleProfileName = toStr(
        googleUser.name ||
          [googleUser.givenName, googleUser.familyName].filter(Boolean).join(' ') ||
          '',
      ).trim();

      const tokens = await GoogleSignin.getTokens();
      const idToken = signInResult.data.idToken ?? tokens.idToken;
      if (idToken == null || idToken.length === 0) {
        debugPrint('[GoogleSignIn] idToken missing; check SHA-1 in Firebase & Web client ID.');
        Fluttertoast.showToast({
          msg: 'Could not get Google credentials. Check app signing (SHA-1) in Firebase.',
          gravity: 'TOP',
        });
        return;
      }
      const idTokenName = nameFromGoogleIdToken(idToken);
      let userInfoName = await fetchGoogleUserInfoName(tokens.accessToken);
      // Cached Google sessions sometimes lack profile scope → name stays null; force-add + retry.
      if (
        userInfoName.length === 0 &&
        googleProfileName.length === 0 &&
        idTokenName.length === 0
      ) {
        try {
          await GoogleSignin.addScopes({
            scopes: ['profile', 'https://www.googleapis.com/auth/userinfo.profile'],
          });
          const scopedTokens = await GoogleSignin.getTokens();
          userInfoName = await fetchGoogleUserInfoName(scopedTokens.accessToken);
        } catch (scopeErr) {
          debugPrint(`[GoogleSignIn] addScopes/userinfo retry failed: ${scopeErr}`);
        }
      }
      const credential = GoogleAuthProvider.credential(idToken, tokens.accessToken);
      const userCredential = await signInWithCredential(getAuth(), credential);
      const email = (userCredential.user?.email ?? selectedAccountEmail).trim();
      if (email.length === 0) {
        Fluttertoast.showToast({
          msg: 'Google account email not available',
          gravity: 'TOP',
        });
        return;
      }

      const currentUser = GoogleSignin.getCurrentUser();
      const currentUserName = toStr(
        currentUser?.user?.name ||
          [currentUser?.user?.givenName, currentUser?.user?.familyName]
            .filter(Boolean)
            .join(' ') ||
          '',
      ).trim();
      const firebaseName = toStr(userCredential.user?.displayName ?? '').trim();
      const customerName = (
        googleProfileName ||
        userInfoName ||
        currentUserName ||
        idTokenName ||
        firebaseName
      ).trim();

      debugPrint(
        `[GoogleSignIn] profile=${JSON.stringify({
          email,
          googleUserName: googleUser.name,
          givenName: googleUser.givenName,
          familyName: googleUser.familyName,
          userInfoName,
          idTokenName,
          firebaseName,
          resolvedCustomerName: customerName,
        })}`,
      );

      h.persistedEmailForOtp = email;
      // Backend continue expects these keys with Google email flow.
      h.googleSignInSubmitPending = h.isAuthenticated;
      formNotifier.formData.isgooglesignin = 'yes';
      formNotifier.formData.googlesigninmail = email;
      applyGoogleCustomerNameToForm(customerName);
      applyPersistedEmailToForm();
      if (customerName.length === 0) {
        debugPrint('[GoogleSignIn] WARNING: customer_name1 still empty after all name sources');
      }
      Fluttertoast.showToast({
        msg: 'Google sign-in successful',
        gravity: 'TOP',
      });
      // Match Continue: Google success → autofill email → submit the active email step.
      debugPrint(
        `[GoogleSignIn] autofilled ${email} customer_name1=${customerName || '(empty)'} persisted=${h.persistedGoogleCustomerName} — continue`,
      );
      const emailStep = submitValidationStep(store);
      await submitPrimaryAction({
        isAuth: h.isAuthenticated,
        position: emailStep.position,
        pageLabel: emailStep.pageLabel,
      });
      return;
    } catch (e: any) {
      const code: string | undefined = typeof e?.code === 'string' ? e.code : undefined;
      if (code != null && code.startsWith('auth/')) {
        // FirebaseAuthException
        debugPrint(`[GoogleSignIn] FirebaseAuthException: ${code} ${e?.message}`);
        Fluttertoast.showToast({
          msg: e?.message ?? 'Google sign-in failed',
          gravity: 'TOP',
        });
      } else if (code != null) {
        // PlatformException
        debugPrint(`[GoogleSignIn] PlatformException: ${code} ${e?.message}`);
        const msg =
          code === 'sign_in_failed' || code === '10' || code === 'DEVELOPER_ERROR'
            ? 'Google Sign-In setup error. Add debug SHA-1 in Firebase Console.'
            : (e?.message ?? 'Google sign-in failed');
        Fluttertoast.showToast({msg, gravity: 'TOP'});
      } else {
        debugPrint(`[GoogleSignIn] ${e}\n${e?.stack ?? ''}`);
        Fluttertoast.showToast({
          msg: 'Unable to sign in with Google. Please try again.',
          gravity: 'TOP',
        });
      }
    } finally {
      if (mounted() && h.googleSignInLoading) {
        setState(() => {
          h.googleSignInLoading = false;
        });
      }
    }
  }

  function beginOtpDestinationEdit(kind: 'mobile' | 'email'): void {
    const draft =
      kind === 'mobile'
        ? resolveMobileDigitsForOtpUi(formNotifier.formData)
        : resolveEmailForOtpUi(formNotifier.formData);
    setState(() => {
      h.otpEditDestination = kind;
      h.otpEditDraft = draft;
    });
  }

  function cancelOtpDestinationEdit(): void {
    setState(() => {
      h.otpEditDestination = null;
      h.otpEditDraft = '';
    });
  }

  async function submitOtpDestinationEdit(): Promise<void> {
    const kind = h.otpEditDestination;
    if (kind == null || h.submitLoading || h.resendOtpLoading) return;
    Keyboard.dismiss();

    if (kind === 'mobile') {
      const digits = h.otpEditDraft.replace(/\D/g, '').slice(-10);
      if (digits.length !== 10 || !/^[6-9]/.test(digits)) {
        Fluttertoast.showToast({msg: 'Enter a valid 10-digit mobile number', gravity: 'TOP'});
        return;
      }
      h.persistedMobileDigitsForOtp = digits;
      formNotifier.handleChange('mobile_number', digits, {validationType: 'mobile'});
      formNotifier.handleChange('phone', digits, {validationType: 'mobile'});
      formNotifier.handleChange('mobile', digits, {validationType: 'mobile'});
      formNotifier.handleChange('change_mobile', digits, {validationType: 'mobile'});
      for (const k of Object.keys(formNotifier.formData)) {
        const lk = k.toLowerCase();
        if (lk.includes('otp') && !lk.includes('expiry')) {
          formNotifier.handleChange(k, '', {type: 'otp'});
        }
      }
      setState(() => {
        h.otpEditDestination = null;
        h.otpEditDraft = '';
        h.resendOtpLoading = true;
      });
      try {
        const result = await sendMobileOtpAfterNumberChange(digits);
        if (!result.ok) {
          Fluttertoast.showToast({
            msg: result.message || 'Failed to send OTP. Please try again.',
            gravity: 'TOP',
          });
          beginOtpDestinationEdit('mobile');
          setState(() => {
            h.otpEditDraft = digits;
          });
          return;
        }
        if (mounted()) {
          setState(() => {
            h.otpResendTimerEpoch++;
          });
          Fluttertoast.showToast({msg: 'OTP sent successfully', gravity: 'TOP'});
        }
      } finally {
        if (mounted()) {
          setState(() => {
            h.resendOtpLoading = false;
          });
        }
      }
      return;
    }

    const email = h.otpEditDraft.trim();
    if (!email.includes('@') || email.length < 5) {
      Fluttertoast.showToast({msg: 'Enter a valid email address', gravity: 'TOP'});
      return;
    }
    h.persistedEmailForOtp = email;
    formNotifier.handleChange('email', email, {type: 'text'});
    formNotifier.handleChange('email_id', email, {type: 'text'});
    formNotifier.handleChange('change_email', email, {type: 'text'});
    for (const k of Object.keys(formNotifier.formData)) {
      const lk = k.toLowerCase();
      if (lk.includes('otp') && !lk.includes('expiry')) {
        formNotifier.handleChange(k, '', {type: 'otp'});
      }
    }
    setState(() => {
      h.otpEditDestination = null;
      h.otpEditDraft = '';
    });
    await resendEmailOtpAfterEdit(email);
  }

  function buildOtpDestinationEditCard(kind: 'mobile' | 'email'): React.ReactElement {
    const isMobile = kind === 'mobile';
    const label = isMobile ? 'Mobile number' : 'Email address';
    const hint = isMobile ? 'Enter 10-digit mobile number' : 'Enter email address';
    const busy = h.submitLoading || h.resendOtpLoading;
    return (
      <View style={{alignSelf: 'stretch'}}>
        <Text style={{fontSize: 15, fontWeight: '700', color: KycTheme.textPrimary, marginBottom: 8}}>
          {label}
        </Text>
        <TextInput
          value={h.otpEditDraft}
          onChangeText={t => {
            setState(() => {
              h.otpEditDraft = isMobile ? t.replace(/\D/g, '').slice(0, 10) : t;
            });
          }}
          placeholder={hint}
          placeholderTextColor={KycTheme.input.hintColor}
          keyboardType={isMobile ? 'number-pad' : 'email-address'}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
          maxLength={isMobile ? 10 : undefined}
          style={{
            borderRadius: KycTheme.input.borderRadius,
            backgroundColor: KycTheme.input.fill,
            paddingHorizontal: KycTheme.input.paddingHorizontal,
            paddingVertical: KycTheme.input.paddingVertical,
            minHeight: KycTheme.input.minHeight,
            fontSize: 16,
            color: KycTheme.textPrimary,
          }}
        />
      </View>
    );
  }

  function buildOtpDestinationEditStickyActions(): React.ReactElement {
    const busy = h.submitLoading || h.resendOtpLoading;
    return (
      <View style={{alignItems: 'stretch'}}>
        <ElevatedButton
          fullWidth
          minHeight={54}
          paddingVertical={16}
          borderRadius={12}
          label="Send OTP"
          loading={busy}
          loadingLabel="Sending..."
          onPress={busy ? null : () => void submitOtpDestinationEdit()}
        />
        <View style={{height: 4}} />
        <TextButton
          label="Cancel"
          foregroundColor={KycTheme.textSecondary}
          onPress={busy ? null : () => cancelOtpDestinationEdit()}
          style={{alignSelf: 'center', paddingVertical: 8}}
        />
      </View>
    );
  }

  /**
   * Edit from OTP screen — same as web `editable_field(fieldname)`:
   * GET `/review_edit_page/{company}/{workflow}/{field}` then refresh via get-context.
   * STOCKART often stays on OTP after success — keep local edit mode so Change always works.
   */
  async function requestReviewEditAndRefreshContext(fieldCandidates: string | string[]): Promise<void> {
    const s = store;
    if (!mounted()) return;
    const fields = (Array.isArray(fieldCandidates) ? fieldCandidates : [fieldCandidates])
      .map(f => f.trim())
      .filter(f => f.length > 0);
    if (fields.length === 0) return;

    const wantsMobile = fields.some(f => {
      const n = f.toLowerCase();
      return n.includes('mobile') || n === 'phone' || n === 'phone_number';
    });
    const wantsEmail = fields.some(f => f.toLowerCase().includes('email'));
    const editKind: 'mobile' | 'email' | null = wantsMobile ? 'mobile' : wantsEmail ? 'email' : null;

    // Show edit UI immediately — don't wait for API (STOCKART often doesn't leave OTP).
    // Skip full-page submitLoading so the user can type while review_edit runs in background.
    if (editKind != null) {
      beginOtpDestinationEdit(editKind);
    } else {
      setState(() => {
        captureHeaderPositionForSubmit(s);
        h.submitLoading = true;
      });
    }
    try {
      let lastMsg = 'Could not open edit for this step';
      let ok = false;
      for (const currentField of fields) {
        debugPrint(
          `[HomePage] review_edit_page: ${currentField} (${widget.company}/${widget.workflowName})`,
        );
        let res = await KycAPI.reviewEditPage(widget.company, widget.workflowName, currentField);
        let body: AnyMap | null;
        try {
          body = decodeJsonMapOrNull(res.body);
        } catch (_) {
          body = null;
        }
        let success =
          body?.success === true || (body?.success != null && toStr(body.success) === 'true');

        // Legacy API route fallback (Flutter used `/api_review_edit_page/...`).
        if (!success || res.statusCode < 200 || res.statusCode >= 300) {
          const legacy = await KycAPI.reviewEditPageApi(
            widget.company,
            widget.workflowName,
            currentField,
          );
          try {
            body = decodeJsonMapOrNull(legacy.body);
          } catch (_) {
            body = null;
          }
          success =
            body?.success === true || (body?.success != null && toStr(body.success) === 'true');
          res = legacy;
        }

        if (res.statusCode >= 200 && res.statusCode < 300 && success) {
          ok = true;
          break;
        }
        lastMsg =
          (body?.msg != null ? toStr(body.msg) : null) ??
          (body?.message != null ? toStr(body.message) : null) ??
          lastMsg;
        debugPrint(
          `[HomePage] review_edit_page failed for ${currentField}: ${res.statusCode} ${lastMsg}`,
        );
      }

      if (!ok) {
        // Local edit UI already open — toast but don't block changing number/email.
        debugPrint(`[HomePage] review_edit_page soft-fail (keeping local edit): ${lastMsg}`);
        return;
      }

      debugPrint('[HomePage] review_edit_page OK — fetching get-context');
      // Clear OTP boxes so edit form isn't blocked by stale OTP value.
      for (const k of Object.keys(formNotifier.formData)) {
        const lk = k.toLowerCase();
        if (lk.includes('otp') && !lk.includes('expiry')) {
          formNotifier.handleChange(k, '', {type: 'otp'});
        }
      }
      // Change edit: silent get-context — keep edit form on screen (no full-screen loader).
      await s.fetchWorkflowFieldsWithAuth(widget.company, widget.workflowName, '', {
        silent: editKind != null,
      });
      if (!mounted()) return;
      if (s.errorWithAuth != null) {
        Fluttertoast.showToast({msg: s.errorWithAuth, gravity: 'TOP'});
        return;
      }
      if (mounted()) {
        await delay(editKind != null ? 0 : 200);
        h.activeFieldsSyncKey = null;
        await applyFreshStepAfterSuccessfulSubmit(s);
        // Keep typed mobile/email visible on the edit step.
        applyPersistedMobileToForm();
        if ((h.persistedEmailForOtp ?? '').includes('@')) {
          const email = h.persistedEmailForOtp!;
          formNotifier.handleChange('email', email, {type: 'text'});
          formNotifier.handleChange('email_id', email, {type: 'text'});
          formNotifier.handleChange('change_email', email, {type: 'text'});
        }
        await checkAndHandleRedirect(s);
        if (!mounted()) return;

        const ctx =
          isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
        const pos = (toStrOrNull(ctx?.position) ?? '').toLowerCase();
        const stillOnMobileOtp = pos === 'mobile_otp' || pos.startsWith('mobile_otp');
        const stillOnEmailOtp = pos === 'email_otp' || pos.startsWith('email_otp');
        // Backend left OTP → real mobile/email step; drop local overlay.
        if (editKind === 'mobile' && !stillOnMobileOtp) {
          h.otpEditDestination = null;
          h.otpEditDraft = '';
        } else if (editKind === 'email' && !stillOnEmailOtp) {
          h.otpEditDestination = null;
          h.otpEditDraft = '';
        } else if (editKind != null && h.otpEditDestination == null) {
          // get-context stayed on OTP — restore local edit if something cleared it.
          beginOtpDestinationEdit(editKind);
        }

        // Avoid goTo while Change edit is open — same-route setParams still re-renders
        // hard and feels like a screen reload.
        if (editKind == null) {
          const response = s.fieldsWithAuth;
          if (!isMap(response) || response.redirect !== true) {
            goTo(`/${widget.company}/${widget.workflowName}`);
          }
        }
        rerender();
      }
    } catch (e: any) {
      debugPrint(`[HomePage] review_edit_page error: ${e}\n${e?.stack ?? ''}`);
      // Keep local edit UI — STOCKART often needs client-side Change even if API errors.
      if (editKind != null && h.otpEditDestination == null) {
        beginOtpDestinationEdit(editKind);
      } else if (editKind == null) {
        Fluttertoast.showToast({msg: 'Something went wrong. Please try again.', gravity: 'TOP'});
      }
    } finally {
      if (mounted() && editKind == null) {
        setState(() => {
          h.submitLoading = false;
        });
      }
    }
  }

  /** Nominee opt-out OTP (page 16 / otp_nom) — use standard form, not mobile SMS verify card. */
  function isNomineeOptOutOtpStep(opts: {fields: any[]; otpField: AnyMap | null}): boolean {
    const {fields, otpField} = opts;
    if (otpField != null) {
      const n = (toStrOrNull(otpField.name) ?? '').toLowerCase();
      const dn = (toStrOrNull(otpField.displayName) ?? '').toLowerCase();
      if (n.includes('nom') || n === 'otp_nom') return true;
      if (dn.includes('nominee') && dn.includes('otp')) return true;
    }
    for (const f of fields) {
      if (!isMap(f)) continue;
      if (isMap(f.otpExpiry)) {
        const ref = (toStrOrNull(f.otpExpiry.otpField) ?? '').toLowerCase();
        if (ref.includes('nom')) return true;
      }
      const dn = (toStrOrNull(f.displayName) ?? '').toLowerCase();
      if (dn.includes('nominee') && dn.includes('opt') && dn.includes('otp')) {
        return true;
      }
    }
    return false;
  }

  function isOtpFormField(f: AnyMap): boolean {
    const t = (toStrOrNull(f.type) ?? '').toLowerCase();
    const n = (toStrOrNull(f.name) ?? '').toLowerCase();
    const v = (toStrOrNull(f.validation) ?? '').toLowerCase();
    if (t === 'otp' || v === 'otp') return true;
    if (n === 'otp' || n === 'otp_code') return true;
    if (n.includes('otp')) return true;
    return false;
  }

  /** Picks the OTP input for this page when multiple OTP fields exist (e.g. mobile_otp vs mobile_otp_nom). */
  function pickOtpFieldForContext(fields: any[], position: string | null | undefined, pageId: string | null | undefined): AnyMap | null {
    const candidates: AnyMap[] = fields.filter(f => isMap(f)).filter(f => isOtpFormField(f)) as AnyMap[];
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0];

    for (const f of fields) {
      if (!isMap(f) || !isMap(f.otpExpiry)) continue;
      const ref = toStrOrNull(f.otpExpiry.otpField);
      if (ref == null || ref.length === 0) continue;
      const match = candidates.filter(c => toStrOrNull(c.name) === ref);
      if (match.length > 0) return match[0];
    }

    const pageNum = intTryParse(pageId ?? '');
    const nomineeCandidates = candidates.filter(c => (toStrOrNull(c.name) ?? '').toLowerCase().includes('nom'));
    // Later workflow pages (e.g. id 16) reuse position mobile_otp for nominee OTP.
    if (nomineeCandidates.length > 0 && pageNum != null && pageNum >= 10) {
      return nomineeCandidates[0];
    }

    const primaryCandidates = candidates.filter(c => !(toStrOrNull(c.name) ?? '').toLowerCase().includes('nom'));
    return primaryCandidates.length > 0 ? primaryCandidates[0] : candidates[0];
  }

  function resolveOtpExpiryConfig(fields: any[], otpField: AnyMap | null | undefined): AnyMap | null {
    if (otpField == null) return null;
    const name = toStrOrNull(otpField.name);
    const direct = otpField.otpExpiry;
    if (isMap(direct)) return {...direct};
    if (name != null) {
      for (const f of fields) {
        if (!isMap(f) || !isMap(f.otpExpiry)) continue;
        const exp: AnyMap = {...f.otpExpiry};
        if (toStrOrNull(exp.otpField) === name) return exp;
      }
    }
    return null;
  }


  /** OTP verify card: separate UI for email_otp vs mobile_otp (Figma) */
  async function resendOtpByPosition(opts: {
    store: AppStore;
    positionSegment: string;
    payload: AnyMap;
    failureMessage: string;
    /** When true, caller handles failure UI (e.g. get-user fallback). */
    silentFail?: boolean;
  }): Promise<{ok: boolean; statusCode: number; body: string}> {
    // Flutter parity: POST /api/resend-otp/{position}{page.id} (e.g. mobile_otp2)
    debugPrint(
      `[HomePage] Resend OTP via /api/resend-otp/${opts.positionSegment} payload=${JSON.stringify(opts.payload)}`,
    );
    const res = await KycAPI.resendOtpWeb(
      widget.company,
      widget.workflowName,
      opts.positionSegment,
      opts.payload,
    );
    debugPrint(`[HomePage] Resend OTP response status=${res.statusCode}`);
    if (res.statusCode < 200 || res.statusCode >= 300) {
      if (!opts.silentFail) {
        Fluttertoast.showToast({
          msg: errorMessageFromResponse(res.statusCode, res.body),
          gravity: 'TOP',
        });
      }
      return {ok: false, statusCode: res.statusCode, body: res.body};
    }
    let ok = true;
    try {
      const parsed = decodeJsonMapOrNull(res.body);
      if (parsed != null && parsed.success === false) ok = false;
    } catch (_) {
      // non-JSON success body still counts as transport OK
    }
    if (!ok) {
      if (!opts.silentFail) {
        Fluttertoast.showToast({
          msg: errorMessageFromResponse(res.statusCode, res.body),
          gravity: 'TOP',
        });
      }
      return {ok: false, statusCode: res.statusCode, body: res.body};
    }
    if (mounted()) {
      setState(() => {
        h.otpResendTimerEpoch++;
      });
      Fluttertoast.showToast({
        msg: 'OTP sent successfully',
        gravity: 'TOP',
      });
    }
    return {ok: true, statusCode: res.statusCode, body: res.body};
  }

  function apiBodyMessage(body: AnyMap | null, fallback: string): string {
    if (body == null) return fallback;
    const msg = toStr(body.msg ?? body.message ?? '').trim();
    return msg.length > 0 ? msg : fallback;
  }

  /**
   * After Change: keep the current OTP session and resend to the new number.
   * Flutter parity: `/api/resend-otp/{mobile_otp}{id}` then fallback `get-user` (not web kyc_post).
   */
  async function sendMobileOtpAfterNumberChange(
    digits: string,
  ): Promise<{ok: boolean; message?: string}> {
    const s = store;
    h.persistedMobileDigitsForOtp = digits;
    // Keep current OTP/edit UI on screen while APIs run (no full-screen reload).
    beginSubmitTransition(s);

    if (await StorageService.hasAccessToken()) {
      const ctx = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
      const resendPositionSegment = getResendOtpPositionSegment(ctx, 'mobile_otp');
      debugPrint(`[HomePage] Change mobile — /api/resend-otp/${resendPositionSegment}`);
      const result = await resendOtpByPosition({
        store: s,
        positionSegment: resendPositionSegment,
        payload: {},
        failureMessage: 'Failed to send OTP',
        silentFail: true,
      });
      if (result.ok) {
        clearSubmitFreeze();
        return {ok: true};
      }
      let resendBody: AnyMap | null = null;
      try {
        resendBody = decodeJsonMapOrNull(result.body);
      } catch (_) {
        resendBody = null;
      }
      const resendMsg = apiBodyMessage(resendBody, '');
      if (
        resendMsg.toLowerCase().includes('limit') ||
        resendMsg.toLowerCase().includes('try after') ||
        resendMsg.toLowerCase().includes('too many')
      ) {
        clearSubmitFreeze();
        return {ok: false, message: resendMsg};
      }
    }

    debugPrint('[HomePage] Change mobile — falling back to get-user (Flutter Send OTP)');
    const recovered = await resendMobileOtpViaGetUser();
    if (recovered.ok) return {ok: true};
    clearSubmitFreeze();
    return {
      ok: false,
      message: recovered.message || 'Failed to send OTP. Please try again.',
    };
  }

  /**
   * Flutter Send OTP recovery: clear stale session then `POST /api/get-user` with mobile.
   * Do not use web `kyc_post` — Meon-KYC-BP never does for OTP.
   */
  async function resendMobileOtpViaGetUser(): Promise<{ok: boolean; message?: string}> {
    const digits = resolveMobileDigitsForOtpUi(formNotifier.formData);
    if (digits.length !== 10) {
      return {ok: false, message: 'Please use Change to enter a valid mobile number'};
    }
    debugPrint(`[HomePage] Resend via get-user (Flutter) mobile=${digits}`);
    h.persistedMobileDigitsForOtp = digits;
    clearAuthenticatedStepCache();
    store.clearAuthError();
    h.isAuthenticated = false;

    await KycAPI.clearJourneySession(widget.company, widget.workflowName);
    await StorageService.clearAuthTokens();

    const headers = {'Content-Type': 'application/json'};
    let res = await KycAPI.submitKyc(
      widget.company,
      widget.workflowName,
      {mobile_number: digits},
      headers,
    );
    debugPrint(
      `[HomePage] get-user resend status=${res.statusCode} body=${res.body.substring(0, 240)}`,
    );
    const bodyLower = res.body.toLowerCase();
    const needsFresh =
      res.statusCode === 401 ||
      res.statusCode === 404 ||
      bodyLower.includes('user not found') ||
      bodyLower.includes('invalid token') ||
      bodyLower.includes('unauthorized');
    if (needsFresh) {
      await StorageService.clearAuthTokens();
      res = await KycAPI.submitKyc(
        widget.company,
        widget.workflowName,
        {mobile_number: digits},
        headers,
      );
      debugPrint(
        `[HomePage] get-user resend retry status=${res.statusCode} body=${res.body.substring(0, 240)}`,
      );
    }

    let body: AnyMap | null = null;
    try {
      body = decodeJsonMapOrNull(res.body);
    } catch (_) {
      body = null;
    }
    if (!(res.statusCode >= 200 && res.statusCode < 300 && body?.success === true)) {
      return {
        ok: false,
        message: apiBodyMessage(body, errorMessageFromResponse(res.statusCode, res.body)),
      };
    }
    await handleSubmitResponse(res, store);
    return {ok: true};
  }

  function getResendOtpPositionSegment(ctx: AnyMap | null | undefined, fallbackPosition: string): string {
    const position = (toStrOrNull(ctx?.position)?.toLowerCase() ?? '').trim();
    const pageId = (toStrOrNull(ctx?.page?.id) ?? '').trim();
    const effectivePosition = position.length > 0 ? position : fallbackPosition;
    if (pageId.length === 0) return effectivePosition;
    return `${effectivePosition}${pageId}`;
  }

  async function resendMobileOtp(): Promise<void> {
    const s = store;
    Keyboard.dismiss();
    if (!mounted()) return;
    setState(() => {
      h.resendOtpLoading = true;
    });
    try {
      // Flutter Meon-KYC-BP: POST /api/resend-otp/{mobile_otp}{id} body {}
      const ctx = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
      const resendPositionSegment = getResendOtpPositionSegment(ctx, 'mobile_otp');
      const result = await resendOtpByPosition({
        store: s,
        positionSegment: resendPositionSegment,
        payload: {},
        failureMessage: 'Failed to resend OTP',
        silentFail: true,
      });
      if (result.ok) return;

      debugPrint(`[HomePage] Resend failed (${result.statusCode}) — recovering via get-user`);
      Fluttertoast.showToast({msg: 'Refreshing OTP…', gravity: 'TOP'});
      const recovered = await resendMobileOtpViaGetUser();
      if (!recovered.ok) {
        Fluttertoast.showToast({
          msg:
            recovered.message ||
            errorMessageFromResponse(result.statusCode, result.body),
          gravity: 'TOP',
        });
      }
    } catch (e) {
      debugPrint(`[HomePage] Resend OTP exception: ${e}`);
      Fluttertoast.showToast({msg: 'Failed to resend OTP', gravity: 'TOP'});
    } finally {
      if (mounted()) {
        setState(() => {
          h.resendOtpLoading = false;
        });
      }
    }
  }

  async function resendEmailOtpAfterEdit(email: string): Promise<void> {
    const s = store;
    const trimmed = email.trim();
    h.persistedEmailForOtp = trimmed;
    Keyboard.dismiss();
    if (!mounted()) return;
    setState(() => {
      h.resendOtpLoading = true;
    });
    try {
      const ctx = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
      const resendPositionSegment = getResendOtpPositionSegment(ctx, 'email_otp');
      const payload: AnyMap = {email: trimmed};
      await resendOtpByPosition({
        store: s,
        positionSegment: resendPositionSegment,
        payload,
        failureMessage: 'Failed to refresh OTP step',
        silentFail: false,
      });
      if (mounted()) {
        applyPersistedEmailToForm();
      }
    } catch (_) {
      Fluttertoast.showToast({msg: 'Failed to resend email OTP', gravity: 'TOP'});
    } finally {
      if (mounted()) {
        setState(() => {
          h.resendOtpLoading = false;
        });
      }
    }
  }

  // Web: Edit → editable_field('change_mobile'|'change_email') → GET /review_edit_page/... → reload.

  function buildOtpVerifyCard(otpField: AnyMap, activeFields: any): React.ReactElement {
    const otpName = toStrOrNull(otpField.name) ?? 'otp';
    const formData = formNotifier.formData;
    const s = store;
    const ctxNow = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
    const position = toStrOrNull(ctxNow?.position)?.toLowerCase() ?? '';
    const isEmailOtp = position === 'email_otp' || position.startsWith('email_otp');
    const isMobileOtp = position === 'mobile_otp' || position.startsWith('mobile_otp');

    // Change → local edit form when backend stays on OTP (STOCKART).
    if (h.otpEditDestination === 'mobile' && (isMobileOtp || !isEmailOtp)) {
      return buildOtpDestinationEditCard('mobile');
    }
    if (h.otpEditDestination === 'email' && (isEmailOtp || !isMobileOtp)) {
      return buildOtpDestinationEditCard('email');
    }

    // Figma: destination only inside "OTP sent to" card (+ Change link)
    let sentToText: string;
    let otpFieldLabel: string;
    let otpFieldHint: string;
    let onEdit: (() => void) | null;
    if (isEmailOtp) {
      const displayEmail = resolveEmailForOtpUi(formData);
      sentToText = displayEmail.length === 0 ? 'your email' : displayEmail;
      otpFieldLabel = 'Email OTP';
      otpFieldHint = 'code sent to your email';
      onEdit = () => {
        void requestReviewEditAndRefreshContext(['change_email', 'email', 'email_id', 'emailid']);
      };
    } else {
      const displayDigits = resolveMobileDigitsForOtpUi(formData);
      sentToText = `+91 ${displayDigits.length === 0 ? '' : displayDigits}`.trim();
      otpFieldLabel = 'Mobile OTP';
      otpFieldHint = 'code sent to your mobile number';
      // Always allow Change on mobile OTP (web Edit pencil / Change).
      onEdit = () => {
        void requestReviewEditAndRefreshContext(['change_mobile', 'mobile_number', 'mobile', 'phone']);
      };
      if (!isMobileOtp && !isEmailOtp) {
        // Nominee / other OTP: no phone/email edit.
        onEdit = null;
      }
    }

    const page = isMap(activeFields) ? activeFields : null;
    const fieldList = Array.isArray(activeFields)
      ? activeFields
      : Array.isArray(page?.fields)
        ? (page!.fields as any[])
        : [];
    const otpExpiry = resolveOtpExpiryConfig(fieldList, otpField);
    // get-context OTP field often omits otpLength; Meon puts it on the Send-OTP field
    // (e.g. email.otpLength=4, mobile_number.otpLength=6). Prefer cache from that step.
    let otpLength = resolveOtpLengthFromField(otpField, {
      page,
      workflowFields: isMap(s.fields) ? s.fields : null,
    });
    const cacheKeys = [
      position,
      toStrOrNull(page?.moduleName),
      toStrOrNull(page?.name),
      toStrOrNull(otpField.otpField),
      otpName,
    ]
      .map(k => (k ?? '').trim().toLowerCase())
      .filter(k => k.length > 0);
    for (const key of cacheKeys) {
      const cached = h.cachedOtpLengthByTarget[key];
      if (cached != null && cached >= 4 && cached <= 8) {
        otpLength = cached;
        break;
      }
    }
    // Email OTP workflows are typically 4-digit when API omits length entirely.
    if (
      otpLength === 6 &&
      isEmailOtp &&
      cacheKeys.every(k => h.cachedOtpLengthByTarget[k] == null) &&
      otpField.otpLength == null &&
      otpField.size == null
    ) {
      otpLength = 4;
    }
    debugPrint(
      `[HomePage] OTP field=${otpName} resolvedLength=${otpLength} raw=${JSON.stringify({
        size: otpField.size,
        length: otpField.length,
        maxLength: otpField.maxLength ?? otpField.maxlength,
        otpLength: otpField.otpLength,
        pageOtpLength: page?.otpLength,
        cached: cacheKeys.map(k => ({[k]: h.cachedOtpLengthByTarget[k] ?? null})),
        workflowOtpLength: isMap(s.fields)
          ? (Array.isArray(s.fields.fields) ? s.fields.fields : [])
              .filter((f: any) => isMap(f) && (f.otpLength != null || f.otp_length != null))
              .map((f: AnyMap) => ({name: f.name, otpLength: f.otpLength ?? f.otp_length, otpField: f.otpField}))
          : [],
        validation: otpField.validation,
        otpExpiry,
      })}`,
    );
    if (otpExpiry != null) {
      debugPrint(`[HomePage] OTP expiry config: ${JSON.stringify(otpExpiry)}`);
    }

    return (
      <View style={{alignItems: 'stretch'}}>
        <OtpVerifySection
          key={`otp-${position}-${otpLength}-${h.otpResendTimerEpoch}-${h.otpInputClearEpoch}`}
          sentToText={sentToText}
          otpFieldLabel={otpFieldLabel}
          otpFieldHint={`${otpLength}-digit ${otpFieldHint}`}
          onEdit={onEdit}
          onVerify={(otp: string) => {
            if (h.submitLoading) return;
            formNotifier.handleChange(otpName, otp);
            void handleCommonSubmit(false);
          }}
          onResendOtp={() => {
            debugPrint('[HomePage] Resend OTP clicked');
            formNotifier.handleChange(otpName, '');
            if (isMobileOtp) {
              void resendMobileOtp();
            } else {
              const email = resolveEmailForOtpUi({...formNotifier.formData});
              if (!email.includes('@')) {
                Fluttertoast.showToast({
                  msg: 'Please use Change to enter a valid email',
                  gravity: 'TOP',
                });
                return;
              }
              void resendEmailOtpAfterEdit(email);
            }
          }}
          otpExpiry={otpExpiry}
          verifyLoading={h.submitLoading}
          resendLoading={h.resendOtpLoading}
          useSixBoxes
          otpLength={otpLength}
          enableSmsAutofill={isMobileOtp}
          hideContinueButton
          onOtpProgress={({otp, canSubmit}) => {
            const prevCan = h.otpStickyCanSubmit;
            const prevVal = h.otpStickyValue;
            h.otpStickyValue = otp;
            h.otpStickyCanSubmit = canSubmit;
            // Re-render only when sticky CTA enablement / completed value changes.
            if (prevCan !== canSubmit || (canSubmit && prevVal !== otp)) {
              rerender();
            }
          }}
        />

        {/* Figma OTP screens: no Aadhaar note (shown on mobile entry step only). */}
      </View>
    );
  }


  // ---------- build() ----------

  /** Flutter `WidgetsBinding.addPostFrameCallback` queue – flushed after this render commits. */
  const postFrame: Array<() => void> = [];

  /** Flutter `Scaffold(backgroundColor, body: SafeArea(child))`. */
  function scaffold(bg: string, child: React.ReactNode, safeArea = true): React.ReactElement {
    return (
      <KeyboardAvoidingView style={{flex: 1, backgroundColor: bg}} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {safeArea ? <SafeAreaView style={{flex: 1}}>{child}</SafeAreaView> : child}
      </KeyboardAvoidingView>
    );
  }

  function renderScreen(): React.ReactElement {
    const s = store;
    const activeFields = activeFieldsForUi(s);
    const fieldList = (activeFields?.fields as any[] | null | undefined) ?? [];
    const conditionalFlow = activeFields?.conditionalFlow as any[] | null | undefined;
    const submitButton: AnyMap | null = isMap(activeFields?.submitButton) ? activeFields.submitButton : null;

    const isAuthenticated = h.isAuthenticated;
    postFrame.push(() => {
      if (!mounted()) return;
      if (h.submitLoading && h.submitFrozenPage != null) return;
      const ctxSync = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
      const syncKey = [toStrOrNull(ctxSync?.position) ?? '', toStrOrNull(ctxSync?.page?.id) ?? '', s.rpdReturn, fieldList.length].join(
        '|',
      );
      if (h.activeFieldsSyncKey === syncKey) return;
      h.activeFieldsSyncKey = syncKey;
      formNotifier.updateFields(fieldList, conditionalFlow, {fieldsWithAuth: s.fieldsWithAuth});
      // Must run in same callback *after* updateFields so API `value` is in formData first.
      applyApiDefaultValues(fieldList);
      runPersonalDetailsBpWealthPipeline(s, fieldList);
      applyRpdReturnFieldIfNeeded(s, fieldList);
      syncDigilockerAadharImage(s, fieldList, {
        position: toStrOrNull(ctxSync?.position),
        pageLabel: toStrOrNull(ctxSync?.page?.data?.label),
      });
      const pos = (toStrOrNull(ctxSync?.position) ?? '').toLowerCase();
      const label = (toStrOrNull(ctxSync?.page?.data?.label) ?? '').toLowerCase();
      if (pos === 'mobile' || label === 'mobile') {
        const pageId = toStrOrNull(ctxSync?.page?.id) ?? '';
        const termsKey = `mobile|${pageId}`;
        if (h.mobileTermsAutoSelectedStepKey !== termsKey || !h.termsAccepted) {
          h.mobileTermsAutoSelectedStepKey = termsKey;
          h.termsAccepted = true;
          h.showTermsError = false;
        }
        if (Platform.OS === 'android' && h.mobilePhoneHintStepKey !== termsKey) {
          h.mobilePhoneHintStepKey = termsKey;
          void maybeAutofillAndroidLoginMobile({openHintIfEmpty: true});
        }
      } else {
        h.mobileTermsAutoSelectedStepKey = null;
        h.mobilePhoneHintStepKey = null;
      }
      // Drop Change overlay once workflow leaves OTP (or when destination kind no longer matches).
      if (h.otpEditDestination === 'mobile' && !(pos === 'mobile_otp' || pos.startsWith('mobile_otp'))) {
        h.otpEditDestination = null;
        h.otpEditDraft = '';
      } else if (h.otpEditDestination === 'email' && !(pos === 'email_otp' || pos.startsWith('email_otp'))) {
        h.otpEditDestination = null;
        h.otpEditDraft = '';
      }
    });

    // --- Stepper UI (hidden temporarily) ---
    // Re-enable kShowKycStepper + stepperWidget when bringing the stepper back.
    const showStepper = kShowKycStepper;
    // Placeholder so existing showStepper branches compile while stepper is off.
    const stepperWidget = <View />;

    // Partial loader / retry while returning from WebView.
    // Checked before anything else so the old step's form UI is NEVER
    // rendered between WebView exit and both API calls completing.
    // Refresh and Logout buttons remain visible so the user always
    // has an escape hatch — only the content area shows the loader.
    if (s.isReturningFromWebView) {
      return scaffold(
        KycTheme.background,
        <View style={{flex: 1, alignItems: 'stretch'}}>
          {isAuthenticated
            ? buildAuthenticatedHeaderActions(s, {
                refreshBusyOverride: h.loadWorkflowActive,
                onRefreshOverride:
                  h.loadWorkflowActive || h.logoutLoading
                    ? null
                    : () => {
                        void refreshWorkflowFromHeader(s);
                      },
              })
            : null}
          {/* Stepper stays visible throughout (hidden — see showStepper above) */}
          {/* Content area: spinner or retry */}
          <View style={{flex: 1}}>
            {h.webViewReturnError != null ? buildWebViewReturnRetryContent(s) : buildWebViewReturnLoaderContent()}
          </View>
        </View>,
      );
    }

    // Subtle loader shown just before navigating to WebView.
    // Paired with the fade transition on the webview route to guarantee
    // smooth transition without flash of home-page UI.
    if (h.webViewTransitionActive) {
      return scaffold('#FFFFFF', <Loader minimal />, false);
    }

    if (h.ssoInProgress) {
      return scaffold(KycTheme.background, <Loader message="Signing you in..." />);
    }

    if (h.loadWorkflowActive) {
      return scaffold(KycTheme.background, <Loader message="Setting up your KYC journey..." />);
    }

    // Silent bridge step: never paint the continue form — loader + auto-submit only.
    const continueStep = submitValidationStep(s);
    if (isContinueKycStep(continueStep.position, continueStep.pageLabel) || h.autoSubmittingContinue) {
      scheduleContinueAutoSubmitIfNeeded(s);
      return scaffold(KycTheme.background, <Loader message="Preparing next step..." />);
    }

    if (responseIndicatesKycCompleted(s.fieldsWithAuth) || h.navigatingToKycCompleted) {
      postFrame.push(() => {
        if (!mounted()) return;
        void navigateToKycCompletedIfNeeded(s);
      });
      return scaffold(KycTheme.background, <Loader message="Loading your KYC status..." />);
    }

    // Handle loading states - full screen when no stepper, else loader below stepper
    if (s.loading && !h.ssoInProgress) {
      return scaffold(
        KycTheme.background,
        showStepper ? (
          <View style={{flex: 1}}>
            {stepperWidget}
            <View style={{flex: 1}}>
              <Loader message="Setting up your KYC journey..." minimal />
            </View>
          </View>
        ) : (
          <Loader message="Setting up your KYC journey..." />
        ),
      );
    }

    if (s.error != null) {
      return buildApiErrorScaffold({
        store: s,
        message: s.error,
        isAuthenticated,
        onRetry: () => {
          s.clearLoadErrors();
          void loadWorkflow({force: true});
        },
      });
    }

    // get-context refresh (not submit / resend / Change edit): full-screen loader.
    // Send OTP + Change keep the form visible (no reload flash).
    if (
      s.loadingWithAuth &&
      !h.submitLoading &&
      !h.resendOtpLoading &&
      h.otpEditDestination == null &&
      !h.ssoInProgress
    ) {
      return buildStepTransitionScaffold({
        showStepper,
        stepperWidget,
        message: 'Loading your next step...',
      });
    }

    // Show error if get-context API failed (502, server HTML, technical tokens, etc.)
    // PDF encrypted/closed: keep upload step visible (previous context still valid).
    // Skip while Send OTP / resend is in flight — a transient probe must not flash
    // the full-screen "Something went wrong" over the mobile form.
    if (s.errorWithAuth != null && !h.submitLoading && !h.resendOtpLoading) {
      if (s.hasPdfDocumentEncryptedContextError && isMap(s.fieldsWithAuth)) {
        postFrame.push(() => {
          if (!mounted()) return;
          if (!s.hasPdfDocumentEncryptedContextError) return;
          recoverFromPdfDocumentEncryptedError(s);
        });
      } else {
        return buildApiErrorScaffold({
          store: s,
          message: s.hasPdfDocumentEncryptedContextError ? kPdfDocumentEncryptedUserMessage : s.errorWithAuth,
          isAuthenticated,
          onRetry: async () => {
            // Capture before clearLoadErrors — status/body drive these flags.
            const pdfEncryptedStuck =
              s.hasPdfDocumentEncryptedContextError && !isMap(s.fieldsWithAuth);
            const invalidSession = s.invalidUserSession;
            s.clearLoadErrors();

            if (pdfEncryptedStuck) {
              // Stuck session after encrypted PDF with no step context —
              // reset auth so user can continue from a clean upload journey.
              await StorageService.clearAuthTokens();
              if (mounted()) await loadWorkflow({force: true});
              return;
            }
            if (invalidSession) {
              await recoverInvalidSessionViaSso(s, {force: true});
              if (mounted()) await loadWorkflow({force: true});
            } else {
              await loadWorkflow({force: true});
            }
          },
        });
      }
    }

    // Get page title from context.page.data.label or context.page.name, fallback to title/pageTitle
    const ctx: AnyMap | null = isMap(s.fieldsWithAuth) && isMap(s.fieldsWithAuth.context) ? s.fieldsWithAuth.context : null;
    const page: AnyMap | null = isMap(ctx?.page) ? ctx!.page : null;
    const pageData: AnyMap | null = isMap(page?.data) ? page!.data : null;
    const rawPageLabel = toStrOrNull(pageData?.label);
    const pageName = toStrOrNull(page?.name);
    const rawPosition = toStrOrNull(ctx?.position);
    const firstCredentialField = fieldList.find(field => {
      if (!isMap(field) || isOtpFormField(field)) return false;
      const fieldText = [field.name, field.label, field.displayName, field.placeholder]
        .map(value => toStrOrNull(value)?.toLowerCase() ?? '')
        .join(' ');
      return fieldText.includes('email') || fieldText.includes('mobile') || fieldText.includes('phone');
    });
    const firstCredentialText = isMap(firstCredentialField)
      ? [firstCredentialField.name, firstCredentialField.label, firstCredentialField.displayName, firstCredentialField.placeholder]
          .map(value => toStrOrNull(value)?.toLowerCase() ?? '')
          .join(' ')
      : '';
    const inferredCredentialStep = firstCredentialText.includes('email')
      ? 'email'
      : firstCredentialText.includes('mobile') || firstCredentialText.includes('phone')
        ? 'mobile'
        : null;

    let pageTitle: string | null = null;
    let pageSubtitle: string | null = null;

    if (ctx == null) {
      // Infer the first login step from its actual fields: some workflows begin
      // with email, others with mobile. Do not label every context-free form mobile.
      const onLoginForm = !isMidAuthenticatedJourney(s);
      if (onLoginForm) {
        const initialStep = inferredCredentialStep ?? 'mobile';
        const figma = figmaTitleForStep(initialStep, initialStep);
        pageTitle = figma?.title ?? (initialStep === 'email' ? 'Verify Your Email Address' : 'Verify Your Mobile Number');
        pageSubtitle = figma?.subtitle ?? (initialStep === 'email' ? 'Enter your email address' : 'Enter your mobile number');
      } else {
        pageTitle = h.cachedPageTitle;
      }
    } else {
      // Prefer Figma Mobile Individual titles for known steps.
      // Change-mobile / Change-email overlay: login-style copy (not OTP boxes title).
      if (h.otpEditDestination === 'mobile') {
        pageTitle = 'Change Mobile Number';
        pageSubtitle = 'Enter your mobile number';
      } else if (h.otpEditDestination === 'email') {
        pageTitle = 'Change Email Address';
        pageSubtitle = 'Enter your email address';
      } else {
        const rawStep = (rawPosition ?? '').toLowerCase().trim();
        const rawLabel = (rawPageLabel ?? '').toLowerCase().trim();
        const isCredentialStep =
          rawStep === 'mobile' || rawStep === 'email' || rawStep === 'emailid' || rawStep === 'email_id' ||
          rawLabel === 'mobile' || rawLabel === 'email';
        const figma = isCredentialStep && inferredCredentialStep != null
          ? figmaTitleForStep(inferredCredentialStep, inferredCredentialStep)
          : figmaTitleForStep(rawPosition, rawPageLabel);
        if (figma != null) {
          pageTitle = figma.title;
          pageSubtitle = figma.subtitle ?? null;
        } else {
          let pageLabel: string | null = rawPageLabel;
          if (rawPageLabel != null && rawPosition != null && rawPageLabel.toLowerCase().trim() === rawPosition.toLowerCase().trim()) {
            pageLabel = null;
          }
          pageTitle =
            pageLabel ??
            pageName ??
            (isMap(activeFields) ? toStrOrNull(activeFields.title ?? activeFields.pageTitle) : null);
          if (pageTitle != null) {
            const simple = pageTitle.trim();
            const isCodeStyle = /^[a-z0-9_]+$/.test(simple);
            if (isCodeStyle) {
              pageTitle = null;
            }
          }
        }
      }
      cacheAuthenticatedStepUi({
        store: s,
        ctx,
        pageTitle,
        activePage: activeFields,
      });
    }

    // Web parity titles for confirm steps.
    if (isPanKycStep(rawPosition, rawPageLabel) || KD.isDetailspanKycStep(rawPosition, rawPageLabel)) {
      pageTitle = 'Confirm PAN Details';
      pageSubtitle = null;
    } else if (isAddressConfirmStep(rawPosition, rawPageLabel)) {
      // Web tab `kradetails` / DigiLocker — "Confirm your address".
      pageTitle = 'Confirm your address';
      pageSubtitle = null;
    } else {
      // get-context redirect often returns empty position while cached page is still
      // the previous confirm step — only clear edit mode on a real next position.
      const hasRealPosition = rawPosition != null && rawPosition.length > 0;
      if (
        hasRealPosition &&
        !isPanKycStep(rawPosition, rawPageLabel) &&
        !KD.isDetailspanKycStep(rawPosition, rawPageLabel)
      ) {
        if (h.panConfirmEditMode) h.panConfirmEditMode = false;
      }
      if (hasRealPosition && !isAddressConfirmStep(rawPosition, rawPageLabel)) {
        if (h.digilockerConfirmEditMode) h.digilockerConfirmEditMode = false;
        if (h.addressConfirmEditMode) h.addressConfirmEditMode = false;
      }
    }

    const showDocumentsSection = false;

    const backButton =
      isAuthenticated && (submitButton?.backShowButton ?? false) ? (
        <IconButton
          disabled={h.backLoading}
          onPress={() => {
            // Navigator.of(context).maybePop()
            if (navigationRef.isReady() && navigationRef.canGoBack()) navigationRef.goBack();
          }}>
          {h.backLoading ? (
            <Spinner size={24} strokeWidth={2} color={KycTheme.primary} />
          ) : (
            <MaterialIcon name="arrow_back" size={24} color={KycTheme.textPrimary} />
          )}
        </IconButton>
      ) : undefined;

    // Fade key: step position + page id only. Change edit swaps in-place (no reload fade).
    // Frozen during submit so the outgoing screen stays put until the next step is ready.
    const uiCtx = contextForUi(s);
    const fadePosition =
      toStrOrNull(uiCtx?.position) ?? rawPosition ?? (isAuthenticated ? 'auth' : 'login');
    const fadePageId = toStrOrNull(uiCtx?.page?.id) ?? toStrOrNull(page?.id) ?? '';
    const contentFadeKey = `${fadePosition}|${fadePageId}`;

    // `showStepper` is a compile-time `false` in the Flutter app; only the non-stepper branch is reachable.
    // Figma: white chrome + logo badge; green footer only. Header owns top inset.
    return scaffold(
      KycTheme.white,
      <View style={{flex: 1, backgroundColor: KycTheme.white}}>
        <StatusBar barStyle="dark-content" />
        {(() => {
          const form = buildForm(fieldList, activeFields, submitButton, s, isAuthenticated);
          return (
            <KycLayout
              title={form.useCompletionLayout ? null : pageTitle}
              subtitle={form.useCompletionLayout ? null : pageSubtitle}
              stepperSteps={null}
              stepperIndex={null}
              skipScaffold
              contentKey={contentFadeKey}
              leading={form.useCompletionLayout ? undefined : backButton}
              trailing={isAuthenticated && !form.useCompletionLayout ? buildAuthenticatedHeaderActions(s) : undefined}
              showFooter={!form.useCompletionLayout}
              showDocumentsSection={showDocumentsSection}
              stickyFooter={form.stickyFooter}>
              {form.content}
            </KycLayout>
          );
        })()}
      </View>,
      false,
    );
  }

  // ---------- Dialogs (Flutter showDialog / showModalBottomSheet) ----------

  const DIALOG_BARRIER = 'rgba(0,0,0,0.54)';

  function renderOverlays(): React.ReactNode {
    const dialogBodyStyle = {fontSize: 14, color: KycTheme.textPrimary, lineHeight: 14 * 1.45};
    return (
      <>
        {/* FATCA: eKYC cannot proceed when tax residency outside India is Yes. */}
        <Modal
          visible={h.fatcaModalVisible}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => {
            h.fatcaModalVisible = false;
            rerender();
          }}>
          <View style={{flex: 1, backgroundColor: DIALOG_BARRIER, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28}}>
            <Pressable
              style={{position: 'absolute', top: 0, left: 0, right: 0, bottom: 0}}
              onPress={() => {
                h.fatcaModalVisible = false;
                rerender();
              }}
            />
            <View
              style={{
                alignSelf: 'stretch',
                maxWidth: 560,
                backgroundColor: '#FFFFFF',
                borderRadius: 12,
                paddingLeft: 24,
                paddingTop: 28,
                paddingRight: 24,
                paddingBottom: 20,
                alignItems: 'center',
              }}>
              <Text style={{textAlign: 'center', fontSize: 15, fontWeight: '500', color: KycTheme.textPrimary, lineHeight: 15 * 1.45}}>
                Since you have opted "Yes" for FATCA, you are not allowed to continue the process
              </Text>
              <View style={{height: 24}} />
              <Pressable
                onPress={() => {
                  h.fatcaModalVisible = false;
                  rerender();
                }}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 6,
                  backgroundColor: KycTheme.buttonEnabledPurple,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <MaterialIcon name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        </Modal>

        {/* DDPI / SEBI circular */}
        <Modal
          visible={h.ddpiModalVisible}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => {
            h.ddpiModalVisible = false;
            rerender();
          }}>
          <View style={{flex: 1, backgroundColor: DIALOG_BARRIER, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24}}>
            <Pressable
              style={{position: 'absolute', top: 0, left: 0, right: 0, bottom: 0}}
              onPress={() => {
                h.ddpiModalVisible = false;
                rerender();
              }}
            />
            <View
              style={{
                alignSelf: 'stretch',
                maxWidth: 560,
                backgroundColor: '#FFFFFF',
                borderRadius: 16,
                paddingLeft: 20,
                paddingTop: 24,
                paddingRight: 20,
                paddingBottom: 16,
                alignItems: 'stretch',
              }}>
              <ScrollView style={{maxHeight: windowHeight * 0.7, flexGrow: 0}}>
                <View style={{alignItems: 'flex-start'}}>
                  <Text style={{fontSize: 14, fontWeight: '700', color: KycTheme.textPrimary, lineHeight: 14 * 1.45}}>
                    As per SEBI circular No's: SEBI/HO/MIRSD/DoP/CIR/2022/44 Dated April 04, 2022
                  </Text>
                  <View style={{height: 12}} />
                  <Text style={dialogBodyStyle}>
                    The use of DDPI (Demat Debit & Pledge Instruction) will be limited only for below four purposes to authorize BP
                    Equities Pvt. Ltd. to access your Demat account only to meet:
                  </Text>
                  <View style={{height: 12}} />
                  <Text style={dialogBodyStyle}>1. Pay-in obligations for settlement or deliveries of trades executed by you.</Text>
                  <View style={{height: 8}} />
                  <Text style={dialogBodyStyle}>2. To pledge/re-pledge securities to avail margin on trades.</Text>
                  <View style={{height: 8}} />
                  <Text style={dialogBodyStyle}>
                    3. Mutual Fund Transactions being executed on Stock Exchanges order entry platforms.
                  </Text>
                  <View style={{height: 8}} />
                  <Text style={dialogBodyStyle}>4. Tendering shares in open offers through Stock Exchanges platforms.</Text>
                  <View style={{height: 12}} />
                  <Text style={dialogBodyStyle}>
                    In case any changes are required to the above purposes, kindly proceed with the offline account opening process.
                  </Text>
                  <View style={{height: 12}} />
                  <Text style={dialogBodyStyle}>
                    <Text style={{fontWeight: '700'}}>Note: </Text>
                    <Text>One-time charge of ₹100/- (excluding GST) will be debited from your trading ledger account to enable DDPI</Text>
                  </Text>
                </View>
              </ScrollView>
              <View style={{height: 16}} />
              <View style={{alignItems: 'center'}}>
                <ElevatedButton
                  paddingHorizontal={40}
                  paddingVertical={12}
                  borderRadius={8}
                  label="OK"
                  labelStyle={{fontSize: 15, fontWeight: '600'}}
                  backgroundColor={KycTheme.buttonEnabledPurple}
                  onPress={() => {
                    h.ddpiModalVisible = false;
                    rerender();
                  }}
                />
              </View>
            </View>
          </View>
        </Modal>

        {/* Nominee opt-out declaration */}
        <OptOutDeclarationDialog
          visible={h.optOutDeclarationVisible}
          onClose={() => {
            h.optOutDeclarationVisible = false;
            rerender();
          }}
        />

        {/* Brokerage plan (segments step) — hidden while kShowViewBrokeragePlan is false */}
        {kShowViewBrokeragePlan ? (
          <BrokeragePlanDialog
            visible={h.brokeragePlanDialogVisible}
            onDismiss={() => {
              h.brokeragePlanDialogVisible = false;
              rerender();
            }}
            onDone={() => {
              // Only after user taps Done in the dialog
              formNotifier.handleChange('brokerage_plan', 'Brokerage Plan');
              setState(() => {
                h.segmentsBrokerageUserConfirmed = true;
              });
              Fluttertoast.showToast({msg: 'Brokerage plan applied', gravity: 'TOP'});
            }}
          />
        ) : null}

        {/* Penny drop save / retake */}
        <AlertDialogView
          visible={h.pennyDialog != null}
          title={h.pennyDialog?.title}
          backgroundColor="#FFFFFF"
          contentGap={20}
          actionsGap={8}
          barrierDismissible
          onRequestClose={() => h.pennyDialog?.resolve(null)}
          actions={
            <>
              <TextButton
                onPress={h.pennyDialog?.isVerifiedSuccess ? null : () => h.pennyDialog?.resolve('retake')}
                label="Modify"
              />
              <View style={{width: 8}} />
              <ElevatedButton
                borderRadius={20}
                paddingHorizontal={24}
                paddingVertical={10}
                labelStyle={{fontSize: 14, fontWeight: '500'}}
                label="Proceed"
                onPress={() => h.pennyDialog?.resolve('save')}
              />
            </>
          }>
          <ScrollView style={{maxHeight: windowHeight * 0.5}}>
            <Text style={{fontSize: 14, lineHeight: 21, color: KycTheme.textPrimary, textAlign: 'left'}}>
              {h.pennyDialog?.message ?? ''}
            </Text>
          </ScrollView>
        </AlertDialogView>

        {/* Terms & Conditions — premium 1FC popover (live.meon.co.in/onefc) */}
        <TermsConditionsPopover
          visible={h.termsModalVisible}
          anchorY={h.termsPopoverAnchorY}
          onClose={() => {
            h.termsModalVisible = false;
            h.termsPopoverAnchorY = null;
            rerender();
          }}
        />

        {/* BP Wealth tariff PDF preview (iOS) */}
        <BpWealthTariffPdfPreviewDialog
          visible={h.tariffPdfPreviewVisible}
          onClose={() => {
            h.tariffPdfPreviewVisible = false;
            rerender();
          }}
        />
      </>
    );
  }

  // ---------- Lifecycle ----------

  // initState / dispose
  useEffect(() => {
    h.mounted = true;
    // WidgetsBinding.instance.addPostFrameCallback
    const initTimer = setTimeout(() => {
      h.lastReconnectToken = connectivity.reconnectToken;
      connectivity.addListener(onInternetRestored);
      void loadWorkflow();
    }, 0);
    return () => {
      h.mounted = false;
      clearTimeout(initTimer);
      connectivity.removeListener(onInternetRestored);
      if (h.returnFlowWatchdogTimer != null) clearTimeout(h.returnFlowWatchdogTimer);
      if (h.returnFlowPollingTimer != null) clearInterval(h.returnFlowPollingTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // FutureBuilder<bool>(future: StorageService.hasAccessToken()) – re-queried on every rebuild.
  // Skip during Send OTP / resend — token may be written mid-request and must not flip chrome
  // to "authenticated" (that caused a full-screen reload flash).
  useEffect(() => {
    let cancelled = false;
    if (h.submitLoading || h.resendOtpLoading) return;
    void StorageService.hasAccessToken().then(v => {
      if (cancelled || !h.mounted) return;
      if (h.submitLoading || h.resendOtpLoading) return;
      if (h.isAuthenticated !== v) {
        h.isAuthenticated = v;
        rerender();
      }
    });
    return () => {
      cancelled = true;
    };
  });

  // Flush post-frame callbacks queued during this render.
  useEffect(() => {
    const cbs = postFrame.splice(0, postFrame.length);
    for (const cb of cbs) cb();
  });

  return (
    <View
      style={{flex: 1}}
      onTouchStart={(e: any) => {
        handleTapOutsideForDateInputs(e.nativeEvent.target);
      }}>
      {renderScreen()}
      {renderOverlays()}
    </View>
  );
}
