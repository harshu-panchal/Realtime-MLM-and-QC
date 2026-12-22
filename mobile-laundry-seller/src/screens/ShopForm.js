import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LocateFixed } from 'lucide-react-native';
import { useSession } from '../session/SessionContext';
import { hasMapsKey } from '../config';
import { currentPosition } from '../utils/location';
import { colors } from '../theme';
import { Card, Row } from '../components/Card';
import { H2 } from '../components/Txt';
import { Field, Input } from '../components/Field';
import { Message } from '../components/Message';
import { Button } from '../components/Buttons';
import LocationPicker from '../components/LocationPicker';

/** The checks the web form's required/minLength/min/max attributes make before sending. */
function invalid(form) {
  const len = (v) => String(v ?? '').trim().length;
  if (len(form.ownerName) < 2) return 'Enter the owner name (at least 2 characters).';
  if (len(form.name) < 2) return 'Enter the shop name (at least 2 characters).';
  if (form.lat !== '' && (Number.isNaN(Number(form.lat)) || Math.abs(Number(form.lat)) > 90)) {
    return 'Latitude must be between -90 and 90.';
  }
  if (form.lng !== '' && (Number.isNaN(Number(form.lng)) || Math.abs(Number(form.lng)) > 180)) {
    return 'Longitude must be between -180 and 180.';
  }
  if (len(form.address) > 0 && len(form.address) < 5) return 'The auto-filled address must be at least 5 characters.';
  if (len(form.manualAddress) < 5) return 'Enter your shop address (at least 5 characters).';
  return '';
}

/** The shop's details. Sending them asks the admin for approval. */
export default function ShopForm({ shop }) {
  const { act } = useSession();
  const [form, setForm] = useState({
    ownerName: shop.ownerName,
    name: shop.name,
    address: shop.address,
    manualAddress: shop.address,
    gstin: shop.gstin,
    lat: shop.location?.lat != null ? String(shop.location.lat) : '',
    lng: shop.location?.lng != null ? String(shop.location.lng) : '',
  });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [coordsOpen, setCoordsOpen] = useState(!hasMapsKey);

  const change = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setMessage('');
  };
  const bind = (name) => ({ value: form[name] ?? '', onChangeText: (value) => change({ [name]: value }) });
  const pinned = form.lat !== '' && form.lng !== '';

  const locate = async () => {
    setMessage('Finding you…');
    try {
      const { lat, lng } = await currentPosition(15000);
      change({ lat: String(lat), lng: String(lng) });
    } catch {
      setMessage('Could not read your location. Allow location access and try again.');
    }
  };

  const submit = async () => {
    if (busy) return;
    const problem = invalid(form);
    if (problem) return setMessage(problem);
    if (!pinned) return setMessage('Set your shop location first.');
    setBusy(true);
    const { ownerName, name, address, manualAddress, gstin, lat, lng } = form;
    const finalAddress = (manualAddress || '').trim() || address;
    await act('/me', {
      method: 'PUT',
      body: { ownerName, name, address: finalAddress, gstin, location: { lat: Number(lat), lng: Number(lng) } },
    });
    return setBusy(false);
  };

  return (
    <Card>
      <H2>Shop details</H2>
      <Field label="Owner name">
        <Input maxLength={60} autoComplete="name" {...bind('ownerName')} />
      </Field>
      <Field label="Shop name">
        <Input maxLength={60} {...bind('name')} />
      </Field>
      {!hasMapsKey && <Button variant="soft" inCard icon={LocateFixed} label="Use my current location" onPress={locate} />}
      {hasMapsKey && (
        <LocationPicker
          initial={pinned ? { lat: Number(form.lat), lng: Number(form.lng) } : undefined}
          onPick={({ location, line }) =>
            change({
              lat: String(location.lat),
              lng: String(location.lng),
              ...(line && { address: line.slice(0, 200) }),
            })
          }
        />
      )}
      <View>
        <Pressable accessibilityRole="button" onPress={() => setCoordsOpen((o) => !o)} hitSlop={6}>
          <Text style={styles.summary}>
            {coordsOpen ? '▾ ' : '▸ '}
            {pinned ? 'Location pinned · edit coordinates' : 'Enter coordinates'}
          </Text>
        </Pressable>
        {coordsOpen && (
          <Row style={styles.coords}>
            <Field label="Latitude" style={styles.flex}>
              <Input keyboardType="numeric" {...bind('lat')} />
            </Field>
            <Field label="Longitude" style={styles.flex}>
              <Input keyboardType="numeric" {...bind('lng')} />
            </Field>
          </Row>
        )}
      </View>
      <Field label="Shop address (auto-filled from location)">
        <Input maxLength={200} {...bind('address')} />
      </Field>
      <Field label="Shop address (type manually)">
        <Input maxLength={200} placeholder="Enter your shop address" {...bind('manualAddress')} />
      </Field>
      <Field label="GSTIN (optional)">
        <Input maxLength={15} autoCapitalize="characters" {...bind('gstin')} />
      </Field>
      {message ? <Message kind="info">{message}</Message> : null}
      <Button
        inCard
        label={shop.status === 'pending' ? 'Update details' : shop.status === 'approved' ? 'Save' : 'Send for approval'}
        disabled={busy}
        onPress={submit}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  summary: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  coords: { marginTop: 10 },
  flex: { flex: 1, minWidth: 0 },
});
