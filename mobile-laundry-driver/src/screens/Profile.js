import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from '../router';
import { useSession } from '../context/session';
import { useDriverLocation } from '../context/location';
import { useResource } from '../hooks/useResource';
import { avatarGradient, colors, radius } from '../theme';
import { initials, spacedPhone } from '../utils/utils';
import { STATE_TEXT, VEHICLE_TYPES, approvedAlerts, fullDate } from '../utils/verification';
import Header from '../components/Header';
import Icon from '../components/Icon';
import LoadState from '../components/LoadState';
import { Card, SectionTitle, Status } from '../components/Bits';
import { TextButton } from '../components/Button';
import { Screen, ScreenScroll, Stagger } from '../components/Screen';

export default function Profile() {
  const { data, error, reload } = useResource('/me');
  const { driver } = useSession();

  return (
    <Screen>
      <Header title="My profile" />
      {driver ? (
        <ProfileDetails driver={driver} />
      ) : (
        <ScreenScroll safeBottom>
          <LoadState inScroll error={data ? null : error} onRetry={reload} />
        </ScreenScroll>
      )}
    </Screen>
  );
}

/** `.step-row` colours by verification state. */
const ROW_TONES = {
  red: { row: { backgroundColor: colors.errorBg, borderColor: colors.errorLine }, icon: { backgroundColor: colors.white }, iconColor: colors.error },
  green: { row: null, icon: { backgroundColor: colors.green }, iconColor: colors.white },
};

function ProfileDetails({ driver }) {
  const { navigate } = useRouter();
  const { signOut } = useSession();
  const { accountLocation, refreshAccountLocation } = useDriverLocation();
  const [leaving, setLeaving] = useState(false);
  const { vehicle, personal, licence } = driver;
  const alerts = driver.status === 'approved' ? approvedAlerts(driver) : [];
  const status = STATE_TEXT[driver.verification.state];
  const tone = ROW_TONES[status.tone];
  const currentLoc = driver.currentLocation;

  useEffect(() => {
    if (accountLocation.status === 'idle') refreshAccountLocation();
  }, [accountLocation.status, refreshAccountLocation]);

  const rows = [
    ['Vehicle', VEHICLE_TYPES.find((v) => v.id === vehicle.type)?.label],
    ['Number plate', vehicle.plate],
    ['Licence valid until', licence.expiresOn && fullDate(licence.expiresOn)],
    ['Date of birth', personal.dob && fullDate(personal.dob)],
    ['Address', personal.complete && `${personal.address}, ${personal.city} ${personal.pincode}`],
    ['Emergency contact', personal.emergencyPhone && `+91 ${spacedPhone(personal.emergencyPhone)}`],
  ].filter(([, value]) => value);

  const logOut = async () => {
    if (leaving) return;
    setLeaving(true);
    // Clearing the session sends the app back to the login screen.
    await signOut();
  };

  return (
    <ScreenScroll safeBottom>
      <Stagger>
        <View style={styles.profile}>
          <View style={styles.avatar}>
            <LinearGradient
              colors={avatarGradient.colors}
              locations={avatarGradient.locations}
              start={avatarGradient.start}
              end={avatarGradient.end}
              style={[StyleSheet.absoluteFill, styles.avatarBg]}
            />
            <Text style={styles.avatarText}>{initials(driver.name)}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.name}>{driver.name}</Text>
            <Text style={styles.phone}>+91 {spacedPhone(driver.phone)}</Text>
          </View>
        </View>

        {alerts.map((alert) => (
          <Status key={alert.text} tone={alert.tone} compact text={alert.text} />
        ))}

        <Pressable
          accessibilityRole="link"
          onPress={() => navigate('/verification')}
          style={({ pressed }) => [styles.stepRow, tone?.row, pressed && styles.pressedRow]}
        >
          <View style={[styles.stepIcon, tone?.icon]}>
            <Icon name="shield" color={tone?.iconColor ?? colors.blue} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.stepTitle}>Identity verification</Text>
            <Text style={styles.stepText}>{status.title}</Text>
          </View>
          <Icon name="chevron" size={16} strokeWidth={2.4} color={colors.muted} />
        </Pressable>

        <Card style={styles.locCard}>
          <View style={styles.locHead}>
            <View style={styles.locTitle}>
              <Icon name="pin" size={18} color={colors.blue} />
              <Text style={styles.locTitleText}>Current location</Text>
            </View>
            <TextButton disabled={accountLocation.status === 'detecting'} onPress={refreshAccountLocation}>
              {accountLocation.status === 'detecting' ? 'Detecting…' : 'Refresh'}
            </TextButton>
          </View>
          {currentLoc ? (
            <>
              {currentLoc.address ? <Text style={styles.locLine}>{currentLoc.address}</Text> : null}
              <Text style={styles.locMeta}>{[currentLoc.area, currentLoc.city].filter(Boolean).join(' · ')}</Text>
              <Text style={styles.locMeta}>
                GPS: {currentLoc.lat.toFixed(5)}, {currentLoc.lng.toFixed(5)}
              </Text>
            </>
          ) : (
            <Text style={styles.locMeta}>
              {accountLocation.status === 'detecting'
                ? 'Fetching your current GPS location…'
                : accountLocation.error || 'Location not detected yet.'}
            </Text>
          )}
          {currentLoc && accountLocation.status === 'error' && accountLocation.error ? (
            <Text style={styles.error}>{accountLocation.error}</Text>
          ) : null}
        </Card>

        <SectionTitle>Details</SectionTitle>
        <Card style={styles.details}>
          {rows.map(([label, value], index) => (
            <View key={label} style={[styles.detail, index > 0 && styles.detailDivider]}>
              <Text style={styles.dt}>{label}</Text>
              <Text style={styles.dd}>{value}</Text>
            </View>
          ))}
        </Card>

        <SectionTitle>Help &amp; Policies</SectionTitle>
        <Card style={styles.links}>
          <ProfileLink
            icon="phone"
            title="Driver helpline & support"
            text="Dispatch desk, WhatsApp & partner FAQs"
            onPress={() => navigate('/support?tab=support', { transition: 'forward' })}
          />
          <ProfileLink
            icon="file"
            title="Terms, conditions & privacy"
            text="Partner guidelines & location policy"
            onPress={() => navigate('/support?tab=terms', { transition: 'forward' })}
            divider
          />
          <ProfileLink
            icon="shield"
            title="Privacy Policy"
            text="How we use and protect your data"
            onPress={() => navigate('/privacy', { transition: 'forward' })}
            divider
          />
        </Card>

        <Pressable
          accessibilityRole="button"
          disabled={leaving}
          onPress={logOut}
          style={({ pressed }) => [styles.logout, pressed && styles.pressed]}
        >
          <Text style={styles.logoutText}>Log out</Text>
        </Pressable>
      </Stagger>
    </ScreenScroll>
  );
}

function ProfileLink({ icon, title, text, onPress, divider = false }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={({ pressed }) => [styles.link, divider && styles.linkDivider, pressed && styles.pressedLink]}
    >
      <View style={styles.linkIcon}>
        <Icon name={icon} size={18} color={colors.blue} />
      </View>
      <View style={styles.linkText}>
        <Text style={styles.linkTitle}>{title}</Text>
        <Text style={styles.linkSmall}>{text}</Text>
      </View>
      <Icon name="chevron" size={18} color={colors.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { transform: [{ scale: 0.97 }] },
  pressedRow: { transform: [{ scale: 0.98 }] },
  pressedLink: { opacity: 0.7 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 14 },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 8px 18px -4px rgba(10, 85, 240, 0.32)',
  },
  avatarBg: { borderRadius: 30 },
  avatarText: { color: colors.white, fontSize: 20, fontWeight: '700' },
  name: { fontSize: 19, fontWeight: '700', color: colors.ink },
  phone: { color: colors.subtle, fontSize: 12.5, fontWeight: '500' },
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
  stepIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTitle: { fontSize: 13.5, fontWeight: '700', color: colors.ink },
  stepText: { color: colors.subtle, fontSize: 12, fontWeight: '500' },
  locCard: { gap: 5, marginTop: 14, paddingVertical: 14, paddingHorizontal: 16 },
  locHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  locTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  locTitleText: { color: colors.blue, fontSize: 13.5, fontWeight: '700' },
  locLine: { fontSize: 13.5, fontWeight: '600', lineHeight: 19, color: colors.ink },
  locMeta: { color: colors.subtle, fontSize: 12, fontWeight: '500' },
  error: { color: colors.error, fontSize: 12.5, fontWeight: '600' },
  details: { marginBottom: 16, paddingVertical: 4, paddingHorizontal: 16 },
  detail: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 12 },
  detailDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  dt: { flexShrink: 0, color: colors.subtle, fontSize: 13, fontWeight: '500' },
  dd: { flexShrink: 1, minWidth: 0, fontSize: 13, fontWeight: '700', textAlign: 'right', color: colors.ink },
  links: { paddingHorizontal: 16 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  // The web's --hair is not defined, so there is no line between the two links.
  linkDivider: {},
  linkIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: { flex: 1, minWidth: 0, gap: 2 },
  linkTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  linkSmall: { color: colors.muted, fontSize: 12 },
  logout: {
    minHeight: 48,
    marginTop: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.errorBg,
    borderRadius: 15,
  },
  logoutText: { color: colors.errorInk, fontSize: 13.5, fontWeight: '700' },
});
