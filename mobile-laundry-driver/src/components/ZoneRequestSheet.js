import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useDriverLocation } from '../context/location';
import { useZoneRequests } from '../context/requests';
import { useRouter } from '../router';
import { colors } from '../theme';
import { formatRupees, jobWindow, roadDistanceKm } from '../utils/utils';
import { Button } from './Button';
import Countdown from './Countdown';
import { DetailRows, OfferFrame, offerStyles } from './Offer';
import { useToast } from './Toast';

/**
 * The web's ZoneRequestSheet: a live broadcast request docked on Jobs, so a driver on the
 * home screen sees incoming bookings without switching tabs.
 */
export default function ZoneRequestSheet({ item, totalCount, serverNow, onDismiss, onAccepted }) {
  const { navigate } = useRouter();
  const { position } = useDriverLocation() ?? {};
  const { acceptRequest, rejectRequest } = useZoneRequests();
  const showToast = useToast();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  const isReturn = item.tripType === 'RETURN';
  const shopDistanceKm = roadDistanceKm(position, item.shopLocation) ?? item.shopDistanceKm;
  const rows = [
    [
      'When',
      jobWindow({
        day: item.pickup?.day,
        slotLabel: item.pickup?.slotLabel,
        startAt: item.pickup?.startAt,
        dueAt: item.pickup?.dueAt,
        type: isReturn ? 'delivery' : 'pickup',
      }),
    ],
    ['Shop', item.shopName],
    ['Shop distance', shopDistanceKm != null && `${shopDistanceKm} km away`],
    ['Pickup distance', !isReturn && item.distanceKm != null && `${item.distanceKm} km away`],
    ['Trip distance', item.tripDistanceKm != null && `${item.tripDistanceKm} km`],
    ['Booking', `#${item.booking}`],
    ['Earning', item.estimatedEarning != null && `About ${formatRupees(item.estimatedEarning)}`],
  ].filter(([, value]) => value);

  // One answer at a time, even on a quick double tap.
  const run = async (action) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await action();
    } catch (err) {
      showToast(err.message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const handleDecline = () =>
    run(async () => {
      await rejectRequest(item.id);
      showToast('Request declined');
    });

  const handleAccept = () =>
    run(async () => {
      const { job } = await acceptRequest(item.id);
      showToast('Booking is yours');
      onAccepted?.();
      navigate(`/jobs/${job.id}`);
    });

  return (
    <OfferFrame
      head={
        <>
          <Text style={offerStyles.h2}>{isReturn ? 'New return delivery request' : 'New pickup request'}</Text>
          <Text style={offerStyles.p}>{item.locality}</Text>
          <Countdown until={item.expiresAt} serverNow={serverNow} />
        </>
      }
      aside={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hide request popup"
          disabled={busy}
          onPress={() => onDismiss(item.id)}
          style={({ pressed }) => [styles.dismiss, (pressed || busy) && styles.dim]}
        >
          <Text style={styles.dismissText}>Later</Text>
        </Pressable>
      }
      body={
        <>
          <DetailRows rows={rows} />
          {totalCount > 1 ? (
            <Pressable accessibilityRole="link" onPress={() => navigate('/requests')} style={styles.more}>
              <Text style={styles.moreText}>View all {totalCount} requests →</Text>
            </Pressable>
          ) : null}
        </>
      }
      actions={
        <>
          <Button variant="outline" disabled={busy} onPress={handleDecline} style={styles.flex}>
            Decline
          </Button>
          <Button variant="blue" disabled={busy} onPress={handleAccept} style={styles.flex}>
            {`Accept${item.estimatedEarning != null ? ` · ${formatRupees(item.estimatedEarning)}` : ''}`}
          </Button>
        </>
      }
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dismiss: {
    flexShrink: 0,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(10, 85, 240, 0.25)',
    borderRadius: 999,
    backgroundColor: colors.white,
  },
  dim: { opacity: 0.6 },
  dismissText: { color: colors.blue, fontSize: 12, fontWeight: '700' },
  more: { marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.cardBorder },
  moreText: { color: colors.blue, fontSize: 12.5, fontWeight: '700', textAlign: 'center' },
});
