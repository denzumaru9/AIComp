import type { CapacitorConfig } from '@capacitor/cli';

const appUrl = process.env.AICOMP_APP_URL;

if (!appUrl) {
  throw new Error('AICOMP_APP_URL is required. Set it to the trusted HTTPS AIComp dashboard origin.');
}

const parsedUrl = new URL(appUrl);
if (
  parsedUrl.protocol !== 'https:' ||
  parsedUrl.username ||
  parsedUrl.password ||
  parsedUrl.hostname === 'localhost' ||
  parsedUrl.hostname === '127.0.0.1' ||
  parsedUrl.hostname.endsWith('.app.github.dev')
) {
  throw new Error('AICOMP_APP_URL must be a trusted HTTPS dashboard URL, not a local or Codespaces URL.');
}

const config: CapacitorConfig = {
  appId: 'com.aicomp.mobile',
  appName: 'AIComp',
  webDir: 'out',
  server: {
    // This is an online dashboard wrapper: the UI is loaded from the deployed
    // HTTPS site. API and Socket.IO calls therefore use the same origin.
    url: parsedUrl.origin,
    cleartext: false,
  },
};

export default config;
