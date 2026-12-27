export type ProcurementUnit = 'шт.' | 'комплект' | 'м' | 'пог. м' | 'м²';
export const wholeUnit = (unit: ProcurementUnit) => unit === 'шт.' || unit === 'комплект';
export function parseQuantity(raw: string, unit: ProcurementUnit): { value: number | null; error: string } {
  const text = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(text)) return { value: null, error: 'Введите положительное число, например 1 или 1,5.' };
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0 || value > 1000000) return { value: null, error: 'Количество должно быть больше 0 и не больше 1 000 000.' };
  if (wholeUnit(unit) && !Number.isInteger(value)) return { value: null, error: 'Для этой единицы укажите целое количество: 1, 2, 3…' };
  if ((text.split('.')[1]?.length || 0) > 3) return { value: null, error: 'Допускается не больше трёх знаков после запятой.' };
  return { value, error: '' };
}
