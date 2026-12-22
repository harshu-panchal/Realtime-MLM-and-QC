import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, ChevronDown } from 'lucide-react-native';
import { colors, radius, shadows } from '../theme';
import { onTouch } from '../touch';
import { useBackHandler } from '../hooks/useBackHandler';

/**
 * The web's custom dropdown (laundry-seller/Select.jsx): the list opens below the field in
 * the page flow. `options` is `{ value: label }`; `disabledValues` are shown but cannot be
 * picked. A touch outside or the back button closes it.
 */
export function Select({
  label,
  value,
  options,
  placeholder = 'Choose',
  disabled = false,
  loading = false,
  emptyText = 'No options available',
  disabledValues = [],
  onChange,
  style,
}) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const isOpen = open && !disabled && !loading;
  const blocked = new Set(disabledValues);

  useEffect(() => {
    if (!isOpen) return undefined;
    return onTouch(({ x, y }) => {
      root.current?.measureInWindow((left, top, width, height) => {
        const inside = x >= left && x <= left + width && y >= top && y <= top + height;
        if (!inside) setOpen(false);
      });
    });
  }, [isOpen]);

  useBackHandler(() => setOpen(false), isOpen);

  const displayLabel = loading ? 'Loading…' : (options[value] ?? placeholder);
  const entries = Object.entries(options);
  const showingPlaceholder = !options[value] && !loading;

  return (
    <View ref={root} style={[styles.root, style]} collapsable={false}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${displayLabel}`}
        accessibilityState={{ expanded: isOpen, disabled: Boolean(disabled || loading) }}
        disabled={disabled || loading}
        onPress={() => setOpen(!open)}
        style={[styles.field, isOpen && styles.fieldOpen, (disabled || loading) && styles.fieldDisabled]}
      >
        <Text numberOfLines={1} style={[styles.value, showingPlaceholder && styles.placeholder]}>
          {displayLabel}
        </Text>
        <View style={isOpen && styles.flip}>
          <ChevronDown size={18} color={colors.muted} strokeWidth={2} />
        </View>
      </Pressable>
      {isOpen && (
        <View style={styles.list} accessibilityLabel={label}>
          {entries.length === 0 ? (
            <Text style={styles.empty}>{emptyText}</Text>
          ) : (
            entries.map(([id, text]) => {
              const off = blocked.has(id);
              const on = id === value;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, disabled: off }}
                  disabled={off}
                  onPress={() => {
                    if (off) return;
                    setOpen(false);
                    if (id !== value) onChange(id);
                  }}
                  style={({ pressed }) => [
                    styles.option,
                    on && styles.optionOn,
                    pressed && !on && styles.optionPressed,
                    off && styles.optionOff,
                  ]}
                >
                  <Text style={[styles.optionText, on && styles.optionTextOn]}>{text}</Text>
                  {on ? <Check size={16} color={colors.blueDark} strokeWidth={2} /> : null}
                </Pressable>
              );
            })
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { minWidth: 0 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    width: '100%',
    height: 46,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.field,
    paddingHorizontal: 14,
    backgroundColor: colors.field,
  },
  fieldOpen: { borderColor: colors.blue, backgroundColor: colors.white, boxShadow: shadows.focus },
  fieldDisabled: { opacity: 0.65 },
  value: { flex: 1, fontSize: 15, fontWeight: '500', color: colors.ink },
  placeholder: { color: colors.muted },
  flip: { transform: [{ rotate: '180deg' }] },
  list: {
    gap: 2,
    marginTop: 6,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    padding: 6,
    backgroundColor: colors.white,
    boxShadow: shadows.lg,
  },
  empty: { paddingVertical: 10, paddingHorizontal: 12, color: colors.muted, fontSize: 13 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 40,
    borderRadius: radius.md,
    paddingHorizontal: 10,
  },
  optionOn: { backgroundColor: colors.blueSoft },
  optionPressed: { backgroundColor: colors.field },
  optionOff: { opacity: 0.55 },
  optionText: { flex: 1, fontSize: 14, fontWeight: '500', color: colors.ink },
  optionTextOn: { color: colors.blueDark, fontWeight: '700' },
});
