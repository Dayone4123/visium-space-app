import React from 'react';
import { Search, X } from 'lucide-react';

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

export const normalizeSearchText = (value: unknown) =>
  String(value ?? '').trim().toLocaleLowerCase('ru-RU');

export const matchesSearch = (query: string, values: unknown[]) => {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return true;
  return values.some((value) => normalizeSearchText(value).includes(normalizedQuery));
};

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChange,
  placeholder = 'Поиск',
  className = '',
}) => (
  <label className={`relative block w-full sm:max-w-sm ${className}`}>
    <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
    <input
      type="search"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="w-full rounded-md border border-subtle bg-white py-2.5 pl-9 pr-9 text-sm text-slate-800 shadow-sm outline-none transition-colors placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        aria-label="Очистить поиск"
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
      >
        <X size={14} />
      </button>
    )}
  </label>
);
