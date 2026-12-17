"""Shortlist of stored entries to show the model for one proposed entry.
Same-input entries are always included; the rest are ranked by weighted word overlap.
Usage: python3 code/shortlist.py   (prints shortlist recall on the test cases)"""
import json,re,math,collections,os
here=os.path.dirname(os.path.abspath(__file__))
rows=json.load(open(os.path.join(here,'../data/harness_records.json')))
cases=json.load(open(os.path.join(here,'../data/test_cases.json')))
ex=lambda k: bool(re.match(r'^(off|voice|look)\.',k or ''))
ck=[r for r in rows if r.get('status') in('approved','pending') and r.get('wording') and not ex((r.get('legacy') or {}).get('key'))]
STOP=set('that this with from have they their will your what when which into about also than then them been were more most each every does just only some such over under there these those other would could should while where being'.split())
def toks(s): return {w[:5] for w in re.findall(r"[a-z0-9$%]+",s.lower()) if len(w)>=4 and w not in STOP}
H=[dict(tag=r['tag'],input=(r.get('legacy') or {}).get('key'),name=r.get('name') or '',wording=re.sub(r'^Wording: ','',r['wording'])[:900],
        approvedAt=(r.get('approvedAt') or '')[:10],reviewDate=r.get('reviewDate') or '',status=r['status']) for r in ck]
T=[toks(h['wording']+' '+h['name']) for h in H]
df=collections.Counter(t for s in T for t in s); N=len(H)
def shortlist(text,key,top=8,cap=12):
    ct=toks(text); sc=sorted(((sum(math.log(1+N/df[t]) for t in ct&T[i])/math.sqrt(1+len(T[i]))+(0.25 if H[i]['input']==key else 0),i) for i in range(N)),reverse=True)
    out=[H[i] for s,i in sc[:top] if s>0]
    for s,i in sc:
        if H[i]['input']==key and H[i] not in out and len(out)<cap: out.append(H[i])
    return out
if __name__=='__main__':
    P=hit=0
    for c in cases:
        if c['label']!='conflict': continue
        P+=1; hit+=any(h['tag'] in c['against'] for h in shortlist(c['text'],c['key']))
    print('shortlist holds an expected entry for',hit,'of',P,'conflict cases')
