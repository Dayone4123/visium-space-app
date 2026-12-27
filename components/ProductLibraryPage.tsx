import React, { useEffect, useState } from 'react';
import { LibraryProduct } from '../services/procurementLibrary';
import { LibraryPhoto, ProductLibraryBrowser } from './ProductLibraryBrowser';
import { Modal } from './Modal';

export function ProductLibraryPage({account,compactMobile=false}:{account:string;compactMobile?:boolean}) {
 const [selected,setSelected]=useState<LibraryProduct|null>(null);
 useEffect(()=>setSelected(null),[account]);
 return <section className="vz-library-page h-full min-h-0 min-w-0 flex flex-col overflow-hidden p-4 md:p-6">
  <header className="shrink-0 min-w-0 mb-4 space-y-2">
   <h2 className="vz-dashboard-title">Библиотека товаров</h2>
   <p className="text-sm leading-relaxed text-brand-500 max-w-2xl">Товары из доступных проектов. Откройте карточку, чтобы посмотреть ссылку и характеристики.</p>
  </header>
  <div className="vz-library-page-body min-h-0 flex-1 flex flex-col overflow-hidden"><ProductLibraryBrowser account={account} onChoose={setSelected} compactMobile={compactMobile}/></div>
  <Modal panelClassName="vz-material-modal" isOpen={!!selected} onClose={()=>setSelected(null)} title="Товар из библиотеки" followVisualViewport>
   {selected&&<div className="space-y-3"><LibraryPhoto row={selected} account={account}/><h3 className="vz-section-title break-words">{selected.name}</h3>{selected.option.model!==selected.name&&<p className="break-words">{selected.option.model}</p>}<p className="vz-budget-value">{selected.option.price===null?'Цена уточняется':selected.option.price.toLocaleString('ru-RU')+' ₽'} / {selected.unit}</p><p className="text-sm text-brand-500">Цена из проекта. Перед новым предложением проверьте её актуальность.</p><p className="text-sm whitespace-pre-wrap break-words">{selected.option.characteristics}</p><p className="text-sm text-brand-500 break-words">Проект: {selected.projectName}</p>{/^https?:\/\//i.test(selected.option.link)&&<a className="vz-primary-action inline-flex items-center justify-center px-5" href={selected.option.link} target="_blank" rel="noopener noreferrer">Открыть товар</a>}</div>}
  </Modal>
 </section>;
}
