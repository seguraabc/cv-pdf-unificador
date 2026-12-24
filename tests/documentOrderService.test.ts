import { describe, expect, it } from 'vitest';
import { mergeDocumentOrder, moveVisibleDocument } from '../services/documentOrderService';

describe('orden permanente de documentos por categoría', () => {
  it('conserva el orden guardado e incorpora documentos nuevos al final', () => {
    expect(mergeDocumentOrder(['pdf-b', 'pdf-a'], ['pdf-a', 'pdf-b', 'pdf-nuevo']))
      .toEqual(['pdf-b', 'pdf-a', 'pdf-nuevo']);
  });

  it('reordena sólo los PDF visibles y conserva el analítico oculto del mismo antecedente', () => {
    expect(moveVisibleDocument({
      savedOrderIds: ['titulo-a', 'analitico-a', 'titulo-b'],
      visibleOrderIds: ['titulo-a', 'titulo-b'],
      allDocumentIds: ['titulo-a', 'analitico-a', 'titulo-b'],
      documentId: 'titulo-b',
      direction: 'up',
    })).toEqual(['titulo-b', 'analitico-a', 'titulo-a']);
  });

  it('no permite atravesar el límite de la categoría visible', () => {
    expect(moveVisibleDocument({
      savedOrderIds: ['pdf-a', 'pdf-b'],
      visibleOrderIds: ['pdf-a', 'pdf-b'],
      allDocumentIds: ['pdf-a', 'pdf-b'],
      documentId: 'pdf-a',
      direction: 'up',
    })).toBeNull();
  });
});
