/** Public, non-secret voice settings. API keys stay on the server. */
const voiceId = process.env.NEXT_PUBLIC_ELEVENLABS_VOICE_ID ?? '';

export const voiceConfig = {
  sampleRate: Number(process.env.NEXT_PUBLIC_VOICE_SAMPLE_RATE ?? '16000'),
  silenceMs: Number(process.env.NEXT_PUBLIC_VOICE_VAD_SILENCE_MS ?? '800'),
  ttsVoiceId: voiceId,
  enabled: process.env.NEXT_PUBLIC_VOICE_ENABLED === 'true',
  ttsEnabled: process.env.NEXT_PUBLIC_VOICE_TTS_ENABLED === 'true' && Boolean(voiceId),
};
