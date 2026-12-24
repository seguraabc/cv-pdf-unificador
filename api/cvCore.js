import {
  createHmac,
  createPublicKey,
  randomUUID,
  verify as verifySignature,
} from 'node:crypto';

export const WRITE_ACTIONS = new Set(['entry.update', 'category.create', 'category.order', 'document.order']);
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class CvApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'CvApiError';
    this.status = status;
    this.code = code;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function decodeBase64Url(value) {
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function parseJwt(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new CvApiError(401, 'INVALID_ID_TOKEN', 'La credencial de Google no es válida.');
  try {
    return {
      header: JSON.parse(decodeBase64Url(parts[0]).toString('utf8')),
      claims: JSON.parse(decodeBase64Url(parts[1]).toString('utf8')),
      signedContent: `${parts[0]}.${parts[1]}`,
      signature: decodeBase64Url(parts[2]),
    };
  } catch {
    throw new CvApiError(401, 'INVALID_ID_TOKEN', 'La credencial de Google no es válida.');
  }
}

export function parseAllowedEmails(rawValue) {
  return new Set(String(rawValue ?? '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean));
}

export async function verifyGoogleIdToken(token, {
  clientId,
  allowedEmails,
  fetchImpl = fetch,
  nowMs = Date.now(),
} = {}) {
  if (!token || !clientId) throw new CvApiError(401, 'AUTH_REQUIRED', 'Iniciá sesión con Google.');
  const { header, claims, signedContent, signature } = parseJwt(token);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new CvApiError(401, 'INVALID_ID_TOKEN', 'Algoritmo de credencial no admitido.');
  }

  const response = await fetchImpl('https://www.googleapis.com/oauth2/v3/certs', {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new CvApiError(503, 'GOOGLE_KEYS_UNAVAILABLE', 'No se pudo validar la identidad con Google.');
  const keySet = await response.json();
  const jwk = keySet.keys?.find(key => key.kid === header.kid && key.kty === 'RSA');
  if (!jwk) throw new CvApiError(401, 'INVALID_ID_TOKEN', 'La firma de Google no coincide con una clave vigente.');

  const key = createPublicKey({ key: jwk, format: 'jwk' });
  const validSignature = verifySignature('RSA-SHA256', Buffer.from(signedContent), key, signature);
  const nowSeconds = Math.floor(nowMs / 1000);
  if (!validSignature
    || !GOOGLE_ISSUERS.has(claims.iss)
    || claims.aud !== clientId
    || typeof claims.exp !== 'number'
    || claims.exp <= nowSeconds
    || (typeof claims.iat === 'number' && claims.iat > nowSeconds + 60)
    || claims.email_verified !== true
    || typeof claims.email !== 'string') {
    throw new CvApiError(401, 'INVALID_ID_TOKEN', 'La credencial de Google venció o no es válida para esta aplicación.');
  }

  const email = claims.email.trim().toLowerCase();
  if (!allowedEmails?.has(email)) {
    throw new CvApiError(403, 'EMAIL_NOT_ALLOWED', 'La cuenta no está autorizada para administrar antecedentes.');
  }
  return { email, subject: claims.sub };
}

function assertUuid(value, code = 'INVALID_UUID') {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new CvApiError(400, code, 'La operación requiere UUID permanentes válidos.');
  }
}

export function validateClientCommand(body) {
  if (!isPlainObject(body) || body.contractVersion !== 1 || typeof body.action !== 'string') {
    throw new CvApiError(400, 'INVALID_COMMAND', 'El comando no cumple el contrato de persistencia.');
  }
  if (body.action === 'bootstrap.read' || body.action === 'session.verify') return body;

  if (body.action === 'entry.update') {
    assertUuid(body.entityUuid, 'PERSISTENT_UUID_REQUIRED');
    assertUuid(body.idempotencyKey, 'IDEMPOTENCY_UUID_REQUIRED');
    if (!isPlainObject(body.changes)
      || typeof body.changes.title !== 'string'
      || typeof body.changes.categoryName !== 'string'
      || !isPlainObject(body.changes.date)
      || typeof body.changes.date.value !== 'string'
      || !body.changes.title.trim() || body.changes.title.length > 300
      || !body.changes.categoryName.trim() || body.changes.categoryName.length > 200
      || ![null, 'YEAR', 'MONTH', 'DAY'].includes(body.changes.date.precision)
      || !['ACTIVO', 'ARCHIVADO'].includes(body.changes.status)
      || (body.expectedVersion !== undefined && (!Number.isInteger(body.expectedVersion) || body.expectedVersion < 0))) {
      throw new CvApiError(400, 'INVALID_ENTRY_UPDATE', 'La edición del antecedente es inválida.');
    }
    return body;
  }

  if (body.action === 'category.create') {
    assertUuid(body.entityUuid);
    assertUuid(body.idempotencyKey, 'IDEMPOTENCY_UUID_REQUIRED');
    if (!isPlainObject(body.category)
      || typeof body.category.name !== 'string'
      || typeof body.category.normalizedName !== 'string'
      || !Number.isInteger(body.category.academicOrder)
      || !body.category.name.trim() || body.category.name.length > 200) {
      throw new CvApiError(400, 'INVALID_CATEGORY', 'La categoría es inválida.');
    }
    return body;
  }

  if (body.action === 'category.order') {
    assertUuid(body.idempotencyKey, 'IDEMPOTENCY_UUID_REQUIRED');
    if (!Array.isArray(body.categoryUuids)
      || !body.categoryUuids.every(value => UUID_PATTERN.test(value))
      || new Set(body.categoryUuids).size !== body.categoryUuids.length
      || !Number.isInteger(body.expectedCatalogVersion)) {
      throw new CvApiError(400, 'INVALID_CATEGORY_ORDER', 'El orden de categorías es inválido.');
    }
    return body;
  }

  if (body.action === 'document.order') {
    assertUuid(body.idempotencyKey, 'IDEMPOTENCY_UUID_REQUIRED');
    assertUuid(body.categoryUuid, 'CATEGORY_UUID_REQUIRED');
    if (!Array.isArray(body.documentUuids)
      || !body.documentUuids.every(value => typeof value === 'string' && UUID_PATTERN.test(value))
      || new Set(body.documentUuids).size !== body.documentUuids.length
      || !Number.isInteger(body.expectedVersion)
      || body.expectedVersion < 0) {
      throw new CvApiError(400, 'INVALID_DOCUMENT_ORDER', 'El orden de documentos es inválido.');
    }
    return body;
  }

  throw new CvApiError(400, 'UNKNOWN_ACTION', 'La acción solicitada no está admitida.');
}

export function assertAllowedOrigin(origin, allowedOrigins) {
  if (!allowedOrigins?.size) {
    throw new CvApiError(503, 'ORIGIN_CONFIGURATION_MISSING', 'No hay orígenes autorizados configurados.');
  }
  if (!origin) throw new CvApiError(403, 'ORIGIN_REQUIRED', 'La escritura requiere un origen autorizado.');
  if (!allowedOrigins.has(origin)) {
    throw new CvApiError(403, 'ORIGIN_NOT_ALLOWED', 'El origen de la solicitud no está autorizado.');
  }
}

export function buildAppsScriptEnvelope(body, secret, nowMs = Date.now(), nonce = randomUUID()) {
  if (!secret) throw new CvApiError(503, 'SERVER_NOT_CONFIGURED', 'Falta configurar el secreto de Apps Script.');
  const timestamp = new Date(nowMs).toISOString();
  const message = `${timestamp}\n${nonce}\n${stableStringify(body)}`;
  const signature = createHmac('sha256', secret).update(message).digest('hex');
  return { timestamp, nonce, body, signature };
}

export async function callAppsScript(body, {
  appsScriptUrl,
  secret,
  fetchImpl = fetch,
  nowMs,
  nonce,
} = {}) {
  if (!appsScriptUrl) throw new CvApiError(503, 'SERVER_NOT_CONFIGURED', 'Falta configurar la URL de Apps Script.');
  const envelope = buildAppsScriptEnvelope(body, secret, nowMs, nonce);
  const response = await fetchImpl(appsScriptUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8', Accept: 'application/json' },
    body: JSON.stringify(envelope),
  });
  if (!response.ok) throw new CvApiError(502, 'APPS_SCRIPT_UNAVAILABLE', 'Apps Script no respondió correctamente.');
  const payload = await response.json().catch(() => null);
  if (!payload?.ok) {
    throw new CvApiError(
      payload?.status && Number.isInteger(payload.status) ? payload.status : 502,
      payload?.code ?? 'APPS_SCRIPT_ERROR',
      payload?.error ?? 'Apps Script rechazó la operación.',
    );
  }
  return payload;
}

export async function executeCvCommand(body, {
  bearerToken,
  origin,
  clientId,
  allowedEmails,
  allowedOrigins,
  appsScriptUrl,
  appsScriptSecret,
  fetchImpl = fetch,
  nowMs = Date.now(),
  nonce,
} = {}) {
  const command = validateClientCommand(body);
  const needsIdentity = command.action === 'session.verify' || WRITE_ACTIONS.has(command.action);
  let identity = null;

  if (needsIdentity) {
    assertAllowedOrigin(origin, allowedOrigins);
    identity = await verifyGoogleIdToken(bearerToken, {
      clientId,
      allowedEmails,
      fetchImpl,
      nowMs,
    });
  }
  if (command.action === 'session.verify') {
    return { ok: true, data: { email: identity.email } };
  }

  return callAppsScript({
    ...command,
    actor: identity?.email ?? null,
  }, {
    appsScriptUrl,
    secret: appsScriptSecret,
    fetchImpl,
    nowMs,
    nonce,
  });
}
