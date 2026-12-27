import type { ProcurementOption, ProcurementSnapshot, ProcurementVersion } from './procurementService';

export const money = (kopecks: bigint) => `${(kopecks / 100n).toLocaleString('ru-RU')}${kopecks % 100n ? ',' + String(kopecks % 100n).padStart(2, '0') : ''} ₽`;
// Prices are limited to two decimals and quantities to three by the server.
export function positionCost(quantity: number, price: number | null): bigint | null {
  if (price === null) return null;
  const priceCents = BigInt(Math.round(price * 100));
  const thousandths = BigInt(Math.round(quantity * 1000));
  return (priceCents * thousandths + 500n) / 1000n;
}
export function calculation(v: ProcurementVersion): { option: ProcurementOption | undefined; cost: bigint | null; needsChoice: boolean } {
  const s = v.procurement_snapshot;
  const approved = v.decision_status === 'approved';
  const id = approved ? v.procurement_option_id : v.procurement_calc_option_id;
  const option = s.options.find(o => o.id === id) || (!approved && s.options.length === 1 ? s.options[0] : undefined);
  return { option, cost: option ? positionCost(s.quantity, option.price) : null, needsChoice: !option };
}
export function budgetRows(versions: ProcurementVersion[]) {
  const byFile = new Map<string, ProcurementVersion[]>();
  for (const v of versions) byFile.set(v.file_id, [...(byFile.get(v.file_id) || []), v]);
  const current: ProcurementVersion[] = [], drafts: ProcurementVersion[] = [];
  for (const rows of byFile.values()) {
    rows.sort((a,b) => b.sequence_no - a.sequence_no);
    const draft = rows[0]?.review_state === 'DRAFT' ? rows[0] : undefined;
    if (draft) drafts.push(draft);
    const sent = rows.find(v => v.review_state !== 'DRAFT');
    if (sent) current.push(sent);
  }
  return { current, drafts };
}
export function totals(rows: ProcurementVersion[]) {
  let known = 0n, approved = 0n, unknown = 0, choices = 0;
  for (const v of rows) {
    const c = calculation(v);
    if (c.needsChoice) choices++;
    else if (c.cost === null) unknown++;
    else { known += c.cost; if (v.decision_status === 'approved') approved += c.cost; }
  }
  return { known, approved, unknown, choices };
}
export function sortPositions(rows: ProcurementVersion[], order: string) {
  return [...rows].sort((a,b) => {
    if (order === 'new') return (b.uploaded_at || '').localeCompare(a.uploaded_at || '');
    if (order === 'az' || order === 'za') return a.procurement_snapshot.name.localeCompare(b.procurement_snapshot.name, 'ru') * (order === 'za' ? -1 : 1);
    const x = calculation(a).cost, y = calculation(b).cost;
    if (x === null) return y === null ? 0 : 1;
    if (y === null) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * (order === 'cost-desc' ? -1 : 1);
  });
}
export function reusedOption(v: ProcurementVersion, o: ProcurementOption): ProcurementOption {
  return { ...structuredClone(o), id: crypto.randomUUID(), reuseVersionId: v.id, reuseOptionId: o.id };
}
export function reuseSnapshot(v: ProcurementVersion, o: ProcurementOption, room: Pick<ProcurementSnapshot, 'room' | 'roomId'>, quantity: number): ProcurementSnapshot {
  return { name: v.procurement_snapshot.name, ...room, quantity, unit: v.procurement_snapshot.unit, options: [reusedOption(v,o)], priceNeedsReview: true };
}
