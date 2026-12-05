import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.memoflow.vocab',
  appName: '墨流背词',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
