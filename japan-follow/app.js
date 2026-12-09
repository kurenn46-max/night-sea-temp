"use strict";
const $=s=>document.getElementById(s);
const places=[["全国"],["北海道",43.3,143.9],["東北",39.1,142.0],["関東",35.1,140.2],["東海",34.6,137.3],["北陸",37.2,136.0],["若狭",35.66,135.55],["山陰",35.8,132.9],["瀬戸内",34.07,133.3],["紀伊",33.6,135.46],["四国",33.18,134.06],["九州",32.7,129.2],["対馬",34.4,129.5],["沖縄",26.3,127.7],["先島",24.6,124.5],["小笠原",27.06,142.2],["沖ノ鳥島",20.43,136.08],["南鳥島",24.29,153.98]];
const map=L.map("map",{minZoom:3,maxZoom:14,zoomSnap:.5,zoomControl:false,maxBounds:[[18.0,119.0],[48.0,157.0]],maxBoundsViscosity:.65});
const tile=L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",{attribution:'<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a>',maxZoom:14,noWrap:true,errorTileUrl:""});
tile.addTo(map);
let coastFallback,landGeom,landIndex=[],tilesSeen=false;
const coastPane=map.createPane("coastFallback");coastPane.style.zIndex="413";coastPane.style.pointerEvents="none";
const fallbackAttr='<a href="https://www.naturalearthdata.com/"><span>簡易海岸線：Natural Earth</span></a>';
tile.on("tileload",()=>{tilesSeen=true;if(coastFallback?.remove){coastFallback.remove();map.attributionControl.removeAttribution(fallbackAttr)}});
fetch("../japan/coast.json.gz").then(r=>{if(!r.ok)throw Error("coast");return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).json()}).then(g=>{
 landGeom=g;landIndex=lands().map(poly=>{const xx=poly[0].map(p=>p[0]),yy=poly[0].map(p=>p[1]);return {poly,b:[Math.min(...xx),Math.max(...xx),Math.min(...yy),Math.max(...yy)]}});if(data)render();
 coastFallback=L.geoJSON(g,{pane:"coastFallback",interactive:false,color:"#738989",weight:1.2,fillColor:"#e2e9e0",fillOpacity:1});
 setTimeout(()=>{if(!tilesSeen){coastFallback.addTo(map);map.attributionControl.addAttribution(fallbackAttr)}},1100);
}).catch(()=>{});
L.control.zoom({position:"topleft"}).addTo(map);L.control.scale({imperial:false}).addTo(map);
const labs=L.layerGroup().addTo(map), contours=L.layerGroup().addTo(map), stations=L.layerGroup().addTo(map);
const palette=["#2741a8","#216db6","#179aba","#16a77f","#7ac33d","#d6cd3c","#ffc345","#ee8041","#b72c4d"];
const deltaPalette=["#3155b5","#398dc4","#9ed9e3","#eef5f1","#ffd2a7","#e7894b","#ab3037"];
let bandScale,previewTimer,regionalBundle,regionalPromise,detailJob=null,resizeFrame=0,layoutWidth=0,layoutHeight=0;
let data,layers,obs=[],idx=0,mode="sst",grid=[],overlay,marked,selected;
const DAY=864e5, date=s=>Date.parse(s.slice(0,10)+"T00:00Z"), finite=Number.isFinite, sign=v=>((v>0?"+":"")+v.toFixed(1));
const local=v=>new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(v));
const norm=v=>Math.round(v*1e5)/1e5;
function reset(satellite=false){map.fitBounds(satellite?[[35.39,135.03],[36.02,136.08]]:[[20.1,122.4],[46.1,154.4]],{padding:[3,3],animate:false})}
reset();
const placeTags=L.layerGroup().addTo(map);
places.forEach(([name,y,x],i)=>{
 const b=document.createElement("option");b.textContent=name;b.value=i;$("places").append(b);
 if(i)L.marker([y,x],{interactive:false,keyboard:false,icon:L.divIcon({className:"place-pin",html:"<span>"+name+"</span>",iconSize:[44,17]})}).addTo(placeTags);
});
$("places").onchange=e=>{
 cancelDetail();
 const i=Number(e.target.value),[name,y,x]=places[i];e.target.value="";
 if(!i){chooseSource("analysis");reset();return}
 if(data?.key!=="analysis")chooseSource("analysis",false);
 map.setView([y,x],8,{animate:false});
};
const icon=(style,html)=>L.divIcon({className:style,html,iconSize:[54,23],iconAnchor:[27,11]});
const using=k=>$(k).getAttribute("aria-pressed")==="true";
function toggle(k,cb){$(k).onclick=()=>{$(k).setAttribute("aria-pressed",String(!using(k)));cb()}}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function shade(v,low,high,p){return p[clamp(Math.floor((v-low)/(high-low)*p.length),0,p.length-1)]}
function limits(){return mode==="sst"?(bandScale||data.scale):[-3,3]}
function localScale(){
 if(data.key==="analysis"||mode!=="sst")return null;
 const bounds=map.getBounds().pad(.12);
 const list=grid.flatMap((v,i)=>finite(v)&&bounds.contains(locate(i))?[v]:[]).sort((a,b)=>a-b);
 if(list.length<3)return data.scale;
 const lo=Math.floor(list[Math.floor((list.length-1)*.08)]),hi=Math.ceil(list[Math.ceil((list.length-1)*.92)]);
 const mid=Math.round((lo+hi)/2);return hi-lo>=4?[lo,hi]:[mid-2,mid+2];
}
function lands(g=landGeom){return !g?[]:g.type==="MultiPolygon"?g.coordinates:g.type==="Polygon"?[g.coordinates]:[]}
function inRing(lon,lat,ring){let b=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [x,y]=ring[i],[u,v]=ring[j];if((y>lat)!==(v>lat)&&lon<(u-x)*(lat-y)/(v-y)+x)b=!b}return b}
function onLand(lat,lon){return landIndex.some(({poly,b})=>lon>=b[0]&&lon<=b[1]&&lat>=b[2]&&lat<=b[3]&&inRing(lon,lat,poly[0])&&!poly.slice(1).some(r=>inRing(lon,lat,r)))}
function concealOverview(){return data?.key==="analysis"&&map.getZoom()>=7.5}
function dataBounds(d){
 const h=d.step/2;return L.latLngBounds([d.lat-h,d.lon-h],[d.lat+(d.h-.5)*d.step,d.lon+(d.w-.5)*d.step]);
}
function focusBounds(){
 const b=map.getBounds(),c=map.getCenter(),x=Math.min(.43,(b.getEast()-b.getWest())*.43),y=Math.min(.43,(b.getNorth()-b.getSouth())*.43);
 return L.latLngBounds([Math.max(20.001,c.lat-y),Math.max(122.001,c.lng-x)],[Math.min(46.599,c.lat+y),Math.min(154.799,c.lng+x)]);
}
function fitsFocus(d){return d?.key==="detail"&&inDomain(map.getCenter())&&dataBounds(d).contains(focusBounds())}
function inDomain(c){return c.lat>=20&&c.lat<=46.6&&c.lng>=122&&c.lng<=154.8}
function concealDetail(){return data?.key==="detail"&&!fitsFocus(data)}
function shouldDraw(){return !!data&&!concealOverview()&&!concealDetail()}
function hideOutOfViewSelection(){
 if(selected&&!map.getBounds().contains(selected)){
  selected=null;marked?.remove();marked=null;
  $("value").textContent="海をタップ";$("detail").textContent="今見ている範囲の水温を確認";
 }
}

function setLegend(){
 const [a,b]=limits(),colors=mode==="sst"?palette:deltaPalette;
 $("ramp").style.background="linear-gradient(90deg,"+colors.map((x,i)=>x+" "+(100*i/colors.length)+"% "+(100*(i+1)/colors.length)+"%").join(",")+")";
 $("ticks").replaceChildren(...[a,Math.round((a+b)/2),b].map((v,i)=>{const el=document.createElement("span");el.textContent=(i===0?"≤":i===2?"≥":"")+(mode!=="sst"&&v>0?"+":"")+v+"℃";return el}));
}
function bandLimits(){const lo=$("lo").valueAsNumber,hi=$("hi").valueAsNumber;return finite(lo)&&finite(hi)&&lo<=hi&&lo>=-3&&hi<=45?[lo,hi]:null}
function asNum(v){return finite(v)?v/100:null}
function which(day){return data.frames.find(f=>f.day===day)}
function prior(f){const n=mode==="d1"?1:7;return which(new Date(date(f.day)-n*DAY).toISOString().slice(0,10))}
function validColor(v){const ba=bandLimits(),show=mode!=="sst"||!using("band")||!ba||(v>=ba[0]&&v<=ba[1]);return show}
function index(y,x){
 if(!data)return -1;const i=Math.floor((y-data.lat)/data.step+.5),j=Math.floor((x-data.lon)/data.step+.5);
 return i>=0&&j>=0&&i<data.h&&j<data.w?i*data.w+j:-1;
}
function locate(k){return [norm(data.lat+Math.floor(k/data.w)*data.step),norm(data.lon+(k%data.w)*data.step)]}
function valueAt(pos){
 if(!data||!pos)return;
 const i=index(pos.lat,pos.lng),v=i<0?null:grid[i],v0=i<0?null:asNum(data.frames[idx].v[i]);
 const reason=(concealOverview()||concealDetail())?"この縮尺は周辺の詳細を確認":onLand(pos.lat,pos.lng)?"陸地（簡易海岸線）":!finite(v)?(i<0?"表示範囲の外":"欠測、または比較元なし"):"";
 $("value").textContent=reason?"水温なし":(mode==="sst"?v.toFixed(1):sign(v))+" ℃";
 const title=reason||(mode==="sst"?(data.key==="analysis"?"区画の海面平均":"海面解析／観測の格子値"):"差分 ／ 水温 "+v0.toFixed(1)+"℃");
 $("detail").textContent=title+" ／ "+pos.lat.toFixed(3)+", "+pos.lng.toFixed(3);
}
map.on("click",e=>{selected=e.latlng;if(marked)marked.remove();marked=L.circleMarker(selected,{radius:6,color:"#fff",weight:2,fillColor:"#081722",fillOpacity:1,interactive:false}).addTo(map);valueAt(selected)});
function raster(){
 if(overlay)overlay.remove();overlay=null;if(!shouldDraw())return;
 const cv=document.createElement("canvas");cv.width=data.w;cv.height=data.h;
 const ctx=cv.getContext("2d"),[a,b]=limits(),p=mode==="sst"?palette:deltaPalette;
 grid.forEach((v,i)=>{if(!finite(v)||!validColor(v))return;
  ctx.fillStyle=shade(v,a,b,p);ctx.fillRect(i%data.w,data.h-1-Math.floor(i/data.w),1,1)});
 const h=data.step/2;
 const bounds=[[data.lat-h,data.lon-h],[data.lat+(data.h-.5)*data.step,data.lon+(data.w-.5)*data.step]];
 // Match Web Mercator vertical geometry rather than stretching a latitude raster linearly.
 const warped=document.createElement("canvas"),wc=warped.getContext("2d");
 warped.width=data.w*4;warped.height=data.h*4;wc.imageSmoothingEnabled=false;
 const merc=y=>Math.log(Math.tan(Math.PI/4+y*Math.PI/360)),south=merc(bounds[0][0]),north=merc(bounds[1][0]);
 for(let y=0;y<data.h;y++){const top=Math.round((north-merc(bounds[1][0]-y*data.step))/(north-south)*warped.height),bot=Math.round((north-merc(bounds[1][0]-(y+1)*data.step))/(north-south)*warped.height);
  wc.drawImage(cv,0,y,data.w,1,0,top,warped.width,bot-top);}
 // Clip the tint with a simplified land outline without adding coastal temperatures.
 wc.globalCompositeOperation="destination-out";
 for(const poly of lands()){
  wc.beginPath();
  for(const ring of poly){ring.forEach(([lon,lat],i)=>{
   const x=(lon-bounds[0][1])/(bounds[1][1]-bounds[0][1])*warped.width,y=(north-merc(lat))/(north-south)*warped.height;
   if(i===0)wc.moveTo(x,y);else wc.lineTo(x,y);
  });wc.closePath()}
  wc.fill("evenodd");
 }
 overlay=L.imageOverlay(warped.toDataURL(),bounds,{opacity:data.key==="analysis"?.56:.38,className:"sst",interactive:false,zIndex:120}).addTo(map);
}
function decorations(){
 labs.clearLayers();contours.clearLayers();if(!shouldDraw())return;
 const z=map.getZoom(),step=Math.max(1,Math.ceil(84/(256*2**z*data.step/360)));
 if(using("numbers")){
  const bounds=map.getBounds().pad(.04);
  for(let y=Math.floor(step/2);y<data.h;y+=step)for(let x=Math.floor(step/2);x<data.w;x+=step){
   const i=y*data.w+x,v=grid[i],pt=locate(i);
   if(!finite(v)||!validColor(v)||!bounds.contains(pt)||onLand(...pt))continue;
   L.marker(pt,{icon:icon("num","<span>"+(mode==="sst"?v.toFixed(1):sign(v))+"°</span>"),interactive:false}).addTo(labs);
  }
 }
 if(mode!=="sst"||!using("contour"))return;
 let segments=[],strong=[];const jump=z<10?2:1;
 function edge(i,j,dir){
  const v=grid[i],w=grid[j];if(!finite(v)||!finite(w)||onLand(...locate(i))||onLand(...locate(j)))return;
  const tier=Math.floor(v/jump)!==Math.floor(w/jump);if(!tier&&Math.abs(v-w)<.8)return;
  const [y,x]=locate(i),h=data.step/2;
  const seg=dir==="east"?[[y-h,x+h],[y+h,x+h]]:[[y+h,x-h],[y+h,x+h]];
  if(Math.abs(v-w)>=.8)strong.push(seg);else if(tier)segments.push(seg);
 }
 for(let y=0;y<data.h;y++)for(let x=0;x<data.w;x++){const i=y*data.w+x;if(x+1<data.w)edge(i,i+1,"east");if(y+1<data.h)edge(i,i+data.w,"north")}
 if(segments.length)L.polyline(segments,{weight:1.2,color:"#ecffef",opacity:.85,interactive:false}).addTo(contours);
 if(strong.length)L.polyline(strong,{weight:2.4,color:"#172f3e",opacity:.94,interactive:false}).addTo(contours);
}
function onSettled(){
 if(!data)return;
 hideOutOfViewSelection();clearTimeout(previewTimer);
 if(map.getZoom()<7.5&&data.key==="detail")chooseSource("analysis",false);else render();
 showStations();
 if(data.key==="satellite"||map.getZoom()<7.5||!inDomain(map.getCenter())){
  if(detailJob)cancelDetail();
  return;
 }
 if(fitsFocus(data)){if(detailJob&&!dataBounds(detailJob.target).contains(focusBounds()))cancelDetail();return;}
 if(detailJob&&dataBounds(detailJob.target).contains(focusBounds()))return;
 if(detailJob)cancelDetail();
 previewTimer=setTimeout(()=>void showDetail(true),300);
}
map.on("movestart",()=>clearTimeout(previewTimer));
map.on("moveend",onSettled);
new ResizeObserver(([entry])=>{
 const {width,height}=entry.contentRect;
 if(width===layoutWidth&&height===layoutHeight)return;
 layoutWidth=width;layoutHeight=height;cancelAnimationFrame(resizeFrame);
 resizeFrame=requestAnimationFrame(()=>map.invalidateSize({animate:false,pan:true,debounceMoveend:true}));
}).observe($("map"));
function showStations(){
 stations.clearLayers();$("stations").replaceChildren();
 obs.forEach(o=>{
  const s=document.createElement("li"),a=document.createElement("a");a.textContent=o.name;a.href=o.url;a.rel="noopener";a.target="_blank";
  const display=o.temp.toFixed(1)+"℃ ／ "+local(o.time)+" JST ／ "+o.depth;
  s.append(a,document.createTextNode(" "+display));$("stations").append(s);
  if(using("obs")&&map.getZoom()>=8){
   const panel=document.createElement("div");const h=document.createElement("b");h.textContent=o.name+"・現地観測";
   panel.append(h,document.createElement("br"),document.createTextNode(display),document.createElement("br"),a.cloneNode(true));
   L.marker([o.lat,o.lon],{title:o.name+" 現地観測",icon:icon("station-icon","<span>● "+o.temp.toFixed(1)+"°</span>"),zIndexOffset:400}).bindPopup(panel).addTo(stations);
  }
 });
}
function render(){
 if(!data)return;
 $("detailMap").hidden=data.key==="satellite"||map.getZoom()<7.5;
 const f=data.frames[idx],g=mode==="sst"?null:prior(f);grid=f.v.map((v,i)=>!finite(v)?null:mode==="sst"?asNum(v):finite(g?.v[i])?asNum(v-g.v[i]):null);
 $("time").textContent=data.key!=="satellite"?f.day+" 日別解析":local(f.time)+" JST";
 $("kind").textContent=(concealOverview()||concealDetail())?"周辺の詳細表示":data.key==="detail"?"周辺 約5km":data.key==="satellite"?"衛星 約2km":"全国 約25km";
 if(!$("detailMap").disabled)$("fresh").textContent=(concealOverview()||concealDetail())?"移動先の水温を確認中":mode!=="sst"?"同じ格子・同じ系列の差":data.key==="detail"?"色目盛は表示海域に合わせて変化":data.key==="analysis"?"海を選ぶと周辺の約5km解析へ":"衛星の欠測は補いません";
 $("dayLabel").textContent=f.day+" ／ "+(idx+1)+" / "+data.frames.length;$("older").disabled=idx===0;$("newer").disabled=idx===data.frames.length-1;
 const both=grid.filter(finite).length;
 const note=mode==="sst"?(data.key==="analysis"?"全国は約25kmの海面平均。拡大すると約5kmを取得。港内の実測ではありません。":data.note)+(!both?" この日は有効値なし。日付を切り替えるか広域解析へ。":"")+(using("contour")?" 線は隣接格子の温度境界、濃線は差0.8℃以上。":"")+(using("band")&&!bandLimits()?" 水温帯の上下限を確認。":""):!g?"比較日が未取得です。別の日付の値で埋めません。":both?"同じ時刻帯・同じ格子で両日データがある地点のみ。":"両日とも有効な格子なし。";
 $("layerNote").textContent=note;
 $("band").disabled=mode!=="sst";$("contour").disabled=mode!=="sst";$("bandBox").hidden=mode!=="sst"||!using("band");
 bandScale=localScale();$("key").style.visibility=(concealOverview()||concealDetail())?"hidden":"visible";setLegend();raster();decorations();valueAt(selected);
}
function schema(d){
 return d&& ["lat","lon","step","w","h"].every(k=>finite(d[k]))&& Array.isArray(d.scale)&&d.scale.length===2&&d.scale.every(finite)&&d.w>0&&d.h>0&&d.step>0&&Number.isInteger(d.w)&&Number.isInteger(d.h)&&d.w*d.h<=50000&&Array.isArray(d.frames)&&d.frames.length>0&&d.frames.every(f=>/^\d{4}-\d{2}-\d{2}$/.test(f.day)&&finite(Date.parse(f.time))&&f.v.length===d.w*d.h&&f.v.every(v=>v===null||(Number.isInteger(v)&&v>=-300&&v<=4500)));
}
function chooseSource(key,refit=true){
 const layer=layers?.find(x=>x.key===key);if(!layer)return;
 const changed=data?.key!==key;
 data=layer;idx=layer.frames.length-1;$("day").max=idx;$("day").value=idx;
 for(const el of document.querySelectorAll("[data-source]"))el.setAttribute("aria-pressed",String(el.dataset.source===key));
 if(refit&&changed)reset(key==="satellite");render();
}
async function readBundle(){
 try{
  const res=await fetch("../japan/data.json.gz");if(!res.ok)throw Error("http");
  const bundle=await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).json();
  if(!Array.isArray(bundle.sources)||!bundle.sources.every(schema))throw Error("data");
  layers=bundle.sources;obs=bundle.observations||[];showStations();chooseSource("analysis");
 }catch(e){$("fresh").textContent="保存データを読み込めません。接続を確認して再読み込みしてください。"}
}
const liveBase="https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km.csv?CRW_SST";
function unpackCRW(raw,prior){
 const rows=raw.trim().split(/\r?\n/);if(rows[0]!=="time,latitude,longitude,CRW_SST"||!rows[1].endsWith(",Celsius"))throw Error("header");
 const by=new Map(),W=prior.w,H=prior.h;
 for(const line of rows.slice(2)){
  const [t,ys,xs,vs]=line.split(","),y=+ys,x=+xs,v=vs==="NaN"?null:Math.round(Number(vs)*100);
  if(!/^\d{4}-\d{2}-\d{2}T12:00:00Z$/.test(t)||!finite(y)||!finite(x)||vs===""||(v!==null&&!finite(v)))throw Error("row");
  const i=Math.round((y-prior.lat)/prior.step),j=Math.round((x-prior.lon)/prior.step);
  if(i<0||i>=H||j<0||j>=W||Math.abs(y-prior.lat-i*prior.step)>1e-4||Math.abs(x-prior.lon-j*prior.step)>1e-4)throw Error("bounds");
  if(!by.has(t))by.set(t,new Array(W*H));
  const f=by.get(t),k=i*W+j;if(k in f)throw Error("duplicate");f[k]=v;
 }
 const frames=[...by.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([time,v])=>({time,day:time.slice(0,10),v:Array.from(v)}));
 const layer={...prior,frames,fetched:new Date().toISOString()};
 if(frames.length<8||!schema(layer)||!frames.at(-1).v.some(finite))throw Error("coverage");
 return layer;
}
const spatialCache=new Map();
let detailRun=0;
function unlockDetail(){
 $("detailMap").disabled=false;$("detailMap").textContent="周辺を再取得";
}
function cancelDetail(){
 clearTimeout(previewTimer);detailRun++;
 if(detailJob)detailJob.ctl.abort();detailJob=null;unlockDetail();
}
async function showDetail(auto=false){
 if(!layers||map.getZoom()<7.5||data.key==="satellite"||!inDomain(map.getCenter()))return;
 if(auto&&fitsFocus(data))return;
 if(detailJob){
  if(auto&&dataBounds(detailJob.target).contains(focusBounds()))return;
  cancelDetail();
 }
 const c=map.getCenter(),b=map.getBounds(),wanted=data.frames[idx]?.day;
 const span=Math.min(.76,Math.max(.30,(b.getEast()-b.getWest())/2)),sh=Math.min(.76,Math.max(.30,(b.getNorth()-b.getSouth())/2));
 const snap=x=>.025+Math.round((x-.025)/.05)*.05;
 const lon=snap(clamp(c.lng-span,122.025,154.425)),lat=snap(clamp(c.lat-sh,20.025,46.225));
 const east=snap(clamp(c.lng+span,lon+.30,154.775)),north=snap(clamp(c.lat+sh,lat+.30,46.575));
 const w=Math.round((east-lon)/.05)+1,h=Math.round((north-lat)/.05)+1;
 const key=[lat,lon,w,h].map(x=>x.toFixed(3)).join("/");
 const target={key:"detail",kind:"NOAA 詳細解析",resolution:"0.05°・約5 km",lat,lon,w,h,step:.05,scale:[0,30],note:"周辺の約5km解析。港内の実測ではありません。"};
 const t=++detailRun,ctl=new AbortController();
 const job={target,ctl};detailJob=job;
 const valid=()=>t===detailRun&&detailJob===job&&map.getZoom()>=7.5&&data.key!=="satellite";
 const accept=d=>valid()&&fitsFocus(d);
 function display(d){
  data=d;idx=d.frames.findIndex(f=>f.day===wanted);if(idx<0)idx=d.frames.length-1;
  $("day").max=d.frames.length-1;$("day").value=idx;
  document.querySelector('[data-source="analysis"]').setAttribute("aria-pressed","false");
 }
 let failure=false,paint=false,tm;
 try{
  if(auto&&c.lat>=35.2&&c.lat<=37.7&&c.lng>=133.8&&c.lng<=137.4){
   if(!regionalPromise)regionalPromise=fetch("../wide/data.json.gz").then(r=>{if(!r.ok)throw Error("http");return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).json()}).then(d=>{const a=d.sources?.find(x=>x.key==="analysis");if(!schema(a))throw Error("schema");return {...a,key:"detail",kind:"NOAA 保存解析",scale:[0,30],note:"近畿・北陸周辺の保存済み約5km解析。「周辺を再取得」でオンライン照会。港内の実測ではありません。"}}).catch(()=>null);
   regionalBundle=await regionalPromise;if(!valid())return;
   if(accept(regionalBundle)){display(regionalBundle);paint=true;return;}
  }
  if(auto){const hit=[...spatialCache.values()].reverse().find(fitsFocus);if(hit&&accept(hit)){display(hit);paint=true;return;}}
  $("detailMap").disabled=true;$("detailMap").textContent="取得中…";$("fresh").textContent="移動先の約5kmを取得中…";
  tm=setTimeout(()=>ctl.abort(),15000);
  const q="[last-9:last][("+north.toFixed(3)+"):("+lat.toFixed(3)+")][("+lon.toFixed(3)+"):("+east.toFixed(3)+")]";
  const rsp=await fetch(liveBase+encodeURI(q),{signal:ctl.signal});if(!rsp.ok)throw Error("http");
  const d=unpackCRW(await rsp.text(),target);
  if(!valid())return;
  if(spatialCache.size>=4)spatialCache.delete(spatialCache.keys().next().value);spatialCache.set(key,d);
  if(accept(d)){display(d);paint=true;}
 }catch(e){if(valid())failure=true;}
 finally{
  clearTimeout(tm);
  if(detailJob===job){
   detailJob=null;unlockDetail();
   if(paint)render();
   else if(failure)$("fresh").textContent="移動先の水温を取得できません。「周辺を再取得」でやり直せます。";
   else if(t===detailRun&&!fitsFocus(data))onSettled();
  }
 }
}
$("day").oninput=e=>{idx=+e.target.value;render()};$("older").onclick=()=>{$("day").value=--idx;render()};$("newer").onclick=()=>{$("day").value=++idx;render()};
for(const el of document.querySelectorAll("[data-mode]"))el.onclick=()=>{mode=el.dataset.mode;for(const b of document.querySelectorAll("[data-mode]"))b.setAttribute("aria-pressed",String(b===el));render()};
for(const el of document.querySelectorAll("[data-source]"))el.onclick=()=>{cancelDetail();chooseSource(el.dataset.source)};
toggle("contour",render);toggle("numbers",decorations);toggle("band",render);toggle("obs",showStations);
$("hi").oninput=$("lo").oninput=render;$("reload").onclick=()=>{cancelDetail();chooseSource("analysis");reset()};$("detailMap").onclick=()=>void showDetail();
readBundle();
