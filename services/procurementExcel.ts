import ExcelJS from 'exceljs';
import { calculation, totals } from './procurementBudget';
import { productGroups, groupUnitPrice } from './procurementGroups';
import type { ProcurementVersion } from './procurementService';

const statuses:Record<string,string>={DRAFT:'Черновик',SUBMITTED:'Ожидает решения',SUPERSEDED:'Заменено',approved:'Согласовано',edits:'Запрошена замена',rejected:'Отклонено'};
export interface WorkbookInput { projectName:string;generatedAt:string;scope:string;rows:ProcurementVersion[];roomOrder?:string[];photo:(id:string)=>Promise<string|null> }
export const safeText=(value:unknown)=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').slice(0,32000);
const date=(v:string|null)=>v?v.split('-').reverse().join('.'):'';
const numeric=(cents:bigint)=>{if(cents>999999999999999n)throw new Error('Сумма слишком велика для точного числового экспорта Excel. Уменьшите область экспорта.');return Number(cents)/100;};
const nameModel=(name:string,model?:string)=>{const a=safeText(name).trim(),b=safeText(model).trim();return !b||a.toLocaleLowerCase('ru')===b.toLocaleLowerCase('ru')?a:a+' — '+b;};
const chunks=(text:string)=>{const chars=Array.from(text),result:string[]=[];for(let i=0;i<chars.length;i+=600)result.push(chars.slice(i,i+600).join(''));return result;};
export async function createProcurementWorkbook(input:WorkbookInput):Promise<Blob>{
 const book=new ExcelJS.Workbook();book.creator='ВИЗИУМ';book.created=new Date(input.generatedAt);
 const photos=new Map<string,Promise<{id:number;width:number;height:number}|null>>();
 const picture=(id:string)=>{let p=photos.get(id);if(!p){p=input.photo(id).then(base64=>{
  if(!base64)return null;const bytes=Uint8Array.from(atob(base64.split(',').pop()!),c=>c.charCodeAt(0));const view=new DataView(bytes.buffer),w=view.getUint32(16),h=view.getUint32(20),scale=Math.min(68/w,64/h);
  return {id:book.addImage({base64,extension:'png'}),width:w*scale,height:h*scale};
 }).catch(()=>null);photos.set(id,p);}return p;};
 const headings=['№','Фото','Наименование / модель','Количество','Единица','Цена за единицу, ₽','Сумма, ₽','Ссылка','Статус'];
 const sheet=(name:string)=>{
  const ws=book.addWorksheet(name,{pageSetup:{orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:.2,right:.2,top:.35,bottom:.35,header:.15,footer:.2}}});
  ws.columns=[{width:5},{width:11},{width:44},{width:11},{width:9},{width:19},{width:17},{width:15},{width:22}];
  ws.mergeCells('A1:I1');ws.getCell('A1').value=safeText(input.projectName);ws.getCell('A1').font={bold:true,size:14};ws.getRow(1).height=24;
  ws.mergeCells('A2:I2');ws.getCell('A2').value='Сформировано: '+new Date(input.generatedAt).toLocaleString('ru-RU')+' · '+safeText(input.scope);ws.getRow(2).height=24;
  ws.addRow([]);ws.headerFooter.oddFooter='&LВИЗИУМ&RСтраница &P из &N';return ws;
 };
 const header=(ws:ExcelJS.Worksheet)=>{const r=ws.addRow(headings);r.height=32;r.font={bold:true,size:11};r.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF1EDE7'}};r.eachCell(c=>c.alignment={wrapText:true,vertical:'middle'});return r.number;};
 const wide=(ws:ExcelJS.Worksheet,text:string)=>{const r=ws.addRow([safeText(text)]);ws.mergeCells(r.number,1,r.number,9);r.font={bold:true,size:12};r.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE9E4DD'}};r.height=25;return r;};
 const add=async(ws:ExcelJS.Worksheet,values:ExcelJS.CellValue[],photoId?:string|null)=>{
  const row=ws.addRow(values);const title=String(values[2]||'');const lines=title.split('\n').reduce((n,p)=>n+Math.max(1,Math.ceil(p.length/40)),0);
  row.height=Math.max(photoId?54:30,Math.min(380,lines*13));row.font={size:11};row.eachCell({includeEmpty:true},cell=>{cell.alignment={vertical:'middle',wrapText:true};cell.border={bottom:{style:'hair',color:{argb:'FFDCD6CD'}}};});
  row.getCell(4).numFmt='0.###';for(const col of [6,7])row.getCell(col).numFmt='#,##0.00 "₽"';
  if(photoId){const p=await picture(photoId);if(p)ws.addImage(p.id,{tl:{col:1,row:row.number-1},ext:{width:p.width,height:p.height},editAs:'oneCell'});else row.getCell(2).value='Фото недоступно';}
  return row;
 };
 const noteRow=(ws:ExcelJS.Worksheet,title:string,checked:string)=>{if(!title&&!checked)return;const row=ws.addRow(['','',safeText(title),'','',checked?'Проверено '+checked:'']);row.font={size:9,color:{argb:'FF756B60'}};row.height=Math.max(16,Math.ceil(title.length/40)*12);row.eachCell(c=>c.alignment={wrapText:true,vertical:'middle'});};
 const subtotal=(ws:ExcelJS.Worksheet,title:string,rows:ProcurementVersion[])=>{const t=totals(rows);const r=ws.addRow([title,'','','','','',numeric(t.known)]);ws.mergeCells(r.number,1,r.number,6);r.font={bold:true,size:11};r.height=24;r.getCell(7).numFmt='#,##0.00 "₽"';if(t.unknown||t.choices)noteRow(ws,'Неполная сумма: без цены — '+t.unknown+'; требуется выбор варианта — '+t.choices,'');};
 const perRoom=sheet('По помещениям'),general=sheet('Общий список');
 const rooms=new Map<string,ProcurementVersion[]>();for(const v of input.rows){const key=v.procurement_snapshot.roomId||v.procurement_snapshot.room;rooms.set(key,[...(rooms.get(key)||[]),v]);}
 const roomLists=[...rooms.values()];if(input.roomOrder)roomLists.sort((a,b)=>{const rank=(v:ProcurementVersion)=>{const i=input.roomOrder!.indexOf(v.procurement_snapshot.room);return i<0?99999:i;};return rank(a[0])-rank(b[0]);});
 let firstHeader=0;
 for(const rows of roomLists){wide(perRoom,rows[0].procurement_snapshot.room.toLocaleUpperCase('ru'));const h=header(perRoom);if(!firstHeader)firstHeader=h;
  for(let i=0;i<rows.length;i++){const v=rows[i],s=v.procurement_snapshot,c=calculation(v),o=c.option,parts=chunks(safeText(o?.characteristics));
   const title=nameModel(s.name,o?.model)+(parts[0]?'\n'+parts[0]:'');const link=o?.link&&/^https?:\/\//i.test(o.link)?{text:'Открыть товар',hyperlink:o.link}:'';
   await add(perRoom,[i+1,'',title,s.quantity,s.unit,o?.price??'Уточняется',c.cost===null?'Уточняется':numeric(c.cost),link,statuses[v.decision_status||v.review_state]||v.review_state],o?.photoVersionId);
   noteRow(perRoom,c.needsChoice?'Требуется выбор варианта':s.priceNeedsReview?'Проверьте актуальность цены':'',date(o?.checkedAt||null));for(const part of parts.slice(1))noteRow(perRoom,part,'');
  }
  subtotal(perRoom,'Итого по комнате',rows);perRoom.addRow([]);
 }
 if(firstHeader)perRoom.pageSetup.printTitlesRow=firstHeader+':'+firstHeader;
 wide(perRoom,'ОБЩИЙ ИТОГ');subtotal(perRoom,'Известная стоимость по проекту',input.rows);
 const h=header(general);general.pageSetup.printTitlesRow=h+':'+h;
 const groups=productGroups(input.rows);for(let i=0;i<groups.length;i++){
  const g=groups[i],o=g.option,parts=chunks(safeText(o?.characteristics)),distribution=g.rows.map(v=>v.procurement_snapshot.room+' — '+v.procurement_snapshot.quantity+' '+g.unit).join('; ');
  const title=nameModel(g.rows[0].procurement_snapshot.name,g.model)+(parts[0]?'\n'+parts[0]:'')+'\n'+distribution;
  const known=g.rows.some(v=>calculation(v).cost!==null);const unitPrice=g.differentPrices||g.unknown?groupUnitPrice(g):o?.price??'Уточняется';
  await add(general,[i+1,'',safeText(title),g.quantity,g.unit,unitPrice,known?numeric(g.known):'Уточняется',o?.link&&/^https?:\/\//i.test(o.link)?{text:'Открыть товар',hyperlink:o.link}:'','Согласовано '+g.approvedQuantity+' из '+g.quantity+' '+g.unit],o?.photoVersionId);
  for(const part of parts.slice(1))noteRow(general,part,'');
  if(g.differentPrices||g.unknown||g.needsChoice)for(const v of g.rows){const c=calculation(v);noteRow(general,v.procurement_snapshot.room+' — '+(c.option?.price===null||!c.option?'Уточняется':c.option.price+' ₽ за '+g.unit)+' · '+(statuses[v.decision_status||v.review_state]||v.review_state),date(c.option?.checkedAt||null));}
  else noteRow(general,'',date(o?.checkedAt||null));
 }
 subtotal(general,'Общий итог: известная стоимость',input.rows);
 const sum=totals(input.rows);
 for(const ws of [perRoom,general]){
  if(sum.approved>0n){const row=ws.addRow(['Из них согласовано','','','','','',numeric(sum.approved)]);ws.mergeCells(row.number,1,row.number,6);row.getCell(7).numFmt='#,##0.00 "₽"';}
  ws.addRow([]);for(const text of ['Комплектация и стоимость актуальны на дату формирования. Цены ориентировочные.','Доставка и монтаж не включены. Согласование предмета не означает оформление заказа.']){const r=ws.addRow([text]);ws.mergeCells(r.number,1,r.number,9);r.height=24;r.font={size:10,color:{argb:'FF756B60'}};}
  ws.eachRow(r=>r.eachCell(c=>c.alignment={...c.alignment,wrapText:true,vertical:'middle'}));ws.pageSetup.printArea='A1:I'+ws.rowCount;
 }
 const buffer=await book.xlsx.writeBuffer();return new Blob([new Uint8Array(buffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
