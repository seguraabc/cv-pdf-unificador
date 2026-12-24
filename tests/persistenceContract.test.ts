import { describe, expect, it } from 'vitest';
import {
  buildCategoryCreateCommand,
  buildEntryStatusCommand,
  buildEntryUpdateCommand,
  CURRICULUM_WRITE_CONTRACT_VERSION,
} from '../services/persistenceContract';
import { CVEntry } from '../types';

const ENTITY_UUID = '123e4567-e89b-42d3-a456-426614174000';
const IDEMPOTENCY_UUID = '123e4567-e89b-42d3-b456-426614174001';

function entry(persistentId?: string): CVEntry {
  return {
    id: 'categoria-titulo-2025-0',
    persistentId,
    CATEGORIA: 'Becas',
    TITULO: 'Beca',
    FECHA: '2025',
    'LINK A COMPROBANTE': '',
  };
}

describe('contrato futuro de persistencia', () => {
  it('rechaza IDs derivados o provisionales para escrituras de antecedentes', () => {
    expect(() => buildEntryUpdateCommand(entry(), {
      title: 'Beca editada',
      category: 'Becas',
      date: '2025',
    }, IDEMPOTENCY_UUID)).toThrowError('PERSISTENT_UUID_REQUIRED');
  });

  it('construye un comando versionado únicamente con UUID permanente', () => {
    expect(buildEntryUpdateCommand(entry(ENTITY_UUID), {
      title: 'Beca editada',
      category: 'Investigación',
      date: '2025-04',
    }, IDEMPOTENCY_UUID, 3)).toEqual({
      contractVersion: CURRICULUM_WRITE_CONTRACT_VERSION,
      action: 'entry.update',
      entityUuid: ENTITY_UUID,
      idempotencyKey: IDEMPOTENCY_UUID,
      expectedVersion: 3,
      changes: {
        title: 'Beca editada',
        categoryName: 'Investigación',
        date: { value: '2025-04', precision: 'MONTH' },
        status: 'ACTIVO',
      },
    });
  });

  it('construye archivado y restauración sobre el mismo UUID y versión', () => {
    const archived = buildEntryStatusCommand(entry(ENTITY_UUID), 'ARCHIVADO', IDEMPOTENCY_UUID, 4);
    expect(archived).toMatchObject({
      action: 'entry.update', entityUuid: ENTITY_UUID, expectedVersion: 4,
      changes: { title: 'Beca', categoryName: 'Becas', status: 'ARCHIVADO' },
    });
    expect(buildEntryStatusCommand({ ...entry(ENTITY_UUID), status: 'ARCHIVADO' }, 'ACTIVO', IDEMPOTENCY_UUID, 5).changes.status)
      .toBe('ACTIVO');
  });

  it('prepara categorías normalizadas y ordenadas para Sheets y Forms', () => {
    expect(buildCategoryCreateCommand(
      ENTITY_UUID,
      IDEMPOTENCY_UUID,
      '  Gestión   académica ',
      24,
    )).toMatchObject({
      action: 'category.create',
      category: {
        name: 'Gestión académica',
        normalizedName: 'GESTION ACADEMICA',
        academicOrder: 24,
        active: true,
      },
    });
  });
});
