/**
 * Takes sign-in tokens, keys, cookies, email addresses and request bodies out of everything sent to Sentry.
 *
 * The SDK attaches the whole incoming request (headers, cookies, query string and body) to error
 * events and traces, and puts database and Redis commands, values included, on traces.
 * `sendDefaultPii: false` does not stop it. The route, status, release, timings and stack trace are
 * left as they are, so a fault can still be traced.
 */

const FILTERED = '[Filtered]';
const MAX_DEPTH = 12;

type Fields = Record<string, unknown>;

// The SDK's working data (dropped before sending) and the parts that only describe our own code.
const LEAVE_ALONE = new Set(['sdkProcessingMetadata', 'sdk', 'release', 'stacktrace', 'debug_meta']);

const SECRET_WORD =
  'authorization|cookie|token|secret|passw(?:or)?d|hmac|signature|jwt|csrf|credential|session[-_]?id|saml|api[-_]?key|private[-_]?key';

// Header and field names, in any letter case: `x-admin-key`, `accessToken`, `x_api_key`.
const SECRET_NAME = new RegExp(`${SECRET_WORD}|[-_]key$`, 'i');
const SECRET_PARAM_NAME = new RegExp(
  `${SECRET_WORD}|session|invit(?:e|ation)|[-_]key$|^(?:key|code|state|sig|phone)$`,
  'i',
);

// These find a name and the start of its value. The name is checked after, because looking for the
// secret words inside the pattern itself takes minutes on some long texts.

// name=value in a URL, a query string or free text, including inside a percent-encoded URL.
const PARAM = /(?:^|[?&;#,({\s"']|%3F|%26)([\w.[\]-]{1,100})(=|%3D)/gi;
const PARAM_END = /[&#\s"'<>]|$/g;
const ENCODED_PARAM_END = /[&#\s"'<>]|%26|%23|$/gi;
// "name":"value" in JSON text, then the same inside JSON that was itself put in a string.
const JSON_FIELD = /(")([\w.-]{1,100})"\s{0,9}:\s{0,9}"/g;
const NESTED_JSON_FIELD = /(\\{1,63}")([\w.-]{1,100})\1\s{0,9}:\s{0,9}\1/g;
// name:value, as in a cache key. The value needs a digit, so `TokenExpiredError: jwt expired` stays.
const LABELLED = /(^|[^\w-])([\w-]{1,100})(:\s{0,3})([^\s,;"'}]{16,})/g;

const AUTH_SCHEME = /\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi;
const JWT = /\beyJ[\w.-]{17,}/g;
const ISSUED_KEY = /\b(?:shp(?:at|ca|pa|ss|ua)_|sk_(?:live|test)_|whsec_)[\w-]{16,}/g;
const URL_PASSWORD = /(:\/\/)[^/\s:@]{0,200}:[^/\s@]{1,500}@/g;

// Email addresses, also percent-encoded once or twice as in ?email=name%40shop.com.
const EMAIL =
  /((?:%(?:25)?(?:20|22|26|2F|3A|3D|3F|40))?)(?:[\p{L}\p{N}_.+'-]|%(?:25)?(?!25|20|22|26|2F|3A|3D|3F|40)[0-9A-F]{2}){1,64}(?:@|%(?:25)?40)(?:[\p{L}\p{N}-]{1,63}(?:\.|%(?:25)?2E)){1,8}\p{L}{2,24}/giu;

// Slack, Discord, Zapier and Teams webhook addresses. Anyone holding one can post to it.
const WEBHOOK_ADDRESS = /(\/(?:services\/T\w+\/B\w+|api\/webhooks\/\d+|hooks\/catch\/\d+|webhookb2)\/)[^\s"'<>?#]+/gi;

// Links in this app where the part after the word opens a private page.
const PRIVATE_LINK =
  /((?:\/(?:unsubscribe|confirm|clone|shared))+\/)(?!(?:unsubscribe|confirm|clone|shared)\/|[:[])[^/?#\s"'<>]+/gi;
// A long random path segment, as in sign-in, share and opt-out links.
const LONG_SEGMENT = /\/([\w-]{20,})(?=[/?#.,;:)\s"'<>]|$)/g;
// The same after a name we do not know, as in ?account=<random> or ?t=<signature>.
const LONG_VALUE = /(=|%3D)([\w-]{20,})(?=[%&#.,;:)\s"'<>]|$)/gi;
// Words joined by hyphens, UUIDs, numbers and database ids.
const ORDINARY_SEGMENT = /^(?:[a-z0-9]+(?:-[a-z0-9]+)+|c[a-z0-9]{24}|[0-9a-f]{24}|[A-Za-z_-]+|\d+)$/;

/** Replaces the value after each name that `isSecret` picks out. `endOf` finds where the value stops. */
function filterValues(
  text: string,
  names: RegExp,
  isSecret: (match: RegExpExecArray) => boolean,
  endOf: (match: RegExpExecArray, from: number) => number,
): string {
  const finder = new RegExp(names);
  let out = '';
  let done = 0;
  for (let match = finder.exec(text); match; match = finder.exec(text)) {
    if (!isSecret(match)) continue;
    const from = finder.lastIndex;
    const end = endOf(match, from);
    out += text.slice(done, from) + (end > from ? FILTERED : '');
    done = end;
    finder.lastIndex = end;
  }
  return out + text.slice(done);
}

function endOfParam(match: RegExpExecArray, from: number): number {
  const end = new RegExp(match[2] === '=' ? PARAM_END : ENCODED_PARAM_END);
  end.lastIndex = from;
  return end.exec(match.input)?.index ?? match.input.length;
}

/** The closing quote is written like the opening one. One with more backslashes is part of the value. */
function endOfJsonText(match: RegExpExecArray, from: number): number {
  const { input } = match;
  let end = input.indexOf(match[1], from);
  while (end > from) {
    let slashes = 0;
    while (end - slashes > from && input[end - slashes - 1] === '\\') slashes += 1;
    // Inside a plain JSON value, an even number of backslashes before the quote does close it.
    if (match[1] === '"' ? slashes % 2 === 0 : slashes === 0) break;
    end = input.indexOf(match[1], end + 1);
  }
  return end < 0 ? input.length : end;
}

function scrubText(text: string): string {
  const isSecretField = (match: RegExpExecArray) => SECRET_NAME.test(match[2]);
  const params = filterValues(text, PARAM, (match) => SECRET_PARAM_NAME.test(match[1]), endOfParam);
  const json = filterValues(params, JSON_FIELD, isSecretField, endOfJsonText);
  return filterValues(json, NESTED_JSON_FIELD, isSecretField, endOfJsonText)
    .replace(AUTH_SCHEME, `$1 ${FILTERED}`)
    .replace(LABELLED, (match, before: string, name: string, colon: string, value: string) =>
      SECRET_PARAM_NAME.test(name) && /\d/.test(value) ? `${before}${name}${colon}${FILTERED}` : match,
    )
    .replace(JWT, FILTERED)
    .replace(ISSUED_KEY, FILTERED)
    .replace(URL_PASSWORD, `$1${FILTERED}@`)
    .replace(EMAIL, '$1[email]')
    .replace(WEBHOOK_ADDRESS, `$1${FILTERED}`)
    .replace(PRIVATE_LINK, `$1${FILTERED}`)
    .replace(LONG_SEGMENT, (match, segment: string) => (ORDINARY_SEGMENT.test(segment) ? match : `/${FILTERED}`))
    .replace(LONG_VALUE, (match, equals: string, value: string) =>
      ORDINARY_SEGMENT.test(value) ? match : `${equals}${FILTERED}`,
    );
}

const isFields = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > MAX_DEPTH) return FILTERED;
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));

  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;

  const out: Fields = {};
  for (const [name, item] of Object.entries(value)) {
    if (LEAVE_ALONE.has(name)) out[name] = item;
    // A logged Redis error carries its command's arguments.
    else if (name === 'args' && Array.isArray(item)) out[name] = FILTERED;
    else if (SECRET_NAME.test(name) && item && (typeof item === 'string' || typeof item === 'object'))
      out[name] = FILTERED;
    else out[name] = scrubValue(item, depth + 1);
  }
  return out;
}

function scrubRequest(request: Fields): unknown {
  const rest = { ...request };
  // Bodies hold passwords and customers' details, so none are sent.
  delete rest.data;
  delete rest.cookies;
  if (isFields(rest.headers)) {
    rest.headers = Object.fromEntries(Object.entries(rest.headers).filter(([name]) => !SECRET_NAME.test(name)));
  }
  return scrubValue(rest);
}

// The only text attributes a span keeps. Headers, cache keys, query values, AI prompts and anything
// a later SDK adds are left out. Numbers and yes/no values always stay.
const SPAN_TEXT =
  /^(?:sentry\.|otel\.|code\.|express\.|nestjs\.|next\.|middleware|route$|http\.(?:url|target|route|method|request\.method|scheme|flavor|status|response\.status)|url(?:$|\.(?:full|path|scheme|template))|server\.|net\.|network\.|db\.(?:system|name|namespace|operation|collection|mongodb\.collection|sql\.table|statement$|query\.text$)|prisma\.|messaging\.(?:system|destination|operation)|rpc\.|graphql\.operation\.|gen_ai\.(?:system|provider|operation|request\.model|response\.model)|faas\.|error\.type|ui\.|browser\.|user_agent\.)/;

const SQL =
  /^\s*(?:select|insert|update|delete|with|begin|commit|rollback|create|alter|drop|truncate|lock|explain|merge)\b/i;

/** The command or table stays. Every key and value goes. */
function databaseText(text: string, about: string): string {
  if (/redis|valkey|memcache/i.test(about) || !SQL.test(text))
    return /^\s*[\w.:-]{1,60}/.exec(text)?.[0].trim() ?? FILTERED;
  const quoted = /mysql|maria/i.test(about) ? /(['"])(?:(?!\1)[^\\]|\\.|\1\1)*(?:\1|$)/g : /'(?:[^']|'')*(?:'|$)/g;
  return scrubText(
    text
      .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '')
      .replace(/\be'(?:[^'\\]|\\[\s\S]|'')*(?:'|$)/gi, '?')
      .replace(/\$([A-Za-z_]\w*)?\$[\s\S]*?(?:\$\1\$|$)/g, '?')
      .replace(quoted, '?')
      .replace(/--.*/g, '')
      .replace(/(^|[^$\w."])\d+(?:\.\d+)?\b/g, '$1?'),
  );
}

/** `span` is a span, or the trace context that stands for the whole request. */
function scrubSpan(span: Fields): { span: Fields; label: (text: string) => string } {
  const data = isFields(span.data) ? span.data : {};
  const about = [span.op, span.origin, data['db.system'], data['db.system.name'], data['sentry.origin']].join(' ');
  const isDatabase =
    /^(?:db|cache)\b/.test(String(span.op ?? data['sentry.op'] ?? '')) ||
    Object.keys(data).some((name) => name.startsWith('db.') || name.startsWith('cache.'));
  // A cache span is named after its key, and a MongoDB span after its whole query.
  const name = [
    data['db.operation'] ?? data['db.operation.name'],
    data['db.mongodb.collection'] ?? data['db.collection.name'],
  ]
    .filter((part) => typeof part === 'string')
    .join(' ');
  const label = (text: string) => {
    if (!isDatabase) return scrubText(text);
    if (/^cache\b/.test(String(span.op ?? data['sentry.op'] ?? ''))) return FILTERED;
    const cleaned = databaseText(text, about);
    return cleaned === FILTERED && name ? name : cleaned;
  };

  const kept: Fields = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'number' || typeof value === 'boolean') kept[key] = value;
    else if (typeof value === 'string' && SPAN_TEXT.test(key)) {
      kept[key] = /^db\.(?:statement|query\.text)$/.test(key) ? databaseText(value, about) : scrubText(value);
    }
  }

  const out = scrubValue({ ...span, data: undefined, description: undefined }) as Fields;
  delete out.data;
  delete out.description;
  if (isFields(span.data)) out.data = kept;
  if (typeof span.description === 'string') out.description = label(span.description);
  return { span: out, label };
}

function cleanEvent<T extends object>(event: T): T {
  const { request, spans, contexts, transaction, ...rest } = event as Fields;
  const out = scrubValue(rest) as Fields;

  let label = scrubText;
  if (isFields(contexts)) {
    const { trace, ...others } = contexts;
    const cleaned = scrubValue(others) as Fields;
    if (isFields(trace)) {
      const root = scrubSpan(trace);
      cleaned.trace = root.span;
      if ((event as Fields).type === 'transaction') label = root.label;
    }
    out.contexts = cleaned;
  }
  if (typeof transaction === 'string') out.transaction = label(transaction);
  if (isFields(request)) out.request = scrubRequest(request);
  if (Array.isArray(spans)) out.spans = spans.map((span) => (isFields(span) ? scrubSpan(span).span : span));
  return out as T;
}

/**
 * Used by both beforeSend and beforeSendTransaction. Returns a cleaned copy of the event, or null,
 * which sends nothing, if the cleaning itself fails.
 */
export function scrubSentryEvent<T extends object>(event: T): T | null {
  try {
    return cleanEvent(event);
  } catch {
    return null;
  }
}
