"""Snap network_def lines to OpenStreetMap tracks -> data/network.json"""
import json,math,heapq,sys,collections
sys.path.insert(0,sys.path[0] or '.')
from network_def import LINES
from names_mr import MR
D=sys.argv[1]; OUT=sys.argv[2]
K=math.cos(math.radians(19.3))*111.32
def P(la,lo): return ((lo-73.05)*K,(la-19.25)*110.65)
d2=lambda a,b: math.hypot(a[0]-b[0],a[1]-b[1])
ways=json.load(open(D+'/ways.json'))['elements']; sts=json.load(open(D+'/stations.json'))['elements']
METRO={'subway','light_rail'}
def cls(t):
    r=t['railway']; n=t.get('name','')
    if r in('construction','proposed'): r=t.get('construction') or t.get('proposed') or ('subway' if 'Line' in n else '')
    if 'high-speed' in n or 'Funicular' in n or r in('platform','station','train_station','funicular') : return None
    if r=='yes': r='subway'
    return 'metro' if r in METRO else 'mono' if r=='monorail' else 'sub' if r=='rail' else None
G={'metro':collections.defaultdict(list),'mono':collections.defaultdict(list),'sub':collections.defaultdict(list)}
for w in ways:
    c=cls(w['tags'])
    if not c: continue
    n=w['tags'].get('name','')
    pen=1.6 if ('Freight' in n or 'JNPT' in n) else 1.25 if w['tags'].get('usage')=='industrial' else 1
    g=[(p['lat'],p['lon']) for p in w['geometry']]
    for a,b in zip(g,g[1:]):
        L=d2(P(*a),P(*b)); G[c][a].append((b,L,L*pen)); G[c][b].append((a,L,L*pen))
# station lookup
idx=collections.defaultdict(list)
for e in sts:
    t=e['tags'];c=e.get('center',e)
    for k in {t['name'],t.get('name:en')}-{None}: idx[k].append((e,c['lat'],c['lon'],t))
def look(name,kind):
    c=idx.get(name)
    if not c: raise SystemExit('missing station '+name)
    def sc(x):
        t=x[3]; m=t.get('station') in('subway','light_rail','monorail')
        return ((m!=(kind!='sub')), 'name:mr' not in t)
    b=min(c,key=sc); return b[1],b[2]
def local(name,la,lo):
    best=None
    for k,v in idx.items():
        for e,a,o,t in v:
            if ('name:mr' in t or 'name:hi' in t):
                d=d2(P(a,o),P(la,lo))
                if d<.35 and (name.split()[0].lower() in k.lower() or d<.04) and (best is None or d<best[0]): best=(d,t)
    t=best[1] if best else {}
    return t.get('name:mr') or '',t.get('name:hi') or ''
def dijk(g,src,goal,limit):
    dist={};pq=[(c,n,None) for n,c in src.items()];heapq.heapify(pq);prev={};best=(1e9,None)
    while pq:
        c,n,p=heapq.heappop(pq)
        if n in dist: continue
        if c>best[0] or c>limit: break
        dist[n]=c;prev[n]=p
        h=d2(P(*n),goal)
        if h<.35 and c+h*2.5<best[0]: best=(c+h*2.5,n)
        for m,L,w in g[n]:
            if m not in dist: heapq.heappush(pq,(c+w,m,n))
    if best[1] is None: return None
    r=[];n=best[1]
    while n is not None: r.append(n);n=prev[n]
    return r[::-1]
def simplify(p,eps=.0035):
    if len(p)<3:return p
    a,b=p[0],p[-1];L=d2(a,b);m=0;k=0
    for i in range(1,len(p)-1):
        q=p[i]; e=abs((b[0]-a[0])*(a[1]-q[1])-(a[0]-q[0])*(b[1]-a[1]))/L if L>1e-9 else d2(a,q)
        if e>m:m,k=e,i
    if m<eps:return [a,b]
    return simplify(p[:k+1],eps)[:-1]+simplify(p[k:],eps)
def cat(pts):
    r=[]
    for i in range(len(pts)-1):
        p0=pts[max(0,i-1)];p1=pts[i];p2=pts[i+1];p3=pts[min(len(pts)-1,i+2)]
        for s in range(10):
            t=s/10; r.append(tuple(.5*(2*p1[k]+(p2[k]-p0[k])*t+(2*p0[k]-5*p1[k]+4*p2[k]-p3[k])*t*t+(3*p1[k]-p0[k]-3*p2[k]+p3[k])*t**3) for k in(0,1)))
    return r+[pts[-1]]
out=[];report=[]
NOGRAPH={'M8','M13','M14','M12A'}
for L in LINES:
    kind=L['kind']; g=G[kind if kind!='mono' else 'mono']
    toks=[]
    for t in L['st'].split('|'):
        il=t.startswith('~'); t=t.lstrip('~'); pos=None
        if '@' in t: t,c=t.split('@'); pos=tuple(map(float,c.split(',')))
        disp=t.split('=')[0]; o=t.split('=')[-1] or disp
        if pos is None and not il: pos=look(o,kind)
        toks.append([disp,pos])
    anchors=[(i,t[1]) for i,t in enumerate(toks) if t[1]]
    path=[];at={};end=None;gaps=[]
    for (i,a),(j,b) in zip(anchors,anchors[1:]):
        pa,pb=P(*a),P(*b);straight=d2(pa,pb);leg=None
        if L['id'] not in NOGRAPH:
            opts=[]
            src={n:d2(P(*n),pa)*2.5 for n in g if d2(P(*n),pa)<.35}
            if end is not None and end in g:
                r=dijk(g,{end:0},pb,straight*1.5+.8)
                if r: leg=r
            if leg is None and src: leg=dijk(g,src,pb,straight*1.5+1.5)
        if leg and len(leg)>1:
            pts=[P(*n) for n in leg]; end=leg[-1]
        else:
            gaps.append('%s>%s %.1fkm'%(toks[i][0],toks[j][0],straight)); end=None
            pts=None
        if i==0 and pts: path=[pts[0]]
        elif i==0: path=[pa]
        at.setdefault(i,len(path)-1)
        tail=path[-1][1] if path[-1][0]=='gap' else path[-1]
        if pts: path+=pts if d2(pts[0],tail)>1e-6 else pts[1:]
        else: path.append(('gap',pb))
        at[j]=len(path)-1
    # smooth gap runs with a spline through anchors
    q=[];remap={};k=0
    flat=[p[1] if p[0]=='gap' else p for p in path]
    while k<len(path):
        if k+1<len(path) and path[k+1][0]=='gap':
            e=k+1
            while e+1<len(path) and path[e+1][0]=='gap': e+=1
            s=cat(flat[k:e+1])
            for z in range(k,e+1): remap[z]=len(q)+(z-k)*10
            q+=s[:-1] ; k=e
            if k==len(path)-1: q.append(s[-1]);remap[k]=len(q)-1;break
        else: remap[k]=len(q);q.append(flat[k]);k+=1
    # cumulative + simplify per leg, keeping station vertices
    keys=sorted((remap[v],i) for i,v in at.items()); pts=[];sidx={}
    for (u,i),(v,j) in zip(keys,keys[1:]):
        s=simplify(q[u:v+1]) if v>u else [q[u]]
        if not pts: pts=[s[0]]
        sidx.setdefault(i,len(pts)-1); pts+=s[1:]; sidx[j]=len(pts)-1
    cum=[0]
    for a,b in zip(pts,pts[1:]): cum.append(cum[-1]+d2(a,b))
    dist=[None]*len(toks)
    for i,v in sidx.items(): dist[i]=cum[v]
    i=0
    while i<len(dist):
        if dist[i] is None:
            j=i
            while dist[j] is None:j+=1
            for z in range(i,j): dist[z]=dist[i-1]+(dist[j]-dist[i-1])*(z-i+1)/(j-i+1)
            i=j
        i+=1
    def xy(d):
        for m in range(len(cum)-1):
            if cum[m+1]>=d-1e-9:
                f=(d-cum[m])/((cum[m+1]-cum[m]) or 1);return [pts[m][k]+(pts[m+1][k]-pts[m][k])*f for k in(0,1)]
        return pts[-1]
    S=[]
    for (n,pos),dd in zip(toks,dist):
        x,y=xy(dd); la,lo=pos or (y/110.65+19.25,x/K+73.05); mr,hi=local(n,la,lo); mr=MR.get(n) or mr
        S.append([n,mr,hi,round(dd,4),round(x,4),round(y,4)])
    names=[t[0] for t in toks]
    sec=[[names.index(a),len(names)-1-names[::-1].index(b),s,yr] for a,b,s,yr in L['sec']]
    fl=[];px=py=0
    for x,y in pts:
        X,Y=round(x*1000),round(y*1000);fl+=[X-px,Y-py];px,py=X,Y
    o={k:L[k] for k in('id','name','kind','color','lane','note')};o.update(tag=L.get('tag',''),group=L.get('group',L['id']),ug=L.get('ug',0),st=S,sec=sec,path=fl)
    out.append(o)
    off=max((d2(P(*t[1]),(s[4],s[5])),t[0]) for t,s in zip(toks,S) if t[1])
    hop=max((b-a)/(max(.05,d2((S[i][4],S[i][5]),(S[i+1][4],S[i+1][5])))) for i,(a,b) in enumerate(zip(dist,dist[1:])))
    mono=all(b>a for a,b in zip(dist,dist[1:]))
    print('%-4s %3d st %6.1f km pts %4d maxoff %.2f@%s detour %.2f %s'%(L['id'],len(S),cum[-1],len(pts),off[0],off[1],hop,'' if mono else 'NONMONO'),'GAPS '+'; '.join(gaps) if gaps else '', 'no-mr:%d'%sum(1 for s in S if not s[1]))
json.dump(out,open(OUT,'w'),ensure_ascii=False,separators=(',',':'))
