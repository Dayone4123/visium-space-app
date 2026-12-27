import { testApp } from './workspace-browser.mjs';
import assert from 'node:assert/strict';

const fixture = `
import React from 'react'
import {createRoot} from 'react-dom/client'
import {MemoryRouter,useLocation} from 'react-router-dom'
import {ClientDashboard} from './components/dashboards/ClientDashboard'
import {ProjectOverview} from './components/ProjectOverview'
import {VersionComparison} from './components/VersionComparison'
import {RequiredActionCard} from './components/RequiredActionCard'
import {tryInviteClient} from './services/dataService'
import {supabase} from './services/supabase'
import {Toaster} from 'react-hot-toast'
const root=createRoot(document.getElementById('root'))
const user={id:'c',role:'CLIENT'}
let fail=true
window.emails=0
window._fetch=async (url,options)=>{
 const endpoint=new URL(String(url)).pathname.split('/').pop()
 if(endpoint==='projects' && fail) return Response.json({message:'offline'},{status:503})
 if(endpoint==='invite-client'){window.emails++;return Response.json({success:true})}
 if(endpoint==='get_required_actions')return Response.json([1,50].map(h=>({action_type:'MATERIAL_REVIEW',project_id:'p',tab_id:'VISUALIZATIONS',file_id:'a',file_version_id:'v'+h,required_since:new Date(Date.now()-h*3600000).toISOString(),title:'Макет '+h})))
 return Response.json([])
}
window.retry=()=>{fail=false}
window.invalid=()=>tryInviteClient({id:'p'},'invalid')
window.client=()=>root.render(<MemoryRouter><ClientDashboard currentUser={user} onLogout={()=>{}} /></MemoryRouter>)
window.invite=role=>root.render(<><Toaster/><ProjectOverview currentUser={{role,id:'d'}} project={{id:'p',name:'Демо',files:[],workflowCompleted:[],designerId:'d',clientEmail:'demo@example.invalid'}} onEdit={()=>{}} onOpenChat={()=>{}} /></>)
window.images=()=>{
 const versions=[1,2,3,4,5,6].map(n=>({fileId:n===2?'another':'a',id:'v'+n,sequenceNo:n,type:'image',reviewState:n===3?'DRAFT':'SUBMITTED',clientVisibleAt:'2026-01-01',storagePath:'demo/'+n,validationStatus:n===4?'PENDING':'SCREENED',name:'Кадр '+n}))
 root.render(<VersionComparison file={{versions,id:'a'}} selected={versions[5]} client disabled={false}/>)
}
const Route=()=> <output>{useLocation().search}</output>
window.actions=()=>{
 supabase.auth.getSession=async()=>({data:{session:{user}}})
 root.render(<MemoryRouter><Route/><RequiredActionCard client userId="c" projectId="p"/></MemoryRouter>)
}
`;
await testApp(fixture,async p=>{
  await p.evaluate(()=>window.client())
  await p.getByRole('alert').waitFor()
  assert.equal(await p.getByText('У вас пока нет активных проектов').count(),0)
  await p.evaluate(()=>window.retry())
  await p.getByRole('button',{name:'Повторить'}).click()
  await p.getByText('У вас пока нет активных проектов').waitFor()
  assert.equal(await p.evaluate(()=>window.invalid()),'failed')
  await p.evaluate(()=>window.invite('CLIENT'))
  await p.getByText('У вас пока нет активных проектов').waitFor({state:'hidden'})
  const resend=p.getByText('Отправить приглашение повторно')
  assert.equal(await resend.count(),0)
  await p.evaluate(()=>window.invite('DESIGNER'))
  p.once('dialog',d=>d.dismiss())
  await resend.click()
  assert.equal(await p.evaluate(()=>window.emails),0)
  p.once('dialog',d=>d.accept())
  await resend.click()
  await p.getByText('Почтовый сервер принял приглашение.').waitFor()
  await resend.click()
  assert.equal(await p.evaluate(()=>window.emails),1)
  await p.evaluate(()=>window.images())
  await p.getByText('Сравнить версии').click()
  const list=p.getByRole('combobox')
  assert.deepEqual(await list.locator('option').allTextContents(),['версией 5','версией 1'])
  await list.selectOption('v1')
  await p.getByText('Версия 1',{exact:true}).waitFor()
  await p.getByText('Версия 6',{exact:true}).waitFor()
  await p.keyboard.press('Escape')
  await p.getByRole('dialog').waitFor({state:'hidden'})
  await p.evaluate(()=>window.actions())
  await p.getByText('Открыть на согласование').click()
  await p.locator('output').filter({hasText:'version=v50'}).waitFor()
  console.log('PASS client retry, invite lock and roles, visible versions only, reminder deep link')
})
