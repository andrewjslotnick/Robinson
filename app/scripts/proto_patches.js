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
    to: "var d0=S.drafts[dk(inp.key)];delete S.drafts[dk(inp.key)];S.read={};if(S.held[inp.key])S.store.del('clients/'+S.cid+'/held',inp.key).catch(fail);save(inp.key,e).then(function(ok){if(ok===false){S.drafts[dk(inp.key)]=d0;render();return;}return logIt(inp.key,'proposed',e.live?e.live.value:null,v);});}" }
];
