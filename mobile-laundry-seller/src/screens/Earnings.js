import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ClipboardCheck, IndianRupee, Percent, Receipt, Wallet } from 'lucide-react-native';
import { colors, heroGradient, shadows } from '../theme';
import { fileField } from '../api/client';
import { pickDocument } from '../utils/pick';
import { numericDate, rupees } from '../utils/format';
import { Card, Line } from '../components/Card';
import { B, H2, Muted, Txt } from '../components/Txt';
import { Button } from '../components/Buttons';
import { Message } from '../components/Message';
import { EmptyCard, IconBox, UploadRow } from '../components/Bits';
import { Dialog } from '../components/Dialog';
import { Field, Input } from '../components/Field';
import { Glow } from './Auth';

/** The Earnings tab (web Earnings.jsx). */
export default function Earnings({ request }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await request('/earnings'));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [request]);

  useEffect(() => {
    // Fetching from the server: state is only set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  if (!data) return error ? <Message kind="alert">{error}</Message> : <Muted>Loading…</Muted>;
  const { owed, payoutRequest, lifetime } = data;

  return (
    <>
      {error ? <Message kind="alert">{error}</Message> : null}
      <View style={styles.hero}>
        <LinearGradient
          colors={heroGradient.colors}
          locations={heroGradient.locations}
          start={heroGradient.start}
          end={heroGradient.end}
          style={StyleSheet.absoluteFill}
        />
        <Glow size={200} opacity={0.14} style={styles.heroGlow} />
        <Text style={styles.heroText}>{owed.amount < 0 ? 'You owe Realtime' : 'To be requested from admin'}</Text>
        <Text style={styles.heroAmount}>{rupees(Math.abs(owed.amount))}</Text>
        {owed.cash > 0 && <Text style={styles.heroText}>After {rupees(owed.cash)} cash you collected</Text>}
        <Text style={styles.heroText}>{owed.orders} delivered orders awaiting payout</Text>
      </View>

      <RequestPayout request={request} owed={owed} payoutRequest={payoutRequest} onRequested={load} />

      {lifetime && (
        <>
          <H2 style={styles.sectionTitle}>Your earnings</H2>
          <View style={styles.stats}>
            <Stat icon={ClipboardCheck} label="Bookings completed" value={lifetime.orders} />
            <Stat icon={IndianRupee} tone="green" label="Total earned" value={rupees(lifetime.earned)} />
            <Stat icon={Percent} tone="amber" label="Commission paid" value={rupees(lifetime.commissionPaid)} />
          </View>
        </>
      )}

      <H2 style={styles.sectionTitle}>Pending payout breakdown</H2>
      <View style={[styles.stats, styles.statsTwo]}>
        <Stat icon={Receipt} label="Item total" value={rupees(owed.gross)} />
        <Stat
          icon={Percent}
          tone="amber"
          label={`Commission${owed.commissionGst > 0 ? ' + GST' : ''}`}
          value={rupees(Math.round((owed.commission + owed.commissionGst) * 100) / 100)}
        />
      </View>

      <HandoverToAdmin request={request} wallet={data.wallet} onPaid={load} />

      <DriverPayouts request={request} driverPayouts={data.driverPayouts} onConfirmed={load} />

      {data.orders?.length > 0 && (
        <Card>
          <H2>Unpaid orders</H2>
          {data.orders.map((order) => (
            <Line key={order.code} divided>
              <Txt style={styles.flexShrink}>
                <B>#{order.code}</B>
                <Text style={styles.mutedInline}> · {order.rate}% commission</Text>
              </Txt>
              <B style={styles.value}>{rupees(order.net)}</B>
            </Line>
          ))}
        </Card>
      )}

      <Card>
        <H2>Past payments</H2>
        {(data.payouts ?? []).length === 0 && (
          <EmptyCard icon={Wallet} plain>
            No payments yet.
          </EmptyCard>
        )}
        {(data.payouts ?? []).map((p) => (
          <Line key={p.id} divided>
            <View style={styles.flexShrink}>
              <Txt>
                {numericDate(p.at)} · {p.orders} orders
              </Txt>
              <Muted>Ref: {p.reference}</Muted>
            </View>
            <B style={styles.value}>
              {rupees(Math.abs(p.amount))}
              {p.amount < 0 ? ' paid by you' : ''}
            </B>
          </Line>
        ))}
      </Card>
    </>
  );
}

/** `.ls-stat`: an icon, a small caption and a figure. */
function Stat({ icon, tone, label, value }) {
  return (
    <Card plain style={styles.stat}>
      <IconBox icon={icon} tone={tone} size={32} />
      <View style={styles.statBody}>
        <Text style={styles.statLabel}>{label}</Text>
        <Text style={styles.statValue}>{value}</Text>
      </View>
    </Card>
  );
}

/** The shop's own ask to be paid what the platform owes it; the admin pays it outside the app. */
function RequestPayout({ request, owed, payoutRequest, onRequested }) {
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState('');

  const requestPayout = async () => {
    if (requesting) return;
    setRequesting(true);
    setError('');
    try {
      await request('/earnings/payout', { method: 'POST' });
      await onRequested();
    } catch (err) {
      setError(err.message);
    } finally {
      setRequesting(false);
    }
  };

  if (payoutRequest) {
    return (
      <Message kind="info">
        {`Payout request of ${rupees(payoutRequest.amount)} sent${
          owed.amount > 0 && owed.amount !== payoutRequest.amount
            ? ` (current unpaid balance ${rupees(owed.amount)} will be settled)`
            : ''
        } — waiting for the office to approve it.`}
      </Message>
    );
  }
  if (owed.amount <= 0) return null;
  return (
    <>
      {error ? <Message kind="alert">{error}</Message> : null}
      <Button label={`Request payout of ${rupees(owed.amount)}`} disabled={requesting} onPress={requestPayout} />
    </>
  );
}

/** What the shop must pay the admin, and the threshold that blocks new bookings until paid. */
function HandoverToAdmin({ request, wallet, onPaid }) {
  if (!wallet) return null;
  const { outstandingCommission, threshold, commissionHold, commissionWarn, progressPercent } = wallet;

  return (
    <Card>
      <H2>Handover to admin</H2>
      <Muted>
        Cash you have collected for orders can outweigh what you are owed after commission. That difference is yours to
        hand over.
      </Muted>
      <B style={[styles.value, outstandingCommission > 0 && styles.owing]}>{rupees(outstandingCommission)}</B>
      {threshold > 0 && (
        <>
          <View style={styles.handoverBar}>
            <LinearGradient
              colors={['#d6453a', colors.red]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.handoverFill, { width: `${Math.max(0, Math.min(100, Number(progressPercent) || 0))}%` }]}
            />
          </View>
          <Muted>
            {rupees(outstandingCommission)} of {rupees(threshold)} before new bookings are blocked
          </Muted>
        </>
      )}
      {commissionHold && <Message kind="alert">New bookings are blocked until this is paid.</Message>}
      {!commissionHold && commissionWarn && (
        <Message kind="info">Settle this soon — new bookings will be blocked if it keeps growing.</Message>
      )}
      {outstandingCommission > 0 && <AddMoney request={request} onDone={onPaid} />}
    </Card>
  );
}

const STATUS_LABEL = { pending: 'Pending verification', approved: 'Credited', rejected: 'Rejected' };

/**
 * Pays the admin by bank transfer: the shop transfers what it owes to the company account,
 * then sends the amount, UTR and receipt here for the admin to check.
 */
function AddMoney({ request, onDone }) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(null);
  const [deposits, setDeposits] = useState(null);
  const [amount, setAmount] = useState('');
  const [utr, setUtr] = useState('');
  const [file, setFile] = useState(null);

  const load = useCallback(() => {
    request('/earnings/deposits/settings')
      .then(setSettings)
      .catch(() => setSettings(null));
    request('/earnings/deposits')
      .then(setDeposits)
      .catch(() => setDeposits(null));
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    if (!file) throw new Error('Attach the payment receipt');
    const body = new FormData();
    body.append('amount', amount);
    body.append('utr', utr);
    body.append('file', fileField(file));
    await request('/earnings/deposits', { method: 'POST', body });
    setAmount('');
    setUtr('');
    setFile(null);
    load();
    await onDone();
  };

  const choose = async () => {
    try {
      const picked = await pickDocument();
      if (picked) setFile(picked);
    } catch {
      // Picker closed or unavailable: keep the current file.
    }
  };

  const bank = settings?.companyBank ?? {};

  return (
    <>
      <Button inCard label="Add Money" onPress={() => setOpen(true)} />

      {deposits?.pendingCount > 0 && (
        <Message kind="info">
          {`${rupees(deposits.pendingAmount)} waiting for admin verification (${deposits.pendingCount} request${
            deposits.pendingCount > 1 ? 's' : ''
          })`}
        </Message>
      )}

      {deposits?.items?.length > 0 && (
        <View style={styles.list}>
          {deposits.items.map((d) => (
            <Line key={d.id} divided>
              <View style={styles.flexShrink}>
                <Txt>{rupees(d.amount)}</Txt>
                <Muted>UTR {d.utr}</Muted>
              </View>
              <Message kind={d.status === 'rejected' ? 'alert' : 'info'}>{STATUS_LABEL[d.status] ?? d.status}</Message>
            </Line>
          ))}
        </View>
      )}

      {open && (
        <Dialog
          title="Add Money"
          message="Transfer the amount to the company account below, then submit the details for admin to verify."
          submitLabel="Submit"
          disabled={!settings?.hasCompanyBank}
          onSubmit={submit}
          onClose={() => setOpen(false)}
        >
          {!settings?.hasCompanyBank ? (
            <Muted>Company bank details are not available yet. Please try again later.</Muted>
          ) : (
            <>
              <Card>
                {bank.accountHolderName ? <B style={styles.value}>{bank.accountHolderName}</B> : null}
                {bank.bankName ? <Muted>{bank.bankName}</Muted> : null}
                {bank.accountNumber ? (
                  <Muted selectable>
                    A/C {bank.accountNumber} · IFSC {bank.ifsc}
                  </Muted>
                ) : null}
                {bank.upiId ? <Muted selectable>UPI {bank.upiId}</Muted> : null}
              </Card>
              <Field label="Amount transferred (₹)">
                <Input
                  keyboardType="decimal-pad"
                  value={amount}
                  onChangeText={(value) => setAmount(value.replace(/[^\d.]/g, ''))}
                  placeholder={`Minimum ₹${settings.minAmount}`}
                />
              </Field>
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
              <UploadRow
                done={Boolean(file)}
                title="Payment receipt"
                note={file ? file.name : 'JPG, PNG, WEBP or PDF'}
                iconWhenEmpty="upload"
                iconSize={18}
                onPress={choose}
              />
            </>
          )}
        </Dialog>
      )}
    </>
  );
}

/**
 * What the shop owes its own drivers for cash-on-delivery legs: the driver kept their fee
 * and hands over the rest outside the app. The shop confirms here, per driver.
 */
function DriverPayouts({ request, driverPayouts, onConfirmed }) {
  const [confirmingId, setConfirmingId] = useState(null);
  const [error, setError] = useState('');
  if (!driverPayouts?.length) return null;

  const confirm = async (driverId) => {
    if (confirmingId) return;
    setConfirmingId(driverId);
    setError('');
    try {
      await request(`/earnings/driver-payouts/${driverId}/confirm`, { method: 'POST' });
      await onConfirmed();
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <Card>
      <H2>Owed to your drivers</H2>
      <Muted>
        Cash-on-delivery orders: your driver keeps their own fee out of what they collect and hands you the rest. Confirm
        once you have it.
      </Muted>
      {error ? <Message kind="alert">{error}</Message> : null}
      {driverPayouts.map((row) => (
        <Line key={row.driver} divided>
          <Txt style={styles.flexShrink}>
            {row.legs} leg{row.legs === 1 ? '' : 's'} pending
          </Txt>
          <View style={styles.payoutEnd}>
            <B style={styles.value}>{rupees(row.amount)}</B>
            <Button
              variant="ghost"
              inCard
              label={confirmingId === row.driver ? 'Confirming…' : 'Received'}
              disabled={confirmingId === row.driver}
              onPress={() => confirm(row.driver)}
            />
          </View>
        </Line>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  flexShrink: { flexShrink: 1 },
  hero: { gap: 4, borderRadius: 22, padding: 22, overflow: 'hidden', boxShadow: shadows.brand },
  heroGlow: { position: 'absolute', top: -70, right: -40 },
  heroText: { color: colors.white, fontSize: 13, lineHeight: 19.5 },
  heroAmount: { color: colors.white, fontSize: 36, lineHeight: 45, fontWeight: '800', letterSpacing: -1.08 },
  sectionTitle: { marginTop: 4, marginHorizontal: 2, marginBottom: -2 },
  stats: { flexDirection: 'row', gap: 8 },
  statsTwo: { gap: 10 },
  stat: { flex: 1, minWidth: 0, justifyContent: 'space-between', gap: 10, padding: 14, minHeight: 108 },
  statBody: { gap: 2 },
  statLabel: { fontSize: 11, lineHeight: 14, color: colors.muted },
  statValue: { fontSize: 18, lineHeight: 23, fontWeight: '800', letterSpacing: -0.36, color: colors.ink },
  mutedInline: { color: colors.muted, fontWeight: '400' },
  value: { fontSize: 16, lineHeight: 24, color: colors.ink },
  owing: { color: '#b42318' },
  handoverBar: { height: 8, borderRadius: 99, backgroundColor: colors.track, overflow: 'hidden' },
  handoverFill: { height: '100%', borderRadius: 99 },
  list: { gap: 10 },
  payoutEnd: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
