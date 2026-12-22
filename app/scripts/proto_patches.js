'use strict';
// Fixes to the prototype's inline records module, applied when public/proto.html is generated and mirrored in logic/records.js.
// The prototype source (ui_reference/robinson_v4_index.html) is left as it was exported. Each patch must match exactly once, or the build stops.
// Prototype owner: the same three edits belong in the prototype's records module (entryFor and reconcileEntry).
module.exports = [
  { name: 'a stale empty holder no longer hides items saved after it',
    from: "var holder = recs.filter(function (r) { return r.legacy.holder; })[0];",
    to: "var holder = recs.every(function (r) { return r.legacy.holder; }) ? recs[0] : null; // a stale empty holder must not hide real items saved after it" },
  { name: 'emptying an entry again reuses its holder instead of adding another',
    from: "if (f.legacy.holder) return null;",
    to: "if (f.legacy.holder) { for (i = 0; i < holders.length; i++) { e = holders[i]; if (!taken[e.tag]) return e; } return null; }" },
  { name: 'a reused holder is not written twice',
    from: "if (!hadReal) holders.forEach(function (h) { final.push(h); });",
    to: "if (!hadReal) holders.forEach(function (h) { if (!taken[h.tag]) final.push(h); });" },
  // Screen code, not the records module: these two do not exist in logic/records.js.
  { name: 'a save that fails reports it', screen: true,
    from: "return S.store.set('clients/'+S.cid+'/entries',key,entry).catch(fail);}",
    to: "return S.store.set('clients/'+S.cid+'/entries',key,entry).then(function(){return true;},function(e){fail(e);return false;});}" },
  { name: 'Cancel on a held entry keeps what was typed, and does not log a proposal that never happened', screen: true,
    from: "delete S.drafts[dk(inp.key)];S.read={};if(S.held[inp.key])S.store.del('clients/'+S.cid+'/held',inp.key).catch(fail);save(inp.key,e).then(function(){return logIt(inp.key,'proposed',e.live?e.live.value:null,v);});}",
    to: "var d0=S.drafts[dk(inp.key)];delete S.drafts[dk(inp.key)];S.read={};if(S.held[inp.key])S.store.del('clients/'+S.cid+'/held',inp.key).catch(fail);save(inp.key,e).then(function(ok){if(ok===false){S.drafts[dk(inp.key)]=d0;render();return;}return logIt(inp.key,'proposed',e.live?e.live.value:null,v);});}" },
  { name: "Ask Robinson says a proposal was sent only after the save went through", screen: true,
    from: "p.state='sent';render();save(p.key,cp).then(function(){return logIt(p.key,'proposed',cur?cur.value:null,p.value,'Robinson');}).catch(fail);}",
    to: "if(p.busy)return;p.busy=true;save(p.key,cp).then(function(ok){p.busy=false;if(ok===false){render();return;}p.state='sent';render();return logIt(p.key,'proposed',cur?cur.value:null,p.value,'Robinson');}).catch(function(e){p.busy=false;fail(e);});}" },
  { name: "a stretch of only Period, Named source, Link or Date checked lines is not a copy of the claim (the same edit is in logic/check.js)", screen: true,
    from: "if (sim >= ASK && sameNums) cands.push({ kind: 'same', level: sim >= STRONG ? 'strong' : 'ask', d: d, s: s, sim: sim, typos: typosAgainst(d.w, s.w) });",
    to: "// A stretch made only of bookkeeping lines (Period, Named source, Link, Date checked) that matches a stored one word for word is not a copy of the claim:\n        // two figures from one report share them. The same line with a different number still reaches the next branch.\n        if (sim >= ASK && sameNums) { if (!sentences(d.text).every(function (x) { return /^(?:period|named source|link|date checked)\\s*:/i.test(x.text); })) cands.push({ kind: 'same', level: sim >= STRONG ? 'strong' : 'ask', d: d, s: s, sim: sim, typos: typosAgainst(d.w, s.w) }); }" },
  { name: "Ask Robinson lets the person choose harness only or harness and outside", screen: true,
    from: "pillBtn('Harness only',{pri:true,on:function(){}}),pillBtn('Harness and outside',{dis:true})",
    to: "pillBtn('Harness only',{pri:S.ask.mode!=='outside',on:function(){S.ask.mode='harness';render();}}),pillBtn('Harness and outside',{pri:S.ask.mode==='outside',on:function(){S.ask.mode='outside';render();}})" },
  { name: "Ask Robinson uses the server when it is there", screen: true,
    from: "if(!S.sample){A.msgs.push({role:'a',text:'Calls to Claude are not available in this view. Open the published link.'});render();askScroll();return;}",
    to: "if(!S.sample&&!window.robinsonAsk){A.msgs.push({role:'a',text:'Calls to Claude are not available in this view. Open the published link.'});render();askScroll();return;}" },
  { name: "Ask Robinson sends the question to the server, which builds the context from approved records only", screen: true,
    from: "S.sample(prompt,{modelTier:'default'}).then(function(res){var raw=String(res&&res.text||''),js=parseJson(raw),m={role:'a',text:''};",
    to: "(window.robinsonAsk?window.robinsonAsk(S.cid,text,A.msgs.slice(-9,-1),CAT,A.mode):S.sample(prompt,{modelTier:'default'})).then(function(res){var raw=String(res&&res.text||''),js=parseJson(raw),m={role:'a',text:''};" },
  { name: "Ask Robinson keeps the answer's sources and rule results", screen: true,
    from: "if(js&&typeof js.answer==='string'){m.text=askClean(js.answer);var p=js.proposal;",
    to: "if(js&&typeof js.answer==='string'){m.text=askClean(js.answer);m.meta=js.meta||null;var p=js.proposal;" },
  { name: "Ask Robinson shows what an answer was drawn from and checked against", screen: true,
    from: "function askMsg(m){var kids=[h('div',{class:'askb '+(m.role==='u'?'u':'a')},m.text)];",
    to: "function askMeta(x){var kids=[],r=x.rules||{rows:[],judged:[]},rows=r.rows||[],bad=rows.filter(function(q){return q.status==='fail';}),ok=rows.filter(function(q){return q.status==='pass';}),notes=rows.filter(function(q){return q.status==='note';});\n if(x.unparsed){kids.push(h('div',{class:'note'},'The answer did not come back in the expected format, so its sources and rules could not be checked.'));return h('div',{class:'ckbox'},kids);}\n kids.push(h('div',{class:'note'},x.sources&&x.sources.length?'Answered from: '+x.sources.map(function(s){return s.label;}).join('; ')+'.':(x.basis==='not_in_harness'?'The approved harness does not cover this.':'No approved entry was cited.')));\n if(x.outside&&x.outside.length){kids.push(h('div',{class:'note',style:'font-weight:700'},'Outside thinking, not from your harness (general knowledge, no web search, nothing here is current):'));\n  x.outside.forEach(function(o){kids.push(h('div',{class:'note'},'- '+(o.kind==='practice'?'Common practice: ':'')+o.text));});}\n if(x.basis==='outside_only')kids.push(h('div',{class:'note'},'No approved entry backs this answer. It is outside thinking only.'));\n if(x.basis==='harness_and_inference')kids.push(h('div',{class:'note'},'Part of this answer is inferred from entries, not written in them.'));\n if(x.unverified&&x.unverified.length)kids.push(h('div',{class:'note',style:'color:var(--primary)'},'Cited but not in your approved entries: '+x.unverified.join('; ')+'.'));\n if(x.harness&&x.harness.partial)kids.push(h('div',{class:'note'},'Partial harness: '+x.harness.omitted+' approved input(s) were left out because of size.'));\n if(rows.length){kids.push(h('div',{class:'note'},'Checked by code against your approved entries: '+ok.length+' passed'+(bad.length?', '+bad.length+' failed':'')+'.'));\n  bad.forEach(function(q){kids.push(h('div',{class:'note',style:'color:var(--primary)'},q.rule+': '+q.detail));});\n  notes.forEach(function(q){kids.push(h('div',{class:'note'},q.detail));});}\n if((r.judged||[]).length)kids.push(h('div',{class:'note'},'Judged by the model, not verified: '+r.judged.map(function(q){return q.rule.split(':')[0]+' '+q.status.replace('_',' ')+(q.note?' ('+q.note+')':'');}).join('; ')+'.'));\n return h('div',{class:'ckbox'},kids);}\nfunction askMsg(m){var kids=[h('div',{class:'askb '+(m.role==='u'?'u':'a')},m.text)];if(m.meta)kids.push(askMeta(m.meta));" }
];
