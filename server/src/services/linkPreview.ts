import dns from 'dns';
import net from 'net';

export interface LinkPreviewData {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
}

const URL_REGEX = /https?:\/\/[^\s<>"')]+/i;

export function extractFirstUrl(text: string): string | null {
  if (!text) return null;
  const match = text.match(URL_REGEX);
  if (!match) return null;
  // Strip trailing punctuation like .,!?
  return match[0].replace(/[.,!?;:]+$/, '');
}

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
    }
    return false;
  }
  return true;
}

export async function isSafePublicUrl(rawUrl: string): Promise<URL | null> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return null;
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost')
    ) {
      return null;
    }
    if (net.isIP(host)) {
      if (isPrivateOrReservedIp(host)) return null;
      return parsed;
    }
    const records = await dns.promises.lookup(host, { all: true });
    if (!records || records.length === 0) return null;
    for (const r of records) {
      if (isPrivateOrReservedIp(r.address)) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMeta(html: string, keys: string[]): string {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re1 = new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
      'i'
    );
    const m1 = html.match(re1);
    if (m1 && m1[1]) return decodeHtmlEntities(m1[1]);

    const re2 = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
      'i'
    );
    const m2 = html.match(re2);
    if (m2 && m2[1]) return decodeHtmlEntities(m2[1]);
  }
  return '';
}

export async function fetchLinkPreview(rawUrl: string): Promise<LinkPreviewData | null> {
  const safeUrl = await isSafePublicUrl(rawUrl);
  if (!safeUrl) return null;

  try {
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(3500),
      headers: {
        'User-Agent': 'PeloroBot/1.0 (+https://peloro.app)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
      },
    });

    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('text/html')) return null;

    // Verify final redirected URL is also safe
    if (res.url && res.url !== safeUrl.toString()) {
      const finalSafe = await isSafePublicUrl(res.url);
      if (!finalSafe) return null;
    }

    // Read at most 150 KB to stay fast and memory-safe
    const reader = res.body?.getReader();
    let html = '';
    if (reader) {
      const decoder = new TextDecoder('utf-8', { fatal: false });
      let received = 0;
      const MAX_BYTES = 150 * 1024;
      while (received < MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          html += decoder.decode(value, { stream: true });
          if (html.includes('</head>')) break;
        }
      }
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
    } else {
      html = (await res.text()).slice(0, 150 * 1024);
    }

    let title = extractMeta(html, ['og:title', 'twitter:title']);
    if (!title) {
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (titleMatch && titleMatch[1]) {
        title = decodeHtmlEntities(titleMatch[1]);
      }
    }

    const description = extractMeta(html, ['og:description', 'twitter:description', 'description']);
    const siteName = extractMeta(html, ['og:site_name']) || safeUrl.hostname.replace(/^www\./, '');
    let image = extractMeta(html, ['og:image', 'twitter:image']);

    if (image) {
      try {
        const imgUrl = new URL(image, safeUrl.toString());
        if (imgUrl.protocol === 'http:' || imgUrl.protocol === 'https:') {
          image = imgUrl.toString();
        } else {
          image = '';
        }
      } catch {
        image = '';
      }
    }

    if (!title && !description) return null;

    return {
      url: safeUrl.toString(),
      title: title.slice(0, 180),
      description: description.slice(0, 320),
      image: image.slice(0, 500),
      siteName: siteName.slice(0, 80),
    };
  } catch {
    return null;
  }
}
