import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useDriverLocation } from '../context/location';
import { useRouter } from '../router';
import { colors } from '../theme';
import { buildOrderMapData, destinationOf, mapsUrl } from '../utils/utils';
import { openLink } from '../utils/links';
import Icon from './Icon';
import LiveMap from './LiveMap';
import MapPreview from './MapPreview';

const PIN_COLORS = { customer: colors.customer, shop: '#101012', driver: colors.routeBlue };

/**
 * The web's components/OrderLocationMap.jsx: the job's stops, the map with customer,
 * shop and driver pins, and the Navigate / Google Maps links.
 */
export default function OrderLocationMap({ job, customerLive = null, compact = false, showStops = true, showNavigateLink = true }) {
  const { position } = useDriverLocation() ?? {};
  const { navigate } = useRouter();
  const { custPoint, shopPoint, driverPoint, markers, routes } = buildOrderMapData(job, {
    customerLive,
    driverPosition: position,
  });

  const isPickup = job.type === 'pickup';
  const hasOrderPin = Boolean(custPoint || shopPoint);
  const customerAddress = destinationOf(job.customer);
  const shopPlace = job.shop ? { address: job.shop.address || job.shop.name, location: shopPoint } : null;

  const firstStop = isPickup
    ? { badge: 'C', kind: 'customer', title: `Pick up · ${job.customer.name}`, detail: customerAddress }
    : shopPlace
      ? { badge: 'S', kind: 'shop', title: `Collect from · ${job.shop.name}`, detail: job.shop.address || job.shop.name }
      : null;

  const secondStop = isPickup
    ? shopPlace
      ? { badge: 'S', kind: 'shop', title: `Drop at · ${job.shop.name}`, detail: job.shop.address || job.shop.name }
      : null
    : { badge: 'C', kind: 'customer', title: `Deliver to · ${job.customer.name}`, detail: customerAddress };

  const stops = [firstStop, secondStop].filter(Boolean);

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      {showStops && stops.length ? (
        <View style={styles.stops}>
          {stops.map((stop) => (
            <View key={stop.title} style={styles.stop}>
              <View style={[styles.pin, { backgroundColor: PIN_COLORS[stop.kind] }]}>
                <Text style={styles.pinText}>{stop.badge}</Text>
              </View>
              <View style={styles.stopText}>
                <Text style={styles.stopTitle}>{stop.title}</Text>
                {stop.detail ? <Text style={styles.stopDetail}>{stop.detail}</Text> : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {hasOrderPin ? <LiveMap compact={compact} markers={markers} routes={routes} /> : <MapPreview customer={job.customer} />}

      {customerLive ? (
        <Text style={styles.liveCustomer} accessibilityLiveRegion="polite">
          {job.customer.name} is sharing their live location.
        </Text>
      ) : null}

      <View style={styles.footer}>
        <View style={styles.legend}>
          {custPoint ? <Legend kind="customer" label="Customer" /> : null}
          {shopPoint ? <Legend kind="shop" label="Shop" /> : null}
          {driverPoint ? <Legend kind="driver" label="You" /> : null}
          {job.distanceKm != null ? <Text style={styles.legendText}>· {job.distanceKm} km</Text> : null}
        </View>

        <View style={styles.actions}>
          {showNavigateLink && job.status === 'assigned' ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => navigate(`/jobs/${job.id}/navigate`)}
              style={[styles.btn, styles.btnPrimary]}
            >
              <Icon name="navigate" size={14} color={colors.white} />
              <Text style={[styles.btnText, styles.btnTextPrimary]}>Navigate</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="link" onPress={() => openLink(mapsUrl(job.customer, customerLive))} style={styles.btn}>
            <Icon name="pin" size={14} color={colors.blue} />
            <Text style={styles.btnText}>{compact ? 'Google Maps' : 'Customer map'}</Text>
          </Pressable>
          {!compact && shopPlace ? (
            <Pressable accessibilityRole="link" onPress={() => openLink(mapsUrl(shopPlace))} style={styles.btn}>
              <Icon name="pin" size={14} color={colors.blue} />
              <Text style={styles.btnText}>Shop map</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function Legend({ kind, label }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: PIN_COLORS[kind] }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10, padding: 12, backgroundColor: colors.fill, borderRadius: 20 },
  cardCompact: { marginBottom: 10, padding: 10, borderRadius: 16 },
  stops: { gap: 8 },
  stop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  pin: { width: 22, height: 22, marginTop: 1, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  pinText: { color: colors.white, fontSize: 11, fontWeight: '700' },
  stopText: { flex: 1, minWidth: 0 },
  stopTitle: { fontSize: 12.5, fontWeight: '700', lineHeight: 16, color: colors.ink },
  stopDetail: { color: colors.subtle, fontSize: 12, fontWeight: '500', lineHeight: 16 },
  liveCustomer: { color: '#0b5c44', fontSize: 13, fontWeight: '700' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { color: colors.subtle, fontSize: 11.5, fontWeight: '600' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: colors.white,
    elevation: 1,
  },
  btnPrimary: { backgroundColor: colors.blue },
  btnText: { color: colors.blue, fontSize: 12, fontWeight: '700' },
  btnTextPrimary: { color: colors.white },
});
