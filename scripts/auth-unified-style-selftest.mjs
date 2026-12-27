import assert from 'node:assert/strict';
import {testApp} from './workspace-browser.mjs';

// Real authentication UI with offline server responses only.
const source=[
 "import React from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import {MemoryRouter} from 'react-router-dom';",
 "import {Auth} from './components/Auth';",
 "import {StrictCookieConsent} from './components/StrictCookieConsent';",
 "localStorage.setItem('vizium_cookie_consent',JSON.stringify({version:2,necessary:true,at:'2026-12-26T00:00:00Z'}));",
 "window.challengeCalls=0;window.sendCalls=[];window.unexpectedRequests=[];",
 "window._fetch=async(input,init)=>{const url=new URL(typeof input==='string'?input:input.url||String(input));const method=String(init?.method||input?.method||'GET').toUpperCase();if(url.origin==='https://demo.invalid'&&url.pathname==='/functions/v1/otp-captcha'&&method==='POST'){const raw=init?.body??(input instanceof Request?await input.clone().text():null);const body=JSON.parse(String(raw));if(body.action==='challenge'){window.challengeCalls++;return Response.json({id:'offline-test-challenge',question:'5 + 7'});}if(body.action==='send'){window.sendCalls.push(body);return Response.json({});}}window.unexpectedRequests.push({path:url.pathname,method});return Response.json({error:'Unexpected offline request'},{status:400});};",
 "createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/project/test']}><Auth/><StrictCookieConsent/></MemoryRouter>);"
].join('\n');

for(const [browser,width] of [['chromium',320],['chromium',393],['chromium',1366],['webkit',393]]){
 await testApp(source,async p=>{
  p.setDefaultTimeout(12000);
  await p.emulateMedia({reducedMotion:'reduce'});
  const card=p.locator('.vz-auth-card'),shell=p.locator('[data-auth-screen="true"]');
  const fit=async()=>{
   const state=await p.evaluate(()=>{const root=document.documentElement,card=document.querySelector('.vz-auth-card'),box=card.getBoundingClientRect();return {width:root.scrollWidth,client:root.clientWidth,cardLeft:box.left,cardRight:box.right,cardWidth:card.scrollWidth,cardClient:card.clientWidth};});
   assert.ok(state.width<=state.client+1&&state.cardWidth<=state.cardClient+1&&state.cardLeft>=-1&&state.cardRight<=state.client+1,'Auth overflow '+JSON.stringify(state));
  };
  await card.waitFor();
  await p.waitForFunction(()=>window.challengeCalls>=1);
  await fit();
  const email=p.locator('#auth-login-email');
  assert.equal(await email.evaluate(e=>getComputedStyle(e).fontSize),'16px');
  assert.ok(await email.evaluate(e=>e.getBoundingClientRect().height>=48));
  assert.equal(await card.getByRole('button',{name:'Получить код',exact:true}).evaluate(e=>getComputedStyle(e).textTransform),'none');
  await p.getByRole('button',{name:'Или войти с паролем',exact:true}).click();
  const password=p.locator('#auth-login-password');
  await password.fill('offline-test-password');
  await card.getByRole('button',{name:'Показать пароль'}).click();
  assert.equal(await password.getAttribute('type'),'text');
  await card.getByRole('button',{name:'Скрыть пароль'}).click();
  assert.equal(await password.getAttribute('type'),'password');
  await card.getByRole('button',{name:'Регистрация',exact:true}).click();
  await p.locator('#auth-full-name').waitFor();
  await fit();
  const consent=card.locator('.vz-auth-consents');
  assert.equal(await consent.locator('input[type=checkbox]').count(),4);
  assert.equal(await consent.locator('input:checked').count(),0);
  assert.equal(await consent.locator('a').count(),4);
  assert.equal(await p.locator('.cookie-settings-control').isVisible(),false);
  assert.ok(await shell.getByRole('link',{name:/Политика в отношении/}).count());
  await shell.getByRole('button',{name:'Настройки cookie',exact:true}).click();
  await p.getByRole('dialog',{name:'Файлы cookie'}).waitFor();
  await p.getByRole('button',{name:'Понятно',exact:true}).click();
  await p.getByRole('dialog',{name:'Файлы cookie'}).waitFor({state:'detached'});
  await card.getByRole('button',{name:'Дизайнер',exact:true}).click();
  await p.locator('#auth-full-name').fill('Тест Дизайнер');
  await p.locator('#auth-register-email').fill('offline@example.invalid');
  await p.locator('#auth-register-password').fill('short');
  assert.equal(await p.locator('#auth-password-requirements [data-met]').getAttribute('data-met'),'false');
  await p.locator('#auth-register-password').fill('offline-test-password');
  assert.equal(await p.locator('#auth-password-requirements [data-met]').getAttribute('data-met'),'true');
  await p.locator('#auth-register-password-confirmation').fill('wrong');
  await p.locator('#auth-password-match').getByText('Пароли не совпадают',{exact:true}).waitFor();
  await p.locator('#auth-register-password-confirmation').fill('offline-test-password');
  await p.locator('#auth-password-match').getByText('Пароли совпадают',{exact:true}).waitFor();
  const register=card.getByRole('button',{name:'Зарегистрироваться',exact:true});
  assert.equal(await register.isDisabled(),true);
  for(let i=0;i<3;i++)await consent.locator('input[type=checkbox]').nth(i).check();
  assert.equal(await register.isEnabled(),true);
  assert.equal(await consent.locator('input[type=checkbox]').nth(3).isChecked(),false);
  await register.click();
  const dialog=p.getByRole('dialog',{name:'Проверка',exact:true});
  const answer=dialog.locator('#auth-captcha-answer');
  await dialog.waitFor();
  await answer.waitFor().catch(async error=>{throw Error('Captcha did not render: '+(await dialog.innerText())+'; offline challenge calls='+await p.evaluate(()=>window.challengeCalls),{cause:error});});
  assert.equal(await answer.getAttribute('inputmode'),'numeric');
  assert.equal(await dialog.getByRole('button',{name:'Продолжить',exact:true}).isDisabled(),true);
  const challengeBounds=await dialog.evaluate(e=>{const r=e.getBoundingClientRect(),a=e.querySelector('input').getBoundingClientRect();return {left:r.left,right:r.right,width:e.scrollWidth,client:e.clientWidth,answer:a.width};});
  assert.ok(challengeBounds.left>=0&&challengeBounds.right<=width+1&&challengeBounds.width<=challengeBounds.client+1&&challengeBounds.answer>=48,'Captcha geometry '+JSON.stringify(challengeBounds));
  if(width<768){
    await p.setViewportSize({width,height:420});
    await p.waitForFunction(()=>document.querySelector('.vz-captcha-dialog').getBoundingClientRect().bottom<=window.innerHeight+1);
    await p.setViewportSize({width,height:844});
  }
  await answer.fill('12');
  const beforeRefresh=await p.evaluate(()=>window.challengeCalls);
  await dialog.getByRole('button',{name:'Другой пример',exact:true}).click();
  await p.waitForFunction(before=>window.challengeCalls===before+1&&document.querySelector('#auth-captcha-answer')?.value==='',beforeRefresh);
  await dialog.getByRole('button',{name:'Отмена',exact:true}).click();
  await dialog.waitFor({state:'detached'});
  assert.equal(await p.evaluate(()=>window.sendCalls.length),0);
  await register.click();
  await answer.waitFor();
  await answer.fill('12');
  await dialog.getByRole('button',{name:'Продолжить',exact:true}).click();
  await card.locator('.vz-auth-otp-stage input').first().waitFor();
  assert.equal(await p.evaluate(()=>window.sendCalls.length),1);
  assert.equal(await p.evaluate(()=>window.sendCalls[0].shouldCreateUser),true);
  assert.equal(await p.evaluate(()=>window.sendCalls[0].data.consent_marketing),false);
  assert.equal(await p.evaluate(()=>window.sendCalls[0].challengeId),'offline-test-challenge');
  await fit();
  assert.deepEqual(await p.evaluate(()=>window.unexpectedRequests),[],'Unexpected backend requests in offline authentication test');
  console.log('AUTH_UNIFIED_STYLE_OK',browser,width);
 },width,browser);
}
