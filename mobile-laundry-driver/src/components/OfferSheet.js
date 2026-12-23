import { StyleSheet, Text, View } from 'react-native';
import { useDriverLocation } from '../context/location';
import { useResource } from '../hooks/useResource';
import { colors } from '../theme';
import { destinationOf, formatRupees, jobTitle, jobWindow, plural, roadDistanceKm } from '../utils/utils';
import { Badge } from './Bits';
import { Button } from './Button';
import Countdown from './Countdown';
import { DetailRows, OfferFrame, offerStyles } from './Offer';
import OrderLocationMap from './OrderLocationMap';
import PayBreakdown from './PayBreakdown';

const PAID_BY = { online: 'Paid online', wallet: 'Paid by wallet' };

/** The web's OfferSheet: a new request, docked to the bottom of Jobs with everything about the booking. */
export default function OfferSheet({ offer, today, busy, onAccept, onDecline, onAcceptStop, onDeclineStop, busyStopId }) {
  // The booked items only come with the job's own details.
  const { data } = useResource(`/jobs/${offer.id}`);
  const { position } = useDriverLocation() ?? {};
  const { customer, shop, payment } = offer;
  const shopDistanceKm = roadDistanceKm(position, shop) ?? offer.shopDistanceKm;

  const rows = [
    ['When', jobWindow(offer, today)],
    ['Shop distance', shopDistanceKm != null && `${shopDistanceKm} km away`],
    ['Trip distance', offer.distanceKm != null && `${offer.distanceKm} km`],
    ['Customer', customer.name],
    ['Address', destinationOf(customer)],
    ['Note', customer.note],
    ['Shop', shop && `${shop.name}, ${shop.address}`],
    ['Service', offer.service],
    ['Load', `${plural(offer.bags, 'bag')}, ${plural(offer.pieces, 'piece')}${offer.weightKg ? `, ${offer.weightKg} kg` : ''}`],
    ['Payment', payment.method === 'cod' ? `Cash on delivery ${formatRupees(payment.amount)}` : PAID_BY[payment.method]],
  ].filter(([, value]) => value);

  return (
    <OfferFrame
      head={
        <>
          <Text style={offerStyles.h2}>New {offer.type} request</Text>
          <Text style={offerStyles.p}>{jobTitle(offer)}</Text>
          {offer.route ? (
            <Badge>
              Stop {offer.route.seq} of {offer.route.total}
            </Badge>
          ) : null}
          {offer.offerExpiresAt ? <Countdown until={offer.offerExpiresAt} /> : null}
        </>
      }
      body={
        <>
          <OrderLocationMap job={offer} compact showNavigateLink={false} />
          <DetailRows rows={rows} />
          {offer.routeStops?.length > 1 ? (
            <>
              <Text style={offerStyles.h3}>This run · {offer.routeStops.length} bookings</Text>
              <View style={styles.stops}>
                {offer.routeStops.map((s, index) => (
                  <View key={s.code} style={[styles.stop, index === offer.routeStops.length - 1 && styles.stopLast]}>
                    <View style={styles.stopInfo}>
                      <Text style={styles.stopCode}>{s.current ? `#${s.code} · this one` : `#${s.code}`}</Text>
                      <Text style={styles.stopText}>
                        {s.address}
                        {s.pieces ? ` · ${plural(s.pieces, 'piece')}` : ''}
                      </Text>
                    </View>
                    {!s.current && s.status === 'offered' ? (
                      <View style={styles.stopActions}>
                        <Button variant="outline" small disabled={busy || busyStopId === s.id} onPress={() => onDeclineStop(s.id)}>
                          Decline
                        </Button>
                        <Button variant="blue" small disabled={busy || busyStopId === s.id} onPress={() => onAcceptStop(s.id)}>
                          Accept
                        </Button>
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>
            </>
          ) : null}
          {data?.items?.length > 0 ? (
            <>
              <Text style={offerStyles.h3}>Booked by customer</Text>
              <DetailRows rows={data.items.map((item, i) => [item.name, `× ${item.qty}`, `${item.name}-${i}`])} />
            </>
          ) : null}
          <Text style={offerStyles.h3}>Your earning</Text>
          <PayBreakdown pay={offer.pay} />
        </>
      }
      actions={
        <>
          <Button variant="outline" disabled={busy} onPress={onDecline} style={styles.flex}>
            Decline
          </Button>
          <Button variant="blue" disabled={busy} onPress={onAccept} style={styles.flex}>
            Accept · {formatRupees(offer.pay.net)}
          </Button>
        </>
      }
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stops: { gap: 8 },
  stop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  stopLast: { borderBottomWidth: 0 },
  stopInfo: { flex: 1, minWidth: 0 },
  stopCode: { fontSize: 13, fontWeight: '700', color: colors.ink },
  stopText: { color: colors.subtle, fontSize: 12 },
  stopActions: { flexDirection: 'row', flexShrink: 0, gap: 6 },
});
