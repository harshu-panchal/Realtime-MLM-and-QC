import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSession } from '../context/session';
import { useResource } from '../hooks/useResource';
import { useRouter } from '../router';
import { colors, heroGradient, radius } from '../theme';
import { dayKey, formatRupees, historyDetail, plural, shortDate } from '../utils/utils';
import CountUp from '../components/CountUp';
import Icon from '../components/Icon';
import LoadState from '../components/LoadState';
import PayBreakdown from '../components/PayBreakdown';
import { useToast } from '../components/Toast';
import { Badge, Banner, Card, PageTitle, SectionTitle } from '../components/Bits';
import { Button } from '../components/Button';
import { Field, Input } from '../components/Field';
import { Screen, ScreenScroll, Stagger } from '../components/Screen';

export default function History() {
  const { driver, request } = useSession();
  const { navigate } = useRouter();
  const { data, error, reload } = useResource('/history');
  const { data: payoutData, reload: reloadPayout } = useResource('/payout', { interval: 15_000 });
  const { data: remittanceData, reload: reloadRemittance } = useResource('/remittance', { interval: 15_000 });
  const showToast = useToast();
  const [requesting, setRequesting] = useState(false);
  const [reference, setReference] = useState('');
  const [remitting, setRemitting] = useState(false);
  const working = useRef(false);

  const requestPayout = async () => {
    if (working.current) return;
    working.current = true;
    setRequesting(true);
    try {
      await request('/payout', { method: 'POST' });
      showToast('Payout requested. The office will review it.');
    } catch (err) {
      showToast(err.message);
    }
    await reloadPayout();
    working.current = false;
    setRequesting(false);
  };

  const submitRemittance = async () => {
    if (working.current) return;
    working.current = true;
    setRemitting(true);
    try {
      await request('/remittance', { method: 'POST', body: { reference } });
      showToast('Payment reported. The office will confirm it.');
      setReference('');
    } catch (err) {
      showToast(err.message);
    }
    await reloadRemittance();
    working.current = false;
    setRemitting(false);
  };

  if (!data) {
    const pending = error?.status === 403 && driver?.status !== 'approved';
    return (
      <Screen>
        <ScreenScroll tabs safeTop>
          <PageTitle>History &amp; earnings</PageTitle>
          {pending ? (
            <Banner>
              <Text style={styles.bannerText}>
                Earnings appear after admin approval.{' '}
                <Text accessibilityRole="link" style={styles.link} onPress={() => navigate('/profile')}>
                  View my documents
                </Text>
              </Text>
            </Banner>
          ) : (
            <LoadState inScroll error={error} onRetry={reload} />
          )}
        </ScreenScroll>
      </Screen>
    );
  }

  const { today, earnings, owed, payouts, jobsDone, onTimePercent, declined, cash, jobs } = data;
  const pendingPayout = payoutData?.requests?.find((r) => r.status === 'pending');
  const pendingRemittance = remittanceData?.requests?.find((r) => r.status === 'pending');
  const reported = (remittanceData?.requests ?? []).filter((r) => r.status !== 'pending');

  return (
    <Screen>
      <ScreenScroll tabs safeTop>
        <Stagger>
          <PageTitle>History &amp; earnings</PageTitle>

          <View style={styles.earnings}>
            <LinearGradient
              colors={heroGradient.colors}
              locations={heroGradient.locations}
              start={heroGradient.start}
              end={heroGradient.end}
              style={[StyleSheet.absoluteFill, styles.earningsBg]}
            />
            <Text style={styles.earningsLabel}>Earnings this week</Text>
            <Text style={styles.earningsValue}>
              <CountUp value={earnings.total} format={formatRupees} />
            </Text>
            <Text style={styles.earningsNote}>Last 7 days, after commission</Text>
          </View>

          <Card style={styles.earning}>
            <Text style={styles.earningTitle}>This week in detail</Text>
            <PayBreakdown
              pay={earnings}
              feeLabel={`Trip fees (${plural(earnings.jobs, 'trip')})`}
              totalLabel="Your earnings"
              total={earnings.total}
            />
          </Card>

          <View style={styles.owed}>
            <View style={styles.flex}>
              <Text style={styles.owedTitle}>Waiting to be paid</Text>
              <Text style={styles.owedText}>Paid by the office, outside this app</Text>
            </View>
            <Text style={styles.owedValue}>{formatRupees(owed)}</Text>
          </View>

          {pendingPayout ? (
            <Banner style={styles.topGap}>
              Payout request of {formatRupees(pendingPayout.amount)} sent
              {owed > 0 && owed !== pendingPayout.amount ? ` (current unpaid balance ${formatRupees(owed)} will be settled)` : ''} — waiting
              for the office to approve it.
            </Banner>
          ) : owed > 0 ? (
            <Button variant="primary" disabled={requesting} onPress={requestPayout} style={styles.topGap}>
              Request payout of {formatRupees(owed)}
            </Button>
          ) : null}

          <View style={styles.stats}>
            {[
              ['Jobs done', jobsDone],
              ['On time', onTimePercent, (value) => `${value}%`],
              ['Declined', declined],
            ].map(([label, value, format]) => (
              <View key={label} style={styles.stat}>
                <Text style={styles.statValue}>{value === null ? '–' : <CountUp value={value} format={format} />}</Text>
                <Text style={styles.statLabel}>{label}</Text>
              </View>
            ))}
          </View>

          <View style={styles.deposit}>
            <Icon name="wallet" size={24} color={colors.amberInk} />
            <View style={styles.flex}>
              <Text style={styles.depositTitle}>Cash to pay the admin</Text>
              <Text style={styles.depositText}>{plural(cash.orders, 'COD order')}, after your own trip pay</Text>
            </View>
            <Text style={styles.depositValue}>{formatRupees(cash.amount)}</Text>
          </View>

          {pendingRemittance ? (
            <Banner style={styles.topGap}>
              Payment of {formatRupees(pendingRemittance.amount)} reported (ref {pendingRemittance.reference}) — waiting for the office to
              confirm it.
            </Banner>
          ) : cash.amount > 0 ? (
            <Card style={styles.earning}>
              <Text style={styles.earningTitle}>Pay the admin outside the app, then report it</Text>
              <Text style={styles.remitText}>
                Transfer {formatRupees(cash.amount)} by UPI or bank transfer, then enter the reference below.
              </Text>
              <Field label="Payment reference">
                <Input placeholder="UPI or bank transaction ID" maxLength={60} value={reference} onChangeText={setReference} />
              </Field>
              <Button
                variant="primary"
                disabled={remitting || reference.trim().length < 3}
                onPress={submitRemittance}
                style={styles.remitButton}
              >
                Report payment of {formatRupees(cash.amount)}
              </Button>
            </Card>
          ) : null}

          {payouts.length > 0 ? (
            <>
              <SectionTitle>Payments received</SectionTitle>
              <Card style={styles.list}>
                {payouts.map((payout, index) => (
                  <HistoryRow
                    key={payout.id}
                    first={index === 0}
                    icon="wallet"
                    title={formatRupees(payout.amount)}
                    text={`${shortDate(dayKey(payout.at))} · ${plural(payout.jobs, 'trip')} · Ref ${payout.reference}`}
                    badge={<Badge tone="green">Paid</Badge>}
                  />
                ))}
              </Card>
            </>
          ) : null}

          {reported.length > 0 ? (
            <>
              <SectionTitle>Payments reported</SectionTitle>
              <Card style={styles.list}>
                {reported.map((r, index) => (
                  <HistoryRow
                    key={r.id}
                    first={index === 0}
                    icon="wallet"
                    title={formatRupees(r.amount)}
                    text={`${shortDate(dayKey(r.requestedAt))} · ${plural(r.jobs, 'order')} · Ref ${r.reference}`}
                    badge={<Badge tone={r.status === 'confirmed' ? 'green' : 'red'}>{r.status === 'confirmed' ? 'Confirmed' : 'Rejected'}</Badge>}
                  />
                ))}
              </Card>
            </>
          ) : null}

          <SectionTitle>Completed jobs</SectionTitle>
          {jobs.length === 0 ? (
            <Text style={styles.empty}>Your finished jobs will show here.</Text>
          ) : (
            <Card style={styles.list}>
              {jobs.map((job, index) => (
                <HistoryRow
                  key={job.id}
                  first={index === 0}
                  icon={job.type === 'pickup' ? 'box' : 'truck'}
                  title={`#${job.orderId} · ${job.type === 'pickup' ? 'Pickup' : 'Delivery'}`}
                  text={historyDetail(job, today)}
                  badge={<Badge tone={job.status === 'done' ? 'green' : 'red'}>{job.status === 'done' ? `+ ${formatRupees(job.pay.net)}` : 'Missed'}</Badge>}
                  onPress={() => navigate(`/jobs/${job.id}`)}
                />
              ))}
            </Card>
          )}
        </Stagger>
      </ScreenScroll>
    </Screen>
  );
}

/** One `.history-list` row: round icon, title and detail, a badge on the right. */
function HistoryRow({ first, icon, title, text, badge, onPress }) {
  const body = (
    <>
      <View style={styles.avatar}>
        <Icon name={icon} size={19} color={colors.blue} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowDetail}>{text}</Text>
      </View>
      {badge}
    </>
  );
  const style = [styles.row, !first && styles.rowDivider];
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={({ pressed }) => [style, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  topGap: { marginTop: 12 },
  bannerText: { color: colors.amberInk, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  link: { color: colors.blue },
  earnings: { padding: 18, borderRadius: 28 },
  earningsBg: { borderRadius: 28 },
  earningsLabel: { color: colors.white, fontSize: 12.5, fontWeight: '500' },
  earningsValue: { color: colors.white, fontSize: 38, fontWeight: '700', lineHeight: 48, fontVariant: ['tabular-nums'] },
  earningsNote: { color: 'rgba(255, 255, 255, 0.85)', fontSize: 12, fontWeight: '500' },
  earning: { marginTop: 12, paddingVertical: 14, paddingHorizontal: 16 },
  earningTitle: { marginBottom: 8, fontSize: 14, fontWeight: '700', color: colors.ink },
  owed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    paddingVertical: 13,
    paddingHorizontal: 15,
    backgroundColor: colors.successBg,
    borderRadius: radius.base,
  },
  owedTitle: { color: colors.successInk, fontSize: 14, fontWeight: '700' },
  owedText: { color: colors.successInk, fontSize: 12, fontWeight: '500' },
  owedValue: { color: colors.successInk, fontSize: 22, fontWeight: '700' },
  stats: { flexDirection: 'row', gap: 8, marginTop: 12 },
  stat: { flex: 1, paddingVertical: 11, paddingHorizontal: 13, backgroundColor: colors.fill, borderRadius: radius.base },
  statValue: { fontSize: 21, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  statLabel: { color: colors.subtle, fontSize: 12, fontWeight: '500' },
  deposit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    paddingVertical: 13,
    paddingHorizontal: 15,
    backgroundColor: colors.amberBg,
    borderRadius: radius.base,
  },
  depositTitle: { color: colors.amberInk, fontSize: 14, fontWeight: '700' },
  depositText: { color: colors.amberInk, fontSize: 12, fontWeight: '500' },
  depositValue: { color: colors.amberInk, fontSize: 22, fontWeight: '700' },
  remitText: { marginBottom: 10, color: colors.ink, fontSize: 13 },
  remitButton: { marginTop: 10 },
  list: { paddingVertical: 4, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 10 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 13.5, fontWeight: '700', color: colors.ink },
  rowDetail: { color: colors.subtle, fontSize: 12, fontWeight: '500' },
  empty: { paddingVertical: 24, paddingHorizontal: 12, color: colors.subtle, fontSize: 13.5, fontWeight: '600', textAlign: 'center' },
});
