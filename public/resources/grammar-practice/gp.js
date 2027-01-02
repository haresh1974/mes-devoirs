/* Grammar practice engine. A lesson page sets window.GP and loads this file.
   GP = {title, sub, short, video:{src,title}, rule:'<html>', sets:[{title,pages,sub,note,items:[...]}]}
   items (all may have .head = a heading shown above the item):
     {t:'story', parts:[...], blanks:[{opts,ans,why:[],hint}]}   drop-down gaps inside a text
     {t:'mcq',   stem, opts:[], ans, alt:[], why:[]}             one question, several choices
     {t:'fill',  parts:[...], blanks:[{ans:[accepted],why,hint}]} typed gaps inside a text
     {t:'write', stem, ans:[accepted], why, note}                 typed full sentence */
(function(){
'use strict';
var G=window.GP,app=document.getElementById('app');
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function store(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem(k)||'null');localStorage.setItem(k,JSON.stringify(v))}catch(e){return null}}
function norm(s){return String(s).toLowerCase().replace(/[’‘`´]/g,"'").replace(/\u00a0/g,' ').replace(/\s+/g,' ').replace(/\s*([?!:;,.])/g,'$1').replace(/[.!?\s]+$/,'').trim()}

/* Word meanings (opt-in): a lesson that loads words.js (window.GPW) gets hover/tap meanings and orange chunk groups */
var W=window.GPW||null,CH=[];
function nk(s){return s.toLowerCase().replace(/[’‘]/g,"'")}
var TOK=/aujourd['’]hui|[^\W\d_]+(?:-[^\W\d_]+)*['’]?/gi;
function wt(text){
  if(!W)return esc(text);
  var low=nk(text),cov=[],hit={},i;
  (W.chunks||[]).forEach(function(c,ci){var ph=nk(c[0]),from=0,at;
    while((at=low.indexOf(ph,from))>-1){var end=at+ph.length,ok=true;
      for(i=at;i<end;i++)if(cov[i]!=null){ok=false;break}
      if(ok)for(i=at;i<end;i++)cov[i]=ci;
      from=end}});
  var out='',last=0,m;TOK.lastIndex=0;
  while((m=TOK.exec(text))){
    out+=esc(text.slice(last,m.index));last=m.index+m[0].length;
    var k=nk(m[0]),g=W.gloss[k]||W.gloss[k.replace(/'$/,'')],c=cov[m.index];
    if(g||c!=null)out+='<span class="w'+(c!=null?' ck':'')+'" data-k="'+esc(k)+'"'+(c!=null?' data-c="'+c+'"':'')+' tabindex="0">'+esc(m[0])+'</span>';
    else out+=esc(m[0]);
  }
  return out+esc(text.slice(last));
}
function stemT(x){return x.split(/(\[\[.*?\]\])/).map(function(p){var m=/^\[\[(.*?)\]\]$/.exec(p);return m?'<u>'+wt(m[1])+'</u>':wt(p)}).join('')}
function vt(form,hint){
  if(!W)return esc(form);
  var k=nk(form),v=W.verbs&&W.verbs[k];
  if(!v)return wt(form);
  return '<span class="w vb" data-v="'+esc(v)+'" data-k="'+esc(k)+'" tabindex="0">'+esc(form)+'</span>';
}
function ht(h){
  if(!W)return esc(h);
  var m=h.split(/\s[–-]\s/),b=m[0].trim(),v=W.inf&&(W.inf[nk(b)]||W.inf[nk(b).replace(/^se /,'se ')]),rest=h.slice(h.indexOf(b)+b.length);
  return v?'<span class="w" data-v="'+esc(v)+'" data-k="'+esc(nk(b))+'" tabindex="0">'+esc(b)+'</span>'+esc(rest):esc(h);
}
(function(){
  if(!W)return;
  var tip=document.createElement('div');tip.id='gpop';tip.setAttribute('role','tooltip');tip.hidden=true;document.body.appendChild(tip);
  var cur=null;
  function show(t){
    var k=t.dataset.k,mean=t.dataset.v||W.gloss[k]||W.gloss[(k||'').replace(/'$/,'')],h='<b>'+esc(t.textContent)+'</b>';
    if(mean){var m=String(mean),j=m.indexOf(': ');if(j>0&&!t.dataset.v)m=m.slice(j+2);h+='<div>'+esc(m)+'</div>'}
    if(t.dataset.c!=null){var c=W.chunks[+t.dataset.c];h+='<div class="ckrow">Read these words together: « '+esc(c[0])+' » = '+esc(c[1])+'</div>'}
    tip.innerHTML=h;tip.hidden=false;
    var r=t.getBoundingClientRect(),tw=tip.offsetWidth,th=tip.offsetHeight,x=Math.max(8,Math.min(r.left,window.innerWidth-tw-8)),y=r.top-th-8;
    if(y<8)y=r.bottom+8;
    tip.style.left=x+'px';tip.style.top=y+'px';
    if(cur)cur.classList.remove('sel');cur=t;t.classList.add('sel');
  }
  function hide(){tip.hidden=true;if(cur){cur.classList.remove('sel');cur=null}}
  document.addEventListener('mouseover',function(e){var t=e.target.closest&&e.target.closest('.w');if(t)show(t);else if(!e.target.closest('#gpop'))hide()});
  document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('.w');if(t)show(t);else if(!e.target.closest('#gpop'))hide()});
  document.addEventListener('focusin',function(e){var t=e.target.closest&&e.target.closest('.w');if(t)show(t)});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')hide()});
  window.addEventListener('scroll',hide,true);
})();
var KEY='gp-best-'+G.slug,best=store(KEY)||{},cur=0,state={};if(G.sets.length>1)cur=-1;
function units(set){var u=[];set.items.forEach(function(it,i){
  if(it.t==='story'||it.t==='fill')it.blanks.forEach(function(b,k){u.push({it:it,i:i,k:k,b:b,id:i+'.'+k,kind:it.t==='story'?'sel':'txt'})});
  else if(it.t==='write')u.push({it:it,i:i,k:0,b:it,id:i+'.0',kind:'wr'});
  else u.push({it:it,i:i,k:0,b:it,id:i+'.0',kind:'mcq'})});return u}
function gapHtml(it,i,k){
  var b=it.blanks[k],id=i+'.'+k;
  if(it.t==='story'){
    var h='<select data-u="'+id+'" aria-label="Gap '+(k+1)+'"><option value="">…</option>';
    b.opts.forEach(function(o,j){h+='<option value="'+j+'">'+esc(o)+'</option>'});
    return h+'</select>'+(b.hint?' <i>('+ht(b.hint)+')</i>':'');
  }
  var w=Math.max(6,Math.min(26,(b.ans[0]||'').length+2));
  return '<input type="text" class="gap" data-u="'+id+'" size="'+w+'" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Gap '+(k+1)+'">'+(b.hint?' <i>('+ht(b.hint)+')</i>':'');
}
function qHtml(set,it,i){
  var n=i+1,h=it.head?'<div class="sec">'+esc(it.head)+'</div>':'';
  if(it.t==='story'||it.t==='fill'){
    h+='<div class="q" id="q'+i+'"><div class="qh"><span class="qn">'+n+'</span><div class="qt">';
    it.parts.forEach(function(p,k){h+=wt(p);if(k<it.blanks.length)h+=gapHtml(it,i,k)});
    return h+'</div></div><div class="rv" id="rv'+i+'"></div></div>';
  }
  if(it.t==='write'){
    return h+'<div class="q" id="q'+i+'"><div class="qh"><span class="qn">'+n+'</span><div class="qt">'+esc(it.stem).replace(/\[\[(.*?)\]\]/g,'<u>$1</u>')+'<br><input type="text" class="gap wide" data-u="'+i+'.0" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Your answer"></div></div><div class="rv" id="rv'+i+'"></div></div>';
  }
  h+='<div class="q" id="q'+i+'"><div class="qh"><span class="qn">'+n+'</span><div class="qt">'+stemT(it.stem)+'</div></div><div class="opts">';
  it.opts.forEach(function(o,j){h+='<label class="opt" data-o="'+i+'.0.'+j+'"><input type="radio" name="m'+i+'" data-u="'+i+'.0" value="'+j+'"><span>'+(W?wt(o):esc(o))+'<span class="why"></span></span></label>'});
  return h+'</div><div class="rv" id="rv'+i+'"></div></div>';
}
function shufSet(set){
  /* Every time a set is opened, the options of each multiple-choice question are put in a new order. The answer, the alternatives and the reasons move with them. */
  set.items.forEach(function(it){
    if(it.t!=='mcq'||!it.opts||it.opts.length<3||it.keep)return;
    if(it.opts.some(function(o){return /^\s*(tous|toutes|aucun|aucune|les deux|both|all|none)\b|\b(a et b|a and b|all of|none of)\b/i.test(o)}))return;
    var n=it.opts.length,idx=[],i,j,t,inv={};
    for(i=0;i<n;i++)idx.push(i);
    for(i=n-1;i>0;i--){j=Math.floor(Math.random()*(i+1));t=idx[i];idx[i]=idx[j];idx[j]=t}
    idx.forEach(function(o,k){inv[o]=k});
    it.opts=idx.map(function(o){return it.opts[o]});
    if(Array.isArray(it.why)&&it.why.length===n)it.why=idx.map(function(o){return it.why[o]});
    it.ans=inv[it.ans];
    if(it.alt)it.alt=it.alt.map(function(a){return inv[a]});
  });
}
function hdrNav(){
  var hd=document.querySelector('header');if(!hd)return;
  var n=document.getElementById('hnav');
  if(!n){n=document.createElement('nav');n.id='hnav';n.className='hnav';hd.appendChild(n);
    n.addEventListener('click',function(e){var b=e.target.closest('[data-hn]');if(!b)return;e.preventDefault();
      var g=function(){var x=document.getElementById('ex');if(x)scrollTo(0,x.offsetTop-8)};if(b.dataset.hn==='list'){cur=-1;render()}g()})}
  var multi=G.sets.length>1,h='<a href="/resources/#gr">← All resources</a><a href="../">← Grammar practice</a>';
  if(multi)h+=cur>=0?'<a href="#ex" data-hn="list">← All exercises</a>':'<a href="#ex" data-hn="go">Exercises ↓</a>';
  n.innerHTML=h;
}
function render(){
  hdrNav();
  var set=G.sets[Math.max(cur,0)],h='';
  if(cur>=0)shufSet(set);
  h+='<h1>'+esc(G.title)+'</h1><p class="lead">'+esc(G.sub||'')+'</p>';
  if(W)h+='<p class="wnote">Hover over a word (or tap it on a phone) to see what it means. Words with an orange dotted line under them go together: the pop-up shows the meaning of the whole group. After you press Check, tap the correct verb to see its tense and meaning.</p>';
  if(G.rule||G.video){
    h+='<section class="card pre" id="pre"><h2>Before you start</h2>'+(G.short?'<p class="short">'+G.short+'</p>':'');
    if(G.video)h+='<video controls preload="none" playsinline src="'+G.video.src+'" aria-label="'+esc(G.video.title||'Lesson')+'"></video>';
    if(G.rule)h+='<div class="rule" id="rule">'+G.rule+'</div>';
    h+='</section>';
  }
  if(G.guides){h+='<section class="card" id="guides"><h2>Need a reminder?</h2>'+(G.guides_note?'<p class="gnote">'+esc(G.guides_note)+'</p>':'')+'<div class="gtiles">';G.guides.forEach(function(g){h+='<details class="gt"><summary><b>'+esc(g.title)+'</b><small>'+esc(g.sub||'')+'</small></summary>'+g.html+'</details>'});h+='</div></section>'}
  if(G.sets.length>1&&cur<0){
    var groups=[],gi={};G.sets.forEach(function(s,i){var g=s.group||(/\(draft answers\)\s*$/i.test(s.title)?'Draft answers':'Exercises');if(!(g in gi)){gi[g]=groups.length;groups.push({n:g,ix:[]})}groups[gi[g]].ix.push(i)});
    h+='<section class="card" id="ex"><h2>Choose an exercise</h2><p class="best">Tap one to open it. Your best score is kept on this device.</p>';
    groups.forEach(function(g,k){
      if(groups.length>1)h+='<div class="gh">'+esc(g.n)+(g.n==='Draft answers'?'<small> · the answers are drafts and have not been checked by Haresh Sir yet</small>':'')+'</div>';
      h+='<div class="spg c'+(k%4)+'">';
      g.ix.forEach(function(i){var s=G.sets[i],bs=best[i];h+='<button class="sc'+(bs!=null?' done':'')+'" data-set="'+i+'"><b>'+esc(s.title.replace(/\s*\(draft answers\)\s*$/i,''))+'</b><small>'+esc(s.sub||('pp. '+s.pages))+'</small>'+(bs!=null?'<em>Best '+esc(bs)+'</em>':'')+'</button>'});
      h+='</div>';
    });
    h+='</section>';
    if(G.next)h+='<p class="nextlink"><a class="btn" href="'+esc(G.next.url)+'">'+esc(G.next.label)+'</a></p>';
    if(G.footer!==false)h+='<p class="note">'+(G.footer||'Answers come from your teacher\'s answer files where they exist. Spot a mistake? Tell Haresh Sir.')+'</p>';
    app.innerHTML=h;state={};bind();return;
  }
  h+='<section class="card" id="ex">'+(G.sets.length>1?'<button class="btn ghost sm back" data-act="list">← All exercises</button>':'')+'<h2>'+esc(set.title.replace(/\s*\(draft answers\)\s*$/i,''))+'</h2>';
  if(/\(draft answers\)\s*$/i.test(set.title))h+='<p class="best">Draft answers: not checked by Haresh Sir yet.</p>';
  h+='<p class="best">'+esc(set.note||('The questions are the ones in your booklet (pages '+set.pages+'). Answer all of them, then press Check.'))+'</p><div id="qs">';
  set.items.forEach(function(it,i){h+=qHtml(set,it,i);if(set.per)h+='<div class="pbar" id="pb'+i+'"><span class="pmsg" id="pm'+i+'"></span><button class="btn sm" data-pc="'+i+'">Check this passage</button></div>'});
  h+='</div><div class="msg" id="msg"></div><div id="score"></div>'+(set.per?'':'<button class="btn" id="chk">Check my answers</button>')+'<div id="after"></div></section>';
  if(G.footer!==false)h+='<p class="note">'+(G.footer||'Answers come from your teacher\'s answer files where they exist. Spot a mistake? Tell Haresh Sir.')+'</p>';
  app.innerHTML=h;state={};bind();
}
function getVal(u){
  if(u.kind==='mcq'){var r=document.querySelector('input[name="m'+u.i+'"]:checked');return r?+r.value:null}
  var el=document.querySelector('[data-u="'+u.id+'"]');if(!el)return null;
  if(u.kind==='sel')return el.value!==''?+el.value:null;
  return el.value.trim()!==''?el.value:null;
}
function isOk(u,v){
  if(u.kind==='txt'||u.kind==='wr'){var a=u.b.ans,x=norm(v);for(var i=0;i<a.length;i++)if(norm(a[i])===x)return true;return false}
  return [u.b.ans].concat(u.b.alt||[]).indexOf(v)>-1;
}
function bind(){
  function go(id){var e=document.getElementById(id);if(e)scrollTo(0,e.offsetTop-8)}
  app.onclick=function(e){
    var t=e.target.closest('[data-set]');if(t){cur=+t.dataset.set;render();go('ex');return}
    if(e.target.id==='chk'){check();return}
    var a=e.target.dataset.act;
    var pc=e.target.dataset.pc;if(pc!=null){checkItem(+pc);return}
    var pf=e.target.dataset.pfix;if(pf!=null){fixItem(+pf);return}
    if(a==='fix'){fix();return}
    if(a==='list'){cur=-1;render();go('ex');return}
    if(a==='again'){render();go('ex');return}
    if(a==='next'){cur=Math.min(G.sets.length-1,cur+1);render();go('ex');return}
    if(a==='rule'){var p=document.getElementById('pre');if(p){scrollTo(0,p.offsetTop-8);p.style.boxShadow='0 0 0 4px #F5B800';setTimeout(function(){p.style.boxShadow=''},1800)}return}
  };
  app.onchange=function(e){
    var o=e.target.closest('.opt');if(o){var sibs=o.parentNode.querySelectorAll('.opt');for(var i=0;i<sibs.length;i++)sibs[i].classList.remove('sel');o.classList.add('sel')}
    document.getElementById('msg').textContent='';
  };
  app.oninput=function(e){document.getElementById('msg').textContent='';
    var el=e&&e.target;if(G.live&&el&&el.classList&&el.classList.contains('gap')&&!el.disabled){
      var id=(el.dataset.u||'').split('.'),it=G.sets[cur].items[+id[0]],a=it&&(it.t==='write'?it.ans:it.blanks&&it.blanks[+id[1]]&&it.blanks[+id[1]].ans),v=norm(el.value),ok=false;
      if(a&&v)for(var q=0;q<a.length;q++)if(norm(a[q])===v)ok=true;
      el.classList.toggle('live',ok)}};
}
function check(){
  var set=G.sets[cur],us=units(set),missing=[];
  us.forEach(function(u){if(state[u.id]&&state[u.id].done&&state[u.id].ok)return;if(getVal(u)===null)missing.push(u)});
  var msg=document.getElementById('msg');
  if(missing.length){msg.textContent='Answer every question first ('+missing.length+' left).';var el=document.querySelector(missing[0].kind==='mcq'?'input[data-u="'+missing[0].id+'"]':'[data-u="'+missing[0].id+'"]');if(el)el.scrollIntoView({block:'center',behavior:'smooth'});return}
  msg.textContent='';var right=0;
  us.forEach(function(u){var v=getVal(u),ok=isOk(u,v);state[u.id]={done:1,ok:ok,v:v};if(ok)right++});
  paint(us);
  var tot=us.length,sc=document.getElementById('score'),pct=right/tot;
  var line=pct===1?'Perfect. Every answer is right.':pct>=.7?'Good work. Look at the reasons for the ones you missed.':(G.rule?'Read the rule again, then use “Fix my mistakes”.':'Read the reasons below, then use “Fix my mistakes”.');
  sc.innerHTML='<div class="score"><b>'+right+' / '+tot+'</b><br>'+line+'</div>';
  if(best[cur]==null||parseInt(best[cur])<right){best[cur]=right+'/'+tot;store(KEY,best)}
  document.getElementById('chk').style.display='none';
  var a='';if(right<tot)a+='<button class="btn" data-act="fix">Fix my mistakes</button>';
  if(cur<G.sets.length-1)a+='<button class="btn ghost" data-act="next">Next set</button>';
  a+='<button class="btn ghost" data-act="again">Do this set again</button>';
  document.getElementById('after').innerHTML=a;
  sc.scrollIntoView({block:'center',behavior:'smooth'});
}

function tally(){
  var set=G.sets[cur],us=units(set),right=0,tot=0,doneItems=0,n=set.items.length;
  set.items.forEach(function(it,i){var mine=us.filter(function(u){return u.i===i}),d=mine.every(function(u){return state[u.id]&&state[u.id].done});if(d){doneItems++;mine.forEach(function(u){tot++;if(state[u.id].ok)right++})}});
  var sc=document.getElementById('score'),af=document.getElementById('after');
  if(!doneItems){sc.innerHTML='';af.innerHTML='';return}
  sc.innerHTML='<div class="score"><b>'+right+' / '+tot+'</b><br>'+doneItems+' of '+n+' passages checked so far.'+(doneItems===n?(right===tot?' Perfect. Every answer is right.':' Look at the reasons for the ones you missed.'):'')+'</div>';
  var a='';
  if(doneItems===n){
    if(best[cur]==null||parseInt(best[cur])<right){best[cur]=right+'/'+tot;store(KEY,best)}
    if(cur<G.sets.length-1)a+='<button class="btn" data-act="next">Next set</button>';
    a+='<button class="btn ghost" data-act="again">Do this set again</button>';
  }
  af.innerHTML=a;
}
function checkItem(i){
  var set=G.sets[cur],us=units(set).filter(function(u){return u.i===i}),missing=us.filter(function(u){return !(state[u.id]&&state[u.id].done&&state[u.id].ok)&&getVal(u)===null});
  var pm=document.getElementById('pm'+i);
  if(missing.length){pm.textContent='Answer every gap in this passage first ('+missing.length+' left).';var el=document.querySelector('[data-u="'+missing[0].id+'"]');if(el)el.scrollIntoView({block:'center',behavior:'smooth'});return}
  pm.textContent='';var right=0;
  us.forEach(function(u){var v=getVal(u),ok=isOk(u,v);state[u.id]={done:1,ok:ok,v:v};if(ok)right++});
  paint(us);
  var rv=document.getElementById('rv'+i),line=right===us.length?'Perfect. Every gap in this passage is right.':'Read the reasons below for the gaps you missed.';
  rv.insertAdjacentHTML('afterbegin','<div class="pscore"><b>Passage '+(i+1)+': '+right+' / '+us.length+'</b> '+line+(right<us.length?' <button class="btn sm" data-pfix="'+i+'">Try the missed gaps again</button>':'')+'</div>');
  document.getElementById('pb'+i).style.display='none';
  tally();
}
function fixItem(i){
  var set=G.sets[cur],us=units(set).filter(function(u){return u.i===i});
  us.forEach(function(u){var st=state[u.id];if(!st||st.ok)return;var s=document.querySelector('[data-u="'+u.id+'"]');s.disabled=false;s.value='';s.className=s.className.replace(/ ?(ok|bad)/g,'');state[u.id]={done:0}});
  var rv=document.getElementById('rv'+i);rv.innerHTML='';
  paint(us.filter(function(u){return state[u.id]&&state[u.id].ok}));
  var pb=document.getElementById('pb'+i);pb.style.display='';pb.querySelector('button').textContent='Check this passage again';
  tally();
  var f=document.querySelector('#q'+i+' select:not(:disabled)');if(f)f.scrollIntoView({block:'center',behavior:'smooth'});
}
/* Typed answers: say what is wrong. Compares the learner's words with the closest accepted answer. */
function tk(s){return norm(s).replace(/'/g,"' ").replace(/-/g,' - ').split(/ +/).filter(Boolean)}
function nac(s){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'')}
function lcsMark(a,b){var n=a.length,m=b.length,d=[],i,j;for(i=0;i<=n;i++){d[i]=[];for(j=0;j<=m;j++)d[i][j]=0}
  for(i=1;i<=n;i++)for(j=1;j<=m;j++)d[i][j]=a[i-1]===b[j-1]?d[i-1][j-1]+1:Math.max(d[i-1][j],d[i][j-1]);
  var ka={},kb={};i=n;j=m;while(i>0&&j>0){if(a[i-1]===b[j-1]){ka[i-1]=1;kb[j-1]=1;i--;j--}else if(d[i-1][j]>=d[i][j-1])i--;else j--}
  return {ka:ka,kb:kb,len:d[n][m]}}
function diag(v,b){
  var x=norm(v),ans=b.ans,out=[],i;
  for(i=0;i<ans.length;i++)if(nac(norm(ans[i]))===nac(x)){return '<div class="dg">Your words are right, but check the <b>accents</b> (é è à ç ô…). Compare letter by letter with the model.</div>'}
  var ut=tk(v),bestA=null,bestM=null;
  ans.forEach(function(a){var at=tk(a),m=lcsMark(ut,at);if(!bestM||m.len>bestM.len){bestM=m;bestA=at}});
  if(bestA&&ut.slice().sort().join('|')===bestA.slice().sort().join('|'))out.push('You used the right words, but the <b>order</b> is wrong.');
  else{
    var miss=[],extra=[];
    bestA.forEach(function(w,k){if(!bestM.kb[k]&&w!=='-')miss.push(w)});
    ut.forEach(function(w,k){if(!bestM.ka[k]&&w!=='-')extra.push(w)});
    if(miss.length)out.push('Missing or different: <b>'+miss.map(esc).join(' · ')+'</b>');
    if(extra.length)out.push('Not needed or wrong: <b>'+extra.map(esc).join(' · ')+'</b>');
    if(!miss.length&&!extra.length)out.push('Check the hyphens and apostrophes: they matter in French (Donne-la-moi, l\u2019, m\u2019).');
  }
  var seenE={},nE=0;(b.errs||[]).forEach(function(e){try{if(nE<2&&!seenE[e[1]]&&new RegExp(e[0]).test(x)){seenE[e[1]]=1;nE++;out.push(esc(e[1]))}}catch(z){}});
  return out.length?'<div class="dg">'+out.join('<br>')+'</div>':'';
}
function ruleBtn(){return G.rule?'<br><button class="btn ghost sm" data-act="rule">Remind me of the rule</button>':''}
function paint(us){
  var set=G.sets[cur],byItem={};
  us.forEach(function(u){(byItem[u.i]=byItem[u.i]||[]).push(u)});
  Object.keys(byItem).forEach(function(i){
    var h='';
    byItem[i].forEach(function(u){
      var st=state[u.id],b=u.b,label=(u.kind==='sel'||u.kind==='txt')&&set.items[i].blanks.length>1?('<b class="t">'+(u.k+1)+'.</b> '):'';
      if(u.kind==='mcq'){
        [b.ans].concat(b.alt||[]).forEach(function(j){var el=document.querySelector('[data-o="'+u.i+'.0.'+j+'"]');if(el){el.classList.add('ok');el.querySelector('.why').textContent=b.why[j]}});
        if(!st.ok){var el2=document.querySelector('[data-o="'+u.i+'.0.'+st.v+'"]');if(el2){el2.classList.add('bad');el2.querySelector('.why').textContent='✗ '+b.why[st.v]}}
        var inp=document.querySelectorAll('input[name="m'+u.i+'"]');for(var z=0;z<inp.length;z++)inp[z].disabled=true;
        if(st.ok)h+='<div class="r g">✓ <b>Correct.</b></div>';
        else h+='<div class="r w">✗ <b>Not quite.</b> The right answer is: <b>'+esc(b.opts[b.ans])+'</b>'+ruleBtn()+'</div>';
      }else if(u.kind==='sel'){
        var s=document.querySelector('select[data-u="'+u.id+'"]');s.disabled=true;s.className=st.ok?'ok':'bad';
        if(st.ok)h+='<div class="r g">✓ '+label+'<b>'+vt(b.opts[st.v])+'</b> — '+esc(b.why[st.v])+'</div>';
        else h+='<div class="r w">✗ '+label+'You chose <b>'+vt(b.opts[st.v])+'</b>. '+esc(b.why[st.v])+'<br>✓ Correct: <b>'+vt(b.opts[b.ans])+'</b> — '+esc(b.why[b.ans])+ruleBtn()+'</div>';
      }else{
        var inp2=document.querySelector('[data-u="'+u.id+'"]');inp2.disabled=true;inp2.className=inp2.className.replace(/ ?(ok|bad)/g,'')+(st.ok?' ok':' bad');
        var ans=b.ans[0],why=b.why?esc(b.why):'';
        if(st.ok)h+='<div class="r g">✓ '+label+'<b>'+vt(st.v.trim())+'</b>'+(why?' — '+why:'')+(b.ans.length>1?'<br>Also accepted: '+b.ans.slice(1).map(esc).join(' · '):'')+'</div>';
        else h+='<div class="r w">✗ '+label+'You wrote <b>'+esc(st.v.trim())+'</b>.<br>✓ Correct: <b>'+vt(ans)+'</b>'+(b.ans.length>1?'<br>Also accepted: '+b.ans.slice(1).map(esc).join(' · '):'')+(why?'<br>'+why:'')+(u.kind==='wr'?diag(st.v,b):'')+(u.kind==='wr'&&b.note?'<br><i>'+esc(b.note)+'</i>':'')+(u.kind==='wr'?'<br><i>If your sentence is different but still correct, compare it word by word with the model answer.</i>':'')+ruleBtn()+'</div>';
      }
    });
    document.getElementById('rv'+i).innerHTML=h;
  });
}
function fix(){
  var set=G.sets[cur],us=units(set);
  us.forEach(function(u){
    var st=state[u.id];if(!st||st.ok)return;
    if(u.kind==='mcq'){var inp=document.querySelectorAll('input[name="m'+u.i+'"]');for(var z=0;z<inp.length;z++){inp[z].disabled=false;inp[z].checked=false}
      var os=document.querySelectorAll('[data-o^="'+u.i+'.0."]');for(z=0;z<os.length;z++){os[z].className='opt';os[z].querySelector('.why').textContent=''}}
    else{var s=document.querySelector('[data-u="'+u.id+'"]');s.disabled=false;s.value='';s.className=s.className.replace(/ ?(ok|bad)/g,'')}
    state[u.id]={done:0};
    var rv=document.getElementById('rv'+u.i);if(rv)rv.innerHTML='';
  });
  paint(us.filter(function(u){return state[u.id]&&state[u.id].ok}));
  document.getElementById('score').innerHTML='';document.getElementById('after').innerHTML='';
  var c=document.getElementById('chk');c.style.display='';c.textContent='Check again';
  var first=document.querySelector('.q select:not(:disabled),.q input[type=radio]:not(:disabled),.q input.gap:not(:disabled)');if(first)first.scrollIntoView({block:'center',behavior:'smooth'});
}
render();
})();

/* French letters bar: tap a letter to put it in the box you are typing in */
(function(){
  var last=null,caps=false,L='àâçéèêëîïôùûüœæ«»’'.split('');
  var bar=document.createElement('div');bar.id='accbar';bar.setAttribute('role','group');bar.setAttribute('aria-label','French letters');
  function paint(){bar.innerHTML='<button type="button" data-k="shift" aria-pressed="'+caps+'" aria-label="Capital letters">⇧</button>'+L.map(function(c){return '<button type="button" data-k="'+c+'">'+(caps?c.toUpperCase():c)+'</button>'}).join('')}
  paint();
  document.addEventListener('focusin',function(e){var t=e.target;if(t&&t.tagName==='INPUT'&&t.type==='text'){last=t;bar.classList.add('on')}});
  bar.addEventListener('pointerdown',function(e){e.preventDefault()});
  bar.addEventListener('click',function(e){
    var b=e.target.closest('button');if(!b)return;
    if(b.dataset.k==='shift'){caps=!caps;paint();return}
    if(!last||last.disabled)return;
    var ch=caps?b.dataset.k.toUpperCase():b.dataset.k,v=last.value,a=last.selectionStart==null?v.length:last.selectionStart,z=last.selectionEnd==null?a:last.selectionEnd;
    last.value=v.slice(0,a)+ch+v.slice(z);last.focus();var p=a+ch.length;try{last.setSelectionRange(p,p)}catch(x){}
    last.dispatchEvent(new Event('input',{bubbles:true}));
  });
  document.body.appendChild(bar);
})();
