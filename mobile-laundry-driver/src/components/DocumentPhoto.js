import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSession } from '../context/session';
import { colors, radius } from '../theme';
import { chooseFile, takePhoto } from '../utils/pick';
import Icon from './Icon';

const MAX_BYTES = 10 * 1024 * 1024;

/** Something to show for the chosen file, or for the one already on the server. */
function usePreview(file, savedPath) {
  const { request } = useSession();
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    let active = true;
    // A new file or path replaces the old preview at once.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreview(file ? { uri: file.uri, isImage: (file.type || '').startsWith('image/') } : null);
    // The preview is a convenience, so the form still works if it cannot load.
    if (!file && savedPath) {
      request(savedPath, { file: true })
        .then((saved) => active && setPreview(saved))
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [file, savedPath, request]);

  return preview;
}

/**
 * The web's DocumentPhoto: one side of a document. Without `onSelect` it only shows what
 * was uploaded. `camera="user"` opens the front camera for the selfie; otherwise the
 * driver picks the camera or a photo/PDF file.
 */
export default function DocumentPhoto({ label, file, savedPath, camera, onSelect, onError, tall = false, style }) {
  const preview = usePreview(file, savedPath);
  const added = Boolean(file || savedPath);

  const pick = async () => {
    try {
      const chosen = camera ? await takePhoto({ front: camera === 'user' }) : await chooseFile({ allowPdf: true });
      if (!chosen) return;
      if (chosen.size > MAX_BYTES) onError?.('The file must be smaller than 10 MB');
      else onSelect(chosen);
    } catch (err) {
      onError?.(err.message);
    }
  };

  const body = (
    <>
      {preview?.isImage ? (
        <Image source={{ uri: preview.uri }} style={[styles.media, tall && styles.tall, styles.image]} resizeMode="contain" accessibilityLabel={label} />
      ) : null}
      {preview && !preview.isImage ? (
        <View style={[styles.media, tall && styles.tall, styles.empty]}>
          <Icon name="file" size={30} color={colors.blue} />
          <Text style={styles.emptyText}>PDF added</Text>
        </View>
      ) : null}
      {!preview ? (
        <View style={[styles.media, tall && styles.tall, styles.empty]}>
          <Icon name="camera" size={30} color={colors.blue} />
          <Text style={styles.emptyText}>{added ? 'Loading…' : onSelect ? 'Tap to add' : 'Not added'}</Text>
        </View>
      ) : null}
      <View style={styles.label}>
        <Text style={styles.labelText}>{label}</Text>
        {onSelect && added ? <Text style={styles.change}>Change</Text> : null}
      </View>
    </>
  );

  const frame = [styles.capture, added && styles.added, style];
  if (!onSelect) return <View style={frame}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={pick} style={({ pressed }) => [frame, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  capture: {
    overflow: 'hidden',
    backgroundColor: colors.blueSoft,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.blue,
    borderRadius: radius.base,
  },
  added: { backgroundColor: colors.fill, borderStyle: 'solid', borderColor: colors.border },
  pressed: { opacity: 0.85 },
  media: { width: '100%', height: 130 },
  tall: { height: 230 },
  image: { backgroundColor: '#17181c' },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  emptyText: { color: colors.blue, fontSize: 12.5, fontWeight: '700' },
  label: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    backgroundColor: colors.white,
  },
  labelText: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
  change: { color: colors.blue, fontSize: 12.5, fontWeight: '700' },
});
