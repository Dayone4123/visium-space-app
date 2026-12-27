import React, { createContext, useContext, useLayoutEffect, useState } from 'react';

const storageKey = 'vizium-cabinet-tone';
const CabinetTheme = createContext({ evening: false, toggleTheme: () => {} });

function readEvening() {
  try { return window.localStorage.getItem(storageKey) === 'evening'; }
  catch { return false; }
}

export const CabinetThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [evening, setEvening] = useState(readEvening);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.vzTheme = evening ? 'evening' : 'day';
    try { window.localStorage.setItem(storageKey, evening ? 'evening' : 'day'); } catch { /* Storage is optional. */ }
    return () => { delete root.dataset.vzTheme; };
  }, [evening]);
  return <CabinetTheme.Provider value={{ evening, toggleTheme: () => setEvening(value => !value) }}>{children}</CabinetTheme.Provider>;
};

export const useCabinetTheme = () => useContext(CabinetTheme);
