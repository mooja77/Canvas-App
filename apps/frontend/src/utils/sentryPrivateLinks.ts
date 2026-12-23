// Some addresses open a page for anyone who holds them, so the private part is
// taken out of every error and trace, with sign-in values and emails.
const PRIVATE_LINK =
  /((?:\/(?:shared|clone|confirm|unsubscribe))+\/)(?!(?:shared|clone|confirm|unsubscribe)\/|[:[])[^/?#\s"'<>]+/gi;
const SECRET_PARAM = /([?&#](?:token|code|state|key|session|session_id|id_token|phone)=)[^&#\s"'<>]+/gi;
// A signed token in three parts, whatever its name.
const SIGNED_TOKEN = /\beyJ[\w-]{1,500}(?:\.[\w-]*){1,2}/g;
// A long random value after any name.
const LONG_VALUE = /(=|%3D)([\w-]{20,})(?=[%&#.,;:)\s"'<>]|$)/gi;
// Words joined by hyphens, UUIDs, numbers and database ids.
const ORDINARY_SEGMENT = /^(?:[a-z0-9]+(?:-[a-z0-9]+)+|c[a-z0-9]{24}|[0-9a-f]{24}|[A-Za-z_-]+|\d+)$/;
// Email addresses, also percent-encoded once or twice as in ?email=name%40shop.com.
const EMAIL =
  /((?:%(?:25)?(?:20|22|26|2F|3A|3D|3F|40))?)(?:[\p{L}\p{N}_.+'-]|%(?:25)?(?!25|20|22|26|2F|3A|3D|3F|40)[0-9A-F]{2}){1,64}(?:@|%(?:25)?40)(?:[\p{L}\p{N}-]{1,63}(?:\.|%(?:25)?2E)){1,8}\p{L}{2,24}/giu;
// How Sentry writes down a clicked element: button.primary[aria-label="Remove coder Mary"].
const ELEMENT_LABEL = /\[(?:aria-label|name|title|alt)="/;
const MAX_DEPTH = 12;

/**
 * Labels hold people's names, file names and quotes from transcripts. A label can hold any
 * character, so everything from the first label to the end of the last one goes.
 */
function hideLabels(text: string): string {
  const start = text.search(ELEMENT_LABEL);
  if (start < 0) return text;
  const end = text.lastIndexOf('"]');
  return `${text.slice(0, start)}[label]${end > start ? text.slice(end + 2) : ''}`;
}

function cleanText(text: string): string {
  return hideLabels(text)
    .replace(SECRET_PARAM, '$1[Filtered]')
    .replace(SIGNED_TOKEN, '[Filtered]')
    .replace(EMAIL, '$1[email]')
    .replace(PRIVATE_LINK, '$1[Filtered]')
    .replace(LONG_VALUE, (match, equals: string, value: string) =>
      ORDINARY_SEGMENT.test(value) ? match : `${equals}[Filtered]`,
    );
}

function clean(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return cleanText(value);
  if (value === null || typeof value !== 'object' || depth > MAX_DEPTH) return value;
  if (Array.isArray(value)) return value.map((item) => clean(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [
      name,
      // The SDK's own working data and our code locations.
      name === 'sdkProcessingMetadata' || name === 'stacktrace' ? item : clean(item, depth + 1),
    ]),
  );
}

/** For beforeSend, beforeSendTransaction and beforeSendSpan in the browser. Returns a copy. */
export function hidePrivateLinks<T extends object>(event: T): T {
  return clean(event, 0) as T;
}
