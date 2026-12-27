import assert from 'node:assert/strict';
import {testApp} from './workspace-browser.mjs';

const source=[
 "import React from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import {MemoryRouter} from 'react-router-dom';",
 "import {Auth} from './components/Auth';",
 "import {supabase} from './services/supabase';",
 "import {markOtpVerifyFailed,clearOtpVerifyFails} from './services/otpGuard';",
 "window._fetch=async()=>Response.json({});",
 "localStorage.setItem('vizium_cookie_consent',JSON.stringify({version:2,necessary:true,at:'2026-12-26T00:00:00Z'}));",
 "window.calls=[];window.seedLock=()=>{for(let i=0;i<5;i++)markOtpVerifyFailed('test@example.invalid');};window.clearLock=()=>clearOtpVerifyFails('test@example.invalid');",
 "supabase.auth.verifyOtp=async(args)=>{window.calls.push(args);return await new Promise(resolve=>{window.finish=(ok)=>resolve(ok?{data:{user:null,session:null},error:null}:{data:{user:null,session:null},error:{status:401,message:'invalid test code'}});});};",
 "createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/project/test']}><Auth/></MemoryRouter>);"
].join('\n');
for(const [browser,width] of [['chromium',320],['chromium',393],['chromium',1366],['webkit',393]]){
 await testApp(source,async p=>{
  p.setDefaultTimeout(10000);
  await p.locator('#auth-login-email').fill('test@example.invalid');
  await p.getByRole('button',{name:'У меня уже есть код'}).click();
  const otp=p.locator('.vz-auth-otp-stage');
  const inputs=otp.locator('input');
  await inputs.first().waitFor();
  assert.equal(await inputs.count(),6);
  assert.equal(await inputs.first().getAttribute('autocomplete'),'one-time-code');
  assert.equal(await inputs.first().getAttribute('inputmode'),'numeric');
  const layout=await otp.evaluate(e=>{const stage=e.getBoundingClientRect();return {width:e.scrollWidth,client:e.clientWidth,stage:{left:stage.left,right:stage.right},boxes:[...e.querySelectorAll('input')].map(n=>{const b=n.getBoundingClientRect();return {left:b.left,right:b.right,width:b.width,height:b.height};})};});
  assert.ok(layout.width<=layout.client+1&&layout.boxes.every((b,i)=>b.height>=43&&b.width>=32&&b.left>=layout.stage.left-1&&b.right<=layout.stage.right+1&&(!i||b.left>=layout.boxes[i-1].right)),'OTP does not fit '+JSON.stringify(layout));
  await p.evaluate(()=>window.seedLock());
  await inputs.first().evaluate(input=>{const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:()=> '123456'}});input.dispatchEvent(event);});
  await p.waitForFunction(()=>[...document.querySelectorAll('.vz-auth-otp-stage input')].map(e=>e.value).join('')==='123456');
  await p.locator('[role=alert]').filter({hasText:'Слишком много неверных кодов'}).waitFor();
  assert.equal(await p.evaluate(()=>window.calls.length),0,'Lock must block auto-verification');
  await p.evaluate(()=>window.clearLock());
  await p.getByRole('button',{name:'Изменить почту или запросить код'}).click();
  await p.getByRole('button',{name:'У меня уже есть код'}).click();
  await inputs.first().waitFor();
  for(let i=0;i<5;i++)await inputs.nth(i).fill(String(i+1));
  assert.equal(await p.evaluate(()=>window.calls.length),0,'Partial code must not submit');
  await inputs.nth(5).fill('6');
  await p.waitForFunction(()=>window.calls.length===1);
  assert.deepEqual(await p.evaluate(()=>window.calls[0]),{email:'test@example.invalid',token:'123456',type:'email'});
  await p.waitForFunction(()=>document.querySelector('.vz-auth-otp-stage')?.getAttribute('aria-busy')==='true');
  await p.locator('.vz-auth-otp').evaluate(form=>form.requestSubmit());
  assert.equal(await p.evaluate(()=>window.calls.length),1,'Duplicate verification');
  await p.evaluate(()=>window.finish(false));
  await p.locator('[role=alert]').filter({hasText:'Неверный код.'}).waitFor();
  assert.equal(await otp.getAttribute('data-invalid'),'true');
  assert.equal(await otp.locator('[role=group]').evaluate(e=>getComputedStyle(e).animationName),'vz-otp-shake');
  await p.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await otp.locator('[role=group]').evaluate(e=>getComputedStyle(e).animationName),'none');
  await p.emulateMedia({reducedMotion:'no-preference'});
  await inputs.nth(5).fill('7');
  assert.equal(await p.evaluate(()=>window.calls.length),1,'Editing full failed code must not automatically retry');
  assert.equal(await otp.getAttribute('data-invalid'),null);
  await p.getByRole('button',{name:'Подтвердить',exact:true}).click();
  await p.waitForFunction(()=>window.calls.length===2);
  assert.equal(await p.evaluate(()=>window.calls[1].token),'123457');
  assert.equal(await otp.getByText('Код подтверждён').count(),0,'No success before server response');
  await p.evaluate(()=>window.finish(true));
  await otp.getByText('Код подтверждён',{exact:true}).waitFor();
  assert.equal(await inputs.count(),0);
  assert.equal(await p.evaluate(()=>window.calls.length),2);
  console.log('EMAIL_OTP_INTERACTION_OK',browser,width);
 },width,browser);
}
