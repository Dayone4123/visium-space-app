import React, { useState } from 'react';
import { Layers, MessageSquare, ClipboardList, Smartphone, CheckCircle2, ShoppingBag, History, ArrowRight } from 'lucide-react';

interface ServiceFeaturesProps { onClose: () => void; }

const features = {
  designer: [
    {Icon:Layers,title:'Порядок в документах',description:'Планировки, визуализации, чертежи и комплектация собраны по разделам проекта.'},
    {Icon:MessageSquare,title:'Обсуждения по проекту',description:'Переписка и замечания остаются рядом с материалами, к которым относятся.'},
    {Icon:ClipboardList,title:'Анкета и техническое задание',description:'Собирайте пожелания клиента по комнатам, мебели и стилю в структурированной анкете.'},
    {Icon:History,title:'Ход работы',description:'Отслеживайте решения, статусы согласования и историю проекта.'},
  ],
  client: [
    {Icon:CheckCircle2,title:'Согласование этапов',description:'Просматривайте материалы, оставляйте замечания и утверждайте решения.'},
    {Icon:ShoppingBag,title:'Комплектация',description:'Списки материалов, мебели и ссылки на товары доступны в проекте.'},
    {Icon:History,title:'История проекта',description:'Возвращайтесь к материалам и обсуждениям в личном кабинете.'},
    {Icon:ClipboardList,title:'Анкета',description:'Расскажите о пожеланиях к будущему интерьеру в удобной пошаговой форме.'},
  ],
};
export const ServiceFeatures: React.FC<ServiceFeaturesProps> = ({onClose}) => {
  const [activeTab,setActiveTab]=useState<'designer'|'client'>('designer');
  const designer=activeTab==='designer';
  return <div className="vz-help vz-features">
    <header className="vz-help-intro"><h2>Пространство для вашего проекта</h2><p>От первых пожеланий до готового дизайн-проекта.</p></header>
    <div className="vz-help-segments" role="group" aria-label="Возможности для роли">
      <button type="button" aria-pressed={designer} onClick={()=>setActiveTab('designer')}>Дизайнер</button>
      <button type="button" aria-pressed={!designer} onClick={()=>setActiveTab('client')}>Заказчик</button>
    </div>
    <section className="vz-feature-hero">
      <span className="vz-help-icon">{designer?<Layers size={24}/>:<Smartphone size={24}/>}</span>
      <span className="vz-help-category">{designer?'Рабочее пространство':'Личный кабинет'}</span>
      <h3>{designer?'Все проекты в одном месте':'Ваш будущий дом — в кармане'}</h3>
      <p>{designer?'Документы, задачи согласования и переписка организованы по объектам.':'Смотрите материалы проекта, обсуждайте решения с дизайнером и следите за ходом работы.'}</p>
    </section>
    <div className="vz-help-grid">{features[activeTab].map(({Icon,title,description})=><section className="vz-feature-card" key={title}><span className="vz-help-icon"><Icon size={21} strokeWidth={1.6}/></span><div><h3>{title}</h3><p>{description}</p></div></section>)}</div>
    <button type="button" className="vz-help-primary vz-feature-done" onClick={onClose}>Понятно <ArrowRight size={17}/></button>
  </div>;
};
