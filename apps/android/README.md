# AIComp Android

Native Android interface preview for AIComp. It includes a chat layout,
specialist selector, preview connection state, and a roster of all 21 agents.
This stage does not connect to the orchestrator or display live server data.

The eventual app is an online client, not an offline standalone product.
Chat and live agent status will require a running, reachable AIComp
orchestrator when server integration is added.

## Build a debug APK

Install JDK 17, Android SDK platform 35/build-tools 35.0.0, and Gradle 8.9, then
run:

```bash
gradle assembleDebug
```

The APK is written to
`app/build/outputs/apk/debug/app-debug.apk`. GitHub Actions also builds this APK
when Android files change or when the **Android APK** workflow is run manually;
download it from the workflow run's artifacts.

The app allows HTTP URLs for development and private-network servers. Prefer
HTTPS for any server reachable outside a trusted local network.
