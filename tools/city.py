"""Buildings, roads, trees, satellite ground and shoreline -> data/city.bin, city.json, sat_core.jpg, sat_wide.jpg, core.png
usage: city.py <raw folder> data      raw folder holds v/ (OpenFreeMap z14), mh/ (Mapterhorn z12), sat12/ and sat14/ (EOX s2cloudless)"""
import json,math,sys,glob,gzip,time,os
import numpy as np
from PIL import Image,ImageDraw
from scipy import ndimage as nd
import mapbox_vector_tile as mvt, shapely
from shapely.geometry import LineString,Polygon
from shapely.ops import unary_union
Image.MAX_IMAGE_PIXELS=None
S,OUT=sys.argv[1:3]; T0=time.time(); say=lambda *a:print(f'{time.time()-T0:5.0f}s',*a,flush=True)
K=math.cos(math.radians(19.3))*111.32
base=json.load(open(OUT+'/base.json')); W,B,E,T=base['box']
CW,CB,CE,CT=-30.,-42.,14.,22.                       # core box, km
rng=np.random.default_rng(7)
def merc(x,y,z):
    lon=x/K+73.05;lat=np.radians(y/110.65+19.25);n=2**z
    return (lon+180)/360*n,(1-np.arcsinh(np.tan(lat))/math.pi)/2*n
def mosaic(d,ext):
    fs={tuple(map(int,os.path.basename(f)[:-len(ext)].split('_'))):f for f in glob.glob(f'{S}/{d}/*{ext}')}
    x0=min(k[0] for k in fs);y0=min(k[1] for k in fs);nx=max(k[0] for k in fs)-x0+1;ny=max(k[1] for k in fs)-y0+1
    q=np.asarray(Image.open(next(iter(fs.values()))).convert('RGB')).shape[0]; m=np.zeros((ny*q,nx*q,3),'uint8')
    for (x,y),f in fs.items(): m[(y-y0)*q:(y-y0+1)*q,(x-x0)*q:(x-x0+1)*q]=np.asarray(Image.open(f).convert('RGB'))
    return m,x0,y0,q
def resample(m,x0,y0,q,z,box,nx,ny):
    w,b,e,t=box; u,_=merc(w+(np.arange(nx)+.5)/nx*(e-w),0,z); _,v=merc(0,t-(np.arange(ny)+.5)/ny*(t-b),z)
    U=np.broadcast_to((u-x0)*q-.5,(ny,nx));V=np.broadcast_to(((v-y0)*q-.5)[:,None],(ny,nx))
    f=m if m.ndim==3 else m[...,None]
    r=np.stack([nd.map_coordinates(f[...,c],[V,U],order=1,mode='nearest',output='float32') for c in range(f.shape[2])],-1)
    return r if m.ndim==3 else r[...,0]
def grade(a):                                       # lift the dark mosaic to a sunlit look
    a=np.clip(a/255,0,1); a=a**.72; l=a.mean(-1,keepdims=True); a=l+(a-l)*1.22; a=(a-.13)*1.22; a*=np.array([1.02,1.,.97]); return (np.clip(a,0,1)*255).astype('uint8')
# ---- satellite
nxw=2048;nyw=round(nxw*(T-B)/(E-W)); g=grade(resample(*mosaic('sat12','.jpg'),12,(W,B,E,T),nxw,nyw)); Image.fromarray(g).save(OUT+'/sat_wide.jpg',quality=80)
nxc=4096;nyc=round(nxc*(CT-CB)/(CE-CW)); sat=grade(resample(*mosaic('sat14','.jpg'),14,(CW,CB,CE,CT),nxc,nyc)); Image.fromarray(sat).save(OUT+'/sat_core.jpg',quality=74)
say('satellite',g.shape,sat.shape)
f=sat.astype('float32'); green=nd.uniform_filter((f[...,1]-(f[...,0]*.62+f[...,2]*.38)),3); lum=nd.uniform_filter(f.mean(-1),3)
# ---- heights from surface elevation minus its local floor
m,x0,y0,q=mosaic('mh','.webp'); h=m[...,0]*256.+m[...,1]+m[...,2]/256.-32768; NX,NY=1408,2048
dsm=resample(h.astype('float32'),x0,y0,q,12,(CW,CB,CE,CT),NX,NY); flo=nd.uniform_filter(nd.minimum_filter(dsm,11),9); up=np.clip(dsm-flo,0,120); rough=nd.maximum_filter(dsm,25)-nd.minimum_filter(dsm,25)
say('height above floor pct',np.percentile(up[up>0],[25,50,75,90,97,99.5]).round(1))
px=lambda a,x,y:a[np.clip(((CT-y)/(CT-CB)*a.shape[0]).astype(int),0,a.shape[0]-1),np.clip(((x-CW)/(CE-CW)*a.shape[1]).astype(int),0,a.shape[1]-1)]
incore=lambda x,y:(x>CW)&(x<CE)&(y>CB)&(y<CT)
# ---- rail corridors to keep clear
clear=[];near=[];tracks=[]
for l in json.load(open(OUT+'/network.json')):
    p=np.cumsum(np.array(l['path']).reshape(-1,2),0)/1000; ln=LineString(p); near.append(ln.simplify(.05))
    secs=[(l['st'][a][3],l['st'][b][3]) for a,b,s,*_ in l['sec'] if s!='plan']
    if not secs: continue
    o=(l.get('lane')or 0)*.036; sub=l['kind']=='sub'
    if o: ln=ln.offset_curve(-o)
    k=ln.length/max(1e-6,l['st'][-1][3])
    if sub: tracks+=[shapely.ops.substring(ln,a*k,b*k) for a,b in secs]
    for a,b in secs: clear.append(shapely.ops.substring(ln,max(0,a*k-.2),min(ln.length,b*k+.2)).buffer(.0195 if sub else .0085,cap_style=2))
    if sub:
        for s in l['st']: clear.append(shapely.ops.substring(ln,max(0,s[3]*k-.18),s[3]*k+.18).buffer(.0235,cap_style=2))
    else:
        for s in l['st']: clear.append(shapely.ops.substring(ln,max(0,s[3]*k-.1),s[3]*k+.1).buffer(.0125,cap_style=2))
ctree=shapely.STRtree(clear); nearb=unary_union([n.buffer(1.0) for n in near]); shapely.prepare(nearb)
# ---- vector tiles
CL={'motorway':(0,22),'trunk':(1,18),'primary':(2,15),'secondary':(3,12),'tertiary':(4,9),'minor':(5,6)}
bl=[];bh=[];roads=[];water=[]
def pos(P,tx,ty):
    a=np.asarray(P,float); u=(tx+a[:,0]/4096)/2**14; v=(ty+a[:,1]/4096)/2**14
    return np.stack([(u*360-180-73.05)*K,(np.degrees(np.arctan(np.sinh(math.pi*(1-2*v))))-19.25)*110.65],1)
for fn in glob.glob(S+'/v/*.pbf'):
    d=open(fn,'rb').read()
    if not d: continue
    if d[:2]==b'\x1f\x8b': d=gzip.decompress(d)
    tx,ty=map(int,os.path.basename(fn)[:-4].split('_')); t=mvt.decode(d,default_options={'y_coord_down':True})
    for q in t.get('building',{}).get('features',[]):
        g=q['geometry']; hh=q['properties'].get('render_height') or 5
        for poly in (g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]):
            r=np.asarray(poly[0],float); c=r.mean(0)
            if (c<0).any() or (c>=4096).any() or len(r)<4: continue
            bl.append(pos(r,tx,ty)); bh.append(hh)
    for q in t.get('transportation',{}).get('features',[]):
        p=q['properties']; c=CL.get(p['class'])
        if not c or p.get('brunnel')=='tunnel': continue
        g=q['geometry']; w=c[1]*(.62 if p.get('ramp') or p.get('oneway') else 1)
        for a in ([g['coordinates']] if g['type']=='LineString' else g['coordinates'] if g['type']=='MultiLineString' else []): roads.append((c[0],w,pos(a,tx,ty)))
    for q in t.get('water',{}).get('features',[]):
        g=q['geometry']
        for poly in ([g['coordinates']] if g['type']=='Polygon' else g['coordinates'] if g['type']=='MultiPolygon' else []): water.append([pos(r,tx,ty) for r in poly])
say('footprints',len(bl),'roads',len(roads),'water',len(water))
# ---- shoreline: where tiles exist use their water, elsewhere the coarse coast
SS=2; im=Image.new('L',(nxc*SS//1,nyc*SS//1),0); d=ImageDraw.Draw(im); sx=lambda a:[((x-CW)/(CE-CW)*im.width,(CT-y)/(CT-CB)*im.height) for x,y in a]
def dec(a): return np.cumsum(np.array(a).reshape(-1,2),0)/1000
for p in base['land']:
    d.polygon(sx(dec(p[0])),fill=255)
    for r in p[1:]: d.polygon(sx(dec(r)),fill=0)
for fn in glob.glob(S+'/v/*.pbf'):
    tx,ty=map(int,os.path.basename(fn)[:-4].split('_')); a=pos([(0,0),(4096,4096)],tx,ty)
    (ax,ay),(bx,by)=sx(a); 
    if bx>0 and by>0 and ax<im.width and ay<im.height: d.rectangle([ax,ay,bx,by],fill=255)
for w in water:
    d.polygon(sx(w[0]),fill=0)
    for r in w[1:]: d.polygon(sx(r),fill=255)
land=im.resize((nxc,nyc),Image.BOX); land.save(OUT+'/core.png',optimize=True); landa=np.asarray(land); say('shoreline')
# ---- footprints -> clean polygons with heights
P=np.array([shapely.polygons(r) for r in bl]); P=shapely.simplify(P,.0008); ok=shapely.is_valid(P); P=P[ok];H0=np.array(bh)[ok]; area=shapely.area(P)*1e6; C=shapely.centroid(P); cx,cy=shapely.get_x(C),shapely.get_y(C)
ic=incore(cx,cy); k=(area>18)&(ic|shapely.contains_xy(nearb,cx,cy)); P,H0,area,cx,cy,ic=[a[k] for a in(P,H0,area,cx,cy,ic)]
hit=np.zeros(len(P),bool); hit[np.unique(ctree.query(P,predicate='intersects')[0])]=True; P,H0,area,cx,cy,ic=[a[~hit] for a in(P,H0,area,cx,cy,ic)]; say('kept',len(P),'cleared from tracks',hit.sum())
def guess(area,cx,cy,ic):
    u=np.where(ic,px(up,cx,cy),6.); rg=np.where(ic,px(rough,cx,cy),0); u=np.where(rg>75,np.minimum(u,9),u); r=rng.random(len(area)); s=np.sqrt(area)
    low=3.2+r*4; mid=np.clip(u*(.75+r*.8)+3,7,None); h=np.where(area<70,low,np.where(area<160,np.minimum(mid,16+r*8),mid))
    h=np.where(area>2600,np.minimum(h,14+r*10),h); h=np.where((u>17)&(area>260)&(area<2200)&(r>.62),u*(1.7+r*1.3),h); return np.clip(h,3,np.minimum(230,s*7.5))
H=np.where((H0!=5)&(H0>4.5),H0*1.05,guess(area,cx,cy,ic)); say('height pct',np.percentile(H,[10,50,80,95,99,99.9]).round(1))
# ---- fill unmapped streets: plots along roads where imagery is built up and the map is empty
G=.004; gw,gh=int((CE-CW)/G),int((CT-CB)/G); occ=Image.new('L',(gw,gh),0); d=ImageDraw.Draw(occ); sg=lambda a:[((x-CW)/G,(CT-y)/G) for x,y in a]
for p in P[ic]: d.polygon(sg(shapely.get_coordinates(p)),fill=1)
cov=nd.uniform_filter(np.asarray(occ.resize((gw//8,gh//8),Image.BOX)).astype('float32')*0+np.asarray(Image.fromarray(np.asarray(occ)*255).resize((gw//8,gh//8),Image.BOX)).astype('float32')/255,9)
for g in clear: d.polygon(sg(g.exterior.coords),fill=1) if g.geom_type=='Polygon' else None
for c,w,a in roads: d.line(sg(a),fill=1,width=max(2,round(w/4)+1))
occ=np.array(occ); urban=(green<7)&(lum>70)&(lum<190)&(landa>250); urban=nd.uniform_filter(urban.astype('float32'),9)>.6
sk=set(); new=[]
order=sorted((r for r in roads if r[0]>=2),key=lambda r:-r[0])
for c,w,a in order:
    if not incore(a[0][0],a[0][1]): continue
    for (x1,y1),(x2,y2) in zip(a,a[1:]):
        L=math.hypot(x2-x1,y2-y1)
        if L<.016: continue
        tx,ty=(x2-x1)/L,(y2-y1)/L; mx,my=(x1+x2)/2,(y1+y2)/2; m1,m2=np.array([mx]),np.array([my])
        if px(cov,m1,m2)[0]>.10 or not px(urban,m1,m2)[0]: continue
        for side in(1,-1):
            off=w/2000+.004
            for row in range(3):
                dep=rng.uniform(.010,.019); s=rng.uniform(0,.006)
                while s<L-.008:
                    fr=min(rng.uniform(.011,.026),L-s); u=s+fr/2; v=(off+dep/2)*side; X=x1+tx*u-ty*v;Y=y1+ty*u+tx*v; s+=fr+rng.uniform(.002,.007)
                    if rng.random()<.1: continue
                    i=int((X-CW)/G);j=int((CT-Y)/G); 
                    if not(4<i<gw-5 and 4<j<gh-5) or occ[j-2:j+3,i-2:i+3].any() or px(landa,np.array([X]),np.array([Y]))[0]<250 or px(green,np.array([X]),np.array([Y]))[0]>9: continue
                    A,Bv=fr/2,dep/2; q=[(X+tx*a_-ty*b_,Y+ty*a_+tx*b_) for a_,b_ in((-A,-Bv),(A,-Bv),(A,Bv),(-A,Bv))]; new.append(q); occ[j-2:j+3,i-2:i+3]=1
                off+=dep+rng.uniform(.004,.008)
# ---- then any built-up gap left over, aligned to the nearest street
occ[...]=np.maximum(occ,0); fat=nd.maximum_filter(occ.astype('uint8'),7); st_=.021; gx,gy=np.meshgrid(np.arange(CW+.05,CE-.05,st_),np.arange(CB+.05,CT-.05,st_)); gx=(gx+rng.uniform(-.003,.003,gx.shape)).ravel(); gy=(gy+rng.uniform(-.003,.003,gy.shape)).ravel()
k=(fat[np.clip(((CT-gy)/G).astype(int),0,gh-1),np.clip(((gx-CW)/G).astype(int),0,gw-1)]==0)&px(urban,gx,gy)&(px(landa,gx,gy)>250)&(px(green,gx,gy)<6)&(rng.random(len(gx))<.86); k&=shapely.contains_xy(nearb,gx,gy); gx,gy=gx[k],gy[k]
seg=[(q[0],q[1]) for c,w,a in roads for q in zip(a,a[1:])]; sl=shapely.linestrings(np.array(seg)); rt=shapely.STRtree(sl); pi,si=rt.query_nearest(shapely.points(gx,gy),max_distance=.35,all_matches=False); sa=np.array(seg)[si]; an=np.zeros(len(gx)); an[pi]=np.arctan2(sa[:,1,1]-sa[:,0,1],sa[:,1,0]-sa[:,0,0]); far_=np.ones(len(gx),bool); far_[pi]=False
for X,Y,t,f in zip(gx,gy,an,far_):
    if f: continue
    A,Bv=rng.uniform(.0058,.0092),rng.uniform(.0050,.0082); tx,ty=math.cos(t),math.sin(t); new.append([(X+tx*a_-ty*b_,Y+ty*a_+tx*b_) for a_,b_ in((-A,-Bv),(A,-Bv),(A,Bv),(-A,Bv))]); occ[int((CT-Y)/G)-1:int((CT-Y)/G)+2,int((X-CW)/G)-1:int((X-CW)/G)+2]=1
say('gap fill',len(gx))
if new:
    N=shapely.polygons(np.array(new)); a2=shapely.area(N)*1e6; n2=np.array(new).mean(1); h2=guess(a2,n2[:,0],n2[:,1],np.ones(len(N),bool)); P=np.concatenate([P,N]);H=np.concatenate([H,h2]);area=np.concatenate([area,a2]);cx=np.concatenate([cx,n2[:,0]]);cy=np.concatenate([cy,n2[:,1]])
say('infill',len(new),'total',len(P))
# ---- trees
n=2600000; tx_=rng.uniform(CW,CE,n);ty_=rng.uniform(CB,CT,n); gr=px(green,tx_,ty_); o=occ[np.clip(((CT-ty_)/G).astype(int),0,gh-1),np.clip(((tx_-CW)/G).astype(int),0,gw-1)]
pr=np.clip((gr-5)/16,0.02,1); near2=shapely.contains_xy(nearb,tx_,ty_); k=(o==0)&(px(landa,tx_,ty_)>250)&(rng.random(n)<pr*np.where(near2,.75,.2)); tr=np.stack([tx_[k],ty_[k]],1); say('trees',len(tr))
# ---- encode by 1.024 km tile, biggest buildings first
TS=1.024; tiles={}
key=lambda x,y:(int(math.floor(x/TS)),int(math.floor(y/TS)))
g=lambda k:tiles.setdefault(k,([],[],[]))
imp=np.maximum(np.sqrt(area),H*.9)
for i in np.argsort(-imp,kind='stable'): g(key(cx[i],cy[i]))[0].append(i)
# main roads cross the tracks on flyovers, lanes stop at the railway wall
kt=shapely.STRtree(tracks); wall=unary_union([t.buffer(.0165,cap_style=2) for t in tracks]); shapely.prepare(wall); cross=[]
for c,w,a in roads:
    if c==5: continue
    ls=LineString(a)
    for q in kt.query(ls,predicate='intersects'):
        z=shapely.intersection(ls,tracks[q])
        for pt in getattr(z,'geoms',[z]):
            if pt.geom_type!='Point': continue
            m=ls.project(pt); p1,p2=ls.interpolate(max(0,m-.01)),ls.interpolate(min(ls.length,m+.01)); dx,dy=p2.x-p1.x,p2.y-p1.y; L=math.hypot(dx,dy) or 1
            cross.append([round(pt.x,4),round(pt.y,4),round(dx/L,3),round(dy/L,3)])
say('flyovers',len(cross))
for c,w,a in roads:
    ls=LineString(a).simplify(.0012); mid=a[len(a)//2]
    if c==5 and wall.intersects(ls):
        ls=ls.difference(wall)
        if ls.is_empty: continue
    if c==5 and not shapely.contains_xy(nearb,*mid) and not incore(*mid): continue
    x1,y1,x2,y2=ls.bounds
    for i in range(*[f(v/TS) for f,v in((math.floor,x1),(math.ceil,x2+1e-9))]):
        for j in range(*[f(v/TS) for f,v in((math.floor,y1),(math.ceil,y2+1e-9))]):
            q=shapely.clip_by_rect(ls,i*TS,j*TS,(i+1)*TS,(j+1)*TS)
            for z in getattr(q,'geoms',[q]):
                if z.geom_type=='LineString' and z.length>.004: g((i,j))[1].append((c,w,np.array(z.coords)))
for x,y in tr: g(key(x,y))[2].append((x,y))
out=bytearray(); idx=[]
def vi(v):
    while v>127: out.append(v&127|128); v>>=7
    out.append(v)
zz=lambda v:vi(v*2 if v>=0 else -v*2-1)
def path(a,ox,oy):
    px_=py_=0
    for x,y in a:
        X,Y=round((x-ox)*4000),round((y-oy)*4000); zz(X-px_);zz(Y-py_);px_,py_=X,Y
co=shapely.get_coordinates
for (i,j),(b,r,t) in sorted(tiles.items()):
    ox,oy=i*TS,j*TS; o0=len(out); nb=0; body=[]
    vi(len(b))
    for q in b:
        a=co(P[q])[:-1] if len(co(P[q]))>4 or True else None
        if shapely.is_ccw(shapely.linearrings(np.vstack([a,a[:1]])))==False: a=a[::-1]
        a=a[:60]; vi(len(a)); vi(int(H[q]*2)); path(a,ox,oy)
    vi(len(r))
    for c,w,a in r: vi(c);vi(round(w*2));vi(len(a));path(a,ox,oy)
    vi(len(t)); path(sorted(t,key=lambda p:rng.random()) if False else t,ox,oy)
    idx.append([i,j,o0,len(out)-o0])
open(OUT+'/city.bin','wb').write(gzip.compress(bytes(out),9)); json.dump(dict(ts=TS,core=[CW,CB,CE,CT],tiles=idx,x=cross,n=len(P)),open(OUT+'/city.json','w'),separators=(',',':'))
say('tiles',len(idx),'raw MB',len(out)/1e6,'sizes',{f:round(os.path.getsize(OUT+'/'+f)/1e6,2) for f in('city.bin','city.json','sat_core.jpg','sat_wide.jpg','core.png')})
