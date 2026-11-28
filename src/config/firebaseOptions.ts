/**
 * Port of lib/firebase_options.dart.
 *
 * With @react-native-firebase the native config comes from
 * android/app/google-services.json and ios/MeonKYC/GoogleService-Info.plist
 * These values are kept for reference and for the Google Sign-In web client id.
 *
 * Firebase project: kycsuperadmin
 */
export const DefaultFirebaseOptions = {
  /** Web OAuth client ID from `google-services.json` (`client_type: 3`). */
  googleOAuthWebClientId:
    '874814033400-vm0qhnrsq2hrfgh7luacclmi7po5tofb.apps.googleusercontent.com',

  android: {
    apiKey: 'AIzaSyCmZuIneRnIpOtGB-9b9mk8MKPQwqMXq3M',
    appId: '1:874814033400:android:9c7789df6cec4b8913da0d',
    messagingSenderId: '874814033400',
    projectId: 'kycsuperadmin',
    storageBucket: 'kycsuperadmin.firebasestorage.app',
  },

  ios: {
    apiKey: 'AIzaSyAs6P84yoRWsmX4UNRNN3-TLq1yBQrP-q8',
    appId: '1:874814033400:ios:a6acc9dee2ac9f6813da0d',
    messagingSenderId: '874814033400',
    projectId: 'kycsuperadmin',
    storageBucket: 'kycsuperadmin.firebasestorage.app',
    iosClientId:
      '874814033400-h6k4tsc2hsbgg4gtk8b2p0bl36lvra49.apps.googleusercontent.com',
    iosBundleId: 'com.meon.kyc',
  },
};
