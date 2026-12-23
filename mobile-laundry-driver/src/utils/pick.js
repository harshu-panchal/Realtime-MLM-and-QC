import { Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

/** A picked file: `{ uri, name, type, size }`, the shape FormData and previews use. */
function fromImage(asset) {
  const type = asset.mimeType || 'image/jpeg';
  const ext = type.split('/')[1] || 'jpg';
  return { uri: asset.uri, name: asset.fileName || `photo.${ext}`, type, size: asset.fileSize ?? 0 };
}

const blocked = (what) => Object.assign(new Error(`${what} access is blocked. Allow it in the phone settings.`), { blocked: true });

/**
 * `<input type="file" capture>`: opens the camera at once ("environment" = back camera,
 * "user" = front camera for the selfie). Null if cancelled.
 */
export async function takePhoto({ front = false } = {}) {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) throw blocked('Camera');
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 0.8,
    cameraType: front ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
  });
  if (result.canceled || !result.assets?.length) return null;
  return fromImage(result.assets[0]);
}

/** A photo from the gallery. Null if cancelled. */
export async function chooseImage() {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
  if (result.canceled || !result.assets?.length) return null;
  return fromImage(result.assets[0]);
}

/** A PDF or image file from the phone's files. Null if cancelled. */
export async function chooseDocument() {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.length) return null;
  const file = result.assets[0];
  return {
    uri: file.uri,
    name: file.name || 'document',
    type: file.mimeType || 'application/octet-stream',
    size: file.size ?? 0,
  };
}

/**
 * `<input type="file">` without `capture`: Android lets the person choose the camera or
 * a file. Resolves with the file, or null if cancelled.
 */
export function chooseFile({ allowPdf = true } = {}) {
  return new Promise((resolve, reject) => {
    const run = (pick) => () => pick().then(resolve, reject);
    const options = [
      { text: 'Camera', onPress: run(() => takePhoto()) },
      { text: allowPdf ? 'Photo or PDF file' : 'Gallery', onPress: run(allowPdf ? chooseDocument : chooseImage) },
    ];
    Alert.alert('Add a file', undefined, [...options, { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) }], {
      cancelable: true,
      onDismiss: () => resolve(null),
    });
  });
}
