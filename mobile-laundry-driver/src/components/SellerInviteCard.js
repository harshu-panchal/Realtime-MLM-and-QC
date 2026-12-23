import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { Card } from './Bits';
import { Button } from './Button';

/** The web's components/SellerInviteCard.jsx: a shop's invitation to work as its driver. */
export default function SellerInviteCard({ invite, busy, onAnswer }) {
  return (
    <Card style={reqStyles.req}>
      <Text accessibilityRole="header" style={reqStyles.title}>
        {invite.shopName} invited you
      </Text>
      <Text style={reqStyles.text}>Work as their driver. They can assign their pickups to you.</Text>
      {invite.shopAddress ? <Text style={reqStyles.text}>{invite.shopAddress}</Text> : null}
      <View style={reqStyles.actions}>
        <Button variant="outline" disabled={busy} onPress={() => onAnswer(invite, false)} style={reqStyles.flex}>
          Decline
        </Button>
        <Button variant="primary" disabled={busy} onPress={() => onAnswer(invite, true)} style={reqStyles.flex}>
          Accept
        </Button>
      </View>
    </Card>
  );
}

/** `.req` cards (new requests, invitations, shops you work for). */
export const reqStyles = StyleSheet.create({
  req: { gap: 6, marginBottom: 12, padding: 16 },
  title: { fontSize: 17, fontWeight: '700', color: colors.ink },
  text: { color: colors.muted, fontSize: 14 },
  pay: { fontSize: 18, fontWeight: '700', color: colors.ink },
  actions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  flex: { flex: 1 },
  shop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
