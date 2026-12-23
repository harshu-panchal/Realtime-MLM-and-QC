import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../api/client';
import { useRouter } from '../router';
import { useSession } from '../context/session';
import { colors, heroFadeGradient, layout } from '../theme';
import { isValidPhone, phoneDigits } from '../utils/utils';
import Logo from '../components/Logo';
import Icon from '../components/Icon';
import VanArt from '../components/VanArt';
import OtpFields, { useOtpRequest } from '../components/OtpFields';
import { DriverAuthLegalBar } from '../components/DriverPolicies';
import { Field, Input, SecretInput } from '../components/Field';
import { FormError } from '../components/Bits';
import { Button } from '../components/Button';
import { Spinner } from '../components/Spinner';

// Same key as the web's localStorage entry.
const PHONE_KEY = 'freshfold-driver-phone';
// The mobile number box takes exactly 10 digits, nothing else.
const tenDigits = (value) => String(value).replace(/\D/g, '').slice(0, 10);

/** The web's AuthScreen: login and registration share the hero and the phone + OTP form. */
export default function AuthScreen({ register = false }) {
  const { navigate, back } = useRouter();
  const { signIn } = useSession();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  // A driver a shop created directly logs in with a password instead of an OTP.
  const [usePassword, setUsePassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const otpRef = useRef(null);
  const otpRequest = useOtpRequest(phone, setError);

  // The login form starts with the number used last time on this phone.
  useEffect(() => {
    if (register) return undefined;
    let active = true;
    AsyncStorage.getItem(PHONE_KEY)
      .then((saved) => {
        if (active && saved) setPhone((current) => current || tenDigits(saved));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [register]);

  const edit = (setter) => (value) => {
    setter(value);
    setError('');
  };

  const afterLogin = (session) => {
    AsyncStorage.setItem(PHONE_KEY, phoneDigits(phone)).catch(() => {});
    const next = session.driver.status === 'approved' ? '/jobs' : '/verification';
    navigate(next, { replace: true, onUpdate: () => signIn(session) });
  };

  const handleSubmit = async () => {
    if (working.current) return undefined;
    if (register && name.trim().length < 2) return setError('Enter your full name');
    if (!isValidPhone(phone)) return setError('Enter a valid 10-digit mobile number');

    if (!register && usePassword) {
      if (!password) return setError('Enter the password your shop gave you');
      working.current = true;
      setBusy(true);
      setError('');
      try {
        const session = await api('/auth/password-login', {
          method: 'POST',
          body: { phone: phoneDigits(phone), password },
        });
        afterLogin(session);
      } catch (err) {
        setError(err.message);
        setBusy(false);
      } finally {
        working.current = false;
      }
      return undefined;
    }

    if (otp.length < 4) {
      if (otpRequest.isSent) setError('Enter the 4-digit OTP');
      // Focusing the box sends the code; if it already has focus, send it here.
      if (!otpRef.current?.isFocused?.()) otpRef.current?.focus();
      else if (!otpRequest.isSent) otpRequest.send();
      return undefined;
    }

    working.current = true;
    setBusy(true);
    setError('');
    try {
      const session = await api(register ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: { phone: phoneDigits(phone), otp, name: name.trim() },
      });
      afterLogin(session);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    } finally {
      working.current = false;
    }
    return undefined;
  };

  return (
    <KeyboardAwareScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      bottomOffset={24}
    >
      <View style={[styles.hero, { paddingTop: 24 + insets.top }]}>
        <LinearGradient
          colors={heroFadeGradient.colors}
          locations={heroFadeGradient.locations}
          start={heroFadeGradient.start}
          end={heroFadeGradient.end}
          style={StyleSheet.absoluteFill}
        />
        {register ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => back('/')}
            style={[styles.back, { top: 18 + insets.top }]}
          >
            <Icon name="back" size={22} strokeWidth={2.4} color={colors.white} />
          </Pressable>
        ) : null}
        <Logo />
        <View style={styles.tag}>
          <Text style={styles.tagText}>DRIVER</Text>
        </View>
        <DriveIn compact={register} />
      </View>

      <View style={[styles.form, { paddingBottom: 20 + insets.bottom }]}>
        <Text accessibilityRole="header" style={styles.h1}>
          {register ? 'Become a driver' : 'Welcome back'}
        </Text>
        <Text style={styles.intro}>
          {register ? 'Create your account, then verify your identity.' : 'Your pickups and deliveries, one job at a time.'}
        </Text>
        {register ? (
          <Field label="Full name">
            <Input
              autoComplete="name"
              textContentType="name"
              autoCapitalize="words"
              maxLength={60}
              placeholder="As on your driving licence"
              value={name}
              onChangeText={edit(setName)}
              returnKeyType="next"
            />
          </Field>
        ) : null}
        <Field label={register ? 'Mobile number' : 'Registered mobile number'}>
          <Input
            keyboardType="number-pad"
            autoComplete="tel-national"
            textContentType="telephoneNumber"
            maxLength={10}
            placeholder="10-digit mobile number"
            value={phone}
            onChangeText={(value) => edit(setPhone)(tenDigits(value))}
          />
        </Field>
        {!register && usePassword ? (
          <Field label="Password from your shop">
            <SecretInput
              showLabel="Show password"
              hideLabel="Hide password"
              autoComplete="current-password"
              textContentType="password"
              maxLength={40}
              placeholder="Password your shop gave you"
              value={password}
              onChangeText={edit(setPassword)}
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
            />
          </Field>
        ) : (
          <OtpFields otp={otp} onChange={edit(setOtp)} request={otpRequest} inputRef={otpRef} onSubmitEditing={handleSubmit} />
        )}
        {error ? <FormError>{error}</FormError> : null}
        <Button variant="primary" disabled={busy} onPress={handleSubmit} style={styles.submit} textStyle={styles.submitText}>
          {busy ? <Spinner /> : register ? 'Register' : 'Log in'}
        </Button>
        {!register ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setUsePassword((v) => !v);
              setError('');
            }}
            style={styles.switch}
          >
            <Text style={styles.switchText}>
              {usePassword ? 'Log in with OTP instead' : 'Log in with a password from your shop instead'}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => navigate(register ? '/' : '/register', { transition: register ? 'back' : 'forward' })}
          style={styles.switch}
        >
          <Text style={styles.switchText}>
            {register ? 'Already registered? Log in' : 'New driver? Register and get verified'}
          </Text>
        </Pressable>
        <DriverAuthLegalBar />
      </View>
    </KeyboardAwareScrollView>
  );
}

/** The van drives in once (800 ms, after 150 ms); its wheels and speed lines keep moving. */
function DriveIn({ compact }) {
  const [drive] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(drive, {
      toValue: 1,
      duration: 800,
      delay: 150,
      easing: Easing.bezier(0.22, 0.8, 0.3, 1),
      useNativeDriver: true,
    }).start();
  }, [drive]);
  const width = compact ? 150 : 230;
  const height = compact ? 140 : 216;
  return (
    <Animated.View
      style={{
        width,
        height,
        opacity: drive.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }),
        transform: [{ translateX: drive.interpolate({ inputRange: [0, 1], outputRange: [-1.2 * width, 0] }) }],
      }}
    >
      <VanArt width={width} height={height} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  content: { flexGrow: 1, width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center' },
  hero: {
    flexGrow: 1,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    overflow: 'hidden',
  },
  back: {
    position: 'absolute',
    left: 16,
    zIndex: 1,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  tag: {
    marginTop: 8,
    paddingVertical: 4,
    paddingHorizontal: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 20,
  },
  tagText: { color: colors.white, fontSize: 11.5, fontWeight: '700', letterSpacing: 2 },
  form: { gap: 14, paddingTop: 14, paddingHorizontal: 20 },
  h1: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5, textAlign: 'center', color: colors.ink },
  intro: { marginTop: -8, marginBottom: 6, color: colors.subtle, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  submit: { minHeight: 55 },
  submitText: { fontSize: 15 },
  switch: { minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  switchText: { color: colors.blue, fontSize: 13, fontWeight: '700', textAlign: 'center' },
});
