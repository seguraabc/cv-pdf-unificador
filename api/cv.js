import {
  CvApiError,
  executeCvCommand,
  parseAllowedEmails,
} from './cvCore.js';

const MAX_BODY_BYTES = 64 * 1024;

function firstHeader(value) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Método no permitido.' });
  }

  const contentLength = Number(firstHeader(req.headers?.['content-length']) ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return res.status(413).json({ ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'La solicitud supera 64 KB.' });
  }

  const authorization = firstHeader(req.headers?.authorization) ?? '';
  const bearerToken = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  const allowedOrigins = new Set(String(process.env.APP_ALLOWED_ORIGINS ?? '')
    .split(',').map(value => value.trim()).filter(Boolean));

  try {
    const result = await executeCvCommand(req.body, {
      bearerToken,
      origin: firstHeader(req.headers?.origin),
      clientId: process.env.GOOGLE_OAUTH_CLIENT_ID,
      allowedEmails: parseAllowedEmails(process.env.ALLOWED_GOOGLE_EMAILS),
      allowedOrigins,
      appsScriptUrl: process.env.APPS_SCRIPT_WEB_APP_URL,
      appsScriptSecret: process.env.APPS_SCRIPT_HMAC_SECRET,
    });
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof CvApiError) {
      return res.status(error.status).json({ ok: false, code: error.code, error: error.message });
    }
    console.error('Error interno de persistencia:', error instanceof Error ? error.message : 'Error desconocido');
    return res.status(500).json({ ok: false, code: 'PERSISTENCE_ERROR', error: 'Error interno de persistencia.' });
  }
}
