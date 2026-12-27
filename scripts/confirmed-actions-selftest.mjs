import { testApp } from './workspace-browser.mjs';
import assert from 'node:assert/strict';

// Native project mapping, router and Supabase client, with in-memory responses.
const fixture = `
import React from 'react'
import {createRoot} from 'react-dom/client'
import {MemoryRouter} from 'react-router-dom'
import {ProjectWorkspace} from './components/dashboards/ProjectWorkspace'
import {ProjectOverview} from './components/ProjectOverview'
import {Toaster} from 'react-hot-toast'
import {requiredActionPath} from './services/fileReviewService'
const project={id:'p',client_id:'c',designer_id:'d',status:'IN_PROGRESS',name:'Демо',version:7,workflow_completed:[]}
const file={id:'a',project_id:'p',tab_id:'VISUALIZATIONS',name:'Свет',room:'Кухня',uploader_id:'d',upload_date:'2026-01-01',
 current_version_id:'v2',review_version_id:'v2',content_validation_status:'CLEAN',status:'PENDING',approval_status:'pending',type:'image',
 url:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="brown"/></svg>')}
const versions=[1,2].map(n=>({...file,file_id:file.id,name:'Свет '+n,id:'v'+n,sequence_no:n,review_state:n===1?'SUPERSEDED':'SUBMITTED',validation_status:'CLEAN'}))
window.calls=[]
window.mode='fail'
window.refreshes=0
window.addEventListener('vizium:refresh-attention',()=>window.refreshes++)
window._fetch=async (url,params={})=>{
 const u=new URL(String(url))
 const endpoint=u.pathname.split('/').at(-1)
 const payload=params.body && typeof params.body==='string'?JSON.parse(params.body):null
 window.calls.push({endpoint,payload,filter:u.searchParams.get('version')})
 if(endpoint==='projects' && params.method==='PATCH'){
    if(window.mode==='fail')return Response.json({message:'offline'},{status:503})
    if(window.mode==='conflict')return Response.json({code:'PGRST116',details:'The result contains 0 rows'},{status:406})
    if(window.mode==='hold')await new Promise(r=>window.release=r)
    return Response.json({...project,...payload})
 }
 if(endpoint==='projects')return Response.json(project)
 if(endpoint==='files')return Response.json([file])
 if(endpoint==='file_versions')return Response.json(versions)
 if(endpoint==='record_file_version_decision'){
   if(window.mode==='fail')return Response.json({message:'open_remarks_block_approval'},{status:409})
   if(window.mode==='hold')await new Promise(r=>window.release=r)
   return Response.json({fileId:file.id,versionId:'v2',status:payload.p_status,approvalVersion:1})
 }
 if(endpoint==='notify-file-decision'&&window.mode==='notifyFail')return Response.json({message:'offline'},{status:503})
 if(endpoint==='notify-file-decision')return Response.json({ok:true,inApp:true,messengerPaused:true})
 return Response.json([])
}
const root=createRoot(document.getElementById('root'))
window.openStage=(key,role='DESIGNER')=>{
 const View=()=>{const [state,set]=React.useState({id:'p',name:'Демо',status:'IN_PROGRESS',files:[],version:7,workflowCompleted:[]})
 return <ProjectOverview project={state} currentUser={{role,id:role==='CLIENT'?'c':'d'}} onEdit={()=>{}} onOpenChat={()=>{}} onProjectUpdated={set}/>}
 root.render(<><Toaster/><View key={key}/></>)
}
window.openReview=version=>{const url=requiredActionPath({projectId:'p',fileId:'a',fileVersionId:version,tabId:file.tab_id,actionType:'MATERIAL_REVIEW'})
 root.render(<MemoryRouter initialEntries={[url]}><div style={{height:'100vh'}}><Toaster/><ProjectWorkspace projectId="p" currentUser={{role:'CLIENT',id:'c',name:'Тест'}} onBack={()=>{}} onLogout={()=>{}}/></div></MemoryRouter>)}
`;
const calls = (p, endpoint) =>
  p.evaluate(
    (name) => window.calls.filter((row) => row.endpoint === name),
    endpoint,
  );
const mode = (p, value) =>
  p.evaluate((v) => {
    window.mode = v;
  }, value);

await testApp(fixture, async (p) => {
  await p.evaluate(() => {
    localStorage.setItem('vizium-workflow-completed:p', '["LAYOUTS"]');
    openStage(1);
  });
  const stage = p.getByRole('button', { name: /Замеры/ }).first();
  const layouts = p.getByRole('button', { name: /Планировки/ }).first();
  assert.equal(await layouts.getAttribute('aria-pressed'), 'false');
  await stage.click();
  await p.getByText('Не удалось обновить ход работы').waitFor();
  assert.equal(await stage.getAttribute('aria-pressed'), 'false');
  await p.evaluate(() => openStage(2));
  await p.waitForTimeout(100);
  assert.equal(await stage.getAttribute('aria-pressed'), 'false');
  await mode(p, 'conflict');
  await stage.click();
  await p.getByText(/Проект изменился/).waitFor();
  assert.equal((await calls(p, 'notify-project-stage')).length, 0);
  await mode(p, 'hold');
  await stage.evaluate((button) => {
    button.click();
    button.click();
  });
  await p.waitForFunction(() => window.release !== undefined);
  assert.ok(await stage.isDisabled());
  assert.equal(await stage.getAttribute('aria-pressed'), 'false');
  await p.evaluate(() => window.release());
  await p.waitForFunction(() =>
    window.calls.some((row) => row.endpoint === 'notify-project-stage'),
  );
  assert.equal(await stage.getAttribute('aria-pressed'), 'true');
  assert.equal((await calls(p, 'notify-project-stage')).length, 1);
  await mode(p, 'ok');
  await stage.click();
  await p.waitForFunction(
    () =>
      document
        .querySelector('[aria-label="Ход работы"] button')
        .getAttribute('aria-pressed') === 'false',
  );
  const writes = (await calls(p, 'projects')).filter(
    (x) => x.payload?.workflow_completed,
  );
  assert.deepEqual(
    writes.map((r) => [r.filter, r.payload.version]),
    [
      ['eq.7', 8],
      ['eq.7', 8],
      ['eq.7', 8],
      ['eq.8', 9],
    ],
  );
  assert.equal((await calls(p, 'notify-project-stage')).length, 1);
  console.log(
    'PASS stages: stale storage ignored, failure and conflict, double click, one mock notification, undo',
  );
});

for (const width of [390, 1366])
  await testApp(
    fixture,
    async (p) => {
      await p.evaluate(() => openReview('v1'));
      const view = p.getByRole('dialog', { name: 'Свет 1', exact: true });
      const choice = p.getByRole('dialog').getByLabel('Версия материала').first();
      await view.waitFor();
      assert.equal(await choice.inputValue(), 'v1');
      assert.equal(
        await view
          .getByRole('button', { name: 'Утвердить', exact: true })
          .count(),
        0,
      );
      await choice.selectOption('v2');
      const active = p.getByRole('dialog', { name: 'Свет 2', exact: true });
      const approve = active.getByRole('button', {
        name: 'Утвердить',
        exact: true,
      });
      await approve.click();
      await p.getByText(/Сначала закройте открытые замечания/).waitFor();
      assert.equal(
        await active.getByText('Утверждено', { exact: true }).count(),
        0,
      );
      assert.equal((await calls(p, 'notify-file-decision')).length, 0);
      assert.ok(
        !(await approve.getAttribute('class')).includes('bg-green-600'),
      );
      await mode(p, 'hold');
      await approve.evaluate((b) => {
        b.click();
        b.click();
      });
      await p.waitForFunction(() => window.release !== undefined);
      assert.ok(await approve.isDisabled());
      assert.equal((await calls(p, 'notify-file-decision')).length, 0);
      await p.evaluate(() => window.release());
      await active
        .getByRole('status')
        .filter({ hasText: 'Утверждено' })
        .waitFor();
      assert.equal(await approve.count(), 0);
      assert.deepEqual(
        (await calls(p, 'record_file_version_decision')).map(
          (r) => r.payload.p_file_version_id,
        ),
        ['v2', 'v2'],
      );
      assert.deepEqual(
        (await calls(p, 'notify-file-decision')).map((r) => r.payload),
        [{ file_id: 'a' }],
      );
      assert.ok(await p.evaluate(() => window.refreshes >= 1));
      console.log(
        'PASS',
        width,
        'version link, failed decision, pending lock, one confirmed decision, one mock notification',
      );
    },
    width,
  );

await testApp(fixture, async (p) => {
  await p.evaluate(() => openReview('missing'));
  await p.getByText(/Версия по этой ссылке недоступна/).waitFor();
  assert.equal(await p.getByRole('dialog').count(), 0);
  assert.equal((await calls(p, 'record_file_version_decision')).length, 0);
  console.log('PASS missing version does not open a different edition');
});

await testApp(fixture, async (p) => {
  await p.evaluate(() => openReview('v2'));
  const view = p.getByRole('dialog', { name: 'Свет 2', exact: true });
  const text = view.locator('textarea[data-release-draft]');
  const revise = view.getByRole('button', {
    name: 'Нужны правки',
    exact: true,
  });
  await text.fill('Изменить свет у окна');
  await revise.click();
  await p.getByText(/Сначала закройте открытые замечания/).waitFor();
  assert.equal(await text.inputValue(), 'Изменить свет у окна');
  const choice = p.getByRole('dialog').getByLabel('Версия материала').first();
  await choice.selectOption('v1');
  await choice.selectOption('v2');
  assert.equal(await text.inputValue(), 'Изменить свет у окна');
  await mode(p, 'notifyFail');
  await revise.click();
  await p.getByText(/Отправка уведомления дизайнеру не подтверждена/).waitFor();
  await view.getByRole('status').filter({ hasText: 'Нужны правки' }).waitFor();
  assert.equal(await revise.count(), 0);
  const decisions = await calls(p, 'record_file_version_decision');
  assert.equal(decisions.length, 2);
  assert.equal(decisions[1].payload.p_comment, 'Изменить свет у окна');
  assert.equal((await calls(p, 'notify-file-decision')).length, 1);
  console.log(
    'PASS draft retained, revision saved even when notification fails',
  );
});
