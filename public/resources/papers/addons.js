/* Adds to the older school pre-board pages: Q3 answer key, explained grammar mistakes, send-for-correction. */
(function(){
const MT=window.PAPERMETA||{slug:'paper',title:'Paper'};
const sendRow=(id)=>`<div class="row sendrow"><button type="button" class="btn p" data-send="${id}">Send to Haresh Sir for correction</button><a class="btn" href="/resources/my-corrections/">My corrections</a></div><p class="muted sendmsg" id="sd-${id}"></p>`;
function partLabel(id){
 if(id==='q1p')return 'Q1 Essay · the picture';
 if(/^q1\d$/.test(id))return 'Q1 Essay · topic '+id.slice(2);
 if(id.indexOf('q2')===0){const l=LETTERS[id.slice(2)];return 'Q2 Letter · '+(l&&l.tab?l.tab:id.slice(2))}
 return {comp:'Q3 Reading answers',trfe:'Q5 Translation into English',tref:'Q5 Translation into French',dial:'Q5 Dialogue'}[id]||id}
function sendText(id){
 if(id==='comp')return COMPQ.map((q,i)=>'('+(q.n||i+1)+') '+(store.get('ca'+i)||'')).join('\n');
 if(id==='dial'){const c=$('#dc');if(c&&c.value.trim())return c.value;
  const out=[];$$('[data-dk]').forEach((t)=>{const m=t.dataset.dk[0],i=+t.dataset.dk.slice(1),d=DIAL[i];if(t.value.trim()){const g=m==='a'?d.q:d.a,w=m==='a'?d.a:d.q;out.push(g.w+' : '+g.fr);out.push(w.w+' : '+t.value.trim())}});return out.join('\n')}
 const t=$('#ta-'+id);return t?t.value:''}
async function sendFor(id){
 const msg=$('#sd-'+id);const txt=sendText(id);
 if(!txt||txt.trim().split(/\s+/).length<5){if(msg)msg.textContent='Write a little more first.';return}
 if(msg)msg.textContent='Sending…';
 try{const r=await fetch('/api/student/writing-submit',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({paper:MT.slug,part:id,label:MT.title+' · '+partLabel(id),text:txt})});
  const j=await r.json().catch(()=>({}));
  if(r.ok)msg.innerHTML='Sent ✓ Haresh Sir will correct it. You will find the correction in <a href="/resources/my-corrections/">My corrections</a>. You can send it again after changing it.';
  else if(r.status===401||r.status===403)msg.textContent='Sign in as a student first, then send it.';
  else msg.textContent=j.error||'Could not send it. Try again.'}catch(e){if(msg)msg.textContent='No connection. Try again.'}}
document.addEventListener('click',(e)=>{const sd=e.target.closest('[data-send]');if(sd)sendFor(sd.dataset.send)});
// writers
const ow=writer;writer=function(id,o,ph){return ow(id,o,ph).replace(/<\/div>\s*$/,sendRow(id)+'</div>')};
// dialogue
const odv=dialView;dialView=function(m){return odv(m).replace(/<\/div>\s*$/,sendRow('dial')+'</div>')};
// grammar with chosen and correct answers, and the rules to revise
wireGrammar=function(){
 $('#gcheck').onclick=()=>{let tot=0,ok=0;const weak={};QS.forEach((g,gi)=>g.items.forEach((it,ii)=>{tot++;const box=$(`[data-g="${gi}"] [data-i="${ii}"]`),ch=$(`input[name="g${gi}i${ii}"]:checked`,box);$$('.opt',box).forEach((l,oi)=>{l.classList.remove('right','wrong');if(oi===it.a)l.classList.add('right');else if(ch&&+ch.value===oi)l.classList.add('wrong')});
  const ex=$('.exp',box);ex.hidden=false;const good=ch&&+ch.value===it.a;if(good)ok++;else weak[gi]=(weak[gi]||0)+1;const L='abcd';
  ex.innerHTML=good?'<b>Correct.</b> '+esc(it.e):(ch?'<b>Not quite.</b> You chose <b>'+L[+ch.value]+') '+esc(it.o[+ch.value])+'</b>. The answer is <b>'+L[it.a]+') '+esc(it.o[it.a])+'</b>. '+esc(it.e):'<b>Not answered.</b> The answer is <b>'+L[it.a]+') '+esc(it.o[it.a])+'</b>. '+esc(it.e))}));
  const wk=Object.keys(weak);
  $('#gscore').innerHTML='You got '+ok+' out of '+tot+' right ('+tot+' items = 15 marks in the paper).'+(wk.length?'<br><span class="muted" style="font:500 .95rem var(--f-ui)">Revise these rules before you try again: '+wk.map((gi)=>esc((RULES[gi]||{t:QS[gi].s}).t)+' ('+weak[gi]+' wrong)').join('; ')+'.</span>':'<br><span class="muted" style="font:500 .95rem var(--f-ui)">All correct. Well done!</span>')};
 $('#greset').onclick=()=>{$$('input[type=radio]').forEach((r)=>r.checked=false);$$('.opt').forEach((l)=>l.classList.remove('right','wrong'));$$('.exp').forEach((e)=>e.hidden=true);$('#gscore').textContent=''};
};
// Q3: answers, submit, answer key
const cnorm=(t)=>String(t||'').toLowerCase().replace(/[’‘`´]/g,"'").replace(/œ/g,'oe').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[«»“”"]/g,' ').replace(/[.,;:!?()\[\]*–—\-]/g,' ').replace(/'/g,' ').replace(/\s+/g,' ').trim();
const ptHit=(p,t)=>{const m=(a)=>(' '+t).indexOf(' '+cnorm(a))>=0;if(p.groups.length===1&&p.min>1)return Math.min(1,p.groups[0].filter(m).length/p.min);let h=0;p.groups.forEach((g)=>{if(g.some(m))h++});return Math.min(1,h/(p.min||p.groups.length))};
const ov3=V.q3;
V.q3=()=>{const sub=store.get('csub')==='1';
 return ov3()+`<div class="card"><h2>Your answers</h2><p>Write every answer, then press <b>Submit my answers</b>. The answer key appears after you submit.</p>
${COMPQ.map((q,i)=>`<div class="cq"><p class="fr"><b>(${esc(q.n||i+1)})</b> ${esc(q.fr)} <span class="muted">[${q.marks}]</span></p><textarea class="sm" data-ca="${i}" ${sub?'readonly':''} aria-label="Answer ${i+1}"></textarea><div class="keybox" id="key-${i}" ${sub?'':'hidden'}></div></div>`).join('')}
<div class="row"><button type="button" class="btn p" id="csubmit" ${sub?'hidden':''}>Submit my answers</button><button type="button" class="btn" id="cagain" ${sub?'':'hidden'}>Try again</button></div><p class="score" id="cscore"></p>${sub?sendRow('comp'):''}</div>`};
function wireComp(){
 $$('textarea[data-ca]').forEach((t)=>{t.value=store.get('ca'+t.dataset.ca);t.addEventListener('input',()=>store.set('ca'+t.dataset.ca,t.value))});
 const show=()=>{let got=0,tot=0;COMPQ.forEach((q,i)=>{const t=cnorm(store.get('ca'+i)),box=$('#key-'+i),per=q.marks/Math.max(1,q.pts.length);let sc=0;
   const rows=q.pts.map((p)=>{const f=ptHit(p,t);sc+=f*per;return `<li class="${f>=1?'ok':'no'}"><span class="ic">${f>=1?'✓':'!'}</span><span>${esc(p.label)}</span></li>`}).join('');
   got+=sc;tot+=q.marks;box.hidden=false;box.innerHTML=`<ul class="chk">${rows}</ul><p class="muted">About ${Math.round(sc*4)/4} of ${q.marks} marks for the content. Your teacher marks the grammar too.</p><div class="say"><b>Answer key</b><br><span class="fr">${esc(q.model)}</span></div>`});
  $('#cscore').textContent='Content points: about '+Math.round(got*4)/4+' out of '+tot+'.'};
 if(store.get('csub')==='1')show();
 const sb=$('#csubmit');if(sb)sb.onclick=()=>{if(!COMPQ.some((q,i)=>store.get('ca'+i).trim())){alert('Write at least one answer first.');return}store.set('csub','1');go('q3',false)};
 const ag=$('#cagain');if(ag)ag.onclick=()=>{store.set('csub','0');go('q3',false)};
}
// Q5: translation boxes to send
function wireTrans(){
 const labs=$$('[data-lab]');
 [['trfe','Your translation into English'],['tref','Your translation into French']].forEach(([id,h],k)=>{const b=labs[k];if(!b)return;const card=b.closest('.card');if(card.querySelector('.tbox'))return;
  const d=document.createElement('details');d.className='tbox';d.innerHTML=`<summary>${h}: write it here and send it for correction</summary><textarea id="ta-${id}" placeholder="Write the whole translation…" aria-label="${h}"></textarea><p class="muted">Saved on this device only until you send it.</p>${sendRow(id)}`;card.appendChild(d);
  const t=d.querySelector('textarea');t.value=store.get(id);t.addEventListener('input',()=>store.set(id,t.value))})}
const og=go;go=function(k,p){og(k,p);if(k==='q3')wireComp();if(k==='q5')wireTrans()};
// re-run for the tab that is already showing
go(cur,false);
const st=document.createElement('style');st.textContent='.tbox{margin-top:10px}.tbox textarea{width:100%;min-height:150px}.cq{margin:12px 0}.cq textarea{width:100%;min-height:70px}.keybox{margin-top:8px}.sendrow{margin-top:10px}.sendmsg{min-height:1.2em}';document.head.appendChild(st);
})();
