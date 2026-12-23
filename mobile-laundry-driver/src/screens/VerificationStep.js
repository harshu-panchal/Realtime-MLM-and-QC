import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Redirect, useRouter } from '../router';
import { describePosition } from '../api/maps';
import { getPosition } from '../utils/geo';
import { toFormData } from '../api/client';
import { useSession } from '../context/session';
import { useResource } from '../hooks/useResource';
import { colors, radius } from '../theme';
import { dayKey } from '../utils/utils';
import { ID_TYPES, STEPS, VEHICLE_TYPES, fullDate } from '../utils/verification';
import DocumentPhoto from '../components/DocumentPhoto';
import Header from '../components/Header';
import LoadState from '../components/LoadState';
import { useToast } from '../components/Toast';
import { FormError, Status } from '../components/Bits';
import { Button } from '../components/Button';
import { DateField } from '../components/DateField';
import { Field, Input } from '../components/Field';
import { Select } from '../components/Select';
import { Spinner } from '../components/Spinner';
import { Screen, ScreenFooter, ScreenScroll } from '../components/Screen';

const TIPS = {
  selfie: ['Face the camera in good light', 'No cap, mask or dark glasses'],
  identity: ['All four corners visible', 'Text sharp and readable, with no glare'],
  licence: ['Photograph the original, not a copy', 'Number and expiry date must be readable'],
  registration: ['The number plate on the RC must match the one you enter'],
};

export default function VerificationStep({ stepId }) {
  const { driver } = useSession();
  const { error, reload } = useResource('/me');
  const step = STEPS.find((s) => s.id === stepId);

  if (!step) return <Redirect to="/verification" />;

  return (
    <Screen>
      <Header title={step.label} fallback="/verification" />
      {!driver ? (
        <ScreenScroll safeBottom>
          <LoadState inScroll error={error} onRetry={reload} />
        </ScreenScroll>
      ) : step.id === 'personal' ? (
        <PersonalForm driver={driver} />
      ) : (
        <DocumentForm driver={driver} document={driver.documents.find((d) => d.type === step.id)} />
      )}
    </Screen>
  );
}

/** Sends a form, then returns to the checklist. */
function useSave() {
  const { request } = useSession();
  const { back } = useRouter();
  const showToast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);

  const save = async (path, options) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await request(path, options);
      showToast('Saved');
      back('/verification');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    } finally {
      sending.current = false;
    }
  };

  return { save, busy, error, setError };
}

function StepForm({ editable, busy, error, onSubmit, children }) {
  return (
    <>
      <ScreenScroll safeBottom={!editable} contentStyle={styles.form}>
        {children}
        {error ? <FormError>{error}</FormError> : null}
      </ScreenScroll>
      {editable ? (
        <ScreenFooter>
          <Button variant="ink" large disabled={busy} onPress={onSubmit} accessibilityLabel={busy ? 'Saving' : undefined}>
            {busy ? <Spinner label="Saving" /> : 'Save'}
          </Button>
        </ScreenFooter>
      ) : null}
    </>
  );
}

const Locked = () => <Text style={[styles.hint, styles.locked]}>These details are locked and cannot be changed now.</Text>;

function PersonalForm({ driver }) {
  const { personal } = driver;
  const [today] = useState(() => dayKey(Date.now()));
  const { save, busy, error, setError } = useSave();
  const [locating, setLocating] = useState(false);
  const autoTriedRef = useRef(false);
  const [values, setValues] = useState(() => ({
    dob: personal.dob,
    address: personal.address,
    city: personal.city,
    pincode: personal.pincode,
    emergencyPhone: personal.emergencyPhone,
  }));

  const detectAddress = useCallback(
    async ({ silent = false } = {}) => {
      if (!personal.editable) return;
      setLocating(true);
      if (!silent) setError('');
      try {
        const pos = await getPosition();
        const fields = await describePosition(pos);
        setValues((v) => ({
          ...v,
          address: silent && v.address.trim() ? v.address : fields.line,
          city: silent && v.city.trim() ? v.city : fields.city || fields.area,
          pincode: silent && v.pincode.trim() ? v.pincode : fields.pincode || v.pincode,
        }));
      } catch (err) {
        if (!silent) setError(err.message);
      } finally {
        setLocating(false);
      }
    },
    [personal.editable, setError],
  );

  useEffect(() => {
    if (!personal.editable || autoTriedRef.current) return;
    if (personal.address || personal.city || personal.pincode) return;
    autoTriedRef.current = true;
    // Filling an empty address from GPS once, as the web does.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    detectAddress({ silent: true });
  }, [personal.editable, personal.address, personal.city, personal.pincode, detectAddress]);

  const set = (name) => (value) => {
    setValues((v) => ({ ...v, [name]: value }));
    setError('');
  };
  const field = (name) => ({ value: values[name] ?? '', editable: Boolean(personal.editable), onChangeText: set(name) });

  return (
    <StepForm editable={personal.editable} busy={busy} error={error} onSubmit={() => save('/me/personal', { method: 'PUT', body: values })}>
      {!personal.editable ? <Locked /> : null}
      {personal.editable ? (
        <Button variant="soft" icon="pin" disabled={locating || busy} onPress={() => detectAddress({ silent: false })}>
          {locating ? 'Detecting current location…' : 'Use my current location'}
        </Button>
      ) : null}
      <Field label="Full name">
        <Input value={driver.name} editable={false} />
      </Field>
      <Field label="Date of birth">
        <DateField label="Date of birth" value={values.dob} max={today} onChange={set('dob')} disabled={!personal.editable} />
      </Field>
      <Field label="Home address">
        <Input multiline numberOfLines={3} maxLength={200} autoComplete="street-address" {...field('address')} />
      </Field>
      <View style={styles.pair}>
        <Field label="City" style={styles.flex}>
          <Input maxLength={60} autoComplete="postal-address-locality" {...field('city')} />
        </Field>
        <Field label="PIN code" style={styles.flex}>
          <Input keyboardType="number-pad" maxLength={6} autoComplete="postal-code" {...field('pincode')} />
        </Field>
      </View>
      <Field label="Emergency contact number">
        <Input keyboardType="phone-pad" maxLength={15} {...field('emergencyPhone')} />
      </Field>
    </StepForm>
  );
}

function DocumentForm({ driver, document }) {
  const { type, editable, status } = document;
  const [today] = useState(() => dayKey(Date.now()));
  const { save, busy, error, setError } = useSave();
  const [idType, setIdType] = useState(document.idType || 'aadhaar');
  // A saved Aadhaar number is masked, so it has to be typed again.
  const [number, setNumber] = useState(document.idType === 'aadhaar' && editable ? '' : (document.number ?? ''));
  const [expiresOn, setExpiresOn] = useState(document.expiresOn);
  const [vehicleType, setVehicleType] = useState(driver.vehicle.type);
  const [plate, setPlate] = useState(driver.vehicle.plate ?? '');
  const [front, setFront] = useState(null);
  const [back, setBack] = useState(null);

  const vehicleLocked = driver.status === 'approved' && Boolean(driver.vehicle.plate);
  const needsBack = type === 'licence' || (type === 'identity' && ID_TYPES[idType].needsBack);
  const takesBack = needsBack || type === 'registration';
  // Old photos stay only while they still show the same, accepted document.
  const keepsSaved =
    !editable ||
    (status !== 'rejected' &&
      !(driver.status === 'approved' && status === 'verified') &&
      (type !== 'identity' || idType === document.idType));

  const saved = (side, exists) => (exists && keepsSaved ? `/me/documents/${type}/${side}?v=${document.uploadedAt}` : null);

  const edit = (setter) => (value) => {
    setter(value);
    setError('');
  };
  const choose = (setter) => (file) => {
    setter(file);
    setError('');
  };

  const submit = () => {
    if (!front && !saved('front', document.hasFront)) return setError('Add a photo of the front');
    if (needsBack && !back && !saved('back', document.hasBack)) return setError('Add a photo of the back');
    const fields = {
      identity: { idType, number },
      licence: { number, expiresOn },
      registration: { vehicleType, plate },
    }[type];
    const body = toFormData({
      ...(fields ?? {}),
      ...(front ? { front } : {}),
      ...(back && takesBack ? { back } : {}),
    });
    return save(`/me/documents/${type}`, { method: 'POST', body });
  };

  return (
    <StepForm editable={editable} busy={busy} error={error} onSubmit={submit}>
      {status === 'rejected' ? <Status tone="red" title="Rejected" note={document.reason || 'Upload this document again.'} /> : null}
      {!editable ? <Locked /> : null}

      {type === 'identity' ? (
        <>
          <Field label="Type of ID">
            <Select
              label="Type of ID"
              value={idType}
              disabled={!editable}
              options={Object.entries(ID_TYPES).map(([id, { label }]) => ({ id, label }))}
              onChange={(value) => {
                setIdType(value);
                setNumber('');
                setFront(null);
                setBack(null);
                setError('');
              }}
            />
          </Field>
          <Field label={`${ID_TYPES[idType].label} number`}>
            <Input
              autoComplete="off"
              autoCorrect={false}
              autoCapitalize="characters"
              maxLength={ID_TYPES[idType].maxLength}
              placeholder={ID_TYPES[idType].placeholder}
              editable={Boolean(editable)}
              value={number}
              onChangeText={(value) => edit(setNumber)(value.toUpperCase())}
            />
          </Field>
          {idType === 'aadhaar' && editable ? (
            <Text style={styles.hint}>Only the last four digits are saved. Upload a masked Aadhaar if you have one.</Text>
          ) : null}
        </>
      ) : null}

      {type === 'licence' ? (
        <>
          <Field label="Licence number">
            <Input
              autoComplete="off"
              autoCorrect={false}
              autoCapitalize="characters"
              maxLength={20}
              placeholder="MP09 20190012345"
              editable={Boolean(editable)}
              value={number}
              onChangeText={(value) => edit(setNumber)(value.toUpperCase())}
            />
          </Field>
          <Field label="Valid until">
            <DateField label="Valid until" value={expiresOn} min={today} disabled={!editable} onChange={edit(setExpiresOn)} />
          </Field>
          {!editable && driver.licence.expiresOn ? (
            <Text style={styles.hint}>Verified until {fullDate(driver.licence.expiresOn)}.</Text>
          ) : null}
        </>
      ) : null}

      {type === 'registration' ? (
        <View style={styles.pair}>
          <Field label="Vehicle type" style={styles.flex}>
            <Select
              label="Vehicle type"
              value={vehicleType}
              disabled={!editable || vehicleLocked}
              options={VEHICLE_TYPES}
              onChange={edit(setVehicleType)}
            />
          </Field>
          <Field label="Number plate" style={styles.flex}>
            <Input
              autoComplete="off"
              autoCorrect={false}
              autoCapitalize="characters"
              maxLength={14}
              placeholder="MP09 AB 1234"
              editable={Boolean(editable) && !vehicleLocked}
              value={plate}
              onChangeText={(value) => edit(setPlate)(value.toUpperCase())}
            />
          </Field>
        </View>
      ) : null}

      <View style={[styles.captures, takesBack && styles.capturesPair]}>
        <DocumentPhoto
          label={type === 'selfie' ? 'Your selfie' : 'Front side'}
          camera={type === 'selfie' ? 'user' : undefined}
          file={front}
          savedPath={saved('front', document.hasFront)}
          onSelect={editable ? choose(setFront) : undefined}
          onError={setError}
          tall={!takesBack}
          style={takesBack ? styles.flex : null}
        />
        {takesBack ? (
          <DocumentPhoto
            label={needsBack ? 'Back side' : 'Back side (optional)'}
            file={back}
            savedPath={saved('back', document.hasBack)}
            onSelect={editable ? choose(setBack) : undefined}
            onError={setError}
            style={styles.flex}
          />
        ) : null}
      </View>

      {editable ? (
        <View style={styles.tips}>
          {TIPS[type].map((tip) => (
            <View key={tip} style={styles.tip}>
              <Text style={styles.tipText}>•</Text>
              <Text style={[styles.tipText, styles.flex]}>{tip}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </StepForm>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  form: { gap: 14 },
  pair: { flexDirection: 'row', gap: 10 },
  hint: { color: colors.subtle, fontSize: 12.5, fontWeight: '500' },
  locked: { paddingVertical: 11, paddingHorizontal: 14, backgroundColor: colors.fill, borderRadius: 14, overflow: 'hidden' },
  captures: { gap: 10 },
  capturesPair: { flexDirection: 'row' },
  tips: { paddingVertical: 12, paddingLeft: 18, paddingRight: 16, backgroundColor: colors.fill, borderRadius: radius.base },
  tip: { flexDirection: 'row', gap: 8 },
  tipText: { color: colors.subtle, fontSize: 12.5, fontWeight: '500', lineHeight: 20 },
});
