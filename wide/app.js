"use strict";
const $=s=>document.getElementById(s);
const places=[["全体"],["鳥取",35.536,134.202],["兵庫北部",35.656,134.632],["丹後",35.778,135.192],["舞鶴",35.506,135.335],["内浦",35.517,135.480],["音海",35.541,135.505],["小浜",35.521,135.695],["常神",35.637,135.829],["越前",35.929,135.984],["加賀",36.379,136.295],["能登",37.448,137.091]];
const map=L.map("map",{minZoom:6,maxZoom:14,zoomControl:false,maxBounds:[[34.2,132.6],[38.7,138.8]],maxBoundsViscosity:.8});
const tile=L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",{attribution:'<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a>',maxZoom:14,noWrap:true});
tile.addTo(map);
let coastFallback,tilesSeen=false;
const coastPane=map.createPane("coastFallback");coastPane.style.zIndex="413";coastPane.style.pointerEvents="none";
const fallbackAttr='<a href="https://www.naturalearthdata.com/"><span>簡易海岸線：Natural Earth</span></a>';
tile.on("tileload",()=>{tilesSeen=true;if(coastFallback?.remove){coastFallback.remove();map.attributionControl.removeAttribution(fallbackAttr)}});
fetch("coast.json").then(r=>{if(!r.ok)throw Error("coast");return r.json()}).then(g=>{
 coastFallback=L.geoJSON(g,{pane:"coastFallback",interactive:false,color:"#738989",weight:1.2,fillColor:"#e2e9e0",fillOpacity:1});
 setTimeout(()=>{if(!tilesSeen){coastFallback.addTo(map);map.attributionControl.addAttribution(fallbackAttr)}},1100);
}).catch(()=>{});
L.control.zoom({position:"topleft"}).addTo(map);L.control.scale({imperial:false}).addTo(map);
const labs=L.layerGroup().addTo(map), contours=L.layerGroup().addTo(map), stations=L.layerGroup().addTo(map);
const palette=["#303c9d","#186dc0","#1b9dbd","#3fc394","#b1d55b","#f5ca4a","#ef8b40","#d55537","#a3223f"];
const deltaPalette=["#3155b5","#398dc4","#9ed9e3","#eef5f1","#ffd2a7","#e7894b","#ab3037"];
let data,layers,obs=[],idx=0,mode="sst",grid=[],overlay,marked,selected,busy=false;
const DAY=864e5, date=s=>Date.parse(s.slice(0,10)+"T00:00Z"), finite=Number.isFinite, sign=v=>((v>0?"+":"")+v.toFixed(1));
const local=v=>new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(v));
const norm=v=>Math.round(v*1e5)/1e5;
function reset(satellite=false){map.fitBounds(satellite?[[35.39,135.03],[36.02,136.08]]:[[35.38,133.72],[37.63,137.55]],{padding:[5,5],animate:false})}
reset();
places.forEach(([name,y,x],i)=>{
 const b=document.createElement("button");b.textContent=name;b.onclick=()=>{if(!i)reset(data?.key==="satellite");else map.setView([y,x],12,{animate:false});};$("places").append(b);
 if(i)L.marker([y,x],{interactive:false,icon:L.divIcon({className:"place-pin",html:"<span>"+name+"</span>",iconSize:[40,17]})}).addTo(map);
});
const icon=(style,html)=>L.divIcon({className:style,html,iconSize:[54,23],iconAnchor:[27,11]});
const using=k=>$(k).getAttribute("aria-pressed")==="true";
function toggle(k,cb){$(k).onclick=()=>{$(k).setAttribute("aria-pressed",String(!using(k)));cb()}}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function shade(v,low,high,p){return p[clamp(Math.floor((v-low)/(high-low)*p.length),0,p.length-1)]}
function limits(){return mode==="sst"?data.scale:[-3,3]}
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
 if(!data||!pos)return;const i=index(pos.lat,pos.lng),v=i<0?null:grid[i],v0=i<0?null:asNum(data.frames[idx].v[i]);
 $("value").textContent=!finite(v)?"データなし":(mode==="sst"?v.toFixed(1):sign(v))+" ℃";
 const title=!finite(v)?(i<0?"対象海域の外":"欠測・陸地、または比較元なし"):(mode==="sst"?"元格子の値":"差分 ／ 水温 "+v0.toFixed(1)+"℃");
 $("detail").textContent=title+" ／ "+pos.lat.toFixed(3)+", "+pos.lng.toFixed(3);
}
map.on("click",e=>{selected=e.latlng;if(marked)marked.remove();marked=L.circleMarker(selected,{radius:6,color:"#fff",weight:2,fillColor:"#081722",fillOpacity:1,interactive:false}).addTo(map);valueAt(selected)});
function raster(){
 const cv=document.createElement("canvas");cv.width=data.w;cv.height=data.h;
 const ctx=cv.getContext("2d"),[a,b]=limits(),p=mode==="sst"?palette:deltaPalette;
 grid.forEach((v,i)=>{if(!finite(v)||!validColor(v))return;
  ctx.fillStyle=shade(v,a,b,p);ctx.fillRect(i%data.w,data.h-1-Math.floor(i/data.w),1,1)});
 const h=data.step/2;
 const bounds=[[data.lat-h,data.lon-h],[data.lat+(data.h-.5)*data.step,data.lon+(data.w-.5)*data.step]];
 // Match Web Mercator vertical geometry rather than stretching a latitude raster linearly.
 const warped=document.createElement("canvas"),wc=warped.getContext("2d");
 warped.width=data.w;warped.height=data.h*4;wc.imageSmoothingEnabled=false;
 const merc=y=>Math.log(Math.tan(Math.PI/4+y*Math.PI/360)),south=merc(bounds[0][0]),north=merc(bounds[1][0]);
 for(let y=0;y<data.h;y++){const top=Math.round((north-merc(bounds[1][0]-y*data.step))/(north-south)*warped.height),bot=Math.round((north-merc(bounds[1][0]-(y+1)*data.step))/(north-south)*warped.height);
  wc.drawImage(cv,0,y,data.w,1,0,top,data.w,bot-top);}
 if(overlay)overlay.remove();overlay=L.imageOverlay(warped.toDataURL(),bounds,{opacity:.76,className:"sst",interactive:false,zIndex:120}).addTo(map);
}
function decorations(){
 labs.clearLayers();contours.clearLayers();if(!data)return;
 const z=map.getZoom(),step=Math.max(1,Math.ceil(84/(256*2**z*data.step/360)));
 if(using("numbers")){
  const bounds=map.getBounds().pad(.04);
  for(let y=Math.floor(step/2);y<data.h;y+=step)for(let x=Math.floor(step/2);x<data.w;x+=step){
   const i=y*data.w+x,v=grid[i],pt=locate(i);
   if(!finite(v)||!validColor(v)||!bounds.contains(pt))continue;
   L.marker(pt,{icon:icon("num","<span>"+(mode==="sst"?v.toFixed(1):sign(v))+"°</span>"),interactive:false}).addTo(labs);
  }
 }
 if(mode!=="sst"||!using("contour"))return;
 let segments=[],strong=[];const jump=z<10?2:1;
 function edge(i,j,dir){
  const v=grid[i],w=grid[j];if(!finite(v)||!finite(w))return;
  const tier=Math.floor(v/jump)!==Math.floor(w/jump);if(!tier&&Math.abs(v-w)<.8)return;
  const [y,x]=locate(i),h=data.step/2;
  const seg=dir==="east"?[[y-h,x+h],[y+h,x+h]]:[[y+h,x-h],[y+h,x+h]];
  if(Math.abs(v-w)>=.8)strong.push(seg);else if(tier)segments.push(seg);
 }
 for(let y=0;y<data.h;y++)for(let x=0;x<data.w;x++){const i=y*data.w+x;if(x+1<data.w)edge(i,i+1,"east");if(y+1<data.h)edge(i,i+data.w,"north")}
 if(segments.length)L.polyline(segments,{weight:1.2,color:"#ecffef",opacity:.85,interactive:false}).addTo(contours);
 if(strong.length)L.polyline(strong,{weight:2.4,color:"#172f3e",opacity:.94,interactive:false}).addTo(contours);
}
map.on("moveend",decorations);
function showStations(){
 stations.clearLayers();$("stations").replaceChildren();
 obs.forEach(o=>{
  const s=document.createElement("li"),a=document.createElement("a");a.textContent=o.name;a.href=o.url;a.rel="noopener";a.target="_blank";
  const display=o.temp.toFixed(1)+"℃ ／ "+local(o.time)+" JST ／ "+o.depth;
  s.append(a,document.createTextNode(" "+display));$("stations").append(s);
  if(using("obs")){
   const panel=document.createElement("div");const h=document.createElement("b");h.textContent=o.name+"・現地観測";
   panel.append(h,document.createElement("br"),document.createTextNode(display),document.createElement("br"),a.cloneNode(true));
   L.marker([o.lat,o.lon],{title:o.name+" 現地観測",icon:icon("station-icon","<span>● "+o.temp.toFixed(1)+"°</span>"),zIndexOffset:400}).bindPopup(panel).addTo(stations);
  }
 });
}
function render(){
 if(!data)return;
 const f=data.frames[idx],g=mode==="sst"?null:prior(f);grid=f.v.map((v,i)=>!finite(v)?null:mode==="sst"?asNum(v):finite(g?.v[i])?asNum(v-g.v[i]):null);
 $("time").textContent=data.key==="analysis"?f.day+" 日別解析":local(f.time)+" JST";
 $("kind").textContent=data.kind+" · "+data.resolution;
 $("fresh").textContent="保存データ "+local(data.fetched)+" JST"+(Date.now()-Date.parse(f.time)>3*DAY?" ／ 3日以上前のデータ":"");
 $("dayLabel").textContent=f.day+" ／ "+(idx+1)+" / "+data.frames.length;$("older").disabled=idx===0;$("newer").disabled=idx===data.frames.length-1;
 const both=grid.filter(finite).length;
 const note=mode==="sst"?data.note+(!both?" この日は有効値なし。日付を切り替えるか広域解析へ。":"")+(using("contour")?" 線は隣接格子の温度境界、濃線は差0.8℃以上。":"")+(using("band")&&!bandLimits()?" 水温帯の上下限を確認。":""):!g?"比較日が未取得です。別の日付の値で埋めません。":both?"同じ時刻帯・同じ格子で両日データがある地点のみ。":"両日とも有効な格子なし。";
 $("layerNote").textContent=note;
 $("band").disabled=mode!=="sst";$("contour").disabled=mode!=="sst";$("bandBox").hidden=mode!=="sst"||!using("band");
 setLegend();raster();decorations();valueAt(selected);
}
function schema(d){
 return d&& ["lat","lon","step","w","h"].every(k=>finite(d[k]))&& Array.isArray(d.scale)&&d.scale.length===2&&d.scale.every(finite)&&d.w>0&&d.h>0&&d.step>0&&Number.isInteger(d.w)&&Number.isInteger(d.h)&&d.w*d.h<=50000&&Array.isArray(d.frames)&&d.frames.length>0&&d.frames.every(f=>/^\d{4}-\d{2}-\d{2}$/.test(f.day)&&finite(Date.parse(f.time))&&f.v.length===d.w*d.h&&f.v.every(v=>v===null||(Number.isInteger(v)&&v>=-300&&v<=4500)));
}
function chooseSource(key){
 const layer=layers?.find(x=>x.key===key);if(!layer)return;
 if(data?.key!==key)reset(key==="satellite");
 data=layer;idx=layer.frames.length-1;$("day").max=idx;$("day").value=idx;
 for(const el of document.querySelectorAll("[data-source]"))el.setAttribute("aria-pressed",String(el.dataset.source===key));
 render();
}
async function readBundle(){
 try{
  const res=await fetch("data.json.gz");if(!res.ok)throw Error("http");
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
async function updateLatest(show=true){
 if(busy||!layers)return;busy=true;$("reload").disabled=true;
 const prior=layers.find(x=>x.key==="analysis");
 $("fresh").textContent="NOAAの最新解析を確認中…";
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
 try{
  const q="[last-9:last][("+ (prior.lat+(prior.h-1)*prior.step).toFixed(3)+"):("+prior.lat.toFixed(3)+")][("+prior.lon.toFixed(3)+"):("+ (prior.lon+(prior.w-1)*prior.step).toFixed(3)+")]";
  const rsp=await fetch(liveBase+encodeURI(q),{signal:ctl.signal});if(!rsp.ok)throw Error("http");
  const fresh=unpackCRW(await rsp.text(),prior);
  if(fresh.frames.at(-1).day<prior.frames.at(-1).day)throw Error("older");
  layers[layers.indexOf(prior)]=fresh;
  if(show||data.key==="analysis")chooseSource("analysis");else render();
  if(show)$("fresh").textContent="NOAA確認 "+local(fresh.fetched)+" JST ／ 衛星・実測点とは別";
 }catch(e){$("fresh").textContent="最新解析を取得できません。保存済みデータを表示。"}
 finally{clearTimeout(timer);busy=false;$("reload").disabled=false;}
}
$("day").oninput=e=>{idx=+e.target.value;render()};$("older").onclick=()=>{$("day").value=--idx;render()};$("newer").onclick=()=>{$("day").value=++idx;render()};
for(const el of document.querySelectorAll("[data-mode]"))el.onclick=()=>{mode=el.dataset.mode;for(const b of document.querySelectorAll("[data-mode]"))b.setAttribute("aria-pressed",String(b===el));render()};
for(const el of document.querySelectorAll("[data-source]"))el.onclick=()=>chooseSource(el.dataset.source);
toggle("contour",render);toggle("numbers",decorations);toggle("band",render);toggle("obs",showStations);
$("hi").oninput=$("lo").oninput=render;$("reload").onclick=()=>void updateLatest();
readBundle().then(()=>{/* Wide live requests only on demand to keep mobile initial load light. */});
