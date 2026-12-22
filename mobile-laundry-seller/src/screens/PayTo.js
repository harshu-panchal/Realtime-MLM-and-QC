import { useState } from 'react';
import { Card } from '../components/Card';
import { H2 } from '../components/Txt';
import { Field, Input } from '../components/Field';
import { Select } from '../components/Select';
import { Button } from '../components/Buttons';

/** Where the admin sends this shop's money (web PayTo.jsx). */
export default function PayTo({ shop, act }) {
  const [payTo, setPayTo] = useState(shop.payTo ?? { method: 'upi', account: '' });
  const [saved, setSaved] = useState(false);
  const [invalid, setInvalid] = useState('');
  const [saving, setSaving] = useState(false);

  const change = (patch) => {
    setPayTo((p) => ({ ...p, ...patch }));
    setSaved(false);
    setInvalid('');
  };

  // The web form's `required minLength={5}` check, shown under the field.
  const save = async () => {
    if (saving) return;
    if (String(payTo.account ?? '').length < 5) {
      setInvalid('Enter at least 5 characters.');
      return;
    }
    setSaving(true);
    setSaved(await act('/me/payto', { method: 'PUT', body: payTo }));
    setSaving(false);
  };

  return (
    <Card>
      <H2>Where to pay you</H2>
      <Field label="Method">
        <Select
          label="Method"
          options={{ upi: 'UPI', bank: 'Bank account' }}
          value={payTo.method}
          onChange={(method) => change({ method })}
        />
      </Field>
      <Field label={payTo.method === 'upi' ? 'UPI ID' : 'Account number and IFSC'} error={invalid}>
        <Input
          maxLength={100}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={payTo.method === 'upi' ? 'email-address' : 'default'}
          value={payTo.account}
          onChangeText={(account) => change({ account })}
        />
      </Field>
      <Button inCard label={saved ? 'Saved' : 'Save'} disabled={saving} onPress={save} />
    </Card>
  );
}
