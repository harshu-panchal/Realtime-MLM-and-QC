import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from '../router';
import { useDriverLocation } from '../context/location';
import { useZoneRequests } from '../context/requests';
import { useSession } from '../context/session';
import { useResource } from '../hooks/useResource';
import { toFormData } from '../api/client';
import { colors, heroGradient, radius } from '../theme';
import { buildOrderMapData, destinationOf, formatRupees, jobWindow, longDate, plural, toCoord } from '../utils/utils';
import { STATE_TEXT, approvedAlerts } from '../utils/verification';
import { chooseFile } from '../utils/pick';
import { openLink } from '../utils/links';
import CountUp from '../components/CountUp';
import LiveMap from '../components/LiveMap';
import LiveStatus from '../components/LiveStatus';
import Icon from '../components/Icon';
import LoadState from '../components/LoadState';
import OfferSheet from '../components/OfferSheet';
import OrderLocationMap from '../components/OrderLocationMap';
import SellerInviteCard from '../components/SellerInviteCard';
import VanArt from '../components/VanArt';
import ZoneRequestSheet from '../components/ZoneRequestSheet';
import { useToast } from '../components/Toast';
import { Badge, FormError, Status } from '../components/Bits';
import { Button } from '../components/Button';
import { Field, Input } from '../components/Field';
import { Rise, Screen, ScreenScroll } from '../components/Screen';

const REFRESH_MS = 10_000;

export default function Jobs() {
  const { driver } = useSession();
  const profile = useResource('/me');
  const insets = useSafeAreaInsets();

  if (driver?.status === 'approved') return <Dashboard />;
  if (driver) return <AwaitingApproval driver={driver} />;
  return (
    <Screen style={{ paddingTop: insets.top }}>
      <LoadState error={profile.error} onRetry={profile.reload} />
    </Screen>
  );
}

const firstName = (name) => name.split(' ')[0];

function useInviteAction(afterAnswer) {
  const { respondToInvite } = useZoneRequests() ?? {};
  const showToast = useToast();
  const [busyId, setBusyId] = useState('');

  const answerInvite = async (invite, accept) => {
    if (!respondToInvite || busyId) return;
    setBusyId(invite.id);
    try {
      await respondToInvite(invite.id, accept);
      showToast(accept ? `You work for ${invite.shopName}` : 'Invitation declined');
      await afterAnswer?.();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusyId('');
    }
  };

  return { busyId, answerInvite };
}

/** `.hero`: the blue header with rounded bottom corners, under the status bar. */
function Hero({ children }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.hero, { paddingTop: 22 + insets.top }]}>
      <LinearGradient
        colors={heroGradient.colors}
        locations={heroGradient.locations}
        start={heroGradient.start}
        end={heroGradient.end}
        style={[StyleSheet.absoluteFill, styles.heroBg]}
      />
      {children}
    </View>
  );
}

/** `.art-panel`: the van with a message under it. */
function ArtPanel({ children }) {
  return (
    <Rise style={styles.artPanel}>
      <VanArt width={150} height={140} />
      {children}
    </Rise>
  );
}

function AwaitingApproval({ driver }) {
  const { navigate } = useRouter();
  // Keeps checking, so the jobs appear as soon as an admin approves.
  useResource('/me', { interval: REFRESH_MS });
  const { invitations } = useZoneRequests() ?? { invitations: [] };
  const { busyId: busyInviteId, answerInvite } = useInviteAction();
  const { state, note } = driver.verification;
  const status = STATE_TEXT[state];

  return (
    <Screen>
      <ScreenScroll tabs>
        <Hero>
          <Text accessibilityRole="header" style={styles.heroTitle}>
            Hi, {firstName(driver.name)}
          </Text>
          <Text style={styles.heroText}>{state === 'rejected' ? 'Your application' : 'Almost ready to drive'}</Text>
        </Hero>
        <View style={styles.content}>
          {invitations.map((invite) => (
            <SellerInviteCard key={invite.id} invite={invite} busy={busyInviteId === invite.id} onAnswer={answerInvite} />
          ))}
          <ArtPanel>
            <Text style={styles.artTitle}>{status.title}</Text>
            {note ? <Text style={styles.artNote}>{note}</Text> : null}
            <Text style={styles.artText}>{status.text}</Text>
            <Button variant="primary" onPress={() => navigate('/verification')} style={styles.artButton}>
              {status.action}
            </Button>
          </ArtPanel>
        </View>
      </ScreenScroll>
    </Screen>
  );
}

function Dashboard() {
  const { query, navigate } = useRouter();
  const { request } = useSession();
  const insets = useSafeAreaInsets();
  const { data, error, reload } = useResource('/jobs/dashboard', { interval: REFRESH_MS });
  const {
    requests: zoneRequests,
    invitations,
    serverNow,
    reload: reloadRequests,
  } = useZoneRequests() ?? { requests: [], invitations: [], serverNow: null, reload: () => {} };
  const showToast = useToast();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [busyStopId, setBusyStopId] = useState('');
  const { busyId: busyInviteId, answerInvite } = useInviteAction(reload);
  const [dismissedIds, setDismissedIds] = useState(() => new Set());

  if (!data) {
    return (
      <Screen style={{ paddingTop: insets.top }}>
        <LoadState error={error} onRetry={reload} />
      </Screen>
    );
  }

  const { driver, today, stats, offer, pickups, deliveries } = data;
  const visibleZoneRequest = !offer ? zoneRequests.find((item) => !dismissedIds.has(item.id)) : null;
  const tab = query.get('tab') === 'deliveries' ? 'deliveries' : 'pickups';
  const jobs = tab === 'pickups' ? pickups : deliveries;

  /** Runs an action, then refreshes the screen whether or not it worked. One at a time. */
  const run = async (action, message) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await action();
      if (message) showToast(message);
    } catch (err) {
      showToast(err.message);
    }
    await reload();
    working.current = false;
    setBusy(false);
  };

  const toggleOnline = () =>
    run(
      async () => {
        await request('/me/online', { method: 'PATCH', body: { online: !driver.online } });
        await reloadRequests();
      },
      driver.online ? 'You are offline' : 'You are online',
    );

  const decline = () => run(() => request(`/jobs/${offer.id}/decline`, { method: 'POST' }), 'Request declined');

  // Opens the order once it is the driver's; a failed accept stays here.
  const accept = () =>
    run(async () => {
      await request(`/jobs/${offer.id}/accept`, { method: 'POST' });
      navigate(`/jobs/${offer.id}`);
    }, 'Added to your jobs');

  // Accepts or declines another stop of the same run, shown alongside the
  // current offer, without opening it or touching the main offer's state.
  const actOnStop = async (jobId, action) => {
    if (busyStopId) return;
    setBusyStopId(jobId);
    try {
      await request(`/jobs/${jobId}/${action}`, { method: 'POST' });
      showToast(action === 'accept' ? 'Added to your jobs' : 'Request declined');
    } catch (err) {
      showToast(err.message);
    }
    await reload();
    setBusyStopId('');
  };

  return (
    <Screen>
      <ScreenScroll tabs>
        <Hero>
          <View style={styles.heroTop}>
            <View style={styles.flexShrink}>
              <Text accessibilityRole="header" style={styles.heroTitle}>
                Hi, {firstName(driver.name)}
              </Text>
              <Text style={styles.heroText}>{longDate(today)}</Text>
            </View>
            <OnlineSwitch online={driver.online} disabled={busy} onPress={toggleOnline} />
          </View>
          <Rise duration={420} style={styles.statCard}>
            {[
              ['Assigned', stats.assigned],
              ['Pending', stats.pending],
              ['Done', stats.done],
            ].map(([label, value], index) => (
              <View key={label} style={[styles.stat, index > 0 && styles.statDivider]}>
                <Text style={[styles.statValue, index === 2 && styles.statDone]}>
                  <CountUp value={value} />
                </Text>
                <Text style={styles.statLabel}>{label}</Text>
              </View>
            ))}
          </Rise>
        </Hero>

        <View style={styles.content}>
          {error ? <FormError>Could not refresh. {error.message}</FormError> : null}

          <LiveStatus />

          <OnboardingFeeCard driver={driver} request={request} onPaid={reload} />

          {invitations.map((invite) => (
            <SellerInviteCard key={invite.id} invite={invite} busy={busyInviteId === invite.id} onAnswer={answerInvite} />
          ))}

          {approvedAlerts(driver).map((alert) => (
            <Status key={alert.text} tone={alert.tone} compact text={alert.text} onPress={() => navigate('/verification')} style={styles.noMargin} />
          ))}

          {!driver.online && !driver.licence.expired ? (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>You are offline. Go online to receive new requests.</Text>
            </View>
          ) : null}

          {driver.online && zoneRequests.length > 0 && !visibleZoneRequest ? (
            <Pressable accessibilityRole="link" onPress={() => navigate('/requests')} style={styles.zoneBanner}>
              <Text style={styles.zoneStrong}>
                {zoneRequests.length} {zoneRequests.length === 1 ? 'request' : 'requests'} waiting
              </Text>
              <Text style={styles.zoneText}>Tap to view and accept →</Text>
            </Pressable>
          ) : null}

          <Segmented
            tab={tab}
            options={[
              ['pickups', 'Pickups', pickups.length],
              ['deliveries', 'Deliveries', deliveries.length],
            ]}
            onChange={(id) => navigate(`/jobs?tab=${id}`, { replace: true, transition: 'none' })}
          />

          {jobs.length === 0 ? (
            <ArtPanel key={tab}>
              <Text style={styles.artText}>No pending {tab} right now.</Text>
            </ArtPanel>
          ) : (
            <>
              <JobsOverviewMap jobs={jobs} tab={tab} />
              <View key={tab} style={styles.jobList}>
                {jobs.map((job, index) => (
                  <Rise key={job.id} index={index}>
                    <JobCard job={job} today={today} />
                  </Rise>
                ))}
              </View>
            </>
          )}
        </View>
      </ScreenScroll>

      {offer ? (
        // Keyed by job, so each new request animates in.
        <OfferSheet
          key={offer.id}
          offer={offer}
          today={today}
          busy={busy}
          onAccept={accept}
          onDecline={decline}
          onAcceptStop={(jobId) => actOnStop(jobId, 'accept')}
          onDeclineStop={(jobId) => actOnStop(jobId, 'decline')}
          busyStopId={busyStopId}
        />
      ) : visibleZoneRequest ? (
        <ZoneRequestSheet
          key={visibleZoneRequest.id}
          item={visibleZoneRequest}
          totalCount={zoneRequests.length}
          serverNow={serverNow}
          onAccepted={reload}
          onDismiss={(id) => setDismissedIds((prev) => new Set([...prev, id]))}
        />
      ) : null}
    </Screen>
  );
}

/** `.online`: the Online / Offline switch in the hero. The knob springs across. */
function OnlineSwitch({ online, disabled, onPress }) {
  const [knob] = useState(() => new Animated.Value(online ? 1 : 0));
  useEffect(() => {
    Animated.timing(knob, {
      toValue: online ? 1 : 0,
      duration: 320,
      easing: Easing.bezier(0.22, 1.4, 0.4, 1),
      useNativeDriver: true,
    }).start();
  }, [online, knob]);

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: Boolean(online), disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.online, pressed && !disabled && styles.pressed]}
    >
      <Text style={styles.onlineLabel}>{online ? 'Online' : 'Offline'}</Text>
      <View style={[styles.track, online && styles.trackOn]}>
        <Animated.View
          style={[styles.knob, { transform: [{ translateX: knob.interpolate({ inputRange: [0, 1], outputRange: [0, 18] }) }] }]}
        />
      </View>
    </Pressable>
  );
}

/** `.segmented`: Pickups / Deliveries with a dark pill that slides between them. */
export function Segmented({ tab, options, onChange }) {
  const index = Math.max(
    0,
    options.findIndex(([id]) => id === tab),
  );
  const [slide] = useState(() => new Animated.Value(index));
  const [width, setWidth] = useState(0);

  useEffect(() => {
    Animated.timing(slide, { toValue: index, duration: 320, easing: Easing.bezier(0.22, 0.8, 0.3, 1), useNativeDriver: true }).start();
  }, [index, slide]);

  const half = width ? (width - 8) / 2 : 0;
  return (
    <View style={styles.segmented} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {half ? (
        <Animated.View
          style={[styles.pill, { width: half, transform: [{ translateX: Animated.multiply(slide, half) }] }]}
        />
      ) : null}
      {options.map(([id, label, count]) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          accessibilityState={{ selected: tab === id }}
          onPress={() => onChange(id)}
          style={styles.segment}
        >
          <Text style={[styles.segmentText, tab === id && styles.segmentTextOn]}>
            {label}
            {count != null ? ` (${count})` : ''}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * A one-time fee an admin may charge on approval, paid by bank transfer and verified by
 * admin before the driver can go online. Nothing renders once it is paid or exempted.
 */
function OnboardingFeeCard({ driver, request, onPaid }) {
  if (driver.onboardingPayment?.status !== 'due') return null;
  const amount = driver.onboardingPayment.amount;

  return (
    <Status tone="red" style={styles.fee}>
      <Text style={styles.feeTitle}>Onboarding fee of {formatRupees(amount)} is due</Text>
      <Text style={styles.feeText}>Pay it once, by bank transfer, to go online and start taking jobs.</Text>
      <AddMoney amount={amount} request={request} onDone={onPaid} />
    </Status>
  );
}

/**
 * Pays the onboarding fee by bank transfer: the driver transfers the amount to the company
 * account, then submits the amount, UTR and receipt here for admin to verify.
 */
function AddMoney({ amount, request, onDone }) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(null);
  const [deposits, setDeposits] = useState(null);
  const [utr, setUtr] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);

  const load = useCallback(() => {
    request('/me/onboarding-fee/deposits/settings')
      .then(setSettings)
      .catch(() => setSettings(null));
    request('/me/onboarding-fee/deposits')
      .then(setDeposits)
      .catch(() => setDeposits(null));
  }, [request]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const pickReceipt = async () => {
    try {
      const chosen = await chooseFile({ allowPdf: true });
      if (chosen) setFile(chosen);
    } catch (err) {
      setError(err.message);
    }
  };

  const submit = async () => {
    if (sending.current) return undefined;
    // The web form's required / minLength 6 check on the UTR box.
    if (utr.trim().length < 6) return setError('Enter the UTR / Transaction ID (at least 6 characters)');
    if (!file) return setError('Attach the payment receipt');
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await request('/me/onboarding-fee/deposits', { method: 'POST', body: toFormData({ amount, utr, file }) });
      setUtr('');
      setFile(null);
      await load();
      await onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
    return undefined;
  };

  const statusLabel = { pending: 'Pending verification', approved: 'Credited', rejected: 'Rejected' };

  if (!open) {
    return (
      <Button variant="primary" onPress={() => setOpen(true)} style={styles.feeButton}>
        Add Money
      </Button>
    );
  }

  return (
    <View style={styles.feeForm}>
      {deposits?.pendingCount > 0 ? (
        <Text style={styles.hint}>
          {formatRupees(deposits.pendingAmount)} waiting for admin verification ({deposits.pendingCount} request
          {deposits.pendingCount > 1 ? 's' : ''})
        </Text>
      ) : null}

      {!settings ? (
        <Text style={styles.hint}>Loading bank details…</Text>
      ) : !settings.hasCompanyBank ? (
        <Text style={styles.errorText}>Company bank details are not available yet. Please try again later.</Text>
      ) : (
        <>
          <View style={styles.bank}>
            {settings.companyBank.accountHolderName ? <Text style={styles.bankStrong}>{settings.companyBank.accountHolderName}</Text> : null}
            {settings.companyBank.bankName ? <Text style={styles.bankText}>{settings.companyBank.bankName}</Text> : null}
            {settings.companyBank.accountNumber ? (
              <Text style={styles.bankText} selectable>
                A/C {settings.companyBank.accountNumber} · IFSC {settings.companyBank.ifsc}
              </Text>
            ) : null}
            {settings.companyBank.upiId ? (
              <Text style={styles.bankText} selectable>
                UPI {settings.companyBank.upiId}
              </Text>
            ) : null}
          </View>
          <Text style={styles.hint}>Transfer {formatRupees(amount)}, then submit the details below.</Text>
          <Field label="UTR / Transaction ID">
            <Input
              maxLength={30}
              autoCapitalize="characters"
              autoCorrect={false}
              value={utr}
              onChangeText={(value) => setUtr(value.toUpperCase())}
              placeholder="From your bank / UPI app"
            />
          </Field>
          <Field label="Payment receipt">
            <Pressable accessibilityRole="button" onPress={pickReceipt} style={styles.fileRow}>
              <View style={styles.fileButton}>
                <Text style={styles.fileButtonText}>Choose file</Text>
              </View>
              <Text style={styles.fileName} numberOfLines={1}>
                {file ? file.name : 'No file chosen'}
              </Text>
            </Pressable>
          </Field>
        </>
      )}

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {deposits?.items?.length > 0 ? (
        <View style={styles.history}>
          {deposits.items.map((d) => (
            <View key={d.id} style={styles.historyRow}>
              <Text style={styles.historyText}>
                {formatRupees(d.amount)} · UTR {d.utr}
              </Text>
              <Text style={styles.historyText}>{statusLabel[d.status]}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.feeActions}>
        <Button variant="outline" disabled={busy} onPress={() => setOpen(false)} style={styles.flex}>
          Cancel
        </Button>
        <Button variant="primary" disabled={busy || !settings?.hasCompanyBank} onPress={submit} style={styles.flex}>
          {busy ? 'Submitting…' : 'Submit'}
        </Button>
      </View>
    </View>
  );
}

function JobsOverviewMap({ jobs, tab }) {
  const { position } = useDriverLocation() ?? {};
  const [open, setOpen] = useState(true);

  const markers = [];
  const routes = [];
  const seenShops = new Set();

  jobs.forEach((job, idx) => {
    const data = buildOrderMapData(job, { driverPosition: position });
    if (data.custPoint) {
      markers.push({
        id: `c-${job.id}`,
        position: data.custPoint,
        kind: 'customer',
        label: jobs.length > 1 ? String(idx + 1) : 'C',
        title: `#${job.orderId} · ${job.customer.name} · ${destinationOf(job.customer)}`,
      });
    }
    if (data.shopPoint) {
      const shopKey = `${data.shopPoint.lat.toFixed(5)},${data.shopPoint.lng.toFixed(5)}`;
      if (!seenShops.has(shopKey)) {
        seenShops.add(shopKey);
        markers.push({ id: `s-${shopKey}`, position: data.shopPoint, kind: 'shop', label: 'S', title: job.shop?.name || 'Shop' });
      }
    }
    if (data.custPoint && data.shopPoint) {
      routes.push({
        id: `leg-${job.id}`,
        points: job.type === 'pickup' ? [data.custPoint, data.shopPoint] : [data.shopPoint, data.custPoint],
        color: '#0a55f0',
        weight: 3,
        dashed: true,
      });
    }
  });

  const driverPoint = toCoord(position);
  if (driverPoint) {
    markers.push({ id: 'driver-me', position: driverPoint, kind: 'driver', label: 'You', title: 'Your current location' });
  }

  const hasOrderPins = markers.some((m) => m.kind !== 'driver');
  if (!hasOrderPins) return null;

  return (
    <View style={styles.jobsMap}>
      <View style={styles.jobsMapHead}>
        <Text style={styles.jobsMapTitle}>
          {tab === 'pickups' ? 'Pickup map' : 'Delivery map'} ({jobs.length})
        </Text>
        <Pressable accessibilityRole="button" onPress={() => setOpen((v) => !v)} style={styles.jobsMapToggle}>
          <Text style={styles.jobsMapToggleText}>{open ? 'Hide map' : 'Show map'}</Text>
        </Pressable>
      </View>
      {open ? (
        <>
          <LiveMap compact markers={markers} routes={routes} />
          <View style={styles.legend}>
            <Legend color={colors.customer} label="Customer" />
            {seenShops.size > 0 ? <Legend color="#101012" label="Shop" /> : null}
            {driverPoint ? <Legend color={colors.routeBlue} label="You" /> : null}
          </View>
        </>
      ) : null}
    </View>
  );
}

function Legend({ color, label }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function JobCard({ job, today }) {
  const { navigate } = useRouter();
  const { customer, shop, distanceKm, payment } = job;
  const [showMap, setShowMap] = useState(false);
  const late = new Date(job.dueAt) < new Date();
  const fullAddress = destinationOf(customer) || customer.area;

  const summary =
    job.type === 'pickup'
      ? `${job.service} · about ${plural(job.pieces, 'piece')}`
      : `${plural(job.pieces, 'piece')} · ${payment.method === 'cod' ? `COD ${formatRupees(payment.amount)}` : 'Paid'}`;

  return (
    <View>
      <Pressable
        accessibilityRole="link"
        onPress={() => navigate(`/jobs/${job.id}`)}
        style={({ pressed }) => [styles.job, pressed && styles.pressedCard]}
      >
        <View style={styles.jobIcon}>
          <Icon name={job.type === 'pickup' ? 'box' : 'truck'} color={colors.blue} />
        </View>
        <View style={styles.jobInfo}>
          <View style={styles.jobTop}>
            <Badge tone={late ? 'late' : 'white'}>
              {late ? 'Late · ' : ''}
              {jobWindow(job, today)}
            </Badge>
            {job.route ? (
              <Badge tone="white">
                Stop {job.route.seq}/{job.route.total}
              </Badge>
            ) : null}
            <Text style={styles.jobId}>#{job.orderId}</Text>
          </View>
          <Text style={styles.jobName}>{customer.name}</Text>
          <Text style={styles.jobArea}>
            {fullAddress}
            {shop?.name ? ` · ${job.type === 'pickup' ? 'To' : 'From'} ${shop.name}` : ''}
            {distanceKm != null ? ` · ${distanceKm} km` : ''}
          </Text>
          <Text style={styles.jobSummary}>{summary}</Text>
        </View>
        <Icon name="chevron" size={18} strokeWidth={2.4} color={colors.muted} />
      </Pressable>
      <View style={styles.quick}>
        <QuickButton icon="pin" active={showMap} onPress={() => setShowMap((v) => !v)} label={showMap ? 'Hide map' : 'Map'} />
        <QuickButton icon="navigate" onPress={() => navigate(`/jobs/${job.id}/navigate`)} label="Navigate" />
        <QuickButton icon="phone" onPress={() => openLink(`tel:${customer.phone}`)} label="Call" />
      </View>
      {showMap ? (
        <View style={styles.drawer}>
          <OrderLocationMap job={job} compact showNavigateLink={false} />
        </View>
      ) : null}
    </View>
  );
}

function QuickButton({ icon, label, active = false, onPress }) {
  const color = active ? colors.white : colors.blueText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.quickButton, active && styles.quickActive, pressed && styles.pressed]}
    >
      <Icon name={icon} size={16} color={color} />
      <Text style={[styles.quickText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  noMargin: { marginBottom: 0 },
  pressed: { transform: [{ scale: 0.97 }] },
  pressedCard: { transform: [{ scale: 0.98 }] },
  hero: { marginTop: -20, marginHorizontal: -20, paddingHorizontal: 20, paddingBottom: 20 },
  heroBg: { borderBottomLeftRadius: radius.hero, borderBottomRightRadius: radius.hero },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  heroTitle: { color: colors.white, fontSize: 21, fontWeight: '700', lineHeight: 27 },
  heroText: { marginTop: 2, color: 'rgba(255, 255, 255, 0.9)', fontSize: 13, fontWeight: '500' },
  online: {
    flexDirection: 'row',
    flexShrink: 0,
    alignItems: 'center',
    gap: 9,
    height: 44,
    paddingLeft: 14,
    paddingRight: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 22,
  },
  onlineLabel: { minWidth: 44, color: colors.white, fontSize: 12.5, fontWeight: '700' },
  track: { width: 46, height: 28, borderRadius: 14, backgroundColor: 'rgba(255, 255, 255, 0.35)' },
  trackOn: { backgroundColor: colors.onlineOn },
  knob: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.white,
    boxShadow: '0px 2px 6px rgba(2, 24, 100, 0.30)',
  },
  statCard: {
    flexDirection: 'row',
    marginTop: 18,
    paddingVertical: 14,
    backgroundColor: colors.white,
    borderRadius: 24,
    boxShadow: '0px 14px 30px rgba(2, 24, 100, 0.22)',
  },
  stat: { flex: 1, alignItems: 'center' },
  statDivider: { borderLeftWidth: 1, borderLeftColor: colors.cardBorder },
  statValue: { fontSize: 24, fontWeight: '700', lineHeight: 31, color: colors.ink, fontVariant: ['tabular-nums'] },
  statDone: { color: colors.green },
  statLabel: { color: colors.subtle, fontSize: 12, fontWeight: '500' },
  content: { gap: 14, marginTop: 16 },
  banner: { marginBottom: 12, paddingVertical: 14, paddingHorizontal: 16, backgroundColor: colors.amberBg, borderRadius: radius.base },
  bannerText: { color: colors.amberInk, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  zoneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: colors.blueSoft,
    borderWidth: 1,
    borderColor: 'rgba(10, 85, 240, 0.25)',
    borderRadius: 14,
  },
  zoneStrong: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  zoneText: { flexShrink: 1, color: colors.blue, fontSize: 13, fontWeight: '700' },
  segmented: { flexDirection: 'row', padding: 4, backgroundColor: colors.fill, borderRadius: radius.base },
  pill: { position: 'absolute', top: 4, bottom: 4, left: 4, backgroundColor: colors.ink, borderRadius: 14 },
  segment: { flex: 1, height: 42, alignItems: 'center', justifyContent: 'center' },
  segmentText: { color: colors.subtle, fontSize: 13.5, fontWeight: '700' },
  segmentTextOn: { color: colors.white },
  artPanel: {
    alignItems: 'center',
    paddingTop: 10,
    paddingHorizontal: 16,
    paddingBottom: 18,
    backgroundColor: colors.blueSoft,
    borderRadius: 24,
  },
  artTitle: { fontSize: 15, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  artNote: { marginTop: 2, color: colors.subtle, fontSize: 12.5, fontWeight: '500', textAlign: 'center' },
  artText: { marginTop: 2, color: colors.subtle, fontSize: 12.5, fontWeight: '500', textAlign: 'center' },
  artButton: { alignSelf: 'stretch', marginTop: 14 },
  jobList: { gap: 12 },
  job: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: colors.fill, borderRadius: 22 },
  jobIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  jobInfo: { flex: 1, minWidth: 0 },
  jobTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 },
  jobId: { color: colors.subtle, fontSize: 11.5, fontWeight: '600' },
  jobName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  jobArea: { color: colors.subtle, fontSize: 12.5, fontWeight: '500' },
  jobSummary: { marginTop: 4, fontSize: 12.5, fontWeight: '600', color: colors.ink },
  quick: { flexDirection: 'row', gap: 8, marginTop: 6 },
  quickButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 40,
    borderRadius: 12,
    backgroundColor: colors.blueSoft,
  },
  quickActive: { backgroundColor: colors.blue },
  quickText: { fontSize: 13, fontWeight: '700' },
  drawer: { marginTop: 8 },
  jobsMap: { gap: 10, padding: 12, backgroundColor: colors.fill, borderRadius: radius.card },
  jobsMapHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  jobsMapTitle: { fontSize: 13.5, fontWeight: '700', color: colors.ink },
  jobsMapToggle: { paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.blueSoft },
  jobsMapToggleText: { color: colors.blue, fontSize: 12, fontWeight: '700' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { color: colors.subtle, fontSize: 11.5, fontWeight: '600' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  fee: { marginBottom: 0 },
  feeTitle: { color: colors.errorInk, fontSize: 13, fontWeight: '700' },
  feeText: { marginTop: 3, color: colors.errorInk, fontSize: 13, fontWeight: '500', lineHeight: 19 },
  feeButton: { marginTop: 10 },
  feeForm: { gap: 10, marginTop: 10 },
  bank: { gap: 2, paddingVertical: 10, paddingHorizontal: 12, backgroundColor: colors.white, borderRadius: radius.base },
  bankStrong: { fontSize: 13, fontWeight: '700', color: colors.errorInk },
  bankText: { fontSize: 13, color: colors.errorInk },
  hint: { color: colors.subtle, fontSize: 12.5, fontWeight: '600' },
  errorText: { color: colors.error, fontSize: 12.5, fontWeight: '600' },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fileButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    backgroundColor: colors.white,
  },
  fileButtonText: { fontSize: 13, color: colors.ink },
  fileName: { flex: 1, fontSize: 13, color: colors.errorInk },
  history: { gap: 6 },
  historyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  historyText: { fontSize: 12.5, color: colors.errorInk },
  feeActions: { flexDirection: 'row', gap: 10 },
});
