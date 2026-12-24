import { describe, expect, it } from 'vitest';
import { hydratePersistenceState, sourceEntriesFromBootstrap } from '../services/cvPersistenceService';
import { CVEntry } from '../types';

const ENTRY: CVEntry = {
  id: 'local-id', sourceKey: 'v1:source', CATEGORIA: 'Formación', TITULO: 'Original', FECHA: '2024',
  'LINK A COMPROBANTE': '',
};

describe('hidratación de persistencia', () => {
  it('convierte la fuente del bootstrap sin depender de filas ni del CSV público', () => {
    const entries = sourceEntriesFromBootstrap([{
      sourceKey: 'v1:source',
      entryUuid: '11111111-1111-4111-8111-111111111111',
      category: 'Formación',
      title: 'Antecedente de prueba',
      dateValue: '2026-12',
      receiptUrl: '',
      analyticUrl: '',
      receiptDocumentUuid: '33333333-3333-4333-8333-333333333333',
    }]);
    expect(entries).toEqual([expect.objectContaining({
      id: '11111111-1111-4111-8111-111111111111',
      persistentId: '11111111-1111-4111-8111-111111111111',
      sourceKey: 'v1:source',
      CATEGORIA: 'Formación',
      TITULO: 'Antecedente de prueba',
      FECHA: '2026-12',
      status: 'ACTIVO',
      receiptDocumentId: '33333333-3333-4333-8333-333333333333',
    })]);
  });

  it('vincula UUID y aplica el último estado persistido incluso sin PDF', () => {
    const state = hydratePersistenceState([ENTRY], {
      contractVersion: 1,
      migrationRequired: false,
      catalogVersion: 3,
      warnings: [],
      identities: [{ sourceKey: 'v1:source', entryUuid: '11111111-1111-4111-8111-111111111111' }],
      categories: [{ uuid: '22222222-2222-4222-8222-222222222222', name: 'Nueva', normalizedName: 'NUEVA', academicOrder: 0, active: true, version: 1 }],
      edits: [{ entryUuid: '11111111-1111-4111-8111-111111111111', title: 'Editado', categoryUuid: '22222222-2222-4222-8222-222222222222', categoryName: 'Nueva', dateValue: '2026-12', datePrecision: 'MONTH', status: 'ARCHIVADO', version: 2 }],
    });
    expect(state.entries[0].persistentId).toBe('11111111-1111-4111-8111-111111111111');
    expect(state.entries[0].version).toBe(2);
    expect(state.entries[0].status).toBe('ARCHIVADO');
    expect(state.edits['local-id']).toEqual({ title: 'Editado', category: 'Nueva', date: '2026-12' });
  });

  it('no inventa UUID cuando la migración no contiene la huella', () => {
    const state = hydratePersistenceState([ENTRY], { contractVersion: 1, migrationRequired: true, catalogVersion: 0, warnings: [], identities: [], categories: [], edits: [] });
    expect(state.entries[0].persistentId).toBeUndefined();
    expect(state.entries[0].status).toBe('ACTIVO');
  });

  it('recupera el orden permanente recibido desde Sheets para cualquier dispositivo', () => {
    const state = hydratePersistenceState([{ ...ENTRY, 'LINK A COMPROBANTE': 'https://example.test/pdf', receiptDocumentId: '33333333-3333-4333-8333-333333333333' }], {
      contractVersion: 1,
      migrationRequired: false,
      catalogVersion: 1,
      warnings: [],
      identities: [{ sourceKey: 'v1:source', entryUuid: '11111111-1111-4111-8111-111111111111' }],
      categories: [{ uuid: '22222222-2222-4222-8222-222222222222', name: 'Formación', normalizedName: 'FORMACION', academicOrder: 0, active: true, version: 1 }],
      edits: [],
      documentOrders: [{
        categoryUuid: '22222222-2222-4222-8222-222222222222',
        documentUuids: ['33333333-3333-4333-8333-333333333333'],
        version: 4,
      }],
    });
    expect(state.documentOrders).toEqual([expect.objectContaining({ version: 4 })]);
    expect(state.migrationRequired).toBe(false);
  });
});
