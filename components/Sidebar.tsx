
import React from 'react';
import { TABS } from '../constants';
import { TabId, User, UserRole } from '../types';
import { LogOut, X, Moon, Sun, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Logo } from './Logo';
import { EclipseGlyph } from './ui/EclipseGlyph';
import { UnreadBadge } from './UnreadBadge';
import { canViewProjectTab } from '../services/orgPermissions';

interface SidebarProps {
  evening: boolean;
  onTheme: () => void;
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  onLogout: () => void;
  isOpen: boolean;
  onClose: () => void;
  userRole: string;
  unreadCount?: number; // Kept for backward compatibility if needed
  user?: User;
  projectId?: string; // New prop for UnreadBadge
}

export const Sidebar: React.FC<SidebarProps> = ({
  evening, onTheme, activeTab,
  onTabChange,
  onLogout,
  isOpen,
  onClose,
  userRole,
  unreadCount = 0,
  user,
  projectId
}) => {

  const [compact, setCompact] = React.useState(false);
  const visibleTabs = TABS.filter((tab) => canViewProjectTab(user, tab.id));

  const getRoleLabel = () => {
    switch (userRole) {
      case UserRole.ADMIN: return 'АДМИНИСТРАТОРА';
      case UserRole.DESIGNER: return 'ДИЗАЙНЕРА';
      case UserRole.CLIENT: return 'КЛИЕНТА';
      default: return 'ГОСТЯ';
    }
  };

  return (
    <>
      {/* Mobile Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-brand-900/30 z-[1001] lg:hidden backdrop-blur-sm"
          onClick={onClose}
        />
      )}

      {/* Sidebar Container */}
      <aside
        data-tone={evening ? 'evening' : 'day'}
        data-compact={compact}
        data-open={isOpen}
        onKeyDown={e => { if (isOpen && e.key === 'Escape') onClose(); }}
        className={`
          vz-rail fixed top-0 left-0 bottom-0 z-[1002] w-[270px] bg-[#FDFCFB] border-r border-brand-200/50
          flex flex-col h-full 
          transform transition-transform duration-400 ease-[cubic-bezier(0.22,1,0.36,1)]
          lg:static lg:translate-x-0 lg:z-auto lg:h-full lg:w-[236px]
          ${isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}
        `}
      >
        {/* Header Area - Increased padding for deep notches on iPhone */}
        <div className="flex flex-col items-center justify-center pb-4 pt-[calc(2.2rem+env(safe-area-inset-top,0px))] relative flex-shrink-0">
          <button
            aria-label="Закрыть меню" onClick={onClose}
            className="lg:hidden absolute top-[calc(1.2rem+env(safe-area-inset-top,0px))] right-4 text-brand-400 hover:text-brand-700 p-1 transition-colors"
          >
            <X size={20} />
          </button>

          <button type="button" className="vz-fold hidden lg:grid" onClick={() => setCompact(value => !value)}
            aria-expanded={!compact} aria-label={compact ? 'Развернуть меню' : 'Свернуть меню'}>
            {compact ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}
          </button>
          <div className="vz-brand flex flex-col items-center text-center px-2">
            <Logo className="h-[4.2rem] md:h-[4.8rem] w-auto max-w-[176px]" />
          </div>
        </div>

        {/* Navigation - Ultra-compact spacing to fit all tabs */}
        <nav aria-label="Разделы проекта" className="relative flex-1 overflow-y-auto py-3 space-y-1 scrollbar-hide px-3">
          {visibleTabs.some(t => t.id === activeTab) &&
            <span aria-hidden="true" className="vz-track" style={{transform: `translateY(${visibleTabs.findIndex(t => t.id === activeTab) * 44}px)`}}/>}
          {visibleTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-current={activeTab === tab.id ? 'page' : undefined}
              title={tab.id === TabId.CONTACT && (userRole === UserRole.DESIGNER || userRole === UserRole.ADMIN)
                ? 'Связь с клиентом' : tab.label}
              onClick={() => {
                onTabChange(tab.id);
                if (window.innerWidth < 1024) onClose();
              }}
              className={`
                flex items-center justify-between w-full px-3 py-2.5 text-[14px] font-medium transition-colors duration-200 rounded-lg group cursor-pointer
                ${activeTab === tab.id
                  ? 'bg-brand-800 text-white shadow-sm hover:bg-brand-700'
                  : 'text-brand-600 hover:bg-brand-100 hover:text-brand-800'}
              `}
            >
              <div className="flex items-center gap-3 min-w-0 overflow-hidden flex-1">
                <span className={`flex-shrink-0 transition-colors ${activeTab === tab.id ? 'text-white' : 'text-brand-400 group-hover:text-brand-600'}`}>
                  {React.cloneElement(tab.icon as React.ReactElement<any>, { size: 18 })}
                </span>
                <span className="truncate tracking-[-.01em]">
                  {tab.id === TabId.CONTACT && (userRole === UserRole.DESIGNER || userRole === UserRole.ADMIN)
                    ? 'Связь с клиентом'
                    : tab.label}
                </span>
              </div>

              {tab.id === TabId.CONTACT && user && projectId && (
                <UnreadBadge projectId={projectId} currentUserId={user.id} />
              )}
            </button>
          ))}
        </nav>

        {/* Footer Area - Fixed at bottom with safe area */}
        <div className="mt-auto flex-shrink-0 pb-[calc(1.5rem+var(--vz-safe-bottom))]">
          <div className="vz-foot px-6 pt-4 pb-2 text-center">
            <div className="vz-tone" role="group" aria-label="Тема кабинета" data-evening={evening}>
              <button type="button" aria-pressed={!evening} onClick={() => { if (evening) onTheme(); }}>
                <Sun size={16} aria-hidden="true" /> День
              </button>
              <button type="button" aria-pressed={evening} onClick={() => { if (!evening) onTheme(); }}>
                <Moon size={16} aria-hidden="true" /> Вечер
              </button>
            </div>
            <button type="button" className="vz-compact-tone vz-eclipse-toggle" aria-label="Вечерняя тема кабинета" aria-pressed={evening} onClick={onTheme}>
              <EclipseGlyph evening={evening} />
            </button>
            <div className="text-[9px] uppercase tracking-[0.2em] text-brand-400 font-medium mb-1">
              КАБИНЕТ
            </div>
            <div className="text-xs font-medium text-brand-800 leading-none tracking-[0.1em] uppercase">
              {getRoleLabel()}
            </div>

            <button
              aria-label="Выйти" onClick={onLogout}
              className="w-full flex items-center justify-center gap-2 py-2.5 mt-4 text-brand-500 hover:text-brand-800 hover:bg-brand-100 rounded-full transition-colors duration-200 text-[10px] font-medium uppercase tracking-[0.12em] border border-brand-200/60 hover:border-brand-300"
            >
              <LogOut size={14} />
              <span>Выйти</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
