import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

/** The web's accept="image/jpeg,image/png,image/webp,application/pdf". Null if cancelled. */
export async function pickDocument() {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.length) return null;
  const file = result.assets[0];
  return { uri: file.uri, name: file.name || 'document', type: file.mimeType || 'application/octet-stream' };
}

/** The web's accept="image/jpeg,image/png,image/webp" for the shop photo. Null if cancelled. */
export async function pickPhoto() {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  if (result.canceled || !result.assets?.length) return null;
  const file = result.assets[0];
  const type = file.mimeType || 'image/jpeg';
  const ext = type.split('/')[1] || 'jpg';
  return { uri: file.uri, name: file.fileName || `photo.${ext}`, type };
}
