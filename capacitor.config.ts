import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mercado.controlverduras',
  appName: 'Control Verduras',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
};

export default config;
