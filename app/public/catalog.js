/* Extracted from ui_reference/robinson_v4_index.html (v4 catalog, icons and DOM helpers). Do not edit by hand. */
var APPROVER="Andrew";
var ICN={
 out:'<path d="M22 8H10V48H22"/><path d="M24 28H50M40 17L51 28L40 39"/>',
 home:'<path d="M8 26L28 8L48 26V48H8Z"/>',
 cal:'<rect x="8" y="12" width="40" height="36" rx="6"/><path d="M8 24H48M18 6V16M38 6V16"/>',
 harness:'<rect x="8" y="8" width="17" height="17" rx="3"/><rect x="31" y="8" width="17" height="17" rx="3"/><rect x="8" y="31" width="17" height="17" rx="3"/><rect x="31" y="31" width="17" height="17" rx="3"/>',
 pm:'<path d="M8 8H28L48 28L28 48L8 28Z"/><circle cx="19" cy="19" r="3"/>',
 social:'<circle cx="14" cy="28" r="6"/><circle cx="42" cy="14" r="6"/><circle cx="42" cy="42" r="6"/><path d="M19 25L37 17M19 31L37 39"/>',
 comp:'<path d="M12 8V50M12 10H42L35 20L42 30H12"/>',
 perf:'<path d="M10 46V30M24 46V18M38 46V26M50 46V8"/>',
 rx:'<circle cx="28" cy="28" r="21"/><path d="M28 17V39M17 28H39"/>',
 act:'<circle cx="28" cy="28" r="21"/><path d="M28 15V28L37 34"/>',
 menu:'<path d="M10 16H46M10 28H46M10 40H46"/>',
 moon:'<path d="M42 32A16 16 0 1 1 24 14A13 13 0 0 0 42 32Z"/>',
 sun:'<circle cx="28" cy="28" r="9"/><path d="M28 6V12M28 44V50M6 28H12M44 28H50M12 12L16 16M40 40L44 44M12 44L16 40M40 16L44 12"/>',
 chev:'<path d="M20 10L38 28L20 46"/>',
 down:'<path d="M12 20L28 36L44 20"/>',
 plus:'<path d="M28 10V46M10 28H46"/>',
 pen:'<path d="M10 42L12 32L36 8L44 16L20 40Z"/><path d="M30 14L38 22"/>',
 upl:'<path d="M28 38V10M16 22L28 10L40 22"/><path d="M10 40V46H46V40"/>'
};
function ico(p,s,sw){return h('span',{class:'ic',html:'<svg width="'+s+'" height="'+s+'" viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="'+(sw||2.6)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>'});}
function sq(p,tone,size,r,isz){var e=h('span',{class:'sq tone-'+tone,style:'width:'+size+'px;height:'+size+'px;border-radius:'+r+'px'},ico(p,isz,2.6));return e;}
function h(tag,props){
 var e=document.createElement(tag),i,k,v;
 if(props){for(k in props){v=props[k];if(v==null||v===false)continue;
  if(k==='class')e.className=v;else if(k==='style')e.style.cssText=v;else if(k==='html')e.innerHTML=v;
  else if(k.indexOf('on')===0)e.addEventListener(k.slice(2),v);
  else if(k==='value'||k==='checked'||k==='disabled'||k==='placeholder'||k==='type'||k==='rows')e[k]=v;
  else e.setAttribute(k,v===true?'':v);}}
 for(i=2;i<arguments.length;i++)add(e,arguments[i]);
 return e;}
function add(e,c){if(c==null||c===false)return;if(Array.isArray(c)){c.forEach(function(x){add(e,x)});}else if(c.nodeType)e.appendChild(c);else e.appendChild(document.createTextNode(String(c)));}

/* ---------- catalog: from the harness intake spec ---------- */
var P_MISSION='Write the mission in one or two sentences.';
function L(key,name,ask,hint,noun,mode){return {key:key,name:name,ask:ask,hint:hint,kind:'list',noun:noun,mode:mode||'another'};}
function T(key,name,ask,hint){return {key:key,name:name,ask:ask,hint:hint,kind:'text'};}
function SC(k,o){return {k:k,single:true,groups:[{g:'',o:o}]};}
var APPLIES=[{g:'Customer-facing',o:['One-pager','Product brief','Solution brief','Slide deck']},{g:'Sales enablement',o:['FAQ','Objection handler','Battlecard']},{g:'Marketing content',o:['Social post','Digital ad','Offer page']}];
var CFLDS=[{k:'Wording',ph:'The exact approved text. Use {month and year} where the date belongs.'},{k:'Placement',ph:'Such as footer of the last page'},{k:'Applies to',groups:APPLIES}];
function CP(key,name,ask,noun){return Object.assign(L(key,name,ask,'One entry per version. The name is a short label. The description has one line per field, Wording, Placement, then Applies to, using output types from the list. Counsel supplies the wording.',noun,'new'),{nph:'Short name, such as Standard',fields:CFLDS});}
var CAT=[
 {id:'purpose',name:'Brand Purpose',tone:'slate',icon:'<circle cx="28" cy="28" r="22"/><circle cx="28" cy="28" r="12"/><circle cx="28" cy="28" r="2.5" fill="currentColor"/>',inputs:[
  T('purpose.mission','Mission','Why does the company exist, and why does it matter?',P_MISSION),
  Object.assign(T('purpose.vision','Vision','What future is the company working toward?','Write the vision in one or two sentences.'),{ex:{lead:'A strong vision names the future in plain words, in one line, and describes the world the company wants rather than the company. Habitat for Humanity\'s vision is',quote:'A world where everyone has a decent place to live.'}}),
  L('purpose.values','Values','What does the company stand for?','Description. What this value means in practice.','value')]},
 {id:'look',name:'Look',tone:'steel',icon:'<rect x="6" y="6" width="22" height="22"/><rect x="28" y="28" width="22" height="22"/><circle cx="39" cy="17" r="10"/>',inputs:[
  L('look.colors','Colors','Which colors, and what is each for?','The hex value and what the color is for.','color','new'),
  L('look.fonts','Fonts','Which typefaces, used where?','Where it is used, weights and the fallback.','font','new'),
  L('look.logo','Logo','Which master file, and what can never change?','Which ground it sits on, clear space, minimum size and what never changes.','logo','new'),
  Object.assign(L('look.templates','Templates','Which approved templates are used to create content?','One entry per template. The name is the template. The description has one line per field, written as Format, Content it is for, What stays fixed, What can change, then Notes. Format is Social, Presentation, One-pager, Document, Email, Video or Other.','template','new'),{nph:'Template name, such as One-pager',fields:[{k:'Format',single:true,groups:[{g:'',o:['Social','Presentation','One-pager','Document','Email','Video','Other']}]},{k:'Content it is for',ph:'What this template is used to make'},{k:'What stays fixed',ph:'Layout, logo position, fonts and colors that never change'},{k:'What can change',ph:'Copy, images and sections that can change'},{k:'Notes',ph:'Anything else that helps use it'}]}),
  L('look.graphics','Graphics','Which patterns, textures, illustrations and chart styles are on brand?','What it is, where it is used, with an example, and what is banned.','graphic','new'),
  L('look.icons','Icons','What icon style is on brand?','Line or filled, stroke weight and corner style.','icon','new'),
  L('look.imagery','Imagery','What imagery is on brand?','What is allowed, with an example, and what is banned.','image','new'),
  L('look.shapes','Shapes','Corner radii, borders, gradients and margins.','The radius, border or margin, and where it applies.','shape','new')]},
 {id:'voice',name:'Voice',tone:'ink',icon:'<path d="M10 24V32M19 16V40M28 8V48M37 18V38M46 24V32"/>',inputs:[
  T('voice.summary','Voice summary','Who is talking, to whom, how does it sound and what does it never do?','One paragraph of 40 to 80 words that names who is talking, to whom, how it sounds and the one thing it never does.'),
  Object.assign(L('voice.principles','Principles','How does the brand sound?','One entry per principle, three to five in all. The name is a short label. The description has one line per field, written as Rule, Boundary, Reason, Before, After, then Notes. The boundary reads X but not Y. Before and after come from the client copy.','principle'),{nph:'Short name, such as Crisp',fields:[{k:'Rule',ph:'One line, such as say it once, in as few words as it takes'},{k:'Boundary',ph:'X but not Y, such as crisp but not curt'},{k:'Reason',ph:'Why it matters to this brand and its buyer'},{k:'Before',ph:'A line of copy that breaks the principle'},{k:'After',ph:'The same idea on voice, from the client copy'},{k:'Notes',ph:'Anything else the writer needs'}]}),
  Object.assign(L('voice.tone','Tone by context','Where does the tone sit in each place the brand writes?','One entry per place, such as Decks or LinkedIn. The name is the place. The description has one line per field, written as Rules that apply here, Formal to casual, Serious to funny, Respectful to irreverent, then Matter-of-fact to enthusiastic. The voice stays the same and the tone changes by place.','context','new'),{nph:'Where it appears, such as Decks',fields:[{k:'Rules that apply here',ph:'Rules that hold only in this place'},SC('Formal to casual',['Formal','Leaning formal','Even','Leaning casual','Casual']),SC('Serious to funny',['Serious','Leaning serious','Even','Leaning funny','Funny']),SC('Respectful to irreverent',['Respectful','Leaning respectful','Even','Leaning irreverent','Irreverent']),SC('Matter-of-fact to enthusiastic',['Matter-of-fact','Leaning matter-of-fact','Even','Leaning enthusiastic','Enthusiastic'])]}),
  Object.assign(L('voice.words','Words','Which words and constructions are banned or preferred, and what is written in their place?','One entry per word or construction. The name is the word, term or construction. The description has one line per field, written as Type, Write instead, Replaces, Reason, then Notes. Type is Banned word, Preferred term or Construction to avoid. Write instead is the replacement for a banned word or the rewrite of a construction. Replaces is the word a preferred term takes the place of. Product names are not entered here.','word or construction','new'),{nph:'The word, term or construction',fields:[{k:'Type',single:true,groups:[{g:'',o:['Banned word','Preferred term','Construction to avoid']}]},{k:'Write instead',ph:'What to write in place of a banned word, or the rewrite of a construction'},{k:'Replaces',ph:'For a preferred term, the word it takes the place of'},{k:'Reason',ph:'One line on why'},{k:'Notes',ph:'Anything else'}]}),
  Object.assign(L('voice.mechanics','Mechanics','Spelling, punctuation limits and how headlines are built.','One entry per topic, such as Spelling, Case, Headline construction, Headline length, Numbers, Sources, Dates, Punctuation and Formatting. The name is the topic. The description has one line per field, written as Rule, Number or limit, then Notes. Give a number wherever one exists.','rule','new'),{nph:'The topic, such as Headline length',fields:[{k:'Rule',ph:'State it plainly'},{k:'Number or limit',ph:'A number wherever one exists, such as 100 characters with spaces'},{k:'Notes',ph:'Anything else'}]}),
  Object.assign(L('voice.hashtags','Hashtags','Which hashtags may a post use, and which are barred?','One entry per hashtag. The name is the hashtag, with the #. The description has one line per field, written as Type, Used on, then Notes. Type is Brand, Campaign, Topic or Banned.','hashtag','new'),{nph:'The hashtag, such as #GrainHouse',fields:[{k:'Type',single:true,groups:[{g:'',o:['Brand','Campaign','Topic','Banned']}]},{k:'Used on',ph:'The channel or campaign, such as LinkedIn posts'},{k:'Notes',ph:'Anything else'}]}),
  Object.assign(L('voice.samples','Writing samples','Which approved pieces of copy show the voice?','Three to five approved pieces, each from a different place. At least one runs a full paragraph or longer. The name is the place. The description has one line per field, written as Sample, then Why it is on voice. The sample is the copy word for word.','sample','new'),{guide:'Three to five approved pieces of your published copy, each from a different place, and at least one a full paragraph or longer. Take them from outside the harness, such as a live web page, a sent email or a published deck. They show the AI how you sound. Samples teach style, but the AI copies facts too, so choose pieces without numbers, customer names, or product claims.',nph:'Where it appears, such as Deck headline',fields:[{k:'Sample',ph:'The approved copy, word for word'},{k:'Why it is on voice',ph:'One line on why it is on voice'}]})]},
 {id:'narrative',name:'Corporate narrative',tone:'slate',icon:'<path d="M8 14H48M8 24H40M8 34H48M8 44H32"/>',inputs:[
  T('narrative.problem','The problem','What real-world problem makes a buyer look for a company like this?','State it in the buyer\'s words, in terms that hold for every ideal customer, and what it costs them.'),
  T('narrative.positioning','Positioning','Which ideal customer is it for, what does it do, and why this company?','One or two sentences, approved word for word.'),
  L('narrative.descriptions','Descriptions','Tagline, short description, long description and boilerplate, with how and where each is used.','The wording, then where it is used and where it is never used. Boilerplate is the standard paragraph at the foot of press releases, proposals and one-pagers.','description'),
  Object.assign(L('narrative.terms','Category terms','Which terms name the category, for every offering?','One entry per term. The name is the term. The description has one line per field, written as Intent, Used on, then Notes. A term that belongs to one offering goes on that offering. Do not record volume or rank.','term','new'),{nph:'The term, such as AI brand harness',fields:[{k:'Intent',single:true,groups:[{g:'',o:['Learn','Compare','Buy']}]},{k:'Used on',ph:'The page or output type that targets it'},{k:'Notes',ph:'Anything else'}]}),
  L('narrative.diff','Company-wide differentiators','Which claims could a rival not make, across every offering?','One entry per claim that holds for the whole company: the claim, its proof, and the competitor it is set against. A claim that belongs to one offering goes on that offering.','differentiator'),
  L('proof.numbers','Company-wide numbers','Which company-wide numbers may a piece print?','What it measures, the period, the named source, a link and the date checked. A number that belongs to one offering goes on that offering.','number'),
  L('proof.refs','Company-wide customer references','Which customers may be named across the company, for what, and where?','What they may be named for, where, and that written permission is on file. A customer tied to one offering goes on that offering.','reference'),
  T('narrative.how','How it works','What is the story behind the approach?','Two or three sentences.'),
  L('narrative.cta','Calls to action','What do we ask the reader to do, and how do they reach us?','One entry per ask. The name is the ask in a few words. The description is the exact wording, where it is used, and how the reader reaches us.','call to action'),
  T('narrative.contact','Contact','Name or team, email, phone and web address to print.','A live, monitored address.')]},
 {id:'audience',name:'Audience',tone:'steel',icon:'<circle cx="20" cy="18" r="8"/><circle cx="40" cy="22" r="6"/><path d="M6 46C6 36 13 32 20 32C27 32 34 36 34 46M37 34C44 34 50 38 50 46"/>',inputs:[
  Object.assign(L('audience.icp','Ideal customer','Which companies are a fit, for each of 1 to 3 ideal customers?','One entry per ideal customer. The name is a short segment label. The description has one line per field, written as Company type and industry, Size, Stage or funding, Situation, Marketing team and budget, Does not fit, then Notes. Leave a field out when the sources are silent.','ideal customer'),{nph:'Short segment label',fields:[{k:'Company type and industry',ph:'What kind of company, in what industry'},{k:'Size',ph:'Employees and revenue'},{k:'Stage or funding',ph:'Such as Series A to D, or PE-backed'},{k:'Situation',ph:'What makes them a fit, such as a marketing team with a budget and no senior owner of the plan'},{k:'Marketing team and budget',ph:'Team size, whether there is a CMO, and the budget range'},{k:'Does not fit',ph:'Who is out, and why'},{k:'Notes',ph:'Anything else that helps tell a fit'}]}),
  Object.assign(L('audience.roles','Buying roles','Who signs, influences and uses it, for each ideal customer?','Titles and what each role decides.','ideal customer'),{byIcp:true}),
  Object.assign(L('audience.process','Decision process','How does each ideal customer buy, step by step?','Steps, who can veto, who owns budget, the timeline, where deals stall, and limits on budget, headcount, stack or compliance.','ideal customer'),{byIcp:true}),
  Object.assign(L('audience.cares','Priorities','What does each ideal customer prioritize and fear when choosing a vendor?','Three priorities or fears in their words, each with where it was heard.','ideal customer'),{byIcp:true}),
  Object.assign(L('audience.mind','Relationship and state of mind','Where does the brand stand with each ideal customer, and how do they feel when they read?','Whether the brand speaks as a peer, advisor or supplier, then the reader\'s state of mind in their words, each with where it was heard.','ideal customer'),{byIcp:true}),
  Object.assign(L('audience.channels','Information sources','Where does each ideal customer look when choosing a vendor, and whom do they trust?','Sites, peers, analysts, communities and AI tools, each with where it was heard.','ideal customer'),{byIcp:true}),
  Object.assign(L('audience.decisions','Past decisions','What did buyers at each ideal customer choose or reject recently, and why?','The vendor chosen and why, the vendor rejected and why, in the buyer\'s words, with the source such as an interview or a win/loss note.','ideal customer'),{byIcp:true}),
  Object.assign(L('audience.questions','Buyer questions','Which questions do buyers ask before they choose, and what is the approved answer to each?','One entry per question. The first box holds the question in the buyer\'s words. The second holds the approved answer, which an offer page can use as written.','question'),{nph:'The question, in the buyer\'s words',dph:'The approved answer, in a few self-contained sentences.',labs:['Question','Approved answer']})]},
 {id:'offer',name:'Offer',tone:'steel',icon:'<path d="M28 6L48 16V40L28 50L8 40V16Z M8 16L28 26L48 16 M28 26V50"/>',inputs:[
  L('offer.description','Description','What is each offer?','A one-sentence definition and a paragraph, with usage notes.','offer'),
  Object.assign(L('offer.category','Category','What category do buyers put each offer in?','The label buyers use for this type of offer, and where it was heard.','offer'),{nph:'Offer name'}),
  Object.assign(L('offer.questions','Search','What questions do buyers ask about each offer?','One question per line, in the buyer\'s words. Add as many as buyers ask.','offer'),{byOffer:true}),
  Object.assign(L('offer.problem','The problem it solves','Which problem does each offer answer, and which ideal customers feel it?','One entry per offer. The description has one line per field, written as Problem, Felt by, What it costs them, What triggers the search, then Notes. The problem is in the buyer\'s words. Felt by names ideal customers from Who it was built for, separated by semicolons.','offer'),{byOffer:true,plain:true,fields:[{k:'Problem',ph:'The problem in the buyer\'s words'},{k:'Felt by',icp:true},{k:'What it costs them',ph:'The cost in time, money or risk, with a number where the sources give one'},{k:'What triggers the search',ph:'The event that makes a buyer start looking'},{k:'Notes',ph:'Anything else'}]}),
  L('offer.features','Features and functions','What is it, what is included, what is not?','Each feature with what it is, what is included, what is not, integrations and limits.','offer'),
  L('offer.delivery','How it\'s delivered','What are the steps from first contact to result?','Each step with who does it, the deliverable and the timing.','offer'),
  Object.assign(L('offer.builtfor','Who it was built for','Which ideal customers is each offer built for?','One entry per offer. The description lists the names from Ideal customer, one per line, and nothing else.','offer'),{byOffer:true,pick:true})]},
 {id:'messaging',name:'Offer messaging',tone:'ink',icon:'<path d="M8 10H48V36H24L14 46V36H8Z"/>',inputs:[
  L('messaging.offer','Product and offer messaging','What does each offer do for the buyer?','The value statement, up to 3 key messages, the proof behind each and the ideal customer each speaks to.','offer')]},
 {id:'competitors',name:'Competitors',tone:'ink',icon:'<circle cx="21" cy="28" r="15"/><circle cx="35" cy="28" r="15"/>',inputs:[
  L('competitors.set','Comparison set','Who is the buyer comparing us with, including doing nothing or hiring in-house?','Why each is compared.','alternative')]},
 {id:'diff',name:'Differentiators',tone:'slate',icon:'<path d="M28 6L50 28L28 50L6 28Z"/><path d="M28 18L38 28L28 38L18 28Z"/>',inputs:[
  L('diff.set','What a rival could not say','Which claims could a rival not make?','The claim with a fact, name or number, its proof and the competitor it is set against.','differentiator')]},
 {id:'off',name:'Compliance',tone:'steel',icon:'<circle cx="28" cy="28" r="21"/><path d="M13 43L43 13"/>',inputs:[
  CP('off.copyright','Copyright line','What copyright line must a customer-facing output carry?','copyright line'),
  CP('off.tm','Trademark notice','Which trademark notices must appear, and on what?','trademark notice'),
  CP('off.disclaimer','General disclaimer','What general disclaimer must appear?','disclaimer'),
  CP('off.forward','Forward-looking statement','What forward-looking statement must appear on outputs that project results or plans?','forward-looking statement'),
  CP('off.results','Results disclaimer','What results disclaimer must accompany a performance claim?','results disclaimer'),
  CP('off.internal','Internal-only notice','What notice must an internal output carry?','internal-only notice'),
  CP('off.privacy','Privacy and terms links','Which privacy and terms links must appear, and where?','link'),
  L('off.never','Not to say','Which claims, comparisons, moves and offers are barred?','Each with the reason.','limit')]}
];
var LABS={
'purpose.values':['Value','What it means in practice','The value, in a word or short phrase','What this value means in practice, in one or two sentences.'],
'look.colors':['Color name','Hex value and use','Color name, such as Forest','The hex value, then what the color is for.'],
'look.fonts':['Typeface','Use, weights and fallback','Typeface name','Where it is used, which weights, and the fallback.'],
'look.logo':['Logo name','Ground, clear space, minimum size and what never changes','Logo name, such as Logo 1','Which ground it sits on, clear space, minimum size and what never changes.'],
'look.templates':['Template name','Content it is for, what stays fixed and what can change','Template name, such as One-pager','The content it is for, what stays fixed and what can change.'],
'look.graphics':['Graphic','Where it is used, an example and what is banned','Graphic name, such as Wheat pattern','Where it is used, an example, and what is banned.'],
'look.icons':['Icon style','Line or filled, stroke weight and corner style','Icon style name','Line or filled, stroke weight and corner style.'],
'look.imagery':['Imagery type','What is allowed, an example and what is banned','Imagery type, such as Product photos','What is allowed, an example, and what is banned.'],
'look.shapes':['Shape','Radius, border or margin, and where it applies','Shape name, such as Card corners','The radius, border or margin, and where it applies.'],
'narrative.descriptions':['Description type','Approved wording, where it is used and where it is never used','Tagline, Short description, Long description or Boilerplate','The approved wording, then where it is used and where it is never used.'],
'offer.description':['Offer name','Definition in one sentence, then a paragraph with usage notes','Offer name, as buyers see it','A one-sentence definition, then a paragraph with usage notes.'],
'offer.category':['Offer name','Category buyers use for it, and where it was heard','Offer name, as written in Description','The label buyers use for this type of offer, and where it was heard.'],
'offer.features':['Offer name','Each feature, what is included and not, integrations and limits','Offer name, as written in Description','Each feature with what it is, what is included, what is not, integrations and limits.'],
'offer.delivery':['Offer name','Each step, who does it, the deliverable and the timing','Offer name, as written in Description','Each step with who does it, the deliverable and the timing.'],
'messaging.offer':['Offer name','Value statement, up to 3 key messages, the proof behind each and the ideal customer each speaks to','Offer name, as written in Description','The value statement, up to 3 key messages, the proof behind each and the ideal customer each speaks to.'],
'proof.numbers':['Figure','What it measures, the period, the named source, a link and the date checked','The figure as printed, such as 36% faster','What it measures, the period, the named source, a link and the date checked.'],
'proof.refs':['Customer','What they may be named for, where, and that written permission is on file','Customer name','What they may be named for, where, and that written permission is on file.'],
'competitors.set':['Alternative','Why the buyer compares it','Competitor, Do nothing or Hire in-house','Why the buyer compares it.'],
'diff.set':['Claim','Proof, and the competitor it is set against','The claim a rival could not make','The claim with a fact, name or number, its proof and the competitor it is set against.'],
'off.never':['Barred item','Reason','The claim, comparison, move or offer that is barred','The reason it is barred.'],
'voice.principles':['Principle'],'voice.hashtags':['Hashtag'],'voice.tone':['Place'],'voice.words':['Word or construction'],'voice.mechanics':['Topic'],'voice.samples':['Place'],'audience.icp':['Segment name'],
'off.copyright':['Version name'],'off.tm':['Version name'],'off.disclaimer':['Version name'],'off.forward':['Version name'],'off.results':['Version name'],'off.internal':['Version name'],'off.privacy':['Version name'],
'audience.roles':['Ideal customer','Buying roles and what each decides'],
'audience.process':['Ideal customer','Steps, who can veto, who owns budget, the timeline, where deals stall, and limits'],
'audience.cares':['Ideal customer','Priorities and fears, in their words, each with where it was heard'],
'audience.mind':['Ideal customer','Whether the brand speaks as peer, advisor or supplier, and the reader\'s state of mind in their words'],
'audience.channels':['Ideal customer','Where they look and whom they trust, each with where it was heard'],
'audience.decisions':['Ideal customer','Vendor chosen and why, vendor rejected and why, in the buyer\'s words, with the source'],
'offer.questions':['Offer','The questions buyers ask, one per line'],
'offer.problem':['Offer'],
'offer.builtfor':['Offer','Ideal customers it is built for']};
CAT.forEach(function(c){c.inputs.forEach(function(i){var L2=LABS[i.key];if(!L2||i.labs)return;i.labs=[L2[0],L2[1]||''];if(L2[2]&&!i.nph)i.nph=L2[2];if(L2[3]&&!i.dph&&!i.fields)i.dph=L2[3];});});
var CAT_ORDER=['purpose','look','voice','audience','competitors','proof','narrative','offer','messaging','diff','off'],INP_ORDER={offer:['offer.description','offer.category','offer.builtfor','offer.problem','offer.questions','offer.features','offer.delivery'],look:['look.colors','look.fonts','look.logo','look.templates','look.graphics','look.icons','look.imagery','look.shapes'],off:['off.never']};
function ordIx(o,k){var n=o.indexOf(k);return n<0?999:n;}
CAT.sort(function(a,b){return ordIx(CAT_ORDER,a.id)-ordIx(CAT_ORDER,b.id);});
CAT.forEach(function(c){var o=INP_ORDER[c.id];if(o)c.inputs.sort(function(a,b){return ordIx(o,a.key)-ordIx(o,b.key);});});
var BYKEY={};CAT.forEach(function(c,ci){c.inputs.forEach(function(i,ii){i.cat=ci;i.idx=ii;BYKEY[i.key]=i;});});
var OUTPUTS=[{name:'Offer page',note:'Drafts only from Live entries. An entry that is open for review does not count until it is approved, and an entry past its review date does not count until it is confirmed.',needs:['offer.description','offer.category','offer.questions','offer.problem','offer.builtfor','offer.features','offer.delivery','proof.numbers','audience.questions']}];
var TOTAL=Object.keys(BYKEY).length;
/* ---------- offerings (v3): each offering is its own section, with its own inputs, status and review dates ---------- */
