import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onTouch } from './touch';

// Same storage key as the web's useLaundryPush('seller').
const TOKEN_KEY = 'laundry-push-token:seller';
export const CHANNEL_ID = 'default';

/** Android 13+ only shows the permission prompt once a channel exists. */
export async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Booking alerts',
    // Exported by expo-notifications (NotificationChannelManager.types); the import plugin cannot see compiled enums.
    // eslint-disable-next-line import/namespace
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 300],
    lightColor: '#0a55f0',
  });
}

/** 'granted' | 'denied' | 'undetermined', like the web's Notification.permission. */
export async function permissionStatus() {
  const { status } = await Notifications.getPermissionsAsync();
  return status;
}

export async function askPermission() {
  await ensureChannel();
  const { status } = await Notifications.requestPermissionsAsync();
  return status;
}

/** This device's FCM token, asking for permission if needed (web: getDevicePushToken). */
async function devicePushToken() {
  let status = await permissionStatus();
  if (status !== 'granted') status = await askPermission();
  if (status !== 'granted') throw new Error('Notification permission not granted');
  await ensureChannel();
  const { data } = await Notifications.getDevicePushTokenAsync();
  if (!data) throw new Error('Failed to obtain FCM token');
  return String(data);
}

/**
 * Saves this device with the laundry service for the signed-in shop (web: useLaundryPush).
 * `request` is the shop's API call, or null while signed out. Like the web, it registers
 * at once if notifications are already allowed, otherwise on the first touch. Returns
 * `register` so the Orders tab's "Turn on order notifications" button can call it.
 */
export function useLaundryPush(request) {
  const requestRef = useRef(request);
  const done = useRef(false);

  useEffect(() => {
    requestRef.current = request;
    if (!request) done.current = false;
  }, [request]);

  const register = useCallback(async () => {
    const send = requestRef.current;
    if (!send || done.current) return;
    done.current = true;
    try {
      const token = await devicePushToken();
      await send('/push', { method: 'POST', body: { token } });
      await AsyncStorage.setItem(TOKEN_KEY, token);
    } catch {
      // Refused or unsupported. The app works without notifications.
      done.current = false;
    }
  }, []);

  useEffect(() => {
    if (!request) return undefined;
    let stop = () => {};
    let cancelled = false;
    permissionStatus()
      .then((status) => {
        if (cancelled) return;
        if (status === 'granted') register();
        else {
          stop = onTouch(() => {
            stop();
            register();
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stop();
    };
  }, [request, register]);

  // FCM can roll the token; the server must have the new one.
  useEffect(() => {
    if (!request) return undefined;
    const subscription = Notifications.addPushTokenListener(async ({ data }) => {
      const send = requestRef.current;
      if (!send || !data) return;
      try {
        const old = await AsyncStorage.getItem(TOKEN_KEY);
        if (old && old !== data) await send('/push', { method: 'DELETE', body: { token: old } }).catch(() => {});
        await send('/push', { method: 'POST', body: { token: String(data) } });
        await AsyncStorage.setItem(TOKEN_KEY, String(data));
      } catch {
        // Next start registers again.
      }
    });
    return () => subscription.remove();
  }, [request]);

  return register;
}

/** Stops notifications to this device. Call before signing out (web: removeLaundryPush). */
export async function removeLaundryPush(request) {
  try {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return;
    await request('/push', { method: 'DELETE', body: { token } });
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch {
    // Signing out matters more.
  }
}
