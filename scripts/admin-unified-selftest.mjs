import assert from 'node:assert/strict';
import {testApp} from './workspace-browser.mjs';

// Real admin dashboard, fake read-only records. No production credentials or writes.
const source=[
 "import React from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import {MemoryRouter} from 'react-router-dom';",
 "import {AdminDashboard} from './components/dashboards/AdminDashboard';",
 "import {CabinetThemeProvider} from './components/CabinetTheme';",
 "const designer={id:'d-test',name:'Дизайнер Тест',email:'designer@example.invalid',role:'DESIGNER'};",
 "const client={id:'c-test',name:'Клиент Тест',email:'client@example.invalid',role:'CLIENT'};",
 "const projects=[{id:'p-small',name:'Малый проект',area:'60,5|Новостройка|2-комн.',address:'Город|ЖК|Улица|12|34',status:'IN_PROGRESS',created_at:'2026-10-21T00:00:00Z'},{id:'p-large',name:'Большой проект',area:'84|Новостройка|3-комн.',address:'Город|ЖК|Улица|8|9',status:'IN_PROGRESS',created_at:'2026-10-01T00:00:00Z'}].map(p=>({...p,designer_id:designer.id,client_id:client.id,designer,client,files:[]}));",
 "const request={id:'req-test',user_id:client.id,user:client,reason:'Тестовая причина',status:'approved',request_kind:'self',created_at:'2026-10-01T00:00:00Z'};",
 "const archived={id:'archive-test',request_id:request.id,kind:'client',entity_type:'CLIENT',entity_id:client.id,display_name:client.name,status:'COMPLETED',snapshot:{profile:client,projects:[],files:[],messages:[]},created_at:'2026-10-01T00:00:00Z'};",
 "const analytics={role:'ADMIN',scopeLabel:'Весь сервис',generatedAt:'2026-12-26T00:00:00Z',summary:{totalProjects:2,activeProjects:2,completedProjects:0,designers:1,clients:1,blockedProfiles:0,files:0},connection:{connectedProjects:2,awaitingProjects:0,withoutClientProjects:0,uniqueClients:1,maxLinkedUsers:0},stages:[],decisions:[],trend:[],attentionProjects:[],topDesigners:[],operations:{pendingDeletionRequests:0,unreadSupportMessages:1}};",
 "window.offlineWrites=[];window.profileOpened=0;window._fetch=async(input,init)=>{const u=new URL(typeof input==='string'?input:input.url||String(input));const method=init?.method||input?.method||'GET';if(method!=='GET'&&!u.pathname.endsWith('/list_project_deletion_jobs')&&!u.pathname.endsWith('/get_workspace_analytics'))window.offlineWrites.push({method,path:u.pathname});let data=[];if(u.pathname.endsWith('/projects'))data=projects;if(u.pathname.endsWith('/profiles'))data=u.searchParams.get('role')==='eq.DESIGNER'?[designer]:u.searchParams.get('role')==='eq.CLIENT'?[client]:[];if(u.pathname.endsWith('/support_messages'))data=[{user_id:client.id,guest_id:null}];if(u.pathname.endsWith('/deletion_requests'))data=[request];if(u.pathname.endsWith('/deletion_archives'))data=[archived];if(u.pathname.endsWith('/consent_logs'))data=[{id:'consent-test',user_id:client.id,full_name:client.name,email:client.email,consent_type:'personal_data',created_at:'2026-10-01T00:00:00Z',ip_address:'192.0.2.1',sha256_hash:'a'.repeat(64),document_version:'v1'}];if(u.pathname.endsWith('/get_workspace_analytics'))data=analytics;return Response.json(data);};",
 "const admin={id:'admin-test',name:'Администратор',role:'ADMIN',email:'admin@example.invalid'};",
 "createRoot(document.getElementById('root')).render(<MemoryRouter><CabinetThemeProvider><div data-app-shell='cabinet' className='h-dvh flex flex-col overflow-hidden'><header className='vz-header h-[60px] shrink-0'>ВИЗИУМ</header><main className='relative flex-1 min-h-0 overflow-hidden'><AdminDashboard currentUser={admin} onLogout={()=>{}} onOpenProfile={()=>window.profileOpened++} onOpenSupport={()=>{}} onOpenKnowledge={()=>{}}/></main></div></CabinetThemeProvider></MemoryRouter>);"
].join('\n');
for(const [browser,width] of [['chromium',320],['chromium',393],['chromium',1366],['webkit',393]]){
 await testApp(source,async p=>{
  p.setDefaultTimeout(15000);
  const admin=p.locator('[data-admin-tab]');
  await admin.waitFor();
  const mobile=width<768,nav=admin.locator(mobile?'.vz-mobile-nav':'.vz-dashboard-bar');
  await nav.waitFor();
  const choose=async(id,label,extra=false)=>{
   if(mobile&&extra){
    await nav.getByRole('button',{name:/Ещё/}).click();
    await p.getByRole('dialog',{name:'Кабинет администратора'}).getByRole('button',{name:label,exact:true}).click();
   }else await nav.getByRole('button',{name:label}).click();
   await p.waitForFunction(id=>document.querySelector('[data-admin-tab]')?.getAttribute('data-admin-tab')===id,id);
  };
  const geometry=async()=>{
   const state=await admin.evaluate(e=>{const sc=e.querySelector('.vz-admin-scroll'),bar=e.querySelector('.vz-mobile-nav'),a=e.getBoundingClientRect(),b=bar.getBoundingClientRect();return {width:e.scrollWidth,client:e.clientWidth,scrollWidth:sc.scrollWidth,scrollClient:sc.clientWidth,bottom:a.bottom-b.bottom,navHeight:b.height};});
   assert.ok(state.width<=state.client+1&&state.scrollWidth<=state.scrollClient+1,'Admin horizontal overflow '+JSON.stringify(state));
   if(mobile)assert.ok(state.navHeight>=50&&state.bottom>=-1&&state.bottom<20,'Floating admin navigation misplaced '+JSON.stringify(state));
  };
  assert.equal(await nav.locator(mobile?'.vz-mobile-tab':'.vz-dashboard-tab').count(),mobile?5:7);
  assert.equal(await admin.getByRole('button',{name:'Выйти',exact:true}).count(),0);
  await admin.getByText('Дизайнер Тест',{exact:true}).waitFor();
  await geometry();
  await admin.getByPlaceholder('Поиск дизайнеров').fill('нет совпадений');
  await admin.getByText('Ничего не найдено',{exact:true}).waitFor();
  await admin.getByRole('button',{name:'Очистить поиск'}).click();
  await admin.getByText('Дизайнер Тест',{exact:true}).waitFor();
  await admin.locator('.vz-admin-person-open').first().click();
  await p.getByRole('heading',{name:'Дизайнер Тест'}).waitFor();
  await p.getByRole('button',{name:'Назад',exact:true}).click();
  await admin.waitFor();
  await choose('CLIENTS','Клиенты');
  await admin.getByText('Клиент Тест',{exact:true}).waitFor();
  await geometry();
  await choose('PROJECTS','Проекты');
  const cards=admin.locator('.vz-admin-projects .vz-project-card');
  await cards.nth(1).waitFor();
  assert.equal(await cards.first().locator('h3').innerText(),'Малый проект');
  await cards.first().getByText('60,5 м²',{exact:true}).waitFor();
  assert.ok(!(await cards.first().innerText()).includes('|'));
  await admin.getByRole('button',{name:'По площади',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('.vz-admin-projects h3')?.textContent==='Большой проект');
  await geometry();
  await cards.first().getByRole('button',{name:'Удалить проект'}).click();
  const confirm=p.getByRole('dialog',{name:'Удалить проект'});
  await confirm.waitFor();
  await confirm.getByRole('button',{name:'Отмена',exact:true}).click();
  await confirm.waitFor({state:'detached'});
  assert.equal(await cards.count(),2);
  await choose('SUPPORT',/Поддержка/);
  await admin.locator('.vz-admin-support-row').first().waitFor();
  await geometry();
  await choose('LEGAL','Реестр согласий',true);
  const legal=admin.locator('.vz-admin-legal-table');
  await legal.waitFor();
  await legal.getByText('Клиент Тест',{exact:true}).waitFor();
  await legal.getByText('a'.repeat(64),{exact:true}).waitFor();
  await legal.getByRole('button',{name:'Сертификат'}).waitFor();
  assert.equal(await legal.locator('tbody tr').evaluate(e=>getComputedStyle(e).display),mobile?'grid':'table-row');
  await geometry();
  await choose('DELETION_REQUESTS','Удаления',true);
  await admin.locator('.vz-admin-note').filter({hasText:'Тестовая причина'}).waitFor();
  const requestRow=admin.locator('[data-deletion-request="req-test"]');
  const historyRow=admin.locator('[data-deletion-history="archive-test"]');
  const requestToggle=requestRow.getByRole('button',{name:/архив/});
  const historyToggle=historyRow.getByRole('button',{name:/архив/});
  const archiveTitle='Состав архива';
  await requestToggle.click();
  await requestRow.getByText(archiveTitle,{exact:true}).waitFor();
  assert.equal(await historyRow.getByText(archiveTitle,{exact:true}).count(),0,'Opening a request must not expand the history row');
  assert.equal(await requestToggle.getAttribute('aria-expanded'),'true');
  assert.equal(await historyToggle.getAttribute('aria-expanded'),'false');
  await historyToggle.click();
  await historyRow.getByText(archiveTitle,{exact:true}).waitFor();
  assert.equal(await requestRow.getByText(archiveTitle,{exact:true}).count(),0,'Opening history must close the previous request panel');
  assert.equal(await requestToggle.getAttribute('aria-expanded'),'false');
  assert.equal(await historyToggle.getAttribute('aria-expanded'),'true');
  assert.equal(await admin.getByText(archiveTitle,{exact:true}).count(),1);
  await historyToggle.click();
  await historyRow.getByText(archiveTitle,{exact:true}).waitFor({state:'detached'});
  assert.equal(await historyToggle.getAttribute('aria-expanded'),'false');
  await requestToggle.click();
  await requestRow.getByText(archiveTitle,{exact:true}).waitFor();
  await geometry();
  const panel=admin.locator('.vz-admin-panel').first();
  const day=await panel.evaluate(e=>getComputedStyle(e).backgroundColor);
  await p.evaluate(()=>document.documentElement.dataset.vzTheme='evening');
  await p.waitForFunction(day=>getComputedStyle(document.querySelector('.vz-admin-panel')).backgroundColor!==day,day);
  await geometry();
  await choose('ANALYTICS','Аналитика',true);
  await admin.getByRole('heading',{name:'Аналитика рабочего пространства'}).waitFor();
  await geometry();
  if(mobile){
   await nav.getByRole('button',{name:/Ещё/}).click();
   await p.getByRole('dialog',{name:'Кабинет администратора'}).getByRole('button',{name:'Личный кабинет'}).click();
   assert.equal(await p.evaluate(()=>window.profileOpened),1);
  }
  assert.equal(await p.evaluate(()=>window.offlineWrites.filter(x=>/deletion|block_user/.test(x.path)).length),0,'Design test must never perform destructive operations');
  console.log('ADMIN_UNIFIED_CABINET_OK',browser,width);
 },width,browser);
}
