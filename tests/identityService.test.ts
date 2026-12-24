import { describe, expect, it } from 'vitest';
import { canonicalSourceIdentity, computeSourceKey } from '../services/identityService';

const SOURCE = {
  category: 'Formación', title: 'Curso', date: '2026', receiptUrl: 'https://drive.google.com/file/d/example/view',
  analyticUrl: '', auxiliary: 'dato', fullText: 'texto',
};

describe('identidad permanente', () => {
  it('es determinística y no depende de un índice de fila', async () => {
    const first = await computeSourceKey(SOURCE);
    const second = await computeSourceKey({ ...SOURCE });
    expect(first).toBe(second);
    expect(first).toMatch(/^v1:[0-9a-f]{64}$/);
    expect(first).not.toContain('#');
  });

  it('normaliza saltos de línea pero detecta cambios del origen', async () => {
    expect(canonicalSourceIdentity({ ...SOURCE, fullText: 'texto\r\n' }))
      .toBe(canonicalSourceIdentity({ ...SOURCE, fullText: 'texto\n' }));
    expect(await computeSourceKey({ ...SOURCE, title: 'Otro curso' })).not.toBe(await computeSourceKey(SOURCE));
  });
});
