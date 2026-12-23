import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from '../router';
import { useSession } from '../context/session';
import { useResource } from '../hooks/useResource';
import { clockTime, dayKey, formatRupees, historyDetail, jobTitle, jobWindow, plural } from '../utils/utils';
import { toFormData } from '../api/client';
import { colors, radius } from '../theme';
import { openLink } from '../utils/links';
import Header from '../components/Header';
import Icon from '../components/Icon';
import LoadState from '../components/LoadState';
import OrderLocationMap from '../components/OrderLocationMap';
import PayBreakdown from '../components/PayBreakdown';
import PhotoPicker from '../components/PhotoPicker';
import Sheet from '../components/Sheet';
import AddExtraItemsSheet from '../components/AddExtraItemsSheet';
import Step from '../components/Step';
import Stepper from '../components/Stepper';
import { useToast } from '../components/Toast';
import { Badge, Banner, Card, FormError } from '../components/Bits';
import { Button } from '../components/Button';
import { Field, Input } from '../components/Field';
import { Spinner } from '../components/Spinner';
import { Screen, ScreenFooter, ScreenScroll, Stagger } from '../components/Screen';

const CASH_OPTIONS = [
  { id: 'collected', label: 'Collected' },
  { id: 'partial', label: 'Partial' },
  { id: 'not_paid', label: 'Not paid' },
];

const GIVE_BACK_REASONS = ['Vehicle problem', 'Not feeling well', 'Emergency', 'Cannot reach in time'];
const MISSED_REASONS = ['Customer unavailable', 'Wrong address', 'Customer asked to reschedule'];

export default function JobDetail({ jobId }) {
  // Refreshes so the customer's live position keeps moving.
  const { data, error, reload } = useResource(`/jobs/${jobId}`, { interval: 10_000 });
  const [today] = useState(() => dayKey(Date.now()));

  if (!data) {
    return (
      <Screen>
        <Header title="Job" />
        <LoadState error={error} onRetry={reload} />
      </Screen>
    );
  }

  const { job } = data;
  let subtitle = jobWindow(job, today);
  if (job.day === today) {
    subtitle = job.type === 'pickup' ? `Today, ${job.slotLabel}` : `Due by ${clockTime(job.dueAt)}`;
  }

  return (
    <Screen>
      <Header title={jobTitle(job)} subtitle={`${job.tripLabel ? `${job.tripLabel} · #${job.orderId} · ` : ''}${subtitle}`} />
      {job.status === 'assigned' ? (
        <JobForm
          job={job}
          customerLive={data.customerLive}
          items={data.items}
          canAddOns={data.canAddOns}
          cashDue={data.cashDue}
          total={data.total}
          addOns={data.addOns}
          onReload={reload}
        />
      ) : (
        <ScreenScroll safeBottom contentStyle={styles.detail}>
          <TripMap job={job} customerLive={data.customerLive} />
          <RouteStops job={job} stops={job.routeStops} />
          <Card>
            <Text accessibilityRole="header" style={styles.cardTitle}>
              {job.status === 'offered' ? 'Waiting for your answer' : `Job ${job.status}`}
            </Text>
            <Text style={styles.cardText}>{closedNote(job, today)}</Text>
          </Card>
          <BookedItems items={data.items} />
          {['offered', 'done'].includes(job.status) ? (
            <Card style={styles.earning}>
              <Text style={styles.earningTitle}>{job.status === 'done' ? 'You earned' : 'You will earn'}</Text>
              <PayBreakdown pay={job.pay} />
              {job.status === 'done' ? <Text style={styles.earningNote}>{job.paidOut ? 'Paid to you' : 'Waiting to be paid'}</Text> : null}
            </Card>
          ) : null}
        </ScreenScroll>
      )}
    </Screen>
  );
}

/** The other bookings in the same bulk-assigned run, in route order. */
function RouteStops({ job, stops }) {
  if (!job.route || !stops?.length) return null;
  return (
    <Card>
      <View style={[styles.cardTitleRow]}>
        <Text style={styles.cardTitleText}>This run · {stops.length} bookings</Text>
        <Badge>
          Stop {job.route.seq} of {job.route.total}
        </Badge>
      </View>
      <View>
        {stops.map((s) => (
          <View key={s.code} style={styles.stopRow}>
            <Text style={styles.stopText}>
              {s.current ? <Text style={styles.bold}>#{s.code} · this one</Text> : `#${s.code}`}
              {s.pieces ? ` · ${plural(s.pieces, 'piece')}` : ''}
            </Text>
            <Text style={[styles.cardText, styles.stopStatus]}>{s.status === 'done' ? 'Done' : s.address}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function closedNote(job, today) {
  if (job.status === 'cancelled') return 'The office removed this job. You do not need to do it.';
  return job.closedAt ? historyDetail(job, today) : 'Accept or decline it from the Jobs screen.';
}

/** The pickup or delivery pins (customer, shop and driver), with the fallback map. */
function TripMap({ job, customerLive }) {
  return <OrderLocationMap job={job} customerLive={customerLive} showNavigateLink={false} />;
}

function ContactCard({ job }) {
  const { navigate } = useRouter();
  const { customer } = job;
  const detail = job.type === 'pickup' ? customer.note && `"${customer.note}"` : `${plural(job.bags, 'bag')}, ${plural(job.pieces, 'piece')}`;

  return (
    <Card style={styles.contact}>
      <View style={styles.contactWho}>
        <View style={styles.contactPin}>
          <Icon name="pin" color={colors.blue} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.contactName}>{customer.name}</Text>
          <Text style={styles.contactText}>
            {customer.address}
            {detail ? ` · ${detail}` : ''}
          </Text>
        </View>
      </View>
      <View style={styles.contactActions}>
        <Button variant="blue" icon="navigate" onPress={() => navigate(`/jobs/${job.id}/navigate`)} style={styles.flex}>
          Navigate
        </Button>
        <Button
          variant="soft"
          icon="phone"
          onPress={() => openLink(`tel:${customer.phone}`)}
          style={[styles.flex, styles.callButton]}
          color={colors.white}
        >
          Call customer
        </Button>
      </View>
      {job.shop ? (
        <Text style={[styles.cardText, styles.shopLine]}>
          {job.type === 'pickup' ? 'Take the clothes to' : 'Collect the clothes from'}{' '}
          <Text accessibilityRole="link" style={styles.link} onPress={() => navigate(`/jobs/${job.id}/navigate?to=shop`)}>
            {job.shop.name}, {job.shop.address}
          </Text>
          {job.shop.phone ? (
            <>
              {' · '}
              <Text accessibilityRole="link" style={styles.link} onPress={() => openLink(`tel:${job.shop.phone}`)}>
                Call shop
              </Text>
            </>
          ) : null}
        </Text>
      ) : null}
    </Card>
  );
}

/** What the customer ordered, with the optional add-ons button. */
function BookedItems({ items, canAddOns, onOpenAddOns, total, cashDue, addOns }) {
  if (!items?.length) return null;
  return (
    <Card style={styles.booked}>
      <View style={styles.bookedHead}>
        <Text style={styles.bookedTitle}>Booked by customer</Text>
        {total > 0 ? (
          <Text style={styles.bookedMeta}>
            Total {formatRupees(total)}
            {cashDue > 0 ? ` · Collect at delivery: ${formatRupees(cashDue)}` : ''}
          </Text>
        ) : null}
      </View>
      <View>
        {items.map((item, i) => (
          <View key={i} style={styles.bookedRow}>
            <Text style={styles.bookedName}>{item.name}</Text>
            <Text style={styles.bookedQty}>× {item.qty}</Text>
          </View>
        ))}
      </View>
      {addOns?.length > 0 ? (
        <Text style={[styles.cardText, styles.addOnsNote]}>
          Includes {addOns.reduce((s, a) => s + (a.qty ?? 0), 0)} add-on item(s) added at pickup.
        </Text>
      ) : null}
      {canAddOns ? (
        <Button variant="soft" onPress={onOpenAddOns} style={styles.addOnsButton}>
          + Add extra laundry items
        </Button>
      ) : null}
    </Card>
  );
}

function JobForm({ job, customerLive, items, canAddOns, cashDue, total, addOns, onReload }) {
  const isPickup = job.type === 'pickup';
  const isCod = !isPickup && job.payment.method === 'cod';
  const { navigate } = useRouter();
  const { request } = useSession();
  const showToast = useToast();

  const [count, setCount] = useState({ bags: job.bags, pieces: job.pieces, weightKg: job.weightKg });

  useEffect(() => {
    // Extra items added at pickup raise the piece count shown here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCount((prev) => ({ ...prev, pieces: Math.max(prev.pieces ?? 0, job.pieces ?? 0) }));
  }, [job.pieces]);
  const [cashStatus, setCashStatus] = useState('collected');
  const [partial, setPartial] = useState('');
  const [photo, setPhoto] = useState(null);
  const [otp, setOtp] = useState('');
  const [otpFocused, setOtpFocused] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [stepBusy, setStepBusy] = useState('');
  const [addingItems, setAddingItems] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [givingBack, setGivingBack] = useState(false);
  const [choiceBusy, setChoiceBusy] = useState(false);
  const sending = useRef(false);

  const moveTrip = async (status, label) => {
    if (stepBusy) return;
    setStepBusy(status);
    setError('');
    try {
      await request(`/jobs/${job.id}/trip`, { method: 'POST', body: { status } });
      showToast(label || 'Status updated');
      await onReload?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setStepBusy('');
    }
  };

  // Any edit clears the last error message.
  const edit = (setter) => (value) => {
    setter(value);
    setError('');
  };

  const partialAmount = Number(partial);
  const partialInvalid = isCod && cashStatus === 'partial' && !(partialAmount > 0 && partialAmount < job.payment.amount);

  // The button label always says what is still missing.
  let blocker = '';
  if (otp.length < 4) blocker = `Enter OTP to ${isPickup ? 'confirm' : 'complete'}`;
  else if (partialInvalid) blocker = 'Enter the cash received';
  else if (!photo) blocker = `Take ${job.type} photo first`;

  const finish = (message) => {
    showToast(message);
    navigate(`/jobs?tab=${isPickup ? 'pickups' : 'deliveries'}`, { replace: true, transition: 'back' });
  };

  const handleSubmit = async () => {
    if (blocker || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    let details = {};
    if (isPickup) details = count;
    else if (isCod) {
      details = { cashStatus, ...(cashStatus === 'partial' && { collected: partialAmount }) };
    }

    try {
      await request(`/jobs/${job.id}/complete`, { method: 'POST', body: toFormData({ ...details, otp, photo }) });
      finish(isPickup ? 'Pickup confirmed' : 'Delivery completed');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    } finally {
      sending.current = false;
    }
  };

  // Give back / missed: one answer at a time.
  const choose = async (path, reason, close, message) => {
    if (choiceBusy) return;
    setChoiceBusy(true);
    try {
      await request(`/jobs/${job.id}/${path}`, { method: 'POST', body: { reason } });
      close(false);
      finish(message);
    } catch (err) {
      close(false);
      setError(err.message);
    } finally {
      setChoiceBusy(false);
    }
  };

  const giveBack = (reason) => choose('cancel', reason, setGivingBack, 'The booking went back to the shop');
  const reportMissed = (reason) => choose('missed', reason, setReporting, 'Marked as missed');

  const stepper = (key, label, min, max) => (
    <Stepper label={label} value={count[key]} min={min} max={max} onChange={(value) => edit(setCount)({ ...count, [key]: value })} />
  );

  // Prepaid deliveries have no cash step, so the numbering shifts up.
  const photoStep = isPickup || isCod ? 2 : 1;

  return (
    <>
      <ScreenScroll contentStyle={styles.detail}>
        <Stagger>
          <TripMap job={job} customerLive={customerLive} />
          <RouteStops job={job} stops={job.routeStops} />
          {job.trip?.steps?.length > 0 ? (
            <Card style={styles.tripSteps}>
              <View style={styles.tripHead}>
                <Text style={styles.tripTitle}>Trip status</Text>
                <Badge>{job.trip.label}</Badge>
              </View>
              <View style={styles.tripActions}>
                {job.trip.steps.map((s) => (
                  <Button
                    key={s.status}
                    variant={s.status.startsWith('arrived_') ? 'primary' : 'soft'}
                    disabled={Boolean(stepBusy)}
                    onPress={() => moveTrip(s.status, s.label)}
                    style={styles.tripButton}
                  >
                    {stepBusy === s.status ? 'Updating…' : s.status === 'arrived_at_pickup' ? 'Mark arrived at customer' : s.label}
                  </Button>
                ))}
              </View>
            </Card>
          ) : null}
          <ContactCard job={job} />
          <BookedItems
            items={items}
            canAddOns={canAddOns}
            total={total}
            cashDue={cashDue}
            addOns={addOns}
            onOpenAddOns={() => setAddingItems(true)}
          />

          {isPickup ? (
            <Card style={styles.counts}>
              <Step number={1}>Count the clothes</Step>
              {stepper('bags', 'Bags', 1, 50)}
              {stepper('pieces', 'Pieces', 1, 500)}
              {stepper('weightKg', 'Weight (kg)', 0, 200)}
            </Card>
          ) : null}

          {isCod ? (
            <View style={styles.cash}>
              <View style={styles.cashTop}>
                <Step number={1}>Collect cash</Step>
                <Text style={styles.cashAmount}>{formatRupees(job.payment.amount)}</Text>
              </View>
              <View style={styles.cashOptions} accessibilityRole="radiogroup" accessibilityLabel="Collect cash">
                {CASH_OPTIONS.map((option) => {
                  const on = cashStatus === option.id;
                  return (
                    <Pressable
                      key={option.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => edit(setCashStatus)(option.id)}
                      style={({ pressed }) => [styles.cashOption, on && styles.cashOptionOn, pressed && styles.pressed]}
                    >
                      <Text style={[styles.cashOptionText, on && styles.cashOptionTextOn]}>{option.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {cashStatus === 'partial' ? (
                <Field label="Cash received (₹)" style={styles.partial}>
                  <Input
                    keyboardType="number-pad"
                    maxLength={6}
                    placeholder={`Less than ${job.payment.amount}`}
                    value={partial}
                    onChangeText={(value) => edit(setPartial)(value.replace(/\D/g, ''))}
                    style={styles.partialInput}
                  />
                </Field>
              ) : null}
            </View>
          ) : null}

          {!isPickup && !isCod ? (
            <Banner tone="green" icon={<Icon name="check" size={18} strokeWidth={2.8} color={colors.successInk} />}>
              Already paid. Do not collect cash.
            </Banner>
          ) : null}

          <PhotoPicker step={photoStep} label={`Take ${job.type} photo`} photo={photo} onSelect={edit(setPhoto)} />

          <View style={styles.otp}>
            <Step number={photoStep + 1} done={otp.length === 4}>
              {isPickup ? 'Ask customer for pickup OTP' : 'Enter delivery OTP'}
            </Step>
            <TextInput
              accessibilityLabel={isPickup ? 'Pickup OTP' : 'Delivery OTP'}
              keyboardType="number-pad"
              autoComplete="off"
              maxLength={4}
              placeholder="0000"
              placeholderTextColor={colors.disabledText}
              value={otp}
              onChangeText={(value) => edit(setOtp)(value.replace(/\D/g, ''))}
              onFocus={() => setOtpFocused(true)}
              onBlur={() => setOtpFocused(false)}
              style={[styles.otpInput, otpFocused && styles.otpFocused]}
            />
          </View>

          {error ? <FormError>{error}</FormError> : null}

          <Card style={styles.earning}>
            <Text style={styles.earningTitle}>Your earning for this trip</Text>
            <PayBreakdown pay={job.pay} />
          </Card>

          <Pressable accessibilityRole="button" onPress={() => setReporting(true)} style={styles.report}>
            <Text style={styles.reportText}>Could not {isPickup ? 'pick up' : 'deliver'}?</Text>
          </Pressable>
          {isPickup || ['accepted', 'heading_to_pickup', 'arrived_at_pickup'].includes(job.trip?.status) ? (
            <Pressable accessibilityRole="button" onPress={() => setGivingBack(true)} style={styles.report}>
              <Text style={styles.reportText}>Cannot do this {isPickup ? 'pickup' : 'return delivery'}? Give it back</Text>
            </Pressable>
          ) : null}
        </Stagger>
      </ScreenScroll>

      <ScreenFooter>
        <Button variant="primary" large disabled={Boolean(blocker) || busy} onPress={handleSubmit}>
          {busy ? <Spinner /> : blocker || (isPickup ? 'Confirm pickup' : 'Complete delivery')}
        </Button>
      </ScreenFooter>

      <Sheet open={addingItems} title="Add extra laundry items" onClose={() => setAddingItems(false)}>
        <AddExtraItemsSheet
          jobId={job.id}
          onDone={async (res) => {
            setAddingItems(false);
            if (res?.pieces) setCount((prev) => ({ ...prev, pieces: Math.max(prev.pieces ?? 0, res.pieces) }));
            await onReload?.();
          }}
        />
      </Sheet>

      <Sheet
        open={givingBack}
        title={isPickup ? 'Give this pickup back' : 'Give this return delivery back'}
        onClose={() => setGivingBack(false)}
      >
        <Text style={styles.sheetText}>The shop will find another driver. You can give back only a few bookings a day.</Text>
        <Choices reasons={GIVE_BACK_REASONS} disabled={choiceBusy} onChoose={giveBack} />
      </Sheet>

      <Sheet open={reporting} title="Mark as missed" onClose={() => setReporting(false)}>
        <Choices reasons={MISSED_REASONS} disabled={choiceBusy} onChoose={reportMissed} />
      </Sheet>
    </>
  );
}

/** `.choices`: one full-width button per reason. */
function Choices({ reasons, disabled, onChoose }) {
  return (
    <View style={styles.choices}>
      {reasons.map((reason) => (
        <Pressable
          key={reason}
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => onChoose(reason)}
          style={({ pressed }) => [styles.choice, pressed && styles.pressed, disabled && styles.dim]}
        >
          <Text style={styles.choiceText}>{reason}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: '700' },
  pressed: { transform: [{ scale: 0.97 }] },
  dim: { opacity: 0.55 },
  detail: { gap: 12, paddingTop: 14 },
  cardTitle: { paddingTop: 16, paddingHorizontal: 16, fontSize: 15, fontWeight: '700', color: colors.ink, textTransform: 'capitalize' },
  cardTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 16, paddingHorizontal: 16 },
  cardTitleText: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: colors.ink },
  cardText: { paddingTop: 4, paddingHorizontal: 16, paddingBottom: 16, color: colors.subtle, fontSize: 13, fontWeight: '500' },
  stopRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, paddingHorizontal: 0 },
  stopText: { flexShrink: 1, fontSize: 14, color: colors.ink },
  stopStatus: { flexShrink: 1, textAlign: 'right' },
  earning: { paddingVertical: 14, paddingHorizontal: 16 },
  earningTitle: { marginBottom: 8, fontSize: 14, fontWeight: '700', color: colors.ink },
  earningNote: { marginTop: 8, color: colors.subtle, fontSize: 12, fontWeight: '600' },
  contact: { padding: 14 },
  contactWho: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  contactPin: { marginTop: 2 },
  contactName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  contactText: { color: colors.subtle, fontSize: 12.5, fontWeight: '500', lineHeight: 18 },
  contactActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  callButton: { backgroundColor: colors.green },
  shopLine: { paddingHorizontal: 0, paddingBottom: 0, marginTop: 8 },
  link: { color: colors.blue },
  booked: { padding: 16 },
  bookedHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 6 },
  bookedTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  bookedMeta: { fontSize: 12.5, fontWeight: '700', color: colors.blue },
  bookedRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6 },
  bookedName: { flexShrink: 1, fontSize: 13.5, color: colors.ink },
  bookedQty: { fontSize: 13.5, fontWeight: '700', color: colors.ink },
  addOnsNote: { marginTop: 8, paddingHorizontal: 0, paddingBottom: 0 },
  addOnsButton: { marginTop: 10, alignSelf: 'stretch' },
  tripSteps: { gap: 10, paddingVertical: 14, paddingHorizontal: 16 },
  tripHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tripTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  tripActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tripButton: { flexGrow: 1, minHeight: 42 },
  counts: { gap: 10, padding: 14 },
  cash: { padding: 14, backgroundColor: colors.amberBg, borderRadius: 22 },
  cashTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  cashAmount: { color: colors.amberInk, fontSize: 30, fontWeight: '700', lineHeight: 36 },
  cashOptions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  cashOption: {
    flex: 1,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    borderRadius: 14,
  },
  cashOptionOn: { backgroundColor: colors.ink },
  cashOptionText: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
  cashOptionTextOn: { color: colors.white },
  partial: { marginTop: 12 },
  partialInput: { backgroundColor: colors.white },
  otp: { gap: 10 },
  otpInput: {
    width: '100%',
    height: 66,
    paddingLeft: 14,
    paddingVertical: 0,
    backgroundColor: colors.fill,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: radius.base,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: 14,
    textAlign: 'center',
    color: colors.ink,
  },
  otpFocused: { backgroundColor: colors.white, borderColor: colors.blue },
  report: { alignSelf: 'center', minHeight: 32, justifyContent: 'center' },
  reportText: { color: colors.subtle, fontSize: 13, fontWeight: '700', textDecorationLine: 'underline', textAlign: 'center' },
  sheetText: { marginBottom: 12, fontSize: 14, lineHeight: 21, color: colors.ink },
  choices: { gap: 10 },
  choice: {
    minHeight: 52,
    justifyContent: 'center',
    paddingHorizontal: 16,
    backgroundColor: colors.fill,
    borderRadius: radius.base,
  },
  choiceText: { fontSize: 13.5, fontWeight: '600', color: colors.ink },
});
