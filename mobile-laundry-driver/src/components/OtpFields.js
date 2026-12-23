import { useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { api } from '../api/client';
import { colors } from '../theme';
import { isValidPhone, phoneDigits } from '../utils/utils';
import { Field, SecretInput } from './Field';

/** The web's useOtpRequest: sends the login OTP and remembers which number it went to. */
export function useOtpRequest(phone, setError) {
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const busy = useRef(false);

  const send = async () => {
    const number = phoneDigits(phone);
    if (!isValidPhone(phone) || busy.current) return;
    busy.current = true;
    setSending(true);
    setError('');
    try {
      const { demoOtp } = await api('/auth/otp', { method: 'POST', body: { phone: number } });
      setSentTo(number);
      setNotice(demoOtp ? `Demo mode: no SMS is sent. Use ${demoOtp}.` : 'OTP sent by SMS.');
    } catch (err) {
      // "Just sent" means an earlier code is still valid.
      if (err.status === 429) setSentTo(number);
      setError(err.message);
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  const isSent = sentTo !== '' && sentTo === phoneDigits(phone);
  return { send, sending, isSent, notice: isSent ? notice : '' };
}

/** The OTP box (hidden like a password, with the eye button) and the "OTP sent" notice. */
export default function OtpFields({ otp, onChange, request, inputRef, onSubmitEditing }) {
  return (
    <>
      <Field label="OTP">
        <SecretInput
          ref={inputRef}
          showLabel="Show OTP"
          hideLabel="Hide OTP"
          keyboardType="number-pad"
          autoComplete="sms-otp"
          textContentType="oneTimeCode"
          maxLength={4}
          placeholder="4-digit code"
          value={otp}
          // Asking for the code as soon as the driver reaches this box.
          onFocus={() => !request.isSent && request.send()}
          onChangeText={(value) => onChange(value.replace(/\D/g, ''))}
          returnKeyType="done"
          onSubmitEditing={onSubmitEditing}
        />
      </Field>
      {request.isSent ? (
        <Text style={styles.notice} accessibilityLiveRegion="polite">
          {request.notice}{' '}
          <Text
            accessibilityRole="button"
            style={[styles.resend, request.sending && styles.disabled]}
            onPress={request.sending ? undefined : request.send}
          >
            Resend OTP
          </Text>
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  notice: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: colors.successBg,
    borderRadius: 14,
    overflow: 'hidden',
    color: colors.successInk,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 18,
  },
  resend: { fontWeight: '700', textDecorationLine: 'underline' },
  disabled: { opacity: 0.5 },
});
