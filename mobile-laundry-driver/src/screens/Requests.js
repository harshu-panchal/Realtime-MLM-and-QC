import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from '../router';
import { useDriverLocation } from '../context/location';
import { useZoneRequests } from '../context/requests';
import { useSession } from '../context/session';
import { colors, radius } from '../theme';
import { formatRupees, jobWindow, roadDistanceKm } from '../utils/utils';
import Countdown from '../components/Countdown';
import LiveStatus from '../components/LiveStatus';
import LoadState from '../components/LoadState';
import SellerInviteCard, { reqStyles } from '../components/SellerInviteCard';
import { useToast } from '../components/Toast';
import { Card, PageTitle } from '../components/Bits';
import { Button } from '../components/Button';
import { Screen, ScreenScroll, Stagger } from '../components/Screen';

/**
 * The web's Requests: pickups and return deliveries nearby shops are asking drivers for,
 * and invitations from shops (open before approval, so a driver can accept at once).
 */
export default function Requests() {
  const { driver } = useSession();
  const { position } = useDriverLocation() ?? {};
  const {
    requests: list,
    invitations,
    sellers: mine,
    serverNow,
    error: requestsError,
    loaded,
    reload: reloadRequests,
    reloadSellers,
    acceptRequest,
    rejectRequest,
    respondToInvite,
    leaveSeller,
  } = useZoneRequests();
  const { navigate } = useRouter();
  const showToast = useToast();
  const [busy, setBusy] = useState('');
  const working = useRef(false);

  useEffect(() => {
    Promise.resolve().then(() => {
      reloadRequests();
      reloadSellers();
    });
  }, [reloadRequests, reloadSellers]);

  const run = async (key, action, message) => {
    if (working.current) return;
    working.current = true;
    setBusy(key);
    try {
      await action();
      if (message) showToast(message);
    } catch (err) {
      // "Already assigned to another driver" and similar, shown as the server wrote them.
      showToast(err.message);
    }
    await Promise.all([reloadRequests(), reloadSellers()]);
    working.current = false;
    setBusy('');
  };

  const accept = (item) =>
    run(
      item.id,
      async () => {
        const { job } = await acceptRequest(item.id);
        navigate(`/jobs/${job.id}`);
      },
      'Booking is yours',
    );

  const answerInvite = (invite, accepted) =>
    run(invite.id, () => respondToInvite(invite.id, accepted), accepted ? `You work for ${invite.shopName}` : 'Invitation declined');

  const approved = driver?.status === 'approved';

  return (
    <Screen>
      <ScreenScroll tabs safeTop>
        <Stagger>
          <PageTitle>New requests</PageTitle>

          {invitations.map((invite) => (
            <SellerInviteCard key={invite.id} invite={invite} busy={busy === invite.id} onAnswer={answerInvite} />
          ))}

          {!approved ? (
            <Banner>Pickup requests appear after an admin approves your documents.</Banner>
          ) : (
            <>
              <LiveStatus />

              {!driver.online && !driver.licence?.expired ? (
                <Banner>You are offline. Switch Online on the Jobs screen to receive requests.</Banner>
              ) : null}

              {!loaded ? <LoadState inScroll error={requestsError} onRetry={reloadRequests} /> : null}
              {loaded && requestsError && list.length === 0 ? (
                <LoadState inScroll error={requestsError} onRetry={reloadRequests} />
              ) : null}
              {loaded && !requestsError && list.length === 0 && driver.online && invitations.length === 0 ? (
                <Banner>No requests right now. Stay online and new nearby pickups and return deliveries show up here.</Banner>
              ) : null}

              {list.map((item) => {
                const shopKm = roadDistanceKm(position, item.shopLocation) ?? item.shopDistanceKm;
                const isReturn = item.tripType === 'RETURN';
                return (
                  <Card key={item.id} style={reqStyles.req}>
                    <Text accessibilityRole="header" style={reqStyles.title}>
                      {isReturn ? 'Return delivery to' : 'Pickup in'} {item.locality}
                    </Text>
                    <Text style={reqStyles.text}>
                      {jobWindow({
                        day: item.pickup?.day,
                        slotLabel: item.pickup?.slotLabel,
                        startAt: item.pickup?.startAt,
                        dueAt: item.pickup?.dueAt,
                        type: isReturn ? 'delivery' : 'pickup',
                      })}
                      {!isReturn && item.distanceKm != null ? ` · Pickup ${item.distanceKm} km away` : ''}
                    </Text>
                    {item.shopName || shopKm != null || item.tripDistanceKm != null ? (
                      <Text style={reqStyles.text}>
                        {item.shopName ? `Shop: ${item.shopName}` : 'Shop'}
                        {shopKm != null ? ` · ${shopKm} km away` : ''}
                        {item.tripDistanceKm != null ? ` · Trip ${item.tripDistanceKm} km` : ''}
                      </Text>
                    ) : null}
                    <Text style={reqStyles.text}>Booking #{item.booking}</Text>
                    {item.estimatedEarning != null ? (
                      <Text style={reqStyles.pay}>About {formatRupees(item.estimatedEarning)}</Text>
                    ) : null}
                    <Countdown until={item.expiresAt} serverNow={serverNow} />
                    <View style={reqStyles.actions}>
                      <Button
                        variant="outline"
                        disabled={busy === item.id}
                        onPress={() => run(item.id, () => rejectRequest(item.id), 'Request declined')}
                        style={reqStyles.flex}
                      >
                        Decline
                      </Button>
                      <Button variant="primary" disabled={busy === item.id} onPress={() => accept(item)} style={reqStyles.flex}>
                        Accept
                      </Button>
                    </View>
                  </Card>
                );
              })}
            </>
          )}

          {mine.length > 0 ? (
            <Card style={reqStyles.req}>
              <Text accessibilityRole="header" style={reqStyles.title}>
                Shops you work for
              </Text>
              {mine.map((seller) => (
                <View key={seller.id} style={reqStyles.shop}>
                  <Text style={styles.shopName}>{seller.shopName}</Text>
                  <Button
                    variant="soft"
                    disabled={busy === seller.id}
                    onPress={() => run(seller.id, () => leaveSeller(seller.id), 'You left this shop')}
                  >
                    Leave
                  </Button>
                </View>
              ))}
            </Card>
          ) : null}
        </Stagger>
      </ScreenScroll>
    </Screen>
  );
}

/** `.banner`: an amber note. */
function Banner({ children }) {
  return (
    <View style={styles.banner}>
      <Text style={styles.bannerText}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { marginBottom: 12, paddingVertical: 14, paddingHorizontal: 16, backgroundColor: colors.amberBg, borderRadius: radius.base },
  bannerText: { color: colors.amberInk, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  shopName: { flexShrink: 1, fontSize: 14, color: colors.ink },
});
