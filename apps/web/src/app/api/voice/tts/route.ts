import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'TTS not configured' }, { status: 503 });
  }

  const contentLength = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > 64 * 1024) {
    return NextResponse.json({ error: 'Request body is too large' }, { status: 413 });
  }

  let payload: { text?: unknown; voiceId?: unknown };
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const text = typeof payload.text === 'string' ? payload.text.trim() : '';
  const voiceId = typeof payload.voiceId === 'string'
    ? payload.voiceId.trim()
    : process.env.ELEVENLABS_VOICE_ID ?? '';
  if (!text || !voiceId) {
    return NextResponse.json({ error: 'Missing text or voiceId' }, { status: 400 });
  }
  if (text.length > 5000 || !/^[a-zA-Z0-9_-]{1,100}$/.test(voiceId)) {
    return NextResponse.json({ error: 'Text or voiceId is invalid or too long' }, { status: 400 });
  }

  let resp: Response;
  try {
    resp = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream`, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_flash_v2_5',
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      }),
    });
  } catch {
    return NextResponse.json({ error: 'TTS provider is unavailable' }, { status: 502 });
  }

  if (!resp.ok) {
    return NextResponse.json({ error: 'TTS request failed' }, { status: 502 });
  }

  return new NextResponse(resp.body, {
    headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
  });
}
