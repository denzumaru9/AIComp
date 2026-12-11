import { NextRequest, NextResponse } from 'next/server';

/**
 * Server-side proxy for Deepgram STT.
 * Browser sends audio chunks via POST, we forward to Deepgram with proper auth headers.
 * Returns transcript JSON.
 */
export async function POST(req: NextRequest) {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'STT not configured' }, { status: 500 });
  }

  const contentType = req.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('audio/')) {
    return NextResponse.json({ error: 'Expected an audio upload' }, { status: 415 });
  }

  const contentLength = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > 10 * 1024 * 1024) {
    return NextResponse.json({ error: 'Audio upload exceeds 10 MB' }, { status: 413 });
  }

  const audioData = await req.arrayBuffer();
  if (audioData.byteLength > 10 * 1024 * 1024) {
    return NextResponse.json({ error: 'Audio upload exceeds 10 MB' }, { status: 413 });
  }
  if (!audioData.byteLength) {
    return NextResponse.json({ error: 'No audio data' }, { status: 400 });
  }

  const params = new URLSearchParams({
    model: 'nova-2',
    punctuate: 'true',
    utterances: 'true',
    smart_format: 'true',
  });

  let resp: Response;
  try {
    resp = await fetch(
      `https://api.deepgram.com/v1/listen?${params.toString()}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Token ${apiKey}`,
          'Content-Type': contentType,
        },
        body: audioData,
      },
    );
  } catch {
    return NextResponse.json({ error: 'STT provider is unavailable' }, { status: 502 });
  }

  if (!resp.ok) {
    return NextResponse.json(
      { error: 'STT request failed' },
      { status: resp.status >= 400 && resp.status < 600 ? resp.status : 502 },
    );
  }

  const result = await resp.json();
  const transcript =
    result.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '';

  return NextResponse.json({ transcript });
}
