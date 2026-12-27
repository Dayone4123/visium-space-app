import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import './interiors.css';

const homes = [
  ['6-1', 'Шёпот фактур', 100, 'Гостиная со шпонированными панелями и терракотовым столиком'],
  ['5-2', 'Дом в Каймарах', 75, 'Светлая гостиная с деревянным потолком и зелёной кухней'],
  ['2-2', 'Фактурный дом', 136, 'Гостиная с розовым диваном и кольцевыми светильниками'],
] as const;

function Picture({ id, alt, cover = false }: { id: string; alt: string; cover?: boolean }) {
  const path = '/interiors/' + id;
  return <img key={id} src={path + '.webp'} alt={alt} loading={cover ? 'eager' : 'lazy'}
    srcSet={path + '-720.webp 720w, ' + path + '.webp ' + (id.startsWith('6') ? 1000 : 1200) + 'w'}
    sizes={cover ? '(max-width: 760px) 91vw, 68vw' : '(max-width: 760px) 80vw, 40vw'} />;
}

const notes = [
  ['Подвесы', 'Можно опустить светильники чуть ниже, чтобы вечером свет падал только на стол?', 51, 31],
  ['Картина', 'Покажите, пожалуйста, как будет смотреться работа в более спокойных тонах.', 38, 51],
  ['Стол', 'Хватит ли места для двух дополнительных стульев у торцов?', 62, 64],
] as const;

function Study() {
  const section = useRef<HTMLElement>(null);
  const [detail, select] = useState(0);
  useEffect(() => {
    const node = section.current!;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce), (max-height: 640px)');
    let frame = 0;
    function draw() {
      frame = 0;
      const rect = node.getBoundingClientRect();
      // Reveal during normal viewport entry, with no spacer or sticky ancestor.
      const h = window.innerHeight;
      const position = reduced.matches ? 1 :
        Math.min(1, Math.max(0, (h * .92 - rect.top) / (h * .69)));
      const cut = (100 - position * 100).toFixed(2) + "%";
      if (node.style.getPropertyValue("--cut") !== cut) node.style.setProperty("--cut", cut);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    draw();
    const observer = new ResizeObserver(schedule);
    observer.observe(node);
    window.addEventListener('resize', schedule);
    reduced.addEventListener('change', schedule);
    window.addEventListener('scroll', schedule, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      reduced.removeEventListener('change', schedule);
      window.removeEventListener('scroll', schedule);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <section ref={section} className="vi-study" aria-labelledby="vi-detail">
    <div className="vi-pin">
      <div className="vi-plate">
        <svg viewBox="0 0 280 420" fill="none" stroke="currentColor" strokeWidth=".85" aria-hidden="true">
          <path d="M0 37L223 47L280 0M223 47V256L280 350M0 270L223 256M247 110L270 75V330L247 294ZM87 123H166V243H87ZM88 204L109 157L121 191L153 145L165 162M92 256L171 253L221 270L123 274ZM123 274V280L221 276V270M134 280L138 354H180L185 278M94 257V264L123 280M0 326L160 279M30 420L171 285M260 420L194 280"/>
          {[113,135,144,174,184].map((x,i) => <g key={x}>
            <path d={'M'+x+' 0V'+[157,87,126,137,97][i]}/>
            <circle cx={x} cy={[165,95,134,145,105][i]} r="8"/>
          </g>)}
          <path d="M54 251Q78 245 81 259L94 295H125V302H69ZM70 302L57 357M82 302L73 364M119 302L126 354M258 260Q232 249 228 266L218 304H187V311H243ZM237 311L250 358M193 311L185 351M226 311L222 357"/>
          <path strokeDasharray="3 4" d="M0 244H280M87 73V395M166 73V395M0 354H280"/>
        </svg>
        <Picture id="6-2" alt="Столовая проекта «Шёпот фактур» с группой подвесов над столом" />
        {notes.map(([name,,x,y], i) => <button key={name} type="button" aria-pressed={detail === i}
          onClick={() => select(i)} aria-label={`0${i + 1} ${name}`} style={{left:x+'%',top:y+'%'}}>0{i+1}</button>)}
      </div>
      <div className="vi-note">
        <small>Шёпот фактур　 /　 Столовая</small>
        <h2 id="vi-detail">Обсудить деталь</h2>
        <p>Выберите точку на изображении, чтобы увидеть пример комментария клиента.</p>
        <div aria-live="polite">
          <strong>0{detail+1}　{notes[detail][0]}</strong>
          <blockquote key={detail}>«{notes[detail][1]}»</blockquote>
        </div>
      </div>
    </div>
  </section>;
}

export function InteriorStory({ children }: React.PropsWithChildren) {
  const [index, set] = useState(0);
  const [id, title, area, alt] = homes[index];
  const touch = useRef<React.Touch | null>(null);
  function step(delta: number) {
    set(i => (i + delta + homes.length) % homes.length);
  }
  return <>
    <section className="vi-hero" aria-labelledby="welcome-title">
      <div className="vi-copy">
        <h1 id="welcome-title">Интерьер <em>в деталях</em></h1>
        <p>Планировки, визуализации и чертежи в одном кабинете для вас и вашего дизайнера.</p>
        {children}
      </div>
      <figure aria-label="Проекты Виолетты Козловской">
        {[-1, 1].map(delta => {
          const [image] = homes[(index + delta + homes.length) % homes.length];
          return <div key={delta} aria-hidden="true" className={delta < 0 ? 'vi-wing vi-before' : 'vi-wing vi-after'}>
            <img src={'/interiors/' + image + '-720.webp'} alt="" loading="lazy" />
          </div>;
        })}
        <div className="vi-frame" onTouchStart={e => { touch.current = e.touches.length === 1 ? e.touches[0] : null; }}
          onTouchMove={e => { if (e.touches.length > 1) touch.current = null; }}
          onTouchCancel={() => { touch.current = null; }}
          onTouchEnd={e => {
            if (!touch.current) return;
            const dx = e.changedTouches[0].clientX - touch.current.clientX;
            const dy = e.changedTouches[0].clientY - touch.current.clientY;
            touch.current = null;
            if (Math.abs(dx) > Math.max(50, Math.abs(dy)*2)) step(dx < 0 ? 1 : -1);
          }}>
          <Picture id={id} alt={alt} cover />
        </div>
        <figcaption>
          <button type="button" aria-label="Предыдущий проект" onClick={() => step(-1)}><ChevronLeft/></button>
          <div aria-live="polite" aria-atomic="true">
            <span key={id}>{title} · {area} м²</span>
            <div className="vi-dots" aria-hidden="true">
              {homes.map(([key]) => <i key={key} data-active={id === key} />)}
            </div>
          </div>
          <button type="button" aria-label="Следующий проект" onClick={() => step(1)}><ChevronRight/></button>
        </figcaption>
      </figure>
      <a className="vi-credit" href="https://kozlovskaya-designer.ru/" target="_blank" rel="noopener noreferrer">
        Проекты Виолетты Козловской <span aria-hidden="true">↗</span>
      </a>
    </section>
    <Study/>
  </>;
}

/** The picture follows normal document scroll. A manual comparison lasts until the scene leaves view. */
function useComparison() {
  const panel = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLInputElement>(null);
  const manual = useRef(false);
  useEffect(() => {
    const node = panel.current!;
    const range = control.current!;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    function draw() {
      frame = 0;
      const rect = node.getBoundingClientRect();
      const h = window.innerHeight;
      if (rect.bottom <= 0 || rect.top >= h) manual.current = false;
      if (manual.current) return;
      const visible = reduced.matches ? 1 : Math.max(0, Math.min(1, (h * .91 - rect.top) / (h * .64)));
      const step = Math.round(visible * 100);
      if (range.valueAsNumber !== step) range.valueAsNumber = step;
      if (node.style.getPropertyValue('--paint') !== step + '%') node.style.setProperty('--paint', step + '%');
    }
    const queue = () => { if (!frame) frame = requestAnimationFrame(draw); };
    const reset = () => { manual.current = false; queue(); };
    const observe = new ResizeObserver(queue);
    observe.observe(node);
    observe.observe(document.body);
    draw();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    reduced.addEventListener('change', reset);
    return () => {
      observe.disconnect();
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      reduced.removeEventListener('change', reset);
      cancelAnimationFrame(frame);
    };
  }, []);
  const compare = (value: number) => {
    manual.current = true;
    if (control.current) control.current.valueAsNumber = value;
    panel.current?.style.setProperty('--paint', value + '%');
  };
  return { panel, control, compare };
}

const finishes = [
  ['Панели', 'Натуральные оттенки дерева', 'Вертикальный рисунок шпона подчёркивает высоту стены. Тумба продолжает линию панелей.', 72, 26, '#997458'],
  ['Столик', 'Терракотовый акцент', 'Тёмный столик выделяется на светлом ковре. Округлый край смягчает прямые линии мебели.', 42, 67, '#7b3330'],
  ['Ковёр', 'Светлая фактура', 'Ковёр объединяет зону отдыха. На его светлой поверхности хорошо видны силуэты дивана и столика.', 63, 81, '#d4c7b5'],
] as const;

function LivingRoomDrawing() {
  return <svg viewBox="0 0 520 780" fill="none" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true">
    <g opacity=".45" strokeWidth="1" strokeDasharray="9 6">
      <path d="M0 139H520M189 10V776M0 402H520M0 460H520M429 0V780M0 717L520 513" />
    </g>
    <path d="M0 79L189 140L431 18L520 120M189 140V328M244 112V308M244 398V446M431 18V551L462 545V53M382 541L431 552M0 173L20 185V479M0 161L32 179V485M87 495V222L169 264V310M87 241L158 277V305M87 308L157 324M87 327L154 343M0 282L19 286M0 302L19 305M486 546V281L520 290M486 312L520 309M487 546L520 531M191 443L339 458L383 455V531L344 542L291 530M182 502V447L191 443M182 447L344 465L383 458M344 465V542M213 451V503M290 459V525M431 551V563L520 581M459 545V556" />
    <g opacity=".62" strokeWidth="1">
      <path d="M290 89V298M290 401V449M345 61V289M345 402V455M389 39V543M396 39V544M449 40V546M302 82V301M190 61L256 4" />
      {Array.from({ length: 10 }, (_,i)=><path key={i} d={`M${181+i*25} 767L${240+i*25} 780M${385+i*16} 703L${436+i*16} 647`} />)}
    </g>
    <path strokeWidth="2.4" d="M227 309L350 290V400L227 398ZM133 88L263 0M63 312V343" />
    <ellipse cx="62" cy="327" rx="6" ry="15"/>
    <path d="M147 470H181V505L150 511ZM164 469Q155 363 121 348Q151 347 166 432Q169 368 195 351Q177 379 168 440Q179 395 214 389Q177 408 173 469Z" />
    {Array.from({length:7},(_,i)=><path key={i} d={`M166 400Q${166+i*9} ${322+i*4} ${203+i*2} ${298+i*9}Q170 340 166 400M166 383Q143 327 ${120+i*4} ${319-i*2}Q163 322 166 383`} />)}
    <circle cx="105" cy="428" r="18"/><path d="M105 446V477M89 426H86M112 496V483H143L147 521M124 498V524" />
    <path d="M91 694L184 762L520 606L293 538M0 502L15 490L113 519L161 525L215 523Q229 525 229 536L227 636L12 714L0 706ZM12 714L8 577Q10 571 22 570L218 526M0 549L53 536L120 548M0 486L32 484L98 498L118 525" />
    <path d="M149 518C139 498 221 500 267 512C312 525 301 547 230 538M230 543Q293 552 297 532V527M234 544V581Q251 593 273 583L277 545M0 742L85 696M263 780L521 636M374 780L521 693M90 779L128 725"/>
    <circle cx="345" cy="550" r="12" />
  </svg>;
}

export function FinishStudy() {
  const { panel, control, compare } = useComparison();
  const [detail, select] = useState(0);
  const [name, title, explanation,,, colour] = finishes[detail];
  return <section id="palette" className="vi-palette" aria-labelledby="palette-title">
    <div className="vi-intro">
      <p>Шёпот фактур　 /　Гостиная</p>
      <h2 id="palette-title">Палитра <em>гостиной</em></h2>
      <p>Выберите точку на изображении, чтобы рассмотреть сочетание материалов.</p>
    </div>
    <div ref={panel} className="vi-compare">
      <div className="vi-art">
        <LivingRoomDrawing />
        <Picture id="6-1" alt="Гостиная с деревянными панелями, терракотовым столиком и светлым ковром" />
        {finishes.map(([label,,,x,y],i) =>
          <button type="button" key={label} aria-label={`0${i+1} ${label}`} aria-pressed={i===detail}
            onClick={()=>select(i)} style={{left:x+'%',top:y+'%'}}>0{i+1}</button>)}
      </div>
      <div className="vi-range">
        <button type="button" onClick={()=>compare(0)}>Эскиз</button>
        <input ref={control} type="range" min="0" max="100" defaultValue="100" aria-label="Доля визуализации гостиной в процентах" onChange={e=>compare(e.currentTarget.valueAsNumber)} />
        <button type="button" onClick={()=>compare(100)}>Интерьер</button>
      </div>
    </div>
    <div className="vi-swatch" aria-live="polite" aria-atomic="true">
      <div><i style={{backgroundColor:colour}} aria-hidden="true"/>0{detail+1}　{name}</div>
      <h3>{title}</h3>
      <p key={detail}>{explanation}</p>
    </div>
  </section>;
}
