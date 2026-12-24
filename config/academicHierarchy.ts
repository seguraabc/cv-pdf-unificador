export const ACADEMIC_CATEGORY_HIERARCHY = [
  'Formación de Posgrado',
  'Formación de Grado',
  'Becas',
  'Premios',
  'Investigación',
  'Artículos',
  'Libros',
  'Capítulos de libros',
  'Tesis',
  'Actas de Congresos',
  'Antecedentes en Docencia',
  'Jurado de Tesis',
  'Jurado de oposición y antecedentes',
  'Evaluación de trabajos en revistas de CYT',
  'Comités o Comisiones',
  'Membresías',
  'Grupo de Estudio',
  'Eventos científicos y técnicos',
  'Extensión y Tranferencia - Entrevistas',
  'Seminarios doctorales',
  'Seminarios de posgrado',
  'Cursos de capacitación',
  'Idiomas',
  'Otros antecedentes profesionales',
] as const;

export function normalizeCategoryName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function orderCategories(
  categories: readonly string[],
  preferredOrder: readonly string[] = ACADEMIC_CATEGORY_HIERARCHY,
): string[] {
  const positionByName = new Map<string, number>();
  preferredOrder.forEach((category, index) => {
    const key = normalizeCategoryName(category);
    if (!positionByName.has(key)) positionByName.set(key, index);
  });

  return categories
    .map((category, originalIndex) => ({
      category,
      originalIndex,
      rank: positionByName.get(normalizeCategoryName(category)),
    }))
    .sort((a, b) => {
      const rankA = a.rank ?? Number.POSITIVE_INFINITY;
      const rankB = b.rank ?? Number.POSITIVE_INFINITY;
      return rankA - rankB || a.originalIndex - b.originalIndex;
    })
    .map(({ category }) => category);
}

export function moveCategoryInOrder(
  categories: readonly string[],
  category: string,
  direction: 'up' | 'down',
): string[] {
  const next = [...categories];
  const index = next.indexOf(category);
  const targetIndex = direction === 'up' ? index - 1 : index + 1;

  if (index < 0 || targetIndex < 0 || targetIndex >= next.length) return next;
  [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
  return next;
}
