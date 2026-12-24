import { describe, expect, it } from 'vitest';
import {
  addTemporaryCategory,
  applyEntryEdits,
  commitEntryEdit,
  createEntryEditDraft,
  discardEntryEditDraft,
  entryHasPdf,
  filterEntriesByStatus,
  filterManagedEntries,
  isEntryActive,
  validateEntryEditDraft,
} from '../services/administrationService';
import { getMergeBuffersInOrder, sortDocumentFiles } from '../services/orderingService';
import { CVEntry, DocumentFile } from '../types';

function entry(overrides: Partial<CVEntry> = {}): CVEntry {
  return {
    id: 'entry-1',
    CATEGORIA: 'Becas',
    TITULO: 'Beca doctoral',
    FECHA: '2024',
    'LINK A COMPROBANTE': 'https://drive.google.com/file/d/demo/view',
    ...overrides,
  };
}

function asFile(item: CVEntry, originalIndex = 0): DocumentFile {
  return {
    id: item.id,
    label: item.TITULO,
    categoria: item.CATEGORIA,
    fecha: item.FECHA ?? '',
    originalIndex,
    url: item['LINK A COMPROBANTE'],
    entryId: item.id,
    entryUuid: item.persistentId,
    documentType: 'COMPROBANTE',
  };
}

describe('administración temporal de antecedentes', () => {
  it('crea categorías nuevas al final del catálogo', () => {
    expect(addTemporaryCategory(['Becas', 'Idiomas'], '  Gestión   académica ')).toEqual([
      'Becas',
      'Idiomas',
      'Gestión académica',
    ]);
  });

  it('evita categorías duplicadas por comparación normalizada', () => {
    expect(() => addTemporaryCategory(['Formación de Grado'], ' formacion   DE grado '))
      .toThrowError('Ya existe una categoría con ese nombre.');
  });

  it('edita el nombre visible sin mutar el antecedente original', () => {
    const original = entry();
    const edits = commitEntryEdit({}, original.id, {
      ...createEntryEditDraft(original),
      title: 'Beca doctoral actualizada',
    }, ['Becas']);
    const [effective] = applyEntryEdits([original], edits);

    expect(effective.TITULO).toBe('Beca doctoral actualizada');
    expect(original.TITULO).toBe('Beca doctoral');
    expect(effective.id).toBe(original.id);
  });

  it('reasigna la categoría conservando la identidad del antecedente', () => {
    const original = entry();
    const edits = commitEntryEdit({}, original.id, {
      ...createEntryEditDraft(original),
      category: 'Investigación',
    }, ['Becas', 'Investigación']);
    const [effective] = applyEntryEdits([original], edits);

    expect(effective.CATEGORIA).toBe('Investigación');
    expect(effective.id).toBe('entry-1');
  });

  it.each([
    ['YEAR', '2025'],
    ['MONTH', '2025-09'],
    ['DAY', '2025-09-17'],
  ] as const)('valida fechas con precisión %s', (datePrecision, date) => {
    expect(validateEntryEditDraft({
      title: 'Antecedente',
      category: 'Becas',
      date,
      datePrecision,
    }, ['Becas']).date).toBe(date);
  });

  it('rechaza fechas inválidas o que no coinciden con su precisión', () => {
    expect(() => validateEntryEditDraft({
      title: 'Antecedente',
      category: 'Becas',
      date: '2025-02-29',
      datePrecision: 'DAY',
    }, ['Becas'])).toThrowError('Ingresá una fecha válida.');

    expect(() => validateEntryEditDraft({
      title: 'Antecedente',
      category: 'Becas',
      date: '2025-09',
      datePrecision: 'YEAR',
    }, ['Becas'])).toThrowError('La fecha no coincide con la precisión seleccionada.');
  });

  it('reordena cronológicamente después de editar una fecha', () => {
    const older = entry({ id: 'older', TITULO: 'Anterior', FECHA: '2020' });
    const newer = entry({ id: 'newer', TITULO: 'Posterior', FECHA: '2024' });
    const edits = commitEntryEdit({}, older.id, {
      ...createEntryEditDraft(older),
      date: '2026-03',
      datePrecision: 'MONTH',
    }, ['Becas']);
    const effective = applyEntryEdits([older, newer], edits);
    const sorted = sortDocumentFiles({
      files: effective.map(asFile),
      criteria: 'fecha',
      direction: 'desc',
      categoryOrder: ['Becas'],
      manualOrderIdsByCategory: {},
    });

    expect(sorted.map(file => file.id)).toEqual(['older', 'newer']);
  });

  it('consulta y busca antecedentes aunque no tengan PDF', () => {
    const withoutPdf = entry({
      id: 'without-pdf',
      TITULO: 'Curso sin comprobante',
      CATEGORIA: 'Cursos de capacitación',
      FECHA: '2022-08',
      'LINK A COMPROBANTE': '',
    });

    expect(entryHasPdf(withoutPdf)).toBe(false);
    expect(filterManagedEntries([entry(), withoutPdf], 'sin comprobante')).toEqual([withoutPdf]);
    expect(filterManagedEntries([entry(), withoutPdf], '2022-08')).toEqual([withoutPdf]);
  });

  it('filtra archivados y considera activos por defecto a los antecedentes existentes', () => {
    const active = entry({ id: 'active' });
    const archived = entry({ id: 'archived', status: 'ARCHIVADO' });
    expect(isEntryActive(active)).toBe(true);
    expect(isEntryActive(archived)).toBe(false);
    expect(filterEntriesByStatus([active, archived], 'ARCHIVADOS')).toEqual([archived]);
    expect(filterEntriesByStatus([active, archived], 'ACTIVOS')).toEqual([active]);
  });

  it('excluye archivados tanto del listado de unificación como de los buffers del PDF final', () => {
    const active = entry({ id: 'active' });
    const archived = entry({ id: 'archived', status: 'ARCHIVADO' });
    const files = [active, archived].filter(isEntryActive).map(asFile);
    const activeBuffer = new Uint8Array([1]).buffer;
    const archivedBuffer = new Uint8Array([2]).buffer;
    expect(files.map(file => file.id)).toEqual(['active']);
    expect(getMergeBuffersInOrder(files, new Set(), { active: activeBuffer, archived: archivedBuffer }))
      .toEqual([activeBuffer]);
  });

  it('cancelar descarta el borrador sin alterar datos ni ediciones aplicadas', () => {
    const original = entry();
    const draft = { ...createEntryEditDraft(original), title: 'Cambio no aplicado' };
    const edits = {};

    expect(discardEntryEditDraft()).toBeNull();
    expect(draft.title).toBe('Cambio no aplicado');
    expect(applyEntryEdits([original], edits)).toEqual([original]);
  });

  it('mantiene IDs, exclusiones y orden manual para la unificación tras editar', () => {
    const first = entry({ id: 'first', TITULO: 'Primero' });
    const second = entry({ id: 'second', TITULO: 'Segundo' });
    const edits = commitEntryEdit({}, first.id, {
      ...createEntryEditDraft(first),
      title: 'Primero editado',
      category: 'Idiomas',
    }, ['Becas', 'Idiomas']);
    const files = applyEntryEdits([first, second], edits).map(asFile);
    const manual = sortDocumentFiles({
      files,
      criteria: 'manual',
      direction: 'asc',
      categoryOrder: ['Becas', 'Idiomas'],
      manualOrderIdsByCategory: { BECAS: ['second'], IDIOMAS: ['first'] },
    });
    const firstBuffer = new Uint8Array([1]).buffer;
    const secondBuffer = new Uint8Array([2]).buffer;

    expect(manual.map(file => file.id)).toEqual(['second', 'first']);
    expect(getMergeBuffersInOrder(manual, new Set(['first']), {
      first: firstBuffer,
      second: secondBuffer,
    })).toEqual([secondBuffer]);
  });
});
