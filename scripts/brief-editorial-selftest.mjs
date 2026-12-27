import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const workspace=readFileSync('components/dashboards/ProjectWorkspace.tsx','utf8');
assert.ok(!workspace.includes('vz-brief-project-menu')&&!workspace.includes('vz-brief-project-bar'),'Brief must use shared project navigation');
assert.equal((workspace.match(/className="vz-project-mobile-bar /g)||[]).length,1,'One shared mobile project bar');
import {testApp} from './workspace-browser.mjs';

// Real wizard and room templates, mocked persistence; no client or production data.
const source = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {QuestionnaireWizard} from './components/QuestionnaireWizard';
import {DEFAULT_QUESTIONNAIRE,ROOM_TYPES} from './data/defaultQuestionnaire';
import {CabinetThemeProvider,useCabinetTheme} from './components/CabinetTheme';
const rooms=ROOM_TYPES.map(r=>({id:r.key+'_1',type:r.key,label:'',index:1}));
window.saved=[];
function Screen(){
 const {toggleTheme}=useCabinetTheme();
 return <main className="p-4"><button type="button" onClick={toggleTheme}>Сменить тему</button><QuestionnaireWizard steps={DEFAULT_QUESTIONNAIRE} initialAnswers={{_selected_rooms:rooms,household_who:['couple'],hobbies:['reading'],left_handed:'no'}} initialStep={0} isCompleted={false} onSave={async(a,s)=>{window.saved.push({a,s});}} onComplete={async()=>{}} /></main>
}
createRoot(document.getElementById('root')).render(<CabinetThemeProvider><Screen/></CabinetThemeProvider>);
`;
for(const [browser,width] of [['chromium',320],['chromium',393],['chromium',1366],['webkit',393]]) {
 await testApp(source, async p=>{
  const section=p.getByRole('combobox',{name:'Раздел анкеты'});
  await section.waitFor();
  const hero=p.locator('.vz-brief-hero');
  assert.equal(await hero.getAttribute('data-editorial'),null,'Decorative image flag must be removed');
  assert.equal(await hero.evaluate(e=>getComputedStyle(e,'::before').backgroundImage),'none','No decorative image in the brief header');
  assert.ok(await hero.evaluate(e=>Math.abs(e.querySelector('.vz-brief-hero-copy').getBoundingClientRect().width-(e.clientWidth-parseFloat(getComputedStyle(e).paddingLeft)-parseFloat(getComputedStyle(e).paddingRight)))<2),'Brief header text must use full available width');
  const options=await section.locator('option').count();
  assert.equal(options,23,'9 base steps plus 14 distinct room templates');
  const household=p.locator('[data-question-id="household_who"]');
  await household.locator('label').filter({hasText:'Один взрослый'}).click();
  assert.equal(await household.getByRole('checkbox',{name:'Пара',exact:true}).isChecked(),false);
  assert.equal(await household.getByRole('checkbox',{name:'Один взрослый',exact:true}).isChecked(),true);
  const hobbies=p.locator('[data-question-id="hobbies"]');
  const expand=hobbies.getByRole('button',{name:/Ещё варианты/});
  await expand.click();
  const games=hobbies.locator('label').filter({hasText:'Игры / консоль'});
  await games.click();
  await hobbies.getByRole('button',{name:'Свернуть варианты'}).click();
  assert.equal(await hobbies.getByRole('checkbox',{name:'Игры / консоль'}).isChecked(),true,'Selected hidden choice must stay visible');
  assert.equal(await hobbies.getByRole('checkbox',{name:'Чтение / библиотека'}).isChecked(),true,'Stored choice must survive');
  await section.selectOption('1');
  await p.waitForFunction(()=>document.querySelector('[aria-label="Раздел анкеты"]')?.value==='1');
  const snapshot=await p.evaluate(()=>window.saved.at(-1));
  assert.equal(snapshot.s,1);
  assert.deepEqual(snapshot.a.household_who,['one']);
  assert.ok(snapshot.a.hobbies.includes('games')&&snapshot.a.hobbies.includes('reading'));
  for(let i=1;i<options;i++){
   if(i!==1)await section.selectOption(String(i));
   await p.waitForFunction(i=>document.querySelector('[aria-label="Раздел анкеты"]')?.value===String(i),i);
   const geometry=await p.locator('[data-questionnaire-wizard]').evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const fields=[...el.querySelectorAll('.vz-brief-field,.vz-brief-choice,.vz-brief-primary,.vz-brief-secondary,.vz-brief-metal')].filter(e=>e.getClientRects().length);
    return {overflow:el.scrollWidth-el.clientWidth,pageOverflow:document.documentElement.scrollWidth-innerWidth,tooSmall:fields.filter(e=>e.getBoundingClientRect().height<43).map(e=>e.textContent?.slice(0,40)),outOfBounds:fields.filter(e=>e.getBoundingClientRect().right>rect.right+2||e.getBoundingClientRect().left<rect.left-2).map(e=>e.textContent?.slice(0,40))};
   });
   assert.ok(geometry.overflow<=2&&geometry.pageOverflow<=2&&geometry.tooSmall.length===0&&geometry.outOfBounds.length===0,JSON.stringify({browser,width,i,geometry}));
  }
  await section.selectOption('3');
  await p.waitForFunction(()=>document.querySelector('[aria-label="Раздел анкеты"]')?.value==='3');
  const palettes=p.locator('.vz-brief-palette');
  assert.ok(await palettes.count()>10,'Color cards are still visible');
  await palettes.first().getByRole('button',{name:'Нравится'}).click();
  assert.equal(await palettes.first().getByRole('button',{name:'Нравится'}).getAttribute('aria-pressed'),'true');
  await section.selectOption('0');
  await p.waitForFunction(()=>document.querySelector('[aria-label="Раздел анкеты"]')?.value==='0');
  // Theme state changes immediately but background-color transitions for 160ms.
  // Wait for the actual painted palette, not just the root theme attribute.
  const selected=household.locator('.is-selected').first();
  const waitPalette=async(theme,bg,fg)=>{
   await p.waitForFunction(({theme,bg,fg})=>{
    const el=document.querySelector('[data-question-id="household_who"] .is-selected');
    if(!el||document.documentElement.dataset.vzTheme!==theme)return false;
    const style=getComputedStyle(el);
    return style.backgroundColor===bg&&style.color===fg;
   },{theme,bg,fg});
   assert.deepEqual(await selected.evaluate(e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.color]}),[bg,fg]);
  };
  await waitPalette('day','rgb(226, 219, 209)','rgb(40, 37, 32)');
  await p.getByRole('button',{name:'Сменить тему'}).click();
  await waitPalette('evening','rgb(72, 65, 55)','rgb(246, 244, 240)');
  assert.equal(await household.getByRole('checkbox',{name:'Один взрослый',exact:true}).isChecked(),true);
  await p.getByRole('button',{name:'Сменить тему'}).click();
  await waitPalette('day','rgb(226, 219, 209)','rgb(40, 37, 32)');
  console.log('BRIEF_THEME_ROUNDTRIP_OK',browser,width);
  console.log('BRIEF_EDITORIAL_OK',browser,width,options);
 },width,browser);
}
