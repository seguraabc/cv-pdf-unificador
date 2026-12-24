import { describe, expect, it } from 'vitest';
import {
  ACADEMIC_CATEGORY_HIERARCHY,
  moveCategoryInOrder,
  normalizeCategoryName,
  orderCategories,
} from '../config/academicHierarchy';

describe('jerarquía académica', () => {
  it('ordena las 24 categorías según la jerarquía configurada', () => {
    const input = [...ACADEMIC_CATEGORY_HIERARCHY].reverse();
    expect(orderCategories(input)).toEqual(ACADEMIC_CATEGORY_HIERARCHY);
  });

  it('compara nombres normalizados pero conserva los valores originales', () => {
    const input = ['ARTICULOS', 'Formación de grado', 'Categoría propia'];
    expect(orderCategories(input)).toEqual([
      'Formación de grado',
      'ARTICULOS',
      'Categoría propia',
    ]);
    expect(normalizeCategoryName('  Formación   de Grado ')).toBe('FORMACION DE GRADO');
  });

  it('mantiene categorías desconocidas al final y en orden estable', () => {
    const input = ['Nueva B', 'Idiomas', 'Nueva A', 'Becas'];
    expect(orderCategories(input)).toEqual(['Becas', 'Idiomas', 'Nueva B', 'Nueva A']);
  });

  it('permite orden manual y restablecimiento académico sin mutar el origen', () => {
    const source = ['Becas', 'Premios', 'Idiomas'];
    const moved = moveCategoryInOrder(source, 'Idiomas', 'up');

    expect(moved).toEqual(['Becas', 'Idiomas', 'Premios']);
    expect(source).toEqual(['Becas', 'Premios', 'Idiomas']);
    expect(orderCategories(moved)).toEqual(['Becas', 'Premios', 'Idiomas']);
  });
});
