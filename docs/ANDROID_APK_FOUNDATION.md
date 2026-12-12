# AIComp Android APK Foundation

## Goal

Build a lightweight Android shell for the existing Next.js dashboard without requiring a local computer. GitHub Actions produces an unsigned debug APK artifact. The wrapper loads the dashboard from a trusted HTTPS deployment; it does not expose the Orchestrator or database directly.

## Current implementation slice

- Capacitor 7 configuration lives in `apps/web/capacitor.config.ts`.
- The Android project is generated in CI, avoiding a large generated Android source tree in the repository.
- `.github/workflows/android-apk.yml` is manually triggered and uploads a debug APK artifact.
- The build requires the repository Actions variable `AICOMP_APP_URL`.
- The URL must use HTTPS and cannot be localhost or a GitHub Codespaces forwarded URL.
- The Capacitor dependencies are installed temporarily by the workflow; this first slice does not modify the workspace dependency graph or lockfile.

## Required before the first build

1. Choose and deploy the dashboard to a stable HTTPS domain.
2. Put that exact dashboard URL in repository Settings → Secrets and variables → Actions → Variables as `AICOMP_APP_URL`.
3. Ensure the deployment uses the production Security Gateway for authentication, authorization, rate limiting, and trusted proxy handling.
4. Keep the Orchestrator and database on private networks. Do not point the APK at a public Orchestrator port or a Codespaces URL.
5. Review the web app's session handling, CSP, allowed navigation, and mobile layout before distributing the APK.

## Build

After the HTTPS deployment and gateway checks are ready, open Actions → Android APK → Run workflow. Download the `aicomp-android-debug` artifact from the completed run. It is a debug APK for controlled testing, not a signed Play Store release.

## Explicitly out of scope

- No production deployment, domain purchase, DNS changes, signing keys, Play Store publication, or public APK distribution.
- No direct mobile access to database or Orchestrator.
- No privileged native plugins or background device access.
- No production readiness claim from a successful APK build alone.

## Next engineering steps

1. Validate mobile viewport and authentication/session behavior on the deployed dashboard.
2. Add an app icon, splash screen, and safe back-navigation behavior.
3. Add signed release builds only after a protected signing-key workflow and explicit Creator approval.
4. Add automated mobile smoke tests and document rollback/version policy.
