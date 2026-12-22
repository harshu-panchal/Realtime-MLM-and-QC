import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Pause, Pencil, Play, Plus, Shirt, X } from 'lucide-react-native';
import { colors } from '../theme';
import { Card, Line } from '../components/Card';
import { B, H2, Muted, Txt } from '../components/Txt';
import { Badge, Badges } from '../components/Badge';
import { Button } from '../components/Buttons';
import { Message } from '../components/Message';
import { Chips } from '../components/Segment';
import { Spinner } from '../components/Spinner';
import { EmptyCard, IconBox, emptyTextStyle } from '../components/Bits';
import ServiceForm from './ServiceForm';

/** The Services tab: counts, the list with pause/edit, the add/edit form and the legacy menu. */
export default function Services({ services, legacyCategories, loading, error, onReload, onServicesChange, request }) {
  // null | { mode: 'add' } | { mode: 'edit', service }
  const [formState, setFormState] = useState(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [togglingId, setTogglingId] = useState('');

  const categoriesUsed = [
    ...new Map(services.map((s) => [s.categoryId, { id: s.categoryId, name: s.categoryName }])).values(),
  ];
  const visible = categoryFilter === 'all' ? services : services.filter((s) => s.categoryId === categoryFilter);

  const handleSaved = (response, successText) => {
    if (response?.services) onServicesChange(response.services);
    else onReload();
    setFormState(null);
    setActionError('');
    setNotice(successText);
  };

  const toggleStatus = async (service) => {
    setTogglingId(service.id);
    setActionError('');
    setNotice('');
    const nextStatus = service.status === 'active' ? 'inactive' : 'active';
    try {
      const response = await request(`/services/${service.id}`, { method: 'PUT', body: { status: nextStatus } });
      if (response?.services) onServicesChange(response.services);
      else onReload();
      setNotice(`${service.itemName} ${nextStatus === 'active' ? 'activated' : 'paused'}`);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setTogglingId('');
    }
  };

  return (
    <>
      <View style={styles.stats}>
        {[
          ['Services', services.length],
          ['Active', services.filter((s) => s.status === 'active').length],
          ['Categories', categoriesUsed.length],
        ].map(([label, value]) => (
          <Card key={label} plain style={styles.stat}>
            <Text style={styles.statValue}>{value}</Text>
            <Muted>{label}</Muted>
          </Card>
        ))}
      </View>

      <Line>
        <H2>Your services</H2>
        <Button
          variant={formState ? 'ghost' : 'primary'}
          icon={formState ? X : Plus}
          label={formState ? 'Close' : 'Add Service'}
          onPress={() => {
            setNotice('');
            setActionError('');
            setFormState(formState ? null : { mode: 'add' });
          }}
        />
      </Line>

      {notice ? <Message kind="success">{notice}</Message> : null}
      {error || actionError ? <Message kind="alert">{actionError || error}</Message> : null}

      {formState && (
        <ServiceForm
          key={formState.mode === 'edit' ? formState.service.id : 'new'}
          editing={formState.mode === 'edit' ? formState.service : null}
          request={request}
          onSaved={handleSaved}
          onCancel={() => setFormState(null)}
        />
      )}

      {categoriesUsed.length > 1 && (
        <Chips
          accessibilityLabel="Filter by category"
          items={[['all', `All (${services.length})`], ...categoriesUsed.map((cat) => [cat.id, cat.name])]}
          isOn={(id) => categoryFilter === id}
          onPress={setCategoryFilter}
        />
      )}

      {loading ? (
        <Card style={styles.center}>
          <Spinner label="Loading services" />
        </Card>
      ) : visible.length === 0 ? (
        <EmptyCard icon={Shirt}>
          <Text style={emptyTextStyle}>
            No services added yet. Tap <B>Add Service</B> and choose an admin-configured category and subcategory.
          </Text>
        </EmptyCard>
      ) : (
        <Card>
          <View style={styles.list}>
            {visible.map((service, index) => {
              const parentDeactivated = service.categoryStatus !== 'active' || service.subcategoryStatus !== 'active';
              return (
                <Line key={service.id} divided={index > 0}>
                  <View style={styles.flex}>
                    <B style={styles.name}>{service.itemName}</B>
                    <Muted>
                      <Text style={styles.price}>₹{service.price}</Text> · {service.categoryName || 'Category'} →{' '}
                      {service.subcategoryName || 'Subcategory'}
                    </Muted>
                    {(service.status !== 'active' || parentDeactivated) && (
                      <Badges start>
                        {service.status !== 'active' && <Badge tone="grey" label="Paused" />}
                        {parentDeactivated && (
                          <Badge
                            tone="amber"
                            label={service.categoryStatus !== 'active' ? 'Category Inactive' : 'Subcategory Inactive'}
                          />
                        )}
                      </Badges>
                    )}
                  </View>
                  <View style={styles.actions}>
                    <IconBox
                      icon={Pencil}
                      accessibilityLabel={`Edit ${service.itemName}`}
                      onPress={() => {
                        setNotice('');
                        setActionError('');
                        setFormState({ mode: 'edit', service });
                      }}
                    />
                    <IconBox
                      icon={service.status === 'active' ? Pause : Play}
                      disabled={togglingId === service.id}
                      accessibilityLabel={`${service.status === 'active' ? 'Pause' : 'Activate'} ${service.itemName}`}
                      onPress={() => toggleStatus(service)}
                    />
                  </View>
                </Line>
              );
            })}
          </View>
        </Card>
      )}

      {legacyCategories.length > 0 && (
        <Card>
          <Line>
            <H2>Legacy Categories</H2>
            <Badge tone="grey" label="Read-only" />
          </Line>
          <Muted>Existing items from your previous menu are preserved until migrated or replaced.</Muted>
          <View style={styles.list}>
            {legacyCategories.map((cat) => (
              <View key={cat.id} style={styles.divided}>
                <Txt style={styles.name}>
                  <B>{cat.name}</B>
                </Txt>
                <Muted>{(cat.items ?? []).map((i) => `${i.name} (₹${i.price})`).join(', ') || 'No items'}</Muted>
              </View>
            ))}
          </View>
        </Card>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, justifyContent: 'space-between', gap: 8, padding: 14 },
  statValue: { fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.44, color: colors.ink },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  list: { gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 24, color: colors.ink },
  price: { color: colors.ink, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8 },
  divided: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 },
});
