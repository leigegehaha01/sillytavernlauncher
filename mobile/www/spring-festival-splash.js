// 羊年新春 · 三羊开泰 首屏动画（Canvas 像素风）
// 2027 年 1 月 1 日 — 2 月 20 日（正月十五）充值折扣活动
window.startSpringSplash = function startSpringSplash({ canvas, go, skip, onRecharge, onSkip } = {}) {
  if (!canvas) return { stop() {} }
  const offer = window.tavernSpring2027
  const c = canvas.getContext('2d')
  if (!c) return { stop() {} }
  const start = performance.now()
const {sin,cos,round,abs,max,min}=Math,tau=2*Math.PI
let W,H,u,x0,y0,seed
function resize(){
 const d=min(2,window.devicePixelRatio||1)
 W=canvas.width=round(innerWidth*d);H=canvas.height=round(innerHeight*d)
 u=min(W/820,H/1120);x0=W/2;y0=H/2-549*u
 if(go)Object.assign(go.style,{left:(x0-217*u)/d+'px',top:(y0+899*u)/d+'px',width:434*u/d+'px',height:102*u/d+'px'})
}
function rand(){return (seed=seed*16807%2147483647)/2147483647}
function rect(x,y,w,h,f){c.fillStyle=f;c.fillRect(x,y,w,h)}
function grad(y,h,...a){let g=c.createLinearGradient(0,y,0,y+h);a.forEach((v,i)=>g.addColorStop(i/(a.length-1),v));return g}
function glow(x,y,r,col){const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');rect(x-r,y-r,2*r,2*r,g)}
function group(x,y,s,fn){c.save();c.translate(x,y);c.scale(s,s);fn();c.restore()}
function txt(s,x,y,h,col,b=800,font='"PingFang SC","Microsoft YaHei",sans-serif'){
 c.fillStyle=col;c.font=b+' '+h+'px '+font;c.textAlign='center';c.textBaseline='middle';c.fillText(s,x,y)}
const gold='#ffc557',white='#fff3bf',dark='#491326'
function star(x,y,r,col){rect(x-r,y-r*.17,2*r,.34*r,col);rect(x-.17*r,y-r,.34*r,2*r,col);rect(x-r*.4,y-r*.4,r*.8,r*.8,col)}
function tile(x,y,w,h,k,col){rect(x+k,y,w-2*k,h,col);rect(x,y+k,w,h-2*k,col)}
function oval(x,y,r,h,f){for(let j=-h;j<=h;j++){let a=round(r*Math.sqrt(1-(j/(h+.3))**2));rect(x-a,y+j,a*2+1,1.04,f)}}
function lantern(x,y,s,t){
 group(x,y,s,()=>{c.rotate(.077*sin(t*2+x))
 glow(0,0,58,'#ff53188a');rect(-.6,-300,1.2,300,gold);rect(-1,15,2,23,gold);rect(-3,32,6,12,'#dd3230');rect(-3,31,6,2,gold)
 oval(0,0,17,20,'#6d1221');oval(0,0,16,19,'#dc2223');oval(0,0,12,19,'#ff532a')
 oval(0,0,7,19,'#ff8c34');for(let i of [-19,18]){tile(-9,i-2,19,5,1,'#70202a');rect(-8,i,17,2,gold)}
 for(let i of [-13,13])rect(-12,i,25,1,white)
 txt('福',0,0,16,'#fff5ad',800,'"Baoli SC","STXingkai","STKaiti","Kaiti SC","KaiTi",serif')})
}
function burst(x,y,s,t,color){
 const p=(t%2.8)/2.8
 if(p>.79)return
 group(x,y,s,()=>{c.globalAlpha=min(1,(.79-p)*3)
 glow(0,0,148,color+'33')
 for(let i=0;i<34;i++){
 const a=i*2.4,r=105+(i%5)*18
 for(let j=0;j<5;j++){
 const k=max(0,p-.017*j),v=r*(1-(1-k)**3)
 const X=round(cos(a)*v/4)*4,Y=round((sin(a)*v+k*k*120)/4)*4
 if(j===0&&i%5===0)star(X,Y,9,white)
 else rect(X,Y,j?4:7,j?4:7,j?color:i%3?white:color)
 }
 }})
}
function palace(x,y,size,n){
 group(x,y,size,()=>{
 for(let l=n-1;l>=0;l--){
 let b=-l*14,r=22-l*3
 rect(0,b-27,1,22,dark)
 rect(-r+7,b-13,r*2-14,16,'#310f26')
 for(let j=9-r;j<=r-10;j+=4){rect(j,b-9,2,7,'#a34237');rect(j,b-8,2,4,'#ffab4e')}
 for(let j=-r;j<=r;j++){
 let k=round(9*(1-abs(j/r))**2+4*(j/r)**10)
 rect(j,b-11-k,1.1,k+2,'#260e25');rect(j,b-12-k,1.1,1,'#cf6150')}
 for(let j of [-r+3,r-3]){rect(j,b-11,1,7,gold);rect(j-1,b-8,3,4,'#ff4928')}
 }})
}
function sky(t){
 seed=330
 const edge=W/2/u,top=-y0/u,base=(H-y0)/u
 rect(-edge,top,W/u,H/u,grad(top,base-top,'#170e32','#611538','#c53231','#79162b','#200e23'))
 glow(0,448,595,'#ff773caf')
 for(let i=0;i<160;i++){
 let x=(rand()*2-1)*edge,y=top+rand()*(base-top),r=rand()*5+1
 c.globalAlpha=.65+.33*sin(i+t*2);if(i%8)rect(x,y,r,r,gold);else star(x,y,2*r,white)}
 c.globalAlpha=1
 for(let d of [-1,1]){
 let x=min(edge*.77,765)*d
 burst(x,195+top*.45,1.3,t+(d>0?.88:.25),d>0?'#ff8661':'#ffbf48')
 burst(x*.88,431,.83,t+(d>0?.08:1.42),'#ffce71')
 lantern(d*edge*.88,top+239,3.7,t)
 lantern(d*edge*.68,top+130,2.15,t+.3)
 }
 for(let k=0;k<3;k++){
 for(let i=-edge;i<=edge;i+=7){
 let j=round((710+k*101+77*sin(i*.008+k*3)+38*sin(i*.02)+16*rand())/7)*7
 rect(i,j,7.1,base-j+1,['#8e20349a','#641630','#3b1329'][k])}}
 for(let d of [-1,1]){
 for(let j=0;j<edge-180;j+=128)palace(d*(edge-j),base-60-70*rand(),4+rand()*2,2)
 palace(d*max(edge*.8,454),base-187,7,5)
 }
 rect(-edge,base-270,edge*2,270,grad(base-270,270,'#210d2500','#180a20'))
 for(let j=0;j<80;j++){
 let x=(rand()*2-1)*edge,y=base-((rand()*1450+t*(19+rand()*38))%1450)
 if(abs(x)<340)continue
 if(j%6===0)group(x,y,1,()=>{c.rotate(t+j);tile(-5,-9,10,18,2,'#ffb441');rect(-3,-7,6,14,'#e75830')})
 else rect(x,y,4,5,'#ffd877')
 }
}
function sheep(x,y,s,t,i){
 const jump=max(0,sin(t*3.14159+i*.74))**3
 group(x,y-(i?31:16)*jump,s,()=>{
 const wool=i<0?'#ffe7ae':i>0?'#f6deec':'#fff4d4',shade=i>0?'#d49ead':'#e9ab76',ink='#451724',ear='#ff956f'
 const scarf=i<0?'#10736b':i>0?'#cd3747':'#c61921'
 for(let d of [-1,1]){
 tile(6*d-3,12+jump*d*2,6,6,1,ink);rect(6*d-2,12+jump*d*2,4,2,shade)}
 oval(0,7,12,9,ink);oval(0,7,11,8,shade);oval(0,7,10,7,wool)
 for(let d of [-1,1]){
 oval(16*d,-4,6,3,ink);oval(16*d,-4,5,2,ear)
 oval(16*d,-12,6,7,ink);oval(16*d,-12,5,6,'#cb6325');oval(16*d,-13,5,5,gold);oval(16*d,-12,3,4,'#9e3c21');oval(16*d,-12,2,3,'#ffb43c');rect(16*d-1,-13,2,3,'#8f341c')
 rect(16*d-2,-17,4,1,white)}
 tile(-10,4,21,6,2,ink);tile(-9,4,19,5,1,scarf);rect(-7,7,15,1,'#ff973e')
 for(let k of [0,1]){
 const f=k?wool:ink
 oval(0,-7,16-k,12-k,f)
 for(let j=0;j<10;j++){let a=j*tau/10;oval(round(13*cos(a)),round(-7+9*sin(a)),5-k,5-k,f)}
 }
 oval(0,-4,12,9,shade);oval(0,-4,11,8,'#ffd09a')
 for(let d of [-1,1]){
 oval(8*d,-2,2,1,'#ff866a')
 if((t+i*.14+5)%3.2<.15||i===1){rect(5*d-2,-5,5,1,ink);rect(5*d-1,-6,3,1,ink)}
 else{tile(5*d-1,-7,3,5,1,ink);rect(5*d-1,-7,1,1,white)}
 oval(d*10,7-3*jump,3,3,ink);oval(d*10,6-3*jump,2,2,wool)
 }
 rect(-1,-2,3,1,ink);rect(0,-1,1,2,ink);rect(-2,0,5,1,ink);rect(-3,-1,1,1,ink);rect(3,-1,1,1,ink)
 for(let j=-1;j<=1;j++){oval(j*6,-13+abs(j),4,4,shade);oval(j*6,-14+abs(j),4,4,wool);rect(j*6-2,-17+abs(j),4,1,'#fffdf1')}
 oval(0,10,3,3,ink);oval(0,10,2,2,gold);rect(-1,9,2,1,white);rect(0,11,1,1,ink)
 if(!i){
 tile(-9,-23,19,6,2,ink);tile(-8,-22,17,4,1,'#d42025');rect(-7,-19,15,1,gold)
 tile(-5,-26,11,6,2,'#9b1821');tile(-4,-26,9,5,1,'#ef3c23');rect(-3,-26,7,1,gold)
 oval(0,-21,2,2,gold);rect(-1,-22,3,3,'#14a59a')
 }else if(i===1){for(let j=0;j<5;j++)oval(10+round(3*cos(j*tau/5)),-14+round(3*sin(j*tau/5)),2,2,'#ec3351');oval(10,-14,2,2,gold)}
 })
}
function clouds(){
 for(let d of [-1,1])group(d*230,575,4,()=>{
 c.scale(d,1)
 for(let k=0;k<3;k++)for(let [x,y,r] of [[-45,6,13],[-29,5,14],[-12,1,13],[5,0,11],[22,-5,13],[35,0,9],[47,2,5]]){
 oval(x,y,r-k,round(r*.72)-k,['#992526','#ffcd60','#fff0ad'][k])}
 for(let j=0;j<45;j++)rect(22+round(cos(j*.28)*j*.18),-5+round(sin(j*.28)*j*.12),1.5,1.5,'#ffab47')
 })
}
function draw(t){
 c.setTransform(u,0,0,u,x0,y0);sky(t)
 glow(0,370,370,'#ffab4b72')
 group(0,413,5,()=>{oval(0,0,49,49,'#ffb444');oval(0,0,48,48,'#c52924');oval(0,0,46,46,'#ff7938')})
 for(let j=0;j<15;j++)rect(-220+(j%3)*12,330+j*14,440-j%4*15,3,'#ffb94e42')
 const label='酒 馆 启 动 器'
 c.font='800 30px "PingFang SC","Microsoft YaHei",sans-serif'
 {const tw=c.measureText(label).width
  for(let d of [-1,1]){star(d*(tw/2+34),74,8,gold);rect(d*(tw/2+94)-53,73,106,2,gold)}}
 txt(label,0,74,30,white)
 group(0,172,1+.035*sin(t*5)*Math.exp(-t*2),()=>{
 const f='"Baoli SC","STXingkai","STKaiti","Kaiti SC","KaiTi",serif'
 for(let [y,color] of [[11,'#480b1b'],[6,'#a53214'],[0,grad(-68,137,'#fffde2','#ffe082','#ffac3e')]])txt('三羊开泰',0,y,141,color,900,f)
 })
 for(let d of [-1,1])star(d*302,166,15+6*sin(t*4+d),white)
 tile(-238,254,476,62,9,'#631326');tile(-236,252,472,60,8,gold);tile(-233,255,466,54,7,'#af1721')
 txt(offer.phase() === 'preview' ? '羊年迎新春  ·  优惠预告' : '羊年迎新春  ·  充值享折扣',0,282,32,white)
 sheep(-223,475,5.3,t,-1);sheep(223,475,5.3,t,1);sheep(0,491,5.8,t,0);clouds()
 tile(-361,582,722,271,19,'#320c24');tile(-361,574,722,270,19,'#ffbc56');tile(-357,578,714,262,18,'#8c1c26');tile(-350,585,700,248,14,'#c86532')
 tile(-348,587,696,244,13,grad(587,244,'#a32324','#691027'))
 txt('多充值，多打折哦！',0,624,34,white)
 for(let d of [-1,1]){rect(261*d-48,623,96,2,gold);star(d*201,624,7,gold);rect(114*d,663,2,138,'#f59a4d99')}
 ;offer.thresholds.forEach((v,i)=>{
 let x=(i-1)*223
 txt('满 '+v,x,685,33,white)
 let a=String(offer.discounts[i])
 glow(x,752,115,'#ff902f35')
 txt(a,x-21,759,84,'#521021',900,'Arial,sans-serif')
 txt(a,x-21,753,84,grad(710,79,'#fffede','#ffd968','#ffa73b'),900,'Arial,sans-serif')
 txt('折',x+(i?70:38),763,36,gold)
 })
 star(310,718,12+5*sin(t*5),white)
 rect(-346,844,692,56,grad(844,56,'#3b102300','#3b1023ee','#3b1023ee','#3b102300'))
 txt('2027 年 1 月 1 日 01:00 — 2 月 20 日（正月十五）',0,875,26,'#ffe1a1',600)
 glow(0,946,247,'#ff912533')
 tile(-217,909,434,96,12,'#520e24');tile(-217,899,434,96,12,'#d25b1e');tile(-217,899,434,86,12,white);tile(-212,904,424,76,10,grad(904,76,'#ffeb91','#ffb22d'))
 c.save();c.beginPath();c.rect(-203,905,406,73);c.clip();c.transform(1,0,-.4,1,375,0);rect((t%2)*530-360,905,45,73,'#fff6c962');c.restore()
 txt('立即充值',0,942,45,'#681b19')
 for(let d of [-1,1])for(let j=0;j<5;j++)rect(d*(154+round(sin(t*4)*4)-abs(j-2)*6)-4,927+j*6,9,7,'#952a18')
 txt('单笔未满 200 无折扣，满额按最高档优惠',0,1040,26,'#ffd8b3',500)
}

  let raf = 0, stopped = false, skipFired = false
  const onGo = () => { if (onRecharge) onRecharge() }
  // 点击 / 触摸画面任意位置（「立即充值」按钮除外）即可跳过；
  // 同时监听 pointerdown 与 touchstart，兼容旧版 Android WebView，且不依赖 click 的合成延迟。
  const fireSkip = () => {
    if (skipFired) return
    skipFired = true
    if (onSkip) onSkip()
  }
  const onSkipTap = (e) => { if (e && e.stopPropagation) e.stopPropagation(); fireSkip() }
  const onCanvasTap = () => fireSkip()
  if (go) go.addEventListener('click', onGo)
  if (skip) {
    skip.addEventListener('click', onSkipTap)
    skip.addEventListener('pointerdown', onSkipTap)
    skip.addEventListener('touchstart', onSkipTap, { passive: true })
  }
  if (canvas) {
    canvas.addEventListener('pointerdown', onCanvasTap)
    canvas.addEventListener('touchstart', onCanvasTap, { passive: true })
  }
  window.addEventListener('resize', resize)
  resize()
  let paused = false
  const onVisibility = () => { paused = document.hidden }
  document.addEventListener('visibilitychange', onVisibility)
  const loop = (n) => {
    if (stopped) return
    if (!paused) draw((n - start) / 1000)
    raf = requestAnimationFrame(loop)
  }
  raf = requestAnimationFrame(loop)
  return {
    stop() {
      stopped = true
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('resize', resize)
      if (go) go.removeEventListener('click', onGo)
      if (skip) {
        skip.removeEventListener('click', onSkipTap)
        skip.removeEventListener('pointerdown', onSkipTap)
        skip.removeEventListener('touchstart', onSkipTap)
      }
      if (canvas) {
        canvas.removeEventListener('pointerdown', onCanvasTap)
        canvas.removeEventListener('touchstart', onCanvasTap)
      }
    },
  }
}
