import { describe, expect, it } from 'vitest';
import { parseStoredCategoryOrder } from '../services/categoryOrderService';

describe('persistencia local del orden de categorías', () => {
  it('valida y normaliza el contenido almacenado', () => {
    expect(parseStoredCategoryOrder('["Formación de Grado","Idiomas","idiomas"]')).toEqual([
      'FORMACION DE GRADO',
      'IDIOMAS',
    ]);
  });

  it('ignora contenido inválido', () => {
    expect(parseStoredCategoryOrder('{"orden":[]}')).toBeNull();
    expect(parseStoredCategoryOrder('no-json')).toBeNull();
    expect(parseStoredCategoryOrder(null)).toBeNull();
  });
});
