// Self-contained, offline HTML annotation form for one package (docs/HUMAN_VALIDATION_PROTOCOL.md).
// No server, no external resource (a Content-Security-Policy forbids any network request); answers are saved by the
// annotator as a local JSON file (download) and autosaved in the browser's localStorage. Every answer starts empty.
import { blankAnnotations, DECLARATION_KEYS, MODALITIES, QUESTIONS, type Package } from "./human-validation";

const DECLARATION_TEXT: Record<(typeof DECLARATION_KEYS)[number], string> = {
  not_author_of_set: "I did not write or co-write the extraction set (documents or expected lists).",
  worked_independently: "I worked alone and did not discuss items with the other annotator before submitting.",
  no_ai_assistance_for_labels: "No AI system (chat assistant, LLM, extractor) was used to decide, suggest or check any answer.",
  no_model_output_seen: "I have not seen any model extraction output or evaluation result for this set.",
  read_protocol: "I read the annotation guidelines (docs/HUMAN_VALIDATION_PROTOCOL.md, section 5) before starting.",
};

/** JSON safe to embed in a <script> element. */
const embed = (x: unknown) => JSON.stringify(x).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

export function packageToHtml(pkg: Package): string {
  const data = { pkg, blank: blankAnnotations(pkg), questions: QUESTIONS, modalities: MODALITIES, declaration: DECLARATION_TEXT };
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Human validation, extraction set, annotator ${pkg.annotator_id.replace(/[^A-Za-z0-9._-]/g, "")}</title>
<style>
body{font-family:system-ui,sans-serif;max-width:60rem;margin:1rem auto;padding:0 1rem;line-height:1.45;color:#111}
.item{border:1px solid #bbb;border-radius:6px;padding:.8rem;margin:1rem 0}
.item.done{border-color:#2a7a2a}
.doc{white-space:pre-wrap;background:#f4f4f4;padding:.5rem;border-radius:4px}
.req{font-weight:600;background:#eef3ff;padding:.4rem;border-radius:4px}
.q{margin:.5rem 0}.q label{margin-right:1rem;white-space:nowrap}
fieldset{border:0;padding:0;margin:0}
textarea{width:100%;min-height:2.5rem}
#bar{position:sticky;top:0;background:#fff;border-bottom:1px solid #ccc;padding:.5rem 0;z-index:1}
.err{color:#a00}
</style>
</head>
<body>
<div id="bar"><button id="save" type="button">Save answers to a JSON file</button>
<label>Resume from a saved file: <input id="load" type="file" accept="application/json,.json"></label>
<span id="progress"></span></div>
<h1>Human validation of the extraction set</h1>
<p>Annotator id: <b id="aid"></b>. Package <code id="pid"></code>, set hash <code id="sh"></code>.</p>
<p>Read the guidelines (docs/HUMAN_VALIDATION_PROTOCOL.md, section 5) first. Answer every question; choose "unsure" when you cannot decide,
and explain in the comment. Nothing is pre-filled. Do not use any AI tool. Your answers stay in this browser and in the file you save; nothing is sent anywhere.</p>
<h2>About you</h2>
<p><label>Qualification (role, years of protocol or requirements experience, relation to the project):<br><textarea id="qual"></textarea></label></p>
<div id="decl"></div>
<p><label>Minutes spent in total: <input id="minutes" type="number" min="1" step="1"></label></p>
<h2>Documents</h2>
<p>The 15 documents, for reference (each item below repeats the document it belongs to).</p>
<div id="docs"></div>
<h2>Section A: requirements and other sentences</h2>
<div id="secA"></div>
<h2>Section B: is anything missing?</h2>
<p>For each document, the full list of requirements in the set is shown. Write each requirement you find missing with the number of its sentence.</p>
<div id="secB"></div>
<p><button id="save2" type="button">Save answers to a JSON file</button> <span id="errors" class="err"></span></p>
<script type="application/json" id="data">${embed(data)}</script>
<script>
(function(){
"use strict";
var D=JSON.parse(document.getElementById("data").textContent);
var P=D.pkg, KEY="hv:"+P.package_id;
var A=JSON.parse(JSON.stringify(D.blank));
try{var s=localStorage.getItem(KEY); if(s){var o=JSON.parse(s); if(o&&o.package_id===P.package_id) A=o;}}catch(e){}
var byId={}; A.labels.forEach(function(l){byId[l.item_id]=l;});
var docs={}; P.documents.forEach(function(d){docs[d.id]=d;});
function el(t,attrs,text){var e=document.createElement(t); if(attrs) for(var k in attrs) e.setAttribute(k,attrs[k]); if(text!=null) e.textContent=text; return e;}
function persist(){ try{localStorage.setItem(KEY,JSON.stringify(A));}catch(e){} progress(); }
function answered(l,kind){ return D.questions[kind].every(function(q){return l[q.key]!=null&&l[q.key]!=="";}); }
var kinds={}; P.section_a.concat(P.section_b).forEach(function(i){kinds[i.item_id]=i.kind;});
function progress(){ var n=0,t=A.labels.length; A.labels.forEach(function(l){ var ok=answered(l,kinds[l.item_id]); if(ok)n++; var box=document.getElementById("it-"+l.item_id); if(box) box.className="item"+(ok?" done":""); });
  document.getElementById("progress").textContent=" "+n+" / "+t+" items answered"; }
document.getElementById("aid").textContent=P.annotator_id;
document.getElementById("pid").textContent=P.package_id;
document.getElementById("sh").textContent=P.set.hash;
var qual=document.getElementById("qual"); qual.value=A.annotator.qualification||""; qual.oninput=function(){A.annotator.qualification=qual.value; persist();};
var mins=document.getElementById("minutes"); mins.value=A.minutes_spent||""; mins.oninput=function(){A.minutes_spent=Number(mins.value)||0; persist();};
var decl=document.getElementById("decl");
Object.keys(D.declaration).forEach(function(k){ var lab=el("label"); var cb=el("input",{type:"checkbox"}); cb.checked=A.annotator.declaration[k]===true;
  cb.onchange=function(){A.annotator.declaration[k]=cb.checked; persist();}; lab.appendChild(cb); lab.appendChild(document.createTextNode(" "+D.declaration[k])); var p=el("p"); p.appendChild(lab); decl.appendChild(p); });
var dd=document.getElementById("docs");
P.documents.forEach(function(d){ var det=el("details"); det.appendChild(el("summary",null,d.id)); det.appendChild(el("div",{"class":"doc"},d.text)); dd.appendChild(det); });
function numbered(d){ var ol=el("ol",{"class":"doc"}); d.sentences.forEach(function(s){ol.appendChild(el("li",null,s));}); return ol; }
function radios(l,q,name,after){ var fs=el("fieldset",{"class":"q"}); fs.appendChild(el("div",null,q.prompt));
  q.options.forEach(function(o){ var lab=el("label"); var r=el("input",{type:"radio",name:name,value:o}); r.checked=l[q.key]===o;
    r.onchange=function(){ l[q.key]=o; if(after) after(); persist(); }; lab.appendChild(r); lab.appendChild(document.createTextNode(" "+o)); fs.appendChild(lab); });
  return fs; }
function comment(l,box){ var lab=el("label",null,"Comment (optional; required when you answer unsure or no):"); var ta=el("textarea"); ta.value=l.comment||""; ta.oninput=function(){l.comment=ta.value; persist();}; lab.appendChild(ta); box.appendChild(lab); }
var n=0;
P.section_a.forEach(function(i){ var l=byId[i.item_id]; var box=el("div",{"class":"item",id:"it-"+i.item_id}); n++;
  box.appendChild(el("h3",null,"A"+n+" ("+i.doc_id+")"));
  box.appendChild(el("div",null,"Document (sentences numbered):")); box.appendChild(numbered(docs[i.doc_id]));
  if(i.kind==="requirement"){
    box.appendChild(el("div",null,"Requirement in the set, cited source sentence "+i.source_sentence+":"));
    box.appendChild(el("div",{"class":"req"},i.requirement_text));
    var me=el("select"); [""].concat(D.modalities).forEach(function(m){ var o=el("option",{value:m},m||"(choose the modality the sentence supports)"); me.appendChild(o); });
    me.value=l.modality_expected||""; me.onchange=function(){ l.modality_expected=me.value||null; persist(); };
    var meWrap=el("div",{"class":"q"}); meWrap.appendChild(document.createTextNode("If incorrect, the modality should be: ")); meWrap.appendChild(me);
    function showMe(){ meWrap.style.display=l.modality==="incorrect"?"":"none"; if(l.modality!=="incorrect"){ l.modality_expected=null; me.value=""; } }
    D.questions.requirement.forEach(function(q){ box.appendChild(radios(l,q,i.item_id+"|"+q.key,q.key==="modality"?showMe:null)); if(q.key==="modality") box.appendChild(meWrap); });
    showMe();
  } else {
    box.appendChild(el("div",null,"Sentence "+i.source_sentence+":")); box.appendChild(el("div",{"class":"req"},i.sentence_text));
    D.questions.non_requirement_sentence.forEach(function(q){ box.appendChild(radios(l,q,i.item_id+"|"+q.key)); });
  }
  comment(l,box); document.getElementById("secA").appendChild(box); });
n=0;
P.section_b.forEach(function(i){ var l=byId[i.item_id]; var box=el("div",{"class":"item",id:"it-"+i.item_id}); n++;
  box.appendChild(el("h3",null,"B"+n+" ("+i.doc_id+")"));
  box.appendChild(numbered(docs[i.doc_id]));
  box.appendChild(el("div",null,"Requirements listed in the set for this document:"));
  var ul=el("ul"); i.listed_requirements.forEach(function(r){ ul.appendChild(el("li",null,"(sentence "+r.source_sentence+") "+r.text)); }); box.appendChild(ul);
  var list=el("div");
  function render(){ list.textContent=""; (l.missing_requirements||[]).forEach(function(m,j){ var row=el("div",{"class":"q"});
    var num=el("input",{type:"number",min:"1",max:String(docs[i.doc_id].sentences.length),value:m.source_sentence||"",style:"width:4rem","aria-label":"sentence number"});
    num.oninput=function(){ m.source_sentence=Number(num.value)||0; persist(); };
    var txt=el("input",{type:"text",style:"width:70%","aria-label":"missing requirement"}); txt.value=m.text||""; txt.oninput=function(){ m.text=txt.value; persist(); };
    var rm=el("button",{type:"button"},"remove"); rm.onclick=function(){ l.missing_requirements.splice(j,1); render(); persist(); };
    row.appendChild(document.createTextNode("sentence ")); row.appendChild(num); row.appendChild(document.createTextNode(" requirement ")); row.appendChild(txt); row.appendChild(rm); list.appendChild(row); });
    add.style.display=l.missing==="yes"?"":"none"; list.style.display=l.missing==="yes"?"":"none"; }
  var add=el("button",{type:"button"},"add a missing requirement"); add.onclick=function(){ l.missing_requirements.push({source_sentence:0,text:""}); render(); persist(); };
  D.questions.document.forEach(function(q){ box.appendChild(radios(l,q,i.item_id+"|"+q.key,function(){ if(l.missing!=="yes") l.missing_requirements=[]; render(); })); });
  box.appendChild(list); box.appendChild(add); render();
  comment(l,box); document.getElementById("secB").appendChild(box); });
function save(){ var now=new Date().toISOString(); if(!A.started_at) A.started_at=now; A.completed_at=now;
  var missing=A.labels.filter(function(l){return !answered(l,kinds[l.item_id]);}).length;
  document.getElementById("errors").textContent=missing?(missing+" item(s) not fully answered; the file is saved but will be refused by the validator until complete."):"";
  persist();
  var blob=new Blob([JSON.stringify(A,null,2)+"\\n"],{type:"application/json"});
  var a=el("a",{href:URL.createObjectURL(blob),download:"annotations-"+P.annotator_id+"-"+P.package_id+".json"}); document.body.appendChild(a); a.click(); a.remove(); }
document.getElementById("save").onclick=save; document.getElementById("save2").onclick=save;
document.getElementById("load").onchange=function(ev){ var f=ev.target.files[0]; if(!f) return; var r=new FileReader();
  r.onload=function(){ try{ var o=JSON.parse(r.result); if(o.package_id!==P.package_id){ alert("This file belongs to another package."); return; } localStorage.setItem(KEY,JSON.stringify(o)); location.reload(); }catch(e){ alert("Not a valid JSON file."); } };
  r.readAsText(f); };
if(!A.started_at){ A.started_at=new Date().toISOString(); persist(); } else progress();
})();
</script>
</body>
</html>
`;
}
