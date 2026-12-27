import React, { createContext, useContext, useEffect, useRef, useState } from 'react';

const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

const useHoverMenu = (closeDelay = 140) => {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);

  const cancel = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const enter = () => {
    cancel();
    setOpen(true);
  };

  const leave = () => {
    cancel();
    timer.current = window.setTimeout(() => setOpen(false), closeDelay);
  };

  useEffect(() => () => cancel(), []);

  return { open, setOpen, enter, leave };
};

type MenuGroupValue = {
  active: string | null;
  open: (id: string) => void;
  scheduleClose: () => void;
};

const MenuGroupContext = createContext<MenuGroupValue | null>(null);

export const HoverMenuGroup: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [active, setActive] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const cancel = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const open = (id: string) => {
    cancel();
    setActive(id);
  };

  const scheduleClose = () => {
    cancel();
    timer.current = window.setTimeout(() => setActive(null), 120);
  };

  useEffect(() => () => cancel(), []);

  return (
    <MenuGroupContext.Provider value={{ active, open, scheduleClose }}>
      {children}
    </MenuGroupContext.Provider>
  );
};

const panelClass = (open: boolean, origin: 'left' | 'right', nested = false) =>
  `min-w-[15.5rem] ${nested ? 'bg-brand-50' : 'bg-white'} border border-brand-100 shadow-xl rounded-sm py-1.5 ` +
  `${origin === 'right' ? 'origin-top-right' : 'origin-top-left'} ` +
  `motion-reduce:transition-none motion-reduce:transform-none ` +
  (open
    ? 'visible opacity-100 translate-y-0 scale-100 pointer-events-auto transition-[opacity,transform] duration-150'
    : 'invisible opacity-0 translate-y-1 scale-[0.98] pointer-events-none duration-0');

interface HoverMenuProps {
  id?: string;
  label: React.ReactNode;
  children: React.ReactNode;
  align?: 'left' | 'right';
  className?: string;
  buttonClassName?: string;
  openClassName?: string;
  ariaLabel?: string;
}

export const HoverMenu: React.FC<HoverMenuProps> = ({
  id,
  label,
  children,
  align = 'left',
  className = '',
  buttonClassName = '',
  openClassName = '',
  ariaLabel,
}) => {
  const group = useContext(MenuGroupContext);
  const local = useHoverMenu();
  const open = group && id ? group.active === id : local.open;

  const enter = () => {
    if (group && id) group.open(id);
    else local.enter();
  };

  const leave = () => {
    if (group) group.scheduleClose();
    else local.leave();
  };

  return (
    <div
      className={`relative ${className}`}
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={enter}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) leave();
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={ariaLabel}
        onClick={(event) => {
          event.preventDefault();
          if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
          if (group && id) {
            if (open) group.scheduleClose();
            else group.open(id);
            return;
          }
          local.setOpen((value) => !value);
        }}
        className={`${buttonClassName} ${open ? openClassName : ''} cursor-pointer`}
        style={{ transitionTimingFunction: EASE }}
      >
        {label}
      </button>
      <div
        className={`absolute top-full z-[1200] pt-2 ${align === 'right' ? 'right-0' : 'left-0'} ${open ? '' : 'pointer-events-none'}`}
        aria-hidden={!open}
      >
        <div role="menu" className={panelClass(open, align === 'right' ? 'right' : 'left')} style={{ transitionTimingFunction: EASE }}>
          {children}
        </div>
      </div>
    </div>
  );
};

export const menuItemClass =
  'w-full text-left px-4 py-2.5 flex items-center gap-3 text-brand-800 hover:bg-brand-50 hover:text-brand-900 transition-colors duration-150 cursor-pointer';

export const menuNestedItemClass =
  'w-full text-left px-4 py-2 flex items-center gap-3 text-brand-400 hover:bg-white hover:text-brand-800 transition-colors duration-150';

export const menuItemLabelClass =
  'text-[13px] font-medium tracking-normal normal-case text-brand-500';

export const menuBranchLabelClass =
  'text-[13px] font-bold uppercase tracking-widest';

export const menuNestedLabelClass =
  'text-[12px] font-medium tracking-normal normal-case text-brand-400';

interface HoverSubmenuProps {
  label: string;
  children: React.ReactNode;
  flyout?: 'left' | 'right';
}

export const HoverSubmenu: React.FC<HoverSubmenuProps> = ({ label, children, flyout = 'left' }) => {
  const { open, setOpen, enter, leave } = useHoverMenu(80);

  return (
    <div className="relative" onMouseEnter={enter} onMouseLeave={leave}>
      <button
        type="button"
        role="menuitem"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={(event) => {
          event.preventDefault();
          if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
            setOpen((value) => !value);
          }
        }}
        className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors duration-150 ${
          open ? 'bg-brand-50' : 'hover:bg-brand-50'
        }`}
      >
        {flyout === 'left' && (
          <span className="text-xs text-brand-300" aria-hidden>
            ‹
          </span>
        )}
        <span className={`${menuBranchLabelClass} flex-1 text-brand-400`}>
          {label}
        </span>
        {flyout === 'right' && (
          <span className="text-xs text-brand-300" aria-hidden>
            ›
          </span>
        )}
      </button>
      <div
        className={`absolute top-0 z-[1210] ${flyout === 'left' ? 'right-full pr-1.5' : 'left-full pl-1.5'} ${open ? '' : 'pointer-events-none'}`}
        aria-hidden={!open}
      >
        <div role="menu" className={`${panelClass(open, flyout === 'left' ? 'right' : 'left', true)} max-h-[70vh] overflow-y-auto`}>
          {children}
        </div>
      </div>
    </div>
  );
};
