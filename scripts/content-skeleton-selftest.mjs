import assert from 'node:assert/strict';
import {testApp} from './workspace-browser.mjs';

const source=[
 "import React,{useState} from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import {ContentSkeleton} from './components/ui/LoadingSkeleton';",
 "import {StorageImage} from './components/StorageImage';",
 "window._fetch=async()=>Response.json([]);",
 "function Screen(){const [src,setSrc]=useState(null);return <main style={{padding:16}}><button id='load' onClick={()=>setSrc('/skeleton-test.svg')}>Загрузить</button><button id='missing' onClick={()=>setSrc('#')}>Нет файла</button><div id='media' className='relative w-full h-40 overflow-hidden'>{src&&<StorageImage url={src} alt='Тестовое изображение' className='w-full h-full object-cover'/>}</div><ContentSkeleton kind='projects' label='Загрузка проектов' count={2}/><ContentSkeleton kind='products' label='Загрузка товаров' count={2}/><ContentSkeleton kind='brief' label='Загрузка анкеты' count={1}/></main>}",
 "document.documentElement.dataset.vzTheme='day';createRoot(document.getElementById('root')).render(<Screen/>);"
].join('\n');
for(const [browser,width] of [['chromium',320],['chromium',393],['chromium',1366],['webkit',393]]){
 await testApp(source,async p=>{
  p.setDefaultTimeout(10000);
  const projects=p.getByRole('status',{name:'Загрузка проектов'});
  await projects.waitFor();
  assert.equal(await projects.locator('.vz-skeleton-project').count(),2);
  assert.equal(await projects.locator('button,a,input').count(),0);
  assert.equal(await projects.locator('.animate-spin').count(),0);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'Horizontal overflow');
  const block=projects.locator('.vz-skeleton-block').first();
  const day=await block.evaluate(e=>({bg:getComputedStyle(e).backgroundColor,animation:getComputedStyle(e,'::after').animationName}));
  assert.equal(day.animation,'vz-skeleton-sweep');
  assert.equal(day.bg,'rgb(236, 233, 229)');
  await p.evaluate(()=>document.documentElement.dataset.vzTheme='evening');
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('.vz-skeleton-block')).backgroundColor==='rgb(54, 51, 45)');
  await p.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await block.evaluate(e=>getComputedStyle(e,'::after').animationName),'none');
  await p.emulateMedia({reducedMotion:'no-preference'});
  let release;const gate=new Promise(resolve=>{release=resolve});
  await p.route('**/skeleton-test.svg',async route=>{
   await gate;
   await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#987"/></svg>'});
  });
  const media=p.locator('#media');
  await p.locator('#load').click();
  const pending=media.getByRole('status',{name:'Загрузка изображения'});
  try{
   await pending.waitFor();
   const before=await media.boundingBox(),placeholder=await pending.boundingBox();
   assert.ok(before&&placeholder&&Math.abs(before.height-placeholder.height)<1&&Math.abs(before.width-placeholder.width)<1,'Preview geometry changed');
   assert.equal(await pending.locator('.animate-spin').count(),0);
   release();
   await pending.waitFor({state:'detached'});
   await p.waitForFunction(()=>{const img=document.querySelector('#media img');return img?.complete&&img.naturalWidth>0;});
   const after=await media.boundingBox();
   assert.deepEqual(after,before,'Image loading displaced its container');
  }finally{release();}
  await p.locator('#missing').click();
  await media.getByText('Изображение недоступно',{exact:true}).waitFor();
  assert.equal(await pending.count(),0,'Unavailable media must not display endless skeleton');
  assert.equal(await media.getByRole('button',{name:'Загрузить снова'}).count(),1);
  console.log('CONTENT_SKELETON_OK',browser,width);
 },width,browser);
}
