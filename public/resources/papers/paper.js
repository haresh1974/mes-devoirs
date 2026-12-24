const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=(s)=>String(s).replace(/[&<>"]/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const store={get(k){try{return localStorage.getItem('pp-'+P.slug+'-'+k)||''}catch(e){return ''}},set(k,v){try{localStorage.setItem('pp-'+P.slug+'-'+k,v)}catch(e){}}};
const mapLinks=(ks)=>ks.filter((k)=>M[k]).map((k)=>`<div class="map"><b>${esc(M[k].t)}</b><a href="/resources/icse-writing/${M[k].f}/full-guide-map/">Full guide map</a><a href="/resources/icse-writing/${M[k].f}/vocab-map/">Vocabulary map</a></div>`).join('');
const phr=(a)=>`<ul class="tight">${a.map(([f,e])=>`<li><span class="fr">${esc(f)}</span><br><span class="en">${esc(e)}</span></li>`).join('')}</ul>`;
const chips=(a)=>`<div class="chips">${a.map(([f,e])=>`<button type="button" class="chip" aria-pressed="false" data-chip>${esc(f)}<span class="m" hidden>${esc(e)}</span></button>`).join('')}</div>`;

/* ---------- writing checker ---------- */
const CONN=['d’abord','ensuite','puis','enfin','mais','car','donc','cependant','pourtant','de plus','en effet','par contre','d’un côté','de l’autre côté','d’autre part','parce que','alors','ainsi','en conclusion','pour conclure','finalement','d’ailleurs','quand','lorsque','pendant que','grâce à','c’est pourquoi','par exemple','en plus'];
const wordsOf=(t)=>(t.trim().match(/[\p{L}\p{N}’'-]+/gu)||[]).length;
function check(t,o){
  const B0='(?<![\\p{L}\\p{N}])',B1='(?![\\p{L}\\p{N}])',RX=(x)=>{try{return new RegExp(x.replace(/<</g,B0).replace(/>>/g,B1),'u')}catch(e){return new RegExp(x.replace(/<</g,'(?:^|[^\\p{L}\\p{N}])').replace(/>>/g,B1),'u')}};
  const n=wordsOf(t),low=t.toLowerCase().replace(/'/g,'’'),res=[];
  const add=(ok,label,tip)=>res.push({ok,label,tip});
  const [lo,hi]=o.range;
  add(n>=lo&&n<=hi,`Length: about ${o.target} words`,n<lo?`${n} words so far. Aim for ${lo} to ${hi}.`:n>hi?`${n} words. Cut it to ${hi} or fewer so you have time to check.`:`${n} words. Good length.`);
  if(o.kind==='letter'){
    add(/^\s*[\p{L}-]+,\s*le\s+\d/imu.test(t),'Date: place, le + day, month, year','Start with: Nashik, le 23 décembre 2026');
    if(o.who!=='teacher'&&o.who!=='formal')add(/^\s*(cher|chère|chers|chères)(?![\p{L}])[^\n]*,/imu.test(t),'2 · Salutation: Cher / Chère … ,','Write Cher + name, or Chère + name, then a comma.');
    if(o.who==='parents'){
      add(RX('<<(comment allez-vous|j’espère que (tout )?(va bien|vous allez bien)|je vous écris)').test(low),'3 · Opening: Comment allez-vous ? J’espère que tout va bien…','Open with a greeting and say why you write: Je vous écris pour vous raconter…');
      add(RX('<<vous>>').test(low)&&!RX('<<(tu|ton|ta|tes|toi)>>').test(low),'Use vous all through (to your parents)','Do not mix tu and vous. Use vous, votre, vos.');
      add(/embrass|bises|affectueusement|grosses bises/.test(low),'6 · Subscription: Je vous embrasse / Bises','End with Je vous embrasse très fort, then your name.');
    }else if(o.who==='sibling'){
      add(RX('<<(j’espère que tu vas bien|comment vas-tu|je t’écris|j’ai reçu ta lettre)').test(low),'3 · Opening: J’espère que tu vas bien…','Open with a greeting and say why you write: Je t’écris pour te raconter…');
      add(RX('<<(tu|ton|ta|tes|toi|t’)').test(low)&&!RX('<<(vous|votre|vos)>>').test(low),'Use tu all through (to your brother or sister)','Do not mix tu and vous. Use tu, ton, ta, tes, toi.');
      add(/écris-moi|réponds-moi|donne-moi des nouvelles/.test(low),'5 · Closing: Écris-moi vite / Donne-moi de tes nouvelles','End by asking for an answer: Écris-moi vite.');
      add(/embrasse|bises|affectueusement|ton frère|ta sœur|ton petit frère|ta petite sœur/.test(low),'6 · Subscription: Je t’embrasse / Bises','End with Je t’embrasse très fort, then your name.');
    }else if(o.who==='friend'){
      add(/j’ai reçu ta lettre avec plaisir/.test(low)&&/je n’ai pas (répondu|écrit)/.test(low)&&/je profite d’un moment libre pour t’écrire/.test(low),'3 · Opening: the three fixed sentences','Use all three sentences from the format box, then finish the last one.');
      add(/écris-moi vite/.test(low)&&/saluent|bonjour de ma part/.test(low),'5 · Closing: the three fixed sentences','Mes parents te saluent… Dis le bonjour… Écris-moi vite.');
      add(/amicalement|amitiés/.test(low),'6 · Subscription: Amicalement / Amitiés','End with Amicalement or Amitiés, then your name.');
    }else{
      add(RX('<<objet( de la lettre)?\\s*:').test(low),'4 · Objet : …','Add a line: Objet : Remerciements');
      add(RX('<<((chère|cher)\\s+)?(madame|monsieur)').test(low),'5 · Formule d’appel: Monsieur, / Madame, / Cher Monsieur,','Start with Monsieur, / Madame, (unknown person) or Cher Monsieur, / Chère Madame, (a person you know).');
      add(RX('<<(je vous écris|suite à|en réponse|j’ai le plaisir)').test(low),'6 · Introduction: Je vous écris pour vous remercier…','Start with the reason you are writing.');
      add(RX('<<vous>>').test(low)&&!RX('<<(tu|ton|ta|tes|toi)>>').test(low),'Use vous all through (a teacher)','Do not use tu, ton, ta, tes or toi to a teacher.');
      add(/agréer[^.]*(sentiments respectueux|salutations distinguées)/.test(low),'8 · Formule de politesse: Je vous prie d’agréer, Madame, l’expression de mes sentiments respectueux.','Learn this closing sentence exactly.');
    }
  }else{
    const paras=t.split(/\n\s*\n/).filter((p)=>p.trim()).length;
    add(paras>=3,'At least 3 clear paragraphs (blank line between them)',`${paras} paragraph${paras===1?'':'s'} so far. Plan an introduction, a development and a conclusion.`);
    add(RX('<<(en conclusion|pour conclure|enfin|finalement|pour terminer)>>').test(low),'A conclusion marker','Start the last paragraph with En conclusion, / Pour conclure,');
  }
  const nocond=low.replace(RX('<<\\p{L}+(rais|rait|raient|rions|riez)>>'),' ');
  const pc=RX('<<(ai|as|a|avons|avez|ont|suis|es|est|sommes|êtes|sont)\\s+(\\p{L}+(é|és|ée|ées|i|is|u|us)|fait|pris|mis|vu|eu|été|dit|écrit|ouvert|appris|compris|voulu|pu|dû)>>').test(low),
        imp=RX('<<\\p{L}{2,}(ais|ait|aient|ions|iez)>>').test(nocond),
        fut=RX('<<\\p{L}{2,}(rai|ras|rons|rez|ront)>>|<<(vais|vas|allons|allez|vont)\\s+\\p{L}+(er|ir|re)>>').test(low),
        cond=RX('<<\\p{L}{2,}(rais|rait|raient|rions|riez)>>').test(low);
  add(pc&&imp,'Past: passé composé AND imparfait','Tell what happened (j’ai visité) and describe the scene (il faisait beau).');
  add(fut||cond,o.cond?'Conditional or future (je ferais, je serai)':'Future (je serai, je vais partir)',o.cond?'Si + imparfait, then the conditional: si j’étais directeur, je changerais…':'Say what you will do later: Je partirai…, Je vais étudier…');
  const cs=CONN.filter((c)=>low.includes(c));
  add(cs.length>=4,'At least 4 linking words',`Found ${cs.length}${cs.length?': '+cs.slice(0,6).join(', '):''}. Add: d’abord, ensuite, mais, donc, car, enfin.`);
  add(RX('<<(qui|dont|où|ce que|ce qui|que|qu’)').test(low.replace(/parce qu(e|’)|pour qu(e|’)|avant qu(e|’)|alors qu(e|’)|bien qu(e|’)|jusqu’à ce qu(e|’)/g,'')),'A relative pronoun (qui, que, dont, où)','Join two ideas: le parc où je joue, un film que j’ai vu.');
  if(o.kind!=='letter')add(/à mon avis|selon moi|je pense que|je trouve que|je crois que|d’après moi/.test(low),'Your opinion (à mon avis…)','Give your opinion with a reason.');
  return res;
}
const sendRow=(id)=>`<div class="row sendrow"><button type="button" class="btn p" data-send="${id}">Send to Haresh Sir for correction</button><a class="btn" href="/resources/my-corrections/">My corrections</a></div><p class="muted sendmsg" id="sd-${id}"></p>`;
function partLabel(id){
 if(id==='q1p')return 'Q1 Essay · the picture';
 if(/^q1\d$/.test(id))return 'Q1 Essay · topic '+id.slice(2);
 if(id.indexOf('q2')===0){const l=LETTERS[id.slice(2)];return 'Q2 Letter · '+(l?l.tab:'')}
 return {comp:'Q3 Reading answers',trfe:'Q5 Translation into English',tref:'Q5 Translation into French',dial:'Q5 Dialogue'}[id]||id}
function sendText(id){
 if(id==='comp')return (P.comp.qs||[]).map((q,i)=>'('+(q.n||i+1)+') '+(store.get('ca'+i)||'')).join('\n');
 if(id==='dial'){const c=$('#dc');if(c&&c.value.trim())return c.value;
  const out=[];$$('[data-dk]').forEach((t)=>{const m=t.dataset.dk[0],i=+t.dataset.dk.slice(1),d=DIAL[i];if(t.value.trim()){const g=m==='a'?d.q:d.a,w=m==='a'?d.a:d.q;out.push(g.w+' : '+g.fr);out.push(w.w+' : '+t.value.trim())}});return out.join('\n')}
 const t=$('#ta-'+id);return t?t.value:''}
async function sendFor(id){
 const msg=$('#sd-'+id)||$('#sd-dial');const txt=sendText(id);
 if(!txt||txt.trim().split(/\s+/).length<5){if(msg)msg.textContent='Write a little more first.';return}
 if(msg)msg.textContent='Sending…';
 try{const r=await fetch('/api/student/writing-submit',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({paper:P.slug,part:id,label:P.title+' · '+partLabel(id),text:txt})});
  const j=await r.json().catch(()=>({}));
  if(r.ok){if(msg)msg.innerHTML='Sent ✓ Haresh Sir will correct it. You will find the correction in <a href="/resources/my-corrections/">My corrections</a>. You can send it again after changing it.'}
  else if(r.status===401||r.status===403)msg.textContent='Sign in as a student first, then send it.';
  else msg.textContent=j.error||'Could not send it. Try again.'}catch(e){if(msg)msg.textContent='No connection. Try again.'}}
function writer(id,o,ph){
  return `<div class="card" data-w="${id}"><h3>Write it here</h3><textarea id="ta-${id}" placeholder="${esc(ph||'Write in French…')}" aria-label="Your text"></textarea>
  <p><span class="count" id="ct-${id}"></span> <span class="muted">Your text is saved on this device only.</span></p><ul class="chk" id="ck-${id}"></ul>${sendRow(id)}</div>`;
}
function wireWriter(id,o){
  const ta=$('#ta-'+id);if(!ta)return;ta.value=store.get(id);
  const upd=()=>{store.set(id,ta.value);const r=check(ta.value,o),n=wordsOf(ta.value);const c=$('#ct-'+id);c.textContent=n+' words (target about '+o.target+')';c.className='count '+(n>=o.range[0]&&n<=o.range[1]?'ok':'no');
    $('#ck-'+id).innerHTML=r.map((x)=>`<li class="${x.ok?'ok':'no'}"><span class="ic">${x.ok?'✓':'!'}</span><span><b>${esc(x.label)}</b>${x.ok?'':'<br><span class="muted">'+esc(x.tip)+'</span>'}</span></li>`).join('')};
  ta.addEventListener('input',upd);upd();
}

/* ---------- content ---------- */
const P=window.PAPER,CM=window.COMMON;
const {PICSTEPS,PICCHECK,PICSTART,PLANES,GAL,FORMAT,FORMAT_P}=CM;
const FORMAL=CM.FORMAL||[];
const TABS=[['plan','Start here',''],['q1','Q1 Essay','15'],['q2','Q2 Letter','15'],['q3','Q3 Reading','10'],['q4','Q4 Grammar','15'],['q5','Q5 Translate and dialogue','25']].map((t)=>(P.marks&&P.marks[t[0]]?[t[0],t[1],P.marks[t[0]]]:t)).filter((t)=>!P.only||P.only.indexOf(t[0])>=0).map((t)=>(P.names&&P.names[t[0]]?[t[0],P.names[t[0]],t[2]]:t));
P.comp=P.comp||{};P.grammar=P.grammar||[];P.dial=P.dial||{lines:[],tool:[],cues:[]};
const ESSAYS=P.essays,PARKV=(P.pic||{}).v||[],PARKIDEAS=(P.pic||{}).ideas||[],PARKMODEL=(P.pic||{}).model||'';
const LETTERS=P.letters,RC_WORDS=P.comp.words||[],RULES=P.rules||CM.RULES,QS=P.grammar,TIPS=P.tips||[],DIAL=P.dial.lines,DOPEN=P.dial.open,DCLOSE=P.dial.close,DTOOL=P.dial.tool;
/* ---------- views ---------- */
const V={};
V.plan=()=>P.planHtml?P.planHtml:`<div class="card"><h2>How to use this page</h2><p>This is a real ${P.kind==='board'?'ICSE board':'school pre-board'} paper. Solve it in the same order as the exam. For each question you get help <b>before</b> you write, then you write, then you check. Anything you write can be sent to Haresh Sir for correction.</p>
<table class="tbl"><tr><th>Question</th><th>Marks</th><th>What you will find</th></tr>
<tr><td><a href="#q1">Q1 Essay</a></td><td>15</td><td>${P.essays.length+(P.pic?1:0)} topics, each linked to its mind maps${P.pic?', and a guide to describing the picture with vocabulary':''}.</td></tr>
<tr><td><a href="#q2">Q2 Letter</a></td><td>15</td><td>The letter format step by step, a model for each letter, mind maps and a checker.</td></tr>
<tr><td><a href="#q3">Q3 Reading</a></td><td>10</td><td>Word meanings, your answers, then the answer key with the points you earned.</td></tr>
<tr><td><a href="#q4">Q4 Grammar</a></td><td>15</td><td>The rules to read first, then every mistake explained after you check.</td></tr>
<tr><td><a href="#q5">Q5 Translate and dialogue</a></td><td>25</td><td>French to English (10), English to French (10) and the dialogue (5), three ways.</td></tr></table>${P.note?`<p class="note">${P.note}</p>`:''}</div>
<div class="card"><h2>A plan for the 3 hours</h2><table class="tbl"><tr><th>Part</th><th>Time</th></tr><tr><td>Read the whole paper, choose your essay and letter (the first 15 minutes are for reading)</td><td>15 min</td></tr><tr><td>Q3 Reading, then Q4 Grammar (easy marks first)</td><td>45 min</td></tr><tr><td>Q5 Translations and dialogue</td><td>55 min</td></tr><tr><td>Q1 Essay and Q2 Letter</td><td>55 min</td></tr><tr><td>Check: tenses, agreements, accents, word count</td><td>10 min</td></tr></table>
<p class="note">Change the order if you like. Just make sure you have time for every question.</p></div>
<div class="card"><h2>Four steps for every answer</h2><ul class="tight"><li><b>Read</b> the question twice and underline what you must do.</li><li><b>Plan</b> with the mind map, three or four ideas, in French.</li><li><b>Write</b> with the tense reminders next to you.</li><li><b>Check</b>: verbs, agreements, linking words, length. Then send it for correction.</li></ul></div>`;

V.q1=()=>{
 const PN=ESSAYS.length+1;
 const tabs=ESSAYS.map((e)=>`<button type="button" class="tab" role="tab" data-et="${e.n}" aria-selected="${e.n===1}">Topic ${e.n}</button>`).join('')+`${P.pic?`<button type="button" class="tab" role="tab" data-et="${PN}" aria-selected="false">Topic ${PN} · Picture</button>`:''}`;
 return `<div class="card"><h2>Q1 · Essay of about ${(P.ew||{}).target||200} words · ${P.q1marks||15} marks</h2><p>Choose <b>one</b> of the ${P.pic?ESSAYS.length+1:ESSAYS.length} topics. Choose the one for which you have the most ideas and words, not the one that looks easiest.</p><div class="seg" id="etabs" role="tablist">${tabs}</div></div><div id="essay"></div>`};
function essayView(n){
 if(P.pic&&n===ESSAYS.length+1)return `<div class="card"><h2>Topic ${n} · Describe the picture, or say what it suggests</h2><p class="fr">${esc(P.pic.fr||'Faites une description de l’image ci-dessous ou décrivez ce qu’elle vous suggère.')}</p><p class="en">${esc(P.pic.en||'Describe the picture below, or describe what it suggests to you.')}</p><img class="pic" src="${esc(P.pic.img)}" alt="${esc(P.pic.alt)}" loading="lazy"></div>
 <div class="card"><h2>How the marks are won</h2><div class="grid2">${PICSTEPS.map(([a,b])=>`<div class="say"><b>${esc(a)}</b><br>${esc(b)}</div>`).join('')}</div><h3>Your checklist</h3><ul class="tight">${PICCHECK.map((c)=>`<li>${esc(c)}</li>`).join('')}</ul>
 <h3>Start the first paragraph with these</h3>${phr(PLANES)}<h3>Then move to the idea (Step 2)</h3>${phr(PICSTART)}<div class="note">Tips: read the question twice. Sketch an introduction, a detailed description and a conclusion. Watch your tenses. Do not repeat the same word. Do not mix <i>on</i> and <i>nous</i>.</div></div>
 <div class="card"><h2>Vocabulary for this picture</h2><p class="muted">Tap a word to see its meaning.</p>${PARKV.map(([t,a])=>`<h3>${esc(t)}</h3>${chips(a)}`).join('')}</div>
 <div class="card"><h2>Paragraph 1: describe what you see</h2><p class="fr">${esc(PARKMODEL)}</p><p class="muted">Use this as a model, then describe the details you notice yourself (clothes, who is with whom, what the weather looks like).</p></div>
 <div class="card"><h2>Step 2: what does the picture make you think of?</h2><p>Pick one idea and open its mind map. Then write 3 more paragraphs.</p>${PARKIDEAS.map(([t,s,ks])=>`<details><summary>${esc(t)}</summary><p class="fr">${esc(s)}</p>${mapLinks(ks)}</details>`).join('')}</div>
 <div class="card"><h2>More pictures to practise (from your revision sheet)</h2><p class="muted">Each picture has vocabulary and the mind maps it connects to.</p>${GAL.map((g)=>`<details><summary>${esc(g.t)}</summary><img class="pic" src="img/${g.img}" alt="${esc(g.alt)}" loading="lazy">${chips(g.v)}<div class="say"><b>Ideas to link</b><br>${esc(g.ideas)}</div>${mapLinks(g.maps)}</details>`).join('')}</div>${writer('q1p',{target:(P.ew||{}).target||200,range:(P.ew||{}).range||[170,240],kind:'essay'},'Describe the picture, then write about what it suggests…')}`;
 const e=ESSAYS[n-1];
 return `<div class="card"><h2>Topic ${e.n}</h2><p class="fr">${esc(e.fr)}</p><p class="en">${esc(e.en)}</p><h3>Open your mind map first</h3>${mapLinks(e.maps)}
 <h3>A plan in four paragraphs</h3><ul class="tight">${e.plan.map(([a,b])=>`<li><b>${esc(a)}.</b> ${esc(b)}</li>`).join('')}</ul><h3>Sentences you can use</h3>${phr(e.ph)}</div>${writer('q1'+n,{target:(P.ew||{}).target||200,range:(P.ew||{}).range||[170,240],kind:'essay',cond:e.cond},'Write your essay here…')}`;
}

V.q2=()=>`<div class="card"><h2>Q2 · Letter of about ${(P.lw||{}).target||150} words · ${P.q2marks||15} marks</h2><p>Choose <b>one</b> letter. Choose the one for which you can use the format best and tell a real story.</p><div class="seg" id="ltabs" role="tablist">${Object.entries(LETTERS).map(([k,l],i)=>`<button type="button" class="tab" role="tab" data-lt="${k}" aria-selected="${i===0}">${esc(l.tab)}</button>`).join('')}</div></div>
<div id="letter"></div>`;
function letterView(k){
 const l=LETTERS[k],kind=l.kind||'friend';
 const F=kind==='family'?FORMAT_P:kind==='sibling'?CM.FORMAT_S:FORMAT;
 let fmt;
 if(kind==='formal')fmt=`<div class="card"><h2>La lettre formelle · the formal letter</h2><p>A letter to a principal, an editor or an employer is a formal letter. Use <b>vous</b>, a polite tone and this order.</p><div class="fmt">${CM.FORMAL.map(([a,b])=>`<p><span class="tag n">${esc(a)}</span><span class="fr">${esc(b)}</span></p>`).join('')}</div>${CM.FREF.map(([t,a])=>`<details><summary>${esc(t)}</summary>${phr(a)}</details>`).join('')}</div>`;
 else fmt=`<div class="card"><h2>The format of ${kind==='family'?'a letter to your parents':kind==='sibling'?'a letter to your brother or sister':'a letter to a friend'}</h2><p>Use this exact order, with a blank line between the parts. It is the same format we corrected in the Diwali homework.</p><div class="fmt">${F.map(([a,b])=>`<p><span class="tag n">${esc(a)}</span><span class="fr">${esc(b)}</span></p>`).join('')}</div><p class="muted">${kind==='family'?'To your parents you may use <b>vous</b> all through (votre, vos) as long as you stay with it. In the closing you hug them: Je vous embrasse.':'Use <b>tu</b> all through (ta, tes, toi, t’).'}</p></div>`;
 return fmt+`<div class="card"><h2>${esc(l.tab)}</h2><p class="fr">${esc(l.fr)}</p><p class="en">${esc(l.en)}</p>
 <h3>What the question asks for</h3><ul class="tight">${l.cues.map(([a,b])=>`<li><b>${esc(a)}.</b> ${esc(b)}</li>`).join('')}</ul><h3>Open your mind map</h3>${mapLinks(l.maps)}<h3>Sentences you can use</h3>${phr(l.ph)}
<details><summary>See a model letter in the parts</summary><div class="fmt">${l.model.map(([a,b])=>`<p><span class="tag n">${esc(a)}</span><span class="fr">${esc(b)}</span></p>`).join('')}</div><p class="muted">Write your own story. Change the names, the places and the memories.</p></details></div>${writer('q2'+k,{target:(P.lw||{}).target||150,range:(P.lw||{}).range||[130,180],kind:'letter',who:l.who},'Write your letter here…')}`;
}

const cnorm=(t)=>String(t||'').toLowerCase().replace(/[’‘`´]/g,"'").replace(/œ/g,'oe').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[«»“”"]/g,' ').replace(/[.,;:!?()\[\]*–—\-]/g,' ').replace(/'/g,' ').replace(/\s+/g,' ').trim();
const ptHit=(p,t)=>{const m=(a)=>(' '+t).indexOf(' '+cnorm(a))>=0;if(p.groups.length===1&&p.min>1)return Math.min(1,p.groups[0].filter(m).length/p.min);let h=0;p.groups.forEach((g)=>{if(g.some(m))h++});return Math.min(1,h/(p.groups.length))};
V.q3=()=>{const C=P.comp,qs=C.qs||[],sub=store.get('csub')==='1';
 return `<div class="card"><h2>${(P.qlab||{}).q3||'Q3 · Reading comprehension'} · ${P.marks&&P.marks.q3||10} marks</h2><p class="fr"><b>${esc(C.title)}</b></p><p>${esc(C.intro||'Read the passage, then answer each question in a full French sentence, in your own words.')}</p>
${C.link?`<div class="row"><a class="btn p" href="${esc(C.link)}">Open the full comprehension with all the help</a></div><p class="muted">The full page has tap-for-meaning words, orange chunk groups, help buttons and model answers. Your teacher assigns it; if it does not open, ask Haresh Sir.</p>`:''}
${C.passage?`<details ${sub?'':'open'}><summary>Read the passage</summary><div class="passage fr">${C.passage.split('\n').map((p)=>'<p>'+esc(p)+'</p>').join('')}${C.glossNote?`<p class="muted">${esc(C.glossNote)}</p>`:''}</div></details>`:''}</div>
<div class="card"><h2>Read these words first</h2><p class="muted">Tap a word to see its meaning.</p>${chips(RC_WORDS)}</div>
<div class="card"><h2>Answer rules for comprehension</h2><ul class="tight"><li>Answer in a <b>full sentence</b> in your own words, using the verb from the question.</li><li>Keep the tense of the question.</li><li>Do not copy a whole sentence. Copying earns only the content mark.</li><li>Stay in your lane: use only the part of the text that answers this question.</li></ul></div>
<div class="card"><h2>Your answers</h2><p>Write every answer, then press <b>Submit my answers</b>. The answer key appears after you submit.</p>
${qs.map((q,i)=>`<div class="cq" data-cq="${i}"><p class="fr"><b>(${esc(q.n||String.fromCharCode(105+i))})</b> ${esc(q.fr)} <span class="muted">[${q.marks}]</span></p><textarea class="sm" data-ca="${i}" ${sub?'readonly':''} aria-label="Answer ${i+1}"></textarea><div class="keybox" id="key-${i}" ${sub?'':'hidden'}></div></div>`).join('')}
<div class="row"><button type="button" class="btn p" id="csubmit" ${sub?'hidden':''}>Submit my answers</button><button type="button" class="btn" id="cagain" ${sub?'':'hidden'}>Try again</button><button type="button" class="btn" data-send="comp" id="csend" ${sub?'':'hidden'}>Send my answers to Haresh Sir</button></div><p class="score" id="cscore"></p><p class="muted sendmsg" id="sd-comp"></p></div>`};
function wireComp(){
 const qs=P.comp.qs||[];
 $$('textarea[data-ca]').forEach((t)=>{t.value=store.get('ca'+t.dataset.ca);t.addEventListener('input',()=>store.set('ca'+t.dataset.ca,t.value))});
 const show=()=>{let got=0,tot=0;qs.forEach((q,i)=>{const t=cnorm(store.get('ca'+i)),box=$('#key-'+i),per=q.marks/Math.max(1,(q.pts||[]).length);let sc=0;
   const rows=(q.pts||[]).map((p)=>{const f=ptHit(p,t);sc+=f*per;return `<li class="${f>=1?'ok':'no'}"><span class="ic">${f>=1?'✓':'!'}</span><span>${esc(p.label)}</span></li>`}).join('');
   got+=sc;tot+=q.marks;
   box.hidden=false;box.innerHTML=`<ul class="chk">${rows}</ul><p class="muted">About ${Math.round(sc*4)/4} of ${q.marks} marks for the content. Your teacher marks the grammar too.</p><div class="say"><b>Answer key</b><br><span class="fr">${esc(q.model)}</span>${q.en?`<br><span class="en">${esc(q.en)}</span>`:''}</div>${q.why?`<p class="note">${esc(q.why)}</p>`:''}`});
  $('#cscore').textContent='Content points: about '+Math.round(got*4)/4+' out of '+tot+'.'};
 if(store.get('csub')==='1')show();
 const sb=$('#csubmit');if(sb)sb.onclick=()=>{if(!qs.some((q,i)=>store.get('ca'+i).trim())){alert('Write at least one answer first.');return}store.set('csub','1');go('q3',false)};
 const ag=$('#cagain');if(ag)ag.onclick=()=>{store.set('csub','0');go('q3',false)};
}

V.q4=()=>`<div class="card"><h2>${(P.qlab||{}).q4||'Q4 · Grammar'} · ${P.marks&&P.marks.q4||15} marks</h2><p>Read the rules, then solve. Tap a rule to open it.</p>${RULES.map((r,i)=>`<details ${i===0?'open':''}><summary>${esc(r.t)}</summary>${r.body}</details>`).join('')}</div>
${QS.map((g,gi)=>`<div class="card" data-g="${gi}"><h2>Question 4 ${esc(g.s)}</h2><p class="fr">${esc(g.ctx)}</p>${g.items.map((it,ii)=>`<div class="q" data-i="${ii}"><p class="fr"><b>${it.q.startsWith(String(ii+1))?'':''}</b>${it.q}</p>${it.o.map((o,oi)=>`<label class="opt"><input type="radio" name="g${gi}i${ii}" value="${oi}"><span class="fr"><b>${'abcd'[oi]})</b> ${esc(o)}</span></label>`).join('')}<div class="exp" hidden></div></div>`).join('')}</div>`).join('')}
<div class="card"><div class="row"><button type="button" class="btn p" id="gcheck">Check my answers</button><button type="button" class="btn" id="greset">Start again</button></div><p class="score" id="gscore"></p></div>`;
function wireGrammar(){
 $('#gcheck').onclick=()=>{let tot=0,ok=0;const weak={};QS.forEach((g,gi)=>g.items.forEach((it,ii)=>{tot++;const box=$(`[data-g="${gi}"] [data-i="${ii}"]`),ch=$(`input[name="g${gi}i${ii}"]:checked`,box);$$('.opt',box).forEach((l,oi)=>{l.classList.remove('right','wrong');if(oi===it.a)l.classList.add('right');else if(ch&&+ch.value===oi)l.classList.add('wrong')});
   const ex=$('.exp',box);ex.hidden=false;const good=ch&&+ch.value===it.a;if(good)ok++;else weak[gi]=(weak[gi]||0)+1;
   const L='abcd';
   ex.innerHTML=good?'<b>Correct.</b> '+esc(it.e):(ch?'<b>Not quite.</b> You chose <b>'+L[+ch.value]+') '+esc(it.o[+ch.value])+'</b>. '+(it.wo&&it.wo[+ch.value]?esc(it.wo[+ch.value])+' ':'')+'The answer is <b>'+L[it.a]+') '+esc(it.o[it.a])+'</b>. '+esc(it.e):'<b>Not answered.</b> The answer is <b>'+L[it.a]+') '+esc(it.o[it.a])+'</b>. '+esc(it.e))}));
  const wk=Object.keys(weak);
  $('#gscore').innerHTML='You got '+ok+' out of '+tot+' right ('+tot+' items = '+(P.marks&&P.marks.q4||15)+' marks in the paper).'+(wk.length?'<br><span class="muted" style="font:500 .95rem var(--f-ui)">Revise these rules before you try again: '+wk.map((gi)=>esc((QS[gi].rule!=null?RULES[QS[gi].rule]:RULES[gi]||{t:QS[gi].s}).t)+' ('+weak[gi]+' wrong)').join('; ')+'.</span>':'<br><span class="muted" style="font:500 .95rem var(--f-ui)">All correct. Well done!</span>');
  store.set('gsc',ok+'/'+tot)};
 $('#greset').onclick=()=>{$$('input[type=radio]').forEach((r)=>r.checked=false);$$('.opt').forEach((l)=>l.classList.remove('right','wrong'));$$('.exp').forEach((e)=>e.hidden=true);$('#gscore').textContent=''};
}

const transBox=(id,h)=>`<details class="tbox"><summary>${h}: write it here and send it for correction</summary><textarea id="ta-${id}" placeholder="Write the whole translation…" aria-label="${h}"></textarea><p class="muted">Saved on this device only until you send it.</p>${sendRow(id)}</details>`;
V.q5=()=>{const T=P.trans,D=P.dial;if(P.transOnly)return `<div class="card"><h2>${P.tlabel||'Q3 · Translation'} · ${(P.m5||{}).total||10} marks</h2><p>Two short translations, ${(P.m5||{}).fe||5} marks each. Both open in the Translation Lab right here, where every sentence is marked on the spot, with hint bubbles, the answer key and the explanations of the word order.</p></div>
<div class="card"><h2>(i) Translate into English · 5 marks</h2><p class="fr">${esc(T.fe.first)}</p><div class="row"><button type="button" class="btn p" data-lab="/resources/translation-fr-en/index.html#${T.fe.key}">Solve it here</button><a class="btn" href="/resources/translation-fr-en/#${T.fe.key}">Open it on its own page</a></div><div class="labbox" hidden></div>${transBox('trfe','Your translation into English')}</div>
<div class="card"><h2>(ii) Translate into French · 5 marks</h2><p class="en">${esc(T.ef.first)}</p><div class="row"><button type="button" class="btn p" data-lab="/resources/translation-en-fr/index.html#${T.ef.id}">Solve it here</button><a class="btn" href="/resources/translation-en-fr/#${T.ef.id}">Open it on its own page</a></div><div class="labbox" hidden></div>${transBox('tref','Your translation into French')}</div>
<div class="card"><h2>Four habits for translation</h2><ul class="tight">${TIPS.map(([a,b])=>`<li><b>${esc(a)}.</b> ${esc(b)}</li>`).join('')}</ul></div>`;return `<div class="card"><h2>Q5 · Translation and dialogue · ${(P.m5||{}).total||25} marks</h2><p>Two translations (${(P.m5||{}).fe||10} marks each) and a dialogue (${(P.m5||{}).dial||5} marks). Both translations open in the Translation Lab right here, where every sentence is marked on the spot, with hint bubbles, the answer key and the explanations of the word order.</p></div>
<div class="card"><h2>(i) Translate into English · ${(P.m5||{}).fe||10} marks</h2><p class="fr">${esc(T.fe.first)}</p><div class="row"><button type="button" class="btn p" data-lab="/resources/translation-fr-en/index.html#${T.fe.key}">Solve it here</button><a class="btn" href="/resources/translation-fr-en/#${T.fe.key}">Open it on its own page</a></div><div class="labbox" hidden></div>${transBox('trfe','Your translation into English')}</div>
<div class="card"><h2>(ii) Translate into French · ${(P.m5||{}).ef||(P.m5||{}).fe||10} marks</h2><p class="en">${esc(T.ef.first)}</p><div class="row"><button type="button" class="btn p" data-lab="/resources/translation-en-fr/index.html#${T.ef.id}">Solve it here</button><a class="btn" href="/resources/translation-en-fr/#${T.ef.id}">Open it on its own page</a></div><div class="labbox" hidden></div>${transBox('tref','Your translation into French')}</div>
<div class="card"><h2>Four habits for translation</h2><ul class="tight">${TIPS.map(([a,b])=>`<li><b>${esc(a)}.</b> ${esc(b)}</li>`).join('')}</ul></div>
<div class="card"><h2>(iii) Dialogue · ${(P.m5||{}).dial||5} marks</h2><p class="fr">${esc(D.fr)}</p><ul class="tight">${D.cues.map((c)=>`<li>${esc(c)}</li>`).join('')}</ul><p>Cover all the cues. Each speaker talks several times. Begin with a greeting and end with a short goodbye.</p>
<div class="seg" id="dmodes" role="tablist"><button type="button" class="tab" role="tab" data-dm="a" aria-selected="true">A · Questions given, write the answers</button><button type="button" class="tab" role="tab" data-dm="b" aria-selected="false">B · Answers given, write the questions</button><button type="button" class="tab" role="tab" data-dm="c" aria-selected="false">C · Write your own</button></div></div><div id="dial"></div>`};
function dialView(m){
 const toolbox=`<details><summary>Toolbox of useful sentences</summary>${phr(DTOOL)}</details>`;
 if(m==='c')return `<div class="card"><h2>C · Write the whole dialogue yourself</h2><p>Use the five cues above in order. Write about 10 lines.</p>${toolbox}<textarea id="dc" style="min-height:260px" placeholder="Moi : Salut ! …&#10;Ami(e) : …"></textarea><p class="muted">Saved on this device only.</p><details><summary>See a model dialogue</summary>${modelDial()}</details>${sendRow('dial')}</div>`;
 const givenQ=m==='a';
 return `<div class="card"><h2>${givenQ?'A · The questions are given. Write the answers.':'B · The answers are given. Write the questions.'}</h2>${toolbox}
 <div class="turn given"><span class="who">${esc(DOPEN.w)}</span><p class="fr">${esc(DOPEN.fr)}</p></div>
 ${DIAL.map((d,i)=>{const g=givenQ?d.q:d.a,w=givenQ?d.a:d.q;return `<div class="turn" data-d="${i}"><div class="turn given"><span class="who">${esc(g.w)}</span><p class="fr">${esc(g.fr)}</p></div><span class="who">${esc(w.w)} · write ${givenQ?'the answer':'the question'}</span><textarea class="sm" data-dk="${m}${i}" aria-label="Your line ${i+1}"></textarea>
 <div class="row"><button type="button" class="btn" data-dchk="${i}">Check</button><button type="button" class="btn" data-dshow="${i}">Show a model line</button></div><div class="exp" hidden></div></div>`}).join('')}
 <div class="turn given"><span class="who">${esc(DCLOSE.w)}</span><p class="fr">${esc(DCLOSE.fr)}</p></div><details><summary>See the whole model dialogue</summary>${modelDial()}</details>${sendRow('dial')}</div>`;
}
function modelDial(){return `<div class="fmt"><p><span class="who">${esc(DOPEN.w)}</span> <span class="fr">${esc(DOPEN.fr)}</span></p>${DIAL.map((d)=>`<p><span class="who">${esc(d.q.w)}</span> <span class="fr">${esc(d.q.fr)}</span><br><span class="en">${esc(d.q.en)}</span></p><p><span class="who">${esc(d.a.w)}</span> <span class="fr">${esc(d.a.fr)}</span><br><span class="en">${esc(d.a.en)}</span></p>`).join('')}<p><span class="who">${esc(DCLOSE.w)}</span> <span class="fr">${esc(DCLOSE.fr)}</span></p></div>`}
const norm=(s)=>s.toLowerCase().replace(/'/g,'’').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
function wireDial(m){
 $$('textarea[data-dk]').forEach((t)=>{t.value=store.get(t.dataset.dk);t.addEventListener('input',()=>store.set(t.dataset.dk,t.value))});
 const dc=$('#dc');if(dc){dc.value=store.get('dc');dc.addEventListener('input',()=>store.set('dc',dc.value))}
 $$('[data-dchk]').forEach((b)=>b.onclick=()=>{const i=+b.dataset.dchk,t=$(`[data-dk="${m}${i}"]`),ex=$('.exp',b.closest('.turn')),tg=m==='a'?DIAL[i].a:DIAL[i].q,txt=norm(t.value);
   if(!t.value.trim()){ex.hidden=false;ex.textContent='Write your line first, then check it.';return}
   const miss=tg.kw.filter((g)=>!g.some((w)=>txt.includes(norm(w))));ex.hidden=false;
   ex.innerHTML=(miss.length?'<b>Nearly.</b> Your line may be missing an idea. Look at the model line and see what you can add.':'<b>Good.</b> Your line has the key ideas.')+' Also check: a verb in every sentence, the right tense, a capital letter and a question mark for questions.'});
 $$('[data-dshow]').forEach((b)=>b.onclick=()=>{const i=+b.dataset.dshow,ex=$('.exp',b.closest('.turn')),tg=m==='a'?DIAL[i].a:DIAL[i].q;ex.hidden=false;ex.innerHTML=`<span class="fr">${esc(tg.fr)}</span><br><span class="en">${esc(tg.en)}</span>`});
}

/* ---------- router ---------- */
let cur='plan';
function drawTabs(){$('#tabs').innerHTML=TABS.map(([k,t,m])=>`<button type="button" class="tab" role="tab" data-t="${k}" aria-selected="${k===cur}">${esc(t)}${m?`<small>${m}</small>`:''}</button>`).join('')}
function go(k,push){if(!V[k])k='plan';cur=k;drawTabs();$('#view').innerHTML=V[k]();
 if(k==='q1'){essaySel(1)}
 if(k==='q2')letterSel(Object.keys(LETTERS)[0]);
 if(k==='q3')wireComp();
 if(k==='q4')wireGrammar();
 if(k==='q5'){if(!P.transOnly)dialSel('a');['trfe','tref'].forEach((id)=>{const t=$('#ta-'+id);if(t){t.value=store.get(id);t.addEventListener('input',()=>store.set(id,t.value))}})}
 if(push!==false){try{history.replaceState(null,'','#'+k)}catch(e){location.hash=k}}
 window.scrollTo(0,0)}
const PNN=()=>ESSAYS.length+1;
function essaySel(n){$$('[data-et]').forEach((b)=>b.setAttribute('aria-selected',+b.dataset.et===n));$('#essay').innerHTML=essayView(n);wireWriter(P.pic&&n===PNN()?'q1p':'q1'+n,{target:(P.ew||{}).target||200,range:(P.ew||{}).range||[170,240],kind:'essay',cond:n<PNN()&&ESSAYS[n-1].cond})}
function letterSel(k){$$('[data-lt]').forEach((b)=>b.setAttribute('aria-selected',b.dataset.lt===k));$('#letter').innerHTML=letterView(k);wireWriter('q2'+k,{target:(P.lw||{}).target||150,range:(P.lw||{}).range||[130,180],kind:'letter',who:LETTERS[k].who})}
function dialSel(m){$$('[data-dm]').forEach((b)=>b.setAttribute('aria-selected',b.dataset.dm===m));$('#dial').innerHTML=dialView(m);wireDial(m)}
document.addEventListener('click',(e)=>{
 const t=e.target.closest('[data-t]');if(t){go(t.dataset.t);return}
 const et=e.target.closest('[data-et]');if(et){essaySel(+et.dataset.et);return}
const sd=e.target.closest('[data-send]');if(sd){sendFor(sd.dataset.send);return}
const lb=e.target.closest('[data-lab]');if(lb){const box=lb.closest('.card').querySelector('.labbox');if(box.hidden){box.innerHTML='<iframe src="'+lb.dataset.lab+'" title="Translation Lab" loading="lazy"></iframe>';box.hidden=false;lb.textContent='Hide it'}else{box.hidden=true;box.innerHTML='';lb.textContent='Solve it here'}return}
 const lt=e.target.closest('[data-lt]');if(lt){letterSel(lt.dataset.lt);return}
 const dm=e.target.closest('[data-dm]');if(dm){dialSel(dm.dataset.dm);return}
 const ch=e.target.closest('[data-chip]');if(ch){const on=ch.getAttribute('aria-pressed')!=='true';ch.setAttribute('aria-pressed',on);$('.m',ch).hidden=!on;return}
 const a=e.target.closest('a[href^="#"]');if(a){e.preventDefault();go(a.getAttribute('href').slice(1))}
});
window.addEventListener('hashchange',()=>{const k=location.hash.slice(1);if(V[k]&&k!==cur)go(k,false)});
go((location.hash||'').slice(1)||'plan',false);
