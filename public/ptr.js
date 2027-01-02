/* Pull down to refresh, for the home-screen app (where the browser has no refresh gesture). */
(function(){
  var standalone=(window.navigator&&window.navigator.standalone)||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches);
  if(!standalone||!('ontouchstart' in window)||window.__ptr)return;
  window.__ptr=1;
  var MAX=130,GO=90,y0=null,dy=0,on=false,busy=false,el=null;
  function mk(){
    el=document.createElement('div');el.setAttribute('aria-hidden','true');
    el.style.cssText='position:fixed;left:50%;top:0;z-index:99999;width:38px;height:38px;margin-left:-19px;border-radius:50%;background:#fff;box-shadow:0 2px 10px rgba(11,42,111,.28);display:flex;align-items:center;justify-content:center;font:700 20px system-ui,sans-serif;color:#2457D6;transform:translateY(-60px);opacity:0;pointer-events:none;transition:none';
    el.textContent='\u2193';document.body.appendChild(el);
  }
  function inScroller(n){
    while(n&&n!==document.body&&n!==document.documentElement){
      if(n.nodeType===1){var s=getComputedStyle(n);if(/(auto|scroll)/.test(s.overflowY)&&n.scrollHeight>n.clientHeight&&n.scrollTop>0)return true}
      n=n.parentNode}
    return false}
  function top(){return (window.pageYOffset||document.documentElement.scrollTop||0)<=0}
  function dirty(){
    var q=document.querySelectorAll('textarea,input[type=text],input:not([type]),input[type=radio]:checked,input[type=checkbox]:checked,select');
    for(var i=0;i<q.length;i++){var e=q[i];if(e.type==='search'||e.id==='q'||e.closest('header'))continue;
      if(e.tagName==='SELECT'){if(e.selectedIndex>0)return true}else if(e.type==='radio'||e.type==='checkbox'){return true}else if((e.value||'').trim())return true}
    return false}
  addEventListener('touchstart',function(e){
    if(busy||e.touches.length!==1||!top()||inScroller(e.target)||e.target.closest('input,textarea,select,audio,video')){y0=null;return}
    y0=e.touches[0].clientY;dy=0;on=false},{passive:true});
  addEventListener('touchmove',function(e){
    if(y0===null||busy)return;
    var d=e.touches[0].clientY-y0;
    if(d<=0||!top()){if(on){reset()}y0=d<=0?y0:null;return}
    if(!el)mk();
    on=true;dy=Math.min(MAX,d*0.5);
    el.style.transition='none';el.style.opacity=Math.min(1,dy/50);
    el.style.transform='translateY('+(dy-20)+'px) rotate('+(dy*3)+'deg)';
    el.textContent=dy>=GO/2?'\u21BB':'\u2193'},{passive:true});
  function reset(){on=false;if(el){el.style.transition='transform .2s,opacity .2s';el.style.opacity='0';el.style.transform='translateY(-60px)'}y0=null}
  addEventListener('touchend',function(){
    if(y0===null||!on){y0=null;return}
    if(dy>=GO/2){
      if(dirty()&&!confirm('Refresh this page? The answers you have typed or chosen will be lost.')){reset();return}
      busy=true;el.style.transition='transform .15s';el.style.transform='translateY(16px)';
      el.style.animation='ptrspin .7s linear infinite';
      var st=document.createElement('style');st.textContent='@keyframes ptrspin{to{transform:translateY(16px) rotate(360deg)}}';document.head.appendChild(st);
      setTimeout(function(){location.reload()},150)
    }else reset()},{passive:true});
  addEventListener('touchcancel',function(){if(!busy)reset()},{passive:true});
  try{document.documentElement.style.overscrollBehaviorY='contain'}catch(_){}
})();
