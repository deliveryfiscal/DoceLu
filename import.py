import csv,json,zipfile,io,sys,glob
from PIL import Image
z=zipfile.ZipFile(glob.glob('../upload/*zip')[0])
p=[]
for i,(cat,name,desc,v,f,url) in enumerate(list(csv.reader(open('original.csv',encoding='utf-8-sig'),delimiter=';'))[1:],1):
 if f:
  assert int(f.split('.')[0])==i
  im=Image.open(io.BytesIO(z.read(f)));im.thumbnail((840,840));im.save('public/img/%s.webp'%i,quality=88)
 p.append(dict(id=i,cat=cat,name=name,desc=desc,price=int(v.replace(',','')),photo=f'/img/{i}.webp' if f else '',active=True,web=True,pos=True,stock=None,low=0,block=True,groups=[],rank=i))
json.dump(p,open('catalog.json','w'),ensure_ascii=False,indent=2)
print(len(p),len(z.namelist()),sum(bool(x['photo']) for x in p),p[17])
