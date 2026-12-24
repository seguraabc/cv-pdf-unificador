import { fetchDrivePdf, ProxyError } from './proxyCore.js';

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método no permitido', code: 'METHOD_NOT_ALLOWED' });
  }

  const rawUrl = Array.isArray(req.query?.url) ? null : req.query?.url;
  if (!rawUrl) {
    return res.status(400).json({ error: 'Falta el parámetro URL', code: 'MISSING_URL' });
  }

  try {
    const { body } = await fetchDrivePdf(rawUrl);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(body.byteLength));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(Buffer.from(body));
  } catch (error) {
    if (error instanceof ProxyError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }

    console.error('Error interno del proxy:', error instanceof Error ? error.message : 'Error desconocido');
    return res.status(500).json({ error: 'Fallo al procesar la descarga en el servidor', code: 'PROXY_ERROR' });
  }
}
