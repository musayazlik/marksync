/**
 * The pure half of `read_page` (no Node APIs, so the extension's tests can
 * import it): which addresses may be fetched, and what an AI assistant is
 * shown of a page.
 */

/**
 * False for addresses on this computer, the local network or reserved ranges:
 * `read_page` never connects to them, whatever name resolved to them.
 */
export function isPublicIp(address: string): boolean {
  let ip = address.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zone = ip.indexOf('%');
  if (zone >= 0) ip = ip.slice(0, zone);
  // IPv4-mapped IPv6 ("::ffff:10.0.0.1") is judged as the IPv4 address.
  const mapped = /^(?:0{0,4}:){0,5}:?ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped) ip = mapped[1]!;

  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b, c] = [Number(v4[1]), Number(v4[2]), Number(v4[3])];
    if ([a, b, c, Number(v4[4])].some((n) => n > 255)) return false;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
    if (a === 169 && b === 254) return false; // link-local, cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
    if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
    if (a === 198 && b === 51 && c === 100) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    if (a >= 224) return false; // multicast, reserved, broadcast
    return true;
  }

  if (!ip.includes(':') || !/^[0-9a-f:.]+$/.test(ip)) return false;
  if (ip === '::' || ip === '::1') return false;
  const first = parseInt(ip.split(':')[0] || '0', 16);
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return false; // multicast
  if (ip.startsWith('2001:db8:') || ip.startsWith('2001:0db8:')) return false; // documentation
  if (ip.startsWith('64:ff9b:')) return false; // NAT64: can reach private IPv4
  if (ip.startsWith('::')) return false; // other embedded or reserved forms
  return true;
}

export interface PageText {
  title?: string;
  description?: string;
  siteName?: string;
  language?: string;
  headings?: string[];
  /** The visible text, shortened. */
  text?: string;
}

export const MAX_PAGE_TEXT = 4000;
const MAX_FIELD = 300;
const MAX_HEADINGS = 8;

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return NAMED[code.toLowerCase()] ?? whole;
  });
}

const squash = (s: string, max: number) =>
  decodeEntities(s)
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
}

/** Title, description, headings and visible text of an HTML page. */
export function extractPage(html: string): PageText {
  const out: PageText = {};
  const doc = html.slice(0, 3_000_000);
  const lang = /<html\b[^>]*>/i.exec(doc)?.[0];
  const language = lang && attr(lang, 'lang');
  if (language) out.language = squash(language, 20);

  const meta: Record<string, string> = {};
  for (const m of doc.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attr(m[0], 'property') ?? attr(m[0], 'name'))?.toLowerCase();
    const content = attr(m[0], 'content');
    if (key && content && !(key in meta)) meta[key] = content;
  }
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(doc)?.[1] ?? meta['og:title'];
  if (title && squash(title, MAX_FIELD)) out.title = squash(title, MAX_FIELD);
  const description = meta.description ?? meta['og:description'] ?? meta['twitter:description'];
  if (description && squash(description, MAX_FIELD * 2)) out.description = squash(description, MAX_FIELD * 2);
  if (meta['og:site_name']) out.siteName = squash(meta['og:site_name'], 80);

  const body = doc
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|head|iframe|object)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const headings: string[] = [];
  for (const m of body.matchAll(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]\s*>/gi)) {
    const h = squash(m[1]!.replace(/<[^>]*>/g, ' '), 150);
    if (h && !headings.includes(h)) headings.push(h);
    if (headings.length >= MAX_HEADINGS) break;
  }
  if (headings.length) out.headings = headings;
  const text = squash(
    body.replace(/<\/?(p|div|br|li|tr|h[1-6]|section|article|header|footer|main|nav|ul|ol|table|blockquote)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' '),
    MAX_PAGE_TEXT,
  );
  if (text) out.text = text;
  return out;
}

/** The charset of a response: the Content-Type header, else a <meta charset> near the top. */
export function pageCharset(contentType: string | undefined, head: string): string {
  const fromHeader = /charset\s*=\s*"?([\w-]+)/i.exec(contentType ?? '')?.[1];
  const fromMeta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  return (fromHeader ?? fromMeta ?? 'utf-8').toLowerCase();
}
