/* School ICSE papers: one data file per paper (window.SP). Built for the same look as the board papers. */
'use strict';
(function(){
const S=window.SP,M=window.M||{},CM=window.COMMON||{};
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=(s)=>String(s==null?'':s).replace(/[&<>"]/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ULN=(s,u)=>{s=String(s==null?'':s);const r=[];(u||[]).forEach(x=>{const i=s.indexOf(x);if(i>=0)r.push([i,i+x.length])});r.sort((a,b)=>a[0]-b[0]);let o='',p=0;r.forEach(([a,b])=>{if(a<p)return;o+=esc(s.slice(p,a))+'<u>'+esc(s.slice(a,b))+'</u>';p=b});return o+esc(s.slice(p))};
const KEY='sp:'+S.slug+':';
const store={get(k){try{return localStorage.getItem(KEY+k)||''}catch(e){return ''}},set(k,v){try{localStorage.setItem(KEY+k,v)}catch(e){}}};
const PLANS={
 opinion:[['Introduction','Say what the subject is and give your opinion: je suis pour / contre (présent).'],['Arguments','Two or three reasons for your opinion, then one reason for the other side (mais, cependant, en revanche).'],['A short example','A real example from your life or a friend’s (passé composé + imparfait).'],['Conclusion','Your final opinion in one or two sentences (à mon avis, il faut + infinitif, futur).']],
 story:[['Introduction','Say what, where, when and with whom (imparfait for the scene).'],['What happened','The main events in order: d’abord, puis, ensuite, soudain (passé composé).'],['Feelings','How you felt and what other people did (imparfait + passé composé).'],['Conclusion','What you learned or hope for next time (présent, futur).']],
 future:[['Introduction','Say what you would be or do (si + imparfait → conditionnel).'],['Three things','Three actions you would take, each in a separate sentence (je ferais, je donnerais, je construirais).'],['Why','Explain how it would help other people or your country.'],['Conclusion','Say that it is only a dream, and what you will do in real life (futur).']],
 tech:[['Introduction','Say how technology is part of daily life today (présent).'],['Good points','School, work, news, family far away, health (présent).'],['Bad points','Time lost, health, privacy, less talking to people (présent).'],['Advice and conclusion','Two pieces of advice (il faut, on doit + infinitif) and what the future may bring (futur).']],

 world:[['Introduction','Say what the world is like today (présent) and what worries you.'],['The problems','Two or three problems: pollution, climate, water, waste (présent).'],['In 20 years','What life may be like for young people: futur simple, and si + présent → futur.'],['Conclusion','What we must do now (il faut + infinitif) and your hope for the future.']],
 desc:[['Step 1 · Describe','What you see: where, who, what they do, colours, weather (présent). About one paragraph.'],['Step 2 · What it suggests','Choose the theme the picture makes you think of, and write about it with your own ideas.'],['Example','A short personal example or memory linked to the theme (passé composé + imparfait).'],['Conclusion','A message for the reader (il faut + infinitif, futur).']]
};
const LKIND={friend:CM.FORMAT,parents:CM.FORMAT_P,sibling:CM.FORMAT_S};
const mapLinks=(ks)=>(ks||[]).filter((k)=>M[k]).map((k)=>`<div class="map"><b>${esc(M[k].t)}</b><a class="btn p" href="/resources/icse-writing/${M[k].f}/full-guide-map/">Mind map</a><a class="btn" href="/resources/icse-writing/${M[k].f}/vocab-map/">Vocabulary</a></div>`).join('')||'<p class="muted">No mind map for this theme yet.</p>';
const phr=(a)=>`<ul class="tight">${(a||[]).map(([f,e])=>`<li class="fr">${esc(f)}<br><span class="muted en">${esc(e)}</span></li>`).join('')}</ul>`;
const taBox=(id,ph)=>`<textarea id="ta-${id}" placeholder="${esc(ph||'Write here…')}"></textarea><p class="muted"><span class="count" id="ct-${id}"></span> Your text is saved on this device only.</p>`;
const wire=(root)=>$$('textarea',root).forEach((t)=>{const id=t.id.slice(3);t.value=store.get(id);const c=$('#ct-'+id,root);const up=()=>{const n=(t.value.trim().match(/\S+/g)||[]).length;if(c)c.textContent=n+' words.'};up();t.addEventListener('input',()=>{store.set(id,t.value);up()})});
const V={};
const marks=S.marks||{};
const QN=S.qn||{},qn=(k,d)=>QN[k]||d,mk=(v,d)=>S.qn?v:(v||d);
const MS=(v)=>v?' · '+esc(v)+' marks':'';
V.plan=()=>`<div class="card"><h2>${esc(S.title)}</h2><p>${esc(S.sub)}</p>${S.source?`<p class="muted">${esc(S.source)}</p>`:''}</div>
<div class="note"><b>Draft answers.</b> The questions are exactly as printed in the school paper, including any typing mistakes. The answers, plans and model texts were written by Claude and have <b>not yet been checked by Haresh Sir</b>. If your teacher gives a different answer, follow your teacher.</div>
<div class="card"><h2>What is in this paper</h2><table class="tbl"><tr><th>Question</th><th>Marks</th><th>What you will find</th></tr>
${(S.essays||S.pic)?`<tr><td><a href="#q1">Q1 Essay</a></td><td>${esc(marks.q1||15)}</td><td>${(S.essays||[]).length+(S.pic?1:0)} topics, each with its mind maps, a plan and sentences to use.</td></tr>`:''}
${S.letters?`<tr><td><a href="#q2">Q2 Letter</a></td><td>${esc(marks.q2||15)}</td><td>${S.letters.length} letters, each with the letter format, ideas, sentences and mind maps.</td></tr>`:''}
${S.comp?`<tr><td><a href="#q3">Q${qn('q3',3)} Reading</a></td><td>${esc(mk(marks.q3,10))}</td><td>The passage, the questions, and a model answer with the part of the text it comes from.</td></tr>`:''}
${S.grammar?`<tr><td><a href="#q4">Q${qn('q4',4)} Grammar</a></td><td>${esc(mk(marks.q4,15))}</td><td>Tick your answers and check them. Every answer has the reason.</td></tr>`:''}
${(S.trans||S.dial)?`<tr><td><a href="#q5">Q${qn('q5',5)} Translate and dialogue</a></td><td>${esc(marks.q5||'')}</td><td>Translations and a dialogue: write first, then open the draft model.</td></tr>`:''}</table></div>
${S.qn?'':`<div class="card"><h2>A plan for the three hours</h2><table class="tbl"><tr><th>Part</th><th>Time</th></tr><tr><td>Read the paper and choose your topics (the first 15 minutes are for reading)</td><td>15 min</td></tr><tr><td>Q4 Grammar</td><td>25 min</td></tr><tr><td>Q3 Reading</td><td>25 min</td></tr><tr><td>Q5 Translations and dialogue</td><td>45 min</td></tr><tr><td>Q2 Letter</td><td>30 min</td></tr><tr><td>Q1 Essay</td><td>30 min</td></tr><tr><td>Check: tenses, agreements, accents, word count</td><td>10 min</td></tr></table></div>`}`;
V.q1=()=>{const tabs=(S.essays||[]).map((e)=>`<button type="button" class="tab" role="tab" data-et="${e.n}" aria-selected="${e.n===1}">Topic ${e.n}</button>`).join('')+(S.pic?`<button type="button" class="tab" role="tab" data-et="pic" aria-selected="false">Picture</button>`:'');
return `<div class="card"><h2>Q1 · Essay of about 200 words · ${esc(marks.q1||15)} marks</h2><p>Choose <b>one</b> topic. Open the plan first, then write.</p><div class="seg" role="tablist">${tabs}</div></div><div id="essay"></div>`};
function essayView(n){
 if(n==='pic'){const p=S.pic;return `<div class="card"><h2>Describe the picture, or say what it suggests</h2><p class="fr">${esc(p.fr||'Faites une description de l’image donnée ci-dessous ou décrivez ce qu’elle vous suggère.')}</p>${p.img?`<p><img class="pic" src="${esc(p.img)}" alt="${esc(p.alt||'')}" style="max-width:100%;height:auto;border-radius:12px"></p>`:`<p class="note">${esc((typeof p.noimg==='string'&&p.noimg)||p.alt||'The picture is printed in the school paper and is not shown here.')}</p>`}
 <h3>What to do</h3>${PLANS.desc.map(([a,b])=>`<p><b>${esc(a)}.</b> ${esc(b)}</p>`).join('')}
 <h3>Words for this picture</h3>${phr(p.v)}<h3>Mind maps that may help</h3>${mapLinks(p.maps)}${taBox('pic','Write about the picture here…')}</div>`}
 const e=(S.essays||[]).find((x)=>x.n===+n);
 return `<div class="card"><h2>Topic ${e.n}</h2><p class="fr">${esc(e.fr)}</p><p class="en muted">${esc(e.en)}</p>
 <h3>Mind maps for this topic</h3>${mapLinks(e.maps)}
 <details><summary>A plan for this essay</summary>${(e.plan||PLANS[e.type||'story']).map(([a,b])=>`<p><b>${esc(a)}.</b> ${esc(b)}</p>`).join('')}</details>
 <details><summary>Sentences you can use</summary>${phr(e.ph)}</details>${taBox('e'+e.n,'Write your essay here…')}</div>`}
V.q2=()=>{const tabs=S.letters.map((l,i)=>`<button type="button" class="tab" role="tab" data-lt="${i}" aria-selected="${i===0}">Letter ${i+1}</button>`).join('');return `<div class="card"><h2>Q2 · Letter of about 150 words · ${esc(marks.q2||15)} marks</h2><p>Choose <b>one</b> letter.</p><div class="seg" role="tablist">${tabs}</div></div><div id="letter"></div>`};
function letterView(i){const l=S.letters[i];const f=l.kind==='none'?[]:(LKIND[l.kind||'friend']||CM.FORMAT||[]);
 return `<div class="card"><h2>Letter ${i+1}</h2><p class="fr">${esc(l.fr)}</p><p class="en muted">${esc(l.en)}</p>
 <details open><summary>Ideas to put in the letter</summary><ul class="tight">${(l.cues||[]).map((c)=>`<li>${esc(c)}</li>`).join('')}</ul></details>
 ${f.length?`<details><summary>The letter format, step by step</summary><table class="tbl">${f.map(([a,b])=>`<tr><td><b>${esc(a)}</b></td><td>${esc(b)}</td></tr>`).join('')}</table></details>`:''}
 <details><summary>Sentences you can use</summary>${phr(l.ph)}</details>
 <h3>Mind maps that may help</h3>${mapLinks(l.maps)}${taBox('l'+i,'Write your letter here…')}</div>`}
V.q3=()=>{const C=S.comp;return `<div class="card"><h2>Q${qn('q3',3)} · Reading${S.qn?MS(marks.q3):' · '+esc(marks.q3||10)+' marks'}</h2><p>${esc(C.instr||'Read the passage and answer the questions in French, without copying the sentences of the text.')}</p>${C.title?`<h3>${esc(C.title)}</h3>`:''}${C.passage.split('\n').map((p)=>`<p class="fr">${esc(p)}</p>`).join('')}${C.gloss?`<p class="muted">${esc(C.gloss)}</p>`:''}</div>
<div class="card"><h2>Answer rules</h2><ul class="tight"><li>Answer in a <b>full sentence</b>, using the verb from the question.</li><li>Do not copy the text: change the words or the order.</li><li>Give as many points as the marks: 2 marks means 2 points.</li></ul></div>
${C.qs.map((q,i)=>`<div class="card"><p class="fr"><b>(${esc(q.n||i+1)})</b> ${esc(q.fr)} ${q.marks?`<span class="muted">[${esc(q.marks)}]</span>`:''}</p><textarea id="ta-c${i}" class="sm" placeholder="Your answer…"></textarea><details><summary>Show the draft model answer</summary><p class="fr"><b>${esc(q.a)}</b></p>${q.pts?`<p class="muted">Points: ${esc(q.pts)}</p>`:''}${q.why?`<p class="muted">${esc(q.why)}</p>`:''}</details></div>`).join('')}`};
V.q4=()=>`<div class="card"><h2>Q${qn('q4',4)} · Grammar${S.qn?MS(marks.q4):' · '+esc(marks.q4||15)+' marks'}</h2><p>Tick one answer for each question, then press <b>Check my answers</b>. Every answer comes with the reason.</p></div>${S.grammar.map((g,gi)=>`<div class="card" data-g="${gi}"><h2>${esc(g.s)}</h2>${g.ctx?`<p class="fr">${esc(g.ctx)}</p>`:''}${g.items.map((it,ii)=>`<div class="q" data-i="${ii}"><p class="fr">${ULN(it.q,it.u)}</p>${it.o.map((o,oi)=>`<label class="opt"><input type="radio" name="g${gi}i${ii}" value="${oi}"><span class="fr"><b>${'abcd'[oi]})</b> ${esc(o)}</span></label>`).join('')}<div class="exp" hidden></div></div>`).join('')}</div>`).join('')}<div class="card"><div class="row"><button type="button" class="btn p" id="gcheck">Check my answers</button><button type="button" class="btn" id="greset">Start again</button></div><p class="score" id="gscore"></p></div>`;
V.q5=()=>{const T=S.trans,D=S.dial;const tr=(id,h,src,cls,ans,m)=>`<div class="card"><h2>${h}${m?' · '+esc(m)+' marks':''}</h2>${src.split('\n').map((p)=>`<p class="${cls}">${esc(p)}</p>`).join('')}${taBox(id,'Write your translation here…')}<details><summary>Show the draft translation</summary>${ans.split('\n').map((p)=>`<p class="${cls==='fr'?'en':'fr'}"><b>${esc(p)}</b></p>`).join('')}</details></div>`;
return `<div class="card"><h2>Q${qn('q5',5)} · Translation and dialogue</h2><p>Translate by meaning, not word for word. Write first, then open the draft model to compare.</p></div>${T&&T.items?T.items.map((x,i)=>tr('tri'+i,x.h,x.src,x.lang==='en'?'en':'fr',x.ans,S.qn?x.marks:(x.marks||10))).join(''):''}${T&&T.fe?tr('trfe','Translate into English',T.fe.src,'fr',T.fe.ans,T.fe.marks||10):''}${T&&T.ef?tr('tref','Translate into French',T.ef.src,'en',T.ef.ans,T.ef.marks||10):''}
${D?`<div class="card"><h2>Dialogue${S.qn?MS(D.marks):' · '+esc(D.marks||5)+' marks'}</h2><p class="fr">${esc(D.fr)}</p><ul class="tight">${D.cues.map((c)=>`<li>${esc(c)}</li>`).join('')}</ul><p>Cover all the cues. Begin with a greeting and end with a goodbye. About 10 lines.</p>${taBox('dial','Moi : Bonjour…')}<details><summary>Show a draft model dialogue</summary>${D.model.map(([w,t])=>`<p class="fr"><b>${esc(w)} :</b> ${esc(t)}</p>`).join('')}</details></div>`:''}`};
const TABS=[['plan','Start here'],(S.essays||S.pic)&&['q1','Q1 Essay'],S.letters&&['q2','Q2 Letter'],S.comp&&['q3','Q'+qn('q3',3)+' Reading'],S.grammar&&['q4','Q'+qn('q4',4)+' Grammar'],(S.trans||S.dial)&&['q5','Q'+qn('q5',5)+' Translate']].filter(Boolean);
if(S.order)TABS.sort((a,b)=>(a[0]==='plan'?-1:b[0]==='plan'?1:S.order.indexOf(a[0])-S.order.indexOf(b[0])));
function show(k){if(!V[k])k='plan';$$('#tabs .tab').forEach((b)=>b.setAttribute('aria-selected',b.dataset.k===k));$('#view').innerHTML=V[k]();wire($('#view'));
 if(k==='q1'){const sel=(n)=>{$$('[data-et]').forEach((b)=>b.setAttribute('aria-selected',b.dataset.et==n));$('#essay').innerHTML=essayView(n);wire($('#essay'))};$$('[data-et]').forEach((b)=>b.onclick=()=>sel(b.dataset.et));sel(1)}
 if(k==='q2'){const sel=(i)=>{$$('[data-lt]').forEach((b)=>b.setAttribute('aria-selected',+b.dataset.lt===i));$('#letter').innerHTML=letterView(i);wire($('#letter'))};$$('[data-lt]').forEach((b)=>b.onclick=()=>sel(+b.dataset.lt));sel(0)}
 if(k==='q4'){$('#gcheck').onclick=()=>{let tot=0,ok=0;S.grammar.forEach((g,gi)=>g.items.forEach((it,ii)=>{tot++;const box=$(`[data-g="${gi}"] [data-i="${ii}"]`),ch=$(`input[name="g${gi}i${ii}"]:checked`,box);$$('.opt',box).forEach((l,oi)=>{l.classList.remove('right','wrong');if(oi===it.a)l.classList.add('right');else if(ch&&+ch.value===oi)l.classList.add('wrong')});const ex=$('.exp',box);ex.hidden=false;const good=ch&&+ch.value===it.a;if(good)ok++;ex.innerHTML=(ch?(good?'<b>Correct.</b> ':'<b>Not quite.</b> The answer is <b>'+'abcd'[it.a]+')</b>. '):'<b>No answer yet.</b> The answer is <b>'+'abcd'[it.a]+')</b>. ')+esc(it.e)}));$('#gscore').textContent='Score: '+ok+' out of '+tot};
  $('#greset').onclick=()=>{$$('input[type=radio]').forEach((r)=>r.checked=false);$$('.opt').forEach((l)=>l.classList.remove('right','wrong'));$$('.exp').forEach((e)=>e.hidden=true);$('#gscore').textContent=''}}
 try{history.replaceState(null,'','#'+k)}catch(e){}}
document.getElementById('h1').textContent=S.title;document.getElementById('sub').textContent=S.sub;
$('#tabs').innerHTML=TABS.map(([k,t])=>`<button type="button" class="tab" role="tab" data-k="${k}" aria-selected="false">${t}</button>`).join('');
$$('#tabs .tab').forEach((b)=>b.onclick=()=>show(b.dataset.k));
document.addEventListener('click',(e)=>{const a=e.target.closest('a[href^="#q"]');if(a){e.preventDefault();show(a.getAttribute('href').slice(1))}});
show((location.hash||'#plan').slice(1));
})();

/* paper switcher: previous / next / jump to any school paper, and a link to the list of all papers */
(function(){
const m=location.pathname.match(/school-(\d+)/);if(!m)return;
const cur=+m[1],top=document.querySelector('.top');if(!top)return;
const back=top.querySelector('.back');if(back){back.textContent='← All school papers';back.href='/resources/school-papers/';}
const sc=document.createElement('script');sc.src='/resources/school-papers/list.js?v=20270102';
sc.onload=()=>{
  const L=window.SPLIST||[];if(!L.length)return;
  const bar=document.createElement('div');bar.className='spnav';
  bar.style.cssText='display:flex;gap:8px;align-items:center;margin:10px 0 2px;flex-wrap:wrap';
  const btn='display:inline-block;padding:8px 12px;border-radius:999px;border:1px solid #c9d3e6;background:#fff;color:#1f3fae;font:700 14px system-ui,sans-serif;text-decoration:none';
  const prev=L.find((x)=>x[0]===cur-1),next=L.find((x)=>x[0]===cur+1);
  bar.innerHTML=(prev?`<a style="${btn}" href="/resources/school-papers/school-${prev[0]}/">‹ Paper ${prev[0]}</a>`:'')+
   `<select aria-label="Go to another paper" style="flex:1;min-width:150px;max-width:100%;padding:9px 10px;border-radius:12px;border:1px solid #c9d3e6;background:#fff;font:600 14px system-ui,sans-serif">`+
   L.map((x)=>`<option value="${x[0]}"${x[0]===cur?' selected':''}>School paper ${x[0]}</option>`).join('')+`</select>`+
   (next?`<a style="${btn}" href="/resources/school-papers/school-${next[0]}/">Paper ${next[0]} ›</a>`:'');
  bar.querySelector('select').onchange=(e)=>{location.href='/resources/school-papers/school-'+e.target.value+'/';};
  const pdf=document.createElement('a');pdf.href='/resources/school-papers/view/?n='+cur;
  pdf.textContent='📄 Question paper (solve on your own)';pdf.setAttribute('style',btn+';background:#1f3fae;color:#fff;border-color:#1f3fae');
  bar.appendChild(pdf);
  top.insertAdjacentElement('afterend',bar);
};
document.head.appendChild(sc);
})();
