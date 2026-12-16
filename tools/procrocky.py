import numpy as np
from PIL import Image, ImageDraw
N=1024; rng=np.random.default_rng(11)
fx,fy=np.meshgrid(np.fft.fftfreq(N)*N,np.fft.fftfreq(N)*N); K=np.hypot(fx,fy)
def band(lo,hi):
    r=np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N,N)))*((K>=lo)&(K<hi))))
    return (r-r.mean())/r.std()
def wrapdraw(draw_fn, n):
    im=Image.new('L',(N,N),0); d=ImageDraw.Draw(im)
    for _ in range(n):
        x,y=rng.random()*N,rng.random()*N
        for ox in (-N,0,N):
            for oy in (-N,0,N): draw_fn(d,x+ox,y+oy)
    return np.asarray(im).astype(np.float32)/255
# ---- gravel ground
gravel=np.array([130,119,106.]); light=np.array([154,143,128.]); scree=np.array([90,89,84.]); grass=np.array([146,130,107.])
t=np.clip(0.5+0.2*band(1,5)+0.08*band(5,16),0,1)
col=scree*(1-t[...,None])+light*t[...,None]; col=0.5*col+0.5*gravel
gr=np.clip((band(2,8)-1.0)*0.8,0,0.7); col=col*(1-gr[...,None])+grass*gr[...,None]
col*=1+(0.06*band(80,250)+0.07*band(250,512))[...,None]
def pebble(d,x,y):
    r=1.2+rng.random()**3*6; a=rng.random()*0.6+0.4; d.ellipse([x-r,y-r*a,x+r,y+r*a],fill=int(60+rng.random()*195))
dens=np.clip(0.5+0.5*band(2,8),0.1,1)
pl=wrapdraw(pebble,3200)*dens; pd=wrapdraw(pebble,2200)*dens
sh=np.roll(np.roll(pl,2,0),2,1)
col=col*(1-0.3*sh[...,None]*(pl[...,None]<0.05)); col=col*(1+0.32*pl[...,None])*(1-0.30*pd[...,None])
Image.fromarray(np.clip(col,0,255).astype(np.uint8)).save('/tmp/tex/proc/rocky-ground.png')
# ---- limestone rock top: slabs separated by cracks (voronoi edges, periodic)
M=16; pts=rng.random((M,2))*N
P=np.concatenate([pts+np.array([ox,oy]) for ox in (-N,0,N) for oy in (-N,0,N)])
ys,xs=np.mgrid[0:N:2,0:N:2].astype(np.float32)
d1=np.full(xs.shape,1e9,np.float32); d2=d1.copy(); idx=np.zeros(xs.shape,np.int32)
for i,(px,py) in enumerate(P):
    d=(xs-px)**2+(ys-py)**2
    m=d<d1; d2=np.where(m,d1,np.minimum(d2,d)); idx=np.where(m,i%M,idx); d1=np.where(m,d,d1)
edge=np.sqrt(d2)-np.sqrt(d1)
edge=np.asarray(Image.fromarray(edge.astype(np.float32)).resize((N,N),Image.BILINEAR))
idx=np.asarray(Image.fromarray(idx.astype(np.int32)).resize((N,N),Image.NEAREST))
slab=(rng.random(M)*2-1)[idx]
warp=band(6,30)*1.2+band(40,120)*0.5
crack=np.clip(1-(edge+warp)/2.6,0,1)**1.3*np.clip(0.6+0.5*band(2,6),0,1)
base=np.array([163,157,146.]); dark=np.array([74,79,82.])
col=base*(1+0.05*slab[...,None]+0.03*band(2,10)[...,None]+0.07*band(60,200)[...,None]+0.07*band(200,512)[...,None])
lich=np.clip((band(4,20)-1.3)*0.6,0,0.35); col=col*(1-lich[...,None])+np.array([140,134,108.])*lich[...,None]
col=col*(1-0.7*crack[...,None])+dark*0.7*crack[...,None]
Image.fromarray(np.clip(col,0,255).astype(np.uint8)).save('/tmp/tex/proc/rocky-rocktop.png')
