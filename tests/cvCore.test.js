import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildAppsScriptEnvelope,
  assertAllowedOrigin,
  CvApiError,
  stableStringify,
  validateClientCommand,
  verifyGoogleIdToken,
} from '../api/cvCore.js';

function base64url(value) { return Buffer.from(value).toString('base64url'); }

function createGoogleFixture(email = 'permitida@example.com') {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', kid: 'test-key', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'client-id', exp: now + 600, iat: now, email_verified: true, email, sub: 'subject' }));
  const signed = `${header}.${payload}`;
  const signature = sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url');
  return { token: `${signed}.${signature}`, jwk: { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' } };
}

describe('frontera server-side de persistencia', () => {
  it('firma un cuerpo canónico con HMAC sin exponer el secreto', () => {
    const body = { z: 1, a: { b: true } };
    const envelope = buildAppsScriptEnvelope(body, 'secret', Date.parse('2026-12-24T12:00:00Z'), 'nonce');
    const expected = createHmac('sha256', 'secret').update(`${envelope.timestamp}\nnonce\n${stableStringify(body)}`).digest('hex');
    expect(envelope.signature).toBe(expected);
    expect(JSON.stringify(envelope)).not.toContain('secret');
  });

  it('rechaza escrituras con identificadores provisorios', () => {
    expect(() => validateClientCommand({ contractVersion: 1, action: 'entry.update', entityUuid: 'fila-12' }))
      .toThrow(CvApiError);
  });

  it('exige un estado lógico válido en cada instantánea de antecedente', () => {
    const base = {
      contractVersion: 1, action: 'entry.update',
      entityUuid: '123e4567-e89b-42d3-a456-426614174000',
      idempotencyKey: '123e4567-e89b-42d3-b456-426614174001',
      changes: { title: 'Título', categoryName: 'Becas', date: { value: '2025', precision: 'YEAR' } },
    };
    expect(() => validateClientCommand(base)).toThrowError(expect.objectContaining({ code: 'INVALID_ENTRY_UPDATE' }));
    expect(validateClientCommand({ ...base, changes: { ...base.changes, status: 'ARCHIVADO' } })).toMatchObject({ action: 'entry.update' });
  });

  it('valida el orden por UUID de categoría y de cada PDF', () => {
    const command = {
      contractVersion: 1,
      action: 'document.order',
      categoryUuid: '123e4567-e89b-42d3-a456-426614174000',
      idempotencyKey: '123e4567-e89b-42d3-b456-426614174001',
      documentUuids: [
        '123e4567-e89b-42d3-a456-426614174002',
        '123e4567-e89b-42d3-a456-426614174003',
      ],
      expectedVersion: 2,
    };
    expect(validateClientCommand(command)).toEqual(command);
    expect(() => validateClientCommand({ ...command, documentUuids: [command.documentUuids[0], command.documentUuids[0]] }))
      .toThrowError(expect.objectContaining({ code: 'INVALID_DOCUMENT_ORDER' }));
  });

  it('falla de forma cerrada si no se configuraron orígenes de escritura', () => {
    expect(() => assertAllowedOrigin('http://localhost:3000', new Set())).toThrowError(expect.objectContaining({ code: 'ORIGIN_CONFIGURATION_MISSING' }));
    expect(() => assertAllowedOrigin('https://host-no-autorizado.example', new Set(['https://app.example']))).toThrowError(expect.objectContaining({ code: 'ORIGIN_NOT_ALLOWED' }));
  });

  it('valida firma, audiencia y lista explícita de correos de Google', async () => {
    const fixture = createGoogleFixture();
    const identity = await verifyGoogleIdToken(fixture.token, {
      clientId: 'client-id',
      allowedEmails: new Set(['permitida@example.com']),
      fetchImpl: async () => new Response(JSON.stringify({ keys: [fixture.jwk] }), { status: 200 }),
    });
    expect(identity.email).toBe('permitida@example.com');
    await expect(verifyGoogleIdToken(fixture.token, {
      clientId: 'client-id', allowedEmails: new Set(['otra@example.com']),
      fetchImpl: async () => new Response(JSON.stringify({ keys: [fixture.jwk] }), { status: 200 }),
    })).rejects.toMatchObject({ code: 'EMAIL_NOT_ALLOWED', status: 403 });
  });
});
