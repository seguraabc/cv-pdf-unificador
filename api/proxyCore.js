const ALLOWED_SOURCE_HOSTS = new Set([
  'drive.google.com',
  'docs.google.com',
]);

const ALLOWED_REDIRECT_HOSTS = new Set([
  ...ALLOWED_SOURCE_HOSTS,
  'drive.usercontent.google.com',
  'drive.googleusercontent.com',
  'lh3.googleusercontent.com',
]);

const GOOGLE_DRIVE_DOCUMENT_HOST = /^doc-[a-z0-9-]+-docs\.googleusercontent\.com$/i;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export const DEFAULT_PROXY_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_REDIRECTS = 5;

export class ProxyError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ProxyError';
    this.status = status;
    this.code = code;
  }
}

function parseSecureUrl(rawUrl, errorCode) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ProxyError(400, errorCode, 'La URL indicada no es válida');
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
    throw new ProxyError(400, errorCode, 'La URL debe usar HTTPS sin credenciales ni puertos alternativos');
  }

  return parsed;
}

export function validateDriveSourceUrl(rawUrl) {
  const parsed = parseSecureUrl(rawUrl, 'INVALID_SOURCE_URL');
  if (!ALLOWED_SOURCE_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new ProxyError(403, 'SOURCE_NOT_ALLOWED', 'El proxy solo admite enlaces de Google Drive');
  }
  return parsed;
}

export function validateDriveRedirectUrl(rawUrl) {
  const parsed = parseSecureUrl(rawUrl, 'INVALID_REDIRECT_URL');
  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_REDIRECT_HOSTS.has(hostname) && !GOOGLE_DRIVE_DOCUMENT_HOST.test(hostname)) {
    throw new ProxyError(502, 'REDIRECT_NOT_ALLOWED', 'Drive intentó redirigir a un destino no permitido');
  }
  return parsed;
}

function isPdf(buffer) {
  const header = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  return header.length === 4
    && header[0] === 0x25
    && header[1] === 0x50
    && header[2] === 0x44
    && header[3] === 0x46;
}

export async function fetchDrivePdf(
  rawUrl,
  {
    fetchImpl = fetch,
    timeoutMs = DEFAULT_PROXY_TIMEOUT_MS,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
  } = {},
) {
  let currentUrl = validateDriveSourceUrl(rawUrl);
  const abortController = new AbortController();
  const timeout = setTimeout(() => abortController.abort(), timeoutMs);

  try {
    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
      let response;
      try {
        response = await fetchImpl(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: abortController.signal,
          headers: { Accept: 'application/pdf' },
        });
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          throw new ProxyError(504, 'UPSTREAM_TIMEOUT', 'Google Drive no respondió dentro del tiempo esperado');
        }
        throw error;
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location');
        if (!location) {
          throw new ProxyError(502, 'INVALID_REDIRECT', 'Drive devolvió una redirección sin destino');
        }
        if (redirectCount === maxRedirects) {
          throw new ProxyError(502, 'TOO_MANY_REDIRECTS', 'Drive excedió el límite de redirecciones');
        }

        const resolvedUrl = new URL(location, currentUrl);
        currentUrl = validateDriveRedirectUrl(resolvedUrl.toString());
        continue;
      }

      if (!response.ok) {
        throw new ProxyError(response.status, 'DRIVE_ERROR', `Drive devolvió error ${response.status}`);
      }

      const body = await response.arrayBuffer();
      if (!isPdf(body)) {
        throw new ProxyError(502, 'INVALID_PDF', 'Google Drive no devolvió un archivo PDF válido');
      }

      return { body, finalUrl: currentUrl.toString() };
    }

    throw new ProxyError(502, 'TOO_MANY_REDIRECTS', 'Drive excedió el límite de redirecciones');
  } finally {
    clearTimeout(timeout);
  }
}
