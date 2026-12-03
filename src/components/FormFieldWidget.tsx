import {stat, writeFile, CachesDirectoryPath} from '@dr.pogodin/react-native-fs';
import {viewDocument} from '@react-native-documents/viewer';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  NativeModules,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  findNodeHandle,
  useWindowDimensions,
} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {PdfPasswordCheckStatus, PdfPasswordService} from '../services/pdfPasswordService';
import {KycTheme, MaterialColors, withOpacity} from '../theme/kycTheme';
import {isPickedFile, PickedFile} from '../types/pickedFile';
import {kraDetailsContinueWithKraChoiceField} from '../utils/conditionalFlow';
import {AnyMap, intTryParse, toStr, toStrOrNull} from '../utils/dartHelpers';
import {debugPrint} from '../utils/debug';
import {pickAnyFile} from '../utils/filePicker';
import {
  applyDdMmYyyyKeyboardFormatters,
  kycDobPickerBoundsFromField,
  parseKycDateValue,
  parseKycDateValueAsDdMmYyyy,
  formatDdMmYyyyTyping,
} from '../utils/kycDateUtils';
import {renderSignaturePngBase64, SignaturePoint} from '../utils/signaturePng';
import {Fluttertoast} from '../utils/toast';
import {
  DatePickerDialog,
  DdMmYyyyDatePickerDialog,
  formatDdMmYyyy,
  formatMmDdYyyy,
  toIsoDate,
} from './DatePicker';
import {ElevatedButton, KycCheckbox, OutlinedButton, TextButton} from './MaterialButtons';
import {MaterialIcon, MaterialIconName} from './MaterialIcon';
import {resolveOtpLengthFromField} from '../utils/otpLength';
import {OtpInput} from './OtpInput';
import {PopupModal} from './PopupModal';

// BugFixes: date helpers + select value resolution + date picker use existing API value (dropoff).

const kFieldFontSize = 16;
const kFieldLineHeight = kFieldFontSize * 1.35;
const kSelectFieldHeight = 52.0;
/** Cap so extremely long paste does not blow the form. */
const kAutoGrowMaxLines = 6;
const kFieldVerticalPad = 28; // paddingVertical 14 + 14
/** Normal single-line field height. */
const kFieldMinHeight = 52;
const signatureCanvasHeight = 260;

/** Estimate wrapped line count from text length (fallback before measure). */
function estimateWrappedLineCount(text: string, charsPerLine: number): number {
  const cpl = Math.max(10, charsPerLine);
  const raw = text ?? '';
  if (raw.length === 0) return 1;
  let lines = 0;
  for (const part of raw.split('\n')) {
    lines += Math.max(1, Math.ceil(Math.max(part.length, 1) / cpl));
  }
  return Math.max(1, lines);
}

function heightForTextLength(
  text: string,
  charsPerLine: number,
  opts?: {minLines?: number; maxLines?: number},
): number {
  const minLines = opts?.minLines ?? 1;
  const maxLines = opts?.maxLines ?? kAutoGrowMaxLines;
  const lines = Math.min(maxLines, Math.max(minLines, estimateWrappedLineCount(text, charsPerLine)));
  return Math.max(kFieldMinHeight, lines * kFieldLineHeight + kFieldVerticalPad);
}

/**
 * Registry used to emulate Flutter's `TextFormField.onTapOutside` for DD/MM/YYYY inputs:
 * the page root calls [handleTapOutsideForDateInputs] on every touch start.
 */
interface DateInputHandle {
  isFocused: () => boolean;
  getTag: () => number | null;
  commit: () => void;
}
const dateInputRegistry = new Set<DateInputHandle>();

/** Call with `event.nativeEvent.target` of a root `onTouchStart`; commits focused DD/MM/YYYY inputs. */
export function handleTapOutsideForDateInputs(targetTag: number | null | undefined): void {
  dateInputRegistry.forEach(h => {
    if (h.isFocused() && h.getTag() !== targetTag) {
      h.commit();
    }
  });
}

/** Commit every pending (focused) DD/MM/YYYY text input to form data, e.g. right before submit. */
export function commitPendingDateInputs(): void {
  dateInputRegistry.forEach(h => {
    if (h.isFocused()) h.commit();
  });
}

export interface FormFieldWidgetProps {
  name: string;
  displayName: string;
  type: string;
  fileType?: any[] | null;
  size?: any;
  mandatory?: boolean;
  validation?: any;
  popupAfterSubmit?: any[] | null;
  value?: any;
  onChange: (name: string, value: any) => void;
  onBlur?: ((name: string) => void) | null;
  values?: any[] | null;
  visible?: boolean;
  errorField?: string | null;
  rows?: number | null;
  cols?: number | null;
  urlCompany?: string | null;
  workflowKey?: string | null;
  disable?: boolean;
  numericAccountNumber?: 'masked' | 'visible';
  /** When [validation] is `googleSignIn`, invoked instead of the empty stub. */
  onGoogleSignIn?: (() => Promise<void>) | null;
  googleSignInLoading?: boolean;
  /** Full field map from API - used for `date` minDateType/maxDateValue etc. */
  apiFieldMeta?: AnyMap | null;
  /** When true (PAN / detailspan / kradetails steps), date fields show **DD/MM/YYYY** instead of MM/dd/yyyy. */
  useDdMmYyyyDateDisplay?: boolean;
  /** Web Confirm PAN card: purple labels + underline inputs inside lavender shell. */
  appearance?: 'default' | 'panWeb';
  /** Fired when the text/number input gains focus (e.g. Android phone hint). */
  onFieldFocus?: (() => void) | null;
}

function lc(v: any): string {
  return (v == null ? '' : toStr(v)).toLowerCase();
}

/** Same as Dart: `digits.length > 10 ? digits.substring(0, 10) : digits` */
function mobileDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length > 10 ? digits.substring(0, 10) : digits;
}

function normalizeTradingExperienceInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length > 2 ? digits.substring(0, 2) : digits;
}

/** Bordered container — Figma uses light gray fill + soft border. */
function InputShell({
  focused,
  prefix,
  suffix,
  children,
  minHeight,
  alignItems = 'center',
  style,
  filled,
  underline,
}: {
  focused: boolean;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  children: React.ReactNode;
  minHeight?: number;
  alignItems?: 'center' | 'flex-start';
  style?: any;
  /** Figma mobile/login fields: gray fill */
  filled?: boolean;
  /** Web PAN card: transparent + bottom border only. */
  underline?: boolean;
}) {
  if (underline) {
    return (
      <View
        style={[
          {
            flexDirection: 'row',
            alignItems,
            backgroundColor: 'transparent',
            borderBottomWidth: focused ? 1.5 : 1,
            borderBottomColor: focused ? '#7C6FAF' : '#C9C2E0',
            minHeight: minHeight ?? 44,
            paddingBottom: 2,
          },
          style,
        ]}>
        {prefix}
        {children}
        {suffix}
      </View>
    );
  }
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems,
          backgroundColor: filled ? KycTheme.input.fill : KycTheme.surface,
          borderRadius: KycTheme.input.borderRadius,
          borderWidth: focused ? KycTheme.input.focusedBorderWidth : 1,
          borderColor: focused ? KycTheme.input.focusedBorderColor : KycTheme.input.borderColor,
          minHeight: minHeight ?? KycTheme.input.minHeight,
        },
        style,
      ]}>
      {prefix}
      {children}
      {suffix}
    </View>
  );
}

function PrefixIcon({name}: {name: MaterialIconName}) {
  return (
    <View style={{width: 48, height: 48, alignItems: 'center', justifyContent: 'center'}}>
      <MaterialIcon name={name} color={KycTheme.textSecondary} />
    </View>
  );
}

function Label({
  text,
  mandatory,
  color,
}: {
  text: string;
  mandatory: boolean;
  color?: string;
}) {
  // Groww layout: sentence-case muted labels (1FC colors)
  const label = text.trim();
  if (label.length === 0) return null;
  return (
    <View style={{paddingBottom: 6}}>
      <Text
        style={{
          fontSize: 13,
          fontWeight: '500',
          color: color ?? KycTheme.textSecondary,
          lineHeight: 18,
        }}>
        {label}
        {mandatory ? <Text style={{color: MaterialColors.redShade700, fontWeight: '700'}}>{' *'}</Text> : null}
      </Text>
    </View>
  );
}

const fieldTextStyle = {
  fontSize: kFieldFontSize,
  color: KycTheme.textPrimary,
  lineHeight: kFieldLineHeight,
};

interface SelectEntry {
  key: string;
  value: string;
}

/** API may send plain strings or `{label, value}` maps. Dropdown values must be unique. */
function normalizedSelectEntries(opts: any[]): SelectEntry[] {
  const seenLower = new Set<string>();
  const out: SelectEntry[] = [];
  for (const e of opts) {
    let value: string;
    let label: string;
    if (e != null && typeof e === 'object' && !Array.isArray(e)) {
      const m = e as AnyMap;
      const pick = (...vals: any[]) => {
        for (const v of vals) {
          if (v !== null && v !== undefined) return v;
        }
        return '';
      };
      label = toStr(pick(m.label, m.displayName, m.text, m.value, '')).trim();
      value = toStr(pick(m.value, m.label, label)).trim();
      if (value.length === 0 && label.length > 0) value = label;
      if (label.length === 0) label = value;
    } else {
      const s = toStr(e).trim();
      value = s;
      label = s;
    }
    if (value.length === 0) continue;
    const dedupeKey = value.toLowerCase();
    if (seenLower.has(dedupeKey)) continue;
    seenLower.add(dedupeKey);
    // MapEntry(value, label): key = value (stored), value = label (shown)
    out.push({key: value, value: label});
  }
  return out;
}

/** Match stored form / API value to exactly one option key (dropdown value). */
function resolveSelectValue(raw: string | null, entries: SelectEntry[]): string | null {
  if (raw == null || raw.trim().length === 0) return null;
  const t = raw.trim();
  for (const e of entries) {
    if (e.key === t || e.value === t) return e.key;
  }
  const tl = t.toLowerCase();
  for (const e of entries) {
    if (e.key.toLowerCase() === tl || e.value.toLowerCase() === tl) return e.key;
  }
  return null;
}

function isImagePath(path: string): boolean {
  const ext = path.split('.').pop()!.toLowerCase();
  return ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'gif' || ext === 'webp';
}

function isPdfPath(path: string, mimeType?: string): boolean {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('pdf')) return true;
  return path.split('.').pop()!.toLowerCase() === 'pdf';
}

function fileUri(path: string): string {
  return path.includes('://') ? path : `file://${path}`;
}

function mimeForPickedFile(file: PickedFile): string | undefined {
  if (file.mimeType != null && file.mimeType.length > 0) return file.mimeType;
  if (isPdfPath(file.path)) return 'application/pdf';
  if (isImagePath(file.path)) {
    const ext = file.path.split('.').pop()!.toLowerCase();
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'png') return 'image/png';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'webp') return 'image/webp';
  }
  return undefined;
}

function SelectedFilePreview({file}: {file: PickedFile}) {
  const [failed, setFailed] = useState(false);
  if (isImagePath(file.path)) {
    return (
      <View style={{borderRadius: 8, overflow: 'hidden', alignSelf: 'stretch', alignItems: 'center'}}>
        {failed ? (
          <MaterialIcon name="broken_image_outlined" size={48} color={MaterialColors.greyShade600} />
        ) : (
          <Image
            source={{uri: fileUri(file.path)}}
            style={{height: 180, width: '100%'}}
            resizeMode="contain"
            onError={() => setFailed(true)}
          />
        )}
      </View>
    );
  }
  return (
    <View style={{alignItems: 'center'}}>
      <MaterialIcon
        name={isPdfPath(file.path, file.mimeType) ? 'picture_as_pdf' : 'insert_drive_file'}
        size={48}
        color="#1E88E5"
      />
      <View style={{height: 8}} />
      <Text numberOfLines={1} ellipsizeMode="tail" style={{fontWeight: '500', color: KycTheme.textPrimary}}>
        {file.name || file.path.split('/').pop()}
      </Text>
    </View>
  );
}

function SignatureStrokes({points}: {points: SignaturePoint[]}) {
  // Build one path per consecutive run of non-null points.
  let d = '';
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    if (p1 != null && p2 != null) {
      d += `M${p1.x.toFixed(1)} ${p1.y.toFixed(1)}L${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
  }
  return (
    <Svg style={{position: 'absolute', left: 0, top: 0, right: 0, bottom: 0}} pointerEvents="none">
      <Path d={d} stroke="#000000" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

export function FormFieldWidget(props: FormFieldWidgetProps) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const {
    name,
    displayName,
    type,
    fileType,
    size,
    mandatory = false,
    validation,
    popupAfterSubmit,
    value,
    onChange,
    onBlur,
    values,
    visible = true,
    errorField,
    rows,
    urlCompany,
    workflowKey,
    disable = false,
    numericAccountNumber,
    onGoogleSignIn,
    googleSignInLoading = false,
    apiFieldMeta,
    useDdMmYyyyDateDisplay = false,
    appearance = 'default',
    onFieldFocus = null,
  } = props;

  // ---------------------------------------------------------------- field-kind getters
  const nameLc = name.toLowerCase();
  const displayLc = displayName.toLowerCase();
  const validationLc = lc(validation);
  const isPanWeb = appearance === 'panWeb';
  const panLabelColor = '#7C6FAF';

  const isMobileField =
    validationLc === 'mobile' ||
    nameLc === 'mobile' ||
    nameLc === 'mobile_number' ||
    nameLc === 'mobilenumber' ||
    nameLc === 'mobile_no' ||
    nameLc === 'phone' ||
    nameLc === 'phone_number' ||
    nameLc.includes('mobile') ||
    nameLc.includes('phone') ||
    displayLc.includes('mobile number') ||
    (displayLc.includes('mobile') && !displayLc.includes('otp'));
  const isPanField =
    validationLc === 'pan' || nameLc === 'pan_number' || nameLc === 'temp_pan_no' || nameLc === 'pan_no';
  const isTradingExperienceField = (() => {
    const n = nameLc.replace(/[\s_-]+/g, '');
    const d = displayLc.replace(/[\s_-]+/g, '');
    return (
      n.includes('tradingexperience') ||
      d.includes('tradingexperience') ||
      (displayLc.includes('trading') && displayLc.includes('experience')) ||
      n === 'experience' ||
      n === 'tradingexp'
    );
  })();
  const isNoSpecialCharacterField = validationLc.trim() === 'nospecialcharacter';
  const isDobLikeField =
    nameLc.includes('dob') ||
    nameLc.includes('date_of_birth') ||
    nameLc.includes('birth_date') ||
    displayLc.includes('date of birth') ||
    displayLc.includes('dob');
  const isDateLikeField =
    type === 'date' || nameLc.includes('date') || displayLc.includes('date') || validationLc === 'date' || validationLc === 'dob';
  const usesDdMmYyyyManualEntry = useDdMmYyyyDateDisplay && (type === 'date' ? true : isDobLikeField || isDateLikeField);
  const isSignatureField = nameLc.includes('signature') || displayLc.includes('signature');
  const isPanNameField =
    nameLc === 'name' || nameLc === 'full_name' || nameLc === 'pan_name' || displayLc === 'name';
  const panWebPlaceholder = (): string => {
    if (!isPanWeb) return displayName;
    if (isPanField) return 'PAN Number';
    if (isDobLikeField || usesDdMmYyyyManualEntry) return 'DD-MM-YYYY';
    if (isPanNameField) return 'Name';
    return displayName;
  };
  const panWebDisplayName = (): string => {
    if (!isPanWeb) return displayName;
    if (isPanField) return 'Permanent Account Number';
    if (isDobLikeField || usesDdMmYyyyManualEntry) return 'Date of Birth';
    if (isPanNameField) return 'Name';
    return displayName;
  };
  const fieldLabel = panWebDisplayName();
  const fieldPlaceholder = panWebPlaceholder();

  const formatDdMmYyyyDisplayIfNeeded = (raw: string): string => {
    if (!useDdMmYyyyDateDisplay || raw.trim().length === 0) return raw;
    if (!usesDdMmYyyyManualEntry) return raw;
    const d = parseKycDateValueAsDdMmYyyy(raw) ?? parseKycDateValue(raw);
    if (d == null) return formatDdMmYyyyTyping(raw);
    return formatDdMmYyyy(d);
  };

  /** Mirrors `_initializeControllers` (forSync=false) and `_syncControllersFromWidgetValue` (forSync=true). */
  const computeControllerText = (forSync: boolean): string | null => {
    const raw = toStrOrNull(value) ?? '';
    // DOB / date fields on PAN steps render the DD/MM/YYYY text box for many API `type`
    // values (text/date/default). Always format when that UI is active — otherwise
    // export-data fills formData but the TextInput stays blank (null → '').
    if (usesDdMmYyyyManualEntry) {
      return formatDdMmYyyyDisplayIfNeeded(raw);
    }
    if (type === 'text') {
      if (isMobileField) return mobileDigits(raw);
      if (isPanField) {
        const v = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
        return v.length > 10 ? v.substring(0, 10) : v;
      }
      if (isNoSpecialCharacterField) return raw.replace(/[^a-zA-Z\s'\-]/g, '');
      if (isTradingExperienceField) return normalizeTradingExperienceInput(raw);
      return raw;
    }
    if (type === 'number') {
      if (forSync && isMobileField) return mobileDigits(raw);
      if (isTradingExperienceField) return normalizeTradingExperienceInput(raw);
      return raw;
    }
    if (type === 'textarea' || type === 'password') return raw;
    if (type === 'date' && useDdMmYyyyDateDisplay) return formatDdMmYyyyDisplayIfNeeded(raw);
    // Still show a non-empty external value for unknown types (auto-fill safety net).
    if (raw.trim().length > 0) return raw;
    return null;
  };

  // ---------------------------------------------------------------- state
  const [text, setTextState] = useState<string>(() => computeControllerText(false) ?? '');
  const textRef = useRef(text);
  const setText = useCallback((t: string) => {
    textRef.current = t;
    setTextState(t);
  }, []);

  const [, setTick] = useState(0);
  const [focused, setFocused] = useState(false);
  const focusedRef = useRef(false);
  const inputRef = useRef<any>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [popup, setPopup] = useState<{popupData: AnyMap; fieldName: string} | null>(null);
  const [isPdfEncrypted, setIsPdfEncrypted] = useState(false);
  const [pdfPassword, setPdfPassword] = useState('');
  const [showPdfPassword, setShowPdfPassword] = useState(false);
  const [isVerifyingPdf, setIsVerifyingPdf] = useState(false);
  const [pdfVerificationError, setPdfVerificationError] = useState('');
  const [encryptedPdfFile, setEncryptedPdfFile] = useState<PickedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  /** Full-screen image preview for uploaded income proof / other file fields. */
  const [imagePreviewUri, setImagePreviewUri] = useState<string | null>(null);
  const [filePreviewOpening, setFilePreviewOpening] = useState(false);
  const [showInlineSignaturePad, setShowInlineSignaturePad] = useState(false);
  const [signaturePoints, setSignaturePoints] = useState<SignaturePoint[]>([]);
  const signaturePointsRef = useRef<SignaturePoint[]>([]);
  const [signatureSubmitting, setSignatureSubmitting] = useState(false);
  const [signaturePadError, setSignaturePadError] = useState<string | null>(null);
  const signatureDrawSize = useRef({width: 0, height: 0});
  const [selectOpen, setSelectOpen] = useState(false);
  const [datePicker, setDatePicker] = useState<{initial: Date; first: Date; last: Date} | null>(null);
  const [ddPicker, setDdPicker] = useState<{initial: Date; first: Date; last: Date} | null>(null);
  const {width: windowWidth} = useWindowDimensions();
  /** Approx chars that fit one line (page + field padding + icon). */
  const charsPerLine = Math.max(
    14,
    Math.floor((windowWidth - 32 - 32 - 48) / (kFieldFontSize * 0.55)),
  );
  /**
   * Actual TextInput content height. Prefer this over the length estimate so
   * the box matches real wrap (not too tall / not clipped).
   */
  const [measuredInputHeight, setMeasuredInputHeight] = useState(0);

  const setSignaturePointsBoth = (pts: SignaturePoint[]) => {
    signaturePointsRef.current = pts;
    setSignaturePoints(pts);
  };

  // didUpdateWidget: sync controllers whenever the coalesced value differs from what is shown.
  // External auto-fill (PAN export DOB): always apply when incoming value is non-empty and
  // the box is still blank — even if focus flags are stale after Keyboard.dismiss.
  useEffect(() => {
    const newText = computeControllerText(true);
    if (newText == null) return;
    const incoming = toStrOrNull(value)?.trim() ?? '';
    const boxEmpty = textRef.current.trim().length === 0;
    const externalFillIntoEmpty = incoming.length > 0 && boxEmpty;
    if (usesDdMmYyyyManualEntry && focusedRef.current && !externalFillIntoEmpty) return;
    if (textRef.current !== newText) {
      setText(newText);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, type, useDdMmYyyyDateDisplay, usesDdMmYyyyManualEntry]);

  // ---------------------------------------------------------------- DD/MM/YYYY manual entry
  const commitDdMmYyyyToFormData = useCallback(() => {
    const p = propsRef.current;
    const raw = textRef.current.trim();
    if (raw.length === 0) {
      p.onChange(p.name, '');
    } else {
      const d = parseKycDateValueAsDdMmYyyy(raw) ?? parseKycDateValue(raw);
      if (d != null) {
        p.onChange(p.name, toIsoDate(d));
        const display = formatDdMmYyyy(d);
        if (textRef.current !== display) {
          setText(display);
        }
      } else {
        p.onChange(p.name, raw);
      }
    }
    p.onBlur?.(p.name);
  }, [setText]);

  useEffect(() => {
    if (!usesDdMmYyyyManualEntry) return;
    const handle: DateInputHandle = {
      isFocused: () => focusedRef.current,
      getTag: () => (inputRef.current != null ? findNodeHandle(inputRef.current) ?? null : null),
      commit: () => {
        if (mountedRef.current) commitDdMmYyyyToFormData();
      },
    };
    dateInputRegistry.add(handle);
    return () => {
      dateInputRegistry.delete(handle);
    };
  }, [usesDdMmYyyyManualEntry, commitDdMmYyyyToFormData]);

  const onDdMmYyyyChanged = (v: string) => {
    const formatted = applyDdMmYyyyKeyboardFormatters(textRef.current, v);
    setText(formatted);
    // force a re-render so the native input is reset to the masked text even if unchanged
    setTick(t => t + 1);
  };

  const dateBounds = () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const bounds = apiFieldMeta != null ? kycDobPickerBoundsFromField(apiFieldMeta) : null;
    const first = bounds?.first ?? new Date(1900, 0, 1);
    const last = bounds?.last ?? today;
    return {first, last};
  };

  const clampInitial = (existing: Date | null, first: Date, last: Date): Date => {
    let initial = existing ?? last;
    if (initial.getTime() > last.getTime()) initial = last;
    if (initial.getTime() < first.getTime()) initial = first;
    return initial;
  };

  const openDdMmYyyyPicker = () => {
    const {first, last} = dateBounds();
    const existing = parseKycDateValueAsDdMmYyyy(value) ?? parseKycDateValue(value);
    setDdPicker({initial: clampInitial(existing, first, last), first, last});
  };

  const onDdMmYyyyPicked = (d: Date | null) => {
    setDdPicker(null);
    if (d == null || !mountedRef.current) return;
    const iso = toIsoDate(d);
    const display = formatDdMmYyyy(d);
    onChange(name, iso);
    setText(display);
    onBlur?.(name);
  };

  // ---------------------------------------------------------------- misc helpers
  const fieldIconName = (): MaterialIconName | null => {
    // Email fields
    if (nameLc.includes('email') || validationLc === 'email') return 'email_outlined';
    // Phone/Mobile fields
    if (nameLc.includes('phone') || nameLc.includes('mobile') || validationLc === 'mobile') return 'phone_outlined';
    // Date fields
    if (type.toLowerCase() === 'date') return 'calendar_today_outlined';
    // OTP fields
    if (type.toLowerCase() === 'otp' || nameLc.includes('otp') || validationLc === 'otp') return 'lock_outline';
    // Password fields
    if (type.toLowerCase() === 'password') return 'lock_outline';
    // Number fields - no prefix icon.
    if (type.toLowerCase() === 'number' || validationLc === 'number') return null;
    // File upload fields
    if (type.toLowerCase() === 'file') return 'upload_file_outlined';
    return null;
  };

  /** Label is shown above the field; long copy must not repeat inside the box. */
  const selectHasLongLabelAbove = () => displayName.trim().length > 48;
  const selectUsesPlaceholderInsideBox = () => {
    if (selectHasLongLabelAbove()) return true;
    return kraDetailsContinueWithKraChoiceField({name, displayName});
  };
  const selectClosedHint = () => (selectUsesPlaceholderInsideBox() ? '--Select--' : displayName);
  const selectMenuTextMaxLines = (t: string) => {
    const len = t.trim().length;
    if (len <= 48) return 1;
    if (len <= 96) return 2;
    if (len <= 144) return 3;
    return 4;
  };
  const selectMenuItemHeight = (t: string) => {
    const lines = selectMenuTextMaxLines(t);
    if (lines <= 1) return kSelectFieldHeight;
    return 26.0 * lines + 16.0;
  };

  const onInputFocus = () => {
    focusedRef.current = true;
    setFocused(true);
    try {
      onFieldFocus?.();
    } catch (_) {}
  };
  const onInputBlur = () => {
    focusedRef.current = false;
    setFocused(false);
    if (usesDdMmYyyyManualEntry) {
      commitDdMmYyyyToFormData();
      return;
    }
    // Notify parent (PAN export-data, IFSC lookup, field validation, etc.).
    propsRef.current.onBlur?.(propsRef.current.name);
  };

  const isCompleteIndianPan = (raw: string): boolean =>
    /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(raw.trim().toUpperCase());

  /** When PAN hits 10 valid chars, notify parent immediately (don't wait for keyboard Done). */
  const notifyPanCompleteIfNeeded = (filtered: string) => {
    if (!isPanField || !isCompleteIndianPan(filtered)) return;
    const p = propsRef.current;
    // Defer so formData from onChange is committed before HomePage blur/fetch handlers run.
    setTimeout(() => {
      if (!mountedRef.current) return;
      p.onBlur?.(p.name);
    }, 0);
  };

  // ---------------------------------------------------------------- file handling
  const clearPdfPasswordState = (clearPassFormKey = false) => {
    setIsPdfEncrypted(false);
    setEncryptedPdfFile(null);
    setPdfPassword('');
    setShowPdfPassword(false);
    setPdfVerificationError('');
    setIsVerifyingPdf(false);
    if (clearPassFormKey) {
      onChange(`${name}_pass`, null);
    }
  };

  const handleFileSelection = async (file: PickedFile) => {
    const p = propsRef.current;
    const maxBytes = (intTryParse(toStrOrNull(p.size) ?? '10') ?? 10) * 1024 * 1024;
    let fileLength = file.size ?? 0;
    try {
      fileLength = (await stat(file.path)).size;
    } catch (_) {
      // keep picker-reported size
    }
    if (fileLength > maxBytes) {
      setFileError(`File size must be less than ${toStr(p.size)}MB`);
      return;
    }
    if (p.fileType != null && p.fileType.length > 0) {
      // Prefer display name for extension — Android cache/content paths often have no suffix.
      const fromName = file.name.includes('.') ? file.name.split('.').pop() : null;
      const fromPath = file.path.includes('.') ? file.path.split('.').pop() : null;
      const fromMime =
        file.mimeType?.startsWith('image/') === true
          ? file.mimeType.split('/').pop()?.replace('jpeg', 'jpg')
          : null;
      const ext = (fromName ?? fromPath ?? fromMime ?? '').toLowerCase();
      const allowed = p.fileType.map(ft => toStr(ft != null && typeof ft === 'object' ? ft.value : ft).toLowerCase());
      if (ext.length === 0 || !allowed.includes(ext)) {
        // jpeg ↔ jpg alias used by many workflows
        const aliases = ext === 'jpeg' ? ['jpg'] : ext === 'jpg' ? ['jpeg'] : [];
        if (!aliases.some(a => allowed.includes(a))) {
          setFileError(`Invalid file type. Allowed: ${allowed.join(', ')}`);
          return;
        }
      }
    }

    // Non-PDF: accept as before.
    if (!PdfPasswordService.isPdfFile(file)) {
      clearPdfPasswordState(true);
      setFileError(null);
      p.onChange(p.name, file);
      return;
    }

    const wfKey = p.workflowKey?.trim() ?? '';
    if (wfKey.length === 0) {
      debugPrint('[FormField] PDF picked but workflowKey missing - cannot run pdfPassCheck');
      setFileError('Unable to verify PDF password protection. Please try again.');
      setIsVerifyingPdf(false);
      setIsPdfEncrypted(false);
      setEncryptedPdfFile(null);
      return;
    }

    debugPrint(`[FormField] PDF password check start field=${p.name} workflowKey=${wfKey}`);

    setFileError(null);
    setIsVerifyingPdf(true);
    setPdfVerificationError('');
    setIsPdfEncrypted(false);
    setEncryptedPdfFile(null);
    setPdfPassword('');

    const check = await PdfPasswordService.checkEncrypted({file, workflowKey: wfKey, urlCompany: p.urlCompany});

    if (!mountedRef.current) return;

    // Explicit corrupt PDF - block.
    if (check.status === PdfPasswordCheckStatus.corrupted) {
      setIsVerifyingPdf(false);
      setFileError(check.message.length > 0 ? check.message : 'Your file is corrupted. Please upload a valid file.');
      setIsPdfEncrypted(false);
      setEncryptedPdfFile(null);
      return;
    }

    // Check API flaked (403/429/HTML WAF) - do not block non-password PDFs.
    // If the file is actually encrypted, backend will still reject on submit.
    if (check.status === PdfPasswordCheckStatus.error) {
      debugPrint(`[FormField] PDF check failed (${check.message}) - accepting file as not encrypted`);
      setIsVerifyingPdf(false);
      setIsPdfEncrypted(false);
      setEncryptedPdfFile(null);
      setPdfPassword('');
      setPdfVerificationError('');
      setFileError(null);
      p.onChange(`${p.name}_pass`, null);
      p.onChange(p.name, file);
      return;
    }

    if (check.status === PdfPasswordCheckStatus.encrypted) {
      setIsVerifyingPdf(false);
      setIsPdfEncrypted(true);
      setEncryptedPdfFile(file);
      setPdfPassword('');
      setPdfVerificationError('');
      setFileError(null);
      // Do not accept into formData until password is verified.
      return;
    }

    // Not encrypted - accept file and clear any previous password key.
    setIsVerifyingPdf(false);
    setIsPdfEncrypted(false);
    setEncryptedPdfFile(null);
    setPdfPassword('');
    setPdfVerificationError('');
    setFileError(null);
    p.onChange(`${p.name}_pass`, null);
    p.onChange(p.name, file);
  };

  const verifyPendingPdfPassword = async () => {
    const p = propsRef.current;
    const file = encryptedPdfFile;
    const wfKey = p.workflowKey?.trim() ?? '';
    if (file == null || wfKey.length === 0) return;

    // Web note: blank password allowed via a space.
    const password = pdfPassword.length === 0 ? ' ' : pdfPassword;

    setIsVerifyingPdf(true);
    setPdfVerificationError('');

    const result = await PdfPasswordService.verifyPassword({file, password, workflowKey: wfKey});

    if (!mountedRef.current) return;

    if (!result.success) {
      setIsVerifyingPdf(false);
      setPdfVerificationError(result.message.length > 0 ? result.message : 'Incorrect password. Please try again.');
      return;
    }

    setIsVerifyingPdf(false);
    setIsPdfEncrypted(false);
    setEncryptedPdfFile(null);
    setPdfVerificationError('');
    setFileError(null);
    p.onChange(`${p.name}_pass`, password);
    p.onChange(p.name, file);
  };

  const removeSelectedOrPendingFile = () => {
    setShowInlineSignaturePad(false);
    clearPdfPasswordState();
    setFileError(null);
    onChange(`${name}_pass`, null);
    onChange(name, null);
  };

  /** Open uploaded file (income proof PDF/image, etc.) in a full preview. */
  const previewSelectedFile = async (file: PickedFile) => {
    if (filePreviewOpening) return;
    setFilePreviewOpening(true);
    try {
      if (isImagePath(file.path)) {
        setImagePreviewUri(fileUri(file.path));
        return;
      }
      const uri = fileUri(file.path);
      const mimeType = mimeForPickedFile(file);
      debugPrint(`[FormField] preview file uri=${uri} mime=${mimeType ?? 'n/a'}`);
      await viewDocument({uri, mimeType});
    } catch (e: any) {
      debugPrint(`[FormField] preview failed: ${e}`);
      const msg = toStr(e?.message ?? e);
      if (/No Activity found|ActivityNotFound|no app/i.test(msg)) {
        Fluttertoast.showToast({
          msg: 'Unable to open file. Please install a PDF/image viewer and try again.',
          gravity: 'TOP',
          long: true,
        });
      } else {
        Fluttertoast.showToast({
          msg: 'Unable to preview file. Please try again.',
          gravity: 'TOP',
        });
      }
    } finally {
      setFilePreviewOpening(false);
    }
  };

  const renderSelectedFileActions = (file: PickedFile) => (
    <View style={{alignItems: 'center', width: '100%'}}>
      <Pressable
        onPress={() => {
          void previewSelectedFile(file);
        }}
        disabled={filePreviewOpening}
        style={{alignSelf: 'stretch', alignItems: 'center'}}>
        <SelectedFilePreview file={file} />
      </Pressable>
      <View style={{height: 12}} />
      <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8}}>
        <OutlinedButton
          label={filePreviewOpening ? 'Opening…' : 'Preview'}
          paddingVertical={10}
          paddingHorizontal={16}
          borderColor={KycTheme.primary}
          foregroundColor={KycTheme.primary}
          onPress={
            filePreviewOpening
              ? null
              : () => {
                  void previewSelectedFile(file);
                }
          }
        />
        <TextButton label="Remove" paddingHorizontal={12} paddingVertical={10} onPress={removeSelectedOrPendingFile} />
      </View>
    </View>
  );

  // ---------------------------------------------------------------- signature pad
  const clampSignaturePoint = (x: number, y: number): SignaturePoint => {
    const {width, height} = signatureDrawSize.current;
    return {x: Math.min(Math.max(x, 0), width), y: Math.min(Math.max(y, 0), height)};
  };

  const signaturePan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !propsRef.current.disable,
        onMoveShouldSetPanResponder: () => !propsRef.current.disable,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: e => {
          setSignaturePadError(null);
          setSignaturePointsBoth([
            ...signaturePointsRef.current,
            clampSignaturePoint(e.nativeEvent.locationX, e.nativeEvent.locationY),
          ]);
        },
        onPanResponderMove: e => {
          setSignaturePointsBoth([
            ...signaturePointsRef.current,
            clampSignaturePoint(e.nativeEvent.locationX, e.nativeEvent.locationY),
          ]);
        },
        onPanResponderRelease: () => {
          setSignaturePointsBoth([...signaturePointsRef.current, null]);
        },
        onPanResponderTerminate: () => {
          setSignaturePointsBoth([...signaturePointsRef.current, null]);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const buildSignatureFileFromPoints = async (): Promise<PickedFile | null> => {
    const {width, height} = signatureDrawSize.current;
    if (!isFinite(width) || !isFinite(height) || width <= 0 || height <= 0) return null;
    const pts = signaturePointsRef.current;
    if (!pts.some(p => p != null)) return null;
    try {
      const b64 = renderSignaturePngBase64(pts, width, height, 3);
      const fileName = `digital_signature_${Date.now()}.png`;
      const path = `${CachesDirectoryPath}/${fileName}`;
      await writeFile(path, b64, 'base64');
      let sz: number | undefined;
      try {
        sz = (await stat(path)).size;
      } catch (_) {
        sz = undefined;
      }
      return new PickedFile(path, fileName, sz, 'image/png');
    } catch (e) {
      debugPrint(`[FormField] signature export failed: ${e}`);
      return null;
    }
  };

  const confirmSignature = async () => {
    if (!signaturePointsRef.current.some(p => p != null)) {
      setSignaturePadError('Please draw your signature first.');
      return;
    }
    setSignatureSubmitting(true);
    setSignaturePadError(null);
    const file = await buildSignatureFileFromPoints();
    if (!mountedRef.current) return;
    if (file == null) {
      setSignatureSubmitting(false);
      setSignaturePadError('Unable to capture signature. Please try again.');
      return;
    }
    setShowInlineSignaturePad(false);
    setSignatureSubmitting(false);
    setSignaturePointsBoth([]);
    await handleFileSelection(file);
  };

  // ---------------------------------------------------------------- builders
  const textColorStyle = {...fieldTextStyle, color: KycTheme.textPrimary};

  const buildDdMmYyyyManualField = () => (
    <View>
      <Label text={fieldLabel} mandatory={mandatory} color={isPanWeb ? panLabelColor : undefined} />
      <InputShell
        focused={focused}
        underline={isPanWeb}
        prefix={!isPanWeb && fieldIconName() ? <PrefixIcon name={fieldIconName()!} /> : null}
        suffix={
          disable || isPanWeb ? null : (
            <Pressable onPress={openDdMmYyyyPicker} style={{width: 48, height: 48, alignItems: 'center', justifyContent: 'center'}}>
              <MaterialIcon name="calendar_today_outlined" color={KycTheme.textSecondary} />
            </Pressable>
          )
        }>
        {disable ? (
          <Text
            style={[
              textColorStyle,
              {
                flex: 1,
                paddingVertical: isPanWeb ? 10 : 14,
                paddingLeft: isPanWeb || !fieldIconName() ? (isPanWeb ? 0 : 16) : 0,
                paddingRight: 16,
              },
            ]}>
            {text.length > 0 ? text : ' '}
          </Text>
        ) : (
          <TextInput
            ref={inputRef}
            value={text}
            editable
            onChangeText={onDdMmYyyyChanged}
            onFocus={onInputFocus}
            onBlur={onInputBlur}
            onSubmitEditing={commitDdMmYyyyToFormData}
            placeholder={isPanWeb ? 'DD-MM-YYYY' : 'DD/MM/YYYY'}
            placeholderTextColor={isPanWeb ? '#A59BC8' : KycTheme.textSecondary}
            keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default'}
            maxLength={10}
            style={[
              textColorStyle,
              {
                flex: 1,
                paddingVertical: isPanWeb ? 10 : 14,
                paddingLeft: isPanWeb || !fieldIconName() ? (isPanWeb ? 0 : 16) : 0,
                paddingRight: 0,
              },
            ]}
          />
        )}
      </InputShell>
    </View>
  );

  /** Short fixed fields (mobile/PAN/OTP-like) never grow. */
  const isCompactSingleLineField =
    isMobileField || isPanField || isTradingExperienceField || usesDdMmYyyyManualEntry;

  /** Grow only when value actually needs more than one line — short text keeps normal height. */
  const textNeedsGrow = (valueText: string, cpl: number) => {
    if (isCompactSingleLineField) return false;
    return estimateWrappedLineCount(valueText, cpl) > 1;
  };

  const resolveGrowHeight = (valueText: string, cpl: number, minLines = 1, maxLines = kAutoGrowMaxLines) => {
    const maxH = maxLines * kFieldLineHeight + kFieldVerticalPad;
    if (measuredInputHeight > 0) {
      return Math.min(maxH, Math.max(kFieldMinHeight, measuredInputHeight));
    }
    return Math.min(maxH, heightForTextLength(valueText, cpl, {minLines, maxLines}));
  };

  const onGrowContentSize = (
    contentHeight: number,
    valueText: string,
    cpl: number,
    minLines = 1,
    maxLines = kAutoGrowMaxLines,
  ) => {
    if (!Number.isFinite(contentHeight) || contentHeight <= 0) return;
    // Ignore measure noise on short single-line values.
    if (!textNeedsGrow(valueText, cpl)) {
      if (measuredInputHeight !== 0) setMeasuredInputHeight(0);
      return;
    }
    const next = Math.min(
      maxLines * kFieldLineHeight + kFieldVerticalPad,
      Math.max(kFieldMinHeight, minLines * kFieldLineHeight + kFieldVerticalPad, contentHeight + kFieldVerticalPad),
    );
    setMeasuredInputHeight(prev => (Math.abs(prev - next) < 1 ? prev : next));
  };

  const buildText = () => {
    if (usesDdMmYyyyManualEntry) return buildDdMmYyyyManualField();
    if (isTradingExperienceField) return buildTradingExperienceGrid();
    const iconName = isMobileField ? null : fieldIconName();
    const cpl = Math.max(10, iconName ? charsPerLine - 2 : charsPerLine);
    const needsGrow = textNeedsGrow(text, cpl);
    const growH = needsGrow ? resolveGrowHeight(text, cpl) : kFieldMinHeight;
    const filter = (v: string): string => {
      if (isMobileField) return v.replace(/\D/g, '').substring(0, 10);
      if (isPanField) return v.replace(/[^A-Za-z0-9]/g, '').substring(0, 10);
      if (isTradingExperienceField) return v.replace(/\D/g, '').substring(0, 2);
      if (isNoSpecialCharacterField) return v.replace(/[^a-zA-Z\s'\-]/g, '');
      return v;
    };
    const showIcon = !isPanWeb && iconName != null;
    return (
      <View>
        {/* Figma login: page subtitle covers mobile label — skip uppercase field label */}
        {!isMobileField ? (
          <Label text={fieldLabel} mandatory={mandatory} color={isPanWeb ? panLabelColor : undefined} />
        ) : null}
        <InputShell
          focused={focused}
          filled={isMobileField}
          underline={isPanWeb}
          alignItems={needsGrow ? 'flex-start' : 'center'}
          prefix={
            showIcon ? (
              <View style={needsGrow ? {paddingTop: 2} : undefined}>
                <PrefixIcon name={iconName!} />
              </View>
            ) : null
          }>
          {isMobileField ? (
            <Text
              style={{
                paddingLeft: 16,
                paddingRight: 10,
                fontSize: 16,
                color: KycTheme.textPrimary,
                fontWeight: '600',
              }}>
              +91
            </Text>
          ) : null}
          {disable ? (
            // Read-only (DigiLocker etc.): Text avoids Android TextInput stealing ScrollView pans.
            <Text
              style={[
                textColorStyle,
                {
                  flex: 1,
                  paddingVertical: isPanWeb ? 10 : 14,
                  paddingLeft: showIcon || isMobileField ? 0 : isPanWeb ? 0 : 16,
                  paddingRight: 16,
                  fontWeight: isMobileField ? '600' : '400',
                  ...(needsGrow ? {minHeight: growH} : null),
                },
              ]}>
              {text.length > 0 ? text : ' '}
            </Text>
          ) : (
            <TextInput
              ref={inputRef}
              value={text}
              editable
              multiline={needsGrow}
              scrollEnabled={false}
              onContentSizeChange={
                needsGrow || !isCompactSingleLineField
                  ? e => onGrowContentSize(e.nativeEvent.contentSize.height, text, cpl)
                  : undefined
              }
              onChangeText={v => {
                const f = filter(v);
                if (!textNeedsGrow(f, cpl)) setMeasuredInputHeight(0);
                setText(f);
                onChange(name, f);
                notifyPanCompleteIfNeeded(f);
              }}
              onFocus={onInputFocus}
              onBlur={onInputBlur}
              onSubmitEditing={() => {
                if (isPanField) propsRef.current.onBlur?.(propsRef.current.name);
              }}
              returnKeyType={isPanField ? 'done' : undefined}
              blurOnSubmit={isPanField ? true : undefined}
              placeholder={isMobileField ? 'Enter mobile number' : fieldPlaceholder}
              placeholderTextColor={isPanWeb ? '#A59BC8' : KycTheme.input.hintColor}
              keyboardType={isMobileField || isTradingExperienceField ? 'number-pad' : 'default'}
              autoCapitalize={isPanField ? 'characters' : 'none'}
              autoCorrect={false}
              autoComplete={isMobileField ? 'tel' : 'off'}
              textContentType={isMobileField ? 'telephoneNumber' : 'none'}
              importantForAutofill={isMobileField ? 'yes' : 'auto'}
              maxLength={isMobileField ? 10 : isPanField ? 10 : isTradingExperienceField ? 2 : undefined}
              textAlignVertical={needsGrow ? 'top' : 'center'}
              style={[
                textColorStyle,
                {
                  flex: needsGrow ? undefined : 1,
                  width: needsGrow ? '100%' : undefined,
                  paddingVertical: isPanWeb ? 10 : 14,
                  paddingLeft: showIcon || isMobileField ? 0 : isPanWeb ? 0 : 16,
                  paddingRight: 16,
                  fontWeight: isMobileField ? '600' : '400',
                  ...(needsGrow
                    ? {
                        height: growH,
                        minHeight: kFieldMinHeight,
                      }
                    : null),
                },
              ]}
            />
          )}
        </InputShell>
      </View>
    );
  };

  const buildNumber = () => {
    // Figma mobile login uses the same +91 gray field as text path.
    if (isMobileField) return buildText();
    if (isTradingExperienceField) return buildTradingExperienceGrid();
    if (usesDdMmYyyyManualEntry) return buildDdMmYyyyManualField();
    const iconName = fieldIconName();
    const cpl = Math.max(10, iconName ? charsPerLine - 2 : charsPerLine);
    const needsGrow = textNeedsGrow(text, cpl);
    const growH = needsGrow ? resolveGrowHeight(text, cpl) : kFieldMinHeight;
    const filter = (v: string): string => {
      if (isTradingExperienceField) return v.replace(/\D/g, '').substring(0, 2);
      return v;
    };
    const showIcon = !isPanWeb && iconName != null;
    return (
      <View>
        <Label text={fieldLabel} mandatory={mandatory} color={isPanWeb ? panLabelColor : undefined} />
        <InputShell
          focused={focused}
          underline={isPanWeb}
          alignItems={needsGrow ? 'flex-start' : 'center'}
          prefix={
            showIcon ? (
              <View style={needsGrow ? {paddingTop: 2} : undefined}>
                <PrefixIcon name={iconName!} />
              </View>
            ) : null
          }>
          {disable ? (
            <Text
              style={[
                textColorStyle,
                {
                  flex: 1,
                  paddingVertical: isPanWeb ? 10 : 14,
                  paddingLeft: showIcon ? 0 : isPanWeb ? 0 : 16,
                  paddingRight: 16,
                  ...(needsGrow ? {minHeight: growH} : null),
                },
              ]}>
              {text.length > 0 ? text : ' '}
            </Text>
          ) : (
            <TextInput
              ref={inputRef}
              value={text}
              editable
              multiline={needsGrow}
              scrollEnabled={false}
              onContentSizeChange={
                needsGrow || !isCompactSingleLineField
                  ? e => onGrowContentSize(e.nativeEvent.contentSize.height, text, cpl)
                  : undefined
              }
              onChangeText={v => {
                const f = filter(v);
                if (!textNeedsGrow(f, cpl)) setMeasuredInputHeight(0);
                setText(f);
                onChange(name, f);
              }}
              onFocus={onInputFocus}
              onBlur={onInputBlur}
              placeholder={fieldPlaceholder}
              placeholderTextColor={isPanWeb ? '#A59BC8' : KycTheme.textSecondary}
              keyboardType="numeric"
              maxLength={isTradingExperienceField ? 2 : undefined}
              textAlignVertical={needsGrow ? 'top' : 'center'}
              style={[
                textColorStyle,
                {
                  flex: needsGrow ? undefined : 1,
                  width: needsGrow ? '100%' : undefined,
                  paddingVertical: isPanWeb ? 10 : 14,
                  paddingLeft: showIcon ? 0 : isPanWeb ? 0 : 16,
                  paddingRight: 16,
                  ...(needsGrow
                    ? {
                        height: growH,
                        minHeight: kFieldMinHeight,
                      }
                    : null),
                },
              ]}
            />
          )}
        </InputShell>
      </View>
    );
  };

  const buildTextArea = () => {
    const minLines = Math.min(rows ?? 3, 4);
    const maxLines = Math.max(minLines, kAutoGrowMaxLines);
    const cpl = Math.max(8, charsPerLine);
    const growH = resolveGrowHeight(text, cpl, minLines, maxLines);
    return (
      <View>
        <Label text={displayName} mandatory={mandatory} />
        <InputShell focused={focused} alignItems="flex-start">
          {disable ? (
            <Text
              style={[
                textColorStyle,
                {
                  width: '100%',
                  minHeight: Math.max(kFieldMinHeight, minLines * kFieldLineHeight + kFieldVerticalPad),
                  paddingVertical: 14,
                  paddingHorizontal: 16,
                },
              ]}>
              {text.length > 0 ? text : ' '}
            </Text>
          ) : (
            <TextInput
              ref={inputRef}
              value={text}
              editable
              multiline
              scrollEnabled={false}
              onContentSizeChange={e =>
                onGrowContentSize(e.nativeEvent.contentSize.height, text, cpl, minLines, maxLines)
              }
              onChangeText={v => {
                if (v.length === 0) setMeasuredInputHeight(0);
                setText(v);
                onChange(name, v);
              }}
              onFocus={onInputFocus}
              onBlur={onInputBlur}
              placeholder={displayName}
              placeholderTextColor={KycTheme.textSecondary}
              textAlignVertical="top"
              style={[
                textColorStyle,
                {
                  width: '100%',
                  height: growH,
                  minHeight: Math.max(kFieldMinHeight, minLines * kFieldLineHeight + kFieldVerticalPad),
                  paddingVertical: 14,
                  paddingHorizontal: 16,
                },
              ]}
            />
          )}
        </InputShell>
      </View>
    );
  };

  const buildPassword = () => {
    const iconName = fieldIconName();
    const isAccountNumber = numericAccountNumber != null;
    const showAccountNumber = numericAccountNumber === 'visible';
    const accountNumberKeyboard =
      Platform.OS === 'android' && showAccountNumber ? NativeModules.AccountNumberKeyboard : undefined;
    return (
      <View>
        <Label text={displayName} mandatory={mandatory} />
        <InputShell
          focused={focused}
          prefix={iconName ? <PrefixIcon name={iconName} /> : null}
          suffix={
            isAccountNumber || disable ? null : (
              <Pressable
                onPress={() => setShowPassword(v => !v)}
                style={{width: 48, height: 48, alignItems: 'center', justifyContent: 'center'}}>
                <MaterialIcon name={showPassword ? 'visibility_off' : 'visibility'} color={MaterialColors.black54} />
              </Pressable>
            )
          }>
          <TextInput
            ref={inputRef}
            value={text}
            secureTextEntry={isAccountNumber ? !showAccountNumber || accountNumberKeyboard != null : !showPassword}
            keyboardType={isAccountNumber ? 'number-pad' : undefined}
            onLayout={
              accountNumberKeyboard == null
                ? undefined
                : () => {
                    const tag = inputRef.current == null ? null : findNodeHandle(inputRef.current);
                    if (tag != null) accountNumberKeyboard.showDigits(tag);
                  }
            }
            editable={!disable}
            onChangeText={v => {
              const next = isAccountNumber ? v.replace(/\D/g, '') : v;
              setText(next);
              onChange(name, next);
            }}
            onFocus={onInputFocus}
            onBlur={onInputBlur}
            placeholder={displayName}
            placeholderTextColor={KycTheme.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={isAccountNumber ? 'off' : undefined}
            style={[
              textColorStyle,
              {flex: 1, paddingVertical: 14, paddingLeft: iconName ? 0 : 16, paddingRight: isAccountNumber ? 16 : 0},
            ]}
          />
        </InputShell>
      </View>
    );
  };

  const defaultTradingExperienceChips = (): SelectEntry[] => [
    {key: '0', value: 'No experience'},
    {key: '1', value: '1 year'},
    {key: '2', value: '2 years'},
    {key: '3', value: '3 years'},
    {key: '4', value: '4 years'},
    {key: '5', value: '5+ years'},
  ];

  /** StockKart/Groww chip grid — trading experience: bold title + compact 3 chips / row. */
  const buildChipGrid = (entries: SelectEntry[]) => {
    const current = (toStrOrNull(value) ?? '').trim();
    const cols = 3;
    const rows: SelectEntry[][] = [];
    for (let i = 0; i < entries.length; i += cols) {
      rows.push(entries.slice(i, i + cols));
    }
    const gap = 8;
    return (
      <View style={{marginBottom: 4, alignSelf: 'stretch'}}>
        <Text
          style={{
            fontSize: 20,
            fontWeight: 'bold',
            color: KycTheme.textPrimary,
            letterSpacing: -0.3,
            marginBottom: 14,
          }}>
          {displayName.trim() || 'Trading experience'}
          {mandatory ? <Text style={{color: MaterialColors.redShade700, fontWeight: 'bold'}}>{' *'}</Text> : null}
        </Text>
        {rows.map((row, ri) => (
          <View key={`chip-row-${ri}`} style={{flexDirection: 'row', marginBottom: gap}}>
            {row.map((e, ci) => {
              // No empty/default selection — only highlight after user (or dropoff value) picks.
              const selected =
                current.length > 0 &&
                (current === e.key ||
                  current === e.value ||
                  normalizeTradingExperienceInput(current) === normalizeTradingExperienceInput(e.key));
              return (
                <Pressable
                  key={e.key}
                  disabled={disable}
                  onPress={() => onChange(name, e.key)}
                  style={{
                    flex: 1,
                    marginLeft: ci === 0 ? 0 : gap / 2,
                    marginRight: ci === row.length - 1 ? 0 : gap / 2,
                    height: 48,
                    paddingHorizontal: 6,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: selected ? KycTheme.primary : '#D1D5DB',
                    backgroundColor: selected ? withOpacity(KycTheme.primary, 0.08) : '#FFFFFF',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 13,
                      fontWeight: selected ? '600' : '500',
                      color: KycTheme.textPrimary,
                      textAlign: 'center',
                    }}>
                    {e.value}
                  </Text>
                </Pressable>
              );
            })}
            {row.length < cols
              ? Array.from({length: cols - row.length}).map((_, i) => (
                  <View key={`pad-${i}`} style={{flex: 1, marginLeft: gap / 2}} />
                ))
              : null}
          </View>
        ))}
      </View>
    );
  };

  const buildTradingExperienceGrid = () => {
    const entries = normalizedSelectEntries(values ?? []);
    return buildChipGrid(entries.length > 0 ? entries : defaultTradingExperienceChips());
  };

  const buildSelect = () => {
    if (isTradingExperienceField) return buildTradingExperienceGrid();
    const rawOptions = values ?? [];
    const entries = normalizedSelectEntries(rawOptions);
    const currentRaw = toStrOrNull(value);
    const resolvedValue = resolveSelectValue(currentRaw, entries);
    const isValidValue = resolvedValue != null;
    const closedHint = selectClosedHint();
    let longestMenuLabel = displayName;
    for (const e of entries) {
      if (e.value.length > longestMenuLabel.length) longestMenuLabel = e.value;
    }
    const menuItemHeight = selectMenuItemHeight(longestMenuLabel);
    const menuMaxLines = selectMenuTextMaxLines(longestMenuLabel);
    const selectedEntry = isValidValue ? entries.find(e => e.key === resolvedValue) : undefined;
    const shownText = selectedEntry != null ? selectedEntry.value : closedHint;
    const shownColor = selectedEntry != null ? KycTheme.textPrimary : KycTheme.textSecondary;

    return (
      <View>
        <Label text={displayName} mandatory={mandatory} />
        <Pressable
          disabled={disable}
          onPress={() => setSelectOpen(true)}
          style={{
            minHeight: KycTheme.input.minHeight,
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: KycTheme.surface,
            borderRadius: KycTheme.input.borderRadius,
            borderWidth: 1,
            borderColor: KycTheme.border,
            paddingLeft: 16,
            paddingRight: 12,
          }}>
          <Text
            numberOfLines={selectMenuTextMaxLines(shownText)}
            style={[textColorStyle, {flex: 1, color: shownColor, lineHeight: kFieldFontSize * 1.3}]}>
            {shownText}
          </Text>
          <View style={{transform: [{rotate: '90deg'}], marginLeft: 8}}>
            <MaterialIcon name="arrow_forward_ios" size={14} color={KycTheme.textSecondary} />
          </View>
        </Pressable>
        <Modal visible={selectOpen} transparent animationType="fade" onRequestClose={() => setSelectOpen(false)}>
          <Pressable
            onPress={() => setSelectOpen(false)}
            style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 24}}>
            <Pressable
              onPress={() => {}}
              style={{
                alignSelf: 'stretch',
                maxHeight: '70%',
                backgroundColor: '#FFFFFF',
                borderRadius: 12,
                paddingVertical: 8,
                maxWidth: 480,
              }}>
              <ScrollView>
                {entries.map(e => {
                  const selected = e.key === resolvedValue;
                  return (
                    <Pressable
                      key={e.key}
                      onPress={() => {
                        setSelectOpen(false);
                        onChange(name, e.key);
                      }}
                      style={{
                        minHeight: menuItemHeight,
                        paddingHorizontal: 16,
                        paddingVertical: 10,
                        justifyContent: 'center',
                        backgroundColor: selected ? withOpacity(KycTheme.primary, 0.08) : 'transparent',
                      }}>
                      <Text
                        numberOfLines={menuMaxLines}
                        style={[textColorStyle, {lineHeight: kFieldFontSize * 1.3, fontWeight: selected ? '600' : '400'}]}>
                        {e.value}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>
      </View>
    );
  };

  /** Stored value remains ISO `yyyy-MM-dd`; label uses step-specific pattern. */
  const formatDateFieldDisplay = (v: any): string => {
    if (v == null) return 'Select date';
    const s = toStr(v).trim();
    if (s.length === 0) return 'Select date';
    const d = useDdMmYyyyDateDisplay ? parseKycDateValueAsDdMmYyyy(v) ?? parseKycDateValue(v) : parseKycDateValue(v);
    if (d == null) return s;
    return useDdMmYyyyDateDisplay ? formatDdMmYyyy(d) : formatMmDdYyyy(d);
  };

  const buildDate = () => {
    if (useDdMmYyyyDateDisplay) return buildDdMmYyyyManualField();
    const iconName = fieldIconName();
    const hasValue = value != null && toStr(value).trim().length > 0;
    return (
      <View>
        <Label text={displayName} mandatory={mandatory} />
        <Pressable
          disabled={disable}
          onPress={() => {
            const {first, last} = dateBounds();
            const existing = parseKycDateValue(value);
            setDatePicker({initial: clampInitial(existing, first, last), first, last});
          }}>
          <InputShell focused={false} prefix={iconName ? <PrefixIcon name={iconName} /> : null}>
            <Text
              style={{
                flex: 1,
                paddingVertical: 14,
                paddingLeft: iconName ? 0 : 16,
                paddingRight: 16,
                fontSize: 16,
                color: hasValue ? KycTheme.textPrimary : MaterialColors.grey,
              }}>
              {formatDateFieldDisplay(value)}
            </Text>
          </InputShell>
        </Pressable>
        {datePicker != null ? (
          <DatePickerDialog
            visible
            initial={datePicker.initial}
            first={datePicker.first}
            last={datePicker.last}
            onResult={d => {
              setDatePicker(null);
              if (d != null) {
                // API payload stays `yyyy-MM-dd`; only UI shows dd/MM/yyyy.
                onChange(name, toIsoDate(d));
                onBlur?.(name);
              }
            }}
          />
        ) : null}
      </View>
    );
  };

  const buildCheckbox = () => (
    <Pressable
      disabled={disable}
      onPress={() => onChange(name, value !== true)}
      style={{flexDirection: 'row', alignItems: 'center', paddingVertical: 12}}>
      <KycCheckbox value={value === true} onChanged={disable ? null : v => onChange(name, v)} disabled={disable} />
      <Text
        style={{
          flex: 1,
          marginLeft: 14,
          fontSize: 15,
          fontWeight: '500',
          color: KycTheme.textPrimary,
          lineHeight: 22,
        }}>
        {displayName.trim()}
        {mandatory ? <Text style={{color: MaterialColors.redShade700}}>{' *'}</Text> : null}
      </Text>
    </Pressable>
  );

  const buildRadio = () => {
    if (isTradingExperienceField) return buildTradingExperienceGrid();
    const options = values ?? [];
    const groupValue = toStrOrNull(value);
    const parsed = options
      .map((opt, i) => {
        let optValue = '';
        let optLabel = '';
        if (opt != null && typeof opt === 'object' && !Array.isArray(opt)) {
          const m = opt as Record<string, any>;
          optValue = toStr(m.value ?? m.label ?? '');
          optLabel = toStr(m.label ?? m.value ?? '');
        } else {
          optValue = toStr(opt);
          optLabel = optValue;
        }
        if (optValue.length === 0 && optLabel.length === 0) return null;
        return {optValue, optLabel, i};
      })
      .filter((x): x is {optValue: string; optLabel: string; i: number} => x != null);

    // Figma Bank Verification: two method cards (UPI / Manual)
    const joined = parsed.map(p => `${p.optLabel} ${p.optValue}`.toLowerCase()).join(' ');
    const useMethodCards =
      parsed.length === 2 &&
      (joined.includes('upi') || joined.includes('manual') || joined.includes('bank detail'));

    if (useMethodCards) {
      return (
        <View>
          <Label text={displayName} mandatory={mandatory} />
          {parsed.map(({optValue, optLabel, i}) => {
            const selected = groupValue === optValue || groupValue === optLabel;
            return (
              <Pressable
                key={`${optValue}-${i}`}
                disabled={disable}
                onPress={() => onChange(name, optValue)}
                style={{
                  minHeight: 64,
                  marginBottom: i < parsed.length - 1 ? 12 : 0,
                  paddingVertical: 16,
                  paddingHorizontal: 16,
                  borderRadius: KycTheme.radiusMd,
                  borderWidth: selected ? 1.5 : 1,
                  borderColor: selected ? KycTheme.primary : KycTheme.border,
                  backgroundColor: selected ? 'rgba(16,49,46,0.04)' : KycTheme.surface,
                  flexDirection: 'row',
                  alignItems: 'center',
                }}>
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    borderWidth: 2,
                    borderColor: selected ? KycTheme.primary : KycTheme.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginRight: 12,
                  }}>
                  {selected ? (
                    <View style={{width: 10, height: 10, borderRadius: 5, backgroundColor: KycTheme.primary}} />
                  ) : null}
                </View>
                <Text
                  style={{
                    flex: 1,
                    fontSize: 15,
                    fontWeight: selected ? '700' : '600',
                    color: disable ? 'rgba(29,27,32,0.38)' : KycTheme.textPrimary,
                  }}>
                  {optLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
      );
    }

    // Web parity: Yes / No as two side-by-side bordered cards (F&O + Add Nominee).
    // Label+value both "Yes" → "yes yes"; check tokens separately.
    const isYesNoToken = (raw: string) => {
      const t = raw.toLowerCase().replace(/\s+/g, ' ').trim();
      return t === 'yes' || t === 'no' || t === 'y' || t === 'n';
    };
    const isYesNoPair =
      parsed.length === 2 &&
      parsed.every(p => isYesNoToken(p.optLabel) || isYesNoToken(p.optValue));
    const isActivateFnoField =
      nameLc.includes('activate_fno') ||
      nameLc.includes('fno') ||
      displayLc.includes('f&o') ||
      displayLc.includes('f & o') ||
      displayLc.includes('fno') ||
      (displayLc.includes('activate') && displayLc.includes('fo'));
    const isAddNomineeField =
      nameLc === 'add_nominee' ||
      nameLc.includes('add_nominee') ||
      (displayLc.includes('add') && displayLc.includes('nominee'));
    // F&O / nominee Yes-No → web-style side-by-side cards
    const useYesNoCards = isYesNoPair && (isActivateFnoField || isAddNomineeField);

    if (useYesNoCards) {
      return (
        <View>
          <Label text={displayName} mandatory={mandatory} />
          <View style={{marginTop: 10, flexDirection: 'row', alignItems: 'stretch'}}>
            {parsed.map(({optValue, optLabel, i}) => {
              const selected =
                groupValue === optValue ||
                groupValue === optLabel ||
                (groupValue != null &&
                  groupValue.toLowerCase() === optValue.toLowerCase()) ||
                (groupValue != null &&
                  groupValue.toLowerCase() === optLabel.toLowerCase());
              return (
                <Pressable
                  key={`${optValue}-${i}`}
                  disabled={disable}
                  onPress={() => onChange(name, optValue)}
                  style={{
                    flex: 1,
                    minHeight: 52,
                    marginLeft: i === 0 ? 0 : 12,
                    paddingVertical: 14,
                    paddingHorizontal: 16,
                    borderRadius: 10,
                    borderWidth: selected ? 1.5 : 1,
                    borderColor: selected ? KycTheme.primary : '#D1D5DB',
                    backgroundColor: selected ? 'rgba(16,49,46,0.04)' : '#FFFFFF',
                    flexDirection: 'row',
                    alignItems: 'center',
                  }}>
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      borderWidth: 2,
                      borderColor: selected ? KycTheme.primary : '#9CA3AF',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 10,
                    }}>
                    {selected ? (
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: KycTheme.primary,
                        }}
                      />
                    ) : null}
                  </View>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 15,
                      fontWeight: selected ? '600' : '500',
                      color: disable ? 'rgba(29,27,32,0.38)' : KycTheme.textPrimary,
                    }}>
                    {optLabel}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      );
    }

    return (
      <View>
        <Label text={displayName} mandatory={mandatory} />
        {parsed.map(({optValue, optLabel, i}) => {
          const selected = groupValue === optValue || groupValue === optLabel;
          return (
            <Pressable
              key={`${optValue}-${i}`}
              disabled={disable}
              onPress={() => onChange(name, optValue)}
              style={{minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, paddingVertical: 4}}>
              <View style={{width: 40, height: 40, alignItems: 'center', justifyContent: 'center'}}>
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    borderWidth: 2,
                    borderColor: selected ? KycTheme.primary : '#49454F',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  {selected ? (
                    <View style={{width: 10, height: 10, borderRadius: 5, backgroundColor: KycTheme.primary}} />
                  ) : null}
                </View>
              </View>
              <Text style={{flex: 1, fontSize: 15, color: disable ? 'rgba(29,27,32,0.38)' : KycTheme.textPrimary}}>
                {optLabel}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  };

  const buildButton = () => {
    if (validation === 'googleSignIn') {
      const loading = googleSignInLoading;
      return (
        <View>
          <OutlinedButton
            fullWidth
            onPress={
              disable || loading
                ? null
                : async () => {
                    if (onGoogleSignIn != null) {
                      await onGoogleSignIn();
                    }
                  }
            }
            paddingVertical={14}
            paddingHorizontal={16}
            borderRadius={KycTheme.radiusMd}
            borderColor={KycTheme.border}
            foregroundColor={KycTheme.textPrimary}>
            <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'center'}}>
              <MaterialIcon name="g_mobiledata" color={disable || loading ? 'rgba(29,27,32,0.38)' : KycTheme.primary} />
              <View style={{width: 8}} />
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: '600',
                  color: disable || loading ? 'rgba(29,27,32,0.38)' : KycTheme.textPrimary,
                }}>
                {loading ? 'Signing in...' : 'Sign in with Google'}
              </Text>
            </View>
          </OutlinedButton>
          {/* Figma email step: OR divider between Google and email field */}
          <View style={{flexDirection: 'row', alignItems: 'center', marginTop: 16, marginBottom: 4}}>
            <View style={{flex: 1, height: 1, backgroundColor: KycTheme.border}} />
            <Text style={{marginHorizontal: 12, fontSize: 12, fontWeight: '600', color: KycTheme.textSecondary}}>OR</Text>
            <View style={{flex: 1, height: 1, backgroundColor: KycTheme.border}} />
          </View>
        </View>
      );
    }
    return (
      <View style={{alignItems: 'flex-start'}}>
        <TextButton
          paddingHorizontal={12}
          paddingVertical={10}
          label={`${displayName}${mandatory ? ' *' : ''}`}
          onPress={
            disable
              ? null
              : () => {
                  const popups = popupAfterSubmit ?? [];
                  if (popups.length > 0) {
                    const popupItem =
                      popups.find(p => p != null && typeof p === 'object' && !Array.isArray(p) && p.fieldName === name) ??
                      popups[0];
                    const popupData =
                      popupItem != null && typeof popupItem === 'object' && !Array.isArray(popupItem)
                        ? {...(popupItem as AnyMap)}
                        : {};
                    setPopup({popupData, fieldName: name});
                  }
                }
          }
        />
        <Modal visible={popup != null} transparent animationType="fade" onRequestClose={() => setPopup(null)}>
          {popup != null ? (
            <PopupModal
              popupData={popup.popupData}
              onClose={() => setPopup(null)}
              onSelect={v => {
                onChange(name, v);
                setPopup(null);
              }}
              fieldName={popup.fieldName}
            />
          ) : null}
        </Modal>
      </View>
    );
  };

  const buildInlineSignaturePad = () => (
    <View
      style={{
        alignSelf: 'stretch',
        paddingHorizontal: 8,
        paddingVertical: 16,
        borderWidth: 2,
        borderColor: fileError != null ? MaterialColors.red : MaterialColors.greyShade400,
        borderRadius: KycTheme.radiusMd,
        backgroundColor: MaterialColors.greyShade50,
      }}>
      <Text style={{fontSize: 14, color: MaterialColors.greyShade700}}>Draw your signature in the box below.</Text>
      <View style={{height: 12}} />
      <View
        style={{
          height: signatureCanvasHeight,
          backgroundColor: '#FFFFFF',
          borderWidth: 1,
          borderColor: MaterialColors.greyShade300,
          borderRadius: 8,
          overflow: 'hidden',
        }}
        onLayout={e => {
          signatureDrawSize.current = {
            width: e.nativeEvent.layout.width - 2,
            height: e.nativeEvent.layout.height - 2,
          };
        }}>
        <View style={{flex: 1}} {...signaturePan.panHandlers}>
          <SignatureStrokes points={signaturePoints} />
          {signaturePoints.length === 0 ? (
            <View
              pointerEvents="none"
              style={{position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center'}}>
              <Text style={{color: MaterialColors.greyShade500, fontSize: 16}}>Sign here</Text>
            </View>
          ) : null}
        </View>
      </View>
      {signaturePadError != null ? (
        <Text style={{marginTop: 8, color: MaterialColors.redShade700, fontSize: 13}}>{signaturePadError}</Text>
      ) : null}
      <View style={{height: 12}} />
      <View style={{flexDirection: 'row', alignItems: 'center'}}>
        <TextButton
          label="Cancel"
          paddingHorizontal={12}
          paddingVertical={10}
          onPress={
            disable || signatureSubmitting
              ? null
              : () => {
                  setShowInlineSignaturePad(false);
                  setSignaturePointsBoth([]);
                  setSignaturePadError(null);
                }
          }
        />
        <View style={{flex: 1}} />
        <OutlinedButton
          label="Clear"
          paddingVertical={10}
          paddingHorizontal={16}
          borderRadius={20}
          borderColor={KycTheme.primary}
          foregroundColor={KycTheme.primary}
          onPress={
            disable || signatureSubmitting
              ? null
              : () => {
                  setSignaturePointsBoth([]);
                  setSignaturePadError(null);
                }
          }
        />
        <View style={{width: 8}} />
        <ElevatedButton
          paddingVertical={10}
          paddingHorizontal={16}
          borderRadius={20}
          backgroundColor={KycTheme.primary}
          foregroundColor="#FFFFFF"
          onPress={disable || signatureSubmitting ? null : confirmSignature}>
          {signatureSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={{fontSize: 14, fontWeight: '500', color: disable ? 'rgba(29,27,32,0.38)' : '#FFFFFF'}}>Confirm</Text>
          )}
        </ElevatedButton>
      </View>
    </View>
  );

  const buildFile = () => {
    const hasFile = value != null && isPickedFile(value);
    const pendingEncrypted = isPdfEncrypted && encryptedPdfFile != null;
    const showSelected = hasFile || pendingEncrypted;
    const pickFile = async () => {
      try {
        const allowed =
          fileType != null && fileType.length > 0
            ? fileType.map(ft => toStr(ft != null && typeof ft === 'object' ? ft.value : ft))
            : null;
        const picked = await pickAnyFile({allowedExtensions: allowed});
        if (picked != null) {
          await handleFileSelection(picked);
        }
      } catch (e) {
        debugPrint(`[FormField] file pick failed: ${e}`);
        const msg = e instanceof Error ? e.message : 'Could not open file picker';
        setFileError(msg);
        Fluttertoast.showToast({msg: 'Could not pick file. Please try again.', gravity: 'TOP'});
      }
    };
    const boxStyle = {
      minHeight: 120,
      paddingVertical: 20,
      paddingHorizontal: 12,
      borderWidth: 1.5,
      borderStyle: 'dashed' as const,
      borderColor: fileError != null ? MaterialColors.red : KycTheme.border,
      borderRadius: KycTheme.radiusMd,
      backgroundColor: '#FAFBFC',
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    };
    return (
      <View>
        <Label text={displayName} mandatory={mandatory} />
        {fileType != null || size != null ? (
          <View style={{paddingBottom: 8}}>
            <Text style={{fontSize: 12, color: MaterialColors.greyShade600}}>
              {`${
                fileType != null
                  ? `Allowed: ${fileType.map(ft => toStr(ft != null && typeof ft === 'object' ? ft.label : ft)).join(', ')}`
                  : ''
              }${size != null ? ` • Max: ${toStr(size)}MB` : ''}`}
            </Text>
          </View>
        ) : null}
        {isSignatureField && showInlineSignaturePad ? (
          buildInlineSignaturePad()
        ) : showSelected ? (
          <View style={boxStyle}>
            {hasFile ? (
              renderSelectedFileActions(value as PickedFile)
            ) : (
              <View style={{alignItems: 'center', width: '100%'}}>
                {renderSelectedFileActions(encryptedPdfFile!)}
                <Text style={{fontSize: 13, fontWeight: '600', color: MaterialColors.orangeShade800}}>
                  Password protected PDF
                </Text>
              </View>
            )}
          </View>
        ) : (
          <Pressable
            disabled={disable || isVerifyingPdf}
            onPress={disable || isVerifyingPdf ? undefined : pickFile}
            style={boxStyle}>
            {isVerifyingPdf ? (
              <View style={{alignItems: 'center'}}>
                <ActivityIndicator size="small" color={KycTheme.primary} />
                <View style={{height: 12}} />
                <Text style={{color: KycTheme.textPrimary}}>Checking PDF...</Text>
              </View>
            ) : (
              <View style={{alignItems: 'center'}}>
                <MaterialIcon name="cloud_upload" size={36} color={KycTheme.primary} />
                <View style={{height: 8}} />
                <Text style={{fontSize: 13, fontWeight: '600', color: KycTheme.primary, textAlign: 'center'}}>
                  Tap to upload
                </Text>
              </View>
            )}
          </Pressable>
        )}
        {pendingEncrypted ? (
          <>
            <View style={{height: 12}} />
            <View
              style={{
                borderWidth: 1,
                borderColor: pdfVerificationError.length > 0 ? MaterialColors.red : MaterialColors.greyShade600,
                borderRadius: 8,
                flexDirection: 'row',
                alignItems: 'center',
              }}>
              <TextInput
                value={pdfPassword}
                secureTextEntry={!showPdfPassword}
                editable={!isVerifyingPdf && !disable}
                onChangeText={v => {
                  setPdfPassword(v);
                  setPdfVerificationError('');
                }}
                onSubmitEditing={() => {
                  if (!isVerifyingPdf) verifyPendingPdfPassword();
                }}
                placeholder="Enter Password"
                placeholderTextColor={KycTheme.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                style={[textColorStyle, {flex: 1, paddingVertical: 14, paddingLeft: 12, paddingRight: 0}]}
              />
              <Pressable
                onPress={() => setShowPdfPassword(v => !v)}
                style={{width: 48, height: 48, alignItems: 'center', justifyContent: 'center'}}>
                <MaterialIcon name={showPdfPassword ? 'visibility_off' : 'visibility'} color={MaterialColors.black54} />
              </Pressable>
            </View>
            {pdfVerificationError.length > 0 ? (
              <Text style={{marginTop: 4, marginLeft: 12, fontSize: 12, color: MaterialColors.red}}>
                {pdfVerificationError}
              </Text>
            ) : null}
            <View style={{height: 8}} />
            <Text style={{fontSize: 12, color: MaterialColors.greyShade600}}>
              {"Note: If your document isn't password protected, you can simply leave the password field blank by entering a space."}
            </Text>
            <View style={{height: 12}} />
            <ElevatedButton
              fullWidth
              paddingVertical={12}
              backgroundColor={KycTheme.primary}
              foregroundColor="#FFFFFF"
              onPress={isVerifyingPdf || disable ? null : verifyPendingPdfPassword}>
              {isVerifyingPdf ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={{fontSize: 16, fontWeight: '600', color: disable ? 'rgba(29,27,32,0.38)' : '#FFFFFF'}}>
                  Verify Password
                </Text>
              )}
            </ElevatedButton>
          </>
        ) : null}
        {fileError != null ? (
          <Text style={{marginTop: 8, color: MaterialColors.redShade700, fontSize: 12}}>{fileError}</Text>
        ) : null}
        {isSignatureField && !showInlineSignaturePad ? (
          <>
            <View style={{height: 12}} />
            <OutlinedButton
              fullWidth
              label="Digital Signature"
              paddingVertical={12}
              borderColor={KycTheme.primary}
              foregroundColor={KycTheme.primary}
              onPress={
                disable || hasFile || pendingEncrypted
                  ? null
                  : () => {
                      setShowInlineSignaturePad(true);
                      setSignaturePointsBoth([]);
                      setSignaturePadError(null);
                    }
              }
            />
          </>
        ) : null}
      </View>
    );
  };

  /** OTP field — box count from API field (size / maxLength / otpLength). */
  const buildOtp = () => {
    const otpLen = resolveOtpLengthFromField({
      ...(apiFieldMeta ?? {}),
      name,
      displayName,
      type,
      size,
      validation,
    });
    return (
      <View>
        <Label text={displayName} mandatory={mandatory} />
        <View style={{height: 12}} />
        <OtpInput
          key={`otp-input-${otpLen}`}
          length={otpLen}
          onChanged={v => onChange(name, v)}
          onComplete={v => onChange(name, v)}
        />
      </View>
    );
  };

  // ---------------------------------------------------------------- render
  if (!visible) return null;

  // API types vary in casing / aliases (e.g. STOCKART rpd: `radioButton`).
  const typeLc = (type ?? '').toLowerCase().trim();

  // Trading experience always uses Groww 2-col square chip grid (any API type).
  let field: React.ReactNode;
  if (numericAccountNumber != null) {
    field = buildPassword();
  } else if (isTradingExperienceField) {
    field = buildTradingExperienceGrid();
  } else {
    switch (typeLc) {
      case 'text':
        field = buildText();
        break;
      case 'number':
        field = buildNumber();
        break;
      case 'textarea':
        field = buildTextArea();
        break;
      case 'password':
        field = buildPassword();
        break;
      case 'select': {
        // F&O / Add Nominee: web uses Yes/No cards, even if API type is select.
        const opts = values ?? [];
        const looksYesNo =
          opts.length === 2 &&
          opts.every(o => {
            const s =
              o != null && typeof o === 'object' && !Array.isArray(o)
                ? toStr((o as AnyMap).label ?? (o as AnyMap).value ?? '')
                : toStr(o);
            const t = s.toLowerCase().trim();
            return t === 'yes' || t === 'no' || t === 'y' || t === 'n';
          });
        const isFno =
          nameLc.includes('activate_fno') ||
          nameLc.includes('fno') ||
          displayLc.includes('f&o') ||
          displayLc.includes('f & o') ||
          displayLc.includes('fno');
        const isAddNominee =
          nameLc === 'add_nominee' ||
          nameLc.includes('add_nominee') ||
          (displayLc.includes('add') && displayLc.includes('nominee'));
        field = looksYesNo && (isFno || isAddNominee) ? buildRadio() : buildSelect();
        break;
      }
      case 'date':
        field = buildDate();
        break;
      case 'checkbox':
        field = buildCheckbox();
        break;
      case 'radio':
      case 'radiobutton':
      case 'radio_button':
        field = buildRadio();
        break;
      case 'button':
        field = buildButton();
        break;
      case 'file':
        field = buildFile();
        break;
      case 'otp':
        field = disable ? buildText() : buildOtp();
        break;
      default:
        field = buildText();
    }
  }

  return (
    <View style={{alignItems: 'stretch'}}>
      {field}
      {errorField != null && errorField.length > 0 ? (
        <View style={{paddingTop: 4, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'flex-start'}}>
          <MaterialIcon name="error_outline" size={16} color={MaterialColors.redShade700} />
          <View style={{width: 4}} />
          <Text style={{flex: 1, fontSize: 12, color: MaterialColors.redShade700}}>{errorField}</Text>
        </View>
      ) : null}
      {ddPicker != null ? (
        <DdMmYyyyDatePickerDialog
          visible
          initial={ddPicker.initial}
          first={ddPicker.first}
          last={ddPicker.last}
          title={displayName}
          fieldMeta={apiFieldMeta}
          onResult={onDdMmYyyyPicked}
        />
      ) : null}
      <Modal
        visible={imagePreviewUri != null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setImagePreviewUri(null)}>
        <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.92)'}}>
          <View
            style={{
              paddingTop: Platform.OS === 'ios' ? 54 : 24,
              paddingHorizontal: 8,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'flex-end',
            }}>
            <Pressable
              onPress={() => setImagePreviewUri(null)}
              hitSlop={8}
              style={{width: 48, height: 48, alignItems: 'center', justifyContent: 'center'}}>
              <MaterialIcon name="close" size={28} color="#FFFFFF" />
            </Pressable>
          </View>
          <Pressable style={{flex: 1, alignItems: 'center', justifyContent: 'center'}} onPress={() => setImagePreviewUri(null)}>
            {imagePreviewUri != null ? (
              <Image
                source={{uri: imagePreviewUri}}
                style={{width: '100%', height: '100%'}}
                resizeMode="contain"
              />
            ) : null}
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}
