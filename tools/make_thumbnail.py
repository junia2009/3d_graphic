import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance, ImageChops
import numpy as np
# YouTube thumbnail (1280x720) for the 90 s film.
# usage: python3 tools/make_thumbnail.py WORKDIR
#   WORKDIR must contain t_68.00_cerb.png, rendered without motion blur:
#   node tools/render.js --page film.html --times 68 --tag cerb --cam "7,1.6,-37,13,4.8,-29,42" --out WORKDIR \
#     --eval "window.REALM_OVERRIDE='under';const F=window.FILM.film,tl=F.timeline;F.timeline=(t)=>({...tl(t),blur:0});"
#   output: WORKDIR/thumb.jpg (+ thumb.png, thumb_small.png)
S=sys.argv[1].rstrip('/')+'/'
W,H=1280,720
sky=Image.open(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','out','film','frames','f_0180.png')).convert('RGB')
cer=Image.open(S+'t_68.00_cerb.png').convert('RGB')
def fit(im,h,zoom=1.0):
    s=h*zoom/im.height; return im.resize((round(im.width*s),round(im.height*s)),Image.LANCZOS)
A=fit(sky,H,1.12); B=fit(cer,H,0.98)
base=Image.new('RGB',(W,H)); base.paste(A,(-330,-40))
right=Image.new('RGB',(W,H)); right.paste(B,(420,10))
# grade
a=np.asarray(base).astype(np.float32)/255
a=np.clip((a-0.5)*1.12+0.5,0,1); a*=np.array([1.08,1.0,0.86]); base=Image.fromarray((np.clip(a,0,1)*255).astype(np.uint8))
b=np.asarray(right).astype(np.float32)/255
lum=b.mean(2,keepdims=True)
b=b*0.55+lum*np.array([1.0,0.25,0.18])*0.9; b=np.clip((b-0.3)*1.35+0.3,0,1)
right=Image.fromarray((np.clip(b,0,1)*255).astype(np.uint8))
# diagonal mask
x0,x1=800,640  # top, bottom x
m=Image.new('L',(W,H),0); ImageDraw.Draw(m).polygon([(x0,0),(W,0),(W,H),(x1,H)],255)
m=m.filter(ImageFilter.GaussianBlur(2))
img=Image.composite(right,base,m)
# seam glow
g=Image.new('RGB',(W,H),0); d=ImageDraw.Draw(g); d.line([(x0,0),(x1,H)],fill=(255,170,60),width=10)
g=g.filter(ImageFilter.GaussianBlur(14)); img=ImageChops.add(img,g)
g2=Image.new('RGB',(W,H),0); ImageDraw.Draw(g2).line([(x0,0),(x1,H)],fill=(255,230,170),width=3)
img=ImageChops.add(img,g2.filter(ImageFilter.GaussianBlur(1)))
# vignette + bottom darken for text
v=np.zeros((H,W),np.float32); yy,xx=np.mgrid[0:H,0:W]
r=np.sqrt(((xx-W/2)/(W/2))**2+((yy-H/2)/(H/2))**2); v=np.clip(1-0.38*np.clip(r-0.55,0,1)**1.4,0,1)
bot=np.clip((yy-H*0.52)/(H*0.48),0,1)**1.3*0.72
f=(v*(1-bot))[...,None]; img=Image.fromarray((np.asarray(img)*f).astype(np.uint8))
# cerberus eye glow (approx positions estimated after paste)
def text_layer(txt,font,pos,fill,stroke=0,sc=(0,0,0),anchor='la'):
    L=Image.new('RGBA',(W,H),(0,0,0,0)); ImageDraw.Draw(L).text(pos,txt,font=font,fill=fill,stroke_width=stroke,stroke_fill=sc,anchor=anchor); return L
def glow(img,L,rad,strength=1.0,color=None):
    a=L.split()[3].filter(ImageFilter.GaussianBlur(rad))
    col=Image.new('RGB',(W,H),color); a=a.point(lambda p:min(255,int(p*strength)))
    return Image.composite(col,img,a) if False else ImageChops.add(img,Image.composite(col,Image.new('RGB',(W,H)),a))
def shadow(img,L,rad,off=(0,6),op=0.85):
    a=L.split()[3].filter(ImageFilter.GaussianBlur(rad)).point(lambda p:int(p*op))
    sh=Image.new('RGBA',(W,H),(0,0,0,0)); sh.putalpha(a)
    sh=ImageChops.offset(sh,*off); im=img.convert('RGBA'); im.alpha_composite(sh); return im.convert('RGB')
def gold_fill(L,top=(255,244,200),mid=(240,190,80),bot=(150,90,25),y0=0,y1=H):
    t=np.clip((np.arange(H)-y0)/(y1-y0),0,1)[:,None]
    top,mid,bot=map(np.array,(top,mid,bot))
    c=np.where(t<0.5,top*(1-t*2)+mid*(t*2),mid*(2-t*2)+bot*(t*2-1))[:,None,:]
    c=np.broadcast_to(c,(H,W,3)).astype(np.uint8); G=Image.fromarray(c).convert('RGBA'); G.putalpha(L.split()[3]); return G
SERB='/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf'
GOTH='/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf'
MIN='/usr/share/fonts/opentype/ipafont-mincho/ipam.ttf'
# main title
ft=ImageFont.truetype(SERB,186)
ty=455
Lt=text_layer('OLYMPUS',ft,(W//2,ty),(255,255,255,255),anchor='ms')
img=shadow(img,Lt,10,(0,8),0.95)
img=glow(img,Lt,26,0.9,(255,150,40))
Ls=text_layer('OLYMPUS',ft,(W//2,ty),(255,255,255,255),stroke=5,sc=(255,255,255),anchor='ms')
dark=Image.new('RGBA',(W,H),(40,18,4,255)); dark.putalpha(Ls.split()[3])
im=img.convert('RGBA'); im.alpha_composite(dark)
bb=Lt.getbbox(); im.alpha_composite(gold_fill(Lt,y0=bb[1],y1=bb[3])); img=im.convert('RGB')
# greek small above
fg=ImageFont.truetype('/usr/share/fonts/truetype/freefont/FreeSerif.ttf',40)
Lg=text_layer('Ο Λ Υ Μ Π Ο Σ',fg,(W//2,bb[1]-14),(255,225,150,255),anchor='ms')
img=shadow(img,Lg,4,(0,3),0.9); im=img.convert('RGBA'); im.alpha_composite(Lg); img=im.convert('RGB')
# japanese subtitle
fj=ImageFont.truetype(MIN,84)
sub='神々の山と冥界'
Lj=text_layer(sub,fj,(W//2,575),(255,255,255,255),stroke=2,sc=(255,255,255),anchor='ms')
img=shadow(img,Lj,8,(0,5),1.0); img=glow(img,Lj,16,0.5,(200,40,20))
im=img.convert('RGBA'); Lj2=text_layer(sub,fj,(W//2,575),(255,250,240,255),stroke=6,sc=(25,8,4),anchor='ms'); im.alpha_composite(Lj2); img=im.convert('RGB')
# hook top-left
fh=ImageFont.truetype(GOTH,52)
hook=['コードだけで創った','神話の世界']
y=34
for i,s in enumerate(hook):
    L=text_layer(s,fh,(40,y),(255,255,255,255),stroke=7,sc=(10,10,20),anchor='la')
    img=shadow(img,L,6,(0,4),0.9); im=img.convert('RGBA')
    L2=text_layer(s,fh,(40,y),(255,255,255,255) if i==0 else (255,214,90,255),stroke=7,sc=(10,10,20),anchor='la'); im.alpha_composite(L2); img=im.convert('RGB'); y+=66
# badge top-right
fb=ImageFont.truetype(GOTH,40)
im=img.convert('RGBA'); d=ImageDraw.Draw(im)
bx,by=1040,40
d.rounded_rectangle([bx,by,bx+204,by+64],12,fill=(170,20,15,235),outline=(255,200,120,255),width=3)
d.text((bx+102,by+33),'天界 × 冥界',font=ImageFont.truetype(GOTH,27),fill=(255,255,255),anchor='mm')
img=im.convert('RGB')
# realm labels
fl=ImageFont.truetype(MIN,30)
img.save(S+'thumb.png'); img.save(S+'thumb.jpg',quality=92)
img.resize((320,180),Image.LANCZOS).save(S+'thumb_small.png')
