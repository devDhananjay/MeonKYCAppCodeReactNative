import {keepLocalCopy, pick, types, isErrorWithCode, errorCodes} from '@react-native-documents/picker';
import {launchImageLibrary} from 'react-native-image-picker';
import {PickedFile} from '../types/pickedFile';
import {debugPrint} from './debug';

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp']);

/** Local filesystem path (without `file://`, percent-decoded) from a file uri. */
export function fileUriToPath(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  const p = uri.substring('file://'.length);
  try {
    return decodeURIComponent(p);
  } catch (_) {
    return p;
  }
}

function normalizeExt(raw: string): string {
  return raw.trim().toLowerCase().replace(/^\./, '');
}

/** True when the field only allows image extensions (e.g. bank_upload JPG/PNG/JPEG). */
export function isImageOnlyAllowed(allowed?: Array<string | null | undefined> | null): boolean {
  if (allowed == null || allowed.length === 0) return false;
  const exts = allowed.map(a => normalizeExt(String(a ?? ''))).filter(Boolean);
  return exts.length > 0 && exts.every(e => IMAGE_EXTS.has(e));
}

async function pickFromImageLibrary(): Promise<PickedFile | null> {
  const result = await launchImageLibrary({
    mediaType: 'photo',
    selectionLimit: 1,
    includeBase64: false,
  });
  if (result.didCancel) {
    debugPrint('[filePicker] image library cancelled');
    return null;
  }
  if (result.errorCode) {
    throw new Error(result.errorMessage ?? result.errorCode);
  }
  const asset = result.assets?.[0];
  if (asset?.uri == null || asset.uri.length === 0) {
    debugPrint('[filePicker] image library returned no uri');
    return null;
  }
  const name = asset.fileName ?? asset.uri.split('/').pop() ?? 'image.jpg';
  debugPrint(`[filePicker] image picked name=${name} uri=${asset.uri}`);
  return new PickedFile(fileUriToPath(asset.uri), name, asset.fileSize, asset.type ?? undefined);
}

/**
 * Document picker with `mode: 'open'` (ACTION_OPEN_DOCUMENT).
 * Default import / GET_CONTENT often returns cancel/null on New Architecture Android.
 */
async function pickFromDocuments(): Promise<PickedFile | null> {
  try {
    const [picked] = await pick({
      type: [types.allFiles],
      allowMultiSelection: false,
      mode: 'open',
    });
    if (picked == null) return null;
    const name = picked.name ?? picked.uri.split('/').pop() ?? 'file';
    debugPrint(`[filePicker] document picked name=${name} uri=${picked.uri}`);
    const [copy] = await keepLocalCopy({
      files: [{uri: picked.uri, fileName: name}],
      destination: 'cachesDirectory',
    });
    if (copy.status !== 'success') {
      debugPrint(`[filePicker] keepLocalCopy failed: ${JSON.stringify(copy)}`);
      return null;
    }
    return new PickedFile(fileUriToPath(copy.localUri), name, picked.size ?? undefined, picked.type ?? undefined);
  } catch (e) {
    if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) {
      debugPrint('[filePicker] document picker cancelled');
      return null;
    }
    throw e;
  }
}

/**
 * `FilePicker.platform.pickFiles` equivalent.
 * Image-only fields (bank proof, etc.) use the gallery picker first — more reliable on Android
 * New Arch than GET_CONTENT. Other fields use document picker in open mode + local cache copy.
 */
export async function pickAnyFile(opts?: {
  allowedExtensions?: Array<string | null | undefined> | null;
}): Promise<PickedFile | null> {
  const allowed = opts?.allowedExtensions ?? null;
  if (isImageOnlyAllowed(allowed)) {
    try {
      return await pickFromImageLibrary();
    } catch (e) {
      debugPrint(`[filePicker] image library failed, falling back to documents: ${e}`);
    }
  }
  return pickFromDocuments();
}
