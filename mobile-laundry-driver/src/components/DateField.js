import { Pressable, StyleSheet, Text } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors, radius } from '../theme';

const pad = (n) => String(n).padStart(2, '0');
/** "2027-04-12" ↔ Date, in local time, like the browser's date input. */
const toDate = (day) => {
  const [y, m, d] = String(day || '').split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
};
const toDay = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** How Chrome on Android shows a date input's value: dd/mm/yyyy. */
const shown = (day) => {
  const date = toDate(day);
  return date ? `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}` : 'dd/mm/yyyy';
};

/** `<input type="date">`: opens Android's date picker. `value`, `min`, `max` are "YYYY-MM-DD". */
export function DateField({ label, value, min, max, onChange, disabled = false }) {
  const open = () => {
    DateTimePickerAndroid.open({
      value: toDate(value) ?? toDate(max) ?? toDate(min) ?? new Date(),
      mode: 'date',
      minimumDate: toDate(min) ?? undefined,
      maximumDate: toDate(max) ?? undefined,
      onValueChange: (_event, date) => {
        if (date) onChange(toDay(date));
      },
    });
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ? shown(value) : 'not set'}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={open}
      style={styles.field}
    >
      <Text style={[styles.value, !value && styles.placeholder, disabled && styles.disabled]}>{shown(value)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: {
    justifyContent: 'center',
    width: '100%',
    height: 54,
    paddingHorizontal: 16,
    backgroundColor: colors.fill,
    borderRadius: radius.base,
  },
  value: { fontSize: 16, fontWeight: '500', color: colors.ink },
  placeholder: { color: colors.muted },
  disabled: { color: colors.subtle },
});
