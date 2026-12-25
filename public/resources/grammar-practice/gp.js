/* Grammar practice engine. A lesson page sets window.GP and loads this file.
   GP = {title, sub, short, video:{src,title}, rule:'<html>', ruleLabel, sets:[{title,pages,items:[...]}], hubHref}
   items: {t:'story', parts:[...], blanks:[{opts,ans,why:[],hint}], page}  (drop-down gaps)
          {t:'mcq', stem, opts:[], ans, alt:[], why:[], page, n}          (one question, 4 choices) */
(function(){
'use strict';
var G=window.GP,app=document.getElementById('app');
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function store(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem(k)||'null');localStorage.setItem(k,JSON.stringify(v))}catch(e){return null}}
var KEY='gp-best-'+G.slug,best=store(KEY)||{},cur=0,state={};
function units(set){var u=[];set.items.forEach(function(it,i){if(it.t==='story')it.blanks.forEach(function(b,k){u.push({it:it,i:i,k:k,b:b,id:i+'.'+k})});else u.push({it:it,i:i,k:0,b:it,id:i+'.0',mcq:1})});return u}
function blankHtml(u){
  var b=u.b,id=u.id,h='<select data-u="'+id+'" aria-label="Gap">';
  h+='<option value="">…</option>';
  b.opts.forEach(function(o,j){h+='<option value="'+j+'">'+esc(o)+'</option>'});
  return h+'</select>'+(b.hint?' <i>('+esc(b.hint)+')</i>':'');
}
function qHtml(set,it,i){
  var n=i+1;
  if(it.t==='story'){
    var h='<div class="q" id="q'+i+'"><div class="qh"><span class="qn">'+n+'</span><div class="qt">';
    it.parts.forEach(function(p,k){h+=esc(p);if(k<it.blanks.length)h+=blankHtml({b:it.blanks[k],id:i+'.'+k})});
    h+='</div></div><div class="rv" id="rv'+i+'"></div></div>';return h;
  }
  var h='<div class="q" id="q'+i+'"><div class="qh"><span class="qn">'+n+'</span><div class="qt">'+esc(it.stem)+'</div></div><div class="opts">';
  it.opts.forEach(function(o,j){h+='<label class="opt" data-o="'+i+'.0.'+j+'"><input type="radio" name="m'+i+'" data-u="'+i+'.0" value="'+j+'"><span>'+esc(o)+'<span class="why"></span></span></label>'});
  return h+'</div><div class="rv" id="rv'+i+'"></div></div>';
}
function render(){
  var set=G.sets[cur],h='';
  h+='<h1>'+esc(G.title)+'</h1><p class="lead">'+esc(G.sub||'')+'</p>';
  h+='<section class="card pre" id="pre"><h2>Before you start</h2>'+(G.short?'<p class="short">'+G.short+'</p>':'');
  if(G.video)h+='<video controls preload="none" playsinline src="'+G.video.src+'" aria-label="'+esc(G.video.title||'Lesson')+'"></video>';
  h+='<div class="rule" id="rule">'+G.rule+'</div></section>';
  h+='<section class="card" id="ex"><h2>Exercises</h2><div class="chips" role="tablist">';
  G.sets.forEach(function(s,i){var bs=best[i];h+='<button class="chip'+(i===cur?' on':'')+'" data-set="'+i+'">'+esc(s.title)+'<small>pp. '+esc(s.pages)+(bs!=null?' · '+bs:'')+'</small></button>'});
  h+='</div><p class="best">The questions are the ones in your booklet (pages '+esc(set.pages)+'). Answer all of them, then press Check.</p><div id="qs">';
  set.items.forEach(function(it,i){h+=qHtml(set,it,i)});
  h+='</div><div class="msg" id="msg"></div><div id="score"></div><button class="btn" id="chk">Check my answers</button><div id="after"></div></section>';
  h+='<p class="note">Answer keys come from your teacher\'s answer files. Spot a mistake? Tell Haresh Sir.</p>';
  app.innerHTML=h;state={};bind();
}
function getVal(u){
  if(u.mcq){var r=document.querySelector('input[name="m'+u.i+'"]:checked');return r?+r.value:null}
  var s=document.querySelector('select[data-u="'+u.id+'"]');return s&&s.value!==''?+s.value:null;
}
function okIdx(u){var a=[u.b.ans];(u.b.alt||[]).forEach(function(x){a.push(x)});return a}
function bind(){
  app.onclick=function(e){
    var t=e.target.closest('[data-set]');if(t){cur=+t.dataset.set;render();scrollTo(0,document.getElementById('ex').offsetTop-8);return}
    if(e.target.id==='chk'){check();return}
    if(e.target.dataset.act==='fix'){fix();return}
    if(e.target.dataset.act==='again'){render();scrollTo(0,document.getElementById('ex').offsetTop-8);return}
    if(e.target.dataset.act==='next'){cur=Math.min(G.sets.length-1,cur+1);render();scrollTo(0,document.getElementById('ex').offsetTop-8);return}
    if(e.target.dataset.act==='rule'){var p=document.getElementById('pre');scrollTo(0,p.offsetTop-8);p.style.boxShadow='0 0 0 4px #F5B800';setTimeout(function(){p.style.boxShadow=''},1800);return}
  };
  app.onchange=function(e){
    var o=e.target.closest('.opt');if(o){var sibs=o.parentNode.querySelectorAll('.opt');for(var i=0;i<sibs.length;i++)sibs[i].classList.remove('sel');o.classList.add('sel')}
    document.getElementById('msg').textContent='';
  };
}
function check(){
  var set=G.sets[cur],us=units(set),missing=[];
  us.forEach(function(u){if(state[u.id]&&state[u.id].done&&state[u.id].ok)return;if(getVal(u)===null)missing.push(u)});
  var msg=document.getElementById('msg');
  if(missing.length){msg.textContent='Answer every question first ('+missing.length+' left).';var el=document.querySelector(missing[0].mcq?'input[data-u="'+missing[0].id+'"]':'select[data-u="'+missing[0].id+'"]');if(el)el.scrollIntoView({block:'center',behavior:'smooth'});return}
  msg.textContent='';var right=0;
  us.forEach(function(u){
    var v=getVal(u);var ok=okIdx(u).indexOf(v)>-1;state[u.id]={done:1,ok:ok,v:v};if(ok)right++;
  });
  paint(us);
  var tot=us.length,sc=document.getElementById('score'),pct=right/tot;
  var line=pct===1?'Perfect. Every answer is right.':pct>=.7?'Good work. Look at the reasons for the ones you missed.':'Read the rule again, then use “Fix my mistakes”.';
  sc.innerHTML='<div class="score"><b>'+right+' / '+tot+'</b><br>'+line+'</div>';
  if(best[cur]==null||parseInt(best[cur])<right){best[cur]=right+'/'+tot;store(KEY,best)}
  document.getElementById('chk').style.display='none';
  var a='';if(right<tot)a+='<button class="btn" data-act="fix">Fix my mistakes</button>';
  if(cur<G.sets.length-1)a+='<button class="btn ghost" data-act="next">Next set</button>';
  a+='<button class="btn ghost" data-act="again">Do this set again</button>';
  document.getElementById('after').innerHTML=a;
  sc.scrollIntoView({block:'center',behavior:'smooth'});
}
function paint(us){
  var set=G.sets[cur],byItem={};
  us.forEach(function(u){(byItem[u.i]=byItem[u.i]||[]).push(u)});
  Object.keys(byItem).forEach(function(i){
    var list=byItem[i],h='',it=set.items[i];
    list.forEach(function(u){
      var st=state[u.id],b=u.b,label=u.mcq?'':('<b class="t">'+(u.k+1)+'.</b> ');
      if(u.mcq){
        okIdx(u).forEach(function(j){var el=document.querySelector('[data-o="'+u.i+'.0.'+j+'"]');if(el){el.classList.add('ok');el.querySelector('.why').textContent=b.why[j]}});
        if(!st.ok){var el2=document.querySelector('[data-o="'+u.i+'.0.'+st.v+'"]');if(el2){el2.classList.add('bad');el2.querySelector('.why').textContent='✗ '+b.why[st.v]}}
        var inp=document.querySelectorAll('input[name="m'+u.i+'"]');for(var z=0;z<inp.length;z++)inp[z].disabled=true;
        if(st.ok)h+='<div class="r g">✓ <b>Correct.</b></div>';
        else h+='<div class="r w">✗ <b>Not quite.</b> The right answer is: <b>'+esc(b.opts[b.ans])+'</b><br><button class="btn ghost sm" data-act="rule">Remind me of the rule</button></div>';
      }else{
        var s=document.querySelector('select[data-u="'+u.id+'"]');s.disabled=true;s.className=st.ok?'ok':'bad';
        if(st.ok)h+='<div class="r g">✓ '+label+'<b>'+esc(b.opts[st.v])+'</b> — '+esc(b.why[st.v])+'</div>';
        else h+='<div class="r w">✗ '+label+'You chose <b>'+esc(b.opts[st.v])+'</b>. '+esc(b.why[st.v])+'<br>✓ Correct: <b>'+esc(b.opts[b.ans])+'</b> — '+esc(b.why[b.ans])+'<br><button class="btn ghost sm" data-act="rule">Remind me of the rule</button></div>';
      }
    });
    document.getElementById('rv'+i).innerHTML=h;
  });
}
function fix(){
  var set=G.sets[cur],us=units(set);
  us.forEach(function(u){
    var st=state[u.id];if(!st||st.ok)return;
    if(u.mcq){var inp=document.querySelectorAll('input[name="m'+u.i+'"]');for(var z=0;z<inp.length;z++){inp[z].disabled=false;inp[z].checked=false}
      var os=document.querySelectorAll('[data-o^="'+u.i+'.0."]');for(z=0;z<os.length;z++){os[z].className='opt';os[z].querySelector('.why').textContent=''}}
    else{var s=document.querySelector('select[data-u="'+u.id+'"]');s.disabled=false;s.value='';s.className=''}
    state[u.id]={done:0};
    var rv=document.getElementById('rv'+u.i);if(rv)rv.innerHTML='';
  });
  // keep the review of items that were right (re-paint those)
  var right=us.filter(function(u){return state[u.id]&&state[u.id].ok});paint(right);
  document.getElementById('score').innerHTML='';document.getElementById('after').innerHTML='';
  var c=document.getElementById('chk');c.style.display='';c.textContent='Check again';
  var first=document.querySelector('.q select:not(:disabled),.q input[type=radio]:not(:disabled)');if(first)first.scrollIntoView({block:'center',behavior:'smooth'});
}
render();
})();
