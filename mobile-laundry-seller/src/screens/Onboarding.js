import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ban, Check, Clock, LogOut, RefreshCw, TriangleAlert } from 'lucide-react-native';
import { useSession } from '../session/SessionContext';
import { colors, radius, shadows } from '../theme';
import { PageBackground, ScrollPage } from '../components/Page';
import { TopBar, TopBarAction, TopBarName } from '../components/TopBar';
import { Avatar } from '../components/Bits';
import { Message } from '../components/Message';
import { LinkButton } from '../components/Buttons';
import ShopForm from './ShopForm';
import Documents from './Documents';

const STATUSES = {
  draft: ['Finish setting up', 'Upload your documents and add your shop details.', Clock, 'blue'],
  pending: ['Waiting for approval', 'The admin is checking your shop. You can add your menu once it is approved.', Clock, 'amber'],
  rejected: ['Not approved', 'Correct the details below and send them again.', TriangleAlert, 'red'],
  blocked: ['Shop blocked', 'Customers cannot see your shop. Contact support.', Ban, 'red'],
};

const TONES = {
  blue: [colors.blueSoft, colors.blueDark],
  amber: [colors.amberSoft, colors.amber],
  red: [colors.redSoft, colors.red],
};

/** What a shop sees until it is approved. */
export default function Onboarding() {
  const { data, error, reload, logout } = useSession();
  const shop = data.shop;
  const [title, note, Icon, tone] = STATUSES[shop?.status] ?? STATUSES.draft;
  const [bg, fg] = TONES[tone];
  const documents = Array.isArray(shop?.documents) ? shop.documents : [];
  const uploaded = documents.filter((d) => d.required).every((d) => d.uploadedAt);
  const sent = shop.status === 'pending';
  const steps = [
    ['Documents', uploaded],
    ['Shop details', Boolean(shop.location)],
    ['Approval', false],
  ];

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <PageBackground />
      <TopBar>
        <Avatar shop={{}} letterFrom={shop.name || shop.ownerName} />
        <TopBarName title={shop.name || `Hi, ${shop.ownerName}`} subtitle={`+91 ${shop.phone}`} />
        <TopBarAction icon={LogOut} accessibilityLabel="Log out" onPress={logout} />
      </TopBar>

      <ScrollPage>
        {error ? <Message kind="alert">{error}</Message> : null}

        {shop.status !== 'blocked' && <Steps steps={steps} currentIndex={sent ? 2 : -1} />}

        <View style={[styles.status, { backgroundColor: bg }]}>
          <Icon size={26} color={fg} strokeWidth={2} />
          <View style={styles.statusText}>
            <Text style={[styles.statusTitle, { color: fg }]}>{title}</Text>
            <Text style={[styles.statusNote, { color: fg }]}>{note}</Text>
            {shop.note ? <Text style={[styles.statusNote, { color: fg }]}>Reason: {shop.note}</Text> : null}
            {(sent || shop.status === 'rejected') && <LinkButton icon={RefreshCw} label="Check again" onPress={reload} />}
          </View>
        </View>

        {shop.status !== 'blocked' && (
          <>
            <Documents shop={shop} />
            <ShopForm shop={shop} />
          </>
        )}
      </ScrollPage>
    </View>
  );
}

/** `.ls-steps`: three numbered circles joined by a line. */
function Steps({ steps, currentIndex }) {
  const [width, setWidth] = useState(0);
  const column = width / steps.length;
  return (
    <View style={styles.steps} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 &&
        steps.slice(1).map((_, i) => (
          <View
            key={`line-${i}`}
            style={[styles.joint, { left: column * (i + 0.5) + 20, width: column - 40 }]}
          />
        ))}
      {steps.map(([label, done], index) => {
        const current = !done && index === currentIndex;
        return (
          <View key={label} style={styles.step}>
            <View style={[styles.circle, done && styles.circleDone, current && styles.circleCurrent]}>
              {done ? (
                <Check size={15} color={colors.white} strokeWidth={2.5} />
              ) : (
                <Text style={[styles.circleText, current && styles.circleTextOn]}>{index + 1}</Text>
              )}
            </View>
            <Text style={[styles.stepLabel, (done || current) && styles.stepLabelOn]}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  steps: { flexDirection: 'row' },
  joint: { position: 'absolute', top: 14, height: 2, backgroundColor: colors.stepIdle },
  step: { flex: 1, alignItems: 'center', gap: 6 },
  circle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.stepIdle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleDone: { backgroundColor: colors.green },
  circleCurrent: { backgroundColor: colors.blue, boxShadow: '0px 0px 0px 4px rgba(10, 85, 240, 0.16)' },
  circleText: { color: colors.muted, fontSize: 12, fontWeight: '800' },
  circleTextOn: { color: colors.white },
  stepLabel: { color: colors.muted, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  stepLabelOn: { color: colors.ink },
  status: { flexDirection: 'row', gap: 14, borderRadius: radius.card, padding: 16, boxShadow: shadows.xs },
  statusText: { flex: 1, gap: 4 },
  statusTitle: { fontSize: 16, lineHeight: 24, fontWeight: '700', letterSpacing: -0.16 },
  statusNote: { fontSize: 13, lineHeight: 19.5 },
});
