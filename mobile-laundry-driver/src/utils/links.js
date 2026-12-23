import { Linking } from 'react-native';

/** Opens a tel:, mailto:, wa.me or Google Maps link in the phone's own app. */
export function openLink(url) {
  Linking.openURL(url).catch(() => {});
}
