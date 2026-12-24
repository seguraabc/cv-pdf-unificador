import { describe, expect, it, vi } from 'vitest';
import {
  fetchDrivePdf,
  ProxyError,
  validateDriveRedirectUrl,
  validateDriveSourceUrl,
} from '../api/proxyCore.js';

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

describe('proxy seguro de Google Drive', () => {
  it('acepta solo orígenes HTTPS de Drive', () => {
    expect(validateDriveSourceUrl('https://drive.google.com/uc?id=archivo').hostname).toBe('drive.google.com');
    expect(validateDriveSourceUrl('https://docs.google.com/document/d/archivo').hostname).toBe('docs.google.com');

    expect(() => validateDriveSourceUrl('http://drive.google.com/uc?id=archivo')).toThrow(ProxyError);
    expect(() => validateDriveSourceUrl('https://example.com/documento.pdf')).toThrowError(
      expect.objectContaining({ code: 'SOURCE_NOT_ALLOWED', status: 403 }),
    );
  });

  it('acepta los hosts de redirección necesarios para Drive', () => {
    expect(validateDriveRedirectUrl('https://drive.usercontent.google.com/download?id=archivo').hostname)
      .toBe('drive.usercontent.google.com');
    expect(validateDriveRedirectUrl('https://doc-0a-1k-docs.googleusercontent.com/docs/securesc/archivo').hostname)
      .toBe('doc-0a-1k-docs.googleusercontent.com');
  });

  it('sigue y valida manualmente una redirección permitida', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { Location: 'https://drive.usercontent.google.com/download?id=archivo' },
      }))
      .mockResolvedValueOnce(new Response(PDF_BYTES, {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      }));

    const result = await fetchDrivePdf('https://drive.google.com/uc?id=archivo', { fetchImpl });

    expect(new Uint8Array(result.body)).toEqual(PDF_BYTES);
    expect(result.finalUrl).toContain('drive.usercontent.google.com');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: 'manual', method: 'GET' });
  });

  it('rechaza una redirección fuera de Google Drive', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, {
      status: 302,
      headers: { Location: 'https://example.com/archivo.pdf' },
    }));

    await expect(fetchDrivePdf('https://drive.google.com/uc?id=archivo', { fetchImpl })).rejects.toMatchObject({
      code: 'REDIRECT_NOT_ALLOWED',
      status: 502,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rechaza respuestas HTML aunque el servidor responda 200', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('<html>inicio de sesión</html>', { status: 200 }));

    await expect(fetchDrivePdf('https://drive.google.com/uc?id=archivo', { fetchImpl })).rejects.toMatchObject({
      code: 'INVALID_PDF',
      status: 502,
    });
  });

  it('limita la cantidad de redirecciones', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, {
      status: 302,
      headers: { Location: 'https://drive.google.com/uc?id=otro' },
    }));

    await expect(fetchDrivePdf('https://drive.google.com/uc?id=archivo', {
      fetchImpl,
      maxRedirects: 1,
    })).rejects.toMatchObject({ code: 'TOO_MANY_REDIRECTS', status: 502 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
