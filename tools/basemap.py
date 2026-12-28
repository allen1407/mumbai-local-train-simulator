"""Coastline, water, forest, highways, relief -> data/base.json + data/dem.png"""
import json,math,sys
import numpy as np
from PIL import Image
from shapely.geometry import LineString,Polygon,box,Point,MultiPolygon
from shapely.ops import linemerge,polygonize,unary_union
S=sys.argv[1];OUT=sys.argv[2]
K=math.cos(math.radians(19.3))*111.32
P=lambda p:((p['lon']-73.05)*K,(p['lat']-19.25)*110.65)
W,E=(72.62-73.05)*K,(73.58-73.05)*K; B,T=(18.70-19.25)*110.65,(20.05-19.25)*110.65
bb=box(W,B,E,T)
def J(f):
    t=open(S+'/osm/'+f).read()
    try: return json.loads(t)['elements']
    except json.JSONDecodeError:   # truncated download: keep the complete elements only
        r=json.loads(t[:t.rindex('\n},\n{')]+'\n}]}')['elements'];print(f,'truncated, kept',len(r));return r
coast=[LineString([P(p) for p in w['geometry']]) for w in {e['id']:e for f in('coast.json','coast2.json') for e in J(f)}.values() if len(w['geometry'])>1]
m=linemerge(coast); parts=[c.intersection(bb) for c in (m.geoms if hasattr(m,'geoms') else [m])]
segs=unary_union([p for p in parts if not p.is_empty]+[bb.boundary])
polys=list(polygonize(segs))
# land lies left of an OSM coastline: vote with offset points
from shapely.strtree import STRtree
tree=STRtree(polys);vote=[0]*len(polys)
for c in coast:
    q=list(c.coords)
    for a,b in list(zip(q,q[1:]))[::3]:
        L=math.dist(a,b)
        if L<.01: continue
        mx,my=(a[0]+b[0])/2,(a[1]+b[1])/2;nx,ny=-(b[1]-a[1])/L,(b[0]-a[0])/L
        for s in(1,-1):
            pt=Point(mx+nx*s*.004,my+ny*s*.004)
            for i in tree.query(pt):
                if polys[i].contains(pt): vote[i]+=s*L
land=unary_union([p for p,v in zip(polys,vote) if v>0])
def ring(g): return [P(p) for p in g]
wat=[];park=[]
for e in J('water1.json')+J('water2.json')+J('park.json'):
    t=e.get('tags',{})
    if e['type']=='way':
        r=ring(e['geometry'])
        if len(r)>3 and r[0]==r[-1]: g=Polygon(r)
        else: continue
    else:
        ls=[LineString(ring(x['geometry'])) for x in e['members'] if x.get('role')!='inner' and len(x.get('geometry',[]))>1]
        if not ls: continue
        mm=linemerge(ls); ps=list(polygonize(mm)); 
        if not ps: continue
        inn=[LineString(ring(x['geometry'])) for x in e['members'] if x.get('role')=='inner' and len(x.get('geometry',[]))>1]
        g=unary_union(ps)
        if inn: g=g.difference(unary_union(list(polygonize(linemerge(inn) if len(inn)>1 else inn[0]))or [Polygon()]))
    g=g.buffer(0)
    if t.get('boundary') in ('national_park','protected_area'): park.append(g)
    elif g.area>.05: wat.append(g)
water=unary_union(wat).intersection(bb)
land=land.difference(water).buffer(0).simplify(.018)
land=[p for p in (land.geoms if hasattr(land,'geoms') else [land]) if p.area>.03]
def enc(c):
    r=[];px=py=0
    for x,y in c:
        X,Y=round(x*1000),round(y*1000);r+=[X-px,Y-py];px,py=X,Y
    return r
L=[[enc(p.exterior.coords)]+[enc(i.coords) for i in p.interiors if Polygon(i).area>.03] for p in land]
pk=unary_union(park).simplify(.04) if park else Polygon()
PK=[enc(p.exterior.coords) for p in (pk.geoms if hasattr(pk,'geoms') else [pk]) if not p.is_empty]
rd=linemerge([LineString(ring(w['geometry'])) for w in {e['id']:e for f in('roads.json','roads2.json') for e in J(f)}.values()])
R=[]
for g in rd.geoms:
    g=g.simplify(.015)
    if g.length>1.2: R.append(enc(g.coords))
# relief
x0,y0=718,453; mos=np.zeros((6*256,4*256))
for x in range(4):
    for y in range(6):
        a=np.asarray(Image.open(f'{S}/dem/{x0+x}_{y0+y}.png').convert('RGB')).astype(float)
        mos[y*256:y*256+256,x*256:x*256+256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
NX,NY=512,768; hh=np.zeros((NY,NX))
ys=np.linspace(T,B,NY);xs=np.linspace(W,E,NX)
lon=xs/K+73.05;lat=ys/110.65+19.25
px=(lon+180)/360*1024;py=(1-np.arcsinh(np.tan(np.radians(lat)))/math.pi)/2*1024
u=np.clip((px-x0)*256-.5,0,mos.shape[1]-1.001);v=np.clip((py-y0)*256-.5,0,mos.shape[0]-1.001)
U,V=np.meshgrid(u,v);i=U.astype(int);j=V.astype(int);f=U-i;g=V-j
hh=(mos[j,i]*(1-f)+mos[j,i+1]*f)*(1-g)+(mos[j+1,i]*(1-f)+mos[j+1,i+1]*f)*g
hh=np.clip(hh,0,1400)
Image.fromarray((np.sqrt(hh/1400)*255).round().astype('uint8')).save(OUT+'/dem.png',optimize=True)
json.dump(dict(box=[W,B,E,T],land=L,park=PK,roads=R),open(OUT+'/base.json','w'),separators=(',',':'))
print('polys',len(L),'park',len(PK),'roads',len(R),'max h',hh.max(),'land km2',sum(p.area for p in land))
# contact sheet
from PIL import ImageDraw
im=Image.new('RGB',(700,1035),(30,60,90));d=ImageDraw.Draw(im);sx=lambda x,y:((x-W)/(E-W)*700,(T-y)/(T-B)*1035)
for p in land:
    d.polygon([sx(*c) for c in p.exterior.coords],fill=(200,195,180))
    for q in p.interiors:d.polygon([sx(*c) for c in q.coords],fill=(30,60,90))
for l in json.load(open(OUT+'/network.json')):
    x=y=0;a=[]
    for k in range(0,len(l['path']),2): x+=l['path'][k];y+=l['path'][k+1];a.append(sx(x/1000,y/1000))
    d.line(a,fill=l['color'],width=2)
im.save(S+'/check.png')
