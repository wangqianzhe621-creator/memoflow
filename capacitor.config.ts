import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.memoflow.vocab',
  appName: 'Gemi words',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
