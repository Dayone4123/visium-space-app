import type { ProcurementVersion } from './procurementService';

export type ProcurementPresentation = 'cards' | 'list';
const preferences = new Map<string, ProcurementPresentation>();
const key = (account: string) => `vizium:procurement-presentation:${account}`;
export function readPresentation(account: string): ProcurementPresentation {
  try {
    const value = localStorage.getItem(key(account));
    if (value === 'cards' || value === 'list') return value;
  } catch { /* Storage may be unavailable; retain the page preference. */ }
  return preferences.get(account) || 'cards';
}
export function savePresentation(account: string, value: ProcurementPresentation) {
  preferences.set(account, value);
  try { localStorage.setItem(key(account), value); } catch { /* Page memory remains available. */ }
}
export function matchesProcurementSearch(version: ProcurementVersion, query: string) {
  const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
  const needle = normalize(query);
  const snapshot = version.procurement_snapshot;
  return !needle || normalize(snapshot.name).includes(needle) || snapshot.options.some(option => normalize(option.model).includes(needle));
}
