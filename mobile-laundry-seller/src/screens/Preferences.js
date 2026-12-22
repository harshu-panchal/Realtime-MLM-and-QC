import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors } from '../theme';
import { clockLabel } from '../utils/format';
import { Card, Line } from '../components/Card';
import { B, H2, Muted, Txt } from '../components/Txt';
import { Button } from '../components/Buttons';
import { Message } from '../components/Message';
import { Spinner } from '../components/Spinner';
import { Toggle } from '../components/Toggle';
import { Chips } from '../components/Segment';
import { CheckBox, Field, Input } from '../components/Field';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const METHODS = [
  ['selfDropOff', 'SELF_DROP_OFF', 'Customer self drop-off', 'Customers bring their clothes to your shop.'],
  ['sellerPickup', 'SELLER_PICKUP', 'Seller pickup', 'Your driver, or a nearby driver, collects from the customer.'],
  ['selfCollection', 'SELF_COLLECTION', 'Customer self collection', 'Customers collect clean clothes from your shop.'],
  ['sellerDelivery', 'SELLER_DELIVERY', 'Seller delivery', 'Your driver, or a nearby driver, delivers to the customer.'],
];

const toForm = (values) => ({
  ...values,
  hours: values?.hours ?? [],
  dropOffSlots: values?.dropOffSlots ?? [],
  collectionSlots: values?.collectionSlots ?? [],
  collectionInstructions: values?.collectionInstructions ?? '',
  pickupPrepMinutes: values?.pickupPrepMinutes == null ? '' : String(values.pickupPrepMinutes),
  returnPrepMinutes: values?.returnPrepMinutes == null ? '' : String(values.returnPrepMinutes),
});

/** "HH:MM" → a Date today at that time, for the time picker. */
function timeValue(hhmm) {
  const [h, m] = String(hhmm || '09:00').split(':').map(Number);
  const date = new Date();
  date.setHours(h || 0, m || 0, 0, 0);
  return date;
}

const hhmm = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** The web's <input type="time">: shows "09:00 AM" and opens the system time picker. */
function TimeField({ value, disabled, onChange, accessibilityLabel }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${accessibilityLabel}: ${clockLabel(value)}`}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() =>
        DateTimePickerAndroid.open({
          value: timeValue(value),
          mode: 'time',
          is24Hour: false,
          onValueChange: (_event, date) => {
            if (date) onChange(hhmm(date));
          },
        })
      }
      style={[styles.time, disabled && styles.timeDisabled]}
    >
      <Text style={styles.timeText}>{clockLabel(value)}</Text>
    </Pressable>
  );
}

/**
 * Profile → Pickup & delivery preferences. The shop chooses within what the admin allows;
 * the server checks every rule and explains a refusal.
 */
export default function Preferences({ request }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const apply = useCallback((next) => {
    setData(next);
    setForm(toForm(next.values));
  }, []);

  useEffect(() => {
    request('/logistics')
      .then(apply)
      .catch((err) => setError(err.message));
  }, [request, apply]);

  if (!form) {
    return error ? <Message kind="alert">{error}</Message> : <Spinner />;
  }

  const change = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setNotice('');
    setError('');
  };
  const toggleIn = (key, id) =>
    change({ [key]: form[key].includes(id) ? form[key].filter((x) => x !== id) : [...form[key], id] });

  const hoursSet = form.hours.length > 0;
  const hourOf = (day) => form.hours.find((h) => h.day === day) ?? { day, closed: true, open: '09:00', close: '21:00' };
  const setHour = (day, patch) =>
    change({
      hours: [...form.hours.filter((h) => h.day !== day), { ...hourOf(day), ...patch }].sort((a, b) => a.day - b.day),
    });

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const body = {
        ...form,
        pickupFee: null,
        returnFee: null,
        pickupPrepMinutes: Number(form.pickupPrepMinutes),
        returnPrepMinutes: Number(form.returnPrepMinutes),
      };
      apply(await request('/logistics', { method: 'PUT', body }));
      setNotice('Preferences saved');
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const { allowed = {}, effective = {}, shop = {} } = data;

  return (
    <View style={styles.form}>
      <Card>
        <H2>Your shop</H2>
        <Muted>
          {shop.name} · {shop.address || 'No address yet'}
        </Muted>
        {!shop.addressValid && (
          <Message kind="alert">
            Add your shop address and map pin in Profile → Shop details before customers can come to you.
          </Message>
        )}
        <Message kind="note">
          Change the shop name, address or map pin in Profile → Shop details. That sends the shop for approval again.
        </Message>
      </Card>

      <Card>
        <H2>How customers send and get back clothes</H2>
        {METHODS.map(([key, method, label, note]) => {
          const adminOff = !allowed[key];
          return (
            <Line key={key}>
              <View style={styles.flex}>
                <B style={styles.title}>{label}</B>
                <Muted>
                  {adminOff ? 'Switched off for the platform by the admin.' : note}
                  {!adminOff && form[key] && !effective[method]?.enabled && effective[method]?.reason
                    ? ` Not shown to customers: ${effective[method].reason}.`
                    : ''}
                </Muted>
              </View>
              <Toggle
                accessibilityLabel={label}
                value={Boolean(form[key] && !adminOff)}
                disabled={adminOff}
                onChange={() => change({ [key]: !form[key] })}
              />
            </Line>
          );
        })}
      </Card>

      <Card>
        <H2>Opening hours</H2>
        <Line>
          <Muted style={styles.flexShrink}>
            {hoursSet ? 'Drop-off and collection times follow these hours.' : 'Open whenever a platform time slot is open.'}
          </Muted>
          <Button
            variant="soft"
            inCard
            label={hoursSet ? 'Use platform times' : 'Set my hours'}
            onPress={() =>
              change({
                hours: hoursSet ? [] : DAYS.map((_, day) => ({ day, closed: false, open: '09:00', close: '21:00' })),
              })
            }
          />
        </Line>
        {hoursSet &&
          DAYS.map((name, day) => {
            const h = hourOf(day);
            return (
              <Line key={name}>
                <Pressable
                  style={styles.check}
                  onPress={() => setHour(day, { closed: !h.closed })}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: !h.closed }}
                  accessibilityLabel={name}
                >
                  <CheckBox checked={!h.closed} onChange={(checked) => setHour(day, { closed: !checked })} size={16} />
                  <Txt style={styles.dayName}>{name}</Txt>
                </Pressable>
                <View style={styles.times}>
                  <TimeField
                    accessibilityLabel={`${name} opens`}
                    disabled={h.closed}
                    value={h.open}
                    onChange={(open) => setHour(day, { open })}
                  />
                  <Text style={styles.dash}>–</Text>
                  <TimeField
                    accessibilityLabel={`${name} closes`}
                    disabled={h.closed}
                    value={h.close}
                    onChange={(close) => setHour(day, { close })}
                  />
                </View>
              </Line>
            );
          })}
      </Card>

      <Card>
        <H2>Drop-off and collection times</H2>
        <Muted>None chosen means every open platform time inside your hours.</Muted>
        {[
          ['dropOffSlots', 'Drop-off times'],
          ['collectionSlots', 'Collection times'],
        ].map(([key, label]) => (
          <Field key={key} label={label}>
            <Chips
              accessibilityLabel={label}
              items={(data.slots ?? []).map((slot) => [slot.id, slot.label])}
              isOn={(id) => form[key].includes(id)}
              onPress={(id) => toggleIn(key, id)}
            />
          </Field>
        ))}
        <Field label="Collection instructions for customers">
          <Input
            multiline
            numberOfLines={2}
            maxLength={300}
            placeholder="e.g. Ask at the counter, bring your Drop-off OTP"
            value={form.collectionInstructions}
            onChangeText={(collectionInstructions) => change({ collectionInstructions })}
          />
        </Field>
      </Card>

      <Card>
        <H2>Pickup and delivery</H2>
        <Muted>You pick up and deliver anywhere within the platform&apos;s service radius of a customer&apos;s location.</Muted>
        {[
          ['pickupPrepMinutes', 'Minimum notice before a pickup or drop-off (minutes)'],
          ['returnPrepMinutes', 'Minimum time after ready before a delivery (minutes)'],
        ].map(([key, label]) => (
          <Field key={key} label={label}>
            <Input
              keyboardType="number-pad"
              maxLength={4}
              value={form[key]}
              onChangeText={(value) => change({ [key]: value.replace(/\D/g, '') })}
            />
          </Field>
        ))}
      </Card>

      {error ? <Message kind="alert">{error}</Message> : null}
      {notice ? <Message kind="success">{notice}</Message> : null}
      <Button label={busy ? 'Saving…' : 'Save preferences'} disabled={busy} onPress={save} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  flexShrink: { flexShrink: 1 },
  title: { fontSize: 16, lineHeight: 24, color: colors.ink },
  check: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  dayName: { fontSize: 13, lineHeight: 19.5, fontWeight: '600' },
  times: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dash: { color: colors.ink, fontSize: 14 },
  time: {
    minHeight: 34,
    borderWidth: 1,
    borderColor: '#dfe3ec',
    borderRadius: 8,
    paddingHorizontal: 6,
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  timeDisabled: { opacity: 0.45 },
  timeText: { fontSize: 13, color: colors.ink },
});
