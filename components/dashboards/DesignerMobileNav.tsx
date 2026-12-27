import React, { useEffect, useState } from 'react';
import { BarChart3, Building2, ChevronRight, FolderOpen, Grid, Menu, MessageCircle, User, Users } from 'lucide-react';
import type { DesignerTab } from './DesignerDashboard';
import { Modal } from '../Modal';
import { MobileServiceMenu } from '../AppHeader';

type Props = {
  activeTab: DesignerTab;
  onSelect: (tab: DesignerTab) => void;
  canManageTeam: boolean;
  hasOrganization: boolean;
  unread: number;
  onOpenProfile: () => void;
  onOpenSupport: () => void;
  onOpenKnowledge: (docId?: number) => void;
};
const primaryTabs = [
  { id: 'PROJECTS', label: 'Проекты', Icon: FolderOpen },
  { id: 'CLIENTS', label: 'Клиенты', Icon: Users },
  { id: 'CHATS', label: 'Чаты', Icon: MessageCircle },
  { id: 'LIBRARY', label: 'Товары', Icon: Grid },
] as const;

export function DesignerMobileNav({activeTab,onSelect,canManageTeam,hasOrganization,unread,onOpenProfile,onOpenSupport,onOpenKnowledge}: Props) {
  const [open,setOpen]=useState(false);
  const close=()=>setOpen(false);
  useEffect(()=>{
    const mq=window.matchMedia('(min-width: 768px)');
    const onChange=()=>{if(mq.matches)setOpen(false);};
    mq.addEventListener('change',onChange);
    return ()=>mq.removeEventListener('change',onChange);
  },[]);
  const select=(tab:DesignerTab)=>{close();onSelect(tab);};
  const moreActive=activeTab==='EMPLOYEES'||activeTab==='ANALYTICS';
  return <>
    <nav className="vz-mobile-nav md:hidden shrink-0" aria-label="Основные разделы кабинета">
      <div className="vz-mobile-nav-inner">
        {primaryTabs.map(({id,label,Icon})=>(
          <button key={id} type="button" className="vz-mobile-tab" data-active={activeTab===id} aria-current={activeTab===id?'page':undefined} onClick={()=>select(id)}>
            <span className="vz-mobile-tab-icon"><Icon size={21} strokeWidth={1.8} aria-hidden="true"/>{id==='CHATS'&&unread>0&&<span className="vz-mobile-unread" aria-label={'Новых сообщений: '+unread}>{unread>99?'99+':unread}</span>}</span>
            <span>{label}</span>
          </button>
        ))}
        <button type="button" className="vz-mobile-tab" data-active={moreActive||open} aria-current={moreActive?'page':undefined} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}>
          <span className="vz-mobile-tab-icon"><Menu size={21} strokeWidth={1.8} aria-hidden="true"/></span><span>Ещё</span>
        </button>
      </div>
    </nav>
    <Modal isOpen={open} onClose={close} title="Пространство ВИЗИУМ" maxWidth="max-w-lg" panelClassName="vz-more-sheet" animationClass="vz-more-enter" placement="bottom" followVisualViewport>
      <p className="vz-more-label">Рабочее пространство</p>
      {canManageTeam&&<button type="button" className="vz-more-row" data-active={activeTab==='EMPLOYEES'} onClick={()=>select('EMPLOYEES')}><Building2 size={20} aria-hidden="true"/><span>{hasOrganization?'Сотрудники':'Студия'}</span><ChevronRight size={16} aria-hidden="true"/></button>}
      <button type="button" className="vz-more-row" data-active={activeTab==='ANALYTICS'} onClick={()=>select('ANALYTICS')}><BarChart3 size={20} aria-hidden="true"/><span>Аналитика</span><ChevronRight size={16} aria-hidden="true"/></button>
      <button type="button" className="vz-more-row" onClick={()=>{close();onOpenProfile();}}><User size={20} aria-hidden="true"/><span>Личный кабинет</span><ChevronRight size={16} aria-hidden="true"/></button>
      <p className="vz-more-label vz-more-service-label">Сервис</p>
      <MobileServiceMenu onClose={close} onOpenSupportChat={onOpenSupport} onOpenKnowledge={onOpenKnowledge}/>
    </Modal>
  </>;
}
