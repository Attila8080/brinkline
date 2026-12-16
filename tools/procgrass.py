import numpy as np
from PIL import Image
N=1024; rng=np.random.default_rng(7)
def band(lo,hi):
    f=np.fft.fft2(rng.standard_normal((N,N)))
    k=np.hypot(*np.meshgrid(np.fft.fftfreq(N)*N,np.fft.fftfreq(N)*N))
    m=((k>=lo)&(k<hi)).astype(float)
    r=np.real(np.fft.ifft2(f*m)); return (r-r.mean())/r.std()
big=band(1,4); mid=band(4,14); fine=band(60,200); speck=band(200,512)
# directional blade-ish streak: anisotropic fine noise
f=np.fft.fft2(rng.standard_normal((N,N)))
fx,fy=np.meshgrid(np.fft.fftfreq(N)*N,np.fft.fftfreq(N)*N)
m=((np.abs(fx)>40)&(np.abs(fx)<300)&(np.abs(fy)<60)).astype(float)
bl=np.real(np.fft.ifft2(f*m)); bl/=bl.std()
light=0.05*big+0.025*mid+0.09*fine+0.10*speck+0.07*bl
dry=np.clip(0.36+0.18*band(1,5)+0.12*fine,0,1)   # 0 green .. 1 straw
green=np.array([124,134,74.]); straw=np.array([146,138,92.]); dirt=np.array([117,99,74.])
col=green*(1-dry[...,None])+straw*dry[...,None]
bare=np.clip((band(3,10)-2.2)*1.5,0,1)*np.clip(0.6+fine*0.4,0,1)
col=col*(1-bare[...,None]*0.7)+dirt*bare[...,None]*0.7
col*=1+light[...,None]
img=np.clip(col,0,255).astype(np.uint8)
Image.fromarray(img).save('/tmp/tex/proc/grass-proc.png')
t=Image.fromarray(img).resize((400,400),Image.LANCZOS)
c=Image.new('RGB',(1200,800))
for x in range(0,1200,400):
  for y in range(0,800,400): c.paste(t,(x,y))
c.save('/tmp/tex/proc/tiled.jpg',quality=85)
