import { normalizeCategoryName } from '../config/academicHierarchy';

export const CATEGORY_ORDER_STORAGE_KEY = 'cv-pdf-unificador:category-order:v1';

export function parseStoredCategoryOrder(rawValue: string | null): string[] | null {
  if (!rawValue) return null;
  try {
    const parsed: unknown = JSON.parse(rawValue);
    if (!Array.isArray(parsed) || !parsed.every(value => typeof value === 'string')) return null;
    return Array.from(new Set(parsed.map(normalizeCategoryName).filter(Boolean)));
  } catch {
    return null;
  }
}

export function loadCategoryOrder(): string[] | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseStoredCategoryOrder(window.localStorage.getItem(CATEGORY_ORDER_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveCategoryOrder(categories: readonly string[]): void {
  if (typeof window === 'undefined') return;
  const normalized = Array.from(new Set(categories.map(normalizeCategoryName).filter(Boolean)));
  try {
    window.localStorage.setItem(CATEGORY_ORDER_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // La aplicación sigue usando el orden durante la sesión si el navegador bloquea localStorage.
  }
}

export function clearCategoryOrder(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CATEGORY_ORDER_STORAGE_KEY);
  } catch {
    // Restablecer el estado en memoria sigue siendo seguro.
  }
}
