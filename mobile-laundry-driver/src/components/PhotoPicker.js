import { useEffect, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet } from 'react-native';
import { colors, radius } from '../theme';
import { takePhoto } from '../utils/pick';
import { useToast } from './Toast';
import Icon from './Icon';
import Step from './Step';

/** The web's PhotoPicker: opens the back camera and shows a thumbnail of the photo. */
export default function PhotoPicker({ step, label, photo, onSelect }) {
  const toast = useToast();

  const open = async () => {
    try {
      const file = await takePhoto();
      if (file) onSelect(file);
    } catch (err) {
      toast?.(err.message);
    }
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={photo ? 'Photo added. Retake' : label}
      onPress={open}
      style={({ pressed }) => [styles.photo, photo && styles.added, pressed && styles.pressed]}
    >
      <Step number={step} done={Boolean(photo)} style={styles.step}>
        {photo ? 'Photo added · Retake' : label}
      </Step>
      {photo ? <Thumb uri={photo.uri} /> : <Icon name="camera" size={24} color={colors.blue} />}
    </Pressable>
  );
}

/** The 44 px thumbnail pops in (`pop` animation). */
function Thumb({ uri }) {
  const [pop] = useState(() => new Animated.Value(0));
  useEffect(() => {
    pop.setValue(0);
    Animated.timing(pop, { toValue: 1, duration: 360, easing: Easing.bezier(0.22, 1.4, 0.4, 1), useNativeDriver: true }).start();
  }, [uri, pop]);
  return (
    <Animated.View style={{ transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
      <Image source={{ uri }} style={styles.thumb} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  photo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 62,
    paddingVertical: 9,
    paddingHorizontal: 14,
    backgroundColor: colors.blueSoft,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.blue,
    borderRadius: radius.base,
  },
  added: { backgroundColor: colors.successBg, borderColor: colors.green, borderStyle: 'solid' },
  pressed: { transform: [{ scale: 0.98 }] },
  step: { flex: 1 },
  thumb: { width: 44, height: 44, borderRadius: 12 },
});
