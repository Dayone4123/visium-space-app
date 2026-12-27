import assert from 'node:assert/strict';
import {testApp} from './workspace-browser.mjs';
const source=[
 "import React from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import {MemoryRouter} from 'react-router-dom';",
 "import {Auth} from './components/Auth';",
 "import {Modal} from './components/Modal';",
 "import {DocumentationCenter} from './components/DocumentationCenter';",
 "import {SupportChatModal} from './components/SupportChatModal';",
 "window._fetch=async(input,init)=>{const u=new URL(typeof input==='string'?input:input.url||String(input));if(u.pathname.endsWith('/otp-captcha'))return Response.json({id:'offline-help',question:'5 + 7'});return Response.json([],{headers:{'content-range':'0-0/0'}});};",
 "localStorage.setItem('vizium_cookie_consent',JSON.stringify({version:2,necessary:true,at:'2026-12-26T00:00:00Z'}));",
 "const user={id:'offline-user',name:'Тест',role:'DESIGNER',email:'test@example.invalid'};",
 "function Harness(){const [view,setView]=React.useState('auth');return <><div className='flex gap-2'><button onClick={()=>setView('docs')}>Тест кабинета</button><button onClick={()=>setView('chat')}>Тест поддержки</button></div><Auth/><Modal isOpen={view==='docs'} onClose={()=>setView('auth')} title='База знаний' panelClassName='vz-help-dialog' followVisualViewport><DocumentationCenter initialDocId={1} currentUserId={user.id} onOpenSupport={()=>setView('chat')}/></Modal><SupportChatModal isOpen={view==='chat'} onClose={()=>setView('auth')} currentUser={user} messages={[]} onSendMessage={()=>{}}/></>};",
 "createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/project/test']}><Harness/></MemoryRouter>);"
].join('\n');
for(const [browser,width] of [['chromium',320],['chromium',393],['chromium',1366],['webkit',393]]){
 await testApp(source,async p=>{
  p.setDefaultTimeout(12000);
  await p.emulateMedia({reducedMotion:'reduce'});
  const fit=async(dialog)=>{
   const state=await dialog.evaluate(e=>{const b=e.getBoundingClientRect(),scroll=e.children[1];return {left:b.left,right:b.right,width:e.scrollWidth,client:e.clientWidth,innerWidth:scroll.scrollWidth,innerClient:scroll.clientWidth};});
   assert.ok(state.left>=-1&&state.right<=width+1&&state.width<=state.client+1&&state.innerWidth<=state.innerClient+1,'Help overflow '+JSON.stringify(state));
  };
  await p.getByRole('button',{name:'Как это работает?',exact:true}).click();
  const features=p.getByRole('dialog',{name:'Возможности сервиса'});
  await features.getByRole('heading',{name:'Все проекты в одном месте'}).waitFor();
  await fit(features);
  await features.getByRole('button',{name:'Заказчик',exact:true}).click();
  await features.getByRole('heading',{name:'Ваш будущий дом — в кармане'}).waitFor();
  assert.equal(await features.getByRole('button',{name:'Заказчик',exact:true}).getAttribute('aria-pressed'),'true');
  await features.getByRole('button',{name:'Понятно'}).click();
  await features.waitFor({state:'detached'});
  await p.getByRole('button',{name:'Помощь',exact:true}).click();
  const menu=p.locator('.vz-help-dropdown');
  await menu.waitFor();
  assert.ok(await menu.getByRole('link',{name:/MAX/}).count());
  await menu.getByRole('button',{name:/База знаний/}).click();
  const docs=p.getByRole('dialog',{name:'База знаний'});
  await docs.locator('.vz-help-topic').first().waitFor();
  await fit(docs);
  assert.equal(await docs.locator('.vz-help-topic strong').first().evaluate(e=>getComputedStyle(e).textTransform),'none');
  await docs.getByRole('button',{name:'Клиентам',exact:true}).click();
  assert.equal(await docs.getByRole('button',{name:/Гид для Дизайнера: Системный подход/i}).count(),0);
  await docs.getByRole('button',{name:/Гид для Клиента: От идеи до новоселья/i}).waitFor();
  const search=docs.getByRole('searchbox',{name:'Поиск по документации'});
  await search.fill('неттакойстатьи');
  await docs.getByText('По вашему запросу ничего не найдено').waitFor();
  await docs.getByRole('button',{name:'Очистить поиск'}).click();
  await search.fill('неттакойстатьи');
  await docs.getByRole('button',{name:'Показать все статьи',exact:true}).click();
  assert.equal(await search.inputValue(),'');
  assert.equal(await docs.getByRole('button',{name:'Все',exact:true}).getAttribute('aria-pressed'),'true');
  await docs.locator('.vz-help-topic').first().waitFor();
  await docs.getByRole('button',{name:'Все',exact:true}).click();
  await docs.getByRole('button',{name:/Гид для Дизайнера: Системный подход/i}).click();
  await docs.locator('.vz-help-article h2').waitFor();
  await fit(docs);
  await docs.getByRole('button',{name:'Все статьи',exact:true}).click();
  await docs.locator('.vz-help-topic').first().waitFor();
  await docs.getByRole('button',{name:'Задать вопрос',exact:true}).click();
  const form=p.getByRole('dialog',{name:'Задать вопрос'});
  await form.locator('#guest-support-name').waitFor();
  await fit(form);
  assert.equal(await form.getByRole('button',{name:'Отправить',exact:true}).isDisabled(),true);
  await form.locator('#guest-support-contact-type').selectOption('PHONE');
  assert.equal(await form.locator('#guest-support-contact').getAttribute('type'),'tel');
  await form.getByRole('button',{name:'Закрыть',exact:true}).click();
  await p.getByRole('button',{name:'Тест кабинета',exact:true}).click();
  await docs.locator('.vz-help-article h2').waitFor();
  const day=await docs.evaluate(e=>getComputedStyle(e).backgroundColor);
  await p.evaluate(()=>document.documentElement.dataset.vzTheme='evening');
  await p.waitForFunction(day=>getComputedStyle(document.querySelector('.vz-help-dialog')).backgroundColor!==day,day);
  await fit(docs);
  await docs.getByRole('button',{name:'Задать вопрос',exact:true}).click();
  const chat=p.getByRole('dialog',{name:'Центр поддержки'});
  await chat.getByText('Служба поддержки ВИЗИУМ',{exact:true}).waitFor();
  await fit(chat);
  if(width<768){
   await p.setViewportSize({width,height:420});
   await p.waitForFunction(()=>document.querySelector('.vz-help-chat').getBoundingClientRect().bottom<=window.innerHeight+1);
  }
  await chat.getByRole('button',{name:'Закрыть',exact:true}).click();
  console.log('HELP_UNIFIED_OK',browser,width);
 },width,browser);
}
