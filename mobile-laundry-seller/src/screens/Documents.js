import { Alert, View } from 'react-native';
import { useSession } from '../session/SessionContext';
import { fileField } from '../api/client';
import { pickDocument } from '../utils/pick';
import { Card } from '../components/Card';
import { H2, Muted } from '../components/Txt';
import { UploadRow } from '../components/Bits';

const confirmReplace = () =>
  new Promise((resolve) =>
    Alert.alert('', 'Your shop will be hidden until the admin approves it again. Continue?', [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'OK', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );

/** The papers the admin checks before approving a shop. */
export default function Documents({ shop }) {
  const { act } = useSession();

  const upload = (type) => async () => {
    const file = await pickDocument().catch(() => null);
    if (!file) return;
    // Replacing a paper hides an approved shop until it is checked.
    const ok = shop.status !== 'approved' || (await confirmReplace());
    if (!ok) return;
    const body = new FormData();
    body.append('file', fileField(file));
    await act(`/me/documents/${type}`, { method: 'PUT', body });
  };

  return (
    <Card>
      <View>
        <H2>Documents</H2>
        <Muted>JPG, PNG, WEBP or PDF, up to 10 MB each.</Muted>
      </View>
      {(shop.documents ?? []).map((doc) => (
        <UploadRow
          key={doc.type}
          done={Boolean(doc.uploadedAt)}
          title={doc.label}
          note={doc.uploadedAt ? 'Uploaded' : doc.required ? 'Required' : 'Optional'}
          actionLabel={doc.uploadedAt ? 'Replace' : 'Upload'}
          onPress={upload(doc.type)}
        />
      ))}
    </Card>
  );
}
