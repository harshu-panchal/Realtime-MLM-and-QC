import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { KeyRound, UserPlus, Users } from 'lucide-react-native';
import { colors } from '../theme';
import { Card, Line } from '../components/Card';
import { B, H2, Muted, Txt } from '../components/Txt';
import { Badge, Badges } from '../components/Badge';
import { Button, LinkButton } from '../components/Buttons';
import { Message } from '../components/Message';
import { Spinner } from '../components/Spinner';
import { EmptyCard } from '../components/Bits';
import { Dialog } from '../components/Dialog';
import { Field, Input } from '../components/Field';
import { Select } from '../components/Select';

const VEHICLES = {
  two_wheeler: 'Two wheeler',
  three_wheeler: 'Three wheeler',
  four_wheeler: 'Four wheeler',
  van: 'Van',
};

const VERIFICATION = {
  not_registered: ['grey', 'Not registered yet'],
  pending: ['amber', 'Waiting for admin approval'],
  approved: ['green', 'Verified'],
  blocked: ['red', 'Suspended'],
};

/** `.ls-section`: a small uppercase heading between cards. */
function Section({ children }) {
  return (
    <Text accessibilityRole="header" style={styles.section}>
      {String(children).toUpperCase()}
    </Text>
  );
}

/** The shop's own drivers. The shop can only invite a number; the driver accepts in their app. */
export default function Drivers({ request }) {
  const [state, setState] = useState({ drivers: null, error: '' });
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const { drivers } = await request('/drivers');
      setState({ drivers, error: '' });
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }));
    }
  }, [request]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [load]);

  const { drivers, error } = state;
  const accepted = drivers?.filter((d) => d.invitation === 'accepted') ?? [];
  const waiting = drivers?.filter((d) => d.invitation === 'pending') ?? [];

  return (
    <>
      <DriverSettings request={request} />
      <View style={styles.secondary}>
        <Button icon={UserPlus} iconSize={18} label="Invite a driver" onPress={() => setAdding(true)} style={styles.secondaryButton} />
        <Button
          variant="ghost"
          icon={KeyRound}
          iconSize={18}
          label="Create a driver login"
          onPress={() => setCreating(true)}
          style={styles.secondaryButton}
        />
      </View>
      {notice ? <Message kind="info">{notice}</Message> : null}
      {error ? <Message kind="alert">{error}</Message> : null}
      {!drivers && !error && <Spinner />}
      {drivers?.length === 0 && (
        <EmptyCard icon={Users}>
          You have no drivers of your own yet. Invite one by mobile number, or create a login with a password for them
          yourself. When you have none, you can still ask nearby drivers.
        </EmptyCard>
      )}
      {waiting.length > 0 && <Section>Invitations sent</Section>}
      {waiting.map((driver) => (
        <DriverCard
          key={driver.id}
          driver={driver}
          onRemove={() => setRemoving(driver)}
          onResetPassword={() => setResetting(driver)}
        />
      ))}
      {accepted.length > 0 && <Section>My drivers</Section>}
      {accepted.map((driver) => (
        <DriverCard
          key={driver.id}
          driver={driver}
          onRemove={() => setRemoving(driver)}
          onResetPassword={() => setResetting(driver)}
        />
      ))}
      {adding && (
        <InviteDialog
          onClose={() => setAdding(false)}
          onSend={async (body) => {
            const result = await request('/drivers', { method: 'POST', body });
            setNotice(result?.message ?? '');
            await load();
          }}
        />
      )}
      {creating && (
        <CreateLoginDialog
          onClose={() => setCreating(false)}
          onCreate={async (body) => {
            const result = await request('/drivers/credentials', { method: 'POST', body });
            await load();
            return result;
          }}
        />
      )}
      {resetting && (
        <ResetPasswordDialog
          driver={resetting}
          onClose={() => setResetting(null)}
          onReset={async (body) => {
            const result = await request(`/drivers/${resetting.id}/password`, { method: 'PUT', body });
            await load();
            return result;
          }}
        />
      )}
      {removing && (
        <Dialog
          danger
          title={`Remove ${removing.name}?`}
          message="They stop appearing when you assign a booking. Bookings they already accepted stay with them."
          submitLabel="Remove driver"
          onSubmit={async () => {
            await request(`/drivers/${removing.id}`, { method: 'DELETE' });
            await load();
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}

/**
 * What the shop's own drivers are paid, and how long they get priority over independent
 * drivers before a booking is broadcast. Settled by the shop directly, never paid out here.
 */
function DriverSettings({ request }) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ text: '', error: false });

  useEffect(() => {
    if (!open || settings) return;
    request('/drivers/pricing')
      .then((data) => {
        setSettings(data);
        setForm({
          pickup: {
            baseFee: String(data.pickup.baseFee),
            includedKm: String(data.pickup.includedKm),
            perKmAfter: String(data.pickup.perKmAfter),
          },
          delivery: {
            baseFee: String(data.delivery.baseFee),
            includedKm: String(data.delivery.includedKm),
            perKmAfter: String(data.delivery.perKmAfter),
          },
          priorityWaitMinutes: data.priorityWaitMinutes === null ? '' : String(data.priorityWaitMinutes),
        });
      })
      .catch((err) => setMessage({ text: err.message, error: true }));
  }, [open, settings, request]);

  const setRate = (leg, field, value) => setForm((f) => ({ ...f, [leg]: { ...f[leg], [field]: value } }));

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setMessage({ text: '', error: false });
    try {
      const body = {
        pickup: {
          baseFee: Number(form.pickup.baseFee) || 0,
          includedKm: Number(form.pickup.includedKm) || 0,
          perKmAfter: Number(form.pickup.perKmAfter) || 0,
        },
        delivery: {
          baseFee: Number(form.delivery.baseFee) || 0,
          includedKm: Number(form.delivery.includedKm) || 0,
          perKmAfter: Number(form.delivery.perKmAfter) || 0,
        },
        priorityWaitMinutes: form.priorityWaitMinutes === '' ? null : Number(form.priorityWaitMinutes),
      };
      const updated = await request('/drivers/pricing', { method: 'PUT', body });
      setSettings(updated);
      setMessage({ text: 'Saved.', error: false });
    } catch (err) {
      setMessage({ text: err.message, error: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <Button variant="ghost" inCard label={`Driver settings ${open ? '▲' : '▼'}`} onPress={() => setOpen((v) => !v)} />
      {open && (
        <>
          <Muted>
            What you pay your own drivers, and how long they get first chance at a booking before it goes to any
            available driver. You settle this with your drivers yourself, outside the app.
          </Muted>
          {!form ? (
            message.error ? (
              <Message kind="alert">{message.text}</Message>
            ) : (
              <Spinner />
            )
          ) : (
            <View style={styles.form}>
              {['pickup', 'delivery'].map((leg) => (
                <View key={leg} style={styles.legBlock}>
                  <Section>{leg === 'pickup' ? 'Pickup' : 'Delivery'}</Section>
                  <Field label="Base fee (₹)">
                    <Input
                      keyboardType="decimal-pad"
                      value={form[leg].baseFee}
                      onChangeText={(value) => setRate(leg, 'baseFee', value)}
                    />
                  </Field>
                  <Field label="Included distance (km)">
                    <Input
                      keyboardType="decimal-pad"
                      value={form[leg].includedKm}
                      onChangeText={(value) => setRate(leg, 'includedKm', value)}
                    />
                  </Field>
                  <Field label="Extra per km after that (₹)">
                    <Input
                      keyboardType="decimal-pad"
                      value={form[leg].perKmAfter}
                      onChangeText={(value) => setRate(leg, 'perKmAfter', value)}
                    />
                  </Field>
                </View>
              ))}
              <Field label="Priority wait time (minutes)">
                <Input
                  keyboardType="number-pad"
                  placeholder={`Platform default: ${settings?.defaultPriorityWaitMinutes ?? 15}`}
                  value={form.priorityWaitMinutes}
                  onChangeText={(value) => setForm((f) => ({ ...f, priorityWaitMinutes: value }))}
                />
              </Field>
              {message.text ? <Message kind={message.error ? 'alert' : 'info'}>{message.text}</Message> : null}
              <Button inCard label={saving ? 'Saving…' : 'Save driver settings'} disabled={saving} onPress={save} />
            </View>
          )}
        </>
      )}
    </Card>
  );
}

function DriverCard({ driver, onRemove, onResetPassword }) {
  const [tone, label] = VERIFICATION[driver.verification] ?? VERIFICATION.pending;
  const [showPassword, setShowPassword] = useState(false);
  const hasLogin = driver.loginMethod === 'password' && driver.password;
  const vehicle = driver.vehicle ?? {};
  return (
    <Card>
      <Line>
        <View style={styles.flex}>
          <H2>{driver.name}</H2>
          <Muted>+91 {driver.phone}</Muted>
        </View>
        <Badges>
          {driver.invitation === 'pending' ? (
            <Badge tone="amber" label="Invitation sent" />
          ) : (
            <Badge tone={driver.online ? 'green' : 'grey'} label={driver.online ? 'Online' : 'Offline'} />
          )}
        </Badges>
      </Line>
      <View style={styles.verifyRow}>
        <Badge tone={tone} label={label} />
        {vehicle.type || vehicle.plate ? (
          <Muted style={styles.flexShrink}>
            {vehicle.type ? ` · ${vehicle.type.replace('_', ' ')}` : ''}
            {vehicle.plate ? ` · ${vehicle.plate}` : ''}
          </Muted>
        ) : null}
      </View>
      {driver.invitation === 'accepted' && (
        <Muted>
          {driver.activeBookings} active {driver.activeBookings === 1 ? 'booking' : 'bookings'}
          {!driver.usable ? ' · cannot be assigned until verified' : ''}
        </Muted>
      )}
      {hasLogin && (
        <View style={styles.credentials}>
          <Muted>Driver app login</Muted>
          <View style={styles.credentialsRow}>
            <Txt style={styles.credText}>
              Phone: <B>+91 {driver.phone}</B>
            </Txt>
            <Txt style={styles.credText}>
              Password: <B>{showPassword ? driver.password : '••••••••'}</B>
            </Txt>
            <LinkButton label={showPassword ? 'Hide' : 'Show'} onPress={() => setShowPassword((v) => !v)} />
          </View>
        </View>
      )}
      <View style={styles.secondary}>
        {hasLogin && (
          <Button
            variant="ghost"
            inCard
            label="Reset password"
            onPress={onResetPassword}
            style={styles.secondaryButton}
            textStyle={styles.secondaryText}
          />
        )}
        <Button
          variant="ghost"
          inCard
          reject
          label="Remove"
          onPress={onRemove}
          style={styles.secondaryButton}
          textStyle={styles.secondaryText}
        />
      </View>
    </Card>
  );
}

function InviteDialog({ onSend, onClose }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', vehicleType: '', vehiclePlate: '' });
  const bind = (name) => ({ value: form[name], onChangeText: (value) => setForm((f) => ({ ...f, [name]: value })) });
  const valid = form.name.trim().length >= 2 && form.phone.replace(/\D/g, '').length >= 10;

  return (
    <Dialog
      title="Invite a driver"
      message="The driver gets this in their driver app, or after they register with this number. An admin still has to verify them."
      submitLabel="Send invitation"
      disabled={!valid}
      onSubmit={() => onSend({ ...form, name: form.name.trim(), phone: form.phone.replace(/\D/g, '').slice(-10) })}
      onClose={onClose}
    >
      <Input maxLength={60} placeholder="Driver's full name" accessibilityLabel="Name" autoFocus autoCapitalize="words" {...bind('name')} />
      <Input keyboardType="phone-pad" maxLength={15} placeholder="Mobile number" accessibilityLabel="Mobile number" {...bind('phone')} />
      <Input
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        maxLength={120}
        placeholder="Email (optional)"
        accessibilityLabel="Email"
        {...bind('email')}
      />
      <Select
        label="Vehicle type"
        value={form.vehicleType}
        options={VEHICLES}
        placeholder="Vehicle type (optional)"
        onChange={(vehicleType) => setForm((f) => ({ ...f, vehicleType }))}
      />
      <Input
        maxLength={20}
        autoCapitalize="characters"
        placeholder="Vehicle number (optional)"
        accessibilityLabel="Vehicle number"
        {...bind('vehiclePlate')}
      />
    </Dialog>
  );
}

const PASSWORD_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const generatePassword = () =>
  Array.from({ length: 8 }, () => PASSWORD_CHARS[Math.floor(Math.random() * PASSWORD_CHARS.length)]).join('');

/**
 * Creates a driver's login directly: phone + a password the shop sets, no OTP.
 * Like the web, the dialog closes as soon as the request finishes (the shared Dialog closes
 * after submit); the password stays visible on the driver's card.
 */
function CreateLoginDialog({ onCreate, onClose }) {
  const [form, setForm] = useState({ name: '', phone: '', password: generatePassword() });
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const bind = (name) => ({ value: form[name], onChangeText: (value) => setForm((f) => ({ ...f, [name]: value })) });
  const valid = form.name.trim().length >= 2 && form.phone.replace(/\D/g, '').length >= 10 && form.password.length >= 6;

  if (result) {
    return (
      <Dialog title="Driver login created" message="" submitLabel="Done" onSubmit={async () => {}} onClose={onClose}>
        <Message kind="info">
          Give these to the driver. They log in with them, under “Log in with a password from your shop instead”.
        </Message>
        <Txt>
          Phone: <B>+91 {form.phone.replace(/\D/g, '').slice(-10)}</B>
        </Txt>
        <Txt>
          Password: <B>{result.password}</B>
        </Txt>
        <Muted>You can see this again any time on this driver&apos;s card, or reset it if needed.</Muted>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="Create a driver login"
      message="You set the phone number and password yourself; the driver logs in with them directly, no OTP needed. An admin still has to verify them before they can take bookings."
      submitLabel="Create login"
      disabled={!valid}
      onSubmit={async () => {
        setError('');
        try {
          const res = await onCreate({ ...form, name: form.name.trim(), phone: form.phone.replace(/\D/g, '').slice(-10) });
          setResult(res);
        } catch (err) {
          setError(err.message);
        }
      }}
      onClose={onClose}
    >
      <Input maxLength={60} placeholder="Driver's full name" accessibilityLabel="Name" autoFocus autoCapitalize="words" {...bind('name')} />
      <Input keyboardType="phone-pad" maxLength={15} placeholder="Mobile number" accessibilityLabel="Mobile number" {...bind('phone')} />
      <Line>
        <Input
          maxLength={40}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Password"
          accessibilityLabel="Password"
          style={styles.flex}
          {...bind('password')}
        />
        <LinkButton label="Generate" onPress={() => setForm((f) => ({ ...f, password: generatePassword() }))} />
      </Line>
      {error ? <Message kind="alert">{error}</Message> : null}
    </Dialog>
  );
}

/** Resets the password for a driver login the shop created. */
function ResetPasswordDialog({ driver, onReset, onClose }) {
  const [password, setPassword] = useState(generatePassword);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  if (result) {
    return (
      <Dialog title="Password reset" message="" submitLabel="Done" onSubmit={async () => {}} onClose={onClose}>
        <Message kind="info">{`${driver.name}'s old password no longer works.`}</Message>
        <Txt>
          Phone: <B>+91 {driver.phone}</B>
        </Txt>
        <Txt>
          New password: <B>{result.password}</B>
        </Txt>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={`Reset ${driver.name}'s password`}
      message="The old password stops working as soon as you set this one."
      submitLabel="Reset password"
      disabled={password.length < 6}
      onSubmit={async () => {
        setError('');
        try {
          setResult(await onReset({ password }));
        } catch (err) {
          setError(err.message);
        }
      }}
      onClose={onClose}
    >
      <Line>
        <Input
          maxLength={40}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="New password"
          accessibilityLabel="New password"
          value={password}
          onChangeText={setPassword}
          style={styles.flex}
        />
        <LinkButton label="Generate" onPress={() => setPassword(generatePassword())} />
      </Line>
      {error ? <Message kind="alert">{error}</Message> : null}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  flexShrink: { flexShrink: 1 },
  section: {
    marginTop: 6,
    marginHorizontal: 2,
    fontSize: 13,
    lineHeight: 19.5,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.52,
  },
  secondary: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  secondaryButton: { flexGrow: 1, flexShrink: 1, flexBasis: 140, minHeight: 38 },
  secondaryText: { fontSize: 13 },
  form: { gap: 12 },
  legBlock: { gap: 0 },
  verifyRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  credentials: { gap: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#f3f4f8', marginVertical: 6 },
  credentialsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  credText: { fontSize: 14, lineHeight: 21 },
});
