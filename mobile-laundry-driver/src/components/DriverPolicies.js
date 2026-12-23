import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { cleanTel, useAudienceContent, whatsappUrl } from '../hooks/useAudienceContent';
import { colors } from '../theme';
import { openLink } from '../utils/links';
import { TextButton } from './Button';
import Sheet from './Sheet';

/** The web's DriverPolicies: Admin-configured driver terms, privacy and partner helpline. */
export default function DriverPolicies({ mode = 'all' }) {
  const { data, error, reload } = useAudienceContent('driver');

  if (error && !data) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.muted}>Could not load driver policies and helpline right now.</Text>
        <TextButton onPress={reload} style={styles.start}>
          Try again
        </TextButton>
      </View>
    );
  }

  if (!data) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.muted}>Loading latest partner terms and helpline...</Text>
      </View>
    );
  }

  const showSupport = mode === 'all' || mode === 'support';
  const showTerms = mode === 'all' || mode === 'terms';

  return (
    <View style={styles.wrap}>
      {showSupport ? (
        <View style={styles.support}>
          <Text style={styles.supportTitle}>{data.supportTitle || 'Driver Partner Support'}</Text>
          <View style={styles.links}>
            {data.helplinePhone ? (
              <PolicyLink label="Helpline" value={data.helplinePhone} url={`tel:${cleanTel(data.helplinePhone)}`} />
            ) : null}
            {data.whatsappNumber ? (
              <PolicyLink label="WhatsApp Dispatch" value={data.whatsappNumber} url={whatsappUrl(data.whatsappNumber)} />
            ) : null}
            {data.supportEmail ? (
              <PolicyLink label="Partner Email" value={data.supportEmail} url={`mailto:${data.supportEmail}`} />
            ) : null}
          </View>
          {data.supportHours ? <Text style={styles.muted}>Hours: {data.supportHours}</Text> : null}
          {data.emergencyNote ? <Text style={styles.note}>{data.emergencyNote}</Text> : null}
          {data.officeAddress ? <Text style={styles.muted}>Hub: {data.officeAddress}</Text> : null}
        </View>
      ) : null}

      {showTerms ? (
        <>
          {data.termsUpdatedAt ? (
            <Text style={styles.muted}>
              Updated{' '}
              {new Date(data.termsUpdatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
            </Text>
          ) : null}
          {(data.termsSections || []).map((section, idx) => (
            <View key={`${section.heading}-${idx}`}>
              <Text style={styles.blockTitle}>{section.heading}</Text>
              <Text style={styles.blockText}>{section.body}</Text>
            </View>
          ))}
          {data.privacyPolicy ? (
            <View>
              <Text style={styles.blockTitle}>Driver Privacy &amp; Location Policy</Text>
              <Text style={styles.blockText}>{data.privacyPolicy}</Text>
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function PolicyLink({ label, value, url }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => openLink(url)} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <Text style={styles.linkLabel}>{label}</Text>
      <Text style={styles.linkValue} numberOfLines={1}>
        {value}
      </Text>
    </Pressable>
  );
}

/** The web's DriverAuthLegalBar: the terms and helpline links under the login form. */
export function DriverAuthLegalBar() {
  const [sheet, setSheet] = useState(null);

  return (
    <>
      <Text style={styles.legal}>
        By continuing, you agree to the{' '}
        <Text accessibilityRole="button" style={styles.legalLink} onPress={() => setSheet('terms')}>
          Driver Terms &amp; Conditions
        </Text>
        . Need onboarding help?{' '}
        <Text accessibilityRole="button" style={styles.legalLink} onPress={() => setSheet('support')}>
          Partner Helpline
        </Text>
      </Text>

      <Sheet
        open={Boolean(sheet)}
        title={sheet === 'support' ? 'Partner Helpline & Support' : 'Driver Terms & Policies'}
        onClose={() => setSheet(null)}
      >
        <DriverPolicies mode={sheet || 'all'} />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16 },
  start: { alignSelf: 'flex-start' },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  // The web's --bg and --hair are not defined, so the panel has no fill or border there.
  support: { gap: 10, padding: 14, borderRadius: 12 },
  supportTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  links: { gap: 8 },
  link: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.white,
    borderRadius: 10,
  },
  pressed: { opacity: 0.7 },
  linkLabel: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  linkValue: { flexShrink: 1, color: colors.ink, fontSize: 13, fontWeight: '700' },
  note: {
    paddingVertical: 9,
    paddingHorizontal: 11,
    borderRadius: 9,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    color: '#9a3412',
    fontSize: 12.5,
    fontWeight: '600',
  },
  blockTitle: { marginBottom: 5, fontSize: 14, fontWeight: '700', color: colors.ink },
  blockText: { color: colors.muted, fontSize: 13.5, lineHeight: 21 },
  legal: { marginTop: 4, color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  legalLink: { color: colors.blue, fontWeight: '700' },
});
