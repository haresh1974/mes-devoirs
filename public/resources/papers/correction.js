/* Shared by the student page (My corrections) and the teacher editor. */
window.Corr=(function(){
const CATS={T:['Verb / tense','#fde68a','#92400e'],Ag:['Agreement','#bfdbfe','#1e40af'],Sp:['Spelling / accent','#fed7aa','#9a3412'],Voc:['Vocabulary','#bbf7d0','#166534'],WO:['Word order / missing word','#e9d5ff','#6b21a8'],Pr:['Pronoun','#fbcfe8','#9d174d'],Fmt:['Letter / dialogue format','#e5e7eb','#374151']};
const esc=(s)=>String(s==null?'':s).replace(/[&<>"]/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const words=(t)=>{const out=[];const re=/\S+/g;let m;while((m=re.exec(t)))out.push({w:m[0],i:m.index});return out};
const RULES={
T:['Time word first: hier / l’année dernière → passé composé; quand j’étais petit → imparfait; demain → futur.','Verbs of movement (aller, venir, partir, arriver, rentrer, sortir, tomber, rester, naître) use être, and the participle agrees: je suis allé(e), elles sont parties.','All other verbs and all pronominal verbs: check. Pronominal verbs take être: je me suis levé(e).','Imparfait is for descriptions and habits (c’était, il y avait, je jouais). Passé composé is for a finished event (j’ai visité, nous avons gagné).','After il faut / je voudrais / pour / avant de the verb is an infinitive.'],
Ag:['The adjective agrees with the noun: feminine adds -e, plural adds -s (une grande école, des amis sympathiques).','Past participle with être agrees with the subject (elle est allée, nous sommes arrivés).','Tout, toute, tous, toutes agree with the noun: toute la journée, tous les élèves.','Possessives agree with the thing owned, not the owner: sa mère (his or her mother), son école.','Cher (masculine) / Chère (feminine) at the start of a letter.'],
Sp:['Check the accent: é, è, ê, à, ù, ç. École, élève, été, très, après, déjà, même.','Silent letters at the end: grand, petit, souvent, beaucoup, temps, quand.','Apostrophe before a vowel: j’ai, l’école, d’abord, qu’elle, n’est.','Similar words: a (has) / à (to); et (and) / est (is); ou (or) / où (where); son / sont.'],
Voc:['This word does not exist in French in this meaning: use the right one (heureux, content, réussir un examen, faire du sport).','False friend: assister à = to attend, not to assist; actuellement = at present, not actually.','Use the word from the mind map for this topic.'],
WO:['In French the adjective usually goes after the noun (une robe blanche), except small common ones before (un petit village, une belle maison).','A word is missing: every sentence needs a subject and a verb. Check the little words (de, à, le, la, des).','Negation goes round the verb: ne … pas, ne … jamais. In the passé composé: je n’ai pas mangé.','Adverbs like souvent / toujours / bien go after the verb (or between avoir and the participle).'],
Pr:['Choose the right pronoun: le / la / les (what), lui / leur (to whom), y (there), en (of it, some).','Pronoun goes before the verb (je les vois, je lui ai donné).','Je / tu / il / elle / nous / vous / ils / elles: check who is doing the action.'],
Fmt:['Format: date, salutation, opening, body, closing, subscription, name.','Letter to a friend: Cher … / Chère … , to the end Amicalement / Bises. Formal: Monsieur, … Veuillez agréer…','Dialogue: say Moi : and the other speaker : at the start of each line, and answer what was asked.']};
const SCAN=[
[/\bj[’']ai (allé|venu|parti|arrivé|entré|sorti|rentré|resté|tombé|né)(e|s|es)?(?![a-zà-ÿ])/gi,'T','Aller, venir, partir, arriver, entrer, sortir, rentrer, rester, tomber and naître take être in the passé composé: je suis allé(e).'],
[/\bje suis (mangé|joué|fait|vu|pris|visité|acheté|regardé|aimé|lu)(e|s|es)?(?![a-zà-ÿ])/gi,'T','These verbs take avoir in the passé composé: j’ai mangé, j’ai visité. Only the verbs of movement and the pronominal verbs take être.'],
[/\bje suis \d+ ans\b/gi,'T','In French you have your age: j’ai 15 ans (avoir), not je suis.'],
[/\b(ils|elles) (est|a|va|fait)\b/gi,'T','With ils / elles the verb is plural: ils sont, ils ont, ils vont, ils font.'],
[/\btout (la|une|cette|ma|ta|sa|notre|votre)\b/gi,'Ag','Tout agrees with the feminine noun: toute la journée, toute la famille.'],
[/\bcher (sœur|soeur|amie|maman|mère|cousine|tante|Priya|Maya)\b/gi,'Ag','Chère with a feminine person, Cher with a masculine one.'],
[/\bchère (frère|ami|papa|père|cousin|oncle)\b/gi,'Ag','Cher (no -e) with a masculine person.'],
[/\bbeaucoup (des|du|de la)\b/gi,'WO','After beaucoup (a quantity) we use de alone: beaucoup de livres, beaucoup de gens.'],
[/\bje (ai|avez|a)\b/gi,'Sp','J’ai: je + ai joins as j’ai (apostrophe). Je + a is never used.'],
[/\b(ecole|etre|eleve|eleves|francais|apres|deja|meme|mere|pere|frere|ete|tres|ecrire|etudes|premiere|ecoute)\b/gi,'Sp','Accent missing: école, être, élève, français, après, déjà, même, mère, père, frère, été, très, écrire, études, première.'],
[/\b(le|un|mon|ton|son) (école|université|amie|ville|maison|famille|journée|semaine)\b/gi,'Ag','This noun is feminine: la / une / ma / ta / sa école… (before a vowel: l’école, mon école is the only exception).'],
[/\bmes parent\b|\bles parent\b/gi,'Ag','Parents is plural: mes parents, les parents.']
];
function scan(text){
 const W=words(text),out=[];
 const idx=(c)=>{let k=0;for(let j=0;j<W.length;j++){if(W[j].i<=c)k=j;else break}return k};
 SCAN.forEach(([re,cat,note])=>{re.lastIndex=0;let m;while((m=re.exec(text))){const a=idx(m.index),b=idx(m.index+m[0].length-1);out.push({a,b,cat,note,help:'',fix:''});if(m[0].length===0)re.lastIndex++}});
 out.sort((x,y)=>x.a-y.a);const res=[];out.forEach((n)=>{if(!res.some((r)=>!(n.b<r.a||n.a>r.b)))res.push(n)});return res}
function render(el,item,o){
 o=o||{};const c=item.corr||{notes:[]},W=words(item.text),notes=(c.notes||[]).slice().sort((x,y)=>x.a-y.a);
 const at={};notes.forEach((n,k)=>{for(let j=n.a;j<=n.b;j++)at[j]=k});
 let h='<div class="cw"><div class="cl"><div class="ctext" id="ctext">';
 let k=0;
 W.forEach((w,j)=>{const n=at[j];const pre=j?item.text.slice(W[j-1].i+W[j-1].w.length,w.i):'';
  const sp=pre.indexOf('\n')>=0?'<br>'.repeat(Math.min(2,(pre.match(/\n/g)||[]).length)):' ';
  if(n!=null){const nt=notes[n],cc=CATS[nt.cat]||CATS.WO;
   if(j===nt.a)h+=sp+'<span class="mk" data-mk="'+n+'" style="background:'+cc[1]+';color:#111">';else h+=' ';
   h+=esc(w.w);
   if(j===nt.b)h+='<sup class="nb" data-nb="'+n+'" style="background:'+cc[2]+'">'+(n+1)+'</sup></span>';
  }else h+=sp+esc(w.w)});
 h+='</div></div><div class="cr" id="cnotes">';
 notes.forEach((nt,n)=>{const cc=CATS[nt.cat]||CATS.WO;const wrong=W.slice(nt.a,nt.b+1).map((x)=>x.w).join(' ');
  h+='<div class="note" id="note-'+n+'" style="border-left:5px solid '+cc[2]+'"><div class="nh"><b class="nn" style="background:'+cc[2]+'">'+(n+1)+'</b><span class="tg" style="background:'+cc[1]+';color:'+cc[2]+'">'+esc(cc[0])+'</span></div><p class="wr">“'+esc(wrong)+'”</p><p>'+esc(nt.note).replace(/\n/g,'<br>')+'</p>'+(nt.fix?'<p class="fx">Try: <b>'+esc(nt.fix)+'</b></p>':'')+(nt.help?'<div class="help"><b>Build it yourself</b><br>'+esc(nt.help).replace(/\n/g,'<br>')+'</div>':'')+'</div>'});
 if(!notes.length)h+='<div class="note"><p>No marked mistakes in this piece. Well done!</p></div>';
 h+='</div><svg class="arr" id="carr" aria-hidden="true"></svg></div>';
 // summary
 const cnt={};notes.forEach((n)=>{cnt[n.cat]=(cnt[n.cat]||0)+1});
 const top=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a]).slice(0,3);
 h+='<div class="cbox legend">'+Object.keys(CATS).map((k)=>'<span class="tg" style="background:'+CATS[k][1]+';color:'+CATS[k][2]+'">'+esc(CATS[k][0])+(cnt[k]?' · '+cnt[k]:'')+'</span>').join(' ')+'</div>';
 if(c.well)h+='<div class="cbox well"><h3>What you did well</h3><p>'+esc(c.well).replace(/\n/g,'<br>')+'</p></div>';
 if(top.length)h+='<div class="cbox habits"><h3>Fix these habits first</h3><ol>'+top.map((k)=>'<li><b>'+esc(CATS[k][0])+'</b> ('+cnt[k]+' mistake'+(cnt[k]>1?'s':'')+')<br><span class="muted">'+esc((RULES[k]||[''])[0])+'</span></li>').join('')+'</ol></div>';
 if(c.tense)h+='<div class="cbox tense"><h3>Tenses in your text</h3><p>'+esc(c.tense).replace(/\n/g,'<br>')+'</p></div>';
 if(c.ideas)h+='<div class="cbox ideas"><h3>Ideas you could add</h3><p>'+esc(c.ideas).replace(/\n/g,'<br>')+'</p></div>';
 if(c.comment)h+='<div class="cbox"><h3>Message from Haresh Sir</h3><p>'+esc(c.comment).replace(/\n/g,'<br>')+'</p></div>';
 el.innerHTML=h;
 const draw=()=>{const svg=$('#carr',el);if(!svg)return;svg.innerHTML='';const cw=el.querySelector('.cw');if(!cw||innerWidth<900){svg.style.display='none';return}svg.style.display='block';
  const R=cw.getBoundingClientRect();svg.setAttribute('width',R.width);svg.setAttribute('height',R.height);svg.style.top='0';svg.style.left='0';
  notes.forEach((nt,n)=>{const b=el.querySelector('[data-nb="'+n+'"]'),d=el.querySelector('#note-'+n);if(!b||!d)return;const A=b.getBoundingClientRect(),B=d.getBoundingClientRect();
   const x1=A.right-R.left,y1=A.top+A.height/2-R.top,x2=B.left-R.left,y2=B.top+22-R.top,mx=(x1+x2)/2;
   svg.innerHTML+='<path d="M'+x1+','+y1+' C'+mx+','+y1+' '+mx+','+y2+' '+x2+','+y2+'" fill="none" stroke="'+(CATS[nt.cat]||CATS.WO)[2]+'" stroke-width="1.5" opacity=".7"/>'})};
 function $(s,r){return (r||document).querySelector(s)}
 setTimeout(draw,60);addEventListener('resize',draw);
 el.addEventListener('click',(e)=>{const m=e.target.closest('[data-mk],[data-nb]');if(m){const n=m.dataset.mk||m.dataset.nb;const d=el.querySelector('#note-'+n);if(d){d.scrollIntoView({behavior:'smooth',block:'center'});d.classList.add('flash');setTimeout(()=>d.classList.remove('flash'),1400)}}});
}
const CSS='.cw{display:grid;gap:14px;grid-template-columns:1fr}@media(min-width:900px){.cw{grid-template-columns:1.1fr 1fr;gap:70px}}.cw{position:relative}.ctext{background:#fff;border:1px solid #dbe3f0;border-radius:14px;padding:16px;line-height:2.05;font:500 1.05rem/2.05 Georgia,serif;word-spacing:3px}.mk{padding:2px 3px;border-radius:5px;cursor:pointer}.nb{display:inline-block;min-width:18px;height:18px;border-radius:9px;color:#fff;font:700 .7rem/18px system-ui,sans-serif;text-align:center;margin-left:2px;vertical-align:super;cursor:pointer}.note{background:#fff;border:1px solid #dbe3f0;border-radius:12px;padding:10px 12px;margin-bottom:10px}.note.flash{box-shadow:0 0 0 3px #facc15}.nh{display:flex;align-items:center;gap:8px;margin-bottom:4px}.nn{color:#fff;border-radius:50%;width:22px;height:22px;text-align:center;font:700 .8rem/22px system-ui}.tg{display:inline-block;border-radius:999px;padding:2px 9px;font:700 .78rem system-ui;margin:2px}.wr{color:#b91c1c;text-decoration:line-through;margin:2px 0;font-family:Georgia,serif}.fx{margin:4px 0}.help{background:#fef9c3;border:1px dashed #ca8a04;border-radius:10px;padding:8px 10px;margin-top:6px}.cbox{background:#fff;border:1px solid #dbe3f0;border-radius:14px;padding:12px 14px;margin-top:14px}.cbox.well{background:#ecfdf5;border-color:#6ee7b7}.cbox.ideas{background:#eff6ff;border-color:#93c5fd}.cbox.habits{background:#fff7ed;border-color:#fdba74}.cbox.tense{background:#faf5ff;border-color:#d8b4fe}.arr{position:absolute;pointer-events:none;display:none;z-index:1}.cbox h3{margin:0 0 6px}';
return {CATS,RULES,words,scan,render,CSS,esc};
})();
