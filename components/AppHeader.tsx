import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Cookie, LifeBuoy, Menu, Shield, X } from 'lucide-react';
import { User, UserRole } from '../types';
import { maxBotUrl } from '../constants';
import { useChatInbox } from '../services/chatInboxStore';
import { KNOWLEDGE_NAV } from '../data/knowledgeNav';
import { Avatar } from './Avatar';
import { Logo } from './Logo';
import { openCookieSettings } from './StrictCookieConsent';
import { SupportMailtoLink } from './ui/SupportMailtoLink';
import { NotificationCenter } from './NotificationCenter';
import { useCabinetTheme } from './CabinetTheme';
import { EclipseGlyph } from './ui/EclipseGlyph';
import {
  HoverMenu,
  HoverMenuGroup,
  HoverSubmenu,
  menuBranchLabelClass,
  menuItemClass,
  menuItemLabelClass,
  menuNestedItemClass,
  menuNestedLabelClass,
} from './ui/HoverMenu';

const tabClass =
  'flex items-center px-3 py-1.5 text-[14px] font-medium tracking-tight min-h-[44px] text-brand-400 hover:text-brand-900 transition-colors duration-150 ease-out cursor-pointer';
const tabOpenClass = 'text-brand-900';
const projectsTabClass =
  'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[14px] font-medium tracking-tight min-h-[44px] text-brand-800 border border-brand-100 hover:text-brand-900 transition-colors duration-150 ease-out active:scale-[0.97] cursor-pointer';

interface AppHeaderProps {
  user: User;
  inProject: boolean;
  showProjectsNav?: boolean;
  onOpenProfile: () => void;
  onOpenSupportChat: () => void;
  onOpenKnowledge: (docId?: number) => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  user,
  inProject,
  showProjectsNav = true,
  onOpenProfile,
  onOpenSupportChat,
  onOpenKnowledge,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const inbox = useChatInbox();
  const { evening, toggleTheme } = useCabinetTheme();
  const currentProjectId = location.pathname.startsWith('/project/') ? location.pathname.split('/')[2] : null;
  const inboxBadge = user.role === UserRole.DESIGNER && inProject
    ? Object.entries(inbox.unreadByProject).reduce((sum, [id, count]) => (
      id === currentProjectId ? sum : sum + (Number(count) || 0)
    ), 0)
    : 0;
  const [mobileOpen, setMobileOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [mobileOpen]);

  useEffect(() => {
    setMobileOpen(false);
  }, [inProject]);

  const goProjects = () => {
    setMobileOpen(false);
    navigate('/');
  };

  const openKnowledge = (id?: number) => {
    setMobileOpen(false);
    onOpenKnowledge(id);
  };

  return (
    <header
      ref={headerRef}
      className="vz-header bg-white px-4 lg:px-6 h-[60px] flex-shrink-0 sticky top-0 z-[1000] flex items-center"
    >
      <button
        type="button"
        onClick={goProjects}
        className="flex items-center shrink-0"
        aria-label="На главную"
      >
        <Logo iconOnly className="h-8 w-8" />
      </button>

      {inProject && showProjectsNav && (
        <button
          type="button"
          onClick={goProjects}
          className="lg:hidden flex items-center gap-2 px-2.5 py-1.5 rounded-full text-brand-400 hover:text-brand-900 hover:bg-brand-50 transition-colors duration-150 active:scale-[0.97]"
        >
          <ArrowLeft size={16} />
          <span className="text-[13px] font-medium">К проектам</span>
          {inboxBadge > 0 && (
            <span className="min-w-[1rem] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
              {inboxBadge > 99 ? '99+' : inboxBadge}
            </span>
          )}
        </button>
      )}

      <div className="vz-header-actions ml-auto flex items-center gap-1 lg:gap-1 min-w-0">
        <HoverMenuGroup>
        <nav className="hidden lg:flex items-center gap-0.5" aria-label="Основное меню">
          {inProject && showProjectsNav && (
            <button
              type="button"
              onClick={goProjects}
              className={projectsTabClass}
              aria-label="Назад к проектам"
            >
              <ArrowLeft size={12} strokeWidth={2.25} />
              Проекты
              {inboxBadge > 0 && (
                <span className="min-w-[1rem] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                  {inboxBadge > 99 ? '99+' : inboxBadge}
                </span>
              )}
            </button>
          )}

          <HoverMenu
            id="support"
            align="right"
            label="Поддержка"
            buttonClassName={tabClass}
            openClassName={tabOpenClass}
          >
            <button
              type="button"
              role="menuitem"
              className={menuItemClass}
              onClick={onOpenSupportChat}
            >
              <LifeBuoy size={15} className="text-brand-400 shrink-0" />
              <span className={menuItemLabelClass}>Центр поддержки</span>
            </button>
            <a
              href={maxBotUrl}
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              className={menuItemClass}
            >
              <img src="/max-logo.svg" alt="" className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
              <span className={menuItemLabelClass}>MAX-бот</span>
            </a>
            <SupportMailtoLink role="menuitem" className={menuItemClass} />
          </HoverMenu>

          <HoverMenu
            id="knowledge"
            align="right"
            label="База знаний"
            buttonClassName={tabClass}
            openClassName={tabOpenClass}
          >
            <HoverSubmenu label="Для дизайнера">
              {KNOWLEDGE_NAV.designer.map((article) => (
                <button
                  key={`d-${article.id}`}
                  type="button"
                  role="menuitem"
                  className={menuNestedItemClass}
                  onClick={() => openKnowledge(article.id)}
                >
                  <span className={menuNestedLabelClass}>{article.label}</span>
                </button>
              ))}
            </HoverSubmenu>
            <HoverSubmenu label="Для клиента">
              {KNOWLEDGE_NAV.client.map((article) => (
                <button
                  key={`c-${article.id}`}
                  type="button"
                  role="menuitem"
                  className={menuNestedItemClass}
                  onClick={() => openKnowledge(article.id)}
                >
                  <span className={menuNestedLabelClass}>{article.label}</span>
                </button>
              ))}
            </HoverSubmenu>
          </HoverMenu>

          <HoverMenu
            id="docs"
            align="right"
            label="Документы"
            buttonClassName={tabClass}
            openClassName={tabOpenClass}
          >
            <Link to="/privacy" role="menuitem" className={menuItemClass}>
              <span className={menuItemLabelClass}>Политика в отношении обработки персональных данных</span>
            </Link>
            <Link to="/terms" role="menuitem" className={menuItemClass}>
              <span className={menuItemLabelClass}>Пользовательское соглашение</span>
            </Link>
            <button
              type="button"
              role="menuitem"
              className={menuItemClass}
              onClick={openCookieSettings}
            >
              <Cookie size={15} className="text-brand-400 shrink-0" aria-hidden="true" />
              <span className={menuItemLabelClass}>Настройки cookie</span>
            </button>
          </HoverMenu>
        </nav>
        </HoverMenuGroup>

        <button
          type="button"
          className={`vz-header-mobile-menu lg:hidden ${tabClass}`}
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? 'Закрыть меню' : 'Открыть меню'}
          onClick={() => setMobileOpen((value) => !value)}
        >
          {mobileOpen ? <X size={14} /> : <Menu size={14} />}
        </button>

        <div className="w-px h-5 bg-brand-100 mx-1 lg:mx-2" aria-hidden />

        {user.role === UserRole.ADMIN && (
          <span className="vz-admin-role hidden md:flex items-center gap-1">
            <Shield size={13} /> Администратор
          </span>
        )}

        {!inProject && (
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Вечерняя тема кабинета"
            aria-pressed={evening}
            title={evening ? 'Переключить на дневной режим' : 'Переключить на вечерний режим'}
            className="vz-eclipse-toggle inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <EclipseGlyph evening={evening} />
            <span className="hidden lg:inline text-xs font-medium">{evening ? 'Вечер' : 'День'}</span>
          </button>
        )}

        <NotificationCenter key={user.id} user={user} />

        <button
          type="button"
          onClick={onOpenProfile}
          aria-label="Открыть профиль"
          className="vz-profile-control flex shrink-0 items-center gap-2 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <Avatar url={user.avatarUrl} name={user.name} ownerId={user.id} size="lg" className="vz-header-avatar" />
          <span className="text-xs font-medium hidden md:block max-w-[10rem] truncate">{user.name}</span>
        </button>
      </div>

      {mobileOpen && (
        <div className="vz-header-mobile-panel lg:hidden absolute left-0 right-0 top-full z-[1200] border-t border-brand-100 bg-white shadow-xl max-h-[min(70vh,28rem)] overflow-y-auto">
          <MobileServiceMenu onClose={() => setMobileOpen(false)} onOpenSupportChat={onOpenSupportChat} onOpenKnowledge={onOpenKnowledge} />
        </div>
      )}
    </header>
  );
};

export const MobileServiceMenu: React.FC<{
  onClose: () => void;
  onOpenSupportChat: () => void;
  onOpenKnowledge: (docId?: number) => void;
}> = ({ onClose, onOpenSupportChat, onOpenKnowledge }) => {
  const [mobileSection, setMobileSection] = useState<'support' | 'knowledge' | 'docs' | null>(null);
  const [mobileKnowledge, setMobileKnowledge] = useState<'designer' | 'client' | null>(null);
  const openKnowledge = (id?: number) => { onClose(); onOpenKnowledge(id); };
  return (
          <div className="vz-mobile-service-menu py-2">
            <MobileAccordion
              label="Поддержка"
              open={mobileSection === 'support'}
              onToggle={() => setMobileSection((value) => (value === 'support' ? null : 'support'))}
            >
              <button type="button" className={menuItemClass} onClick={() => { onClose(); onOpenSupportChat(); }}>
                <LifeBuoy size={15} className="text-brand-400" />
                <span className={menuItemLabelClass}>Центр поддержки</span>
              </button>
              <a
                href={maxBotUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={menuItemClass}
                onClick={() => onClose()}
              >
                <img src="/max-logo.svg" alt="" className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
                <span className={menuItemLabelClass}>MAX-бот</span>
              </a>
              <SupportMailtoLink className={menuItemClass} onNavigate={() => onClose()} />
            </MobileAccordion>

            <MobileAccordion
              label="База знаний"
              open={mobileSection === 'knowledge'}
              onToggle={() => setMobileSection((value) => (value === 'knowledge' ? null : 'knowledge'))}
            >
              <button
                type="button"
                className={`${menuItemClass} justify-between ${mobileKnowledge === 'designer' ? 'bg-brand-50' : ''}`}
                onClick={() => setMobileKnowledge((value) => (value === 'designer' ? null : 'designer'))}
              >
                <span className={`${menuBranchLabelClass} text-brand-400`}>
                  Для дизайнера
                </span>
                <ChevronDown
                  size={14}
                  className={`text-brand-300 shrink-0 transition-transform duration-150 ${mobileKnowledge === 'designer' ? 'rotate-180' : ''}`}
                />
              </button>
              {mobileKnowledge === 'designer' && KNOWLEDGE_NAV.designer.map((article) => (
                <button
                  key={`md-${article.id}`}
                  type="button"
                  className={`${menuNestedItemClass} pl-7`}
                  onClick={() => openKnowledge(article.id)}
                >
                  <span className={menuNestedLabelClass}>{article.label}</span>
                </button>
              ))}
              <button
                type="button"
                className={`${menuItemClass} justify-between ${mobileKnowledge === 'client' ? 'bg-brand-50' : ''}`}
                onClick={() => setMobileKnowledge((value) => (value === 'client' ? null : 'client'))}
              >
                <span className={`${menuBranchLabelClass} text-brand-400`}>
                  Для клиента
                </span>
                <ChevronDown
                  size={14}
                  className={`text-brand-300 shrink-0 transition-transform duration-150 ${mobileKnowledge === 'client' ? 'rotate-180' : ''}`}
                />
              </button>
              {mobileKnowledge === 'client' && KNOWLEDGE_NAV.client.map((article) => (
                <button
                  key={`mc-${article.id}`}
                  type="button"
                  className={`${menuNestedItemClass} pl-7`}
                  onClick={() => openKnowledge(article.id)}
                >
                  <span className={menuNestedLabelClass}>{article.label}</span>
                </button>
              ))}
            </MobileAccordion>

            <MobileAccordion
              label="Документы"
              open={mobileSection === 'docs'}
              onToggle={() => setMobileSection((value) => (value === 'docs' ? null : 'docs'))}
            >
              <Link to="/privacy" className={menuItemClass} onClick={() => onClose()}>
                <span className={menuItemLabelClass}>Политика в отношении обработки персональных данных</span>
              </Link>
              <Link to="/terms" className={menuItemClass} onClick={() => onClose()}>
                <span className={menuItemLabelClass}>Пользовательское соглашение</span>
              </Link>
            </MobileAccordion>

            <button
              type="button"
              className={menuItemClass}
              onClick={() => {
                onClose();
                openCookieSettings();
              }}
            >
              <Cookie size={15} className="text-brand-400" aria-hidden="true" />
              <span className={menuItemLabelClass}>Настройки cookie</span>
            </button>
          </div>
  );
};

const MobileAccordion: React.FC<{
  label: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ label, open, onToggle, children }) => (
  <div className="border-b border-brand-50">
    <button
      type="button"
      onClick={onToggle}
      className="w-full flex items-center justify-between px-4 py-3 text-brand-800"
      aria-expanded={open}
    >
      <span className={`text-[17px] font-bold uppercase tracking-widest ${open ? 'text-brand-800' : 'text-brand-400'}`}>
        {label}
      </span>
      <ChevronDown size={14} className={`text-brand-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && <div className="pb-2">{children}</div>}
  </div>
);
