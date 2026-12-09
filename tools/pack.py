"""Create site/data.json from downloaded NOAA files. Never fills missing pixels."""
from datetime import datetime,timedelta,timezone
from decimal import Decimal
from pathlib import Path
import csv,re,json,hashlib,argparse
from html import unescape
from scipy.io import netcdf_file
import numpy as np
p=argparse.ArgumentParser()
p.add_argument('--probe',type=Path,default=Path('probe'))
p.add_argument('--output',type=Path,default=Path('site/data.json'))
a=p.parse_args()
D=a.probe
SHA=lambda path:hashlib.sha256(path.read_bytes()).hexdigest()
UTC=timezone.utc; JST=timezone(timedelta(hours=9))
stamp=lambda x:x.isoformat(timespec='seconds').replace('+00:00','Z')
fetched=stamp(datetime.now(UTC))
def read_crw(path):
 with path.open() as f:
  r=csv.reader(f); assert next(r)==['time','latitude','longitude','CRW_SST']; assert next(r)[3]=='Celsius'
  groups={}
  for t,y,x,v in r:
   groups.setdefault(t,{})[(Decimal(y),Decimal(x))]=None if v in ('NaN','') else int(round(Decimal(v)*100))
 y=sorted({k[0] for k in next(iter(groups.values()))}); x=sorted({k[1] for k in next(iter(groups.values()))})
 assert all(b-a==Decimal('.05') for vals in (y,x) for a,b in zip(vals,vals[1:]))
 frames=[]
 for t,g in sorted(groups.items()):
  assert len(g)==len(y)*len(x)
  frames.append(dict(day=t[:10],time=t,v=[g[(i,j)] for i in y for j in x]))
 return dict(key='analysis',kind='NOAA 解析',resolution='0.05°・約5 km',note='日別解析。岸際・港内の実測ではありません。色なしは欠測または陸地。',fetched=fetched,h=len(y),w=len(x),lat=float(y[0]),lon=float(x[0]),step=.05,scale=[13,20],frames=frames,source='https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km.html',sourceSha=SHA(path))
def read_ahi():
 frames=[]
 for path in sorted(D.glob('ahi-*030000.nc')):
  with netcdf_file(path,mmap=False) as d:
   temps=d.variables['sea_surface_temperature']; raw=temps.data[0]; q=d.variables['quality_level'].data[0]; flags=d.variables['l2p_flags'].data[0].astype('uint16')
   y,x=d.variables['lat'].data,d.variables['lon'].data; assert np.allclose(np.diff(x),.02,atol=2e-5) and np.allclose(np.diff(y),-.02,atol=2e-5)
   ts=datetime(1981,1,1,tzinfo=UTC)+timedelta(seconds=int(d.variables['time'].data[0]))
   assert ts.strftime('%Y%m%d%H%M%S') in path.name and ts.hour==3
   ok=(raw!=int(temps._FillValue)) & (q==5) & ((flags & (2|4|32768))==0)
   value=np.rint((raw.astype('float64')*float(temps.scale_factor)+float(temps.add_offset)-273.15)*100).astype('int32')
   assert np.all((-300<=value[ok])&(value[ok]<=4500))
   frames.append(dict(day=ts.astimezone(JST).date().isoformat(),time=stamp(ts),v=[int(v) if good else None for v,good in zip(value[::-1].flat,ok[::-1].flat)],sourceSha=SHA(path)))
 return dict(key='satellite',kind='ひまわり9 衛星観測',resolution='0.02°・約2 km',note='毎日12時 JSTの取得済み画像。品質5のみ。雲などの欠測は塗りません。',fetched=fetched,h=len(y),w=len(x),lat=round(float(y[-1]),2),lon=round(float(x[0]),2),step=.02,scale=[13,20],frames=frames,source='https://coastwatch.noaa.gov/thredds/catalog/gridH09AHINRTL3CWW00/catalog.html')
def station(num,name,depth):
 path=D/f'buoy{num}.html'
 if not path.exists():return
 s=path.read_bytes().decode('cp932');rows=[]
 for tr in re.findall(r'<TR[^>]*>(.*?)</TR>',s,re.I|re.S):
  cells=[unescape(re.sub(r'<[^>]+>','',c)).strip() for c in re.findall(r'<T[HD][^>]*>(.*?)</T[HD]>',tr,re.I|re.S)]
  if len(cells)>1:rows.append(cells)
 def find(key):return next(i for i,c in enumerate(rows) if c[0]==key)
 def xy(s):
  m=re.fullmatch(r'[NE](\d+)°([\d.]+)′',s);return round(int(m[1])+float(m[2])/60,6)
 date0=rows[find('日付')][-1]+rows[find('時刻')][-1]
 y=xy(rows[find('緯度')][-1]);x=xy(rows[find('経度')][-1]);temp=float(rows[find('水温')][-1])
 # For buoy01, coordinates may be listed in the following block: only combine if timestamps match.
 if find('水温')<find('緯度'):
  assert rows[find('緯度')-2][-1]+rows[find('緯度')-1][-1]==date0
 return dict(name=name,depth=depth,lat=y,lon=x,temp=temp,time=stamp(datetime.strptime(date0,'%Y年%m月%d日%H時%M分').replace(tzinfo=JST).astimezone(UTC)),url=f'https://www.fukuipref.kansoku-data.net/hp/buoy{num}/index.html')
out=dict(sources=[read_crw(D/'crw.csv'),read_ahi()],observations=[o for o in [station('31','高浜沿岸','深さは掲載なし'),station('01','高浜沖','水深1 m'),station('13','日向沖','水深10 m（公表案内）')] if o])
a.output.write_text(json.dumps(out,ensure_ascii=False,separators=(',',':'))+'\n')
for layer in out['sources']:
 print(layer['key'],layer['w'],layer['h'],[(f['day'],sum(v is not None for v in f['v'])) for f in layer['frames']])
print(out['observations'])
