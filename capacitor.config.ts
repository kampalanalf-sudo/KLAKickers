import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.klakickers.app',
  appName: 'KLAKickers',
  webDir: 'dist',
  // No third-party picker icons: the app is built strictly from runtime primitives.
  plugins: {
    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: true,
      backgroundColor: '#0a0d1e',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0a0d1e',
    },
  },
};

export default config;
