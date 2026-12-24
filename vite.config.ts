import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fetchDrivePdf, ProxyError } from './api/proxyCore.js';
import { CvApiError, executeCvCommand, parseAllowedEmails } from './api/cvCore.js';

const MAX_CV_BODY_BYTES = 16 * 1024;

function localProxyPlugin(): Plugin {
  return {
    name: 'local-drive-pdf-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const requestUrl = new URL(req.url ?? '/', 'http://localhost');
        if (requestUrl.pathname !== '/api/proxy') {
          next();
          return;
        }

        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');

        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.setHeader('Allow', 'GET');
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Método no permitido', code: 'METHOD_NOT_ALLOWED' }));
          return;
        }

        const rawUrl = requestUrl.searchParams.get('url');
        if (!rawUrl) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Falta el parámetro URL', code: 'MISSING_URL' }));
          return;
        }

        try {
          const { body } = await fetchDrivePdf(rawUrl);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Length', String(body.byteLength));
          res.end(Buffer.from(body));
        } catch (error) {
          const status = error instanceof ProxyError ? error.status : 500;
          const message = error instanceof ProxyError
            ? { error: error.message, code: error.code }
            : { error: 'Fallo al procesar la descarga en el servidor', code: 'PROXY_ERROR' };

          if (!(error instanceof ProxyError)) {
            console.error('Error interno del proxy local:', error instanceof Error ? error.message : 'Error desconocido');
          }
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(message));
        }
      });
    },
  };
}

function localCvApiPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'local-cv-persistence-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const requestUrl = new URL(req.url ?? '/', 'http://localhost');
        if (requestUrl.pathname !== '/api/cv') { next(); return; }
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        if (req.method !== 'POST') {
          res.statusCode = 405; res.setHeader('Allow', 'POST');
          res.end(JSON.stringify({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Método no permitido.' }));
          return;
        }
        try {
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            const buffer = Buffer.from(chunk);
            size += buffer.byteLength;
            if (size > MAX_CV_BODY_BYTES) throw new CvApiError(413, 'PAYLOAD_TOO_LARGE', 'La solicitud supera 16 KB.');
            chunks.push(buffer);
          }
          let body: unknown;
          try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
          catch { throw new CvApiError(400, 'INVALID_JSON', 'El cuerpo JSON no es válido.'); }
          const authorization = String(req.headers.authorization ?? '');
          const result = await executeCvCommand(body, {
            bearerToken: authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '',
            origin: req.headers.origin,
            clientId: env.GOOGLE_OAUTH_CLIENT_ID,
            allowedEmails: parseAllowedEmails(env.ALLOWED_GOOGLE_EMAILS),
            allowedOrigins: new Set(String(env.APP_ALLOWED_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean)),
            appsScriptUrl: env.APPS_SCRIPT_WEB_APP_URL,
            appsScriptSecret: env.APPS_SCRIPT_HMAC_SECRET,
          });
          res.statusCode = 200; res.end(JSON.stringify(result));
        } catch (error) {
          if (error instanceof CvApiError) {
            res.statusCode = error.status;
            res.end(JSON.stringify({ ok: false, code: error.code, error: error.message }));
            return;
          }
          console.error('Error interno de persistencia local:', error instanceof Error ? error.message : 'Error desconocido');
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, code: 'PERSISTENCE_ERROR', error: 'Error interno de persistencia.' }));
        }
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
  plugins: [react(), localProxyPlugin(), localCvApiPlugin(env)],
  server: {
    port: 3000,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          pdf: ['pdf-lib'],
        },
      },
    },
  },
  };
});
