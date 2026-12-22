import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import Svg, { Defs, RadialGradient, Circle, Stop } from 'react-native-svg';
import { ArrowRight } from 'lucide-react-native';
import { api } from '../api/client';
import { colors, heroGradient, layout, radius, shadows } from '../theme';
import { Segment } from '../components/Segment';
import { Field, Input, PasswordInput } from '../components/Field';
import { Message } from '../components/Message';
import { Button } from '../components/Buttons';

const LOGO = require('../../assets/rlogo.png');

/**
 * Keeps only the 10 digits of an Indian mobile number. A pasted number with +91 or a
 * leading 0 keeps its last 10 digits; typing stops at 10.
 */
const tenDigits = (value) => {
  const digits = String(value).replace(/\D/g, '');
  if (digits.length > 10 && (digits.startsWith('91') || digits.startsWith('0'))) return digits.slice(-10);
  return digits.slice(0, 10);
};

/** Log in with phone + password, or register a shop (name, phone, password, then OTP). */
export default function Auth({ onSignedIn }) {
  const insets = useSafeAreaInsets();
  const [register, setRegister] = useState(false);
  const [form, setForm] = useState({ ownerName: '', phone: '', otp: '', password: '', confirmPassword: '' });
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState({ text: '', error: false });
  const [busy, setBusy] = useState(false);

  const say = (text, error = false) => setMessage({ text, error });

  const bind = (name) => ({
    value: form[name],
    onChangeText: (text) => {
      const value = name === 'phone' ? tenDigits(text) : text;
      setForm((f) => ({ ...f, [name]: value }));
      // A code sent to one number is no use for another.
      if (name === 'phone' && sent) {
        setSent(false);
        setForm((f) => ({ ...f, otp: '' }));
      }
      say('');
    },
  });

  /** The checks the web form's required/minLength/pattern attributes make before sending. */
  const invalid = () => {
    if (register && form.ownerName.trim().length < 2) return 'Enter your full name';
    if (form.phone.length !== 10) return 'Enter a 10-digit mobile number';
    if (register && !sent && !form.password) return 'Password must be at least 6 characters';
    if (register && !sent && !form.confirmPassword) return 'Passwords do not match';
    if (register && sent && !/^\d{4}$/.test(form.otp)) return 'Enter the 4-digit OTP';
    if (!register && !form.password) return 'Enter the password';
    return '';
  };

  const submit = async () => {
    if (busy) return;
    const problem = invalid();
    if (problem) return say(problem, true);
    setBusy(true);
    say('');
    try {
      if (!register) {
        // Returning shops log in with their phone and password, no OTP.
        const data = await api('/auth/login', { method: 'POST', body: { phone: form.phone, password: form.password } });
        onSignedIn(data);
        return undefined;
      }
      if (!sent) {
        if (form.password.length < 6) {
          say('Password must be at least 6 characters', true);
          setBusy(false);
          return undefined;
        }
        if (form.password !== form.confirmPassword) {
          say('Passwords do not match', true);
          setBusy(false);
          return undefined;
        }
        const data = await api('/auth/otp', { method: 'POST', body: { phone: form.phone } });
        setSent(true);
        say(data.demoOtp ? `Demo OTP: ${data.demoOtp}` : 'OTP sent to your mobile.');
      } else {
        const data = await api('/auth/register', { method: 'POST', body: form });
        onSignedIn(data);
        return undefined;
      }
    } catch (err) {
      say(err.message, true);
    }
    setBusy(false);
    return undefined;
  };

  const choose = (value) => {
    setRegister(value);
    setSent(false);
    say('');
    setForm((f) => ({ ...f, otp: '', password: '', confirmPassword: '' }));
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <KeyboardAwareScrollView
        style={styles.screen}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        <View style={styles.auth}>
          <View style={[styles.hero, { paddingTop: 40 + insets.top }]}>
            <LinearGradient
              colors={heroGradient.colors}
              locations={heroGradient.locations}
              start={heroGradient.start}
              end={heroGradient.end}
              style={StyleSheet.absoluteFill}
            />
            <Glow size={220} style={styles.heroGlow} opacity={0.16} />
            <View style={styles.logoBox}>
              <Image source={LOGO} style={styles.logo} resizeMode="contain" accessibilityLabel="Realtime" />
            </View>
            <Text style={styles.heroTitle} accessibilityRole="header">
              Grow your laundry business
            </Text>
            <Text style={styles.heroText}>Get orders from customers near your shop.</Text>
          </View>

          <View style={[styles.sheet, { paddingBottom: 32 + insets.bottom }]}>
            <Segment
              accessibilityLabel="Account"
              items={[
                [false, 'Log in'],
                [true, 'Register shop'],
              ]}
              value={register}
              onChange={choose}
            />

            <View style={styles.form}>
              {register && (
                <Field label="Your name">
                  <Input maxLength={60} placeholder="Full name" autoComplete="name" textContentType="name" {...bind('ownerName')} />
                </Field>
              )}
              <Field label="Mobile number">
                <View style={styles.phone}>
                  <View style={styles.prefix}>
                    <Text style={styles.prefixText}>+91</Text>
                  </View>
                  <Input
                    style={styles.flex}
                    keyboardType="number-pad"
                    maxLength={14}
                    placeholder="10-digit number"
                    autoComplete="tel-national"
                    {...bind('phone')}
                  />
                </View>
              </Field>

              {register && !sent && (
                <>
                  <Field label="Create password">
                    <PasswordInput
                      maxLength={40}
                      placeholder="At least 6 characters"
                      autoComplete="new-password"
                      {...bind('password')}
                    />
                  </Field>
                  <Field label="Confirm password">
                    <PasswordInput
                      maxLength={40}
                      placeholder="Re-enter password"
                      autoComplete="new-password"
                      {...bind('confirmPassword')}
                    />
                  </Field>
                </>
              )}

              {register && sent && (
                <Field label="4-digit OTP">
                  <Input
                    autoFocus
                    style={styles.otp}
                    keyboardType="number-pad"
                    autoComplete="sms-otp"
                    textContentType="oneTimeCode"
                    maxLength={4}
                    placeholder="••••"
                    {...bind('otp')}
                  />
                </Field>
              )}

              {!register && (
                <Field label="Password">
                  <PasswordInput
                    maxLength={40}
                    placeholder="Your password"
                    autoComplete="current-password"
                    onSubmitEditing={submit}
                    {...bind('password')}
                  />
                </Field>
              )}

              {message.text ? <Message kind={message.error ? 'alert' : 'info'}>{message.text}</Message> : null}
              <Button
                cta
                icon={busy ? undefined : ArrowRight}
                iconAfter
                label={busy ? 'Please wait…' : !register ? 'Log in' : !sent ? 'Send OTP' : 'Create account'}
                disabled={busy}
                onPress={submit}
              />
            </View>
          </View>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

/** The soft white circle in the hero's top-right corner. */
export function Glow({ size, style, opacity }) {
  return (
    <Svg width={size} height={size} style={style} pointerEvents="none">
      <Defs>
        <RadialGradient id="g" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#ffffff" stopOpacity={opacity} />
          <Stop offset="0.7" stopColor="#ffffff" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Circle cx={size / 2} cy={size / 2} r={size / 2} fill="url(#g)" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  scroll: { flexGrow: 1 },
  auth: { flex: 1, width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center', backgroundColor: colors.white },
  hero: { gap: 10, paddingHorizontal: 24, paddingBottom: 56, overflow: 'hidden' },
  heroGlow: { position: 'absolute', top: -60, right: -60 },
  logoBox: {
    width: 56,
    height: 56,
    marginBottom: 8,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.20)',
  },
  logo: { width: 48, height: 32 },
  heroTitle: { color: colors.white, fontSize: 28, lineHeight: 35, fontWeight: '800', letterSpacing: -0.56, maxWidth: 240 },
  heroText: { color: colors.white, opacity: 0.85, fontSize: 14, lineHeight: 21 },
  sheet: {
    flex: 1,
    gap: 22,
    marginTop: -28,
    borderTopLeftRadius: radius.auth,
    borderTopRightRadius: radius.auth,
    paddingTop: 22,
    paddingHorizontal: 20,
    backgroundColor: colors.white,
    boxShadow: shadows.authSheet,
  },
  form: { gap: 12 },
  phone: { flexDirection: 'row', gap: 8 },
  prefix: {
    paddingHorizontal: 14,
    borderRadius: radius.field,
    backgroundColor: colors.field,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prefixText: { fontSize: 15, fontWeight: '700', color: colors.ink },
  flex: { flex: 1 },
  otp: { textAlign: 'center', fontSize: 22, fontWeight: '800', letterSpacing: 13 },
});
