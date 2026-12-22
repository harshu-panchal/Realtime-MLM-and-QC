import { forwardRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Check, Eye, EyeOff } from 'lucide-react-native';
import { colors, radius, shadows } from '../theme';

/** `.ls-form label`: a caption above its control, 6 px apart. */
export function Field({ label, children, style, error }) {
  return (
    <View style={[styles.field, style]}>
      {label != null ? <Text style={styles.label}>{label}</Text> : null}
      {children}
      {error ? <FieldError>{error}</FieldError> : null}
    </View>
  );
}

/** `.ls-field-error` */
export function FieldError({ children }) {
  return <Text style={styles.error}>{children}</Text>;
}

/** `.ls-form input`: 46 px, field background, blue ring when focused. */
export const Input = forwardRef(function Input({ style, onFocus, onBlur, editable = true, multiline, ...props }, ref) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={colors.mutedSoft}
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
      style={[styles.input, multiline && styles.multiline, focused && styles.focused, !editable && styles.disabled, style]}
    />
  );
});

/** A password box with an eye button that shows or hides what was typed. */
export function PasswordInput({ style, ...props }) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.password}>
      <Input
        {...props}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.passwordInput, style]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={visible ? 'Hide password' : 'Show password'}
        accessibilityState={{ selected: visible }}
        hitSlop={6}
        onPress={() => setVisible((v) => !v)}
        style={styles.eye}
      >
        {visible ? (
          <EyeOff size={18} color={colors.muted} strokeWidth={2} />
        ) : (
          <Eye size={18} color={colors.muted} strokeWidth={2} />
        )}
      </Pressable>
    </View>
  );
}

/** A checkbox in the web's default look. */
export function CheckBox({ checked, onChange, disabled, accessibilityLabel, size = 20 }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: Boolean(checked), disabled: Boolean(disabled) }}
      disabled={disabled}
      hitSlop={8}
      onPress={() => onChange(!checked)}
      style={[
        styles.box,
        { width: size, height: size },
        checked && styles.boxOn,
        disabled && styles.boxDisabled,
      ]}
    >
      {checked ? <Check size={size - 6} color={colors.white} strokeWidth={3} /> : null}
    </Pressable>
  );
}

/** A radio button. */
export function Radio({ checked, onPress, accessibilityLabel }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: Boolean(checked) }}
      hitSlop={8}
      onPress={onPress}
      style={[styles.radio, checked && styles.radioOn]}
    >
      {checked ? <View style={styles.radioDot} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 13, lineHeight: 19.5, fontWeight: '600', color: colors.ink },
  error: { color: colors.red, fontSize: 12, fontWeight: '600' },
  input: {
    width: '100%',
    minWidth: 0,
    height: 46,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.field,
    paddingHorizontal: 14,
    paddingVertical: 0,
    backgroundColor: colors.field,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '500',
  },
  multiline: { height: 'auto', minHeight: 64, paddingVertical: 10, textAlignVertical: 'top' },
  focused: { borderColor: colors.blue, backgroundColor: colors.white, boxShadow: shadows.focus },
  disabled: { opacity: 0.6 },
  password: { justifyContent: 'center' },
  passwordInput: { paddingRight: 48 },
  eye: {
    position: 'absolute',
    right: 4,
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  box: {
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#767676',
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  boxDisabled: { opacity: 0.4 },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#767676',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  radioOn: { borderColor: colors.blue },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.blue },
});
