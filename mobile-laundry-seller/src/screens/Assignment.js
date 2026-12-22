import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { B, Muted, Txt } from '../components/Txt';
import { Line } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Buttons';
import { Message } from '../components/Message';
import { Field, Input } from '../components/Field';
import { dayLabel } from '../utils/format';

const STATES = {
  AWAITING_ESTIMATE: ['amber', 'Set your time to find a driver'],
  PERSONAL_WINDOW: ['blue', 'Finding your own driver'],
  PERSONAL_ASSIGNMENT_EXPIRED: ['amber', 'Your time is over'],
  PERSONAL_ASSIGNED: ['blue', 'Waiting for your driver to accept'],
  BROADCASTING: ['blue', 'Asking drivers near you'],
  BROADCAST_FAILED: ['red', 'No driver took it'],
  DRIVER_ASSIGNED: ['green', 'Driver assigned'],
};

const clock = (value, now) => {
  const ms = new Date(value).getTime() - now;
  const left = Number.isFinite(ms) ? Math.max(Math.ceil(ms / 1000), 0) : 0;
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
};

/**
 * Who takes one trip of a booking, the pickup or the return delivery (`leg`): the shop's own
 * driver first, then nearby independent drivers. All timing comes from the server.
 */
export default function Assignment({ request, order, onChange, leg = 'pickup' }) {
  const isReturn = leg === 'delivery';
  const base = `/orders/${order.code}/${isReturn ? 'return-assignment' : 'assignment'}`;
  const [view, setView] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [minutes, setMinutes] = useState('');
  // Server clock offset in a ref so syncing it never tears down polling or ticks.
  const skewRef = useRef(0);
  const prevStateRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const apply = useCallback((next, startedAt) => {
    const prevState = prevStateRef.current;
    prevStateRef.current = next?.state ?? null;
    setView(next);
    const serverNow = next?.serverNow ? new Date(next.serverNow).getTime() : NaN;
    if (Number.isFinite(serverNow)) {
      const finishedAt = Date.now();
      const clientAtReply = startedAt != null ? (startedAt + finishedAt) / 2 : finishedAt;
      skewRef.current = serverNow - clientAtReply;
    }
    setNow(Date.now() + skewRef.current);
    return Boolean(prevState && next?.state && prevState !== next.state);
  }, []);

  const load = useCallback(
    (isActive = () => true) => {
      const startedAt = Date.now();
      return request(base).then(
        (next) => {
          if (!isActive()) return;
          const changed = apply(next, startedAt);
          setError('');
          if (changed) onChangeRef.current?.();
        },
        (err) => {
          if (isActive()) setError(err.message);
        },
      );
    },
    [request, base, apply],
  );

  useEffect(() => {
    prevStateRef.current = null;
    let active = true;
    const isActive = () => active;
    Promise.resolve().then(() => {
      if (active) load(isActive);
    });
    const timer = setInterval(() => load(isActive), 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [load]);

  const activeDeadline =
    (view?.state === 'PERSONAL_WINDOW' && view.deadlineAt) ||
    (view?.driver?.status === 'offered' && view.driver.offerExpiresAt) ||
    view?.broadcast?.current?.expiresAt ||
    null;

  useEffect(() => {
    if (!activeDeadline) return undefined;
    const targetMs = new Date(activeDeadline).getTime();
    if (!Number.isFinite(targetMs)) return undefined;

    let prevLeft = null;
    let lastExpiredFetch = 0;

    const syncTick = () => {
      const currentNow = Date.now() + skewRef.current;
      const nextLeft = Math.max(Math.ceil((targetMs - currentNow) / 1000), 0);
      if (nextLeft !== prevLeft) {
        prevLeft = nextLeft;
        setNow(currentNow);
      }
      if (currentNow >= targetMs && Date.now() - lastExpiredFetch >= 2000) {
        lastExpiredFetch = Date.now();
        load();
      }
    };

    // Web: visibilitychange. On the phone: the app coming back to the foreground.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncTick();
    });
    const tick = setInterval(syncTick, 250);
    return () => {
      clearInterval(tick);
      subscription.remove();
    };
  }, [activeDeadline, load]);

  const act = async (path, body) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const startedAt = Date.now();
    try {
      apply(await request(`${base}${path}`, { method: 'POST', body: body ?? {} }), startedAt);
      onChange?.();
    } catch (err) {
      setError(err.message);
      await load();
    }
    setBusy(false);
  };

  if (!view) return error ? <Message kind="alert">{error}</Message> : null;
  const [tone, label] = STATES[view.state] ?? ['grey', view.state];
  const canEstimate = view.canSetEstimate;
  const range = `${Math.min(5, view.longestMinutes)}–${view.longestMinutes}`;
  const drivers = view.drivers ?? [];

  return (
    <View style={styles.assign}>
      <Line>
        <B style={styles.title}>{isReturn ? 'Return delivery driver' : 'Pickup driver'}</B>
        <Badge tone={tone} label={label} />
      </Line>
      <Muted>
        {isReturn ? 'Delivery' : 'Pickup'} {dayLabel(view.pickup?.day, '')}
        {view.pickup?.slotLabel ? ` · ${view.pickup.slotLabel}` : ''}
      </Muted>

      {view.driver && (
        <Txt>
          {view.driver.name} (
          {view.driver.type === 'personal'
            ? 'your driver'
            : view.driver.type === 'broadcast'
              ? 'nearby driver'
              : 'platform driver'}
          ){view.driver.trip?.label ? ` · ${view.driver.trip.label}` : ''}
          {view.driver.status === 'offered' && view.driver.offerExpiresAt
            ? ` · answer due in ${clock(view.driver.offerExpiresAt, now)}`
            : ''}
        </Txt>
      )}

      {view.state === 'AWAITING_ESTIMATE' && canEstimate && view.longestMinutes > 0 && (
        <View style={styles.form}>
          <Field label="How long do you need to find your own driver? (minutes)">
            <Input
              keyboardType="number-pad"
              placeholder={String(view.defaultMinutes)}
              value={minutes}
              onChangeText={setMinutes}
            />
          </Field>
          <Muted>You can ask for {range} minutes. After that, nearby drivers can be asked.</Muted>
          <Button
            inCard
            label="Start"
            disabled={busy}
            onPress={() => act('/estimate', { minutes: Number(minutes || view.defaultMinutes) })}
          />
        </View>
      )}

      {view.state === 'PERSONAL_WINDOW' && Boolean(view.deadlineAt) && (
        <Message kind="info" textStyle={styles.tabular}>
          {`Time left to assign your own driver: ${clock(view.deadlineAt, now)}`}
        </Message>
      )}

      {view.canAssignPersonal && (
        <>
          {drivers.length === 0 && <Muted>You have no drivers to assign. Invite one in the Drivers tab.</Muted>}
          {drivers.map((driver) => (
            <Line key={driver.linkId}>
              <View style={styles.flex}>
                <B style={styles.name}>{driver.name}</B>
                <Muted>
                  {driver.eligible
                    ? `${driver.activeBookings} active · ${driver.online ? 'online' : 'offline'}`
                    : driver.reason}
                </Muted>
              </View>
              <Button
                variant="soft"
                inCard
                label="Assign"
                disabled={busy || !driver.eligible}
                onPress={() => act('/personal', { linkId: driver.linkId })}
              />
            </Line>
          ))}
        </>
      )}

      {view.broadcast?.current && (
        <Message kind="info" textStyle={styles.tabular}>
          {`Asked ${view.broadcast.current.drivers} drivers · ${view.broadcast.current.declined} declined · closes in ${clock(
            view.broadcast.current.expiresAt,
            now,
          )}`}
        </Message>
      )}
      {!view.broadcast?.current && view.broadcast?.last && view.state === 'BROADCAST_FAILED' && (
        <Muted>Last try: {view.broadcast.last.closeReason ?? 'no driver took it'}.</Muted>
      )}
      {view.broadcast?.escalated && <Message kind="info">Our team has been told and will help find a driver.</Message>}

      {view.broadcast?.canStart && (
        <>
          {view.broadcast.preview && (
            <Muted>
              {view.broadcast.preview.problem ??
                `${view.broadcast.preview.eligibleDrivers} drivers can take this${
                  view.broadcast.preview.distanceKm ? ` · about ${view.broadcast.preview.distanceKm} km` : ''
                } · ${view.broadcast.attemptsLeft} of ${view.broadcast.maxAttempts} tries left`}
            </Muted>
          )}
          <Button
            inCard
            label={view.state === 'BROADCAST_FAILED' ? 'Ask drivers again' : 'Ask nearby drivers'}
            disabled={busy}
            onPress={() => act('/broadcast')}
          />
        </>
      )}
      {view.broadcast?.canCancel && (
        <Button variant="ghost" inCard label="Stop asking" disabled={busy} onPress={() => act('/broadcast/cancel')} />
      )}
      {error ? <Message kind="alert">{error}</Message> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  assign: { gap: 10, marginTop: 4, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#eceff5' },
  title: { fontSize: 16, lineHeight: 24, color: colors.ink, flexShrink: 1 },
  form: { gap: 10 },
  tabular: { fontVariant: ['tabular-nums'] },
  flex: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 24, color: colors.ink },
});
