# AIComp Roadmap — Phases 21–30

**Status:** Forward-looking roadmap; planned scope is not a claim that these capabilities are implemented.
**Repository:** `denzumaru9/AIComp`

This document records the planned assistant capabilities for the Central Executive Assistant (CEA/Jarvis) and their dependencies. Implementation remains gated by the numbered phase sequence, CI, independent security review, and explicit approval for sensitive actions.

| Phase | Canonical name | Planned scope |
|---|---|---|
| 21 | Central Executive Assistant | Unified task intake, delegation, status reporting, and user-facing assistant workflow. |
| 22 | Multi-Agent Collaboration | Coordinated specialist planning, handoffs, shared task state, and conflict handling. |
| 23 | Persistent Memory System | Creator-controlled durable memory, provenance, retention, correction, and deletion workflows. |
| 24 | AI Provider Infrastructure | Provider-neutral model adapters, routing, health checks, and bounded fallback behavior. |
| 25 | Free & Low-Cost Runtime | Cost-aware model selection, local/mock fallbacks, usage limits, and transparent capability reporting. |
| 26 | Advanced Security Hardening | Least-privilege permissions, authenticated sessions, secret isolation, audit trails, emergency stop, and production boundary review. |
| 27 | Tool & Skill Ecosystem — including authorized device control | Registry and permissioned adapters for tools, apps, and compatible devices. Device control is limited to explicitly connected devices and user-granted capabilities; sensitive operations require confirmation, are logged, and can be stopped/revoked. |
| 28 | Voice Intelligence — listening and natural speaking | **Listening:** user-initiated microphone capture, speech-to-text, Indonesian command understanding, visible recording/listening state, and immediate stop. **Speaking:** natural-sounding, expressive text-to-speech with conversational rhythm, clear Indonesian pronunciation, appropriate pauses and intonation, and adjustable speaking style. Users can select a **female or male voice** (and choose among available voice options), preview voices before selecting, and adjust speaking speed and volume where supported. Preferences are saved per Creator; text fallback and playback controls remain available. |
| 29 | Advanced Creator Interface | Unified text/voice controls, device/tool connection management, voice selection and preview settings, permission prompts, activity history, and accessible status indicators. |
| 30 | Proactive Intelligence & Production Readiness | User-configured reminders and proactive suggestions, operational monitoring, recovery controls, privacy/security verification, and production acceptance gates. |

## Three explicit Jarvis capabilities

1. **Hear the user:** microphone input and speech recognition, enabled only after the user starts a listening session and grants microphone permission.
2. **Speak naturally:** speech synthesis for answers, summaries, and notifications. The voice should sound conversational rather than robotic, with natural pacing, pauses, intonation, and clear Indonesian pronunciation. Users can switch between female and male voice options, preview the available voices, and tune supported speech settings such as speed and volume. The selected preference is saved and can be changed at any time.
3. **Control authorized devices:** actions through explicitly connected Android, computer, smart-home, or app integrations where supported. Access is scoped per device and action; no hidden surveillance, unrestricted OS access, or silent high-impact actions.

## Voice experience acceptance criteria

- Provide selectable female and male voice options. The exact catalog depends on the configured speech provider; do not promise a voice that the provider does not offer.
- Include a short voice preview before applying a selection, plus a clear way to switch voice at any time.
- Save voice preference per Creator and restore it on the next session. Provide a sensible text-only fallback if speech synthesis is unavailable.
- Prioritize natural prosody, intelligibility, pronunciation of Indonesian words and names, and responsive playback over merely increasing voice volume or pitch.
- Expose supported controls such as speaking rate and volume; do not imply pitch/gender controls exist if the selected provider does not support them.
- Allow the user to stop playback or mute speech immediately. Do not autoplay speech unexpectedly in contexts where the user has not enabled it.

## Required safety and acceptance gates

- Phases 26–27 must provide least-privilege authorization, explicit connection consent, per-action permissions, revocation, audit events, and an emergency stop before device-control adapters can be enabled.
- Destructive, financial, privacy-sensitive, external communication, purchase, or security-setting changes require a clear action summary and explicit confirmation immediately before execution.
- Voice input is opt-in and visibly indicated. The user can stop microphone capture at any time; audio is not retained by default unless a separately disclosed, user-approved feature requires it.
- Voice output can be muted or stopped at any time. Text remains available when speech services are unavailable.
- Device integrations must use supported APIs and documented permissions. No bypassing platform security, lock screens, consent prompts, or access controls.
- Every action must be attributable to the authenticated Creator and recorded in an auditable event trail. Provider/device failures must fail closed.
- CI passing is not independent security approval or production readiness. No production activation until the relevant tests, independent security review, privacy review, and operational checks pass.

## Dependency and delivery order

The planned dependency is **26 → 27 → 28/29 → 30** for secure tool/device and voice experiences, while Phases 21–25 provide the assistant, collaboration, memory, provider, and runtime foundations. Voice input/output may be prototyped earlier, but production enablement must use the hardened authentication, secret-handling, consent, and audit boundaries from Phase 26.

This roadmap does not authorize enabling microphone capture, connecting devices, executing actions, merging pull requests, or deploying to production. Each capability must be implemented and verified in its own reviewed delivery slice.
