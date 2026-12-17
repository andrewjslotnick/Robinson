/* Robinson v4 interface, Stage 1: shell, Home, Harness (propose, approve, reject, retire), Activity, Check a source, Model calls.
   Stored text is only ever added as text nodes (h() uses createTextNode), never as markup. Depends on catalog.js (h, ico, sq, CAT, ICN). */
var root=document.getElementById('root');
var S={me:null,cid:null,view:'home',cat:0,inp:0,recs:[],log:[],calls:null,sb:window.innerWidth>=1180,menu:false,theme:null,busy:false,msg:'',res:null,src:null,form:{}};
try{S.theme=localStorage.getItem('rob_theme');}catch(e){}
if(!S.theme)S.theme=window.matchMedia&&window.matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light';
var TYPE_BY_PREFIX={purpose:'msg',look:'look',voice:'voice',competitors:'comp',diff:'diff',audience:'icp',off:'legal',messaging:'msg',proof:'proof',narrative:'desc'};
var today=function(){return new Date().toISOString().slice(0,10);};
var clientName=function(id){return String(id||'').replace(/[-_]/g,' ').replace(/\b\w/g,function(c){return c.toUpperCase();});};

/* ---------- api ---------- */
function api(path,body){return fetch('/api'+path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){
  if(r.status===401){S.me=null;render();throw new Error('signed out');}if(!r.ok)throw new Error(j.error||r.status);return j;});});}
var cp=function(p){return '/clients/'+S.cid+p;};
function loadAll(){return Promise.all([api(cp('/records')),api(cp('/log'))]).then(function(a){S.recs=a[0];S.log=a[1];render();});}
function fail(e){S.msg='Error: '+e.message;S.busy=false;render();}

/* ---------- derived state ---------- */
function recsFor(key){return S.recs.filter(function(r){return r.legacy&&r.legacy.key===key;}).sort(function(a,b){return String(a.tag).localeCompare(String(b.tag),undefined,{numeric:true});});}
function inputState(key){var rs=recsFor(key);if(rs.some(function(r){return r.status==='pending';}))return {k:'review',t:'Open for review'};
  if(rs.some(function(r){return r.status==='approved';}))return {k:'live',t:'Live'};return {k:'off',t:'Not started'};}
function catState(c){var live=0,rev=0;c.inputs.forEach(function(i){var s=inputState(i.key).k;if(s==='live')live++;if(s==='review')rev++;});
  return {live:live,rev:rev,n:c.inputs.length,k:rev?'review':live?'live':'off',t:live+' of '+c.inputs.length+' live'+(rev?', '+rev+' to review':'')};}
function unmapped(){return S.recs.filter(function(r){return r.status!=='rejected'&&!BYKEY[r.legacy&&r.legacy.key];});}
function statusEl(s){return h('span',{class:'status'},h('span',{class:'dot '+s.k}),s.t);}
function wordingOf(r){return String(r.wording||r.name||'').replace(/^Wording: /,'');}
function typeFor(key){var rs=recsFor(key),c={};rs.forEach(function(r){c[r.type]=(c[r.type]||0)+1;});var best=Object.keys(c).sort(function(a,b){return c[b]-c[a];})[0];return best||TYPE_BY_PREFIX[String(key).split('.')[0]]||'claim';}
function pick(ci,ii){S.view='harness';S.cat=ci;S.inp=ii;S.res=null;S.msg='';S.form={};render();}

/* ---------- integrity verdict (code check, then model check; the model advises only) ---------- */
function verdict(r){if(!r)return null;var t=r.status==='clear'?'Clear: no conflicts found.':r.status==='unchecked'?'Not checked: the model check failed, so this cannot be called clear.':'Flagged for your review';
  return h('div',{class:'ckbox'},h('div',{class:'ckh'},h('b',null,t)),
    (r.code||[]).map(function(f){return h('div',{class:'ckf'},h('div',{class:'ckh'},h('span',{class:'mono'},'Code check'),f.kind+' with '+f.tag),h('div',{class:'ckq'},'Stored: '+f.stored));}),
    r.model&&r.model.verdict!=='none'&&h('div',{class:'ckf'},h('div',{class:'ckh'},h('span',{class:'mono'},'Model check'),r.model.verdict+' with '+(r.model.against||[]).join(', ')+' ('+r.model.confidence+'). '+(r.model.reason||'')),r.model.quote_stored&&h('div',{class:'ckq'},'Stored: '+r.model.quote_stored)),
    r.modelError&&h('div',{class:'note'},r.modelError),h('div',{class:'note'},'The model advises only. You decide.'));}
function ackBox(label,go){var a=h('input',{class:'fld one',placeholder:'Why proceed anyway? At least 3 characters. Logged.'});
  return h('div',{class:'review-box'},h('div',{class:'lab'},'Acknowledge to continue'),a,h('div',{class:'row'},h('button',{class:'pill pri',type:'button',onclick:function(){if(a.value.trim().length<3){S.msg='Type a reason of at least 3 characters.';render();return;}go(a.value.trim());}},label)));}

/* ---------- lifecycle actions: all go through the integrity-check API ---------- */
function recAct(tag,verb,body,label){S.busy=true;S.msg='';return api(cp('/records/'+encodeURIComponent(tag)+'/'+verb),body||{}).then(function(j){S.busy=false;
  if(j.blocked){S.res={blocked:true,tag:tag,verb:verb,body:body||{},check:j.check,label:label};render();}else{S.res=null;S.msg=label+' done: '+tag+'.';return loadAll();}}).catch(fail);}
function propose(key,f,ack){S.busy=true;S.msg='';var b={type:typeFor(key),input:key,sourceDate:f.date,wording:f.text,name:f.name||'',acknowledge:ack};
  return api(cp('/records'),b).then(function(j){S.busy=false;if(j.blocked){S.res={blocked:true,propose:true,key:key,check:j.check};render();}
    else{S.res=null;S.form={};S.msg='Submitted as '+j.tag+', pending your approval.';return loadAll();}}).catch(fail);}

/* ---------- shell ---------- */
function topbar(){return h('div',{class:'top'},h('button',{class:'rb',type:'button','aria-label':'Menu',onclick:function(){S.sb=!S.sb;render();}},ico(ICN.menu,20,3)),h('span',{class:'sp'}),
  h('button',{class:'rb',type:'button',onclick:function(){S.menu=!S.menu;render();}},h('span',{class:'ini'},(S.me.email||'?').charAt(0).toUpperCase()),ico(ICN.down,14,4.5)));}
var NAV=[['home','Home',ICN.home],['harness','Brand Harness',ICN.harness],['activity','Activity',ICN.act],['source','Check a source',ICN.upl],['calls','Model calls',ICN.perf]];
function sidebar(){var items=NAV.map(function(n){return h('button',{class:'nav'+(S.view===n[0]?' on':''),type:'button',onclick:function(){S.view=n[0];S.res=null;S.msg='';if(window.innerWidth<1180)S.sb=false;if(n[0]==='calls')S.calls=null;render();}},ico(n[2],20,3),n[1]);});
  return [h('aside',{class:'side'+(S.sb?' open':''),'aria-label':'Main'},h('h1',null,'Robinson'),h('div',{class:'grp'},clientName(S.cid)),items),S.sb&&window.innerWidth<1180?h('div',{class:'scrim',onclick:function(){S.sb=false;render();}}):null];}
function menu(){var dk=S.theme==='dark';
  return h('div',{class:'menu panelc',role:'menu'},h('div',{class:'irow',style:'cursor:default'},h('span',{class:'ini big'},(S.me.email||'?').charAt(0).toUpperCase()),h('span',{class:'t'},h('b',null,S.me.email))),
    S.me.clients.length>1?S.me.clients.map(function(c){return h('button',{class:'irow'+(c===S.cid?' on':''),type:'button',onclick:function(){S.cid=c;S.menu=false;S.res=null;S.msg='';loadAll().catch(fail);}},h('span',{class:'t'},h('b',null,clientName(c))));}):null,
    h('button',{class:'irow',type:'button',role:'menuitem',onclick:function(){S.theme=dk?'light':'dark';try{localStorage.setItem('rob_theme',S.theme);}catch(e){}render();}},h('span',{class:'t'},h('b',null,dk?'Light mode':'Dark mode')),ico(dk?ICN.sun:ICN.moon,20,3)),
    h('a',{class:'irow',href:'/',role:'menuitem',style:'text-decoration:none;color:inherit'},h('span',{class:'t'},h('b',null,'Current UI'),h('span',{class:'note'},'The narrow interface, until v4 replaces it.'))),
    h('button',{class:'irow so',type:'button',role:'menuitem',onclick:function(){fetch('/auth/logout',{method:'POST'}).then(function(){S.me=null;S.menu=false;render();});}},h('span',{class:'t'},h('b',null,'Sign out')),ico(ICN.out,20,3)));}
function head(title,sub,acts){return h('div',{class:'head'},h('div',null,h('h1',{class:'title'},title),sub&&h('p',{class:'subtitle'},sub)),acts&&h('div',{class:'acts'},acts));}

/* ---------- Home ---------- */
function home(){var pend=S.recs.filter(function(r){return r.status==='pending';}),un=unmapped();
  var out=[head('Home',clientName(S.cid)+' brand harness')];
  out.push(h('h2',{class:'h2'},'Needs your attention'));
  if(!pend.length)out.push(h('div',{class:'card'},h('div',{class:'note'},'Nothing is waiting for review.')));
  else out.push(h('div',{class:'list panelc'},pend.map(function(r){var inp=BYKEY[r.legacy&&r.legacy.key];
    return h('button',{class:'irow',type:'button',disabled:!inp,onclick:function(){if(inp)pick(inp.cat,inp.idx);}},sq(inp?CAT[inp.cat].icon:ICN.act,inp?CAT[inp.cat].tone:'steel',36,10,22),
      h('span',{class:'t'},h('b',null,inp?inp.name:(r.legacy&&r.legacy.key)||r.tag),h('span',{class:'note',style:'display:block'},r.tag+' is open for review. '+wordingOf(r).slice(0,110))),h('span',{class:'chev'},ico(ICN.chev,14,4.5)));})));
  out.push(h('h2',{class:'h2'},'Brand Harness'));
  out.push(h('div',{class:'grid'},CAT.map(function(c,ci){var st=catState(c);
    return h('button',{class:'wid',type:'button',onclick:function(){pick(ci,0);}},sq(c.icon,c.tone,36,10,22),h('span',null,h('b',null,c.name),h('span',{class:'status'},h('span',{class:'dot '+st.k}),st.t)));})));
  if(un.length)out.push(h('div',{class:'note',style:'margin-top:12px'},un.length+' entries belong to offerings or have no input key. They are not shown here yet (Offerings arrive in a later stage).'));
  out.push(h('h2',{class:'h2'},'Recent changes'));
  out.push(logList(S.log.slice().sort(byAt).slice(0,8)));
  return out;}
function byAt(a,b){return String(b.at).localeCompare(String(a.at));}
function logList(rows){if(!rows.length)return h('div',{class:'card'},h('div',{class:'note'},'No activity yet.'));
  return h('div',{class:'list panelc'},h('div',{class:'log',style:'padding:6px 12px'},rows.map(function(d){var inp=BYKEY[d.key];
    return h('div',{class:'li'},h('span',{class:'mono',style:'flex:none;width:92px'},String(d.at||'').slice(0,10)),h('div',null,h('b',null,d.action+(d.tag?' '+d.tag:'')),h('div',{class:'note'},[inp?inp.name:d.key,d.by&&'by '+d.by,d.acknowledged&&'acknowledged: '+d.acknowledged].filter(Boolean).join(' · '))));})));}

/* ---------- Harness ---------- */
function harness(){var cat=CAT[S.cat],inp=cat.inputs[S.inp]||cat.inputs[0];
  var tiles=h('div',{class:'tiles panelc',role:'tablist','aria-label':'Harness sections'},CAT.map(function(c,ci){var st=catState(c);
    return h('button',{class:'tile'+(ci===S.cat?' on':''),type:'button',role:'tab','aria-selected':ci===S.cat?'true':'false',onclick:function(){pick(ci,0);}},sq(c.icon,c.tone,60,15,26),h('span',null,c.name),h('span',{class:'note'},st.t));}));
  var list=h('div',{class:'list panelc'},cat.inputs.map(function(i,ii){return h('button',{class:'irow'+(ii===S.inp?' on':''),type:'button',onclick:function(){S.inp=ii;S.res=null;S.msg='';S.form={};render();}},sq(cat.icon,cat.tone,36,10,22),h('span',{class:'t'},h('b',null,i.name),statusEl(inputState(i.key))),h('span',{class:'chev'},ico(ICN.chev,14,4.5)));}));
  return [head('Brand Harness',cat.name),tiles,h('div',{class:'cols'},list,detail(cat,inp))];}
function detail(cat,inp){var rs=recsFor(inp.key),live=rs.filter(function(r){return r.status==='approved'||r.status==='pending'||r.status==='draft';}),gone=rs.filter(function(r){return r.status==='retired'||r.status==='rejected';});
  return h('div',{class:'card'},h('div',{class:'dh'},h('h2',null,inp.name),statusEl(inputState(inp.key))),h('div',{class:'note'},inp.ask),h('div',{class:'mono'},inp.key),
    h('div',{class:'lab'},'Entries'),
    live.length?live.map(entryCard):h('div',{class:'note'},'No entries yet. Propose the first one below.'),
    S.res&&S.res.blocked&&!S.res.propose&&rs.some(function(r){return r.tag===S.res.tag;})?h('div',null,verdict(S.res.check),ackBox(S.res.label+' anyway',function(a){recAct(S.res.tag,S.res.verb,Object.assign({},S.res.body,{acknowledge:a}),S.res.label);})):null,
    proposeForm(inp),
    gone.length?h('details',null,h('summary',{class:'note'},gone.length+' retired or rejected'),gone.map(function(r){return h('div',{class:'irow',style:'cursor:default'},h('span',{class:'t'},h('b',null,r.tag+' '+r.status),h('span',{class:'note',style:'display:block'},wordingOf(r).slice(0,160))));})):null);}
function entryCard(r){var st=r.status,acts=[];
  if(st==='pending'){var rej=h('input',{class:'fld one fit',placeholder:'Reason (optional)'});
    acts.push(h('button',{class:'pill pri sm',type:'button',disabled:S.busy,onclick:function(){recAct(r.tag,'approve',{},'Approve');}},'Approve'),rej,h('button',{class:'pill sm',type:'button',disabled:S.busy,onclick:function(){recAct(r.tag,'reject',{reason:rej.value},'Reject');}},'Reject'));}
  if(st==='approved')acts.push(h('button',{class:'pill sm',type:'button',disabled:S.busy,onclick:function(){recAct(r.tag,'retire',{},'Retire');}},'Retire'));
  return h('div',{class:'ckbox'},h('div',{class:'row'},h('span',{class:'mono'},r.tag),statusEl({k:st==='approved'?'live':st==='pending'?'review':'off',t:st==='pending'?'Open for review':st==='approved'?'Live':st})),
    h('div',{style:'white-space:pre-wrap;margin:6px 0'},wordingOf(r)),
    h('div',{class:'note'},[r.sourceDate&&'Source date '+r.sourceDate,r.proposedBy&&'proposed by '+r.proposedBy,r.approvedBy&&'approved by '+r.approvedBy].filter(Boolean).join(' · ')),
    acts.length?h('div',{class:'row',style:'margin-top:8px'},acts):null);}
function proposeForm(inp){var f=S.form,text=h('textarea',{class:'fld',placeholder:'The entry as it should read once approved',rows:3,value:f.text||''}),date=h('input',{class:'fld one fit',type:'date',value:f.date||today()});
  text.addEventListener('input',function(){f.text=text.value;});date.addEventListener('input',function(){f.date=date.value;});
  function go(ack){f.text=text.value;f.date=date.value;if(!f.text.trim()||!f.date){S.msg='Wording and a source date are required.';render();return;}propose(inp.key,f,ack);}
  return h('div',{class:'blk'},h('div',{class:'lab'},'Propose an entry'),text,h('div',{class:'rowf'},h('span',{class:'note'},'Source date'),date,h('button',{class:'pill pri',type:'button',disabled:S.busy,onclick:function(){go();}},ico(ICN.plus,14,4),'Submit for approval')),
    S.res&&S.res.propose&&S.res.key===inp.key?h('div',null,verdict(S.res.check),S.res.blocked&&ackBox('Submit anyway',go)):null);}

/* ---------- Activity, Check a source, Model calls ---------- */
function activity(){return [head('Activity','Every proposal, approval, rejection and retirement'),logList(S.log.slice().sort(byAt).slice(0,200))];}
function source(){var n=h('input',{class:'fld one',placeholder:'File name'}),d=h('input',{class:'fld one fit',type:'date',value:today()}),w=h('textarea',{class:'fld',rows:10,placeholder:'Paste the source text. Paragraphs are checked against the harness.'});
  return [head('Check a source','Runs the integrity check on each paragraph. Nothing is stored as an entry.'),
    h('div',{class:'card'},h('div',{class:'lab'},'Name'),n,h('div',{class:'lab'},'Source date'),d,h('div',{class:'lab'},'Text'),w,
      h('div',{class:'row'},h('button',{class:'pill pri',type:'button',disabled:S.busy,onclick:function(){S.busy=true;api(cp('/sources'),{name:n.value,sourceDate:d.value,text:w.value}).then(function(j){S.busy=false;S.src=j;render();}).catch(fail);}},'Check source'))),
    S.src&&h('div',{class:'card',style:'margin-top:12px'},h('div',null,S.src.checked+' paragraphs checked, '+S.src.findings.length+' flagged.'+(S.src.truncated?' Only the first 25 were checked.':'')),S.src.findings.map(function(f){return h('div',null,h('div',{class:'note'},f.text),verdict(f.check));}))];}
function calls(){var box=h('div',{class:'card'},h('div',{class:'note'},'Loading.'));
  if(S.calls)fillCalls(box,S.calls);else api(cp('/model-calls')).then(function(c){S.calls=c;fillCalls(box,c);}).catch(function(e){box.textContent='Error: '+e.message;});
  return [head('Model calls','Input, output, model and prompt version of every integrity check'),box];}
function fillCalls(box,c){var rows=c.length?c.slice().reverse().slice(0,50).map(function(x){return h('div',{class:'ckbox'},h('div',{class:'row'},h('span',{class:'mono'},x.trigger||''),h('b',null,x.model||''),h('span',{class:'note'},[x.prompt_version,x.at,x.ms!=null&&x.ms+'ms'].filter(Boolean).join(' · '))),
    x.error&&h('div',{class:'err'},'Error: '+x.error),h('details',null,h('summary',{class:'note'},'Input and output'),h('pre',{class:'xpv'},x.input+'\n\n'+(x.output||''))));}):[h('div',{class:'note'},'No model calls yet.')];box.replaceChildren.apply(box,rows);}

/* ---------- sign-in and render ---------- */
function signIn(){var em=h('input',{class:'fld one',type:'email',placeholder:'you@company.com'}),done=h('div',{class:'note'});
  return h('main',{style:'max-width:460px;padding-top:80px'},h('h1',{class:'title'},'Robinson'),h('p',{class:'subtitle'},'Sign in with your email. If it is invited, a link will arrive.'),
    h('div',{class:'card',style:'margin-top:18px'},em,h('div',{class:'row'},h('button',{class:'pill pri',type:'button',onclick:function(){fetch('/auth/request',{method:'POST',body:JSON.stringify({email:em.value})}).then(function(){done.textContent='If that address is invited, a sign-in link is on its way.';});}},'Send link')),done));}
function showErr(m){var b=document.getElementById('err');if(!b){b=h('div',{id:'err',class:'banner',style:'position:fixed;left:12px;right:12px;bottom:12px;z-index:90'});document.body.appendChild(b);}b.textContent='Page error: '+m;}
function render(){try{document.documentElement.setAttribute('data-theme',S.theme);document.body.classList.toggle('sb',!!S.sb&&window.innerWidth>=1180);
  if(!S.me){root.replaceChildren(signIn());return;}
  var body=S.view==='home'?home():S.view==='harness'?harness():S.view==='activity'?activity():S.view==='source'?source():calls();
  root.replaceChildren.apply(root,[topbar()].concat(sidebar(),[h('main',null,S.msg&&h('div',{class:'banner'},S.msg),body)],S.menu?[menu()]:[]));}catch(e){showErr(e.message);}}
window.addEventListener('error',function(e){showErr(e.message);});window.addEventListener('unhandledrejection',function(e){showErr(String(e.reason&&e.reason.message||e.reason));});
window.addEventListener('resize',function(){var w=window.innerWidth>=1180;if(w!==!!S._wide){S._wide=w;render();}});
api('/me').then(function(m){S.me=m;S.cid=m.clients[0]||null;return S.cid?loadAll():render();}).catch(function(){render();});
