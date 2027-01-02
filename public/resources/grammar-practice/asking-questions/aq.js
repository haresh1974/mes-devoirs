(function(){
var S=window.AQ,app=document.getElementById('aq');
function U(s){return String(s).replace(/\[\[/g,'<u>').replace(/\]\]/g,'</u>')}
var st={s:0,i:0,r:0,pick:-1,order:null,ok:0,n:0};
var MODE='mc';try{MODE=localStorage.getItem('aqmode')||'mc'}catch(e){}
var MC=MODE==='mc';st.typed='';
function norm(x){return String(x).toLowerCase().replace(/\[\[|\]\]/g,'').replace(/[’‘`']/g,"'").replace(/[?!.]+\s*$/,'').replace(/\s+/g,' ').replace(/\s*-\s*/g,'-').trim()}
var PL=function(x){return String(x).replace(/\[\[|\]\]/g,'')};
function mix(it){if(!st.order||st.order.key!==st.s+'.'+st.i){var o=it.mc.map(function(_,k){return k});for(var a=o.length-1;a>0;a--){var b=Math.floor(Math.random()*(a+1)),t=o[a];o[a]=o[b];o[b]=t}o.key=st.s+'.'+st.i;st.order=o}return st.order}
try{var sv=JSON.parse(localStorage.getItem('aqpos')||'null');if(sv&&sv.s>=0&&sv.s<S.length){st.s=sv.s}}catch(e){}
function save(){try{localStorage.setItem('aqpos',JSON.stringify({s:st.s}))}catch(e){}}
function label(q,n){
  if(n<2)return '';
  var t=q.fr.replace(/\[\[|\]\]/g,''),e=q.en||'';
  if(/\(informal/i.test(e))return 'Informal';
  if(/\(formal/i.test(e))return 'Formal';
  if(/est-ce qui/i.test(t))return 'Longer form';
  if(/^Qui\b/.test(t)&&!/est-ce/i.test(t)&&!/-/.test(t))return 'Short form';
  if(/est-ce/i.test(t))return 'With est-ce que';
  return 'With inversion';
}
function need(it){return it.qs.length}
function render(){
  var sl=S[st.s],h='';
  var top='<div class="aqtop"><select id="jump" aria-label="Jump to">'+S.map(function(x,k){return '<option value="'+k+'"'+(k===st.s?' selected':'')+'>'+(k+1)+'. '+x.h.replace(/</g,'&lt;')+'</option>'}).join('')+'</select><button class="aqtg" id="tg" type="button">'+(MODE==='mc'?'Mode: Choices':MODE==='write'?'Mode: Write':'Mode: Show')+'</button></div><div class="aqbar"><i style="width:'+Math.round((st.s+1)/S.length*100)+'%"></i></div>';
  var go='Next →',bkd=false,lastGo=false,goOff=false;
  if(sl.t==='c'){
    h='<h1>'+U(sl.h)+'</h1>'+sl.ps.map(function(p){return '<p>'+U(p)+'</p>'}).join('');
    if(st.s===S.length-1&&st.n)h+='<p><b>Your score on the questions you answered: '+st.ok+' out of '+st.n+'.</b></p>';
    if(st.s===S.length-1)h+='<div class="aqlinks"><a href="../question-words/">Question words: practice</a><a href="../finding-the-question/">Finding the question: practice</a><a href="../">Grammar practice</a></div>';
    if(st.s===0)go='Start →';
  }else if(sl.t==='x'){
    h='<h1>'+U(sl.h)+'</h1>'+sl.ps.map(function(p){return '<p>'+U(p)+'</p>'}).join('');
    (sl.ex||[]).forEach(function(e){h+='<div class="aqex">'+(e[0]?'<p class="s">'+U(e[0])+'</p>':'')+'<p class="f">'+U(e[1])+'</p>'+(e[2]?'<p class="e">('+U(e[2])+')</p>':'')+'</div>'});
    if(sl.table){h+='<div class="aqt"><table>'+sl.table.map(function(r,ri){return '<tr>'+r.map(function(c){return '<'+(ri===0&&sl.table[0].length>2&&!/\[\[/.test(r.join('')) ?'th':'td')+'>'+U(c)+'</'+(ri===0&&sl.table[0].length>2&&!/\[\[/.test(r.join(''))?'th':'td')+'>'}).join('')+'</tr>'}).join('')+'</table></div>'}
    var nx=S[st.s+1];if(nx&&nx.t==='d')go='Start practice →';
  }else{
    var it=sl.items[st.i],n=sl.items.length;
    h='<span class="aqtag">'+U(sl.h.replace(/^Practice: /,''))+' · '+(st.i+1)+' of '+n+'</span>';
    h+='<p class="aqst">'+U(it.st)+'</p>';
    if(it.en)h+='<p class="e" style="color:var(--muted);font-size:1.1rem;margin:0">('+U(it.en)+')</p>';
    if(it.ask)h+='<p class="aqask">Ask about: '+U(it.ask)+'</p>';
    h+='<p class="aqprompt">'+(sl.mode==='si'?'This is the answer (Si). Ask the negative question that it answers.':sl.mode==='noun'?sl.sub:sl.mode==='ex'?'Ask the question for the underlined part.':sl.sub)+'</p>';
    var useMC=MC&&it.mc;
    if(useMC){
      var ord=mix(it);
      h+='<div class="aqopts" role="group" aria-label="Choose the question">';
      ord.forEach(function(oi){
        var cls='aqo';if(st.pick>=0){if(oi===0)cls+=' good';else if(oi===st.pick)cls+=' bad'}
        h+='<button type="button" class="'+cls+'" data-o="'+oi+'"'+(st.pick>=0?' disabled':'')+'>'+PL(it.mc[oi]).replace(/</g,'&lt;')+'</button>'});
      h+='</div>';
      if(st.pick>=0)h+='<p class="aqfb '+(st.pick===0?'ok':'no')+'">'+(st.pick===0?'Correct!':'Not quite. The right question is in green.')+'</p>';
    }
    if(MODE==='write'){
      h+='<div class="aqw"><input id="ans" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Type the question here" value="'+st.typed.replace(/&/g,'&amp;').replace(/"/g,'&quot;')+'"'+(st.pick>=0?' readonly':'')+'></div>';
      if(st.pick>=0)h+='<p class="aqfb '+(st.pick===0?'ok':'no')+'">'+(st.pick===0?'Correct!':'Not quite. Compare with the answer below.')+'</p>';
    }
    for(var k=0;k<st.r;k++){var q=it.qs[k];var lb=label(q,it.qs.length);h+='<div class="aqa">'+(lb?'<p class="l">'+lb+'</p>':'')+'<p class="f">'+U(q.fr)+'</p>'+(q.en?'<p class="e">('+U(q.en)+')</p>':'')+'</div>'}
    if(st.r>=it.qs.length&&it.note)h+='<div class="aqnote">'+U(it.note)+'</div>';
    if(useMC&&st.pick<0){go='Choose an answer';goOff=true}
    else if(MODE==='write'&&st.pick<0){go='Check my answer'}
    else if(st.r<it.qs.length){go=st.r===0?'Show answer':(it.qs.length>2?'Show next answer':'Show the other form')}
    else{go=(st.i<n-1)?'Next sentence →':'Next →'}
  }
  var canBack=st.s>0||st.i>0||st.r>0;
  app.innerHTML=top+'<div class="aqc" id="card">'+h+'</div><div class="aqnav"><button class="bk" id="bk"'+(canBack?'':' disabled')+'>← Back</button><button class="go" id="go"'+(goOff?' disabled':'')+'>'+go+'</button></div>';
  document.getElementById('jump').onchange=function(){st.s=+this.value;st.i=0;st.r=0;st.pick=-1;st.typed='';save();render();window.scrollTo(0,0)};
  document.getElementById('go').onclick=fwd;
  document.getElementById('tg').onclick=function(){MODE=MODE==='mc'?'write':MODE==='write'?'show':'mc';MC=MODE==='mc';try{localStorage.setItem('aqmode',MODE)}catch(e){}st.pick=-1;st.r=0;st.typed='';render()};
  var an=document.getElementById('ans');if(an){an.oninput=function(){st.typed=an.value};an.onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();e.stopPropagation();fwd()}};if(st.pick<0&&window.innerWidth>700)an.focus()}
  Array.prototype.forEach.call(document.querySelectorAll('.aqo'),function(b){b.onclick=function(){var it=S[st.s].items[st.i];st.pick=+b.getAttribute('data-o');st.n++;if(st.pick===0)st.ok++;st.r=it.qs.length;render()}});document.getElementById('bk').onclick=back;
  var ctr=document.getElementById('card');
}
function fwd(){
  var sl=S[st.s];st.lastPick=st.pick;
  if(sl.t==='d'&&MODE==='write'&&st.pick<0){var it0=sl.items[st.i];var t=norm(st.typed);if(!t){return}var good=it0.qs.some(function(q){return norm(q.fr)===t});st.pick=good?0:1;st.n++;if(good)st.ok++;st.r=it0.qs.length;render();return}
  if(sl.t==='d'){
    var it=sl.items[st.i];
    if(st.r<it.qs.length){st.r++;render();return}
    if(st.i<sl.items.length-1){st.i++;st.r=0;st.pick=-1;st.typed='';render();window.scrollTo(0,0);return}
  }
  if(st.s<S.length-1){st.s++;st.i=0;st.r=0;st.pick=-1;st.typed='';save();render();window.scrollTo(0,0)}
}
function back(){
  var sl=S[st.s];
  if(sl.t==='d'){
    if(st.pick>=0){st.pick=-1;st.r=0;st.typed='';render();return}
    if(st.r>0){st.r--;render();return}
    if(st.i>0){st.i--;st.r=0;st.pick=-1;st.typed='';render();return}
  }
  if(st.s>0){st.s--;var p=S[st.s];st.i=0;st.r=0;st.pick=-1;st.typed='';if(p.t==='d'){st.i=p.items.length-1;st.r=0}save();render();window.scrollTo(0,0)}
}
document.addEventListener('keydown',function(e){
  if(/^(SELECT|INPUT|TEXTAREA|BUTTON)$/.test((e.target||{}).tagName)&&e.key!=='ArrowRight'){return}
  if(/^(SELECT|INPUT|TEXTAREA)$/.test((e.target||{}).tagName))return;
  if(e.key==='ArrowRight'||e.key===' '||e.key==='Enter'){e.preventDefault();var g=document.getElementById('go');if(g&&!g.disabled)fwd()}
  else if(e.key==='ArrowLeft'){back()}
});
render();
})();
