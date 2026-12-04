import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cz.utb.fai.ap5pm.counterapp',
  appName: 'Shroom Clicker',
  webDir: 'www',
  plugins: {
    SystemBars: {
      style: 'DARK',
    },
  },
};

export default config;
