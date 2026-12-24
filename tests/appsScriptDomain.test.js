import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { computeSourceKey } from '../services/identityService';

function loadDomain() {
  const context = vm.createContext({
    Utilities: {
      Charset: { UTF_8: 'utf8' }, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_algorithm, value) => [...createHash('sha256').update(value, 'utf8').digest()].map(byte => byte > 127 ? byte - 256 : byte),
    },
    Date, JSON, Number, Object, String, Set, Error,
  });
  vm.runInContext(readFileSync(new URL('../apps-script/Domain.gs', import.meta.url), 'utf8'), context);
  return context;
}

describe('dominio sintético de Apps Script', () => {
  it('mantiene sintaxis JavaScript válida en todos los archivos del script', () => {
    ['Config.gs', 'Domain.gs', 'Code.gs', 'Migration.gs'].forEach(file => {
      expect(() => new vm.Script(readFileSync(new URL(`../apps-script/${file}`, import.meta.url), 'utf8'), { filename: file })).not.toThrow();
    });
  });
  it('produce la misma huella que el navegador', async () => {
    const fields = { category: 'Categoría', title: 'Título', date: '2026', receiptUrl: 'url', analyticUrl: '', auxiliary: '', fullText: 'texto' };
    const context = loadDomain();
    expect(context.computeSourceKey_(fields)).toBe(await computeSourceKey(fields));
  });

  it('detiene la migración ante duplicados exactos, sin recurrir a índices', () => {
    const context = loadDomain();
    const record = { sourceKey: 'v1:duplicada' };
    expect(() => context.assertUniqueSourceKeys_([record, record])).toThrow(/migración se detuvo/);
  });

  it('rechaza fechas completas inexistentes antes de escribir', () => {
    const context = loadDomain();
    expect(() => context.validateDate_('2026-02-31', 'DAY')).toThrow(/fecha no existe/);
  });
});
