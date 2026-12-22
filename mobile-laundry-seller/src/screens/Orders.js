import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ClipboardList } from 'lucide-react-native';
import { colors, radius, shadows } from '../theme';
import { useSession } from '../session/SessionContext';
import { askPermission, permissionStatus } from '../push';
import { Card, Line, Row } from '../components/Card';
import { B, H2, Muted, Txt } from '../components/Txt';
import { Badge, Badges } from '../components/Badge';
import { Button } from '../components/Buttons';
import { Message, MessageText } from '../components/Message';
import { Spinner } from '../components/Spinner';
import { EmptyCard } from '../components/Bits';
import { Dialog } from '../components/Dialog';
import { CheckBox, Field, Input, Radio } from '../components/Field';
import { Select } from '../components/Select';
import { dayLabel, todayKey } from '../utils/format';
import Assignment from './Assignment';

const PICKED_UP = 2;
const READY = 4;
const DELIVERED = 6;
const SELF = ['SELF_DROP_OFF', 'SELF_COLLECTION'];
const METHOD_LABELS = {
  SELF_DROP_OFF: 'Customer self drop-off',
  SELLER_PICKUP: 'Seller pickup',
  SELF_COLLECTION: 'Customer self collection',
  SELLER_DELIVERY: 'Seller delivery',
};
const LEG_STATUS = {
  AWAITING_DROP_OFF: 'Waiting for drop-off',
  NOT_DROPPED_OFF: 'Drop-off missed',
  AWAITING_DRIVER: 'Driver to be assigned',
  DRIVER_ASSIGNED: 'Driver assigned',
  PICKED_UP: 'With the driver',
  RECEIVED: 'Received',
  PENDING: 'After processing',
  AWAITING_CHOICE: 'Awaiting customer choice',
  READY_FOR_COLLECTION: 'Ready for collection',
  UNCOLLECTED: 'Not collected yet',
  COLLECTED: 'Collected',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};
const REJECT_REASONS = ['Shop is too busy', 'We do not clean these items', 'Shop is closed that day'];
const BULK_OK = ['AWAITING_ESTIMATE', 'PERSONAL_WINDOW', 'PERSONAL_ASSIGNMENT_EXPIRED', 'BROADCAST_FAILED'];

const isDone = (order) =>
  order.status === 'Cancelled' ||
  (order.stage === DELIVERED && (order.legacy || order.customerConfirmed || !order.actions?.length));

const BULK_LEGS = {
  pickup: {
    label: 'pickup',
    noun: 'pickups',
    eligible: (order) =>
      Boolean(order.assignment) && !isDone(order) && order.stage < PICKED_UP && BULK_OK.includes(order.assignment.state),
  },
  delivery: {
    label: 'return delivery',
    noun: 'return deliveries',
    eligible: (order) =>
      Boolean(order.returnAssignment) &&
      !order.awaitingReturnChoice &&
      !isDone(order) &&
      order.stage === READY &&
      BULK_OK.includes(order.returnAssignment.state),
  },
};
const isBulkEligible = (order, leg = 'pickup') => BULK_LEGS[leg].eligible(order);

/**
 * One button per step: Confirm booking -> Receive clothes (OTP) -> Laundry processing
 * -> Ready for collection/delivery -> Hand over to customer (OTP) -> Mark as completed.
 */
function primaryAction(order) {
  const actions = order.actions ?? [];
  if (!actions.length) return null;
  return (
    actions.find((a) => a.step === 'accept') ??
    actions.find((a) => a.step === 'readyCollect' || a.step === 'ready') ??
    actions.find((a) => a.step !== 'dispatch' && a.step !== 'cancelDispatch') ??
    null
  );
}

/** The day the next hand-over is due: pickup first, then delivery. */
const dueDay = (order) => (order.stage < PICKED_UP ? order.pickupDay : order.deliveryDay) ?? '9999-99-99';
const isNewOrder = (order) => !order.legacy && !order.accepted && order.stage === 0;
const isRegularOrder = (order) => Boolean(order.isRegularDaily || order.batchId);
const isFutureScheduled = (order, today) => order.stage < PICKED_UP && Boolean(order.pickupDay) && order.pickupDay > today;
/** Immediate bookings (and Day 1 of a new multi-day batch) stay in Current & New until accepted. */
const isCurrentOrder = (order, today) =>
  !isFutureScheduled(order, today) || (isNewOrder(order) && (!order.batchIndex || order.batchIndex === 1));

function compareCurrent(a, b) {
  const newDiff = Number(isNewOrder(b)) - Number(isNewOrder(a));
  if (newDiff !== 0) return newDiff;
  const dayDiff = dueDay(a).localeCompare(dueDay(b));
  if (dayDiff !== 0) return dayDiff;
  if (a.batchId && a.batchId === b.batchId) return (a.batchIndex ?? 0) - (b.batchIndex ?? 0);
  return String(b.placedAt ?? '').localeCompare(String(a.placedAt ?? ''));
}

function compareScheduled(a, b) {
  const dayDiff = dueDay(a).localeCompare(dueDay(b));
  if (dayDiff !== 0) return dayDiff;
  if (a.batchId && a.batchId === b.batchId) return (a.batchIndex ?? 0) - (b.batchIndex ?? 0);
  return String(a.placedAt ?? '').localeCompare(String(b.placedAt ?? ''));
}

function dueBadge(order, today) {
  if (isDone(order) || order.stage >= DELIVERED) return null;
  const day = dueDay(order);
  const first = order.pickupMethod === 'SELF_DROP_OFF' ? 'Drop-off' : 'Pickup';
  const back = order.returnMethod === 'SELF_COLLECTION' ? 'Collection' : 'Delivery';
  const what = order.stage < PICKED_UP ? first : back;
  if (day < today) return { tone: 'red', label: `${what} late` };
  if (day === today) return { tone: 'amber', label: `${what} today` };
  if (order.stage < PICKED_UP && day !== '9999-99-99') return { tone: 'grey', label: `${what} ${dayLabel(day)}` };
  return null;
}

const FILTER_OPTIONS = [
  ['all', 'All'],
  ['current', 'Current & New'],
  ['regular', 'Regular / Daily'],
  ['upcoming', 'Upcoming'],
];

const FILTER_EMPTY = {
  all: 'No active orders right now.',
  current: 'No current or new bookings right now.',
  regular: 'No Regular or Daily bookings active right now.',
  upcoming: 'No bookings scheduled for upcoming days.',
};

/** The Orders tab (web Orders.jsx). */
export default function Orders({ request, orders, error, load, commissionHold, onGoToEarnings }) {
  const { registerPush } = useSession();
  const [done, setDone] = useState(false);
  const [view, setView] = useState('all');
  const [permission, setPermission] = useState(null);
  // The step or rejection waiting on the owner, as { type, order, action }.
  const [asking, setAsking] = useState(null);
  const [busy, setBusy] = useState('');
  const [failed, setFailed] = useState(null);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkLeg, setBulkLeg] = useState('pickup');
  const [selected, setSelected] = useState(() => new Set());
  const [bulkAssigning, setBulkAssigning] = useState(false);

  useEffect(() => {
    let alive = true;
    permissionStatus()
      .then((status) => alive && setPermission(status))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const turnOnNotifications = async () => {
    const status = await askPermission().catch(() => 'denied');
    setPermission(status);
    if (status === 'granted') registerPush?.();
  };

  const startBulkMode = (leg) => {
    setBulkLeg(leg);
    setBulkMode(true);
  };

  const toggleSelected = (code) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  const exitBulkMode = () => {
    setBulkMode(false);
    setSelected(new Set());
  };

  const send = async (order, action, body) => {
    try {
      await request(`/orders/${order.code}/${action}`, { method: 'POST', body });
    } finally {
      load();
    }
  };

  const advance = async (order, action) => {
    if (busy) return undefined;
    setFailed(null);
    if (action.needsOtp || action.needsPieces) return setAsking({ type: 'otp', order, action });
    setBusy(order.code);
    try {
      await send(order, 'advance', { step: action.step });
    } catch (err) {
      setFailed({ code: order.code, message: err.message });
    }
    setBusy('');
    return undefined;
  };

  const today = todayKey();
  const activeOrders = orders ? orders.filter((order) => !isDone(order)) : null;
  const completedOrders = orders ? orders.filter((order) => isDone(order)) : null;
  const currentOrders = activeOrders ? activeOrders.filter((o) => isCurrentOrder(o, today)).sort(compareCurrent) : [];
  const scheduledOrders = activeOrders ? activeOrders.filter((o) => !isCurrentOrder(o, today)).sort(compareScheduled) : [];
  const regularOrders = activeOrders ? activeOrders.filter(isRegularOrder).sort(compareScheduled) : [];
  const upcomingOrders = activeOrders ? activeOrders.filter((o) => isFutureScheduled(o, today)).sort(compareScheduled) : [];
  const filteredActive =
    view === 'current' ? currentOrders : view === 'regular' ? regularOrders : view === 'upcoming' ? upcomingOrders : activeOrders;

  const renderOrderCard = (order) => (
    <OrderCard
      key={order.code}
      order={order}
      today={today}
      request={request}
      load={load}
      send={send}
      busy={busy === order.code}
      failed={failed?.code === order.code ? failed.message : ''}
      commissionHold={commissionHold}
      onGoToEarnings={onGoToEarnings}
      bulkMode={bulkMode}
      bulkEligible={isBulkEligible(order, bulkLeg)}
      checked={selected.has(order.code)}
      onToggle={toggleSelected}
      onAdvance={advance}
      onAsk={setAsking}
    />
  );

  return (
    <>
      {permission === 'undetermined' && (
        <Button variant="soft" label="Turn on order notifications" onPress={turnOnNotifications} />
      )}
      <View style={styles.segment} accessibilityLabel="Orders">
        {[
          [false, 'Active'],
          [true, 'Completed'],
        ].map(([value, label]) => {
          const on = done === value;
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setDone(value)}
              style={[styles.segmentItem, on && styles.segmentOn]}
            >
              <Text style={[styles.segmentText, on && styles.segmentTextOn]}>
                {label}
                {orders ? ` (${orders.filter((o) => isDone(o) === value).length})` : ''}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {!done && orders && (
        <View style={styles.bulkBar}>
          {!bulkMode ? (
            <>
              {orders.some((o) => isBulkEligible(o, 'pickup')) && (
                <Button variant="ghost" label="Bulk assign pickups" onPress={() => startBulkMode('pickup')} />
              )}
              {orders.some((o) => isBulkEligible(o, 'delivery')) && (
                <Button variant="ghost" label="Bulk assign returns" onPress={() => startBulkMode('delivery')} />
              )}
            </>
          ) : (
            <>
              <Muted style={styles.flexShrink}>
                {selected.size} selected · {BULK_LEGS[bulkLeg].noun}
              </Muted>
              <Button label="Assign to driver" disabled={selected.size === 0} onPress={() => setBulkAssigning(true)} />
              <Button variant="ghost" label="Cancel" onPress={exitBulkMode} />
            </>
          )}
        </View>
      )}
      {!done && orders && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rail}
          accessibilityLabel="Filter active orders"
        >
          {FILTER_OPTIONS.map(([id, label]) => {
            const count =
              id === 'all'
                ? activeOrders.length
                : id === 'current'
                  ? currentOrders.length
                  : id === 'regular'
                    ? regularOrders.length
                    : upcomingOrders.length;
            const on = view === id;
            const violet = on && id === 'regular';
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => setView(id)}
                style={[styles.chip, on && styles.chipOn, violet && styles.chipViolet]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn, violet && styles.chipTextViolet]}>{label}</Text>
                <View style={[styles.count, on && styles.countOn, violet && styles.countViolet]}>
                  <Text style={[styles.countText, on && styles.countTextOn]}>{count}</Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      {error ? <Message kind="alert">{error}</Message> : null}
      {!orders && !error && <Spinner />}
      {!done && orders && filteredActive.length === 0 && <EmptyCard icon={ClipboardList}>{FILTER_EMPTY[view]}</EmptyCard>}
      {done && completedOrders?.length === 0 && <EmptyCard icon={ClipboardList}>No completed orders yet.</EmptyCard>}
      {!done && view === 'all' && orders && activeOrders.length > 0 && (
        <>
          {currentOrders.length > 0 && (
            <>
              <GroupHead
                dot={colors.blue}
                title="Current & New"
                count={currentOrders.length}
                sub="New requests, today’s pickups & in-shop"
              />
              {currentOrders.map(renderOrderCard)}
            </>
          )}
          {scheduledOrders.length > 0 && (
            <>
              <GroupHead
                scheduled
                dot={colors.violet}
                title="Scheduled · Upcoming"
                count={scheduledOrders.length}
                sub="Future pickups & regular multi-day slots"
              />
              {scheduledOrders.map(renderOrderCard)}
            </>
          )}
        </>
      )}
      {!done && view !== 'all' && filteredActive?.map(renderOrderCard)}
      {done && completedOrders?.map(renderOrderCard)}
      {asking?.type === 'otp' && <OtpDialog {...asking} send={send} onClose={() => setAsking(null)} />}
      {asking?.type === 'dispatch' && (
        <Dialog
          title={`Deliver #${asking.order.code} yourselves?`}
          message="Use this only if your shop is delivering directly instead of sending a driver. Pending driver requests will not go out."
          submitLabel="Yes, deliver ourselves"
          onSubmit={() => send(asking.order, 'advance', { step: 'dispatch' })}
          onClose={() => setAsking(null)}
        />
      )}
      {asking?.type === 'reject' && <RejectDialog {...asking} send={send} onClose={() => setAsking(null)} />}
      {asking?.type === 'propose' && <ProposeDialog {...asking} send={send} onClose={() => setAsking(null)} />}
      {bulkAssigning && (
        <BulkAssignDialog
          request={request}
          codes={[...selected]}
          leg={bulkLeg}
          onDone={() => {
            setBulkAssigning(false);
            exitBulkMode();
            load();
          }}
          onClose={() => setBulkAssigning(false)}
        />
      )}
    </>
  );
}

function GroupHead({ dot, title, count, sub, scheduled }) {
  return (
    <View style={[styles.groupHead, scheduled && styles.groupHeadScheduled]}>
      <View style={styles.groupTitle}>
        <View style={[styles.dot, { backgroundColor: dot }]} />
        <Text style={styles.groupTitleText}>{title.toUpperCase()}</Text>
        <View style={styles.groupCount}>
          <Text style={styles.groupCountText}>{count}</Text>
        </View>
      </View>
      <Text style={styles.groupSub}>{sub}</Text>
    </View>
  );
}

/** One booking card. */
function OrderCard({
  order,
  today,
  request,
  load,
  send,
  busy,
  failed,
  commissionHold,
  onGoToEarnings,
  bulkMode,
  bulkEligible,
  checked,
  onToggle,
  onAdvance,
  onAsk,
}) {
  const due = dueBadge(order, today);
  const finished = isDone(order);
  const isNew = !finished && isNewOrder(order);
  const isRegular = isRegularOrder(order);
  const isUpcoming = !finished && isFutureScheduled(order, today);
  const isFollowUpDay = Boolean(order.batchId && (order.batchIndex ?? 1) > 1 && isUpcoming);
  const cardTone = isNew && !isFollowUpDay ? 'new' : isUpcoming ? 'scheduled' : undefined;
  const scheduleLabel =
    order.batchId && order.batchTotal
      ? `${isRegular ? 'Regular · ' : ''}Day ${order.batchIndex} of ${order.batchTotal}`
      : isRegular
        ? 'Regular / Daily'
        : '';

  const selfPickup = order.pickupMethod === 'SELF_DROP_OFF';
  const selfReturn = order.returnMethod === 'SELF_COLLECTION';
  const anyCourier = !selfPickup || !selfReturn;
  const deliveryAddr = selfPickup && !selfReturn ? order.returnLeg?.address || order.address : order.address;

  const action = primaryAction(order);
  const dispatchAction = order.actions?.find((a) => a.step === 'dispatch');
  const cancelDispatchAction = order.actions?.find((a) => a.step === 'cancelDispatch');
  const blocked = action?.step === 'accept' && commissionHold;
  const canPropose =
    !finished && order.stage < DELIVERED && !order.pendingChange && !order.legacy && !order.awaitingReturnChoice;
  const hasSecondary = Boolean(dispatchAction || cancelDispatchAction || canPropose || order.canReject);

  return (
    <Card tone={cardTone}>
      <Line top>
        {bulkMode && (
          <CheckBox
            accessibilityLabel={`Select #${order.code} for bulk assign`}
            disabled={!bulkEligible}
            checked={checked}
            onChange={() => onToggle(order.code)}
          />
        )}
        <View style={styles.cardId}>
          <View style={styles.cardCode}>
            <H2 numberOfLines={1}>#{order.code}</H2>
            {isNew && <Badge tone="blue" label="New" />}
          </View>
          <Muted>{order.customerName}</Muted>
        </View>
        <Badges>
          {due && <Badge tone={due.tone} label={due.label} />}
          <Badge
            tone={order.status === 'Cancelled' ? 'red' : order.stage === DELIVERED ? 'green' : 'blue'}
            label={order.statusLabel ?? order.status}
          />
        </Badges>
      </Line>
      {scheduleLabel ? (
        <View style={styles.tags}>
          <Badge tone="violet" label={scheduleLabel} />
        </View>
      ) : null}
      {order.status !== 'Cancelled' && (
        <View style={styles.progress}>
          {order.timeline?.length
            ? order.timeline.map((step) => <View key={step.key} style={[styles.bar, step.done && styles.barDone]} />)
            : Array.from({ length: DELIVERED + 1 }, (_, i) => (
                <View key={i} style={[styles.bar, i <= order.stage && styles.barDone]} />
              ))}
        </View>
      )}
      <ItemLines items={order.items} />
      {order.instructions ? <Message kind="note">{`“${order.instructions}”`}</Message> : null}

      {!finished && !order.legacy && order.stage === 0 && (
        order.accepted || isFollowUpDay ? (
          <Muted>
            {order.accepted
              ? selfPickup
                ? 'Booking accepted · Waiting for customer drop-off'
                : 'Booking accepted · Assign pickup driver'
              : 'Scheduled day · Accept to confirm pickup slot'}
          </Muted>
        ) : (
          <Message kind="note">New booking · Accept to confirm with customer</Message>
        )
      )}
      <Line divided>
        <Muted style={styles.flexShrink}>
          {selfPickup ? 'Drop-off' : 'Pickup'} {dayLabel(order.pickupDay)} · {selfReturn ? 'Collection' : 'Delivery'}{' '}
          {dayLabel(order.deliveryDay)}
        </Muted>
        <B style={styles.amount}>₹{order.subtotal}</B>
      </Line>
      {!finished && (
        <Muted>
          {order.cashToCollect > 0
            ? `${selfReturn ? 'Collect at counter' : 'Cash on delivery'}: ₹${order.cashToCollect}`
            : 'Already paid'}
        </Muted>
      )}
      {order.pickupLeg && <Legs order={order} />}
      {Boolean((anyCourier && deliveryAddr) || order.phone) && (
        <Muted>
          {anyCourier && deliveryAddr
            ? `${selfPickup && !selfReturn ? `Deliver to ${deliveryAddr}` : deliveryAddr}${order.phone ? ' · ' : ''}`
            : ''}
          {order.phone ? (
            <Text
              accessibilityRole="link"
              style={styles.link}
              onPress={() => Linking.openURL(`tel:${order.phone}`).catch(() => {})}
            >
              Call {order.phone}
            </Text>
          ) : null}
        </Muted>
      )}
      {order.assignment && !finished && order.stage < PICKED_UP && (
        <Assignment request={request} order={order} onChange={load} />
      )}
      {order.returnAssignment && !order.awaitingReturnChoice && !finished && order.stage === READY && (
        <Assignment request={request} order={order} onChange={load} leg="delivery" />
      )}
      {order.awaitingReturnChoice && !finished && (
        <Message kind="note">Laundry completed · Waiting for customer to choose driver delivery or self-collection.</Message>
      )}
      {order.pendingChange && <PendingChange order={order} change={order.pendingChange} send={send} />}
      {failed ? <Message kind="alert">{failed}</Message> : null}

      {blocked && (
        <Message kind="alert">
          <Text>
            <MessageText kind="alert">Please pay the admin to accept this booking. </MessageText>
            <Text style={styles.payNow} onPress={onGoToEarnings} accessibilityRole="button">
              Pay now
            </Text>
          </Text>
        </Message>
      )}
      {action && (
        <Button inCard label={action.label} disabled={busy || blocked} onPress={() => onAdvance(order, action)} />
      )}
      {hasSecondary && (
        <View style={styles.secondary}>
          {dispatchAction && (
            <Button
              variant="ghost"
              inCard
              label={dispatchAction.label}
              disabled={busy}
              style={styles.secondaryButton}
              textStyle={styles.secondaryText}
              onPress={() => onAsk({ type: 'dispatch', order, action: dispatchAction })}
            />
          )}
          {cancelDispatchAction && (
            <Button
              variant="ghost"
              inCard
              label={cancelDispatchAction.label}
              disabled={busy}
              style={styles.secondaryButton}
              textStyle={styles.secondaryText}
              onPress={() => onAdvance(order, cancelDispatchAction)}
            />
          )}
          {canPropose && (
            <Button
              variant="ghost"
              inCard
              label="Offer another option"
              style={styles.secondaryButton}
              textStyle={styles.secondaryText}
              onPress={() => onAsk({ type: 'propose', order })}
            />
          )}
          {order.canReject && (
            <Button
              variant="ghost"
              inCard
              reject
              label="Reject order"
              style={styles.secondaryButton}
              textStyle={styles.secondaryText}
              onPress={() => onAsk({ type: 'reject', order })}
            />
          )}
        </View>
      )}
    </Card>
  );
}

/** `.ls-lines`: the items of a booking. */
function ItemLines({ items }) {
  return (
    <View style={styles.lines}>
      {(items ?? []).map((item) => (
        <Line key={item.name}>
          <Txt style={styles.lineText}>{item.name}</Txt>
          <Muted style={styles.lineQty}>× {item.qty}</Muted>
        </Line>
      ))}
    </View>
  );
}

/** How the clothes come in and go back, and where each leg has got to. */
function Legs({ order }) {
  const { width } = useWindowDimensions();
  const leg = (title, l) => (
    <View style={[styles.leg, width > 380 && styles.legHalf]}>
      <Text style={styles.legTitle}>{title.toUpperCase()}</Text>
      <Text style={styles.legText}>{METHOD_LABELS[l?.method] ?? ''}</Text>
      <Text style={[styles.legText, styles.legMuted]}>
        {LEG_STATUS[l?.status] ?? l?.status}
        {l?.slotLabel ? ` · ${dayLabel(l.day)} ${l.slotLabel}` : ''}
      </Text>
      {!l?.self && l?.address ? <Text style={[styles.legText, styles.legMuted]}>{l.address}</Text> : null}
      {l?.countedPieces ? <Text style={[styles.legText, styles.legMuted]}>{l.countedPieces} pieces counted</Text> : null}
    </View>
  );
  return (
    <View style={styles.legs}>
      {leg('Clothes in', order.pickupLeg)}
      {leg('Clothes back', order.returnLeg)}
    </View>
  );
}

/** A change the customer asked for, or one this shop proposed. Never applied without the other side. */
function PendingChange({ order, change, send }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const answer = async (what) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await send(order, `changes/${change.id}/${what}`, {});
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  const theirs = change.requestedBy === 'customer';
  const leg = change.leg === 'pickup' ? 'Clothes in' : 'Clothes back';
  return (
    <View style={styles.change}>
      <B style={styles.changeTitle}>
        {theirs ? 'The customer asks to change this booking' : 'Waiting for the customer to answer your proposal'}
      </B>
      <Txt style={styles.changeText}>
        {leg}: {change.fromLabel} → {change.toLabel}
        {change.amount
          ? ` · ${change.amount > 0 ? 'customer pays' : 'customer gets back'} ₹${Math.abs(change.amount)}`
          : ''}
      </Txt>
      {change.reason ? <Muted>“{change.reason}”</Muted> : null}
      {error ? <Message kind="alert">{error}</Message> : null}
      <Row>
        {theirs ? (
          <>
            <Button variant="ghost" inCard label="Reject" disabled={busy} onPress={() => answer('reject')} style={styles.flex} />
            <Button inCard label="Approve" disabled={busy} onPress={() => answer('approve')} style={styles.flex} />
          </>
        ) : (
          <Button
            variant="ghost"
            inCard
            label="Withdraw proposal"
            disabled={busy}
            onPress={() => answer('withdraw')}
            style={styles.flex}
          />
        )}
      </Row>
    </View>
  );
}

/**
 * Both ways of handing out many selected bookings at once: one of the shop's own drivers
 * (stops ordered out from the shop) or a broadcast to nearby independent drivers.
 */
function BulkAssignDialog({ request, codes, leg, onDone, onClose }) {
  const [mode, setMode] = useState('personal');
  const [drivers, setDrivers] = useState(null);
  const [linkId, setLinkId] = useState('');
  const [loadError, setLoadError] = useState('');
  const [result, setResult] = useState(null);
  // Set the instant assign() succeeds, before Dialog's own onClose fires, so that the
  // auto-close is told apart from Back: the result screen takes over instead.
  const assignedRef = useRef(false);

  useEffect(() => {
    request('/drivers')
      .then(({ drivers: all }) => setDrivers((all ?? []).filter((d) => d.invitation === 'accepted')))
      .catch((err) => setLoadError(err.message));
  }, [request]);

  const assign = async () => {
    const res =
      mode === 'personal'
        ? await request('/orders/assignment/bulk-personal', { method: 'POST', body: { codes, linkId, leg } })
        : await request('/orders/assignment/bulk-broadcast', { method: 'POST', body: { codes, leg } });
    assignedRef.current = true;
    setResult(res);
  };

  if (result) {
    const results = result.results ?? [];
    const ok = results.filter((r) => r.ok).length;
    return (
      <Dialog title="Bulk assign" message="" submitLabel="Done" onSubmit={async () => {}} onClose={onDone}>
        <Message kind="info">
          {`${ok} of ${results.length} ${mode === 'personal' ? 'assigned' : 'sent to nearby drivers'}.`}
        </Message>
        {results
          .filter((r) => !r.ok)
          .map((r) => (
            <Message key={r.code} kind="alert">
              {`#${r.code}: ${r.error}`}
            </Message>
          ))}
      </Dialog>
    );
  }

  return (
    <Dialog
      title={`${mode === 'personal' ? 'Assign' : 'Broadcast'} ${codes.length} ${
        codes.length === 1 ? 'booking' : 'bookings'
      } · ${BULK_LEGS[leg].label}`}
      message={
        mode === 'personal'
          ? 'Stops are ordered out from your shop automatically.'
          : 'Each booking is offered to nearby independent drivers on its own; the first to accept gets it.'
      }
      submitLabel={mode === 'personal' ? 'Assign' : 'Broadcast'}
      disabled={mode === 'personal' && !linkId}
      onSubmit={assign}
      onClose={() => {
        if (!assignedRef.current) onClose();
      }}
    >
      <View style={styles.bulkMode} accessibilityLabel="Bulk assign mode">
        {[
          ['personal', 'My driver'],
          ['broadcast', 'Nearby drivers'],
        ].map(([value, label]) => {
          const on = mode === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setMode(value)}
              style={[styles.bulkModeButton, on && styles.bulkModeOn]}
            >
              <Text style={[styles.bulkModeText, on && styles.bulkModeTextOn]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {mode === 'personal' ? (
        <>
          {!drivers && !loadError && <Spinner />}
          {drivers?.length === 0 && <Muted>You have no drivers yet. Invite one in the Drivers tab.</Muted>}
          {drivers?.map((driver) => (
            <Pressable key={driver.id} onPress={() => setLinkId(driver.id)} accessibilityRole="radio">
              <Line>
                <View style={styles.radioRow}>
                  <Radio checked={linkId === driver.id} onPress={() => setLinkId(driver.id)} accessibilityLabel={driver.name} />
                  <Txt style={styles.flexShrink}>{driver.name}</Txt>
                </View>
                <Muted>{driver.online ? 'online' : 'offline'}</Muted>
              </Line>
            </Pressable>
          ))}
          {loadError ? <Message kind="alert">{loadError}</Message> : null}
        </>
      ) : (
        <Muted>
          Only bookings whose own-driver window has ended will go out now; the rest will show why they could not.
        </Muted>
      )}
    </Dialog>
  );
}

/**
 * The shop offers the customer another way, e.g. when it can no longer deliver.
 * The customer must approve it; nothing changes until then.
 */
function ProposeDialog({ order, send, onClose }) {
  const pickupOpen = order.stage < PICKED_UP;
  const [leg, setLeg] = useState(pickupOpen ? 'pickup' : 'return');
  const current = leg === 'pickup' ? order.pickupMethod : order.returnMethod;
  const choices = leg === 'pickup' ? ['SELF_DROP_OFF', 'SELLER_PICKUP'] : ['SELF_COLLECTION', 'SELLER_DELIVERY'];
  const [method, setMethod] = useState(choices.find((m) => m !== current));
  const [reason, setReason] = useState('');
  const legs = pickupOpen ? { pickup: 'Clothes in', return: 'Clothes back' } : { return: 'Clothes back' };
  return (
    <Dialog
      title={`Offer another option · #${order.code}`}
      message="The customer is asked to approve this. Nothing changes until they do."
      submitLabel="Send to customer"
      disabled={reason.trim().length < 3 || !method || method === current}
      onSubmit={() => send(order, 'changes', { leg, method, reason: reason.trim() })}
      onClose={onClose}
    >
      <Field label="Which part">
        <Select
          label="Which part"
          options={legs}
          value={leg}
          onChange={(next) => {
            setLeg(next);
            const list = next === 'pickup' ? ['SELF_DROP_OFF', 'SELLER_PICKUP'] : ['SELF_COLLECTION', 'SELLER_DELIVERY'];
            const now = next === 'pickup' ? order.pickupMethod : order.returnMethod;
            setMethod(list.find((m) => m !== now));
          }}
        />
      </Field>
      <Muted>
        From {METHOD_LABELS[current]} to <B>{METHOD_LABELS[method]}</B>
        {SELF.includes(method) ? ' (the customer comes to the shop)' : ' (to the customer’s address)'}
      </Muted>
      <Input
        maxLength={200}
        placeholder="Why? The customer sees this"
        accessibilityLabel="Reason"
        value={reason}
        onChangeText={setReason}
      />
    </Dialog>
  );
}

const OTP_MESSAGES = {
  dropoff: 'Recheck the clothes below with the customer, then ask for the Receive OTP shown in their app.',
  handback: 'Ask the customer for the Drop-off OTP shown in their app before handing over the clothes.',
};

/** A hand-over: the customer's code where one is needed, and the pieces counted where asked. */
function OtpDialog({ order, action, send, onClose }) {
  const [otp, setOtp] = useState('');
  const piecesRequired = action.step === 'dropoff';
  const [pieces, setPieces] = useState(piecesRequired ? String(order.pieces ?? '') : '');
  const cash = ['deliver', 'handback'].includes(action.step) && order.cashToCollect > 0;
  const piecesOk = piecesRequired ? Number(pieces) >= 1 : pieces === '' || Number(pieces) >= 1;

  return (
    <Dialog
      title={`${action.label} · #${order.code}`}
      message={
        action.needsOtp
          ? (OTP_MESSAGES[action.step] ?? 'Ask the customer for the 4-digit OTP shown in their app.')
          : 'Count the pieces you received.'
      }
      submitLabel="Confirm"
      disabled={(action.needsOtp && otp.length < 4) || !piecesOk}
      onSubmit={() =>
        send(order, 'advance', {
          step: action.step,
          ...(action.needsOtp && { otp }),
          ...(pieces !== '' && { pieces: Number(pieces) }),
        })
      }
      onClose={onClose}
    >
      {cash && <Message kind="note">{`Collect ₹${order.cashToCollect} in cash first.`}</Message>}
      {piecesRequired && order.items?.length > 0 && <ItemLines items={order.items} />}
      {action.needsPieces && !piecesRequired && (
        <Input
          keyboardType="number-pad"
          maxLength={3}
          placeholder={`Pieces received (booked: ${order.pieces})`}
          accessibilityLabel="Pieces received"
          value={pieces}
          onChangeText={(value) => setPieces(value.replace(/\D/g, ''))}
        />
      )}
      {action.needsOtp && (
        <Input
          style={styles.otp}
          keyboardType="number-pad"
          autoComplete="off"
          autoFocus
          maxLength={4}
          placeholder="0000"
          accessibilityLabel="OTP"
          value={otp}
          onChangeText={(value) => setOtp(value.replace(/\D/g, ''))}
        />
      )}
    </Dialog>
  );
}

function RejectDialog({ order, send, onClose }) {
  const [reason, setReason] = useState('');

  return (
    <Dialog
      danger
      title={`Reject #${order.code}?`}
      message="The order is cancelled and the customer sees your reason."
      submitLabel="Reject order"
      disabled={reason.trim().length < 3}
      onSubmit={() => send(order, 'reject', { reason: reason.trim() })}
      onClose={onClose}
    >
      <View style={styles.reasons}>
        {REJECT_REASONS.map((text) => {
          const on = reason === text;
          return (
            <Button
              key={text}
              variant="soft"
              label={text}
              onPress={() => setReason(text)}
              style={on && styles.reasonOn}
              textStyle={on && styles.reasonTextOn}
            />
          );
        })}
      </View>
      <Input maxLength={200} placeholder="Or type a reason" accessibilityLabel="Reason" value={reason} onChangeText={setReason} />
    </Dialog>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  flexShrink: { flexShrink: 1 },
  segment: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: radius.pill, backgroundColor: '#e9ecf3' },
  segmentItem: { flex: 1, minHeight: 38, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  segmentOn: { backgroundColor: colors.white, boxShadow: shadows.xs },
  segmentText: { color: colors.muted, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  segmentTextOn: { color: colors.ink },
  bulkBar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  rail: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: '#dfe3ec',
    backgroundColor: colors.white,
    paddingLeft: 13,
    paddingRight: 9,
    boxShadow: shadows.xs,
  },
  chipOn: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  chipViolet: { borderColor: colors.violet, backgroundColor: colors.violetSoft },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.inkSoft },
  chipTextOn: { color: colors.blueDark, fontWeight: '700' },
  chipTextViolet: { color: colors.violetText },
  count: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.field,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countOn: { backgroundColor: colors.blue },
  countViolet: { backgroundColor: '#6a3ee6' },
  countText: { fontSize: 11, fontWeight: '800', color: colors.muted, fontVariant: ['tabular-nums'] },
  countTextOn: { color: colors.white },
  groupHead: { gap: 2, paddingTop: 4, paddingHorizontal: 2 },
  groupHeadScheduled: { marginTop: 6, paddingTop: 14, borderTopWidth: 1, borderStyle: 'dashed', borderTopColor: '#cfd6e4' },
  groupTitle: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  groupTitleText: { fontSize: 12, fontWeight: '800', color: colors.ink, letterSpacing: 0.6 },
  groupCount: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: '#e1e6f2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupCountText: { fontSize: 11, fontWeight: '800', color: colors.inkSoft, fontVariant: ['tabular-nums'] },
  groupSub: { paddingLeft: 15, fontSize: 12, lineHeight: 16, color: colors.muted },
  dot: { width: 8, height: 8, borderRadius: 4 },
  cardId: { flex: 1, minWidth: 0, gap: 2 },
  cardCode: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: -4 },
  progress: { flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 5, borderRadius: 99, backgroundColor: colors.track },
  barDone: { backgroundColor: colors.blue },
  lines: { gap: 6 },
  lineText: { fontSize: 14, lineHeight: 21, flexShrink: 1 },
  lineQty: { fontSize: 14, lineHeight: 21 },
  amount: { fontSize: 16, color: colors.ink },
  link: { color: colors.blue, fontWeight: '700' },
  payNow: { color: colors.blue, fontWeight: '700', fontSize: 13 },
  legs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  leg: { width: '100%', borderWidth: 1, borderColor: colors.track, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10 },
  legHalf: { width: undefined, flexBasis: 0, flexGrow: 1 },
  legTitle: { fontSize: 12, lineHeight: 18, fontWeight: '700', color: colors.muted, letterSpacing: 0.24 },
  legText: { fontSize: 13, lineHeight: 19.5, color: colors.ink },
  legMuted: { color: colors.muted },
  change: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#f0b429',
    backgroundColor: '#fffbea',
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  changeTitle: { fontSize: 16, lineHeight: 24, color: colors.ink },
  changeText: {},
  secondary: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  secondaryButton: { flexGrow: 1, flexShrink: 1, flexBasis: 140, minHeight: 38 },
  secondaryText: { fontSize: 13 },
  bulkMode: { flexDirection: 'row', gap: 8 },
  bulkModeButton: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d8dce1',
    alignItems: 'center',
  },
  bulkModeOn: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  bulkModeText: { fontSize: 16, fontWeight: '600', color: colors.ink },
  bulkModeTextOn: { color: colors.white },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  otp: { textAlign: 'center', fontSize: 22, fontWeight: '800', letterSpacing: 13 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reasonOn: { backgroundColor: colors.blue },
  reasonTextOn: { color: colors.white },
});
