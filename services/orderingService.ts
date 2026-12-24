import { normalizeCategoryName } from '../config/academicHierarchy';
import { DocumentFile } from '../types';
import { compareCVDates } from './dateService';

export type SortCriteria = 'academico' | 'original' | 'fecha' | 'titulo' | 'manual';
export type SortDirection = 'asc' | 'desc';

interface SortDocumentFilesOptions {
  files: readonly DocumentFile[];
  criteria: SortCriteria;
  direction: SortDirection;
  categoryOrder: readonly string[];
  manualOrderIdsByCategory: Readonly<Record<string, readonly string[]>>;
}

export function sortDocumentFiles({
  files,
  criteria,
  direction,
  categoryOrder,
  manualOrderIdsByCategory,
}: SortDocumentFilesOptions): DocumentFile[] {
  const sorted = [...files];
  const categoryRank = new Map(
    categoryOrder.map((category, index) => [normalizeCategoryName(category), index]),
  );
  const manualRanks = new Map(Object.entries(manualOrderIdsByCategory).map(([category, ids]) => [
    normalizeCategoryName(category),
    new Map(ids.map((id, index) => [id, index])),
  ]));

  sorted.sort((left, right) => {
    if (criteria === 'manual') {
      const leftCategoryName = normalizeCategoryName(left.categoria);
      const rightCategoryName = normalizeCategoryName(right.categoria);
      const leftCategory = categoryRank.get(leftCategoryName) ?? Number.POSITIVE_INFINITY;
      const rightCategory = categoryRank.get(rightCategoryName) ?? Number.POSITIVE_INFINITY;
      const leftRank = manualRanks.get(leftCategoryName)?.get(left.id) ?? Number.POSITIVE_INFINITY;
      const rightRank = manualRanks.get(rightCategoryName)?.get(right.id) ?? Number.POSITIVE_INFINITY;
      return leftCategory - rightCategory
        || leftRank - rightRank
        || compareCVDates(left.fecha, right.fecha, 'desc')
        || left.originalIndex - right.originalIndex;
    }

    if (criteria === 'academico') {
      const leftCategoryName = normalizeCategoryName(left.categoria);
      const rightCategoryName = normalizeCategoryName(right.categoria);
      const leftCategory = categoryRank.get(leftCategoryName) ?? Number.POSITIVE_INFINITY;
      const rightCategory = categoryRank.get(rightCategoryName) ?? Number.POSITIVE_INFINITY;
      const leftRank = manualRanks.get(leftCategoryName)?.get(left.id) ?? Number.POSITIVE_INFINITY;
      const rightRank = manualRanks.get(rightCategoryName)?.get(right.id) ?? Number.POSITIVE_INFINITY;
      return leftCategory - rightCategory
        || leftRank - rightRank
        || compareCVDates(left.fecha, right.fecha, 'desc')
        || left.originalIndex - right.originalIndex;
    }

    if (criteria === 'fecha') {
      return compareCVDates(left.fecha, right.fecha, direction)
        || left.originalIndex - right.originalIndex;
    }

    if (criteria === 'titulo') {
      const comparison = left.label.localeCompare(right.label, 'es', { sensitivity: 'base' });
      return (direction === 'asc' ? comparison : -comparison)
        || left.originalIndex - right.originalIndex;
    }

    const comparison = left.originalIndex - right.originalIndex;
    return direction === 'asc' ? comparison : -comparison;
  });

  return sorted;
}

export function getMergeBuffersInOrder(
  files: readonly DocumentFile[],
  excludedFileIds: ReadonlySet<string>,
  downloadedBuffers: Readonly<Record<string, ArrayBuffer>>,
): ArrayBuffer[] {
  return files
    .filter(file => !excludedFileIds.has(file.id))
    .map(file => downloadedBuffers[file.id])
    .filter((buffer): buffer is ArrayBuffer => Boolean(buffer));
}
