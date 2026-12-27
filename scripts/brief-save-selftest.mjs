import assert from 'node:assert/strict';
import { testApp } from './workspace-browser.mjs';

// Real tab, wizard and Supabase client. Intercept every request before the network.
const fixture = `
import React from 'react'
import {createRoot} from 'react-dom/client'
import {QuestionnaireTab} from './components/QuestionnaireTab'
import {DEFAULT_QUESTIONNAIRE as steps} from './data/defaultQuestionnaire'
const original = [...steps]
steps.splice(0,steps.length,...['Комната','Свет'].map((title,i)=>({
    id:'step'+i,title,groups:[{title,questions:[{id:'q'+i,label:title,type:'text',required:true}]}]
})))
window.calls=[]
window.mode='ok'
const row={id:'q',project_id:'p',mode:'default',revision:7,current_step:0,answers:{},is_completed:false}
window._fetch=async (url,options={})=>{
    const path=new URL(String(url)).pathname
    if(path.endsWith('/project_questionnaires'))return Response.json([row])
    if(path.endsWith('/questionnaire_save_answers')){
        const body=JSON.parse(options.body)
        window.calls.push(body)
        if(window.mode==='hold') await new Promise(resolve=>{window.release=resolve})
        if(window.mode==='offline') return Response.json({message:'offline'},{status:503})
        if(window.mode==='conflict'||body.p_expected_revision!==row.revision)
            return Response.json({message:'questionnaire_version_conflict'},{status:409})
        Object.assign(row,{revision:row.revision+1,answers:body.p_answers,current_step:body.p_step,is_completed:body.p_complete})
        return Response.json(row)
    }
    if(options.method==='DELETE')window.calls.push('delete')
    if(path.endsWith('/notify-questionnaire-done'))window.calls.push('notify')
    return Response.json([])
}
window.mount=(role='CLIENT',photo=false,full=false)=>{
    if(full) steps.splice(0,steps.length,...original)
    if(photo){
        steps[0].groups[0].questions=[{id:'styles',label:'Стиль',type:'style_cards'}]
        row.answers={styles:['custom_1'],styles_custom_1:{url:'https://demo.invalid/storage/v1/object/public/project-files/owner/projects/p/QUESTIONNAIRE/style_1_a.jpg'}}
    }
    createRoot(document.querySelector('#root')).render(<QuestionnaireTab projectId="p" clientId="c" currentUser={{role,id:role==='CLIENT'?'c':'d'}}/>)
}
`;

for (const width of [390, 1366]) {
  await testApp(
    fixture,
    async (p) => {
      await p.clock.install();
      await p.evaluate(() => window.mount());
      const next = p.getByText('Далее', { exact: true });
      const submit = p.getByText('Отправить', { exact: true });
      const answer = p.locator('input').first();
      const calls = () => p.evaluate(() => window.calls);
      const mode = (value) =>
        p.evaluate((v) => {
          window.mode = v;
        }, value);
      const alert = p.getByRole('alert');
      await next.waitFor();
      await p.clock.fastForward(61000);
      await next.click();
      await p.getByText('Заполните обязательное поле').waitFor();
      assert.deepEqual(await calls(), []);
      await answer.fill('Кухня');
      await mode('offline');
      await next.click();
      await alert.waitFor();
      assert.equal(await answer.inputValue(), 'Кухня');
      assert.equal(await submit.count(), 0);
      await p.clock.fastForward(61000);
      assert.equal((await calls()).length, 1);
      await mode('ok');
      await next.evaluate((button) => {
        button.click();
        button.click();
      });
      await submit.waitFor();
      assert.deepEqual(
        (await calls()).map((x) => [x.p_step, x.p_expected_revision]),
        [
          [1, 7],
          [1, 7],
        ],
      );

      // Typing after the snapshot was sent must schedule a second save.
      await mode('hold');
      await answer.fill('Лампа');
      await p.clock.fastForward(31000);
      await p.waitForFunction(() => window.release !== undefined);
      assert.equal(await submit.isDisabled(), true);
      await answer.fill('Лампа над столом');
      await p.evaluate(() => {
        window.mode = 'ok';
        window.release();
      });
      await p.getByText('Есть несохранённые ответы').waitFor();
      await p.clock.fastForward(31000);
      await p.getByText(/Сохранено в/).waitFor();
      await p.clock.fastForward(61000);
      assert.deepEqual(
        (await calls())
          .slice(2)
          .map((x) => [x.p_answers.q1, x.p_expected_revision]),
        [
          ['Лампа', 8],
          ['Лампа над столом', 9],
        ],
      );

      await mode('conflict');
      await p.getByText('Назад', { exact: true }).click();
      await p.getByText(/в другой вкладке/).waitFor();
      assert.equal(await answer.inputValue(), 'Лампа над столом');
      await p.getByRole('combobox', { name: 'Раздел анкеты' }).selectOption('0');
      await p.waitForFunction(() => window.calls.length === 6);
      await submit.click();
      await p.waitForFunction(() => window.calls.length === 7);
      await alert.waitFor();
      assert.equal(await answer.inputValue(), 'Лампа над столом');
      assert.ok(
        (await calls()).slice(4).every((x) => x.p_expected_revision === 10),
      );
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      console.log(
        'PASS',
        width,
        'validation, idle, failed transition, retry, edits in flight, conflict, no notification',
      );
    },
    width,
  );
}

await testApp(fixture, async (p) => {
  await p.evaluate(() => {
    window.mode = 'offline';
    window.mount('CLIENT', true);
  });
  await p.getByRole('button', { name: 'Убрать фото' }).click();
  await p.getByRole('alert').waitFor();
  assert.equal(await p.evaluate(() => window.calls.length), 1);
  await p.evaluate(() => {
    window.mode = 'ok';
  });
  await p.getByText('Сохранить', { exact: true }).click();
  await p.waitForFunction(() => window.calls.includes('delete'));
  assert.deepEqual(
    await p.evaluate(() => window.calls.map((x) => x.p_expected_revision ?? x)),
    [7, 7, 'delete'],
  );
  console.log(
    'PASS photo retained after rejected save, removed only after confirmed retry',
  );
});

await testApp(fixture, async (p) => {
  await p.evaluate(() => window.mount('DESIGNER'));
  await p.getByText('Далее', { exact: true }).click();
  await p.waitForFunction(() => document.querySelector('[aria-label="Раздел анкеты"]')?.value === '1');
  assert.equal(await p.getByText('Далее', { exact: true }).isDisabled(), true);
  assert.deepEqual(await p.evaluate(() => window.calls), []);
  console.log(
    'PASS designer navigates an incomplete questionnaire without writes',
  );
});

await testApp(fixture, async (p) => {
  await p.evaluate(() => window.mount());
  await p.locator('input').first().fill('Зал');
  await p.getByText('Далее', { exact: true }).click();
  await p.getByText('Отправить', { exact: true }).waitFor();
  await p.locator('input').first().fill('Бра');
  await p.getByText('Отправить', { exact: true }).evaluate((button) => {
    button.click();
    button.click();
  });
  await p.waitForFunction(() => window.calls.includes('notify'));
  assert.deepEqual(
    await p.evaluate(() => window.calls.map((x) => x.p_complete ?? x)),
    [false, true, 'notify'],
  );
  console.log(
    'PASS double submit yields one completion and one mock notification',
  );
});

await testApp(fixture, async (p) => {
  await p.evaluate(() => {
    window.mode = 'offline';
    window.mount('CLIENT', false, true);
  });
  const field = p.locator('[data-question-id="residents"] textarea');
  await field.fill('Двое взрослых');
  const section = p.getByRole('combobox', { name: 'Раздел анкеты' });
  await section.selectOption('1');
  await p.getByRole('alert').waitFor();
  assert.equal(await field.inputValue(), 'Двое взрослых');
  await p.evaluate(() => {
    window.mode = 'ok';
  });
  await section.selectOption('1');
  await p.locator('[data-question-id="city"] input').waitFor();
  assert.equal(await section.inputValue(), '1');
  assert.equal(
    await p.evaluate(() => window.calls.at(-1).p_answers.residents),
    'Двое взрослых',
  );
  await p.getByText('Назад', { exact: true }).click();
  await field.waitFor();
  assert.equal(await field.inputValue(), 'Двое взрослых');
  assert.deepEqual(
    await p.evaluate(() => window.calls.map((x) => x.p_step)),
    [1, 1, 0],
  );
  console.log(
    'PASS standard brief: retry section change, preserve answers and return',
  );
});
