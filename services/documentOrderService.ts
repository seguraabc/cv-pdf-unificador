import { normalizeCategoryName } from '../config/academicHierarchy';
import { DocumentFile } from '../types';
import { compareCVDates } from './dateService';

export type DocumentOrderByCategory = Record<string, string[]>;

export function mergeDocumentOrder(
  savedOrderIds: readonly string[],
  allDocumentIds: readonly string[],
): string[] {
  const known = new Set(allDocumentIds);
  const result = savedOrderIds.filter(id => known.has(id));
  const present = new Set(result);
  allDocumentIds.forEach(id => {
    if (!present.has(id)) {
      present.add(id);
      result.push(id);
    }
  });
  return result;
}

export function moveVisibleDocument({
  savedOrderIds,
  visibleOrderIds,
  allDocumentIds,
  documentId,
  direction,
}: {
  savedOrderIds: readonly string[];
  visibleOrderIds: readonly string[];
  allDocumentIds: readonly string[];
  documentId: string;
  direction: 'up' | 'down';
}): string[] | null {
  const visible = [...visibleOrderIds];
  const index = visible.indexOf(documentId);
  const swapIndex = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || swapIndex < 0 || swapIndex >= visible.length) return null;
  [visible[index], visible[swapIndex]] = [visible[swapIndex], visible[index]];

  const baseline = mergeDocumentOrder(savedOrderIds, allDocumentIds);
  const visibleSet = new Set(visible);
  let cursor = 0;
  const merged = baseline.map(id => visibleSet.has(id) ? visible[cursor++] : id);
  return cursor === visible.length
    ? merged
    : [...visible, ...baseline.filter(id => !visibleSet.has(id))];
}

export function chronologicalDocumentIds(files: readonly DocumentFile[]): string[] {
  return [...files].sort((left, right) => (
    compareCVDates(left.fecha, right.fecha, 'desc')
    || left.originalIndex - right.originalIndex
  )).map(file => file.id);
}

export function orderKey(category: string): string {
  return normalizeCategoryName(category);
}
