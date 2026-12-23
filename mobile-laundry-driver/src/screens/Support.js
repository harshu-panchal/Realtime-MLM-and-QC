import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from '../router';
import { cleanTel, useAudienceContent, whatsappUrl } from '../hooks/useAudienceContent';
import { colors, radius } from '../theme';
import { openLink } from '../utils/links';
import Header from '../components/Header';
import Icon from '../components/Icon';
import LoadState from '../components/LoadState';
import { Card, SectionTitle } from '../components/Bits';
import { Screen } from '../components/Screen';

/** The web's Support: Admin-managed driver helpline, FAQs and terms, in two tabs. */
export default function Support() {
  const { query, navigate } = useRouter();
  const insets = useSafeAreaInsets();
  // The tab comes from the address (?tab=terms), as on the web.
  const tab = query.get('tab') === 'terms' ? 'terms' : 'support';
  const { data, error, reload } = useAudienceContent('driver');

  const switchTab = (next) => navigate(`/support?tab=${next}`, { replace: true, transition: 'none' });

  return (
    <Screen>
      <Header
        title={tab === 'terms' ? 'Driver Terms & Policies' : 'Driver Helpline & Support'}
        subtitle="Managed by operations admin"
        fallback="/profile"
      />

      {/* The web page cannot scroll; here it does, so long terms can be read. */}
      <ScrollView contentContainerStyle={[styles.view, { paddingBottom: 28 + insets.bottom }]}>
        {/*
          The web's tab control has no data-tab, so its dark pill always sits under the first
          tab and both labels stay grey; reproduced as it is.
        */}
        <View style={styles.segmented} accessibilityRole="tablist" accessibilityLabel="Support and terms sections">
          <View style={styles.pill} />
          <Tab label="Helpline & FAQs" selected={tab === 'support'} onPress={() => switchTab('support')} />
          <Tab label="Terms & Privacy" selected={tab === 'terms'} onPress={() => switchTab('terms')} />
        </View>

        {!data ? (
          <LoadState inScroll error={error ? { message: 'Could not load driver support and terms.' } : null} onRetry={reload} />
        ) : tab === 'support' ? (
          <View style={styles.stack}>
            <Card style={styles.hero}>
              <Text style={styles.heroTitle}>{data.supportTitle || 'Driver Partner Helpline'}</Text>
              {data.supportHours ? <Text style={styles.muted}>Support hours: {data.supportHours}</Text> : null}
              {data.emergencyNote ? <Text style={styles.note}>{data.emergencyNote}</Text> : null}
            </Card>

            <View style={styles.actions} accessibilityLabel="Helpline contact options">
              {data.helplinePhone ? (
                <Action icon="phone" small="Call dispatch helpline" value={data.helplinePhone} url={`tel:${cleanTel(data.helplinePhone)}`} />
              ) : null}
              {data.whatsappNumber ? (
                <Action icon="bell" small="WhatsApp partner desk" value={data.whatsappNumber} url={whatsappUrl(data.whatsappNumber)} />
              ) : null}
              {data.supportEmail ? (
                <Action icon="file" small="Email partner support" value={data.supportEmail} url={`mailto:${data.supportEmail}`} />
              ) : null}
              {data.officeAddress ? <Action icon="pin" small="Hub & dispatch office" value={data.officeAddress} /> : null}
            </View>

            {Array.isArray(data.faqs) && data.faqs.length > 0 ? (
              <View>
                <SectionTitle>Partner FAQs</SectionTitle>
                <Card style={styles.faqList}>
                  {data.faqs.map((faq, idx) => (
                    <View key={`${faq.question}-${idx}`} style={styles.faq}>
                      <Text style={styles.faqQuestion}>{faq.question}</Text>
                      <Text style={styles.faqAnswer}>{faq.answer}</Text>
                    </View>
                  ))}
                </Card>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.stack}>
            <Card style={styles.terms}>
              <Text style={styles.heroTitle}>{data.termsTitle || 'Driver Partner Terms & Conditions'}</Text>
              {data.termsUpdatedAt ? (
                <Text style={styles.muted}>
                  Last updated{' '}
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
            </Card>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

function Tab({ label, selected, onPress }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected }} onPress={onPress} style={styles.tab}>
      <Text style={styles.tabText}>{label}</Text>
    </Pressable>
  );
}

/** `.driver-support-action`: a contact card; without `url` it only shows the text. */
function Action({ icon, small, value, url }) {
  const body = (
    <>
      <View style={styles.actionIcon}>
        <Icon name={icon} size={18} color={colors.blue} />
      </View>
      <View style={styles.actionText}>
        <Text style={styles.actionSmall}>{small}</Text>
        <Text style={styles.actionValue}>{value}</Text>
      </View>
    </>
  );
  if (!url) return <Card style={styles.action}>{body}</Card>;
  return (
    <Pressable accessibilityRole="link" onPress={() => openLink(url)} style={({ pressed }) => [styles.card, styles.action, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  view: { gap: 14, paddingTop: 16, paddingHorizontal: 18 },
  segmented: { flexDirection: 'row', padding: 4, backgroundColor: colors.fill, borderRadius: radius.base },
  pill: { position: 'absolute', top: 4, bottom: 4, left: 4, right: '50%', backgroundColor: colors.ink, borderRadius: 14 },
  tab: { flex: 1, height: 42, alignItems: 'center', justifyContent: 'center' },
  tabText: { color: colors.subtle, fontSize: 13.5, fontWeight: '700' },
  stack: { gap: 12 },
  card: { backgroundColor: colors.fill, borderRadius: radius.card },
  pressed: { opacity: 0.8 },
  hero: { gap: 6, padding: 16 },
  heroTitle: { fontSize: 17, fontWeight: '700', letterSpacing: -0.3, color: colors.ink },
  muted: { color: colors.muted, fontSize: 13 },
  note: {
    paddingVertical: 9,
    paddingHorizontal: 11,
    borderRadius: 9,
    backgroundColor: colors.noteBg,
    borderWidth: 1,
    borderColor: colors.noteLine,
    color: colors.noteInk,
    fontSize: 12.5,
    fontWeight: '600',
  },
  actions: { gap: 10 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 15 },
  actionIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { flex: 1, minWidth: 0, gap: 2 },
  actionSmall: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  actionValue: { fontSize: 15, fontWeight: '700', color: colors.ink },
  faqList: { paddingHorizontal: 16 },
  // The web's --hair is not defined, so the FAQs have no lines between them.
  faq: { paddingVertical: 14 },
  faqQuestion: { marginBottom: 4, fontSize: 14, fontWeight: '700', color: colors.ink },
  faqAnswer: { color: colors.muted, fontSize: 13, lineHeight: 19.5 },
  terms: { gap: 14, padding: 18 },
  blockTitle: { marginBottom: 5, fontSize: 14, fontWeight: '700', color: colors.ink },
  blockText: { color: colors.muted, fontSize: 13.5, lineHeight: 21 },
});
