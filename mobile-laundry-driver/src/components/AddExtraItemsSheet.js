import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSession } from '../context/session';
import { colors } from '../theme';
import { formatRupees } from '../utils/utils';
import { FormError } from './Bits';
import { Button } from './Button';
import Stepper from './Stepper';
import { useToast } from './Toast';

/** The web's AddExtraItemsSheet: extra laundry items the customer hands over at pickup. */
export default function AddExtraItemsSheet({ jobId, onDone }) {
  const { request } = useSession();
  const showToast = useToast();
  const { height } = useWindowDimensions();
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [counts, setCounts] = useState({});
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await request(`/jobs/${jobId}/addons/catalog`);
      setCatalog(res.items ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [jobId, request]);

  useEffect(() => {
    // Loading the catalogue when the sheet opens is what this effect is for.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (item) => item.name.toLowerCase().includes(q) || (item.categoryName ?? '').toLowerCase().includes(q),
    );
  }, [catalog, search]);

  const selected = useMemo(
    () =>
      catalog
        .filter((item) => (counts[item.id] ?? 0) > 0)
        .map((item) => ({ id: item.id, qty: counts[item.id], price: item.price })),
    [catalog, counts],
  );
  const totalQty = selected.reduce((sum, line) => sum + line.qty, 0);
  const extraSubtotal = selected.reduce((sum, line) => sum + line.qty * line.price, 0);

  const submit = async () => {
    if (!selected.length || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await request(`/jobs/${jobId}/addons`, {
        method: 'POST',
        body: { items: selected.map(({ id, qty }) => ({ id, qty })) },
      });
      showToast(`Added ${totalQty} extra ${totalQty === 1 ? 'item' : 'items'} (+${formatRupees(res.addedDelta)})`);
      onDone?.(res);
    } catch (err) {
      setError(err.message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheet}>
      <Text style={styles.text}>
        Add extra items the customer is handing over now. The bill and balance due update automatically.
      </Text>
      <TextInput
        style={styles.search}
        placeholder="Search items…"
        placeholderTextColor={colors.muted}
        value={search}
        onChangeText={setSearch}
        returnKeyType="search"
        autoCorrect={false}
      />
      {loading ? (
        <Text style={styles.text}>Loading items…</Text>
      ) : (
        <ScrollView style={{ maxHeight: height * 0.42 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          <View style={styles.list}>
            {filtered.map((item) => (
              <View key={item.id} style={styles.row}>
                <View style={styles.info}>
                  <Text style={styles.name}>{item.name}</Text>
                  <Text style={styles.meta}>
                    {item.categoryName} · {formatRupees(item.price)}/{item.unit}
                  </Text>
                </View>
                <Stepper
                  label={item.name}
                  hideLabel
                  framed
                  value={counts[item.id] ?? 0}
                  min={0}
                  max={99}
                  onChange={(val) => setCounts((prev) => ({ ...prev, [item.id]: val }))}
                />
              </View>
            ))}
            {filtered.length === 0 ? <Text style={styles.text}>No matching items found.</Text> : null}
          </View>
        </ScrollView>
      )}
      {error ? <FormError>{error}</FormError> : null}
      <Button variant="primary" large disabled={!totalQty || busy} onPress={submit}>
        {busy
          ? 'Saving…'
          : totalQty
            ? `Add ${totalQty} ${totalQty === 1 ? 'item' : 'items'} · +${formatRupees(extraSubtotal)}`
            : 'Select items to add'}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: 12 },
  text: { paddingTop: 4, paddingHorizontal: 16, paddingBottom: 16, color: colors.subtle, fontSize: 13, fontWeight: '500' },
  search: {
    width: '100%',
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.fill,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    fontSize: 15,
    color: colors.ink,
  },
  list: { gap: 10 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBorder,
  },
  info: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 14, fontWeight: '700', color: colors.ink },
  meta: { fontSize: 12.5, color: colors.subtle },
});
