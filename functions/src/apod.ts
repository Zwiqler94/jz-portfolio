import { Parser } from 'htmlparser2';
import type { RequestHandler } from 'express';
import { defineSecret } from 'firebase-functions/params';

// Bind only at the Function boundary, outside the client-facing secret list.
export const nasaKey = defineSecret('NASA_APOD_API_KEY');

function nasaUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.protocol === 'https:' && url.hostname.endsWith('.nasa.gov')) {
    return url.href;
  }
  return undefined;
}

// NASA supplies inline article markup. The widget displays plain text.
function articleText(value: string): string {
  let text = '';
  const parser = new Parser({
    ontext(chunk) {
      text += chunk;
    },
    onclosetag(name) {
      if (name === 'p' || name === 'br') text += ' ';
    },
  });
  parser.end(value);
  return text.replace(/\s+/g, ' ').trim();
}

async function latestApod() {
  const key = nasaKey.value();
  if (!key) throw new Error('APOD is not configured');
  const url = new URL('https://science.nasa.gov/wp-json/wp/v2/apod-basic/');
  url.searchParams.set('per_page', '1');
  url.searchParams.set('api_key', key);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('APOD request failed');

  const data: unknown = await response.json();
  const item: Record<string, unknown> | undefined = Array.isArray(data)
    ? data[0]
    : undefined;
  const article = nasaUrl(item?.url);
  if (
    !article ||
    !item ||
    typeof item.title !== 'string' ||
    !item.title.trim()
  ) {
    throw new Error('Invalid APOD response');
  }
  const entry = {
    title: articleText(item.title),
    explanation:
      typeof item.explanation === 'string' ? articleText(item.explanation) : '',
    url: article,
    hdurl: item.media_type === 'image' ? nasaUrl(item.hdurl) : undefined,
    alt: typeof item.alt === 'string' ? articleText(item.alt) : undefined,
  };
  if (JSON.stringify(entry).includes(key))
    throw new Error('Invalid APOD content');
  return entry;
}

// Share concurrent requests on this instance, but never cache a failed lookup.
let pending: ReturnType<typeof latestApod> | undefined;
let expires = 0;

export const getApod: RequestHandler = async (_req, res) => {
  if (!pending || Date.now() >= expires) {
    expires = Date.now() + 5 * 60_000;
    pending = latestApod();
  }
  try {
    res.json(await pending);
  } catch {
    pending = undefined;
    // Fetch errors can include the upstream URL and its API key.
    res.status(502).json({ error: 'APOD unavailable' });
  }
};
