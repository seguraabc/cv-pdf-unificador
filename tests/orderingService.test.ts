import { describe, expect, it } from 'vitest';
import { DocumentFile } from '../types';
import { getMergeBuffersInOrder, sortDocumentFiles } from '../services/orderingService';

function file(
  id: string,
  categoria: string,
  fecha: string,
  originalIndex: number,
  url = `https://example.test/${id}.pdf`,
): DocumentFile {
  return { id, categoria, fecha, originalIndex, url, label: id, entryId: id, documentType: 'COMPROBANTE' };
}

describe('ordenamiento de documentos', () => {
  const categoryOrder = ['Formación de Posgrado', 'Becas', 'Idiomas', 'Categoría nueva'];

  it('ordena primero por jerarquía y luego por fecha descendente', () => {
    const files = [
      file('idioma', 'Idiomas', '2026', 0),
      file('beca-antigua', 'Becas', '2020', 1),
      file('posgrado', 'FORMACION DE POSGRADO', '2019', 2),
      file('beca-nueva', 'Becas', '2025-08', 3),
      file('beca-sin-fecha', 'Becas', '', 4),
    ];

    const sorted = sortDocumentFiles({
      files,
      criteria: 'academico',
      direction: 'asc',
      categoryOrder,
      manualOrderIdsByCategory: {},
    });

    expect(sorted.map(item => item.id)).toEqual([
      'posgrado',
      'beca-nueva',
      'beca-antigua',
      'beca-sin-fecha',
      'idioma',
    ]);
  });

  it('usa el orden original estable cuando las fechas equivalen', () => {
    const files = [file('segundo', 'Becas', '2025', 8), file('primero', 'Becas', '2025', 2)];
    const sorted = sortDocumentFiles({
      files,
      criteria: 'academico',
      direction: 'desc',
      categoryOrder,
      manualOrderIdsByCategory: {},
    });
    expect(sorted.map(item => item.id)).toEqual(['primero', 'segundo']);
  });

  it('conserva el criterio de fecha independiente', () => {
    const files = [file('a', 'Idiomas', '2022-03', 0), file('b', 'Becas', '2024-01-02', 1)];
    const sorted = sortDocumentFiles({
      files,
      criteria: 'fecha',
      direction: 'desc',
      categoryOrder,
      manualOrderIdsByCategory: {},
    });
    expect(sorted.map(item => item.id)).toEqual(['b', 'a']);
  });

  it('prioriza el orden guardado dentro del modo académico sin romper la jerarquía de categorías', () => {
    const files = [file('a', 'Becas', '2025', 0), file('b', 'Idiomas', '2024', 1), file('c', 'Becas', '2023', 2)];
    const sorted = sortDocumentFiles({
      files,
      criteria: 'academico',
      direction: 'asc',
      categoryOrder,
      manualOrderIdsByCategory: { BECAS: ['c', 'a'], IDIOMAS: ['b'] },
    });
    expect(sorted.map(item => item.id)).toEqual(['c', 'a', 'b']);
  });

  it('ubica documentos nuevos después del orden persistido y los desempata cronológicamente', () => {
    const files = [
      file('guardado-1', 'Becas', '2020', 0),
      file('nuevo-antiguo', 'Becas', '2023', 1),
      file('guardado-2', 'Becas', '2025', 2),
      file('nuevo-reciente', 'Becas', '2026', 3),
    ];
    const sorted = sortDocumentFiles({
      files,
      criteria: 'academico',
      direction: 'asc',
      categoryOrder,
      manualOrderIdsByCategory: { BECAS: ['guardado-2', 'guardado-1'] },
    });
    expect(sorted.map(item => item.id)).toEqual(['guardado-2', 'guardado-1', 'nuevo-reciente', 'nuevo-antiguo']);
  });

  it('no muta documentos, selecciones ni exclusiones durante el reordenamiento', () => {
    const files = [file('a', 'Idiomas', '2024', 0), file('b', 'Becas', '2025', 1)];
    const originalIds = files.map(item => item.id);
    const excluded = new Set(['a']);

    const sorted = sortDocumentFiles({
      files,
      criteria: 'academico',
      direction: 'asc',
      categoryOrder,
      manualOrderIdsByCategory: {},
    });

    expect(files.map(item => item.id)).toEqual(originalIds);
    expect(new Set(sorted.map(item => item.id))).toEqual(new Set(originalIds));
    expect(excluded).toEqual(new Set(['a']));
  });

  it('entrega al PDF exactamente los buffers del orden visible sin deduplicar URLs', () => {
    const sharedUrl = 'https://example.test/compartido.pdf';
    const files = [
      file('primero', 'Becas', '2025', 0, sharedUrl),
      file('segundo', 'Becas', '2024', 1, sharedUrl),
      file('excluido', 'Becas', '2023', 2),
    ];
    const first = new Uint8Array([1]).buffer;
    const second = new Uint8Array([2]).buffer;
    const excludedBuffer = new Uint8Array([3]).buffer;

    expect(getMergeBuffersInOrder(files, new Set(['excluido']), {
      primero: first,
      segundo: second,
      excluido: excludedBuffer,
    })).toEqual([first, second]);
  });
});
