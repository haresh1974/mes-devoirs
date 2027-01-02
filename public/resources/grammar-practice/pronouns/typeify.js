/* Turns a pronouns lesson (window.GP, multiple choice) into a "type the answer in the gap" version.
   The booklet explanations (rule, guides, video) are left exactly as they are. */
(function(){
var G=window.GP;if(!G)return;
var KEEP=/^(0B|0C|1A|5D)\b/;              /* label-only exercises: stay multiple choice */
function answers(it){var a=[it.opts[it.ans]];(it.alt||[]).forEach(function(j){if(it.opts[j]!=null&&a.indexOf(it.opts[j])<0)a.push(it.opts[j])});return a}
function conv(it,keep){
  if(it.t!=='mcq'||keep)return it;
  var ans=answers(it),why=(it.why&&it.why[it.ans])||'';
  var blanks=it.stem.match(/_{2,}/g);
  if(blanks&&blanks.length===1){
    var p=it.stem.split(/_{2,}/);
    return {t:'fill',head:it.head,parts:[p[0],p[1]],blanks:[{ans:ans,why:why}]};
  }
  if(blanks)return it;
  return {t:'write',head:it.head,stem:it.stem,ans:ans,why:why};
}
G.sets=G.sets.map(function(s){
  var keep=KEEP.test(s.title||''),n=0;
  var items=s.items.map(function(it){var o=conv(it,keep||/Which family/.test(it.stem||''));if(o!==it)n++;return o});
  var c={};for(var k in s)c[k]=s[k];c.items=items;
  if(n)c.note=(s.note?s.note+' ':'')+'Type your answer. It turns green as soon as it is right, then press Check to see the explanations.';
  else c.note=(s.note?s.note+' ':'')+'This exercise is about choosing, so it stays multiple choice.';
  return c;
});
G.title=G.title+' · type the answers';
G.sub='Same exercises as your booklet, but you type the answer in the gap. It turns green when it is right.';
G.slug=G.slug+'-type';G.live=true;
G.footer=(G.footer||'')+' Your answer must match the model word for word. If yours is different but you think it is also correct, show it to Haresh Sir.';
})();
