// Values come from .env (and eas.json for cloud builds). Only public client-side values belong there.
const mapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';

module.exports = {
  expo: {
    name: 'Realtime Laundry Driver',
    slug: 'realtime-laundry-driver',
    scheme: 'laundarydelivery',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    android: {
      package: 'com.realtime.laundarydelivery',
      versionCode: 1,
      googleServicesFile: './google-services.json',
      adaptiveIcon: {
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundColor: '#FFFFFF',
      },
      softwareKeyboardLayoutMode: 'resize',
      blockedPermissions: [
        'android.permission.RECORD_AUDIO',
        'android.permission.ACCESS_BACKGROUND_LOCATION',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_AUDIO',
        'android.permission.SYSTEM_ALERT_WINDOW',
      ],
    },
    ios: {
      bundleIdentifier: 'com.realtime.laundarydelivery',
    },
    web: {
      favicon: './assets/favicon.png',
    },
    plugins: [
      'expo-router',
      'expo-asset',
      'expo-status-bar',
      'expo-secure-store',
      [
        'expo-splash-screen',
        { image: './assets/splash-icon.png', imageWidth: 220, backgroundColor: '#ffffff', resizeMode: 'contain' },
      ],
      '@react-native-community/datetimepicker',
      [
        'expo-notifications',
        { icon: './assets/notification-icon.png', color: '#0a55f0', defaultChannel: 'default' },
      ],
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'Allow Realtime Laundry Driver to use your location to receive nearby orders and show your route.',
          isAndroidBackgroundLocationEnabled: false,
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission: 'Allow Realtime Laundry Driver to choose photos of your documents.',
          cameraPermission: 'Allow Realtime Laundry Driver to take pickup, delivery and document photos.',
          microphonePermission: false,
        },
      ],
      ['react-native-maps', { androidGoogleMapsApiKey: mapsKey }],
      // R8 shrinking is off: the first seller APK closed on open, and R8 removing classes that
      // libraries reach by reflection is a common cause.
      ['expo-build-properties', { android: { enableMinifyInReleaseBuilds: false, enableShrinkResourcesInReleaseBuilds: false } }],
      './plugins/withCrashLog',
    ],
  },
};
