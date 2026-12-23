import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { hasMapsKey } from '../config';
import { findAddress } from '../api/maps';
import { colors } from '../theme';
import { destinationOf, mapsUrl } from '../utils/utils';
import { openLink } from '../utils/links';
import Icon from './Icon';
import LiveMap from './LiveMap';

/**
 * The web's components/MapPreview.jsx: the customer's address on a Google map (the web
 * embeds Google's place search), else an address card with a Google Maps link.
 */
export default function MapPreview({ customer }) {
  const address = destinationOf(customer);
  const [point, setPoint] = useState(undefined);

  useEffect(() => {
    let active = true;
    if (!hasMapsKey || !address) return undefined;
    findAddress(address)
      .then((found) => active && setPoint(found))
      .catch(() => active && setPoint(null));
    return () => {
      active = false;
    };
  }, [address]);

  if (!hasMapsKey || point === null) {
    return (
      <View style={styles.fallback}>
        <View style={styles.pin}>
          <Icon name="pin" size={20} color={colors.blue} />
        </View>
        <View style={styles.text}>
          <Text style={styles.name}>{customer?.name || 'Order address'}</Text>
          <Text style={styles.address}>{address}</Text>
        </View>
        <Pressable accessibilityRole="link" onPress={() => openLink(mapsUrl(customer))} style={styles.link}>
          <Text style={styles.linkText}>Open map</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.embed}>
      <LiveMap
        markers={point ? [{ id: 'address', position: point, kind: 'customer', label: 'C', title: address }] : []}
      />
      <Pressable accessibilityRole="link" onPress={() => openLink(mapsUrl(customer))} style={[styles.link, styles.linkLeft]}>
        <Text style={styles.linkText}>Open in Google Maps</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  embed: { gap: 6 },
  fallback: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    backgroundColor: colors.white,
    borderRadius: 14,
  },
  pin: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  text: { flex: 1, minWidth: 0 },
  name: { fontSize: 13, fontWeight: '700', color: colors.ink },
  address: { color: colors.subtle, fontSize: 12, lineHeight: 16 },
  link: { paddingVertical: 7, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.blueSoft },
  linkLeft: { alignSelf: 'flex-start' },
  linkText: { color: colors.blue, fontSize: 12, fontWeight: '700' },
});
