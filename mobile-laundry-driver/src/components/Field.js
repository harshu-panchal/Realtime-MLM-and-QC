import { forwardRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, radius } from '../theme';
import Icon from './Icon';

/** `.field`: a 13 px caption above its control, 7 px apart. */
export function Field({ label, children, style }) {
  return (
    <View style={[styles.field, style]}>
      {label != null ? <Text style={styles.label}>{label}</Text> : null}
      {children}
    </View>
  );
}

/** `.field input`: 54 px, light fill, blue border and white background when focused. */
export const Input = forwardRef(function Input({ style, onFocus, onBlur, editable = true, multiline, ...props }, ref) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={colors.muted}
      editable={editable}
      multiline={multiline}
      {...props}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      style={[
        styles.input,
        multiline && styles.multiline,
        focused && editable && styles.focused,
        !editable && styles.disabled,
        style,
      ]}
    />
  );
});

/**
 * `.field__input-wrap` + `.field__toggle`: an input that hides what is typed, with an eye
 * button on the right that shows or hides it (password and login OTP).
 */
export const SecretInput = forwardRef(function SecretInput({ showLabel, hideLabel, style, ...props }, ref) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.wrap}>
      <Input
        ref={ref}
        {...props}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.withToggle, style]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={visible ? hideLabel : showLabel}
        accessibilityState={{ selected: visible }}
        onPress={() => setVisible((v) => !v)}
        style={styles.toggle}
      >
        <Icon name={visible ? 'eyeOff' : 'eye'} size={19} strokeWidth={2} color={colors.subtle} />
      </Pressable>
    </View>
  );
});

/** A 20 px checkbox with the web's blue accent colour. */
export function CheckBox({ checked, onChange, accessibilityLabel }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: Boolean(checked) }}
      hitSlop={8}
      onPress={() => onChange(!checked)}
      style={[styles.box, checked && styles.boxOn]}
    >
      {checked ? <Icon name="check" size={14} strokeWidth={3} color={colors.white} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { gap: 7, minWidth: 0 },
  label: { fontSize: 13, fontWeight: '600', color: colors.ink },
  input: {
    width: '100%',
    height: 54,
    paddingHorizontal: 16,
    paddingVertical: 0,
    backgroundColor: colors.fill,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: radius.base,
    color: colors.ink,
    fontSize: 16,
    fontWeight: '500',
  },
  multiline: { height: 'auto', minHeight: 96, paddingVertical: 14, lineHeight: 23, textAlignVertical: 'top' },
  focused: { backgroundColor: colors.white, borderColor: colors.blue },
  disabled: { backgroundColor: colors.fill, borderColor: 'transparent', color: colors.subtle },
  wrap: { justifyContent: 'center' },
  withToggle: { paddingRight: 48 },
  toggle: {
    position: 'absolute',
    right: 6,
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  box: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#767676',
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.blue, borderColor: colors.blue },
});
