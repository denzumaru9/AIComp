import type { CapacitorConfig } from '@capacitor/cli';

const appUrl = process.env.AICOMP_APP_URL;

if (!appUrl) {
  throw new Error('AICOMP_APP_URL is required. Set it to the trusted HTTPS dashboard origin.');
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
  throw new Error('AICOMP_APP_URL must be a trusted production HTTPS URL, not a local or Codespaces URL.');
}

const config: CapacitorConfig = {
  appId: 'com.aicomp.mobile',
  appName: 'AIComp',
  webDir: 'out',
  server: {
    url: parsedUrl.origin,
    cleartext: false,
  },
};

export default config;
