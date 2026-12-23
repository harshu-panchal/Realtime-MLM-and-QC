import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from '../router';
import { useSession } from '../context/session';
import { useResource } from '../hooks/useResource';
import { colors, radius } from '../theme';
import { plural } from '../utils/utils';
import { STATE_TEXT, STEPS, isStepDone, stepStatus } from '../utils/verification';
import Header from '../components/Header';
import Icon from '../components/Icon';
import LoadState from '../components/LoadState';
import { useToast } from '../components/Toast';
import { Badge, FormError, Status } from '../components/Bits';
import { Button } from '../components/Button';
import { CheckBox } from '../components/Field';
import { Screen, ScreenFooter, ScreenScroll, Stagger } from '../components/Screen';

/** The web's Verification: what is done, what is left and what was rejected. */
export default function Verification() {
  // Refreshes, so the admin's decisions appear while the screen is open.
  const { error, reload } = useResource('/me', { interval: 10_000 });
  const { driver } = useSession();

  return (
    <Screen>
      <Header title="Verification" />
      {driver ? (
        <Checklist driver={driver} />
      ) : (
        <ScreenScroll safeBottom>
          <LoadState inScroll error={error} onRetry={reload} />
        </ScreenScroll>
      )}
    </Screen>
  );
}

const ROW = {
  red: { row: { backgroundColor: colors.errorBg, borderColor: colors.errorLine }, icon: colors.error, iconBg: colors.white },
  green: { row: null, icon: colors.white, iconBg: colors.green },
};

function Checklist({ driver }) {
  const { request } = useSession();
  const { navigate } = useRouter();
  const showToast = useToast();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);

  const { state, note } = driver.verification;
  const status = STATE_TEXT[state];
  const done = STEPS.filter((step) => isStepDone(driver, step.id)).length;
  const canSubmit = driver.status === 'pending' && (state === 'draft' || state === 'changes_requested');
  const ready = done === STEPS.length;

  const submit = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await request('/me/submit', { method: 'POST', body: { consent } });
      showToast('Sent for verification');
      navigate('/jobs', { replace: true, transition: 'back' });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    } finally {
      sending.current = false;
    }
  };

  return (
    <>
      <ScreenScroll safeBottom={!canSubmit}>
        <Stagger>
          <Status tone={status.tone} title={status.title} note={note} text={status.text} />

          <View style={styles.stepsHead}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Your steps
            </Text>
            <Text style={styles.stepsCount}>
              {done} of {STEPS.length} done
            </Text>
          </View>
          <Progress value={done} max={STEPS.length} done={ready} />

          <View style={styles.steps}>
            {STEPS.map((step) => {
              const { tone, label, detail } = stepStatus(driver, step);
              const look = ROW[tone];
              return (
                <Pressable
                  key={step.id}
                  accessibilityRole="link"
                  onPress={() => navigate(`/verification/${step.id}`)}
                  style={({ pressed }) => [styles.stepRow, look?.row, pressed && styles.pressedRow]}
                >
                  <View style={[styles.stepIcon, look && { backgroundColor: look.iconBg }]}>
                    <Icon name={tone === 'green' ? 'check' : step.icon} color={look?.icon ?? colors.blue} />
                  </View>
                  <View style={styles.stepText}>
                    <Text style={styles.stepTitle}>{step.label}</Text>
                    <Text style={styles.stepDetail}>{detail}</Text>
                  </View>
                  <Badge tone={tone} style={[styles.badge, tone === 'red' && styles.badgeOnRed]}>
                    {label}
                  </Badge>
                  <Icon name="chevron" size={16} strokeWidth={2.4} color={colors.muted} />
                </Pressable>
              );
            })}
          </View>
        </Stagger>
      </ScreenScroll>

      {canSubmit ? (
        <ScreenFooter>
          <View style={styles.submit}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent((v) => !v)} style={styles.consent}>
              <CheckBox checked={consent} onChange={setConsent} accessibilityLabel="I agree" />
              <Text style={styles.consentText}>
                My details and documents are true and belong to me. I agree to them being checked.
              </Text>
            </Pressable>
            {error ? <FormError>{error}</FormError> : null}
            <Button variant="ink" large disabled={!ready || !consent || busy} onPress={submit}>
              {ready ? 'Submit for verification' : `${plural(STEPS.length - done, 'step')} left`}
            </Button>
          </View>
        </ScreenFooter>
      ) : null}
    </>
  );
}

/** `.progress`: a 5 px bar that grows in (blue, green when every step is done). */
function Progress({ value, max, done }) {
  const [grow] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(0);
  useEffect(() => {
    Animated.timing(grow, { toValue: value / max, duration: 600, easing: Easing.bezier(0.22, 0.8, 0.3, 1), useNativeDriver: false }).start();
  }, [value, max, grow]);
  return (
    <View
      style={styles.progress}
      accessibilityRole="progressbar"
      accessibilityLabel="Verification progress"
      accessibilityValue={{ min: 0, max, now: value }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <Animated.View
        style={[styles.progressFill, done && styles.progressDone, { width: grow.interpolate({ inputRange: [0, 1], outputRange: [0, width] }) }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stepsHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  sectionTitle: { marginTop: 18, marginBottom: 10, fontSize: 15, fontWeight: '700', color: colors.ink },
  stepsCount: { color: colors.subtle, fontSize: 12.5, fontWeight: '600' },
  progress: { height: 5, marginBottom: 12, overflow: 'hidden', backgroundColor: colors.fillStrong, borderRadius: 3 },
  progressFill: { height: '100%', backgroundColor: colors.blue, borderRadius: 3 },
  progressDone: { backgroundColor: colors.green },
  steps: { gap: 10 },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 70,
    paddingVertical: 11,
    paddingHorizontal: 14,
    backgroundColor: colors.fill,
    borderWidth: 1.5,
    borderColor: 'transparent',
    borderRadius: radius.base,
  },
  pressedRow: { transform: [{ scale: 0.98 }] },
  stepIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { flex: 1, minWidth: 0 },
  stepTitle: { fontSize: 13.5, fontWeight: '700', color: colors.ink },
  stepDetail: { color: colors.subtle, fontSize: 12, fontWeight: '500' },
  badge: { alignSelf: 'center' },
  badgeOnRed: { backgroundColor: colors.white },
  submit: { gap: 12 },
  consent: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  consentText: { flex: 1, color: colors.subtle, fontSize: 12.5, fontWeight: '500', lineHeight: 18 },
});
