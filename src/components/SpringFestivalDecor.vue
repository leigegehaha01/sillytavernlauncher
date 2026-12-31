<template>
  <div class="sf-decor" aria-hidden="true">
    <div class="sf-decor-lanterns"><i></i><i></i><i></i><i></i></div>
    <div class="sf-decor-fireworks"><i></i><i></i><i></i></div>
    <div class="sf-decor-sheep"><span>🐑</span><span>🐑</span><span>🐑</span><b>三羊开泰</b></div>
  </div>
</template>

<style>
/* 羊年新春内部装饰：灯笼 / 烟花 / 三羊开泰（不拦截任何操作） */
.sf-decor { position: fixed; inset: 0; z-index: 40; pointer-events: none; overflow: hidden; }
.sf-decor-lanterns i { position: absolute; top: -10px; width: 46px; height: 58px; border-radius: 20px 20px 18px 18px;
  background: linear-gradient(90deg, #a31212, #e2382e 45%, #a31212); border: 3px solid #f6c04a;
  box-shadow: 0 0 0 3px rgba(120,20,10,.45), 0 10px 22px rgba(0,0,0,.28); transform-origin: 50% 0;
  animation: sf-decor-sway 2.8s ease-in-out infinite alternate; }
.sf-decor-lanterns i::before { content: ""; position: absolute; left: 50%; top: -24px; width: 2px; height: 24px; background: #f6c04a; transform: translateX(-50%); }
.sf-decor-lanterns i::after { content: "福"; position: absolute; inset: 0; display: grid; place-items: center; color: #ffd66b; font-size: 19px; font-weight: 900; }
.sf-decor-lanterns i:nth-child(1) { left: 2%; top: 68px; animation-delay: -.2s; transform: scale(.72); }
.sf-decor-lanterns i:nth-child(2) { right: 3%; animation-delay: -1.1s; transform: scale(.86); }
.sf-decor-lanterns i:nth-child(3) { left: 13%; animation-delay: -1.8s; transform: scale(.55); }
.sf-decor-lanterns i:nth-child(4) { right: 13%; animation-delay: -.7s; transform: scale(.5); }
@keyframes sf-decor-sway { from { rotate: -7deg; } to { rotate: 7deg; } }
.sf-decor-fireworks i { position: absolute; width: 8px; height: 8px; border-radius: 50%; background: #ffd66b;
  box-shadow: 0 -26px 0 -2px #ffd66b, 18px -18px 0 -2px #ff8b6b, 26px 0 0 -2px #ffd66b, 18px 18px 0 -2px #ff8b6b,
    0 26px 0 -2px #ffd66b, -18px 18px 0 -2px #ff8b6b, -26px 0 0 -2px #ffd66b, -18px -18px 0 -2px #ff8b6b;
  animation: sf-decor-burst 2.8s ease-out infinite; }
.sf-decor-fireworks i:nth-child(1) { left: 18%; top: 92px; }
.sf-decor-fireworks i:nth-child(2) { right: 20%; top: 110px; animation-delay: -1.2s; transform: scale(.7); }
.sf-decor-fireworks i:nth-child(3) { left: 52%; top: 84px; animation-delay: -1.9s; transform: scale(.5); }
@keyframes sf-decor-burst { 0% { opacity: 0; transform: scale(.1); } 18% { opacity: .9; } 70%,100% { opacity: 0; transform: scale(1.2); } }
.sf-decor-sheep { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; align-items: center; gap: 4px;
  padding: 5px 14px; border-radius: 999px; background: rgba(70,6,6,.72); border: 1px solid rgba(255,214,107,.55);
  color: #ffe7a0; font-size: 12px; box-shadow: 0 6px 18px rgba(0,0,0,.25); }
.sf-decor-sheep span { font-size: 19px; animation: sf-decor-hop 1.8s ease-in-out infinite; }
.sf-decor-sheep span:nth-child(2) { animation-delay: -.3s; } .sf-decor-sheep span:nth-child(3) { animation-delay: -.6s; }
.sf-decor-sheep b { margin-left: 5px; letter-spacing: .12em; }
@keyframes sf-decor-hop { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
@media (max-width: 640px) { .sf-decor-sheep { bottom: 74px; font-size: 10px; } .sf-decor-sheep span { font-size: 16px; } }
</style>
