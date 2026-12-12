# AIComp Android APK (online dashboard wrapper)

This workflow prepares a **debug APK** using Capacitor. It loads the AIComp dashboard from the deployed HTTPS website; it is not an offline-capable standalone app and does not bundle the Next.js application.

## Build prerequisites

1. Complete and review the free-hosting prototype.
2. Deploy the dashboard only after CI, Docker runtime, authentication, and security checks pass.
3. In GitHub repository Settings → Secrets and variables → Actions → Variables, add:
   - Name: `AICOMP_APP_URL`
   - Value: the deployed dashboard HTTPS origin, for example `https://your-service.onrender.com` (use the actual URL assigned by Render).
4. Open Actions → Android APK → Run workflow on the `mobile/android-apk-on-free-hosting` branch.
5. Download the `aicomp-android-debug` artifact from the completed workflow run.

Do not use localhost, Codespaces, or a URL containing credentials. Never put passwords or API keys in this variable.

## Current limitations

- Requires an internet connection and an available hosting service.
- If Render Free sleeps, the first app launch can be delayed while the service wakes.
- This debug APK is not signed for Play Store distribution.
- It has not been tested on a physical Android device yet.
- No APK can be built with the real dashboard URL until the hosting deployment exists.
- No account, service, paid resource, or deployment is created by this repository change.

## Future native-app work

A standalone offline-capable app requires a deliberate Next.js static/mobile frontend build, native storage/session design, and API-origin/CORS review. Do not claim offline support for this wrapper.
