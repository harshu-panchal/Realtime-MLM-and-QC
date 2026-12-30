import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  FileText,
  LogOut,
  MapPin,
  PackageCheck,
  Pencil,
  Phone,
  ShieldCheck,
  Store,
  User,
  Wallet,
} from 'lucide-react-native';
import { colors, radius } from '../theme';
import { fileField } from '../api/client';
import { pickPhoto } from '../utils/pick';
import { useBackHandler } from '../hooks/useBackHandler';
import { Card, Line } from '../components/Card';
import { B, H2, Muted } from '../components/Txt';
import { Badge } from '../components/Badge';
import { Button } from '../components/Buttons';
import { Message } from '../components/Message';
import { Toggle } from '../components/Toggle';
import { Avatar } from '../components/Bits';
import ShopForm from './ShopForm';
import Documents from './Documents';
import PayTo from './PayTo';
import Preferences from './Preferences';
import PrivacyPolicy from './PrivacyPolicy';

const SECTIONS = {
  shop: ['Shop details', 'Name, address and location', Store],
  documents: ['Documents', 'ID proof and shop photo', FileText],
  payment: ['Payment details', 'UPI or bank account', Wallet],
  logistics: ['Pickup & delivery preferences', 'Drop-off, collection, hours and charges', PackageCheck],
  privacy: ['Privacy Policy', 'How we use and protect your shop data', ShieldCheck],
};

/** The Profile tab (web Profile.jsx): the shop card, open switch, settings menu and log out. */
export default function Profile({ shop, act, request, onLogout }) {
  const [section, setSection] = useState(null);
  const [uploading, setUploading] = useState(false);

  // The phone's back button leaves a settings section first, as "‹ Profile" does.
  useBackHandler(() => setSection(null), Boolean(section));

  const changePhoto = async () => {
    if (uploading) return;
    const file = await pickPhoto().catch(() => null);
    if (!file) return;
    const body = new FormData();
    body.append('file', fileField(file));
    setUploading(true);
    await act('/me/photo', { method: 'PUT', body });
    setUploading(false);
  };

  if (section) {
    return (
      <>
        <Pressable
          accessibilityRole="button"
          onPress={() => setSection(null)}
          hitSlop={8}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <ChevronLeft size={18} color={colors.blue} strokeWidth={2} />
          <Text style={styles.backText}>Profile</Text>
        </Pressable>
        {section === 'shop' && (
          <>
            <Message kind="note">Changing the shop name or location sends it for approval again.</Message>
            <ShopForm shop={shop} />
          </>
        )}
        {section === 'documents' && <Documents shop={shop} />}
        {section === 'payment' && <PayTo shop={shop} act={act} />}
        {section === 'logistics' && <Preferences request={request} />}
        {section === 'privacy' && <PrivacyPolicy />}
      </>
    );
  }

  return (
    <>
      <Card>
        <View style={styles.person}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shop.photo ? 'Change profile photo' : 'Add profile photo'}
            disabled={uploading}
            onPress={changePhoto}
            style={styles.photo}
          >
            <Avatar shop={shop} large />
            <View style={styles.photoBadge}>
              <Camera size={14} color={colors.white} strokeWidth={2} />
            </View>
          </Pressable>
          <View style={styles.personName}>
            <H2>{shop.name}</H2>
            <Badge tone="green" label="Verified seller" />
            <Muted>{uploading ? 'Uploading…' : `Tap the photo to ${shop.photo ? 'change' : 'add'} it`}</Muted>
          </View>
          <Button
            variant="soft"
            icon={Pencil}
            iconSize={14}
            label="Edit"
            onPress={() => setSection('shop')}
            style={styles.edit}
            textStyle={styles.editText}
          />
        </View>
        <View style={styles.facts}>
          <Fact icon={User} text={shop.ownerName} />
          <Fact icon={Phone} text={shop.phone} />
          <Fact icon={MapPin} text={shop.address} />
        </View>
      </Card>

      <Card>
        <Line>
          <View style={styles.flex}>
            <B style={styles.title}>{shop.open ? 'Taking orders' : 'Shop closed'}</B>
            <Muted>{shop.open ? 'Customers nearby can book you.' : 'Customers do not see your shop.'}</Muted>
          </View>
          <Toggle
            accessibilityLabel="Taking orders"
            value={Boolean(shop.open)}
            onChange={() => act('/me/open', { method: 'PATCH', body: { open: !shop.open } })}
          />
        </Line>
      </Card>

      <Card plain style={styles.menu}>
        {Object.entries(SECTIONS).map(([id, [title, note, Icon]], index) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            onPress={() => setSection(id)}
            style={({ pressed }) => [styles.menuItem, index > 0 && styles.menuDivided, pressed && styles.pressed]}
          >
            <View style={styles.menuIcon}>
              <Icon size={18} color={colors.blue} strokeWidth={2} />
            </View>
            <View style={styles.menuText}>
              <B style={styles.menuTitle}>{title}</B>
              <Muted>{note}</Muted>
            </View>
            <ChevronRight size={18} color={colors.ink} strokeWidth={2} />
          </Pressable>
        ))}
      </Card>

      <Pressable
        accessibilityRole="button"
        onPress={onLogout}
        style={({ pressed }) => [styles.logout, pressed && styles.logoutPressed]}
      >
        <LogOut size={18} color={colors.red} strokeWidth={2} />
        <Text style={styles.logoutText}>Log out</Text>
      </Pressable>
    </>
  );
}

function Fact({ icon: Icon, text }) {
  return (
    <View style={styles.fact}>
      <Icon size={16} color={colors.muted} strokeWidth={2} style={styles.factIcon} />
      <Text style={styles.factText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  backText: { color: colors.blue, fontSize: 14, fontWeight: '700' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  photo: { borderRadius: 999 },
  photoBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.white,
    backgroundColor: colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personName: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 4 },
  edit: { alignSelf: 'flex-start', minHeight: 34, paddingHorizontal: 12 },
  editText: { fontSize: 13 },
  facts: { gap: 10 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  factIcon: { marginTop: 2 },
  factText: { flex: 1, fontSize: 14, lineHeight: 21, color: colors.ink },
  title: { fontSize: 16, lineHeight: 24, color: colors.ink },
  menu: { paddingVertical: 4, paddingHorizontal: 16 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  menuDivided: { borderTopWidth: 1, borderTopColor: colors.line },
  menuIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuText: { flex: 1 },
  menuTitle: { fontSize: 14, lineHeight: 21, color: colors.ink },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: '#f3c9c5',
    backgroundColor: colors.white,
  },
  logoutPressed: { backgroundColor: colors.redSoft },
  logoutText: { color: colors.red, fontWeight: '700', fontSize: 16 },
});
