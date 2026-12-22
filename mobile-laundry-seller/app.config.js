// Values come from .env (and eas.json for cloud builds). Only public client-side values belong there.
const mapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';

module.exports = {
  expo: {
    name: 'Realtime Laundry Seller',
    slug: 'realtime-laundry-seller',
    scheme: 'laundaryseller',
    version: '1.0.2',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    android: {
      package: 'com.realtime.laundaryseller',
      versionCode: 3,
      googleServicesFile: './google-services.json',
      adaptiveIcon: {
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundColor: '#FFFFFF',
      },
      softwareKeyboardLayoutMode: 'resize',
      // The new-order alert vibrates, like the web's navigator.vibrate.
      permissions: ['VIBRATE'],
      blockedPermissions: [
        'android.permission.RECORD_AUDIO',
        'android.permission.CAMERA',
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
      bundleIdentifier: 'com.realtime.laundaryseller',
    },
    web: {
      favicon: './assets/favicon.png',
    },
    plugins: [
      'expo-router',
      'expo-asset',
      'expo-status-bar',
      'expo-secure-store',
      ['expo-audio', { microphonePermission: false, recordAudioAndroid: false }],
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
          locationWhenInUsePermission: 'Allow Realtime Laundry Seller to use your location to pin your shop on the map.',
          isAndroidBackgroundLocationEnabled: false,
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission: 'Allow Realtime Laundry Seller to choose your shop photo.',
          cameraPermission: false,
          microphonePermission: false,
        },
      ],
      ['react-native-maps', { androidGoogleMapsApiKey: mapsKey }],
      // R8 shrinking is off: the first APK closed on open, and R8 removing classes that
      // libraries reach by reflection is a common cause.
      ['expo-build-properties', { android: { enableMinifyInReleaseBuilds: false, enableShrinkResourcesInReleaseBuilds: false } }],
      './plugins/withCrashLog',
    ],
  },
};
