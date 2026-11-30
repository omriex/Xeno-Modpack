'use strict';
function _xenoMountStyle(el){
    const target=document.head||document.documentElement||document.body;
    if(target){target.appendChild(el);return;}
    document.addEventListener('DOMContentLoaded',()=>{
        const t=document.head||document.documentElement||document.body;
        if(t&&!el.isConnected)t.appendChild(el);
    },{once:!0});
}
__XENO_PRE_ADBLOCK__

const origFetch=window.fetch;
window.fetch=async function(...args){
    const reqUrl=typeof args[0]==='string'?args[0]:(args[0]&&args[0].url?args[0].url:'');
    const resp=await origFetch.apply(this,args);
    if(reqUrl&&(reqUrl.includes('/inventory/catalog')||reqUrl.includes('/store')||reqUrl.includes('/translations/items/'))){
        try{resp.clone().json().then(d=>xenoHandleCatalogResponse(reqUrl,d)).catch(()=>{});}catch(e){}
    }
    return resp;
};

const origOpen=XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open=function(method,url,...rest){
    if(typeof url==='string'&&(url.includes('/inventory/catalog')||url.includes('/store')||url.includes('/translations/items/'))){
        this.addEventListener('load',()=>{
            try{
                if(this.status>=200&&this.status<300){
                    const data=this.responseType==='json'?this.response:(this.responseText?JSON.parse(this.responseText):null);
                    if(data)xenoHandleCatalogResponse(url,data);
                }
            }catch(e){}
        });
    }
    return origOpen.apply(this,[method,url,...rest]);
};

const G=__XENO_GAME__;
const GP=__XENO_SYM__.game||{};
const CP=__XENO_SYM__.cam||{};
const CP_CHAT=__XENO_SYM__.chat||{};
const CP_ENT=__XENO_SYM__.entity||{};
const CP_SKIN=__XENO_SYM__.skin||{};
const CP_LOCK=__XENO_SYM__.movlock||{};
const MM=__XENO_SYM__.minimap||{};
const CP_SPEC=__XENO_SYM__.spec||{};
const SKIN_REFS=__XENO_SKIN__||{};
const SPEC_REFS=(typeof __XENO_SPEC__!=='undefined'&&__XENO_SPEC__)||{};
const CAPS=__XENO_SYM__.caps||{zoom:!0,skin:!0,movlock:!0,chatTrans:!0,entityHooks:!0,hideWorld:!0,showHoleAnimals:!0,showUnderwaterAnimals:!0,top1Dot:!0,antiKick:!0,tps:!0,spectate:!0};
const _XENO_MAX_HOOK_RETRIES=150;
const XENO_VERSION='__XENO_VERSION__';
const XENO_MENU_LOGO_SRC='__XENO_MENU_LOGO_URI__';

let _xenoHostEl=null;
let _xenoShadowRoot=null;
function _xenoGetRoot(){
    if(_xenoShadowRoot&&_xenoHostEl&&_xenoHostEl.isConnected)return _xenoShadowRoot;
    return document;
}
function _xenoById(id){
    if(_xenoShadowRoot){
        const el=_xenoShadowRoot.getElementById(id);
        if(el)return el;
    }
    return document.getElementById(id);
}
function _xenoQS(sel){
    if(_xenoShadowRoot){
        const el=_xenoShadowRoot.querySelector(sel);
        if(el)return el;
    }
    return document.querySelector(sel);
}
function _xenoQSA(sel){
    return _xenoShadowRoot?_xenoShadowRoot.querySelectorAll(sel):document.querySelectorAll(sel);
}
function _xenoEventInGui(e,guiEl){
    if(!guiEl)return !1;
    if(typeof e.composedPath==='function'){
        const path=e.composedPath();
        for(let i=0;i<path.length;i++){if(path[i]===guiEl)return !0;}
        return !1;
    }
    return !!(e.target&&e.target.closest&&e.target.closest('#xeno-gui'));
}

let _xenoEntityMap=null;
let _xenoAnimalLayer=null;
let _xenoPosMatchesWorld=!1;
const _xenoTrackedAnimals=new Set();
const _xenoTrackedFoods=new Set();
const _xenoTrackedRivers=new Set();
const _xenoTrackedHoles=new Set();
let _xenoDsHooked=!1;
function _xenoHookDsProto(){
    if(_xenoDsHooked)return;
    _xenoDsHooked=!0;
    if(__XENO_DS__&&__XENO_DS__.prototype&&typeof __XENO_DS__.prototype.set==='function'&&!__XENO_DS__._xenoHooked){
        __XENO_DS__._xenoHooked=!0;
        const _origDsSet=__XENO_DS__.prototype.set;
        __XENO_DS__.prototype.set=function(k,v){
            if(v&&typeof v==='object'&&!Array.isArray(v)&&v.type&&v.position&&v.container){
                if(v.type==='animal'){
                    this._xenoHasAnimals=!0;
                    _xenoEntityMap=this;
                    _xenoTrackedAnimals.add(v);
                    if(v.container.parent){
                        v._xenoLastParent=v.container.parent;
                        if(!v.hole)_xenoAnimalLayer=v.container.parent;
                    }
                }else if(v.type==='food'){
                    this._xenoHasFoods=!0;
                    _xenoTrackedFoods.add(v);
                }else if(v.type==='river'){
                    this._xenoHasRivers=!0;
                    _xenoTrackedRivers.add(v);
                }else if(v.type==='hole'){
                    this._xenoHasHoles=!0;
                    _xenoTrackedHoles.add(v);
                }
                _xenoHookEntity(v);
            }
            return _origDsSet.call(this,k,v);
        };
        if(typeof __XENO_DS__.prototype.delete==='function'){
            const _origDsDel=__XENO_DS__.prototype.delete;
            __XENO_DS__.prototype.delete=function(k){
                if((this._xenoHasAnimals&&_xenoTrackedAnimals.size>0)||(this._xenoHasFoods&&_xenoTrackedFoods.size>0)||(this._xenoHasRivers&&_xenoTrackedRivers.size>0)||(this._xenoHasHoles&&_xenoTrackedHoles.size>0)){
                    try{
                        const prev=this.get(k);
                        if(prev){
                            _xenoTrackedAnimals.delete(prev);
                            _xenoTrackedFoods.delete(prev);
                            _xenoTrackedRivers.delete(prev);
                            _xenoTrackedHoles.delete(prev);
                        }
                    }catch(e){}
                }
                return _origDsDel.call(this,k);
            };
        }
        if(typeof __XENO_DS__.prototype.clear==='function'){
            const _origDsClr=__XENO_DS__.prototype.clear;
            __XENO_DS__.prototype.clear=function(){
                if(this._xenoHasAnimals&&_xenoTrackedAnimals.size>0){
                    for(const v of this.values())_xenoTrackedAnimals.delete(v);
                }
                if(this._xenoHasFoods&&_xenoTrackedFoods.size>0){
                    for(const v of this.values())_xenoTrackedFoods.delete(v);
                }
                if(this._xenoHasRivers&&_xenoTrackedRivers.size>0){
                    for(const v of this.values())_xenoTrackedRivers.delete(v);
                }
                if(this._xenoHasHoles&&_xenoTrackedHoles.size>0){
                    for(const v of this.values())_xenoTrackedHoles.delete(v);
                }
                return _origDsClr.call(this);
            };
        }
    }
}

let __xg__=G||null;
let _xenoGameWired=!1;
let _xenoLoopWired=!1;
function getGame(){
    if(_xenoGameWired&&_xenoLoopWired)return __xg__;
    if(!_xenoDsHooked&&(CAPS.entityHooks||CAPS.hideWorld||CAPS.chatTrans||CAPS.showHoleAnimals||CAPS.showUnderwaterAnimals))_xenoHookDsProto();
    if(!G)return __xg__;
    __xg__=G;
    if(!_xenoGameWired){
        if(!G.camera&&GP.camera&&GP.camera in G)G.camera=G[GP.camera];
        if(!G.settings&&GP.settings&&GP.settings in G)G.settings=G[GP.settings];
        if(!G.loop&&GP.loop&&GP.loop in G)G.loop=G[GP.loop];
        if(!G.map&&GP.map&&GP.map in G)G.map=G[GP.map];
        if(!G.network&&GP.network&&GP.network in G)G.network=G[GP.network];
        if(!G.classes&&GP.classes&&GP.classes in G)G.classes=G[GP.classes];
        if(!('player' in G)&&GP.player&&GP.player in G){
            Object.defineProperty(G,'player',{get(){return G[GP.player]},configurable:!0});
        }
        if(G.camera&&G.settings&&G.map&&G.network&&G.classes&&(!GP.player||(GP.player in G)))_xenoGameWired=!0;
    }
    if(G.loop){
        if(!G.loop.updateEntities&&typeof G.loop.render==='function'){
            Object.defineProperty(G.loop,'updateEntities',{get(){return this.render},set(v){this.render=v},configurable:!0});
        }
        if(G.loop.updateEntities)_xenoLoopWired=!0;
    }
    return __xg__;
}

window.rvjDragonImg=new Image();
window.rvjDragonImg.crossOrigin='anonymous';
window.rvjDragonImg.onload=function(){
    try{
        if(window.PIXI&&window.PIXI.Texture&&typeof window.PIXI.Texture.from==='function'){
            window.rvjDragonTex=window.PIXI.Texture.from(window.rvjDragonImg);
        }else if(window._xenoTexCls&&typeof window._xenoTexCls.from==='function'){
            window.rvjDragonTex=window._xenoTexCls.from(window.rvjDragonImg);
        }
    }catch(e){}
};
window.rvjDragonImg.src='data:image/webp;base64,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';
window.rvjDragonImg.decode?.().catch(()=>{});
window.rvjDragonTex=null;
window._xenoTexCls=null;

const xeno={
    turnSpeedEnabled: !1,
    turnSpeed: 120,
    turnStyle: 'linear',
    zoomEnabled: !1,
    zoomLevel: 1.5,
    _MIN_ZOOM: 0.5,
    _MAX_ZOOM: 3.0,
    _STEP: 0.1,
    hideWorldEnabled: !1,
    hideWorldColor: '#000000',
    allDragonsEnabled: !1,
    skinChangerEnabled: !1,
    selectedSkins: {},
    perfModeEnabled: !1,
    hideOpenBtn: !1,
    showWinsEnabled: !1,
    oppResourceBarEnabled: !1,
    showHoleAnimalsEnabled: !1,
    showUnderwaterAnimalsEnabled: !1,
    top1DotEnabled: !1,
    turnWithMLockEnabled: !0,
    antiKickEnabled: !1,
    hideMenuEnabled: !1,
    v1AssetsEnabled: !1,
    v1UiEnabled: !1,
    outboundTransEnabled: !1,
    outboundLang: 'en',
    inboundTransEnabled: !1,
    inboundLang: 'en',
    keyHidePanel: 'h',
    keyZoom: 'z',
    keyTurnSpeed: 't',
    keyHideWorld: 'j',
    keyAllDragons: 'k',
    keyPerfMode: 'p',
    currentLang: 'en'
};

const XENO_DEFAULTS=Object.freeze({
    turnSpeedEnabled: !1,
    turnSpeed: 120,
    turnStyle: 'linear',
    zoomEnabled: !1,
    zoomLevel: 1.5,
    hideWorldEnabled: !1,
    hideWorldColor: '#000000',
    allDragonsEnabled: !1,
    skinChangerEnabled: !1,
    selectedSkins: {},
    perfModeEnabled: !1,
    hideOpenBtn: !1,
    showWinsEnabled: !1,
    oppResourceBarEnabled: !1,
    showHoleAnimalsEnabled: !1,
    showUnderwaterAnimalsEnabled: !1,
    top1DotEnabled: !1,
    turnWithMLockEnabled: !0,
    antiKickEnabled: !1,
    hideMenuEnabled: !1,
    v1AssetsEnabled: !1,
    v1UiEnabled: !1,
    outboundTransEnabled: !1,
    outboundLang: 'en',
    inboundTransEnabled: !1,
    inboundLang: 'en',
    keyHidePanel: 'h',
    keyZoom: 'z',
    keyTurnSpeed: 't',
    keyHideWorld: 'j',
    keyAllDragons: 'k',
    keyPerfMode: 'p',
    currentLang: 'en'
});

const XENO_STORAGE_KEY='xeno_modpack_cfg_v2';
function xenoSave(){
    try{
        localStorage.setItem(XENO_STORAGE_KEY, JSON.stringify(xeno));
    }catch(e){}
}

function xenoIsMobile(){
    try{
        const g=getGame();
        if(g&&g.SDK&&typeof g.SDK.isMobile==='boolean')return g.SDK.isMobile;
    }catch(e){}
    try{
        if(window.matchMedia&&window.matchMedia('(hover: none) and (pointer: coarse)').matches)return !0;
    }catch(e){}
    const ua=navigator.userAgent||'';
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)||(/Macintosh/i.test(ua)&&navigator.maxTouchPoints>1);
}

function xenoLoad(){
    try{
        const raw=localStorage.getItem(XENO_STORAGE_KEY);
        if(!raw)return;
        const p=JSON.parse(raw);
        if(typeof p.turnSpeedEnabled==='boolean')xeno.turnSpeedEnabled=p.turnSpeedEnabled;
        if(typeof p.turnSpeed==='number'&&Number.isFinite(p.turnSpeed))xeno.turnSpeed=Math.max(10,Math.min(1000,p.turnSpeed));
        if(typeof p.turnStyle==='string'&&['linear','ease-out','ease-in','instant'].includes(p.turnStyle))xeno.turnStyle=p.turnStyle;
        if(typeof p.zoomEnabled==='boolean')xeno.zoomEnabled=p.zoomEnabled;
        if(typeof p.zoomLevel==='number'&&Number.isFinite(p.zoomLevel))xeno.zoomLevel=parseFloat(Math.max(xeno._MIN_ZOOM,Math.min(xeno._MAX_ZOOM,p.zoomLevel)).toFixed(1));
        if(typeof p.hideWorldEnabled==='boolean')xeno.hideWorldEnabled=p.hideWorldEnabled;
        if(typeof p.hideWorldColor==='string')xeno.hideWorldColor=p.hideWorldColor;
        if(typeof p.allDragonsEnabled==='boolean')xeno.allDragonsEnabled=p.allDragonsEnabled;
        if(typeof p.skinChangerEnabled==='boolean')xeno.skinChangerEnabled=p.skinChangerEnabled;
        if(p.selectedSkins&&typeof p.selectedSkins==='object'&&!Array.isArray(p.selectedSkins))xeno.selectedSkins=Object.assign({},p.selectedSkins);
        if(typeof p.perfModeEnabled==='boolean')xeno.perfModeEnabled=p.perfModeEnabled;
        if(typeof p.hideOpenBtn==='boolean')xeno.hideOpenBtn=p.hideOpenBtn;
        if(typeof p.showWinsEnabled==='boolean')xeno.showWinsEnabled=p.showWinsEnabled;
        if(typeof p.oppResourceBarEnabled==='boolean')xeno.oppResourceBarEnabled=p.oppResourceBarEnabled;
        if(typeof p.showHoleAnimalsEnabled==='boolean')xeno.showHoleAnimalsEnabled=p.showHoleAnimalsEnabled;
        if(typeof p.showUnderwaterAnimalsEnabled==='boolean')xeno.showUnderwaterAnimalsEnabled=p.showUnderwaterAnimalsEnabled;
        if(typeof p.top1DotEnabled==='boolean')xeno.top1DotEnabled=p.top1DotEnabled;
        if(typeof p.turnWithMLockEnabled==='boolean')xeno.turnWithMLockEnabled=p.turnWithMLockEnabled;
        if(typeof p.antiKickEnabled==='boolean')xeno.antiKickEnabled=p.antiKickEnabled;
        if(typeof p.hideMenuEnabled==='boolean')xeno.hideMenuEnabled=p.hideMenuEnabled;
        if(typeof p.v1AssetsEnabled==='boolean')xeno.v1AssetsEnabled=p.v1AssetsEnabled;
        if(typeof p.v1UiEnabled==='boolean')xeno.v1UiEnabled=p.v1UiEnabled;
        if(typeof p.outboundTransEnabled==='boolean')xeno.outboundTransEnabled=p.outboundTransEnabled;
        if(typeof p.outboundLang==='string')xeno.outboundLang=p.outboundLang;
        if(typeof p.inboundTransEnabled==='boolean')xeno.inboundTransEnabled=p.inboundTransEnabled;
        if(typeof p.inboundLang==='string')xeno.inboundLang=p.inboundLang;
        if(typeof p.keyHidePanel==='string')xeno.keyHidePanel=p.keyHidePanel;
        if(typeof p.keyZoom==='string')xeno.keyZoom=p.keyZoom;
        if(typeof p.keyTurnSpeed==='string')xeno.keyTurnSpeed=p.keyTurnSpeed;
        if(typeof p.keyHideWorld==='string')xeno.keyHideWorld=p.keyHideWorld;
        if(typeof p.keyAllDragons==='string')xeno.keyAllDragons=p.keyAllDragons;
        if(typeof p.keyPerfMode==='string')xeno.keyPerfMode=p.keyPerfMode;
        if(typeof p.currentLang==='string')xeno.currentLang=p.currentLang;
        if(window.PIXI&&window.PIXI.settings){
            window.PIXI.settings.GC_MODE=xeno.perfModeEnabled?1:0;
        }
    }catch(e){}
}
function _xenoSyncRendererGc(rend){
    try{
        if(!rend)return;
        if(rend.gc&&typeof rend.gc.maxUnusedTime==='number'){
            const targetUnused=xeno.perfModeEnabled?12000:30000;
            if(rend.gc.maxUnusedTime!==targetUnused)rend.gc.maxUnusedTime=targetUnused;
            const targetFreq=xeno.perfModeEnabled?8000:15000;
            if(typeof rend.gc._frequency==='number'&&rend.gc._frequency!==targetFreq){
                rend.gc._frequency=targetFreq;
                if(rend.gc.enabled){rend.gc.enabled=!1;rend.gc.enabled=!0;}
            }
        }
        if(window.PIXI&&window.PIXI.settings){
            window.PIXI.settings.GC_MODE=xeno.perfModeEnabled?1:0;
        }
    }catch(e){}
}
xenoLoad();

let toggleHudTimer=null;
let toggleHudEl=null;
function showToggleHud(label, enabled){
    const host=(_xenoShadowRoot&&_xenoHostEl&&_xenoHostEl.isConnected)?_xenoShadowRoot:(document.body||document.documentElement);
    if(!host)return;
    if(!toggleHudEl){
        toggleHudEl=document.createElement('div');
        toggleHudEl.id='xeno-toggle-hud';
        toggleHudEl.style.cssText='position:fixed;top:16px;left:50%;transform:translateX(-50%);background:#040404;border:1px solid #262626;border-radius:6px;color:#e5e5e5;font:600 13px "Helvetica Neue",system-ui,sans-serif;padding:8px 18px;z-index:1000001;display:none;pointer-events:none;user-select:none;white-space:nowrap;letter-spacing:.05em;box-shadow:none;';
        host.appendChild(toggleHudEl);
    }else if(!toggleHudEl.isConnected||toggleHudEl.parentNode!==host){
        host.appendChild(toggleHudEl);
    }
    toggleHudEl.textContent=label+(enabled!==undefined?(': '+(enabled?'ON':'OFF')):'');
    toggleHudEl.style.display='block';
    clearTimeout(toggleHudTimer);
    toggleHudTimer=setTimeout(()=>{if(toggleHudEl)toggleHudEl.style.display='none'}, 800);
}

function xenoApplyZoomToCamera(cam,settings){
    if(!CAPS.zoom||!xeno.zoomEnabled||!cam)return;
    const game=getGame();
    const res=(game&&game.loop&&game.loop.resolution)?game.loop.resolution:1;
    const zt=parseFloat((xeno.zoomLevel*res).toFixed(4));
    

    cam.zoom=zt;
    if(cam.target)cam.target.zoom=zt;
    if(cam.targetZoom!==undefined)cam.targetZoom=zt;
    if(settings&&settings.rendering)settings.rendering.zoom=xeno.zoomLevel;
    if(cam.scale!==undefined)cam.scale=zt;
    
    const sizeVec=cam[CP.sizeVec];
    if(sizeVec&&cam.position&&cam.zoom>0){
        const halfW=sizeVec.x/2/cam.zoom;
        const halfH=sizeVec.y/2/cam.zoom;
        cam[CP.left]  =cam.position.x-halfW;
        cam[CP.right] =cam.position.x+halfW;
        cam[CP.top]   =cam.position.y-halfH;
        cam[CP.bottom]=cam.position.y+halfH;
    }
}

function xenoApplyZoom(){
    if(!CAPS.zoom||!xeno.zoomEnabled)return;
    const game=getGame();
    if(!game||!game.camera||!game.settings||!game.settings.rendering)return;
    xenoApplyZoomToCamera(game.camera, game.settings);
}

window.addEventListener('wheel', function(e){
    if(!CAPS.zoom||!xeno.zoomEnabled)return;
    if(_xenoEventInGui(e, _xenoById('xeno-gui')))return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const delta=e.deltaY<0?xeno._STEP:-xeno._STEP;
    xeno.zoomLevel=parseFloat(Math.max(xeno._MIN_ZOOM, Math.min(xeno._MAX_ZOOM, xeno.zoomLevel+delta)).toFixed(1));
    const sliderZoom=_xenoById('xeno-slider-zoom');
    if(sliderZoom&&typeof updateSliderVisualsById==='function')updateSliderVisualsById(sliderZoom, xeno.zoomLevel);
    xenoApplyZoom();
    xenoSave();
}, {capture:!0, passive:!1});

let _xenoCameraHooked=!1;
function xenoTryCameraHook(tries){
    if(!CAPS.zoom||_xenoCameraHooked)return;
    const n=tries||0;
    const game=getGame();
    if(!game||!game.camera){
        if(n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>xenoTryCameraHook(n+1), 200);
        return;
    }
    const cam=game.camera;
    const camProto=Object.getPrototypeOf(cam);
    const targetObj=(camProto&&camProto!==Object.prototype&&typeof camProto.update==='function')?camProto:cam;
    if(targetObj&&targetObj._xenoCamHooked){_xenoCameraHooked=!0;return;}
    let hooked=!1;
    if(targetObj&&typeof targetObj.update==='function'){
        const _orig=targetObj.update;
        const _patched=function(...args){
            const r=_orig.apply(this, args);
            if(xeno.zoomEnabled){
                const g=getGame();
                xenoApplyZoomToCamera(this, g&&g.settings);
            }
            return r;
        };
        try{
            Object.defineProperty(targetObj,'update',{value:_patched,writable:!0,configurable:!0});
            hooked=!0;
        }catch(e1){
            try{targetObj.update=_patched;hooked=!0;}catch(e2){}
        }
        if(hooked)targetObj._xenoCamHooked=!0;
    }
    _xenoCameraHooked=hooked;
    if(!hooked&&n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>xenoTryCameraHook(n+1), 200);
}
if(CAPS.zoom)xenoTryCameraHook(0);

function hexToNumber(hex){return parseInt(hex.replace('#',''),16)}
let _xenoOrigBgColor=null; 
let _xenoCanvasEl=null;
let _xenoLastCanvasBg;
let _xenoLastCanvasBgEl=null;
function _xenoGetCanvas(game){
    if(_xenoCanvasEl&&_xenoCanvasEl.isConnected)return _xenoCanvasEl;
    _xenoCanvasEl=(game&&game.loop&&game.loop.canvas)||(game&&game.camera&&game.camera.canvas)||document.querySelector('#canvas');
    return _xenoCanvasEl;
}
let _xenoLastHideState=null;
let _xenoLastHideColor=null;
function _xenoRestoreHoleFromKeep(hole){
    if(!hole||!hole._xenoHideHoleKeep)return;
    hole._xenoHideHoleKeep=!1;
    if(hole.shadow&&hole.shadow.sprite)hole.shadow.sprite.visible=!0;
    if(hole.outline)hole.outline.visible=!0;
    if(hole.layer1)hole.layer1.visible=!0;
    if(hole.layer2)hole.layer2.visible=!0;
    if(hole.layer3)hole.layer3.visible=!0;
    if(hole.layer4)hole.layer4.visible=!0;
    if(hole.HUD&&hole.HUD.children){
        const hch=hole.HUD.children;
        for(let i=0;i<hch.length;i++){
            if(hch[i]&&!hch[i].destroyed)hch[i].visible=!0;
        }
    }
}
function xenoApplyHideWorld(){
    if(!CAPS.hideWorld)return;
    const game=getGame();
    if(!game)return;
    const hide=!!xeno.hideWorldEnabled;
    if(!hide){
        for(const h of _xenoTrackedHoles){
            if(!h||h.destroyed)continue;
            _xenoRestoreHoleFromKeep(h);
            if(h.container)h.container.visible=!0;
            if(h.HUD)h.HUD.visible=!0;
        }
    }
    const map=game.map||null;
    if(map){
        if(map.container&&(map.container.renderable!==!hide||map.container.visible!==!hide)){
            map.container.renderable=!hide;map.container.visible=!hide;
        }
        const ga=hide?0:0.055;
        if(map.grid&&map.grid.alpha!==ga)map.grid.alpha=ga;
    }
    const nextBg=hide?xeno.hideWorldColor:'';
    if(_xenoLastHideState===hide&&_xenoLastHideColor===nextBg&&_xenoLastCanvasBgEl&&_xenoLastCanvasBgEl.isConnected)return;
    const canvas=_xenoGetCanvas(game);
    if(canvas&&(_xenoLastCanvasBg!==nextBg||_xenoLastCanvasBgEl!==canvas)){
        canvas.style.backgroundColor=nextBg;
        _xenoLastCanvasBg=nextBg;
        _xenoLastCanvasBgEl=canvas;
    }
    const rend=game.loop?game.loop.renderer:null;
    if(rend){
        if(hide&&_xenoOrigBgColor===null){
            try{
                _xenoOrigBgColor=(rend.background?rend.background.color:null)
                    ??(rend.backgroundColor!==undefined?rend.backgroundColor:0x08992F);
            }catch(e){_xenoOrigBgColor=0x08992F;}
        }
        const targetColor=hide?hexToNumber(xeno.hideWorldColor):(_xenoOrigBgColor??0x08992F);
        try{if(rend.background&&rend.background.color!==targetColor)rend.background.color=targetColor;}catch(e){}
        try{if(rend.backgroundColor!==undefined&&rend.backgroundColor!==targetColor)rend.backgroundColor=targetColor;}catch(e){}
        if(!hide)_xenoOrigBgColor=null;
    }
    _xenoLastHideState=hide;
    _xenoLastHideColor=nextBg;
}

function _xenoSaveDisplayVis(obj,restore,targetAlpha){
    if(!obj)return;
    const rec={k:'vis',o:obj,v:obj.visible,r:obj.renderable,hasA:obj.alpha!==undefined,a:obj.alpha};
    restore.push(rec);
    obj.visible=!0;
    if(obj.renderable!==undefined)obj.renderable=!0;
    if(rec.hasA&&targetAlpha!==undefined)obj.alpha=targetAlpha;
    else if(rec.hasA&&obj.alpha===0)obj.alpha=1;
}
let _xenoHolePrepSeq=0;
const _xenoHoleRestore=[];
const _xenoHoleIdxRestores=[];
const _xenoHoleSortParents=new Set();
const _xenoHoleState={restore:_xenoHoleRestore,idxRestores:_xenoHoleIdxRestores,sortParents:_xenoHoleSortParents};
function _xenoIsEntitySyncLive(ent){
    if(!ent||ent.spawned===!1||ent.parked||(ent.container&&ent.container.destroyed))return !1;
    const tp=CP_ENT.entTick;
    const net=SKIN_REFS.netCls;
    if(tp&&net&&typeof net[tp]==='number'&&typeof ent[tp]==='number'){
        if(ent[tp]<=0)return !1;
        const dt=net[tp]-ent[tp];
        if(dt<-500||dt>600)return !1;
    }
    return !0;
}
function _xenoPrepareHoleAnimalsForRender(){
    const wantHole=!!(CAPS.showHoleAnimals&&xeno.showHoleAnimalsEnabled);
    const wantDive=!!(CAPS.showUnderwaterAnimals&&xeno.showUnderwaterAnimalsEnabled);
    if(!(wantHole||wantDive)||_xenoTrackedAnimals.size===0)return null;
    if(!_xenoWbHooked)xenoTryHookWb();
    if(_xenoWbProto&&_xenoWbProto._xenoOpacityHooked&&_xenoWbProto._xenoDiveHooked&&_xenoWbProto._xenoRenderableHooked){
        return null;
    }
    const seq=(++_xenoHolePrepSeq);
    _xenoHoleRestore.length=0;
    _xenoHoleIdxRestores.length=0;
    _xenoHoleSortParents.clear();
    const restore=_xenoHoleRestore;
    const idxRestores=_xenoHoleIdxRestores;
    const sortParents=_xenoHoleSortParents;
    const hasNativeHoleProto=!!(_xenoWbProto&&_xenoWbProto._xenoOpacityHooked);
    const hasNativeDiveProto=!!(_xenoWbProto&&_xenoWbProto._xenoDiveHooked);
    for(const ent of _xenoTrackedAnimals){
        if(!ent||ent.type!=='animal'||ent._xenoHolePrepSeq===seq)continue;
        ent._xenoHolePrepSeq=seq;
        if(ent.spawned===!1||(ent.container&&ent.container.destroyed)){
            _xenoTrackedAnimals.delete(ent);
            continue;
        }
        const c=ent.container;
        if(c&&c.parent){
            ent._xenoLastParent=c.parent;
            if(!ent.hole&&!ent.parked){
                _xenoAnimalLayer=c.parent;
                if(!_xenoPosMatchesWorld&&c.position&&ent.position&&Math.abs(c.position.x-ent.position.x)<1&&Math.abs(c.position.y-ent.position.y)<1){
                    _xenoPosMatchesWorld=!0;
                }
            }
        }
        const isHole=!!(wantHole&&ent.hole);
        const isDive=!!(wantDive&&(ent.diving||(ent.effects&&ent.effects.diving)));
        if((!isHole&&!isDive)||!c||c.destroyed||!c.parent||ent.parked)continue;
        if(xenoIsLocalPlayerEntity(ent))continue;
        if(!_xenoIsEntitySyncLive(ent))continue;
        if(!_xenoIsEntityInView(ent))continue;
        if((!isHole||hasNativeHoleProto)&&(!isDive||hasNativeDiveProto))continue;
        if(_xenoPosMatchesWorld&&c.position&&ent.position&&Number.isFinite(ent.position.x)&&Number.isFinite(ent.position.y)){
            if(c.position.x!==ent.position.x||c.position.y!==ent.position.y){
                restore.push({k:'pos',p:c.position,x:c.position.x,y:c.position.y});
                c.position.x=ent.position.x;
                c.position.y=ent.position.y;
            }
        }
        if(ent.body&&Number.isFinite(ent.angle)&&ent.body.rotation!==ent.angle){
            restore.push({k:'rot',b:ent.body,r:ent.body.rotation});
            ent.body.rotation=ent.angle;
        }
        if(c.scale&&(c.scale.x===0||c.scale.y===0)){
            restore.push({k:'scale',s:c.scale,x:c.scale.x,y:c.scale.y});
            c.scale.x=1;
            c.scale.y=1;
        }
        const targetAlpha=(isHole&&isDive)?0.075:(isHole?0.5:0.15);
        _xenoSaveDisplayVis(c,restore,targetAlpha);
        _xenoSaveDisplayVis(ent.body,restore,1);
        if(ent.base&&!ent.skinAnimator&&!ent._nvjDragonEnabled)_xenoSaveDisplayVis(ent.base,restore,1);
        _xenoSaveDisplayVis(ent.skin,restore,1);
        _xenoSaveDisplayVis(ent.outline,restore,1);
        _xenoSaveDisplayVis(ent.tail,restore,1);
        _xenoSaveDisplayVis(ent.name,restore,1);
        _xenoSaveDisplayVis(ent.arenaWins,restore,1);
        if(CP_ENT.resDot&&ent[CP_ENT.resDot])_xenoSaveDisplayVis(ent[CP_ENT.resDot],restore,1);
        if(CP_ENT.badge&&ent[CP_ENT.badge])_xenoSaveDisplayVis(ent[CP_ENT.badge],restore,1);
        _xenoSaveDisplayVis(ent.HUD,restore,1);
        if(ent.effects&&ent.effects.container)_xenoSaveDisplayVis(ent.effects.container,restore,1);
        if(ent.skinAnimator&&ent.skinAnimator.container)_xenoSaveDisplayVis(ent.skinAnimator.container,restore,1);
        if(isHole&&ent.hole&&ent.hole.container&&c.parent&&ent.hole.container.parent===c.parent&&!c.parentRenderLayer){
            const p=c.parent;
            const hc=ent.hole.container;
            if(p.sortableChildren){
                const hz=hc.zIndex||0;
                const cz=c.zIndex||0;
                if(cz<=hz){
                    restore.push({k:'z',c,z:cz,p});
                    c.zIndex=hz+1;
                    sortParents.add(p);
                }
            }else if(Array.isArray(p.children)){
                const hIdx=p.children.indexOf(hc);
                const aIdx=p.children.indexOf(c);
                if(hIdx!==-1&&aIdx!==-1&&aIdx<hIdx){
                    try{
                        if(typeof p.setChildIndex==='function')p.setChildIndex(c,hIdx);
                        else{
                            p.children.splice(aIdx,1);
                            p.children.splice(hIdx,0,c);
                        }
                        idxRestores.push({p,c,idx:aIdx});
                    }catch(e){}
                }
            }
        }
    }
    for(const p of sortParents){
        try{if(typeof p.sortChildren==='function')p.sortChildren();}catch(e){}
    }
    return (restore.length||idxRestores.length)?_xenoHoleState:null;
}
function _xenoRestoreHoleAnimalsAfterRender(state){
    if(!state)return;
    const {restore,idxRestores,sortParents}=state;
    for(let i=idxRestores.length-1;i>=0;i--){
        const it=idxRestores[i];
        try{
            if(typeof it.p.setChildIndex==='function')it.p.setChildIndex(it.c,it.idx);
            else if(Array.isArray(it.p.children)){
                const cur=it.p.children.indexOf(it.c);
                if(cur!==-1){it.p.children.splice(cur,1);it.p.children.splice(it.idx,0,it.c);}
            }
        }catch(e){}
    }
    for(let i=restore.length-1;i>=0;i--){
        const r=restore[i];
        try{
            if(r.k==='vis'){
                r.o.visible=r.v;
                if(r.o.renderable!==undefined)r.o.renderable=r.r;
                if(r.hasA)r.o.alpha=r.a;
            }else if(r.k==='detach'){
                if(r.c.parent===r.p&&typeof r.p.removeChild==='function')r.p.removeChild(r.c);
            }else if(r.k==='pos'){
                r.p.x=r.x;r.p.y=r.y;
            }else if(r.k==='rot'){
                r.b.rotation=r.r;
            }else if(r.k==='scale'){
                r.s.x=r.x;r.s.y=r.y;
            }else if(r.k==='z'){
                r.c.zIndex=r.z;
            }
        }catch(e){}
    }
    for(const p of sortParents){
        try{if(typeof p.sortChildren==='function')p.sortChildren();}catch(e){}
    }
    restore.length=0;
    idxRestores.length=0;
    sortParents.clear();
}
function _xenoEnsurePixiRenderHook(loop){
    const rend=loop&&loop.renderer;
    if(!rend||typeof rend.render!=='function'||rend._xenoPixiRenderHooked)return;
    _xenoSyncRendererGc(rend);
    const _origPixiRender=rend.render;
    const _patchedPixiRender=function(...args){
        const state=_xenoPrepareHoleAnimalsForRender();
        try{
            return _origPixiRender.apply(this,args);
        }finally{
            if(state)_xenoRestoreHoleAnimalsAfterRender(state);
        }
    };
    try{
        Object.defineProperty(rend,'render',{value:_patchedPixiRender,writable:!0,configurable:!0});
        rend._xenoPixiRenderHooked=!0;
    }catch(e1){
        try{rend.render=_patchedPixiRender;rend._xenoPixiRenderHooked=!0;}catch(e2){}
    }
}

let _xenoRenderHooked=!1;
let _xenoLastAppliedHideFrame=!1;
let _xenoLastGcPerf=null;
let _xenoWakeTimerId=null;
let _xenoLoopInst=null;
let _xenoLastRenderAt=0;
let _xenoVisHooked=!1;
function _xenoIsEntityInView(ent){
    if(!ent)return !0;
    let fn=CP_ENT.inViewFn;
    if(fn===undefined){
        fn=null;
        try{
            let p=Object.getPrototypeOf(ent);
            const lk=CP.left,rk=CP.right,tk=CP.top,bk=CP.bottom;
            while(p&&p!==Object.prototype){
                const names=Object.getOwnPropertyNames(p);
                for(let i=0;i<names.length;i++){
                    const n=names[i];
                    if(n==='constructor')continue;
                    const desc=Object.getOwnPropertyDescriptor(p,n);
                    if(!desc||typeof desc.value!=='function'||desc.value.length!==0)continue;
                    const s=String(desc.value);
                    if(s.includes('this.position')&&((lk&&rk&&s.includes('.'+lk)&&s.includes('.'+rk))||(tk&&bk&&s.includes('.'+tk)&&s.includes('.'+bk)))){
                        fn=n;break;
                    }
                }
                if(fn)break;
                p=Object.getPrototypeOf(p);
            }
        }catch(e){}
        CP_ENT.inViewFn=fn;
    }
    if(fn&&typeof ent[fn]==='function'){
        try{return !!ent[fn]();}catch(e){return !0;}
    }
    const g=getGame();
    const cam=g&&g.camera;
    if(cam&&ent.position&&CP.left&&CP.right&&CP.top&&CP.bottom){
        const l=cam[CP.left],r=cam[CP.right],t=cam[CP.top],b=cam[CP.bottom];
        if(Number.isFinite(l)&&Number.isFinite(r)&&Number.isFinite(t)&&Number.isFinite(b)){
            const sx=(ent.size&&Number.isFinite(ent.size.x))?ent.size.x*0.5:80;
            const sy=(ent.size&&Number.isFinite(ent.size.y))?ent.size.y*0.5:sx;
            return !(ent.position.x+sx<l||ent.position.x-sx>r||ent.position.y+sy<t||ent.position.y-sy>b);
        }
    }
    return !0;
}
function _xenoArmNativeLoop(inst){
    if(!inst||inst.paused||inst.loop!=null)return;
    let cb=GP.loopRafCb;
    if(!cb||typeof inst[cb]!=='function'){
        cb=null;
        try{
            const keys=Object.keys(inst);
            for(let i=0;i<keys.length;i++){
                const k=keys[i];
                const fn=inst[k];
                if(typeof fn==='function'){
                    const s=String(fn);
                    if(s.includes('requestAnimationFrame')&&(s.includes('this.loop')||s.includes('this.render'))){cb=k;GP.loopRafCb=k;break;}
                }
            }
        }catch(e){}
    }
    if(cb&&typeof inst[cb]==='function'){
        inst.loop=requestAnimationFrame(inst[cb]);
        return;
    }
    if(typeof inst.render==='function'){
        inst.loop=requestAnimationFrame((ts)=>{
            if(!inst||inst.paused){
                if(inst)inst.loop=null;
                return;
            }
            inst.loop=null;
            inst.render(ts);
        });
    }
}
function _xenoWakeRenderLoop(){
    if(typeof document!=='undefined'&&document.hidden)return;
    const g=getGame();
    const inst=_xenoLoopInst||(g&&g.loop)||null;
    if(!inst)return;
    _xenoLoopInst=inst;
    if(_xenoWakeTimerId!==null){
        clearTimeout(_xenoWakeTimerId);
        _xenoWakeTimerId=null;
    }
    if(inst.paused)return;
    if(inst.loop==null){
        _xenoArmNativeLoop(inst);
    }
    const wakeAt=performance.now();
    _xenoWakeTimerId=setTimeout(()=>{
        _xenoWakeTimerId=null;
        if(typeof document!=='undefined'&&document.hidden)return;
        const cur=_xenoLoopInst||(getGame()&&getGame().loop)||null;
        if(!cur||cur.paused)return;
        if(_xenoLastRenderAt>=wakeAt)return;
        if(cur.loop!=null){
            try{cancelAnimationFrame(cur.loop);}catch(e){}
            cur.loop=null;
        }
        _xenoArmNativeLoop(cur);
    },90);
}
function _xenoEnsureVisListeners(){
    if(_xenoVisHooked||typeof document==='undefined')return;
    _xenoVisHooked=!0;
    document.addEventListener('visibilitychange',()=>{
        if(document.hidden){
            const g=getGame();
            const inst=_xenoLoopInst||(g&&g.loop)||null;
            if(inst&&!inst.paused&&inst.loop==null)_xenoArmNativeLoop(inst);
        }else{
            _xenoWakeRenderLoop();
        }
    });
    if(typeof window!=='undefined'){
        window.addEventListener('focus',_xenoWakeRenderLoop);
        window.addEventListener('pageshow',_xenoWakeRenderLoop);
    }
}
let _xenoXpSetterHooked=!1;
let _xenoXpClsHooked=!1;
let _xenoV1XpLayer=null;
const _xenoV1XpPopups=[];
let _xenoV1LastShownXp=0;
let _xenoV1LastShownAt=0;

function _xenoV1FormatXpNum(num){
    if(num===null||num===0||!Number.isFinite(num))return '0';
    const parts=num.toPrecision(2).split('e');
    const tier=parts.length===1?0:Math.floor(Math.min(Number(parts[1].slice(1)),14)/3);
    const scaled=tier<1?num.toFixed(0):(num/Math.pow(10,tier*3)).toFixed(2);
    const absOrNeg=Number(scaled)<0?scaled:Math.abs(Number(scaled));
    return String(absOrNeg)+['','K','M','B','T'][tier];
}

function _xenoV1GetXpScale(){
    const w=window.innerWidth||document.documentElement.clientWidth||1920;
    const h=window.innerHeight||document.documentElement.clientHeight||1080;
    return 0.85*Math.max(w/1920,h/1080);
}

function _xenoV1GetXpStartY(v1Scale){
    const winW=window.innerWidth||document.documentElement.clientWidth||1920;
    const winH=window.innerHeight||document.documentElement.clientHeight||1080;
    let startY=winH-85*v1Scale;
    const gameUI=(typeof _xenoMenuCachedGameUI!=='undefined'&&_xenoMenuCachedGameUI&&_xenoMenuCachedGameUI.isConnected)
        ?_xenoMenuCachedGameUI:document.getElementById('gameUI');
    if(gameUI){
        const slots=gameUI.querySelectorAll('[data-hud-slot="xpBar"],[data-hud-slot="resourceBar"],[data-hud-slot="oxygenBar"],[data-hud-slot="coins"]');
        for(let i=0;i<slots.length;i++){
            const r=slots[i].getBoundingClientRect();
            if(r.height<=0||r.width<=0)continue;
            const cx=(r.left+r.right)*0.5;
            if(Math.abs(cx-winW*0.5)<Math.max(80,winW*0.14)&&r.top>winH*0.6){
                const candidate=r.top-18*v1Scale;
                if(candidate<startY)startY=candidate;
            }
        }
    }
    return startY;
}

function _xenoEnsureV1XpLayer(){
    const gameUI=(typeof _xenoMenuCachedGameUI!=='undefined'&&_xenoMenuCachedGameUI&&_xenoMenuCachedGameUI.isConnected)
        ?_xenoMenuCachedGameUI:document.getElementById('gameUI');
    if(!gameUI||!gameUI.isConnected)return null;
    if(_xenoV1XpLayer&&_xenoV1XpLayer.isConnected&&_xenoV1XpLayer.parentNode===gameUI)return _xenoV1XpLayer;
    _xenoV1XpLayer=document.getElementById('xeno-v1-xp-layer')||document.createElement('div');
    _xenoV1XpLayer.id='xeno-v1-xp-layer';
    if(_xenoV1XpLayer.parentNode!==gameUI)gameUI.appendChild(_xenoV1XpLayer);
    return _xenoV1XpLayer;
}

function _xenoClearV1XpPopups(){
    for(let i=_xenoV1XpPopups.length-1;i>=0;i--){
        const p=_xenoV1XpPopups[i];
        if(p&&p.el&&p.el.parentNode)p.el.parentNode.removeChild(p.el);
    }
    _xenoV1XpPopups.length=0;
}

function _xenoSpawnV1XpPopup(delta,now){
    if(!xeno.v1UiEnabled||!delta||!Number.isFinite(delta))return;
    const layer=_xenoEnsureV1XpLayer();
    if(!layer)return;
    let sz=30;
    let col='#FFFFFF';
    let dur=3000;
    if(delta>10000){col='#c7b753';sz=40;dur+=1000;}
    if(delta>100000){col='#fdca5b';sz=45;dur+=2000;}
    if(delta>1000000){col='#c7b753';sz=51;dur+=2000;}
    if(delta<0){col='#c65f59';dur+=2000;}
    const el=document.createElement('div');
    el.className='xeno-v1-xp-pop';
    el.textContent=(delta>=0?'+ ':'')+_xenoV1FormatXpNum(delta)+' XP';
    el.style.color=col;
    const v1Scale=_xenoV1GetXpScale();
    const startY=_xenoV1GetXpStartY(v1Scale);
    el.style.top=startY.toFixed(1)+'px';
    el.style.fontSize=(sz*v1Scale).toFixed(2)+'px';
    el.style.opacity='1';
    el.style.transform='translate3d(-50%,-50%,0) translateY(0px) rotate(0deg)';
    layer.appendChild(el);
    const angleDeg=Math.random()*20-10;
    _xenoV1XpPopups.push({el,startT:now||performance.now(),dur,sz,angleDeg,startY});
}

function _xenoSyncV1XpPopups(now){
    const t=now||performance.now();
    const onMenu=typeof document!=='undefined'&&document.body&&document.body.classList.contains('xeno-on-menu');
    if(!xeno.v1UiEnabled||onMenu){
        if(_xenoV1XpPopups.length)_xenoClearV1XpPopups();
        return;
    }
    if(!_xenoV1XpPopups.length)return;
    const v1Scale=_xenoV1GetXpScale();
    for(let i=_xenoV1XpPopups.length-1;i>=0;i--){
        const item=_xenoV1XpPopups[i];
        if(!item||!item.el||!item.el.isConnected){
            _xenoV1XpPopups.splice(i,1);
            continue;
        }
        const elapsed=t-item.startT;
        const p=elapsed<=0?0:(elapsed>=item.dur?1:(elapsed/item.dur));
        if(p>=1){
            if(item.el.parentNode)item.el.parentNode.removeChild(item.el);
            _xenoV1XpPopups.splice(i,1);
            continue;
        }
        const dy=-150*v1Scale*p;
        const rot=item.angleDeg*p;
        item.el.style.fontSize=(item.sz*v1Scale).toFixed(2)+'px';
        item.el.style.opacity=(1-p).toFixed(3);
        item.el.style.transform='translate3d(-50%,-50%,0) translateY('+dy.toFixed(2)+'px) rotate('+rot.toFixed(3)+'deg)';
    }
}

function _xenoParseFallbackXpText(str){
    if(typeof str!=='string')return 0;
    const m=str.trim().match(/^([+\-]?\s*[\d.,]+)\s*([KMBT])?/i);
    if(!m)return 0;
    let num=parseFloat(m[1].replace(/\s+/g,'').replace(/,/g,''));
    if(!Number.isFinite(num)||num===0)return 0;
    const suf=(m[2]||'').toUpperCase();
    if(suf==='K')num*=1e3;
    else if(suf==='M')num*=1e6;
    else if(suf==='B')num*=1e9;
    else if(suf==='T')num*=1e12;
    return num;
}

function xenoTryHookXpGain(tries){
    const n=tries||0;
    const xpCls=SPEC_REFS.xpGainCls;
    if(!_xenoXpClsHooked&&xpCls&&xpCls.prototype){
        let listProp=null;
        for(const k of Object.getOwnPropertyNames(xpCls)){
            try{if(xpCls[k] instanceof Set){listProp=k;break;}}catch(e){}
        }
        if(listProp&&xpCls[listProp]&&!xpCls[listProp]._xenoXpListHooked){
            const setObj=xpCls[listProp];
            const _origAdd=setObj.add.bind(setObj);
            setObj.add=function(inst){
                if(xeno.v1UiEnabled&&inst&&inst.text){
                    inst.text.visible=!1;
                    inst.text._xenoHiddenByV1=!0;
                    if(!_xenoXpSetterHooked){
                        const now=performance.now();
                        if(now-_xenoV1LastShownAt>700){
                            const d=_xenoParseFallbackXpText(inst.text.text||'');
                            if(d!==0){
                                _xenoV1LastShownAt=now;
                                _xenoSpawnV1XpPopup(d,now);
                            }
                        }
                    }
                }
                return _origAdd(inst);
            };
            setObj._xenoXpListHooked=!0;
        }
        const _origUpd=xpCls.prototype.update;
        if(typeof _origUpd==='function'&&!xpCls.prototype._xenoXpUpdHooked){
            xpCls.prototype.update=function(dt,time){
                if(this&&this.text){
                    if(xeno.v1UiEnabled){
                        if(this.text.visible)this.text.visible=!1;
                        this.text._xenoHiddenByV1=!0;
                    }else if(this.text._xenoHiddenByV1){
                        this.text.visible=!0;
                        delete this.text._xenoHiddenByV1;
                    }
                }
                return _origUpd.apply(this,arguments);
            };
            xpCls.prototype._xenoXpUpdHooked=!0;
        }
        if(listProp&&xpCls.prototype._xenoXpUpdHooked)_xenoXpClsHooked=!0;
    }
    const g=getGame();
    const resObj=(g&&GP.resProp&&g[GP.resProp])?g[GP.resProp]:null;
    if(!_xenoXpSetterHooked&&resObj&&typeof resObj.xp==='number'){
        let _xpVal=resObj.xp;
        _xenoV1LastShownXp=_xpVal;
        try{
            Object.defineProperty(resObj,'xp',{
                configurable:!0,
                enumerable:!0,
                get(){return _xpVal;},
                set(nv){
                    const nextVal=Number(nv);
                    const val=Number.isFinite(nextVal)?nextVal:0;
                    _xpVal=val;
                    if(!xeno.v1UiEnabled){
                        _xenoV1LastShownXp=val;
                        _xenoV1LastShownAt=0;
                        return;
                    }
                    const now=performance.now();
                    if(val===0){
                        _xenoV1LastShownXp=0;
                        _xenoV1LastShownAt=0;
                        return;
                    }
                    const delta=val-_xenoV1LastShownXp;
                    if(delta!==0&&(now-_xenoV1LastShownAt)>700){
                        _xenoV1LastShownXp=val;
                        _xenoV1LastShownAt=now;
                        _xenoSpawnV1XpPopup(delta,now);
                    }
                }
            });
            _xenoXpSetterHooked=!0;
        }catch(e){}
    }
    if((!_xenoXpSetterHooked||!_xenoXpClsHooked)&&n<_XENO_MAX_HOOK_RETRIES){
        setTimeout(()=>xenoTryHookXpGain(n+1),200);
    }
}
xenoTryHookXpGain(0);

function xenoTryRenderHook(tries){
    if(_xenoRenderHooked)return;
    _xenoEnsureVisListeners();
    const n=tries||0;
    const game=getGame();
    if(!game||!game.loop){
        if(n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>xenoTryRenderHook(n+1), 200);
        return;
    }
    _xenoEnsurePixiRenderHook(game.loop);
    const loopProto=Object.getPrototypeOf(game.loop);
    if(loopProto&&loopProto.render){
        const _origRender=loopProto.render;
        const _patchedRender=function(...args){
            _xenoLoopInst=this;
            _xenoLastRenderAt=performance.now();
            if(this.renderer){
                if(!this.renderer._xenoPixiRenderHooked)_xenoEnsurePixiRenderHook(this);
                if(_xenoLastGcPerf!==xeno.perfModeEnabled){
                    _xenoLastGcPerf=xeno.perfModeEnabled;
                    _xenoSyncRendererGc(this.renderer);
                }
            }
            let r;
            let renderOk=!1;
            try{
                r=_origRender.apply(this,args);
                renderOk=!0;
            }finally{
                if(!renderOk&&!this.paused&&this.loop==null){
                    _xenoArmNativeLoop(this);
                }
            }
            if(xeno.perfModeEnabled){
                this._xenoLightningHidden=!0;
                if(this.lightning){
                    if(this.lightning.container)this.lightning.container.visible=!1;
                    if(this.lightning.layer)this.lightning.layer.visible=!1;
                }
            }else if(this._xenoLightningHidden){
                this._xenoLightningHidden=!1;
                if(this.lightning){
                    if(this.lightning.container)this.lightning.container.visible=!0;
                    if(this.lightning.layer)this.lightning.layer.visible=!0;
                }
            }
            if(CAPS.hideWorld){
                if(xeno.hideWorldEnabled){
                    _xenoLastAppliedHideFrame=!0;
                    xenoApplyHideWorld();
                }else if(_xenoLastAppliedHideFrame){
                    _xenoLastAppliedHideFrame=!1;
                    xenoApplyHideWorld();
                }
            }
            if(xeno.v1UiEnabled||_xenoV1XpPopups.length)_xenoSyncV1XpPopups(_xenoLastRenderAt);
            return r;
        };
        try{
            Object.defineProperty(loopProto,'render',{value:_patchedRender,writable:!0,configurable:!0});
        }catch(e){
            try{loopProto.render=_patchedRender}catch(e2){}
        }
        _xenoRenderHooked=!0;
        _xenoLoopInst=game.loop;
    }
}
xenoTryRenderHook(0);

let _xenoHideWorldRAFRunning=!1;
function xenoHideWorldLoop(){
    if(_xenoRenderHooked){_xenoHideWorldRAFRunning=!1;return;}
    if(CAPS.hideWorld&&xeno.hideWorldEnabled)xenoApplyHideWorld();
    requestAnimationFrame(xenoHideWorldLoop);
}
function xenoTryHideWorldLoop(tries){
    if(!CAPS.hideWorld||_xenoHideWorldRAFRunning||_xenoRenderHooked)return;
    const n=tries||0;
    const game=getGame();
    if(!game||!game.loop){
        if(n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>xenoTryHideWorldLoop(n+1), 200);
        return;
    }
    _xenoHideWorldRAFRunning=!0;
    requestAnimationFrame(xenoHideWorldLoop);
}
if(CAPS.hideWorld)xenoTryHideWorldLoop(0);

const _xenoTransCache=new Map();
const _xenoTransPending=new Map();
let _xenoTransBackoffUntil=0;
function xenoParseLangItem(txt){
    if(!txt)return 'en';
    if(txt.includes('RU'))return 'ru';
    if(txt.includes('TR'))return 'tr';
    if(txt.includes('AR'))return 'ar';
    if(txt.includes('DE'))return 'de';
    if(txt.includes('FR'))return 'fr';
    if(txt.includes('ES'))return 'es';
    return 'en';
}
function _xenoFixSurrogates(s){
    if(typeof s!=='string')return '';
    if(typeof s.toWellFormed==='function')return s.toWellFormed();
    let out='';
    for(let i=0;i<s.length;i++){
        const c=s.charCodeAt(i);
        if(c>=0xD800&&c<=0xDBFF){
            const n=(i+1<s.length)?s.charCodeAt(i+1):0;
            if(n>=0xDC00&&n<=0xDFFF){out+=s[i]+s[i+1];i++;}
        }else if(c<0xDC00||c>0xDFFF){
            out+=s[i];
        }
    }
    return out;
}
function _xenoGetChatMaxLen(){
    try{
        const ci=document.getElementById('chatInput');
        if(ci){
            const raw=ci.getAttribute('maxlength')||ci.maxLength;
            const n=parseInt(raw,10);
            if(Number.isFinite(n)&&n>0&&n<=100)return n;
        }
    }catch(e){}
    return 35;
}
function _xenoSanitizeChatMsg(text,maxLen){
    const limit=(typeof maxLen==='number'&&maxLen>0)?maxLen:_xenoGetChatMaxLen();
    const cleaned=_xenoFixSurrogates(typeof text==='string'?text:'').replace(/[\r\n\t\x00-\x1f\x7f]+/g,' ').replace(/\s+/g,' ').trim();
    if(!cleaned)return '';
    const cps=Array.from(cleaned);
    return (cps.length>limit?cps.slice(0,limit).join(''):cleaned).trim();
}
function _xenoExtractTranslation(data){
    if(typeof data==='string')return data.trim();
    if(data&&typeof data==='object'&&!Array.isArray(data)){
        if(Array.isArray(data.sentences)){
            return data.sentences.map(s=>(s&&typeof s.trans==='string')?s.trans:'').join('').trim();
        }
        return '';
    }
    if(!Array.isArray(data)||!data.length)return '';
    if(typeof data[0]==='string')return data[0].trim();
    if(Array.isArray(data[0])){
        if(typeof data[0][0]==='string')return data[0][0].trim();
        let acc='';
        for(let i=0;i<data[0].length;i++){
            const c=data[0][i];
            if(typeof c==='string')acc+=c;
            else if(Array.isArray(c)&&typeof c[0]==='string')acc+=c[0];
        }
        return acc.trim();
    }
    return '';
}
function xenoTranslate(text,targetLang){
    const raw=typeof text==='string'?text:'';
    const fixed=_xenoFixSurrogates(raw).replace(/[\r\n\t\x00-\x1f\x7f]+/g,' ').trim();
    if(!fixed||!/[A-Za-z\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF\u4E00-\u9FFF]/.test(fixed))return Promise.resolve(raw);
    const cps=Array.from(fixed);
    const trimmed=cps.length>300?cps.slice(0,300).join('').trim():fixed;
    const tl=targetLang||'en';
    const key=tl+'\0'+trimmed;
    if(_xenoTransCache.has(key))return Promise.resolve(_xenoTransCache.get(key));
    if(Date.now()<_xenoTransBackoffUntil)return Promise.resolve(raw);
    if(_xenoTransPending.has(key))return _xenoTransPending.get(key);
    const p=(async()=>{
        const ctrl=typeof AbortController!=='undefined'?new AbortController():null;
        const timer=ctrl?setTimeout(()=>{try{ctrl.abort()}catch(e){}},3000):null;
        try{
            const qEnc=encodeURIComponent(trimmed);
            const tlEnc=encodeURIComponent(tl);
            const endpoints=[
                'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl='+tlEnc+'&dt=t&q='+qEnc,
                'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl='+tlEnc+'&q='+qEnc,
            ];
            let rateLimitedOrBlocked=!1;
            for(const url of endpoints){
                try{
                    const resp=await origFetch(url,ctrl?{signal:ctrl.signal}:undefined);
                    if(resp&&resp.ok){
                        const data=await resp.json();
                        const out=_xenoExtractTranslation(data);
                        if(out){
                            const cleanOut=_xenoFixSurrogates(out).replace(/[\r\n\t\x00-\x1f\x7f]+/g,' ').replace(/\s+/g,' ').trim();
                            if(cleanOut){
                                if(_xenoTransCache.size>500)_xenoTransCache.clear();
                                _xenoTransCache.set(key,cleanOut);
                                return cleanOut;
                            }
                        }
                    }else if(resp&&resp.status===429){
                        rateLimitedOrBlocked=!0;
                    }
                }catch(e){
                    rateLimitedOrBlocked=!0;
                }
            }
            if(rateLimitedOrBlocked)_xenoTransBackoffUntil=Date.now()+15000;
        }finally{
            if(timer)clearTimeout(timer);
            _xenoTransPending.delete(key);
        }
        return raw;
    })();
    _xenoTransPending.set(key,p);
    return p;
}

let _xenoNetHooked=!1;
let _xenoOrigNetSend=null;
let _xenoLastLockAngle=null;
let _xenoLastLockQx=-1;
let _xenoLastLockQy=-1;
let _xenoLockTrim=0;
let _xenoLockPrevDesired=null;
let _xenoLockCmdSentAt=0;
let _xenoLockLastSrvAngle=null;
let _xenoLockSrvStableAt=0;
let _xenoLockCalibrated=!1;
let _xenoRawPtrX=0,_xenoRawPtrY=0,_xenoHasRawPtr=!1;
let _xenoLockPtrDirty=!1,_xenoLockNextCheckAt=0;
let _xenoCanvasRect=null,_xenoCanvasRectEl=null,_xenoCanvasRectAt=0;

function _xenoInvalidateCanvasRect(){_xenoCanvasRect=null;_xenoCanvasRectAt=0;}
function _xenoGetCanvasRect(canvas,now){
    if(!canvas||typeof canvas.getBoundingClientRect!=='function')return null;
    if(!_xenoCanvasRect||_xenoCanvasRectEl!==canvas||(now-_xenoCanvasRectAt)>250){
        _xenoCanvasRect=canvas.getBoundingClientRect();
        _xenoCanvasRectEl=canvas;
        _xenoCanvasRectAt=now;
    }
    return _xenoCanvasRect;
}

(function(){
    const onPtr=(e)=>{
        if(e&&e.isTrusted&&Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)){
            if(!_xenoHasRawPtr||e.clientX!==_xenoRawPtrX||e.clientY!==_xenoRawPtrY){
                _xenoRawPtrX=e.clientX;
                _xenoRawPtrY=e.clientY;
                _xenoHasRawPtr=!0;
                _xenoLockPtrDirty=!0;
            }
        }
    };
    if(typeof window!=='undefined'&&window.addEventListener){
        window.addEventListener('pointermove',onPtr,{passive:!0,capture:!0});
        if('onpointerrawupdate' in window)window.addEventListener('pointerrawupdate',onPtr,{passive:!0,capture:!0});
        window.addEventListener('resize',_xenoInvalidateCanvasRect,{passive:!0});
        window.addEventListener('scroll',_xenoInvalidateCanvasRect,{passive:!0,capture:!0});
    }
})();

function _xenoResetLockState(){
    _xenoLastLockQx=-1;
    _xenoLastLockQy=-1;
    _xenoLastLockAngle=null;
    _xenoLockTrim=0;
    _xenoLockPrevDesired=null;
    _xenoLockCmdSentAt=0;
    _xenoLockLastSrvAngle=null;
    _xenoLockSrvStableAt=0;
    _xenoLockCalibrated=!1;
    _xenoLockPtrDirty=!0;
    _xenoLockNextCheckAt=0;
    _xenoInvalidateCanvasRect();
}

function _xenoWrapAngle(a){
    return Math.atan2(Math.sin(a),Math.cos(a));
}

function xenoGetLockedAimAngle(g,player,now){
    if(!g||!player||!player.position)return null;
    const sr=CP_LOCK.input?g[CP_LOCK.input]:null;
    const cam=g.camera;
    if(cam&&typeof cam[CP_LOCK.screenToWorld]==='function'){
        let worldPos=null;
        const isMob=!!(g.SDK&&g.SDK.isMobile);
        if(!isMob&&_xenoHasRawPtr&&cam.canvas){
            const rect=_xenoGetCanvasRect(cam.canvas,now||performance.now());
            if(rect&&rect.width>0&&rect.height>0){
                const cx=(_xenoRawPtrX-rect.left)*(cam.canvas.width/rect.width);
                const cy=(_xenoRawPtrY-rect.top)*(cam.canvas.height/rect.height);
                worldPos=cam[CP_LOCK.screenToWorld](cx,cy);
            }
        }
        if(!worldPos&&sr){
            const ptrPos=sr[CP_LOCK.ptrPos];
            if(ptrPos&&Number.isFinite(ptrPos.x)&&Number.isFinite(ptrPos.y)){
                worldPos=cam[CP_LOCK.screenToWorld](ptrPos.x,ptrPos.y);
            }
        }
        if(worldPos&&Number.isFinite(worldPos.x)&&Number.isFinite(worldPos.y)){
            const dx=worldPos.x-player.position.x,dy=worldPos.y-player.position.y;
            if((dx*dx+dy*dy)>=1e-6){
                _xenoLastLockAngle=Math.atan2(dy,dx);
                return _xenoLastLockAngle;
            }
        }
    }
    if(_xenoLastLockAngle!==null)return _xenoLastLockAngle;
    return Number.isFinite(player.angle)?player.angle:0;
}

function xenoCalcLockedPtr(g,player,now){
    if(!g||!player)return null;
    const origin=(player.target&&player.target.position&&Number.isFinite(player.target.position.x)&&Number.isFinite(player.target.position.y))?player.target.position:player.position;
    if(!origin||!Number.isFinite(origin.x)||!Number.isFinite(origin.y))return null;
    const t=now||performance.now();
    const desiredAngle=xenoGetLockedAimAngle(g,player,t);
    if(desiredAngle===null||!Number.isFinite(desiredAngle))return null;
    if(_xenoLockPrevDesired===null){
        _xenoLockPrevDesired=desiredAngle;
        _xenoLockCalibrated=!1;
    }else{
        const delta=_xenoWrapAngle(desiredAngle-_xenoLockPrevDesired);
        if(Math.abs(delta)>0.03){
            _xenoLockTrim*=Math.max(0,Math.cos(delta));
            _xenoLockPrevDesired=desiredAngle;
            _xenoLockCalibrated=!1;
        }
    }
    const srvAngle=player.target&&Number.isFinite(player.target.angle)?player.target.angle:null;
    if(srvAngle!==null){
        if(_xenoLockLastSrvAngle===null||Math.abs(_xenoWrapAngle(srvAngle-_xenoLockLastSrvAngle))>0.025){
            _xenoLockLastSrvAngle=srvAngle;
            _xenoLockSrvStableAt=t;
        }
        if(!_xenoLockCalibrated&&_xenoLockCmdSentAt>0&&t-_xenoLockCmdSentAt>=280&&t-_xenoLockSrvStableAt>=120){
            _xenoLockCalibrated=!0;
            const err=_xenoWrapAngle(desiredAngle-srvAngle);
            if(Math.abs(err)>0.035&&Math.abs(err)<0.75){
                _xenoLockTrim=Math.max(-0.55,Math.min(0.55,_xenoLockTrim+err*0.9));
            }
        }
    }
    const angle=desiredAngle+_xenoLockTrim;
    const boundsMax=g.map&&g.map.bounds&&g.map.bounds.max;
    const maxX=(boundsMax&&boundsMax.x>0)?boundsMax.x:8500;
    const maxY=(boundsMax&&boundsMax.y>0)?boundsMax.y:6250;
    let tx=origin.x+Math.cos(angle);
    let ty=origin.y+Math.sin(angle);
    if(tx<0)tx=0;else if(tx>maxX)tx=maxX;
    if(ty<0)ty=0;else if(ty>maxY)ty=maxY;
    const fx=(tx/maxX)*65535,fy=(ty/maxY)*65535;
    const ix0=Math.max(0,Math.min(65535,Math.floor(fx))),ix1=Math.min(65535,ix0+1);
    const iy0=Math.max(0,Math.min(65535,Math.floor(fy))),iy1=Math.min(65535,iy0+1);
    let bestQx=Math.round(fx),bestQy=Math.round(fy),bestErr=1/0;
    const stepX=maxX/65535,stepY=maxY/65535;
    for(let i=0;i<2;i++){
        const qx=i===0?ix0:ix1;
        const wx=qx*stepX-origin.x;
        for(let j=0;j<2;j++){
            const qy=j===0?iy0:iy1;
            const wy=qy*stepY-origin.y;
            const d2=wx*wx+wy*wy;
            if(d2<0.25||d2>1.25)continue;
            const a=Math.atan2(wy,wx);
            const err=Math.abs(_xenoWrapAngle(a-angle));
            if(err<bestErr){bestErr=err;bestQx=qx;bestQy=qy;}
        }
    }
    return{qx:bestQx,qy:bestQy};
}

function xenoSendLockedPtr(g,sr,force,now){
    const net=g&&g.network;
    if(!net||typeof _xenoOrigNetSend!=='function')return;
    if(net.readyState&&net.readyState!=='open')return;
    const p=g.player;
    if(!p||p.spawned===!1||p.destroyed)return;
    const t=now||performance.now();
    const hz=(sr&&CP_LOCK.rateFn&&typeof sr[CP_LOCK.rateFn]==='function')?(sr[CP_LOCK.rateFn]()||30):30;
    const interval=1e3/Math.max(1,hz);
    _xenoLockPtrDirty=!1;
    _xenoLockNextCheckAt=t+interval;
    const q=xenoCalcLockedPtr(g,p,t);
    if(!q)return;
    if(!force&&q.qx===_xenoLastLockQx&&q.qy===_xenoLastLockQy)return;
    _xenoLastLockQx=q.qx;
    _xenoLastLockQy=q.qy;
    _xenoLockCmdSentAt=t;
    if(sr){
        sr[CP_LOCK.ptrNextAt]=Math.max(sr[CP_LOCK.ptrNextAt]||0,t-interval)+interval;
    }
    if(CP_LOCK.ptrPkt==null||!CP_LOCK.ptrXKey||!CP_LOCK.ptrYKey)return;
    _xenoOrigNetSend.call(net,CP_LOCK.ptrPkt,{[CP_LOCK.ptrXKey]:q.qx,[CP_LOCK.ptrYKey]:q.qy});
}

let _xenoAntiKickLastAt=performance.now();
let _xenoAntiKickHooked=!1;
let _xenoAntiKickFlip=!1;
function xenoSendAntiKickPacket(){
    if(!CAPS.antiKick||!xeno.antiKickEnabled)return !1;
    const g=getGame();
    const net=g&&g.network;
    if(!g||!net||typeof _xenoOrigNetSend!=='function')return !1;
    if(net.readyState&&net.readyState!=='open')return !1;
    if(CP_LOCK.ptrPkt==null||!CP_LOCK.ptrXKey||!CP_LOCK.ptrYKey)return !1;
    const sr=CP_LOCK.input?g[CP_LOCK.input]:null;
    const p=g.player;
    let qx=-1,qy=-1;
    if(CP_LOCK.movLock&&g[CP_LOCK.movLock]&&_xenoLastLockQx>=0&&_xenoLastLockQy>=0&&xeno.turnWithMLockEnabled){
        qx=_xenoLastLockQx;qy=_xenoLastLockQy;
    }else if(sr){
        const sub=sr.pointer||sr.mobile;
        if(sub&&CP_LOCK.ptrPrevX&&CP_LOCK.ptrPrevY&&sub[CP_LOCK.ptrPrevX]>=0&&sub[CP_LOCK.ptrPrevY]>=0){
            qx=sub[CP_LOCK.ptrPrevX];qy=sub[CP_LOCK.ptrPrevY];
        }
    }
    if((qx<0||qy<0)&&p&&p.spawned!==!1&&!(p.container&&p.container.destroyed)){
        const org=(p.target&&p.target.position&&Number.isFinite(p.target.position.x)&&Number.isFinite(p.target.position.y))?p.target.position:p.position;
        if(org&&Number.isFinite(org.x)&&Number.isFinite(org.y)){
            const bMax=g.map&&g.map.bounds&&g.map.bounds.max;
            const mx=(bMax&&bMax.x>0)?bMax.x:8500;
            const my=(bMax&&bMax.y>0)?bMax.y:6250;
            qx=Math.max(0,Math.min(65535,Math.round((org.x/mx)*65535)));
            qy=Math.max(0,Math.min(65535,Math.round((org.y/my)*65535)));
        }
    }
    if(qx<0||qy<0){qx=32768;qy=32768;}
    _xenoAntiKickFlip=!_xenoAntiKickFlip;
    const sendQx=_xenoAntiKickFlip?(qx<65535?qx+1:65534):(qx>0?qx-1:1);
    try{
        _xenoOrigNetSend.call(net,CP_LOCK.ptrPkt,{[CP_LOCK.ptrXKey]:sendQx,[CP_LOCK.ptrYKey]:qy});
        _xenoAntiKickLastAt=performance.now();
        return !0;
    }catch(e){return !1;}
}
function xenoInitAntiKick(){
    if(!CAPS.antiKick||_xenoAntiKickHooked)return;
    _xenoAntiKickHooked=!0;
    setInterval(()=>{
        if(!xeno.antiKickEnabled)return;
        if(performance.now()-_xenoAntiKickLastAt>=45000){
            xenoSendAntiKickPacket();
        }
    },1000);
}
if(CAPS.antiKick)xenoInitAntiKick();

function xenoTryNetHook(tries){
    if(_xenoNetHooked||!(CAPS.chatTrans||CAPS.movlock||CAPS.antiKick))return;
    const n=tries||0;
    const game=getGame();
    const net=game&&game.network;
    const fn=CP_CHAT.sendFn;
    if(!fn)return;
    if(!net||typeof net[fn]!=='function'){
        if(n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>xenoTryNetHook(n+1),200);
        return;
    }
    const proto=Object.getPrototypeOf(net);
    const targetObj=(proto&&typeof proto[fn]==='function')?proto:net;
    if(targetObj._xenoChatSendHooked){_xenoNetHooked=!0;return;}
    const _origSend=targetObj[fn];
    _xenoOrigNetSend=_origSend;
    const _patchedSend=function(pktId,payload,reliable){
        if(CAPS.movlock&&CP_LOCK.lockPkt!=null&&pktId===CP_LOCK.lockPkt){
            _xenoAntiKickLastAt=performance.now();
            const g=getGame();
            const sr=g&&CP_LOCK.input?g[CP_LOCK.input]:null;
            _xenoResetLockState();
            if(!xeno.turnWithMLockEnabled){
                return _origSend.apply(this,arguments);
            }
            if(payload&&payload[CP_LOCK.lockKey]){
                xenoSendLockedPtr(g,sr,!0);
            }else if(sr){
                if(sr.pointer){sr.pointer[CP_LOCK.ptrPrevX]=-1;sr.pointer[CP_LOCK.ptrPrevY]=-1;}
                if(sr.mobile){sr.mobile[CP_LOCK.ptrPrevX]=-1;sr.mobile[CP_LOCK.ptrPrevY]=-1;}
                if(typeof sr[CP_LOCK.sendPtr]==='function')sr[CP_LOCK.sendPtr](performance.now());
            }
            return this;
        }
        if(CP_LOCK.ptrPkt!=null&&pktId===CP_LOCK.ptrPkt){
            _xenoAntiKickLastAt=performance.now();
            if(CAPS.movlock){
                const g=getGame();
                if(g&&g[CP_LOCK.movLock]){
                    if(!xeno.turnWithMLockEnabled)return this;
                    const q=xenoCalcLockedPtr(g,g.player);
                    if(q){
                        _xenoLastLockQx=q.qx;
                        _xenoLastLockQy=q.qy;
                        return _origSend.call(this,pktId,{[CP_LOCK.ptrXKey]:q.qx,[CP_LOCK.ptrYKey]:q.qy},reliable);
                    }
                }
            }
        }
        if(CP_CHAT.pkt!=null&&pktId===CP_CHAT.pkt){_xenoAntiKickLastAt=performance.now();}
        if(CAPS.chatTrans&&xeno.outboundTransEnabled&&pktId===CP_CHAT.pkt&&payload&&typeof payload[CP_CHAT.key]==='string'){
            const chatMax=_xenoGetChatMaxLen();
            const origMsg=_xenoSanitizeChatMsg(payload[CP_CHAT.key],chatMax);
            if(origMsg){
                const targetLang=xeno.outboundLang||'en';
                const cacheKey=targetLang+'\0'+origMsg;
                if(_xenoTransCache.has(cacheKey)){
                    const cached=_xenoSanitizeChatMsg(_xenoTransCache.get(cacheKey),chatMax)||origMsg;
                    return _origSend.call(this,pktId,Object.assign({},payload,{[CP_CHAT.key]:cached}),reliable);
                }
                const self=this;
                const restPayload=Object.assign({},payload);
                const transPromise=xenoTranslate(origMsg,targetLang);
                self._xenoOutQueue=(self._xenoOutQueue||Promise.resolve()).then(async()=>{
                    const translated=await transPromise;
                    const finalMsg=_xenoSanitizeChatMsg(translated,chatMax)||origMsg;
                    restPayload[CP_CHAT.key]=finalMsg;
                    if(!self.readyState||self.readyState==='open'){
                        try{_origSend.call(self,pktId,restPayload,reliable);}catch(e){}
                    }
                }).catch(()=>{});
                return this;
            }
        }
        return _origSend.apply(this,arguments);
    };
    try{
        Object.defineProperty(targetObj,fn,{value:_patchedSend,writable:!0,configurable:!0});
    }catch(e){
        try{targetObj[fn]=_patchedSend}catch(e2){}
    }
    targetObj._xenoChatSendHooked=!0;
    _xenoNetHooked=!0;
}
if(CAPS.chatTrans||CAPS.movlock||CAPS.antiKick)xenoTryNetHook(0);

let _xenoMovLockHooked=!1;
function xenoTryMovLockHook(tries){
    if(!CAPS.movlock||_xenoMovLockHooked)return;
    const n=tries||0;
    const g=getGame();
    const sr=g&&CP_LOCK.input?g[CP_LOCK.input]:null;
    if(!sr||typeof sr[CP_LOCK.sendPtr]!=='function'){
        if(n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>xenoTryMovLockHook(n+1),200);
        return;
    }
    _xenoMovLockHooked=!0;
    setInterval(()=>{
        if(!xeno.turnWithMLockEnabled)return;
        const game=getGame();
        if(!game||!game[CP_LOCK.movLock]||!sr.initialized)return;
        const p=game.player;
        if(!p||p.spawned===!1||(p.container&&p.container.destroyed))return;
        const now=performance.now();
        if(now<(sr[CP_LOCK.ptrNextAt]||0)-1)return;
        if(_xenoLockPtrDirty||now>=_xenoLockNextCheckAt){
            xenoSendLockedPtr(game,sr,!1,now);
        }
    },4);
}
if(CAPS.movlock)xenoTryMovLockHook(0);

const _xenoCatalogByAnimal=new Map();
const _xenoItemNames=new Map();
const _xenoAnimCache=new Map();
let _xenoAuthoritativeCatalog=!1;
let _xenoCatalogPromise=null;
let _xenoWbProto=null;
let _xenoOrigEqDesc=null;
let _xenoOrigLvDesc=null;
let _xenoWbHooked=!1;
let _xenoSetPlayerHooked=!1;
let _xenoOwnerPosHooked=!1;
let _xenoAbilHooksDone=!1;
const _xenoFbProbeCache=new Map();
const _XENO_FIREBALL_ALIASES={
    dragon_firey:'dragon_fiery',
    king_dragon_classic:'king_dragon',
    king_dragon_bday_mistik:'birthday_mistik',
    black_dragon_community25_aurorablackdragon:'black_dragon_aurora',
    king_dragon_community25_kingnightbringer:'king_dragon_king_nightbringer',
    king_dragon_stan:'king_dragon_king_stan'
};
const _XENO_KNOWN_FIREBALLS=new Set([
    'birthday_mistik','black_dragon_aurora','black_dragon_azure','black_dragon_classic',
    'black_dragon_classiccolossal','black_dragon_streamline','dragon_astral','dragon_classic',
    'dragon_fiery','dragon_gold','dragon_mythical_serpent','dragon_pike','dragon_purple_haze',
    'dragon_rose','king_dragon','king_dragon_king_mistik','king_dragon_king_nightbringer',
    'king_dragon_king_stan','king_dragon_queen_celeste','king_dragon_queen_scarlet',
    'lava_monster_classic','phoenix_alpha','phoenix_aqua','phoenix_ash','phoenix_classic',
    'phoenix_ice','phoenix_icicle','phoenix_red_giant','phoenix_sundown_flames','unreleased_bd'
]);
const _XENO_TORNADO_SUBSPECIES={
    phoenix_alpha:1,
    phoenix_aqua:2,
    phoenix_ash:3,
    phoenix_astral:4,
    phoenix_copper:5,
    phoenix_gold:6,
    phoenix_ice:7,
    phoenix_red_giant:8,
    phoenix_sundown_flames:9
};

let _xenoCachedCfgSrc=null;
let _xenoCachedCfgObj={axisURL:'https://api.mope.io',s3PublicUrl:'https://s3.mope.io/mope-prod'};
function _xenoGetConfig(){
    const g=getGame();
    const cfg=(g&&GP.config&&g[GP.config])?g[GP.config]:null;
    if(cfg!==_xenoCachedCfgSrc){
        _xenoCachedCfgSrc=cfg;
        _xenoCachedCfgObj={
            axisURL:((cfg&&cfg.axisURL)||'https://api.mope.io').replace(/\/$/,''),
            s3PublicUrl:((cfg&&cfg.s3PublicUrl)||'https://s3.mope.io/mope-prod').replace(/\/$/,''),
        };
    }
    return _xenoCachedCfgObj;
}

function _xenoIsValidTex(tex){
    return !!(tex&&!tex.destroyed&&tex.width>1&&tex.height>1&&(!tex.source||!tex.source.destroyed));
}

function xenoGetEntitySlug(ent){
    if(!ent||typeof ent.species!=='number'||ent.species<0)return '';
    const sp=SKIN_REFS.species;
    if(sp&&typeof sp[ent.species]==='string')return sp[ent.species];
    return '';
}

function xenoFormatAnimalTitle(slug){
    if(!slug)return '';
    return slug.replace(/[_-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
}

function xenoFormatSkinLabel(skinId,animalSlug){
    if(!skinId)return 'Default';
    if(_xenoItemNames.has(skinId))return _xenoItemNames.get(skinId);
    let clean=skinId;
    if(animalSlug&&clean.startsWith(animalSlug+'_'))clean=clean.slice(animalSlug.length+1);
    return clean.replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().replace(/\b\w/g,c=>c.toUpperCase())||skinId;
}

function _xenoAddSkinToCatalog(animalSlug,skinId,displayName,rarity,heuristic){
    if(!animalSlug||!skinId||typeof skinId!=='string'||skinId.startsWith('default_'))return;
    let map=_xenoCatalogByAnimal.get(animalSlug);
    if(!map){map=new Map();_xenoCatalogByAnimal.set(animalSlug,map);}
    const prev=map.get(skinId);
    const label=(displayName&&String(displayName).trim())||_xenoItemNames.get(skinId)||(prev&&prev.name)||xenoFormatSkinLabel(skinId,animalSlug);
    if(displayName&&String(displayName).trim())_xenoItemNames.set(skinId,String(displayName).trim());
    if(!prev||(prev._heuristic&&!heuristic)){
        map.set(skinId,{id:skinId,name:label,rarity:(rarity||(prev&&prev.rarity)||'common').toLowerCase(),_heuristic:!!heuristic});
    }else if(label&&label!==prev.name&&_xenoItemNames.has(skinId)){
        prev.name=label;
    }
}

function xenoIngestCatalogItems(items){
    if(!Array.isArray(items)||!items.length)return;
    let added=!1;
    if(!_xenoAuthoritativeCatalog){
        _xenoAuthoritativeCatalog=!0;
        for(const m of _xenoCatalogByAnimal.values()){
            for(const [k,v] of m.entries()){
                if(v&&v._heuristic)m.delete(k);
            }
        }
    }
    for(const item of items){
        if(!item||item.type!=='SKIN')continue;
        const meta=item.metadata;
        const forAnimal=meta&&typeof meta.forAnimal==='string'?meta.forAnimal:'';
        if(!forAnimal||meta.isDefault)continue;
        _xenoAddSkinToCatalog(forAnimal,item.id,item.displayName,item.rarity,!1);
        added=!0;
    }
    if(added)xenoRefreshSkinDropdown();
}

function xenoIngestStoreData(data){
    if(!data||typeof data!=='object')return;
    const products=[];
    if(Array.isArray(data.shelves)){
        for(const s of data.shelves){
            if(s&&Array.isArray(s.products))products.push(...s.products);
        }
    }
    if(Array.isArray(data.catalog))products.push(...data.catalog);
    let added=!1;
    const pushProd=(p)=>{
        if(!p||p.itemType!=='SKIN'||!p.forAnimal)return;
        const id=p.itemId||p.id;
        if(!id)return;
        _xenoAddSkinToCatalog(p.forAnimal,id,p.displayName||p.name,p.itemRarity||p.rarity,!1);
        added=!0;
    };
    for(const p of products){
        if(!p)continue;
        pushProd(p);
        if(Array.isArray(p.bundleContents)){
            for(const bc of p.bundleContents)pushProd(bc);
        }
    }
    if(added)xenoRefreshSkinDropdown();
}

function xenoIngestItemsTranslations(obj){
    if(!obj||typeof obj!=='object')return;
    for(const [id,val] of Object.entries(obj)){
        const dn=(val&&typeof val==='object'&&typeof val.displayName==='string')?val.displayName.trim():'';
        if(dn)_xenoItemNames.set(id,dn);
    }
    for(const [slug,map] of _xenoCatalogByAnimal.entries()){
        for(const item of map.values()){
            if(_xenoItemNames.has(item.id))item.name=_xenoItemNames.get(item.id);
        }
    }
    if(!_xenoAuthoritativeCatalog&&SKIN_REFS.species){
        const slugs=Object.values(SKIN_REFS.species).filter(v=>typeof v==='string').sort((a,b)=>b.length-a.length);
        for(const [id,val] of Object.entries(obj)){
            const dn=(val&&typeof val==='object'&&typeof val.displayName==='string')?val.displayName.trim():'';
            if(!dn)continue;
            if(/^(default_|avatar_|pet_|aura_|bundle_|ability_|pass_|pack_|coin|gem)/.test(id))continue;
            const slug=slugs.find(s=>id.startsWith(s+'_'));
            if(!slug)continue;
            const suffix=id.slice(slug.length+1);
            if(!suffix||/(^|_)(avatar|pet|aura|ability|bite|claw|stomp|fireball|bundle|pack|badge|icon|emote|pass\d*)$/i.test(suffix))continue;
            _xenoAddSkinToCatalog(slug,id,dn,'common',!0);
        }
    }
    xenoRefreshSkinDropdown();
}

function xenoHandleCatalogResponse(url,data){
    if(!url||!data)return;
    if(url.includes('/inventory/catalog')&&Array.isArray(data.items)){
        xenoIngestCatalogItems(data.items);
    }else if(url.includes('/store')&&typeof data==='object'&&(Array.isArray(data.shelves)||Array.isArray(data.catalog))){
        xenoIngestStoreData(data);
    }else if(url.includes('/translations/items/')&&typeof data==='object'){
        xenoIngestItemsTranslations(data);
    }
}

function xenoEnsureCatalogLoaded(force){
    if(_xenoCatalogPromise&&!force)return _xenoCatalogPromise;
    _xenoCatalogPromise=(async()=>{
        const {axisURL,s3PublicUrl}=_xenoGetConfig();
        const tasks=[];
        tasks.push(origFetch(s3PublicUrl+'/translations/items/en.json').then(r=>r&&r.ok?r.json():null).then(d=>{if(d)xenoIngestItemsTranslations(d);}).catch(()=>{}));
        tasks.push(origFetch(axisURL+'/store',{credentials:'include'}).then(r=>r&&r.ok?r.json():null).then(d=>{if(d)xenoIngestStoreData(d);}).catch(()=>{}));
        tasks.push(origFetch(axisURL+'/inventory/catalog?type=SKIN',{credentials:'include'}).then(r=>r&&r.ok?r.json():null).then(d=>{if(d&&Array.isArray(d.items))xenoIngestCatalogItems(d.items);}).catch(()=>{}));
        await Promise.all(tasks);
        xenoRefreshSkinDropdown();
    })();
    return _xenoCatalogPromise;
}

function xenoIsLocalPlayerEntity(ent){
    if(!ent||ent.type!=='animal')return !1;
    const g=getGame();
    if(!g)return !1;
    if(g.player&&ent===g.player)return !0;
    const pidKey=GP.playerId;
    if(pidKey&&g[pidKey]!=null&&ent.id!=null&&ent.id===g[pidKey])return !0;
    return !1;
}

function xenoGetSkinOverrideFor(ent){
    if(!xeno.skinChangerEnabled)return null;
    if(!xenoIsLocalPlayerEntity(ent))return null;
    const slug=xenoGetEntitySlug(ent);
    if(!slug)return null;
    const sel=xeno.selectedSkins&&xeno.selectedSkins[slug];
    return (typeof sel==='string'&&sel.length>0)?sel:null;
}

function xenoFetchSkinAnimation(skinId){
    if(!skinId)return Promise.resolve(null);
    const cached=_xenoAnimCache.get(skinId);
    if(cached&&cached.until>Date.now())return cached.value;
    const {axisURL}=_xenoGetConfig();
    const url=axisURL+'/inventory/skins/'+encodeURIComponent(skinId)+'/animation';
    const p=origFetch(url).then(async r=>{
        if(!r||r.status===404)return null;
        if(!r.ok)return null;
        const j=await r.json();
        return (j&&typeof j==='object'&&'animation'in j)?j.animation:null;
    }).catch(()=>null);
    _xenoAnimCache.set(skinId,{until:Date.now()+60000,value:p});
    if(_xenoAnimCache.size>512){
        const k=_xenoAnimCache.keys().next().value;
        if(k!==undefined)_xenoAnimCache.delete(k);
    }
    return p;
}

function xenoSyncHudSkin(ent){
    try{
        const hud=SKIN_REFS.hud;
        if(hud&&'equippedItemId'in hud&&xenoIsLocalPlayerEntity(ent)){
            hud.equippedItemId=ent.equippedItemId||'';
        }
    }catch(e){}
}

function xenoApplySkinAnimation(ent,skinId,origSetAnim){
    if(!ent)return;
    const req=(ent._xenoAnimReq=(ent._xenoAnimReq||0)+1);
    const applyFn=origSetAnim||(_xenoWbProto&&_xenoWbProto._xenoOrigSetSkinAnim);
    if(typeof applyFn!=='function')return;
    if(!skinId){
        ent._xenoAllowAnim=!0;
        try{Promise.resolve(applyFn.call(ent,null)).catch(()=>{});}finally{ent._xenoAllowAnim=!1;}
        return;
    }
    xenoFetchSkinAnimation(skinId).then(anim=>{
        if(!ent.spawned||ent._xenoAnimReq!==req)return;
        ent._xenoAllowAnim=!0;
        try{return applyFn.call(ent,anim);}finally{ent._xenoAllowAnim=!1;}
    }).catch(()=>{});
}

const _XENO_BASE_FIELDS=new Set(Array.isArray(CP_ENT.baseFields)?CP_ENT.baseFields:[]);

function _xenoHasValidSubSprites(ent){
    if(!ent)return !1;
    if(ent.sprites&&typeof ent.sprites==='object'){
        const vals=Object.values(ent.sprites);
        for(let i=0;i<vals.length;i++){
            const sp=vals[i];
            if(sp&&!sp.destroyed&&sp.visible&&_xenoIsValidTex(sp.texture))return !0;
        }
    }
    if(ent.skinAnimator&&Array.isArray(ent.skinAnimator.layers)){
        const layers=ent.skinAnimator.layers;
        for(let i=0;i<layers.length;i++){
            const sp=layers[i]&&layers[i].sprite;
            if(sp&&!sp.destroyed&&sp.visible&&_xenoIsValidTex(sp.texture))return !0;
        }
    }
    return !1;
}

const _XENO_HIDE_BASE_SKIP=new Set(['flying','usingAbility1','sprites','hole','spawned','destroyed','visible','base','diving','parked','shivering','skin','body','container','effects','skinAnimator']);
function _xenoIsBaseStateHidden(ent){
    if(!ent)return !1;
    if(ent.flying||ent.usingAbility1)return !0;
    let hp=CP_ENT.hideBaseProp;
    if(hp===undefined&&_xenoWbProto){
        hp=null;
        try{
            const names=Object.getOwnPropertyNames(_xenoWbProto);
            for(let i=0;i<names.length;i++){
                const desc=Object.getOwnPropertyDescriptor(_xenoWbProto,names[i]);
                if(!desc||typeof desc.value!=='function')continue;
                const s=String(desc.value);
                if(s.includes('this.flying')&&s.includes('this.usingAbility1')){
                    const matches=s.match(/this\.([A-Za-z0-9_$]+)/g);
                    if(matches){
                        for(let j=0;j<matches.length;j++){
                            const p=matches[j].slice(5);
                            if(!_XENO_HIDE_BASE_SKIP.has(p)){hp=p;break;}
                        }
                    }
                    if(hp)break;
                }
            }
        }catch(e){}
        CP_ENT.hideBaseProp=hp;
    }
    return !!(hp&&ent[hp]);
}

function _xenoTagBaselineTree(ent,mergeNew){
    if(!ent)return;
    if(ent._xenoBaselineTagged&&!mergeNew)return;
    ent._xenoBaselineTagged=!0;
    const tag=(node)=>{
        if(!node||typeof node!=='object')return;
        if(!node._xenoBaseChild){
            node._xenoBaseChild=!0;
            if(node.zIndex!==undefined)node._xenoOrigZ=node.zIndex;
            if('mask'in node)node._xenoOrigMask=node.mask||null;
        }
        if(Array.isArray(node.children)){
            for(const c of node.children)tag(c);
        }
    };
    if(ent.container)tag(ent.container);
    if(ent.base&&ent._xenoInitBaseVis===undefined&&!_xenoIsBaseStateHidden(ent)){
        ent._xenoInitBaseVis=ent.sprites?ent.base.visible:!0;
    }
    if(ent.ability&&ent._xenoInitAbVis===undefined)ent._xenoInitAbVis=ent.ability.visible;
}

function _xenoCleanupExtraSkinSprites(ent){
    if(!ent)return;
    try{
        if(ent.skinAnimator&&typeof ent.skinAnimator.destroy==='function')ent.skinAnimator.destroy();
    }catch(e){}
    ent.skinAnimator=void 0;
    if(!ent._xenoBaselineTagged){
        _xenoTagBaselineTree(ent);
    }
    const destroyedSet=new Set();
    const skipNodes=new Set();
    if(ent.HUD)skipNodes.add(ent.HUD);
    if(ent.effects&&ent.effects.container)skipNodes.add(ent.effects.container);
    if(ent.bubblesContainer)skipNodes.add(ent.bubblesContainer);
    if(ent.health&&ent.health.container)skipNodes.add(ent.health.container);
    if(ent._xenoOppResBar&&ent._xenoOppResBar.container)skipNodes.add(ent._xenoOppResBar.container);
    const keepNodes=new Set();
    if(ent.base)keepNodes.add(ent.base);
    if(ent.body)keepNodes.add(ent.body);
    if(ent.skin)keepNodes.add(ent.skin);
    if(ent.silhouette)keepNodes.add(ent.silhouette);
    if(ent.outline)keepNodes.add(ent.outline);
    if(ent.name)keepNodes.add(ent.name);
    if(ent.arenaWins)keepNodes.add(ent.arenaWins);
    if(ent.resourceIndicator)keepNodes.add(ent.resourceIndicator);
    const sweep=(node)=>{
        if(!node||!Array.isArray(node.children))return;
        for(let i=node.children.length-1;i>=0;i--){
            const ch=node.children[i];
            if(!ch)continue;
            if(skipNodes.has(ch))continue;
            if(!ch._xenoBaseChild&&!keepNodes.has(ch)){
                destroyedSet.add(ch);
                try{node.removeChild(ch);}catch(e){}
                try{if(!ch.destroyed&&typeof ch.destroy==='function')ch.destroy({children:!0});}catch(e){}
            }else{
                if(ch._xenoOrigZ!==undefined)ch.zIndex=ch._xenoOrigZ;
                if('_xenoOrigMask'in ch&&ch.mask!==ch._xenoOrigMask){
                    try{
                        if(ch._xenoOrigMask===null&&typeof ch.setMask==='function')ch.setMask({mask:null});
                        ch.mask=ch._xenoOrigMask;
                    }catch(e){}
                }
                sweep(ch);
            }
        }
    };
    if(ent.container)sweep(ent.container);
    if(destroyedSet.size>0){
        for(const k of Object.keys(ent)){
            if(k.startsWith('_xeno'))continue;
            const val=ent[k];
            if(!val||typeof val!=='object')continue;
            if(destroyedSet.has(val)){
                ent[k]=void 0;
            }else if(Array.isArray(val)){
                if(val.some(it=>it&&(destroyedSet.has(it)||(it.circle&&destroyedSet.has(it.circle))))){
                    val.length=0;
                }
            }else if((val.sprite&&destroyedSet.has(val.sprite))||(val.minimalBody&&destroyedSet.has(val.minimalBody))||(val.left&&destroyedSet.has(val.left))){
                ent[k]=void 0;
            }
        }
    }
    if(ent.base&&!ent.base.destroyed&&!_xenoIsBaseStateHidden(ent)){
        ent.base.visible=ent.sprites?((ent._xenoInitBaseVis!==undefined)?ent._xenoInitBaseVis:!1):!0;
        if(ent.base.scale&&(!Number.isFinite(ent.base.scale.x)||!Number.isFinite(ent.base.scale.y))){
            ent.base.scale.set(1);
        }
    }
    if(ent.skin&&!ent.skin.destroyed)ent.skin.visible=!0;
    if(ent.body&&!ent.body.destroyed&&!ent.hole)ent.body.visible=!0;
    if(ent.wing1&&!ent.wing1.destroyed)ent.wing1.visible=!0;
    if(ent.wing2&&!ent.wing2.destroyed)ent.wing2.visible=!0;
    if(ent.ability&&!ent.ability.destroyed&&ent._xenoInitAbVis!==undefined)ent.ability.visible=ent._xenoInitAbVis;
}

function _xenoWrapSubclassInit(ent){
    if(!ent||!_xenoWbProto)return;
    const proto=Object.getPrototypeOf(ent);
    if(!proto||proto===_xenoWbProto)return;
    if(!Object.prototype.hasOwnProperty.call(proto,'init')||proto._xenoSubInitWrapped)return;
    const origSubInit=proto.init;
    if(typeof origSubInit!=='function')return;
    proto._xenoSubInitWrapped=!0;
    proto.init=async function(...args){
        if(!this._xenoBaselineTagged)_xenoTagBaselineTree(this);
        const r=await origSubInit.apply(this,args);
        if(!this._xenoRefreshing)_xenoTagBaselineTree(this,!0);
        if(CAPS.skin&&xeno.skinChangerEnabled&&this.spawned&&!this.destroyed&&this.base&&!this.base.destroyed&&!_xenoIsBaseStateHidden(this)){
            if(!_xenoHasValidSubSprites(this))this.base.visible=!0;
        }
        return r;
    };
}

function _xenoHookSkinUnload(wbCls){
    if(!wbCls||wbCls._xenoUnloadHooked)return;
    let fnName=CP_SKIN.skinUnloadFn||null;
    if(!fnName||typeof wbCls[fnName]!=='function'){
        try{
            const names=Object.getOwnPropertyNames(wbCls);
            for(let i=0;i<names.length;i++){
                const n=names[i];
                if(n==='length'||n==='name'||n==='prototype')continue;
                const fn=wbCls[n];
                if(typeof fn==='function'&&fn.length===1&&String(fn).includes('/items/')){fnName=n;break;}
            }
        }catch(e){}
    }
    if(!fnName||typeof wbCls[fnName]!=='function')return;
    const origUnload=wbCls[fnName];
    wbCls[fnName]=function(skinId){
        if(CAPS.skin&&xeno.skinChangerEnabled&&skinId){
            if(xeno.selectedSkins&&Object.values(xeno.selectedSkins).includes(skinId))return;
            const g=getGame();
            const p=g&&g.player;
            if(p&&(p._xenoAppliedSkin===skinId||p.equippedItemId===skinId))return;
            for(const a of _xenoTrackedAnimals){
                if(a&&a.spawned&&!a.destroyed&&a._xenoAppliedSkin===skinId)return;
            }
        }
        return origUnload.apply(this,arguments);
    };
    wbCls._xenoUnloadHooked=!0;
}

function _xenoInstallWbHooks(wbProto){
    if(!wbProto||_xenoWbHooked)return;
    _xenoWbHooked=!0;
    _xenoWbProto=wbProto;
    const ivProto=Object.getPrototypeOf(wbProto);
    try{_xenoHookSkinUnload(wbProto.constructor);}catch(e){}
    if(ivProto)_xenoHookOwnerPosProto(ivProto);

    if(ivProto)_xenoHookCleanupProto(ivProto);

    if(CAPS.showHoleAnimals){
        const opProp=CP_ENT.opacityGetter;
        const opDesc=opProp?(Object.getOwnPropertyDescriptor(wbProto,opProp)||(ivProto&&Object.getOwnPropertyDescriptor(ivProto,opProp))):null;
        if(opProp&&opDesc&&typeof opDesc.get==='function'&&!wbProto._xenoOpacityHooked){
            try{
                Object.defineProperty(wbProto,opProp,{
                    get:function(){
                        if(xeno.showHoleAnimalsEnabled&&this.hole&&this.spawned!==!1&&!(this.container&&this.container.destroyed)&&!this.parked&&!xenoIsLocalPlayerEntity(this)){
                            if(!_xenoIsEntitySyncLive(this))return 0;
                            const _h=this.hole;
                            const hasVis=('visible' in this);
                            const _v=this.visible;
                            this.hole=null;
                            if(hasVis)this.visible=!0;
                            let baseAlpha=0;
                            try{baseAlpha=opDesc.get.call(this);}finally{
                                this.hole=_h;
                                if(hasVis)this.visible=_v;
                            }
                            return baseAlpha>0?baseAlpha*0.5:0;
                        }
                        return opDesc.get.call(this);
                    },
                    configurable:!0,
                    enumerable:opDesc.enumerable!==!1
                });
                wbProto._xenoOpacityHooked=!0;
            }catch(e){}
        }
    }
    if(CAPS.showUnderwaterAnimals){
        const diveProp=CP_ENT.divingAlphaGetter;
        const diveDesc=diveProp?(Object.getOwnPropertyDescriptor(wbProto,diveProp)||(ivProto&&Object.getOwnPropertyDescriptor(ivProto,diveProp))):null;
        if(diveProp&&diveDesc&&typeof diveDesc.get==='function'&&!wbProto._xenoDiveHooked){
            try{
                Object.defineProperty(wbProto,diveProp,{
                    get:function(){
                        if(xeno.showUnderwaterAnimalsEnabled&&((this.effects&&this.effects.diving)||this.diving)&&this.spawned!==!1&&!(this.container&&this.container.destroyed)&&!this.parked&&!xenoIsLocalPlayerEntity(this)){
                            return _xenoIsEntitySyncLive(this)?0.15:0;
                        }
                        return diveDesc.get.call(this);
                    },
                    configurable:!0,
                    enumerable:diveDesc.enumerable!==!1
                });
                wbProto._xenoDiveHooked=!0;
            }catch(e){}
        }
    }
    if(CAPS.showHoleAnimals||CAPS.showUnderwaterAnimals){
        const renDesc=Object.getOwnPropertyDescriptor(wbProto,'renderable')||(ivProto&&Object.getOwnPropertyDescriptor(ivProto,'renderable'));
        if(renDesc&&typeof renDesc.get==='function'&&!wbProto._xenoRenderableHooked){
            try{
                Object.defineProperty(wbProto,'renderable',{
                    get:function(){
                        const wantHole=!!(CAPS.showHoleAnimals&&xeno.showHoleAnimalsEnabled&&this.hole);
                        const wantDive=!!(CAPS.showUnderwaterAnimals&&xeno.showUnderwaterAnimalsEnabled&&(this.diving||(this.effects&&this.effects.diving)));
                        if(this.type==='animal'&&(wantHole||wantDive)&&!xenoIsLocalPlayerEntity(this)){
                            if(!_xenoIsEntitySyncLive(this))return !1;
                            const r=renDesc.get.call(this);
                            if(r)return !0;
                            const tp=CP_ENT.entTick;
                            const net=SKIN_REFS.netCls;
                            if(tp&&net&&typeof net[tp]==='number'&&typeof this[tp]==='number'&&this[tp]!==net[tp]){
                                const savedTick=this[tp];
                                this[tp]=net[tp];
                                try{return renDesc.get.call(this);}finally{this[tp]=savedTick;}
                            }
                            return r;
                        }
                        return renDesc.get.call(this);
                    },
                    configurable:!0,
                    enumerable:renDesc.enumerable!==!1
                });
                wbProto._xenoRenderableHooked=!0;
            }catch(e){}
        }
    }

    const eqDesc=CAPS.skin?Object.getOwnPropertyDescriptor(wbProto,'equippedItemId'):null;
    if(eqDesc&&typeof eqDesc.get==='function'){
        _xenoOrigEqDesc=eqDesc;
        try{
            Object.defineProperty(wbProto,'equippedItemId',{
                get:function(){
                    const ov=xenoGetSkinOverrideFor(this);
                    if(ov!==null)return ov;
                    return eqDesc.get.call(this);
                },
                configurable:!0,
                enumerable:eqDesc.enumerable!==!1
            });
        }catch(e){}
    }

    const lvProp=CAPS.skin?CP_SKIN.skinPath:null;
    const lvDesc=lvProp?Object.getOwnPropertyDescriptor(wbProto,lvProp):null;
    if(lvProp&&lvDesc&&typeof lvDesc.get==='function'){
        _xenoOrigLvDesc=lvDesc;
        try{
            Object.defineProperty(wbProto,lvProp,{
                get:function(){
                    const ov=xenoGetSkinOverrideFor(this);
                    if(ov){
                        const {s3PublicUrl}=_xenoGetConfig();
                        return s3PublicUrl+'/items/'+ov+'/';
                    }
                    return lvDesc.get.call(this);
                },
                configurable:!0,
                enumerable:lvDesc.enumerable!==!1
            });
        }catch(e){}
    }

    const origSetAnim=wbProto.setSkinAnimation;
    if(CAPS.skin&&typeof origSetAnim==='function'){
        wbProto._xenoOrigSetSkinAnim=origSetAnim;
        wbProto.setSkinAnimation=function(anim){
            if(this._xenoAnimManaged&&!this._xenoAllowAnim){
                return Promise.resolve();
            }
            return origSetAnim.apply(this,arguments);
        };
    }

    const origWbInit=wbProto.init;
    if(typeof origWbInit==='function'){
        wbProto.init=async function(...args){
            if(this.type==='animal')_xenoTrackedAnimals.add(this);
            if(!CAPS.skin)return origWbInit.apply(this,args);
            const texLoad=typeof SKIN_REFS.texLoad==='function'?SKIN_REFS.texLoad:null;
            if(this._xenoRefreshing){
                const ov=xenoGetSkinOverrideFor(this);
                this._xenoAppliedSkin=ov||'';
                this._xenoAnimManaged=!!ov;
                if(typeof origSetAnim==='function'){
                    this._xenoAllowAnim=!0;
                    try{Promise.resolve(origSetAnim.call(this,null)).catch(()=>{});}catch(e){}
                    this._xenoAllowAnim=!1;
                }
                if(texLoad&&this.base&&lvProp){
                    const bodyReq=(this._xenoBodyReq=(this._xenoBodyReq||0)+1);
                    try{
                        let tex=await texLoad(this[lvProp]+'body');
                        if(!_xenoIsValidTex(tex)&&ov&&lvDesc&&typeof lvDesc.get==='function'){
                            tex=await texLoad(lvDesc.get.call(this)+'body');
                        }
                        if(this.spawned&&this._xenoBodyReq===bodyReq&&this.base&&!this.base.destroyed&&_xenoIsValidTex(tex)){
                            this.base.texture=tex;
                            if(this.base.scale&&(!Number.isFinite(this.base.scale.x)||!Number.isFinite(this.base.scale.y))){
                                this.base.scale.set(1);
                            }
                            if(!this.sprites&&!_xenoIsBaseStateHidden(this))this.base.visible=!0;
                        }
                    }catch(e){}finally{
                        if(this._xenoBodyReq===bodyReq)this._xenoTexRepairing=!1;
                    }
                }else{
                    this._xenoTexRepairing=!1;
                }
                const targetAnimId=ov||(eqDesc&&typeof eqDesc.get==='function'?eqDesc.get.call(this):'');
                xenoApplySkinAnimation(this,targetAnimId,origSetAnim);
                xenoSyncHudSkin(this);
                return this;
            }
            _xenoTagBaselineTree(this);
            const ov=xenoGetSkinOverrideFor(this);
            this._xenoAppliedSkin=ov||'';
            this._xenoAnimManaged=!!ov;
            this._xenoIniting=!0;
            this._xenoSpawnInitAt=performance.now();
            let r;
            try{
                r=await origWbInit.apply(this,args);
            }finally{
                this._xenoIniting=!1;
            }
            _xenoTagBaselineTree(this,!0);
            const ovAfter=xenoGetSkinOverrideFor(this);
            if(ovAfter&&!ov){
                this._xenoTexRepairing=!1;
                xenoRefreshEntitySkin(this);
                return r;
            }
            if(ov)xenoApplySkinAnimation(this,ov,origSetAnim);
            if(texLoad&&this.base&&!this.base.destroyed&&ov&&lvProp&&lvDesc&&typeof lvDesc.get==='function'){
                try{
                    if(!_xenoIsValidTex(this.base.texture)){
                        let fbTex=await texLoad(this[lvProp]+'body');
                        if(!_xenoIsValidTex(fbTex))fbTex=await texLoad(lvDesc.get.call(this)+'body');
                        if(this.spawned&&this.base&&!this.base.destroyed&&!_xenoIsValidTex(this.base.texture)&&_xenoIsValidTex(fbTex)){
                            this.base.texture=fbTex;
                        }
                    }
                }catch(e){}
            }
            if(this.base&&!this.base.destroyed&&!_xenoIsBaseStateHidden(this)){
                if(!this.sprites||!_xenoHasValidSubSprites(this))this.base.visible=!0;
                if(this.base.scale&&(!Number.isFinite(this.base.scale.x)||!Number.isFinite(this.base.scale.y))){
                    this.base.scale.set(1);
                }
            }
            if(this.skin&&!this.skin.destroyed)this.skin.visible=!0;
            if(this.silhouette&&!this.silhouette.destroyed&&this.opacity>0.001)this.silhouette.visible=!0;
            xenoSyncHudSkin(this);
            if(xenoIsLocalPlayerEntity(this))setTimeout(xenoRefreshSkinDropdown,0);
            return r;
        };
    }
}

function xenoTryHookWb(){
    if(!(CAPS.skin||CAPS.showHoleAnimals||CAPS.showUnderwaterAnimals))return;
    if(CAPS.skin)_xenoInstallAbilityHooks();
    if(_xenoWbHooked)return;
    const wb=SKIN_REFS.wb;
    if(wb&&wb.prototype){
        _xenoInstallWbHooks(wb.prototype);
        return;
    }
    const g=getGame();
    if(g&&GP.classes&&g[GP.classes]&&g[GP.classes].animals){
        try{
            const vals=Object.values(g[GP.classes].animals);
            for(const getter of vals){
                const cls=typeof getter==='function'?getter():null;
                if(cls&&cls.prototype){
                    let p=cls.prototype;
                    while(p){
                        if((CP_SKIN.skinPath&&Object.prototype.hasOwnProperty.call(p,CP_SKIN.skinPath))||Object.prototype.hasOwnProperty.call(p,'equippedItemId')||(CP_ENT.opacityGetter&&Object.prototype.hasOwnProperty.call(p,CP_ENT.opacityGetter))||(CP_ENT.divingAlphaGetter&&Object.prototype.hasOwnProperty.call(p,CP_ENT.divingAlphaGetter))){
                            _xenoInstallWbHooks(p);
                            return;
                        }
                        p=Object.getPrototypeOf(p);
                    }
                }
            }
        }catch(e){}
    }
}
if(CAPS.skin||CAPS.showHoleAnimals||CAPS.showUnderwaterAnimals)xenoTryHookWb();

function xenoTryHookSetPlayer(tries){
    if(!CAPS.skin||_xenoSetPlayerHooked)return;
    const n=tries||0;
    const g=getGame();
    const fn=GP.setPlayer;
    if(!fn)return;
    if(!g||typeof g[fn]!=='function'){
        if(n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>xenoTryHookSetPlayer(n+1),200);
        return;
    }
    const proto=Object.getPrototypeOf(g);
    const target=(proto&&typeof proto[fn]==='function')?proto:g;
    if(target._xenoSetPlayerHooked){_xenoSetPlayerHooked=!0;return;}
    const _origSetP=target[fn];
    target[fn]=function(ent){
        const r=_origSetP.apply(this,arguments);
        try{
            if(!_xenoAbilHooksDone||!_xenoWbHooked)xenoTryHookWb();
            if(ent&&ent.type==='animal'){
                const ov=xenoGetSkinOverrideFor(ent);
                if(ov&&!ent._xenoIniting&&(ent._xenoAppliedSkin||'')!==ov){
                    xenoRefreshEntitySkin(ent);
                }
                xenoSyncHudSkin(ent);
                xenoRefreshSkinDropdown();
            }
        }catch(e){}
        return r;
    };
    target._xenoSetPlayerHooked=!0;
    _xenoSetPlayerHooked=!0;
}
if(CAPS.skin)xenoTryHookSetPlayer(0);

function xenoRefreshEntitySkin(ent){
    if(!CAPS.skin||!ent||!ent.spawned||ent.destroyed)return;
    xenoTryHookWb();
    if(!ent._xenoBaselineTagged)_xenoTagBaselineTree(ent);
    _xenoWrapSubclassInit(ent);
    const seq=(ent._xenoSkinEpoch=(ent._xenoSkinEpoch||0)+1);
    ent._xenoRefreshPromise=(ent._xenoRefreshPromise||Promise.resolve()).then(async()=>{
        if(!ent.spawned||ent.destroyed||ent._xenoSkinEpoch!==seq){
            ent._xenoTexRepairing=!1;
            return;
        }
        _xenoCleanupExtraSkinSprites(ent);
        ent._xenoRefreshing=!0;
        try{
            await ent.init();
        }catch(e){
        }finally{
            ent._xenoRefreshing=!1;
            ent._xenoTexRepairing=!1;
        }
        xenoSyncHudSkin(ent);
    }).catch(()=>{ent._xenoTexRepairing=!1;});
}

function xenoRefreshPlayerSkin(){
    if(!CAPS.skin)return;
    const g=getGame();
    const p=g&&g.player;
    if(p&&p.type==='animal'&&p.spawned&&!p.destroyed){
        xenoRefreshEntitySkin(p);
    }
}

function xenoRefreshSkinDropdown(){
    const gui=_xenoById('xeno-gui');
    if(!gui)return;
    const drop=_xenoById('xeno-dropdown-skin');
    const descEl=_xenoById('xeno-desc-skinchanger');
    if(!drop)return;
    const headSpan=drop.querySelector('.dropdown-head span');
    const listEl=drop.querySelector('.dropdown-list');
    if(!headSpan||!listEl)return;

    const g=getGame();
    const player=g&&g.player;
    const slug=(player&&player.type==='animal'&&player.spawned)?xenoGetEntitySlug(player):'';
    const lang=xeno.currentLang||'en';
    const T=XENO_TRANSLATIONS[lang]||XENO_TRANSLATIONS.en;

    listEl.innerHTML='';
    const addItem=(val,label,active)=>{
        const div=document.createElement('div');
        div.className='dropdown-item'+(active?' active':'');
        div.dataset.skin=val;
        div.textContent=label;
        listEl.appendChild(div);
    };

    if(!xeno.skinChangerEnabled){
        headSpan.textContent=T.lbl_skin_default||'Default';
        addItem('',T.lbl_skin_default||'Default',!0);
        if(descEl)descEl.textContent=T.d_skinchanger||'Applies any skin to your current animal';
        return;
    }

    if(!slug){
        const noMsg=T.lbl_skin_nospawn||'Default (Not In Game)';
        headSpan.textContent=noMsg;
        addItem('',T.lbl_skin_default||'Default',!0);
        if(descEl)descEl.textContent=T.d_skinchanger||'Applies any skin to your current animal';
        return;
    }

    const skinMap=_xenoCatalogByAnimal.get(slug);
    const skins=skinMap?Array.from(skinMap.values()).sort((a,b)=>a.name.localeCompare(b.name)):[];
    const selected=(xeno.selectedSkins&&xeno.selectedSkins[slug])||'';
    const defLabel=T.lbl_skin_default||'Default';
    addItem('',defLabel,!selected);
    let selectedLabel=defLabel;
    for(const sk of skins){
        const isSel=selected===sk.id;
        if(isSel)selectedLabel=sk.name;
        addItem(sk.id,sk.name,isSel);
    }
    if(selected&&selectedLabel===defLabel){
        selectedLabel=xenoFormatSkinLabel(selected,slug);
        addItem(selected,selectedLabel,!0);
    }
    headSpan.textContent=selectedLabel;
    if(descEl){
        const aTitle=xenoFormatAnimalTitle(slug);
        descEl.textContent=`${aTitle} (${skins.length})`;
    }
}

if(CAPS.skin&&xeno.skinChangerEnabled){
    xenoEnsureCatalogLoaded();
}

const _XENO_TAIL_PROPS=['tail','hurtTail','flyingTail','stingrayTail','tailSprite','abilityTail','bottomTail','topTail'];
const _xenoKeepVisibleSet=new Set();
function _xenoKeepBranch(node,root){
    let cur=node;
    while(cur&&!_xenoKeepVisibleSet.has(cur)){
        _xenoKeepVisibleSet.add(cur);
        if(cur===root)break;
        cur=cur.parent;
    }
}
function _xenoHideDragonOthers(parent,ent){
    if(!parent||!parent.children)return;
    const ch=parent.children;
    for(let i=0;i<ch.length;i++){
        const child=ch[i];
        if(!_xenoKeepVisibleSet.has(child)){
            if(child._rvjOrigVisD===undefined)child._rvjOrigVisD=child.visible;
            child.visible=!1;
        }else{
            if(child._rvjOrigVisD!==undefined){
                child.visible=child._rvjOrigVisD;
                delete child._rvjOrigVisD;
            }
            if(child!==ent.HUD&&!(ent.effects&&child===ent.effects.container))_xenoHideDragonOthers(child,ent);
        }
    }
}
function _xenoRestoreDragonOthers(parent,ent){
    if(!parent||!parent.children)return;
    const ch=parent.children;
    for(let i=0;i<ch.length;i++){
        const child=ch[i];
        if(child._rvjOrigVisD!==undefined){
            child.visible=child._rvjOrigVisD;
            delete child._rvjOrigVisD;
        }
        if(child!==ent.HUD&&!(ent.effects&&child===ent.effects.container))_xenoRestoreDragonOthers(child,ent);
    }
}
if(CAPS.entityHooks||CAPS.hideWorld||CAPS.chatTrans||CAPS.showHoleAnimals||CAPS.showUnderwaterAnimals||CAPS.top1Dot)_xenoHookDsProto();

let _xenoLbHooked=!1;
let _xenoMinimapHooked=!1;
let _xenoLocalTop1Id=0;
let _xenoLocalTop1Xp=0;
let _xenoLocalTop1At=0;

let _xenoSpecStatus='idle';
let _xenoSpecErr='';
let _xenoSpecWs=null;
let _xenoSpecGen=0;
let _xenoSpecServerId=null;
let _xenoSpecChallFailedServer=null;
let _xenoSpecOwnsAntiBot=!1;
let _xenoSpecPingTimer=null;
let _xenoSpecRetryTimer=null;
let _xenoSpecLiveAt=0;
let _xenoTop1BadSince=0;
let _xenoTop1LastCycleAt=0;
let _xenoTop1RecycleTimer=null;
const _xenoBadDirectHosts=new Set();
const _xenoSpecCam={x:0,y:0,zoom:1,valid:!1,at:0,suspect:!1};
const _xenoSpecEntities=new Map();
const _xenoSpecTop1={id:0,xp:0,name:'',species:-1,tier:0,x:0,y:0,size:0,valid:!1,at:0,seenAt:0,setAt:0};

function _xenoValidCoords(x,y){
    return Number.isFinite(x)&&Number.isFinite(y)&&(x!==0||y!==0);
}
function _xenoGetMapBounds(g){
    const b=g&&GP.map&&g[GP.map]&&g[GP.map].bounds&&g[GP.map].bounds.max;
    return {x:(b&&b.x>0)?b.x:8500,y:(b&&b.y>0)?b.y:6250};
}
async function _xenoSha256Hex(str){
    if(typeof crypto==='undefined'||!crypto.subtle)return '';
    const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('');
}
function _xenoReadAnimalEntity(id){
    if(!id)return null;
    if(_xenoEntityMap&&typeof _xenoEntityMap.get==='function'){
        const e=_xenoEntityMap.get(id);
        if(e&&e.type==='animal'&&e.spawned!==!1&&!e.destroyed&&e.position&&_xenoValidCoords(e.position.x,e.position.y))return e;
    }
    for(const e of _xenoTrackedAnimals){
        if(e&&e.id===id&&e.type==='animal'&&e.spawned!==!1&&!e.destroyed&&e.position&&_xenoValidCoords(e.position.x,e.position.y))return e;
    }
    return null;
}

function _xenoHookLeaderboard(tries){
    if(_xenoLbHooked)return;
    const n=tries||0;
    const Uc=SPEC_REFS.Uc;
    const lbPkt=CP_SPEC.lbPkt;
    const Reader=SPEC_REFS.Reader;
    if(!Uc||!Uc.listeners||lbPkt==null||!Reader){
        if(n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>_xenoHookLeaderboard(n+1),200);
        return;
    }
    const listener=Uc.listeners[lbPkt];
    if(!listener||typeof listener.run!=='function'){
        if(n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>_xenoHookLeaderboard(n+1),200);
        return;
    }
    if(listener._xenoLbWrapped){_xenoLbHooked=!0;return;}
    const origRun=listener.run;
    listener.run=function(r){
        try{
            if(r&&r.buffer&&typeof r.offset==='number'){
                const peek=new Reader(r.buffer.subarray(r.offset));
                if(peek.byteLength>=6){
                    const topId=peek.readUint16();
                    const topXp=peek.readUint32();
                    if(topId>0){
                        _xenoLocalTop1Id=topId;
                        _xenoLocalTop1Xp=topXp;
                        _xenoLocalTop1At=performance.now();
                    }else{
                        _xenoLocalTop1Id=0;
                        _xenoLocalTop1Xp=0;
                    }
                }
            }
        }catch(e){}
        return origRun.call(this,r);
    };
    listener._xenoLbWrapped=!0;
    _xenoLbHooked=!0;
}
_xenoHookLeaderboard(0);

function _xenoGetBestTop1(){
    const now=performance.now();
    const localFresh=_xenoLocalTop1Id>0&&(now-_xenoLocalTop1At)<10000;
    if(localFresh){
        const le=_xenoReadAnimalEntity(_xenoLocalTop1Id);
        if(le){
            return {
                valid:!0,x:le.position.x,y:le.position.y,id:le.id,xp:_xenoLocalTop1Xp||0,
                name:(le.name&&le.name.text)||'',species:le.species,tier:le.tier||0,
                size:(le.size&&le.size.x)||40,source:'local_aoi'
            };
        }
        const g=getGame();
        const pid=g&&GP.playerId?g[GP.playerId]:0;
        const p=g&&g.player;
        if(pid&&pid===_xenoLocalTop1Id&&p&&p.spawned!==!1&&!p.destroyed&&p.position&&_xenoValidCoords(p.position.x,p.position.y)){
            return {
                valid:!0,x:p.position.x,y:p.position.y,id:pid,xp:_xenoLocalTop1Xp||0,
                name:(p.name&&p.name.text)||'',species:p.species,tier:p.tier||0,
                size:(p.size&&p.size.x)||40,source:'local_self'
            };
        }
    }
    const idDisagree=!!(localFresh&&_xenoSpecTop1.id>0&&_xenoSpecTop1.id!==_xenoLocalTop1Id);
    const specLive=!!(_xenoSpecWs&&_xenoSpecStatus==='live');
    const targetId=(_xenoSpecTop1.id>0&&!idDisagree)?_xenoSpecTop1.id:(localFresh&&_xenoSpecTop1.id===0?_xenoLocalTop1Id:0);
    if(targetId>0){
        const se=_xenoSpecEntities.get(targetId);
        if(se&&se.type==='animal'&&_xenoValidCoords(se.x,se.y)){
            if(targetId===_xenoSpecTop1.id){
                _xenoSpecTop1.seenAt=now;
                _xenoSpecCam.suspect=!1;
            }
            return {
                valid:!0,x:se.x,y:se.y,id:se.id,xp:(targetId===_xenoSpecTop1.id?_xenoSpecTop1.xp:_xenoLocalTop1Xp)||0,
                name:se.name||_xenoSpecTop1.name||'',species:se.species,tier:se.tier,
                size:se.size||40,source:'spectator'
            };
        }
    }
    const missingGrace=4500;
    const lostAnchor=Math.max(_xenoSpecTop1.seenAt||0,_xenoSpecTop1.setAt||0,_xenoSpecLiveAt||0);
    const withinMissingGrace=!(specLive&&_xenoSpecTop1.id>0&&lostAnchor>0&&(now-lostAnchor)>=missingGrace);
    if(_xenoSpecTop1.id>0&&!idDisagree&&withinMissingGrace&&_xenoSpecTop1.valid&&(now-_xenoSpecTop1.at)<missingGrace&&_xenoValidCoords(_xenoSpecTop1.x,_xenoSpecTop1.y)){
        return {
            valid:!0,x:_xenoSpecTop1.x,y:_xenoSpecTop1.y,id:_xenoSpecTop1.id,xp:_xenoSpecTop1.xp||0,
            name:_xenoSpecTop1.name||'',species:_xenoSpecTop1.species,tier:_xenoSpecTop1.tier||0,
            size:_xenoSpecTop1.size||40,source:'spectator_cached'
        };
    }
    if(!idDisagree&&!_xenoSpecCam.suspect&&withinMissingGrace&&_xenoSpecCam.valid&&(now-_xenoSpecCam.at)<missingGrace&&_xenoValidCoords(_xenoSpecCam.x,_xenoSpecCam.y)){
        return {
            valid:!0,x:_xenoSpecCam.x,y:_xenoSpecCam.y,id:_xenoSpecTop1.id||0,
            xp:_xenoSpecTop1.xp||0,name:_xenoSpecTop1.name||'',species:_xenoSpecTop1.species,
            tier:_xenoSpecTop1.tier||0,size:_xenoSpecTop1.size||0,source:'spectator_cam'
        };
    }
    return {valid:!1};
}

function _xenoIsAntiBotBusy(){
    if(typeof document==='undefined')return !1;
    const c=document.querySelector('#antiBot');
    if(c&&c.hasChildNodes())return !0;
    const w=document.querySelector('#antiBotWrapper');
    if(w){
        const d=w.style&&w.style.display;
        if(d&&d!=='none')return !0;
        try{if(typeof getComputedStyle==='function'&&getComputedStyle(w).display!=='none')return !0;}catch(e){}
    }
    return !1;
}
function _xenoReleaseOwnAntiBot(){
    if(!_xenoSpecOwnsAntiBot)return;
    _xenoSpecOwnsAntiBot=!1;
    try{
        const c=document.querySelector('#antiBot');
        if(c&&c.hasChildNodes()&&window.turnstile&&typeof window.turnstile.remove==='function'){
            try{window.turnstile.remove('#antiBot');}catch(e){}
        }
        const w=document.querySelector('#antiBotWrapper');
        if(w)w.style.display='none';
        if(c&&typeof c.replaceChildren==='function')c.replaceChildren();
    }catch(e){}
}
function _xenoGetSpectateContext(){
    const g=getGame();
    const net=g&&GP.network&&g[GP.network];
    const srv=net&&net.server;
    const p=g&&(g.player||(GP.player&&g[GP.player]));
    const netOpen=!!(net&&net.readyState==='open'&&srv&&srv.id);
    const spawned=!!(p&&p.spawned!==!1&&!p.destroyed);
    return {g,net,srv,p,netOpen,spawned};
}

function _xenoStopSpectator(clearState){
    _xenoSpecGen++;
    _xenoReleaseOwnAntiBot();
    if(_xenoSpecPingTimer){clearInterval(_xenoSpecPingTimer);_xenoSpecPingTimer=null;}
    if(_xenoSpecRetryTimer){clearTimeout(_xenoSpecRetryTimer);_xenoSpecRetryTimer=null;}
    if(_xenoSpecWs){
        try{_xenoSpecWs.close();}catch(e){}
        _xenoSpecWs=null;
    }
    if(clearState!==!1){
        _xenoSpecEntities.clear();
        _xenoSpecCam.valid=!1;_xenoSpecCam.x=0;_xenoSpecCam.y=0;_xenoSpecCam.at=0;_xenoSpecCam.suspect=!1;
        _xenoSpecTop1.id=0;_xenoSpecTop1.xp=0;_xenoSpecTop1.name='';_xenoSpecTop1.species=-1;_xenoSpecTop1.tier=0;_xenoSpecTop1.size=0;_xenoSpecTop1.x=0;_xenoSpecTop1.y=0;_xenoSpecTop1.valid=!1;_xenoSpecTop1.at=0;_xenoSpecTop1.seenAt=0;_xenoSpecTop1.setAt=0;
        _xenoSpecStatus='idle';
        _xenoSpecErr='';
        _xenoSpecServerId=null;
        _xenoSpecLiveAt=0;
        _xenoTop1BadSince=0;
    }
}

function _xenoGetEntityCfg(type,subIdx){
    const g=getGame();
    const classes=g&&GP.classes&&g[GP.classes];
    if(!classes)return null;
    if(type==='animal'){
        const slug=SKIN_REFS.species&&SKIN_REFS.species[subIdx];
        const cls=slug&&classes.animals&&classes.animals[slug];
        return cls&&cls.config?cls.config:null;
    }
    if(type==='food'){
        const slug=SPEC_REFS.foodEnum&&SPEC_REFS.foodEnum[subIdx];
        const cls=slug&&classes.foods&&classes.foods[slug];
        return cls&&cls.config?cls.config:null;
    }
    if(type==='ability'){
        const slug=SPEC_REFS.abilEnum&&SPEC_REFS.abilEnum[subIdx];
        const cls=slug&&classes.abilities&&classes.abilities[slug];
        return cls&&cls.config?cls.config:null;
    }
    const cls=classes.global&&classes.global[type];
    return cls&&cls.config?cls.config:null;
}

function _xenoReadSpecCreate(r,len){
    const Reader=SPEC_REFS.Reader;
    const endOffset=r.offset+len;
    const type=SPEC_REFS.entTypes?SPEC_REFS.entTypes[r.readUint8()]:null;
    if(!type)return;
    let subIdx=0;
    if(type==='animal'||type==='food'||type==='ability')subIdx=r.readUint8(!1);
    const cfg=_xenoGetEntityCfg(type,subIdx)||{};
    const species=r.readUint8();
    const id=r.readUint16();
    const biome=r.readUint8();
    const g=getGame();
    const bMax=_xenoGetMapBounds(g);
    let x=0,y=0,angle=0;
    if(!cfg.dynamic||cfg.dynamicallyCreated){
        x=Reader.fromPrecision(r.readUint16(),bMax.x,16);
        y=Reader.fromPrecision(r.readUint16(),bMax.y,16);
        if(cfg.hasAngle)angle=Reader.fromPrecision(r.readUint8(),2*Math.PI,8);
    }
    const size=cfg.smallSize?r.readUint8():r.readUint16();
    const ent={
        id,type,species,biome,x,y,angle,size:size||10,cfg,
        subspecies:0,tier:0,holeId:0,name:'',equippedItemId:'',
        rgb:0xFFFFFF,health:100,wins:0,diving:!1,flying:!1,visible:!0
    };
    if(type==='animal'){
        ent.subspecies=r.readUint8();
        ent.tier=r.readUint8();
        ent.holeId=r.readUint16();
        ent.name=r.readString();
        ent.equippedItemId=r.readString();
        const flags=r.readUint8();
        if(flags&2)ent.rgb=r.readUint32()&0xFFFFFF;
    }
    if(r.offset+2===endOffset){
        const parentId=r.readUint16();
        const p=_xenoSpecEntities.get(parentId);
        if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y)){
            ent.x=p.x;ent.y=p.y;
        }
    }
    if(_xenoSpecEntities.size>4000){
        const oldestKey=_xenoSpecEntities.keys().next().value;
        if(oldestKey!==undefined)_xenoSpecEntities.delete(oldestKey);
    }
    _xenoSpecEntities.set(id,ent);
    if(type==='animal'&&id===_xenoSpecTop1.id){
        _xenoSpecTop1.name=ent.name||_xenoSpecTop1.name;
        _xenoSpecTop1.species=ent.species;
        _xenoSpecTop1.tier=ent.tier;
        if(ent.size>0)_xenoSpecTop1.size=ent.size;
        if(_xenoValidCoords(ent.x,ent.y)){
            const now=performance.now();
            _xenoSpecTop1.x=ent.x;_xenoSpecTop1.y=ent.y;_xenoSpecTop1.valid=!0;_xenoSpecTop1.at=now;_xenoSpecTop1.seenAt=now;
        }
    }
}

function _xenoReadSpecSync(r){
    const Reader=SPEC_REFS.Reader;
    const id=r.readBits(14);
    const ent=_xenoSpecEntities.get(id);
    if(!ent)return;
    const cfg=ent.cfg||{};
    if(cfg.dynamicUpdates&&!cfg.dynamic)return;
    const g=getGame();
    const bMax=_xenoGetMapBounds(g);
    const hasX=r.readBoolean();
    const hasY=r.readBoolean();
    if(hasX)ent.x=Reader.fromPrecision(r.readUint16(),bMax.x,16);
    if(hasY)ent.y=Reader.fromPrecision(r.readUint16(),bMax.y,16);
    if(cfg.dynamic)r.readBoolean();
    if(ent.type==='animal'){
        const hasAngle=r.readBoolean();
        const hasHealth=r.readBoolean();
        const hasSize=r.readBoolean();
        const hasHole=r.readBoolean();
        const hasWins=(ent.tier>=15)&&r.readBoolean();
        const hasStatus=r.readBoolean();
        if(hasStatus){
            const diving=r.readBoolean();
            r.readBoolean();r.readBoolean();
            const frozen=r.readBoolean();
            const bleeding=r.readBoolean();
            r.readBoolean();r.readBoolean();
            const stuck=r.readBoolean();
            if(stuck)r.readBits(1);
            const constricted=r.readBoolean();
            if(constricted)r.readBits(3);
            r.readBoolean();r.readBoolean();r.readBoolean();r.readBoolean();r.readBoolean();r.readBoolean();
            const flying=r.readBoolean();
            if(ent.equippedItemId)r.readBoolean()&&r.readBoolean();
            const visible=r.readBoolean();
            r.readBoolean();
            ent.biome=r.readBits(3);
            if(frozen)r.readBits(2);
            if(bleeding)r.readBoolean();
            ent.diving=diving;
            ent.flying=flying;
            ent.visible=visible;
        }
        if(hasHole)ent.holeId=r.readBits(14);
        if(ent.holeId)r.readBoolean();
        if(hasWins)ent.wins=r.readUint8();
        if(hasAngle)ent.angle=Reader.fromPrecision(r.readUint8(),2*Math.PI,8);
        if(hasHealth)ent.health=r.readUint8();
        if(hasSize){
            const maxSz=(SKIN_REFS.wb&&CP_SPEC.wqProp&&SKIN_REFS.wb[CP_SPEC.wqProp])||600;
            ent.size=Reader.fromPrecision(r.readUint16(),maxSz,16);
        }
        if(id===_xenoSpecTop1.id){
            if(_xenoValidCoords(ent.x,ent.y)){
                const now=performance.now();
                _xenoSpecTop1.x=ent.x;_xenoSpecTop1.y=ent.y;_xenoSpecTop1.valid=!0;_xenoSpecTop1.at=now;_xenoSpecTop1.seenAt=now;
            }
            if(ent.name)_xenoSpecTop1.name=ent.name;
            _xenoSpecTop1.species=ent.species;
            _xenoSpecTop1.tier=ent.tier;
            if(ent.size>0)_xenoSpecTop1.size=ent.size;
        }
    }
}

function _xenoHandleSpecMsg(msgId,r,len){
    const Reader=SPEC_REFS.Reader;
    const Dec2=SPEC_REFS.Dec2;
    if(msgId===CP_SPEC.camPkt&&Dec2&&Dec2[msgId]){
        const d=Dec2[msgId].decode(r);
        if(d){
            const g=getGame();
            const bMax=_xenoGetMapBounds(g);
            const cx=Reader.fromPrecision(d[CP_SPEC.camXKey],bMax.x,16);
            const cy=Reader.fromPrecision(d[CP_SPEC.camYKey],bMax.y,16);
            const cz=Reader.fromPrecision(d[CP_SPEC.camZKey],15,8);
            if(_xenoValidCoords(cx,cy)){
                _xenoSpecCam.x=cx;_xenoSpecCam.y=cy;_xenoSpecCam.zoom=(Number.isFinite(cz)&&cz>0)?cz:1;
                _xenoSpecCam.valid=!0;_xenoSpecCam.at=performance.now();
            }
        }
    }else if(msgId===CP_SPEC.lbPkt){
        for(let i=0;i<10;i++){
            const id=r.readUint16();
            const xp=r.readUint32();
            if(i===0){
                if(id>0){
                    const prevId=_xenoSpecTop1.id;
                    const now=performance.now();
                    _xenoSpecTop1.id=id;
                    _xenoSpecTop1.xp=xp;
                    if(prevId!==id)_xenoSpecTop1.setAt=now;
                    const e=_xenoSpecEntities.get(id);
                    if(e&&e.type==='animal'){
                        _xenoSpecTop1.name=e.name||'';
                        _xenoSpecTop1.species=e.species;
                        _xenoSpecTop1.tier=e.tier||0;
                        if(_xenoValidCoords(e.x,e.y)){
                            _xenoSpecTop1.x=e.x;_xenoSpecTop1.y=e.y;_xenoSpecTop1.valid=!0;_xenoSpecTop1.at=now;_xenoSpecTop1.seenAt=now;
                            _xenoSpecCam.suspect=!1;
                        }else if(prevId!==id){
                            _xenoSpecTop1.valid=!1;_xenoSpecTop1.seenAt=0;
                            _xenoSpecCam.valid=!1;
                            if(prevId>0)_xenoSpecCam.suspect=!0;
                        }
                    }else if(prevId!==id){
                        _xenoSpecTop1.name='';_xenoSpecTop1.species=-1;_xenoSpecTop1.valid=!1;_xenoSpecTop1.seenAt=0;
                        _xenoSpecCam.valid=!1;
                        if(prevId>0)_xenoSpecCam.suspect=!0;
                    }
                }else{
                    _xenoSpecTop1.id=0;_xenoSpecTop1.xp=0;_xenoSpecTop1.valid=!1;_xenoSpecTop1.seenAt=0;_xenoSpecTop1.setAt=0;
                }
            }
        }
    }else if(msgId===CP_SPEC.createPkt){
        _xenoReadSpecCreate(r,len);
    }else if(msgId===CP_SPEC.syncPkt){
        _xenoReadSpecSync(r);
    }else if(msgId===CP_SPEC.destroyPkt&&Dec2&&Dec2[msgId]){
        const d=Dec2[msgId].decode(r);
        if(d&&d[CP_SPEC.destroyIdKey]!=null){
            const did=d[CP_SPEC.destroyIdKey];
            _xenoSpecEntities.delete(did);
            if(did===_xenoSpecTop1.id){
                _xenoSpecTop1.valid=!1;
                _xenoSpecCam.valid=!1;
                _xenoSpecCam.suspect=!0;
            }
        }
    }
}

async function _xenoOpenRawSpecWs(url,proto,timeoutMs){
    return new Promise((resolve,reject)=>{
        let settled=!1;
        let ws;
        try{
            ws=new SPEC_REFS.RawWS(url,proto);
        }catch(err){reject(err);return;}
        const earlyMsgs=[];
        let openHandled=!1;
        const timer=setTimeout(()=>{
            if(!settled){settled=!0;try{ws.close()}catch(e){}reject(new Error('ws_timeout'));}
        },timeoutMs||4500);
        ws.addEventListener('message',(ev)=>{
            if(!openHandled)earlyMsgs.push(ev);
        });
        ws.addEventListener('open',()=>{
            openHandled=!0;
            if(!settled){settled=!0;clearTimeout(timer);resolve({ws,earlyMsgs});}
        });
        ws.addEventListener('error',()=>{
            if(!settled){settled=!0;clearTimeout(timer);try{ws.close()}catch(e){}reject(new Error('ws_error'));}
        });
        ws.addEventListener('close',()=>{
            if(!settled){settled=!0;clearTimeout(timer);reject(new Error('ws_closed'));}
        });
    });
}

async function _xenoConnectSpectator(gen,srv){
    const staleGen=()=>gen!==_xenoSpecGen;
    const canConnect=()=>{
        if(staleGen())return !1;
        const ctx=_xenoGetSpectateContext();
        return !!(ctx.netOpen&&ctx.spawned&&ctx.srv&&ctx.srv.id===srv.id);
    };
    if(!CAPS.spectate||!srv){_xenoSpecStatus='no_server';return;}
    if(!canConnect()){_xenoSpecStatus='idle';return;}
    _xenoSpecStatus='joining';
    _xenoSpecErr='';
    let ticket='',wsUrl='',directWsUrl='';
    if(srv.wsUrl){
        try{
            const cv=(typeof SPEC_REFS.clientVer==='function')?await SPEC_REFS.clientVer():'';
            if(!canConnect())return;
            const v4Url=(typeof SPEC_REFS.fluxV4Url==='function')?SPEC_REFS.fluxV4Url(srv.wsUrl):'';
            const postJoin=async(extra)=>{
                let v4Proof='';
                if(v4Url&&typeof SPEC_REFS.fluxV4==='function'){
                    v4Proof=await SPEC_REFS.fluxV4(v4Url,origFetch,{budgetMs:3500});
                }
                const payload=Object.assign({lobbyId:srv.id,clientVersion:cv},extra||{});
                if(v4Proof)payload.v4Proof=v4Proof;
                const resp=await origFetch('https://directory.mope.io/join',{
                    method:'POST',
                    headers:{'content-type':'application/json'},
                    credentials:'omit',
                    body:JSON.stringify(payload)
                });
                const body=await resp.json().catch(()=>({}));
                return {resp,body};
            };
            let {resp,body}=await postJoin();
            if(!canConnect())return;
            if((!resp.ok||!body.ok)&&body&&body.needsChallenge&&body.turnstileSiteKey&&body.nonce){
                if(typeof SPEC_REFS.turnstile!=='function'||_xenoSpecChallFailedServer===srv.id){
                    _xenoSpecStatus='challenge_needed';
                    _xenoSpecErr='Turnstile verification required';
                    return;
                }
                _xenoSpecStatus='challenge';
                let waitTicks=0;
                while(_xenoIsAntiBotBusy()&&waitTicks<80){
                    await new Promise(r=>setTimeout(r,250));
                    if(!canConnect())return;
                    waitTicks++;
                }
                if(_xenoIsAntiBotBusy()){
                    _xenoSpecStatus='error';
                    _xenoSpecErr='Verification busy';
                    _xenoScheduleSpecRetry();
                    return;
                }
                const cData=await _xenoSha256Hex(body.nonce);
                if(!canConnect())return;
                const ttlMs=(typeof body.challengeTtlSeconds==='number'&&body.challengeTtlSeconds>0)?body.challengeTtlSeconds*1e3:void 0;
                let token='';
                _xenoSpecOwnsAntiBot=!0;
                try{
                    token=await SPEC_REFS.turnstile({sitekey:body.turnstileSiteKey,cData,timeoutMs:ttlMs});
                }catch(chErr){
                    token='';
                }finally{
                    _xenoSpecOwnsAntiBot=!1;
                }
                if(!canConnect())return;
                if(!token){
                    _xenoSpecChallFailedServer=srv.id;
                    _xenoSpecStatus='challenge_needed';
                    _xenoSpecErr='Turnstile verification cancelled';
                    return;
                }
                _xenoSpecChallFailedServer=null;
                ({resp,body}=await postJoin({turnstileToken:token,nonce:body.nonce}));
                if(!canConnect())return;
            }
            if(!resp.ok||!body||!body.ok||!body.ticket||!body.wsUrl){
                throw new Error((body&&body.message)||(body&&body.code)||('Flux HTTP '+resp.status));
            }
            ticket=body.ticket;wsUrl=body.wsUrl;directWsUrl=body.directWsUrl||'';
        }catch(err){
            if(!canConnect())return;
            _xenoSpecStatus='error';
            _xenoSpecErr=(err&&err.message)?String(err.message):'Join failed';
            _xenoScheduleSpecRetry();
            return;
        }
    }
    if(!canConnect())return;
    _xenoSpecStatus='connecting';
    const buildUrl=(base)=>{
        const raw=ticket&&typeof SPEC_REFS.appendTicket==='function'?SPEC_REFS.appendTicket(base,ticket):base;
        const u=new URL(raw);
        if(typeof SPEC_REFS.platform==='function')u.searchParams.set('pf',SPEC_REFS.platform());
        return u.toString();
    };
    const proto=SPEC_REFS.subproto(crypto.randomUUID(),'-');
    let opened=null;
    if(directWsUrl){
        let directHost='';
        try{directHost=new URL(directWsUrl).host;}catch(e){}
        if(!directHost||!_xenoBadDirectHosts.has(directHost)){
            try{
                opened=await _xenoOpenRawSpecWs(buildUrl(directWsUrl),proto,2000);
            }catch(e){
                if(directHost)_xenoBadDirectHosts.add(directHost);
                opened=null;
            }
        }
    }
    if(!canConnect()){if(opened&&opened.ws)try{opened.ws.close()}catch(e){}return;}
    if(!opened){
        const fallbackBase=wsUrl||(srv.url?srv.url.replace(/^http/,'ws'):'');
        if(!fallbackBase){_xenoSpecStatus='error';_xenoSpecErr='No WebSocket URL';_xenoScheduleSpecRetry();return;}
        try{opened=await _xenoOpenRawSpecWs(buildUrl(fallbackBase),proto,7000);}catch(err){
            if(!canConnect())return;
            _xenoSpecStatus='error';
            _xenoSpecErr=(err&&err.message)?String(err.message):'WebSocket failed';
            _xenoScheduleSpecRetry();
            return;
        }
    }
    const ws=opened.ws;
    if(!canConnect()){try{ws.close()}catch(e){}return;}
    _xenoSpecWs=ws;
    let wsOpen=!0;
    let sentHelloAck=!1;
    const encodePkt=(pktId,data)=>SPEC_REFS.NetCls[CP_SPEC.sendStaticFn](pktId,data);
    const sendPkt=(pktId,data)=>{
        if(!wsOpen||_xenoSpecWs!==ws)return;
        try{ws.send(encodePkt(pktId,data));}catch(e){}
    };
    const promoteLive=()=>{
        if(_xenoSpecStatus!=='live'){
            _xenoSpecStatus='live';
            _xenoSpecErr='';
            _xenoSpecLiveAt=performance.now();
        }
        if(!sentHelloAck){
            sentHelloAck=!0;
            if(_xenoSpecPingTimer)clearInterval(_xenoSpecPingTimer);
            _xenoSpecPingTimer=setInterval(()=>sendPkt(CP_SPEC.pingPkt),1000);
            sendPkt(CP_SPEC.viewportPkt,{[CP_SPEC.vpWKey]:1920,[CP_SPEC.vpHKey]:1080});
            sendPkt(CP_SPEC.specPkt);
        }
    };
    const handleMessage=(ev)=>{
        if(staleGen()||!wsOpen)return;
        try{
            const buf=ev&&ev.data;
            if(!buf||typeof buf.byteLength!=='number'||buf.byteLength<1)return;
            const bytes=ArrayBuffer.isView(buf)?new Uint8Array(buf.buffer,buf.byteOffset,buf.byteLength):new Uint8Array(buf);
            const r=new SPEC_REFS.Reader(bytes);
            const pkt=r.readUint8();
            const sub=new SPEC_REFS.Reader(r.buffer.subarray(1));
            if(pkt===CP_SPEC.helloPkt){
                promoteLive();
            }else if(pkt===CP_SPEC.chalPkt&&SPEC_REFS.Dec1&&SPEC_REFS.Dec1[pkt]){
                const d=SPEC_REFS.Dec1[pkt].decode(sub);
                if(d&&CP_SPEC.chalInKey in d)sendPkt(CP_SPEC.chalAnsPkt,{[CP_SPEC.chalOutKey]:d[CP_SPEC.chalInKey]});
            }else if(pkt===CP_SPEC.batchPkt){
                promoteLive();
                sub.readUint32();
                SPEC_REFS.Batch(sub,(msgId,mr,mlen)=>{
                    const msgReader=new SPEC_REFS.Reader(mr.buffer.subarray(mr.offset,mr.offset+mlen));
                    _xenoHandleSpecMsg(msgId,msgReader,mlen);
                },()=>{});
            }
        }catch(e){}
    };
    ws.addEventListener('message',handleMessage);
    if(opened.earlyMsgs&&opened.earlyMsgs.length){
        for(const em of opened.earlyMsgs)handleMessage(em);
    }
    ws.addEventListener('close',(ev)=>{
        wsOpen=!1;
        if(staleGen())return;
        if(_xenoSpecPingTimer){clearInterval(_xenoSpecPingTimer);_xenoSpecPingTimer=null;}
        if(_xenoSpecWs===ws)_xenoSpecWs=null;
        _xenoSpecStatus='closed';
        if(ev&&ev.reason)_xenoSpecErr='Closed: '+ev.reason;
        _xenoScheduleSpecRetry();
    });
    ws.addEventListener('error',()=>{});
}

function _xenoScheduleSpecRetry(){
    if(_xenoSpecRetryTimer)return;
    const needed=!!(CAPS.spectate&&xeno.top1DotEnabled);
    if(!needed)return;
    const ctx=_xenoGetSpectateContext();
    if(!ctx.netOpen||!ctx.spawned)return;
    _xenoSpecRetryTimer=setTimeout(()=>{
        _xenoSpecRetryTimer=null;
        _xenoSyncSpectateLifecycle(!0);
    },3500);
}

function _xenoSyncSpectateLifecycle(force){
    const needed=!!(CAPS.spectate&&xeno.top1DotEnabled);
    if(!needed){
        _xenoSpecChallFailedServer=null;
        if(_xenoSpecWs||_xenoSpecStatus!=='idle')_xenoStopSpectator(!0);
        return;
    }
    const ctx=_xenoGetSpectateContext();
    if(!ctx.netOpen){
        _xenoSpecChallFailedServer=null;
        _xenoLocalTop1Id=0;_xenoLocalTop1Xp=0;_xenoLocalTop1At=0;
        if(_xenoSpecWs||_xenoSpecStatus!=='idle')_xenoStopSpectator(!0);
        _xenoSpecStatus=(ctx.srv&&ctx.srv.id)?'waiting_open':'no_server';
        return;
    }
    const srv=ctx.srv;
    if(_xenoSpecServerId&&_xenoSpecServerId!==srv.id){
        _xenoSpecChallFailedServer=null;
        _xenoLocalTop1Id=0;_xenoLocalTop1Xp=0;_xenoLocalTop1At=0;
        _xenoStopSpectator(!0);
    }
    const activeConnecting=(_xenoSpecStatus==='joining'||_xenoSpecStatus==='connecting'||_xenoSpecStatus==='challenge');
    if(!ctx.spawned){
        if(activeConnecting)_xenoStopSpectator(!0);
        if(!_xenoSpecWs){
            _xenoSpecChallFailedServer=null;
            if(_xenoSpecStatus==='error'||_xenoSpecStatus==='closed'||_xenoSpecStatus==='challenge_needed'||_xenoSpecStatus==='no_server'||_xenoSpecStatus==='waiting_open'){
                _xenoSpecStatus='idle';
            }
            return;
        }
        return;
    }
    if(!force&&_xenoSpecServerId===srv.id&&(_xenoSpecWs||activeConnecting||_xenoSpecStatus==='challenge_needed')){
        return;
    }
    _xenoStopSpectator(!0);
    _xenoSpecServerId=srv.id;
    const myGen=_xenoSpecGen;
    _xenoConnectSpectator(myGen,srv);
}
let _xenoTop1SpawnAt=0;
function _xenoCancelTop1Recycle(){
    if(_xenoTop1RecycleTimer){clearTimeout(_xenoTop1RecycleTimer);_xenoTop1RecycleTimer=null;}
}
function _xenoIsTop1DetectionBroken(now){
    if(!CAPS.top1Dot||!CAPS.spectate||!xeno.top1DotEnabled)return !1;
    const ctx=_xenoGetSpectateContext();
    if(!ctx.netOpen||!ctx.spawned)return !1;
    if(_xenoTop1SpawnAt>0&&(now-_xenoTop1SpawnAt)<12000)return !1;
    if(_xenoSpecStatus==='joining'||_xenoSpecStatus==='connecting'||_xenoSpecStatus==='challenge'||_xenoSpecStatus==='challenge_needed')return !1;
    if(_xenoIsAntiBotBusy())return !1;
    const best=_xenoGetBestTop1();
    const idMismatch=(_xenoLocalTop1Id>0&&(now-_xenoLocalTop1At)<10000&&_xenoSpecTop1.id>0&&_xenoSpecTop1.id!==_xenoLocalTop1Id);
    if(idMismatch)return 'mismatch';
    if(!best.valid){
        if(_xenoSpecStatus==='live'&&_xenoSpecTop1.id>0){
            const se=_xenoSpecEntities.get(_xenoSpecTop1.id);
            if(!(se&&se.type==='animal'&&_xenoValidCoords(se.x,se.y)))return 'cam_lost';
        }
        return !0;
    }
    return !1;
}
function _xenoCycleTop1Dot(){
    if(_xenoTop1RecycleTimer||!xeno.top1DotEnabled)return;
    _xenoTop1LastCycleAt=performance.now();
    _xenoTop1BadSince=0;
    const tog=_xenoShadowRoot?_xenoShadowRoot.getElementById('xeno-toggle-top1dot'):null;
    xeno.top1DotEnabled=!1;
    if(tog)tog.classList.remove('on');
    _xenoSyncSpectateLifecycle(!1);
    _xenoTop1RecycleTimer=setTimeout(()=>{
        _xenoTop1RecycleTimer=null;
        _xenoSpecChallFailedServer=null;
        xeno.top1DotEnabled=!0;
        const t2=_xenoShadowRoot?_xenoShadowRoot.getElementById('xeno-toggle-top1dot'):null;
        if(t2)t2.classList.add('on');
        xenoTryMinimapHook(0);
        _xenoSyncSpectateLifecycle(!0);
    },160);
}
if(typeof document!=='undefined'&&typeof document.addEventListener==='function'){
    document.addEventListener('visibilitychange',()=>{
        if(document.hidden||!CAPS.top1Dot||!CAPS.spectate||!xeno.top1DotEnabled)return;
        _xenoTop1BadSince=0;
        setTimeout(()=>{
            if(typeof document!=='undefined'&&document.hidden)return;
            const now=performance.now();
            if((now-_xenoTop1LastCycleAt)<15000)return;
            if(_xenoIsTop1DetectionBroken(now))_xenoCycleTop1Dot();
        },3500);
    });
}
setInterval(()=>{
    if(CAPS.top1Dot&&xeno.top1DotEnabled&&!_xenoMinimapHooked)xenoTryMinimapHook(0);
    if(!CAPS.spectate||!xeno.top1DotEnabled){_xenoTop1BadSince=0;_xenoTop1SpawnAt=0;return;}
    const ctx=_xenoGetSpectateContext();
    if(ctx.netOpen&&ctx.spawned){
        if(!_xenoTop1SpawnAt)_xenoTop1SpawnAt=performance.now();
    }else{
        _xenoTop1SpawnAt=0;
    }
    _xenoSyncSpectateLifecycle(!1);
    if(!CAPS.top1Dot||_xenoTop1RecycleTimer)return;
    const now=performance.now();
    const broken=_xenoIsTop1DetectionBroken(now);
    if(broken){
        if(!_xenoTop1BadSince)_xenoTop1BadSince=now;
        const waitMs=(broken==='mismatch'||broken==='cam_lost')?3000:10000;
        const coolMs=(broken==='mismatch'||broken==='cam_lost')?18000:30000;
        if((now-_xenoTop1BadSince)>=waitMs&&(now-_xenoTop1LastCycleAt)>=coolMs){
            _xenoCycleTop1Dot();
        }
    }else{
        _xenoTop1BadSince=0;
    }
},1500);

function xenoTryMinimapHook(tries){
    if(!CAPS.top1Dot||_xenoMinimapHooked)return;
    const n=tries||0;
    const g=getGame();
    const mm=g&&MM.prop&&g[MM.prop];
    if(!mm||typeof mm.update!=='function'){
        if(n<_XENO_MAX_HOOK_RETRIES)setTimeout(()=>xenoTryMinimapHook(n+1),200);
        return;
    }
    const mmProto=Object.getPrototypeOf(mm);
    const target=(mmProto&&mmProto!==Object.prototype&&typeof mmProto.update==='function')?mmProto:mm;
    if(target._xenoMmHooked){_xenoMinimapHooked=!0;return;}
    const _origUpdate=target.update;
    const _patchedUpdate=function(...args){
        const r=_origUpdate.apply(this,args);
        try{
            const tex=MM.tex?this[MM.tex]:null;
            if(xeno.top1DotEnabled&&this.container&&this.container.visible&&tex&&this.player&&this.player.children&&this.player.children.length>0&&typeof this[MM.worldToMinimap]==='function'){
                if(CAPS.spectate&&!_xenoSpecWs&&(_xenoSpecStatus==='idle'||_xenoSpecStatus==='no_server'||_xenoSpecStatus==='waiting_open')){
                    _xenoSyncSpectateLifecycle(!1);
                }
                if(!this._xenoTop1Dot){
                    const ContCtor=this.player.constructor;
                    const refSpr=this.player.children[0];
                    const SprCtor=refSpr.constructor;
                    const dotW=(refSpr.width&&refSpr.width>0)?refSpr.width:4.375;
                    const anc=refSpr.anchor?{x:refSpr.anchor.x,y:refSpr.anchor.y}:{x:0.5,y:0.5};
                    const c=new ContCtor({zIndex:6});
                    const ring=new SprCtor({texture:tex,width:dotW*3.0,height:dotW*3.0,tint:0x1A1200,alpha:0.95,anchor:anc});
                    const halo=new SprCtor({texture:tex,width:dotW*2.55,height:dotW*2.55,tint:0xFFD000,alpha:0.98,anchor:anc});
                    const core=new SprCtor({texture:tex,width:dotW*2.05,height:dotW*2.05,tint:0xFFEE00,alpha:1.0,anchor:anc});
                    c.addChild(ring,halo,core);
                    c.visible=!1;
                    this.container.sortableChildren=!0;
                    this.container.addChild(c);
                    this._xenoTop1Dot=c;
                }
                const top1=_xenoGetBestTop1();
                if(top1.valid){
                    const pos=this[MM.worldToMinimap]({x:top1.x,y:top1.y});
                    this._xenoTop1Dot.position.set(pos.x,pos.y);
                    const pulse=1+0.08*Math.sin(performance.now()*0.006);
                    this._xenoTop1Dot.scale.set(pulse);
                    this._xenoTop1Dot.visible=!0;
                }else{
                    this._xenoTop1Dot.visible=!1;
                }
            }else if(this._xenoTop1Dot){
                this._xenoTop1Dot.visible=!1;
            }
        }catch(e){}
        return r;
    };
    try{
        Object.defineProperty(target,'update',{value:_patchedUpdate,writable:!0,configurable:!0});
    }catch(e){
        try{target.update=_patchedUpdate;}catch(e2){}
    }
    target._xenoMmHooked=!0;
    _xenoMinimapHooked=!0;
}
if(CAPS.top1Dot)xenoTryMinimapHook(0);

try{
    Object.defineProperty(window,'__XENO_DIAG__',{
        configurable:!0,
        enumerable:!1,
        get(){
            const g=getGame();
            const cam=g&&g.camera;
            const sv=cam&&CP.sizeVec?cam[CP.sizeVec]:null;
            const sr=g&&CP_LOCK.input?g[CP_LOCK.input]:null;
            const mm=g&&MM.prop?g[MM.prop]:null;
            return {
                caps: Object.assign({}, CAPS),
                gameObjOk: !!(g && typeof g === 'object'),
                cameraUpdateOk: !!(cam && typeof cam.update === 'function'),
                cameraSizeVecOk: !!(sv && typeof sv.x === 'number' && typeof sv.y === 'number'),
                dsProtoOk: !!(__XENO_DS__ && __XENO_DS__.prototype && typeof __XENO_DS__.prototype.set === 'function'),
                wbProtoOk: !!(SKIN_REFS.wb && SKIN_REFS.wb.prototype && typeof SKIN_REFS.wb.prototype.init === 'function'),
                chatSendOk: !!(g && g.network && CP_CHAT.sendFn && typeof g.network[CP_CHAT.sendFn] === 'function'),
                movLockOk: !!(sr && CP_LOCK.sendPtr && typeof sr[CP_LOCK.sendPtr] === 'function' && cam && CP_LOCK.screenToWorld && typeof cam[CP_LOCK.screenToWorld] === 'function'),
                minimapOk: !!(mm && typeof mm.update === 'function' && MM.worldToMinimap && typeof mm[MM.worldToMinimap] === 'function'),
                spectateOk: !!(SPEC_REFS.Reader && SPEC_REFS.Batch && SPEC_REFS.RawWS && SPEC_REFS.NetCls && CP_SPEC.sendStaticFn && SPEC_REFS.NetCls[CP_SPEC.sendStaticFn]),
                hasShadowHost: !!(_xenoHostEl && _xenoHostEl.isConnected && _xenoShadowRoot),
                hasShadowGui: !!(_xenoShadowRoot && _xenoShadowRoot.getElementById('xeno-gui')),
                hooks: {
                    ds: _xenoDsHooked,
                    cam: _xenoCameraHooked,
                    render: _xenoRenderHooked,
                    net: _xenoNetHooked,
                    movlock: _xenoMovLockHooked,
                    wb: _xenoWbHooked,
                    setPlayer: _xenoSetPlayerHooked,
                    minimap: _xenoMinimapHooked,
                    lb: _xenoLbHooked,
                    xpCls: _xenoXpClsHooked,
                    xpSetter: _xenoXpSetterHooked,
                },
            };
        }
    });
}catch(e){}

let _xenoGxHooked=!1;
function _xenoHookEffects(fxObj){
    if(_xenoGxHooked||!fxObj)return;
    const proto=Object.getPrototypeOf(fxObj);
    if(!proto||proto._xenoGxHooked){_xenoGxHooked=!0;return;}
    if(typeof proto.attach!=='function'||typeof proto.detach!=='function'||typeof proto.render!=='function')return;
    proto._xenoGxHooked=!0;
    _xenoGxHooked=!0;
    const _origAttach=proto.attach;
    const _origRender=proto.render;
    let visFn=CP_ENT.fxVisFn;
    if(!visFn||typeof proto[visFn]!=='function'){
        visFn=null;
        try{
            const rs=String(_origRender);
            const m=rs.match(/!\s*this\.([A-Za-z0-9_$]+)\(\)/);
            if(m&&typeof proto[m[1]]==='function'){
                visFn=m[1];
            }else{
                const names=Object.getOwnPropertyNames(proto);
                for(let i=0;i<names.length;i++){
                    const n=names[i];
                    if(n==='constructor'||n==='attach'||n==='detach'||n==='render')continue;
                    const desc=Object.getOwnPropertyDescriptor(proto,n);
                    if(desc&&typeof desc.value==='function'&&desc.value.length===0&&String(desc.value).includes('this.entity')){
                        visFn=n;break;
                    }
                }
            }
        }catch(e){}
        if(visFn)CP_ENT.fxVisFn=visFn;
    }
    proto.attach=function(child){
        if(!child)return;
        if(child.parent!==this.container)_origAttach.call(this,child);
        if(!child.visible)child.visible=!0;
    };
    proto.detach=function(child){
        if(child&&child.visible)child.visible=!1;
    };
    proto.render=function(dt,time){
        const ent=this.entity;
        if(ent&&this.container)this.container.alpha=ent.opacity;
        if(visFn&&typeof this[visFn]==='function'&&!this[visFn]()){
            const ch=this.container&&this.container.children;
            if(!ch||ch.length===0)return this;
            let anyVis=!1;
            for(let i=0;i<ch.length;i++){
                if(ch[i]&&ch[i].visible){anyVis=!0;break;}
            }
            if(!anyVis)return this;
        }
        try{
            return _origRender.call(this,dt,time);
        }catch(e){
            return this;
        }
    };
}

let _xenoActiveEnt=null;
const _xenoSpdScratch=[];
function _xenoCalcWalkSpeed(st){
    const hist=st.spdHist;
    const len=hist.length;
    if(len<3)return st.walkSpeed;
    _xenoSpdScratch.length=len;
    for(let i=0;i<len;i++)_xenoSpdScratch[i]=hist[i];
    _xenoSpdScratch.sort((a,b)=>a-b);
    const idx=Math.min(len-1,Math.max(0,Math.floor(len*0.32)));
    return Math.max(0.058,Math.min(0.24,_xenoSpdScratch[idx]));
}

function _xenoPostUpdateAnimal(ent,oldAngle,dt,time){
    if(xeno.turnSpeedEnabled&&ent.target){
        const nativeDiff=Math.atan2(Math.sin(ent.angle-oldAngle),Math.cos(ent.angle-oldAngle));
        const diffToTarget=Math.atan2(Math.sin(ent.target.angle-oldAngle),Math.cos(ent.target.angle-oldAngle));
        if(xeno.turnStyle==='instant'){
            ent.angle=ent.target.angle;
        }else if(nativeDiff!==0){
            const mult=xeno.turnSpeed/120;
            let desiredDiff;
            if(xeno.turnStyle==='ease-out'){
                desiredDiff=nativeDiff*mult*(Math.abs(diffToTarget)/Math.PI+0.5);
            }else if(xeno.turnStyle==='ease-in'){
                desiredDiff=nativeDiff*mult*(1.0-Math.abs(diffToTarget)/Math.PI+0.5);
            }else{
                desiredDiff=nativeDiff*mult;
            }
            if(Math.abs(desiredDiff)>=Math.abs(diffToTarget)){
                ent.angle=ent.target.angle;
            }else{
                ent.angle=oldAngle+desiredDiff;
            }
        }
        if(ent.body)ent.body.rotation=ent.angle;
    }
    if(!_xenoGxHooked&&ent.effects)_xenoHookEffects(ent.effects);
    if(!window._xenoTexCls&&ent.base&&ent.base.texture&&ent.base.texture.constructor&&typeof ent.base.texture.constructor.from==='function'){
        window._xenoTexCls=ent.base.texture.constructor;
    }
    if(CAPS.skin&&xeno.skinChangerEnabled&&!xeno.allDragonsEnabled&&ent.base&&!ent.base.destroyed&&!ent._xenoRefreshing&&!ent._xenoIniting&&xenoIsLocalPlayerEntity(ent)){
        const nowMs=performance.now();
        if(ent.base.scale&&(!Number.isFinite(ent.base.scale.x)||!Number.isFinite(ent.base.scale.y))){
            ent.base.scale.set(1);
        }
        if(!ent.hole&&!_xenoIsBaseStateHidden(ent)){
            if(ent.skin&&!ent.skin.destroyed&&!ent.skin.visible)ent.skin.visible=!0;
            if(ent.body&&!ent.body.destroyed&&!ent.body.visible)ent.body.visible=!0;
            if(!ent.base.visible&&!_xenoHasValidSubSprites(ent))ent.base.visible=!0;
        }
        const bt=ent.base.texture;
        const texDestroyed=!!(bt&&(bt.destroyed||(bt.source&&bt.source.destroyed)));
        const pastGrace=!ent._xenoSpawnInitAt||(nowMs-ent._xenoSpawnInitAt)>2500;
        const badTex=!bt||texDestroyed||bt.width<=1;
        let badAnimTex=!1;
        if(ent.skinAnimator&&Array.isArray(ent.skinAnimator.layers)){
            const ls=ent.skinAnimator.layers;
            for(let i=0;i<ls.length;i++){
                const sp=ls[i]&&ls[i].sprite;
                if(sp&&!sp.destroyed&&sp.visible&&!_xenoIsValidTex(sp.texture)){badAnimTex=!0;break;}
            }
        }
        let badSubTex=!1;
        if(ent.sprites&&typeof ent.sprites==='object'){
            const sps=Object.values(ent.sprites);
            for(let i=0;i<sps.length;i++){
                const sp=sps[i];
                if(sp&&!sp.destroyed&&sp.visible&&!_xenoIsValidTex(sp.texture)){badSubTex=!0;break;}
            }
        }
        const wantOv=xenoGetSkinOverrideFor(ent)||'';
        if(wantOv!==(ent._xenoAppliedSkin||'')&&!ent._xenoTexRepairing){
            ent._xenoTexRepairing=!0;
            xenoRefreshEntitySkin(ent);
        }else if((badAnimTex||badSubTex)&&!ent._xenoTexRepairing&&(!ent._xenoLastTexFixAt||(nowMs-ent._xenoLastTexFixAt)>1000)){
            ent._xenoLastTexFixAt=nowMs;
            ent._xenoTexRepairing=!0;
            xenoRefreshEntitySkin(ent);
        }else if((texDestroyed||(pastGrace&&badTex))&&(!ent._xenoLastTexFixAt||(nowMs-ent._xenoLastTexFixAt)>600)){
            ent._xenoLastTexFixAt=nowMs;
            const texLoad=typeof SKIN_REFS.texLoad==='function'?SKIN_REFS.texLoad:null;
            const lvProp=CP_SKIN.skinPath;
            if(texLoad&&lvProp&&ent[lvProp]){
                Promise.resolve(texLoad(ent[lvProp]+'body')).then(async tex=>{
                    if(!_xenoIsValidTex(tex)&&_xenoOrigLvDesc&&typeof _xenoOrigLvDesc.get==='function'){
                        try{tex=await texLoad(_xenoOrigLvDesc.get.call(ent)+'body');}catch(e){}
                    }
                    if(ent.spawned&&!ent.destroyed&&ent.base&&!ent.base.destroyed&&_xenoIsValidTex(tex)){
                        ent.base.texture=tex;
                        if(ent.base.scale&&(!Number.isFinite(ent.base.scale.x)||!Number.isFinite(ent.base.scale.y))){
                            ent.base.scale.set(1);
                        }
                        if(!ent.sprites&&!_xenoIsBaseStateHidden(ent))ent.base.visible=!0;
                    }
                }).catch(()=>{});
            }
        }
    }
    if(CAPS.entityHooks&&xeno.allDragonsEnabled){
        ent._nvjDragonEnabled=!0;
        if(!window.rvjDragonTex&&window.rvjDragonImg.complete&&window.rvjDragonImg.naturalWidth>0){
            try{
                if(window.PIXI&&window.PIXI.Texture&&typeof window.PIXI.Texture.from==='function'){
                    window.rvjDragonTex=window.PIXI.Texture.from(window.rvjDragonImg);
                }else if(window._xenoTexCls){
                    window.rvjDragonTex=window._xenoTexCls.from(window.rvjDragonImg);
                }
            }catch(e){}
        }
        if(window.rvjDragonTex&&ent.base&&ent.base.texture!==window.rvjDragonTex){
            ent._nvjOrigTex=ent.base.texture;
            ent.base.texture=window.rvjDragonTex;
        }
        _xenoKeepVisibleSet.clear();
        if(ent.container)_xenoKeepVisibleSet.add(ent.container);
        if(ent.body)_xenoKeepBranch(ent.body,ent.container);
        if(ent.silhouette)_xenoKeepBranch(ent.silhouette,ent.container);
        if(ent.skin)_xenoKeepBranch(ent.skin,ent.container);
        if(ent.base)_xenoKeepBranch(ent.base,ent.container);
        if(ent.HUD)_xenoKeepBranch(ent.HUD,ent.container);
        if(ent.name)_xenoKeepBranch(ent.name,ent.container);
        if(ent.arenaWins)_xenoKeepBranch(ent.arenaWins,ent.container);
        if(ent.resourceIndicator)_xenoKeepBranch(ent.resourceIndicator,ent.container);
        if(CP_ENT.resDot&&ent[CP_ENT.resDot])_xenoKeepBranch(ent[CP_ENT.resDot],ent.container);
        if(CP_ENT.badge&&ent[CP_ENT.badge])_xenoKeepBranch(ent[CP_ENT.badge],ent.container);
        if(ent.outline)_xenoKeepBranch(ent.outline,ent.container);
        if(ent.health&&ent.health.container)_xenoKeepBranch(ent.health.container,ent.container);
        if(ent._xenoOppResBar&&ent._xenoOppResBar.container)_xenoKeepBranch(ent._xenoOppResBar.container,ent.container);
        if(ent.bubblesContainer)_xenoKeepBranch(ent.bubblesContainer,ent.container);
        if(ent.effects&&ent.effects.container)_xenoKeepBranch(ent.effects.container,ent.container);
        for(let i=0;i<_XENO_TAIL_PROPS.length;i++){
            const tp=ent[_XENO_TAIL_PROPS[i]];
            if(tp)_xenoKeepBranch(tp,ent.container);
        }
        _xenoHideDragonOthers(ent.container,ent);
        if(ent.base){
            if(ent._nvjOrigBaseVis===undefined){
                ent._nvjOrigBaseVis=ent.base.visible;
            }else if(!ent.base.visible){
                ent._nvjOrigBaseVis=!1;
            }else if(ent._nvjWasFlying&&!ent.flying){
                ent._nvjOrigBaseVis=!0;
            }
            ent._nvjWasFlying=!!ent.flying;
            ent.base.visible=!0;
            if(ent.base.tint!==undefined&&ent.base.tint!==0xFFFFFF){
                if(ent._nvjOrigTint===undefined)ent._nvjOrigTint=ent.base.tint;
                ent.base.tint=0xFFFFFF;
            }
            if(ent.base.alpha!==undefined&&ent.base.alpha<1){
                if(ent._nvjOrigAlpha===undefined)ent._nvjOrigAlpha=ent.base.alpha;
                ent.base.alpha=1;
            }
            if(ent.size&&ent.size.x&&!ent.base.destroyed&&_xenoIsValidTex(ent.base.texture)&&ent.base.texture.width>0){
                try{
                    const ratio=ent.base.texture.height/ent.base.texture.width;
                    if(typeof ent.base.setSize==='function'){
                        ent.base.setSize(ent.size.x, ent.size.x*ratio);
                    }else{
                        ent.base.width=ent.size.x;
                        ent.base.height=ent.size.x*ratio;
                    }
                }catch(e){}
            }
        }
        if(ent.skin)ent.skin.visible=!0;
        const animFn=CP_ENT.animUpdate;
        if(ent.skinAnimator&&animFn&&typeof ent[animFn]==='function'){
            const aProto=Object.getPrototypeOf(ent);
            if(aProto&&typeof aProto[animFn]==='function'&&!aProto._xenoVqHooked){
                aProto._xenoVqHooked=!0;
                const _origAnimUpdate=aProto[animFn];
                aProto[animFn]=function(t){
                    const r=_origAnimUpdate.call(this,t);
                    if(xeno.allDragonsEnabled&&this.skinAnimator&&Array.isArray(this.skinAnimator.layers)){
                        const layers=this.skinAnimator.layers;
                        for(let i=0;i<layers.length;i++){const l=layers[i];if(l&&l.sprite)l.sprite.visible=!1;}
                    }
                    return r;
                };
            }
        }
    }else if(ent._nvjDragonEnabled){
        ent._nvjDragonEnabled=!1;
        if(ent.base){
            if(ent._nvjOrigTex){
                ent.base.texture=ent._nvjOrigTex;
                delete ent._nvjOrigTex;
            }
            if(ent._nvjOrigBaseVis!==undefined){
                ent.base.visible=ent._nvjOrigBaseVis;
                delete ent._nvjOrigBaseVis;
            }
            delete ent._nvjWasFlying;
            if(ent._nvjOrigTint!==undefined){
                ent.base.tint=ent._nvjOrigTint;
                delete ent._nvjOrigTint;
            }
            if(ent._nvjOrigAlpha!==undefined){
                ent.base.alpha=ent._nvjOrigAlpha;
                delete ent._nvjOrigAlpha;
            }
        }
        _xenoRestoreDragonOthers(ent.container,ent);
    }
    if(xeno.showWinsEnabled&&ent.arenaWins){
        if(!ent.arena&&ent.name&&ent.name.visible){
            if(ent.tier>=15&&!ent.arenaWins.text)ent.arenaWins.text='(Wins: 0)';
            if(ent.arenaWins.text){
                ent.arenaWins.visible=!0;
                ent.arenaWins.rotation=ent.name.rotation;
                const wy=((ent.size&&ent.size.y?ent.size.y:0)+ent.name.height+ent.arenaWins.height)/2+10;
                ent.arenaWins.position.set(Math.sin(-ent.arenaWins.rotation)*wy,Math.cos(-ent.arenaWins.rotation)*wy);
            }
        }else{
            ent.arenaWins.visible=!1;
        }
    }
    if(xeno.oppResourceBarEnabled||ent._xenoOppResBar||ent._xenoOppResState){
        const _g=getGame();
        const _self=_g&&_g.player;
        const _arena=_self&&_self.arena;
        const _isOpp=!!(xeno.oppResourceBarEnabled&&_arena&&(_arena.player1===_self||_arena.player2===_self)&&ent!==_self&&(ent===_arena.player1||ent===_arena.player2||ent.arena===_arena)&&ent.spawned!==!1&&!ent.destroyed&&ent.HUD&&ent.health&&ent.health.container&&ent.health.wrapper);
        if(_isOpp){
            const nowMs=performance.now();
            const dtMs=(typeof dt==='number'&&dt>0&&dt<500)?dt:((typeof time==='number'&&time>0&&time<500)?time:16.67);
            const rc=ent.animalConfig&&ent.animalConfig.animalResource;
            const resType=(rc&&typeof rc.type==='number')?rc.type:0;
            const resMax=(rc&&typeof rc.max==='number'&&rc.max>0)?rc.max:100;
            const unitToPct=100/resMax;
            const boostCd=(ent.animalConfig&&typeof ent.animalConfig.boostCooldown==='number'&&ent.animalConfig.boostCooldown>0)?ent.animalConfig.boostCooldown:1500;
            const _htProp=CP_ENT.speedProp||'ht';
            const _boostProp=CP_ENT.boostingProp||'Ry';
            const _lowResProp=CP_ENT.lowResProp||'Dw';
            const _hqProp=CP_ENT.hpHeightProp||'Hq';
            const _rrFn=CP_ENT.roundRectFn||'xu';
            const _oaProp=CP_ENT.entTick||'Oa';
            const _p1BitesProp=CP_ENT.p1BitesProp||'hA';
            const _p2BitesProp=CP_ENT.p2BitesProp||'Ei';
            const _gameResProp=GP.resProp||'Ac';

            let cal=window._xenoArenaResCal;
            if(!cal){
                cal={boostCost:1.35,biteGain:3.5,bittenLoss:0,nBoost:0,nGain:0,nLoss:0};
                try{
                    const raw=localStorage.getItem('xeno_arena_res_cal_v2');
                    if(raw){
                        const p=JSON.parse(raw);
                        if(p&&typeof p.boostCost==='number'&&p.boostCost>=0.5&&p.boostCost<=4.0)cal.boostCost=p.boostCost;
                        if(p&&typeof p.biteGain==='number'&&p.biteGain>=0.5&&p.biteGain<=20.0)cal.biteGain=p.biteGain;
                        if(p&&typeof p.bittenLoss==='number'&&p.bittenLoss>=0.0&&p.bittenLoss<=10.0)cal.bittenLoss=p.bittenLoss;
                        if(p&&typeof p.nBoost==='number')cal.nBoost=p.nBoost;
                        if(p&&typeof p.nGain==='number')cal.nGain=p.nGain;
                        if(p&&typeof p.nLoss==='number')cal.nLoss=p.nLoss;
                    }
                }catch(e){}
                window._xenoArenaResCal=cal;
            }
            const _saveCal=()=>{try{localStorage.setItem('xeno_arena_res_cal_v2',JSON.stringify(cal));}catch(e){}};

            const oppIsP1=(ent===_arena.player1);
            const oppIsP2=(ent===_arena.player2);
            const rawP1B=(typeof _arena[_p1BitesProp]==='number'&&Number.isFinite(_arena[_p1BitesProp]))?_arena[_p1BitesProp]:0;
            const rawP2B=(typeof _arena[_p2BitesProp]==='number'&&Number.isFinite(_arena[_p2BitesProp]))?_arena[_p2BitesProp]:0;
            const oppBites=oppIsP1?rawP1B:(oppIsP2?rawP2B:0);
            const selfBites=oppIsP1?rawP2B:(oppIsP2?rawP1B:0);

            const resObj=_g&&_g[_gameResProp]&&_g[_gameResProp].resource;
            const selfRes=(resObj&&typeof resObj.value==='number'&&Number.isFinite(resObj.value))?resObj.value:NaN;
            const selfMax=(resObj&&typeof resObj.max==='number'&&resObj.max>0)?resObj.max:100;
            let sc=_arena._xenoSelfCal;
            if(Number.isFinite(selfRes)){
                if(!sc){
                    sc={
                        enteredAt:nowMs,
                        lastRes:selfRes,
                        lastSelfBites:selfBites,
                        lastOppBites:oppBites,
                        lastSelfBiteAt:0,
                        lastOppBiteAt:0,
                        lastSelfBoostAt:0,
                        wasSelfBoosting:!1,
                        segStartRes:selfRes,
                        segBoosts:0,
                        segReady:selfRes<selfMax-1,
                        pendGain:null,
                        pendLoss:null,
                        selfWalkSpd:0,
                        selfWalkSamples:0,
                        hasSelfCal:!1,
                        selfBoostPeak:0,
                    };
                    _arena._xenoSelfCal=sc;
                }
                const hudDash=!!(SKIN_REFS.hud&&SKIN_REFS.hud.pressingDash);
                const selfBoostProp=!!(_self[_boostProp]||(_self.status&&_self.status.boosting));
                const selfSpd=(typeof _self[_htProp]==='number'&&Number.isFinite(_self[_htProp])&&_self[_htProp]>=0&&_self[_htProp]<2.5)?_self[_htProp]:0;
                const selfBoostCd=(_self.animalConfig&&typeof _self.animalConfig.boostCooldown==='number'&&_self.animalConfig.boostCooldown>0)?_self.animalConfig.boostCooldown:1500;
                const selfMinCd=Math.max(450,selfBoostCd*0.88);
                if(!hudDash&&!selfBoostProp&&(nowMs-sc.lastSelfBoostAt)>500&&selfSpd>=0.048&&selfSpd<0.26){
                    if(sc.selfWalkSamples===0)sc.selfWalkSpd=selfSpd;
                    else sc.selfWalkSpd=sc.selfWalkSpd*0.92+selfSpd*0.08;
                    sc.selfWalkSamples++;
                    if(sc.selfWalkSamples>=6)sc.hasSelfCal=!0;
                }
                if((nowMs-sc.lastSelfBoostAt)<=380&&selfSpd>0.05&&selfSpd<2.0){
                    sc.selfBoostPeak=sc.selfBoostPeak>0?(sc.selfBoostPeak*0.85+selfSpd*0.15):selfSpd;
                }
                const selfSpdBoost=sc.hasSelfCal?(selfSpd>Math.max(0.072,sc.selfWalkSpd*1.23)):(selfSpd>0.145);
                const selfBoostActive=hudDash||selfBoostProp||selfSpdBoost;
                const selfBoostEdge=selfBoostActive&&!sc.wasSelfBoosting;
                sc.wasSelfBoosting=selfBoostActive;
                const selfResDropped=(sc.lastRes-selfRes)>=0.35&&(oppBites===sc.lastOppBites)&&(nowMs-sc.lastOppBiteAt)>350;
                if((nowMs-sc.enteredAt)>300&&(((selfBoostEdge||selfResDropped)&&(nowMs-sc.lastSelfBoostAt)>=Math.max(350,selfMinCd*0.65))||(selfBoostActive&&(nowMs-sc.lastSelfBoostAt)>=selfMinCd))){
                    sc.lastSelfBoostAt=nowMs;
                    if(sc.segReady){
                        sc.segBoosts++;
                    }else if(selfRes<selfMax-1){
                        sc.segStartRes=selfRes;
                        sc.segBoosts=1;
                        sc.segReady=!0;
                    }
                    if(sc.pendGain)sc.pendGain.boosts++;
                    if(sc.pendLoss)sc.pendLoss.boosts++;
                }
                const dSB=selfBites-sc.lastSelfBites;
                const dOB=oppBites-sc.lastOppBites;
                sc.lastSelfBites=selfBites;
                sc.lastOppBites=oppBites;
                if(dSB>0||dOB>0){
                    sc.segBoosts=0;
                    sc.segReady=!1;
                    if(dSB===1&&dOB===0&&(nowMs-sc.lastOppBiteAt)>350&&sc.lastRes<selfMax-1){
                        sc.pendGain={base:sc.lastRes,peak:selfRes,until:nowMs+400,boosts:0};
                    }
                    if(dOB===1&&dSB===0&&(nowMs-sc.lastSelfBiteAt)>350&&(nowMs-sc.lastSelfBoostAt)>600&&sc.lastRes>3){
                        sc.pendLoss={base:sc.lastRes,minRes:selfRes,until:nowMs+400,boosts:0};
                    }
                    if(dSB>0)sc.lastSelfBiteAt=nowMs;
                    if(dOB>0)sc.lastOppBiteAt=nowMs;
                }
                if(sc.pendGain){
                    if(selfRes>sc.pendGain.peak)sc.pendGain.peak=selfRes;
                    if(nowMs>=sc.pendGain.until){
                        if(sc.pendGain.peak<selfMax){
                            const gMeas=(sc.pendGain.peak-sc.pendGain.base)+sc.pendGain.boosts*cal.boostCost;
                            if(gMeas>=0.5&&gMeas<=20){
                                cal.biteGain=cal.nGain===0?gMeas:Math.max(0.5,Math.min(20.0,cal.biteGain*0.4+gMeas*0.6));
                                cal.nGain++;
                                _saveCal();
                            }
                        }
                        sc.pendGain=null;
                    }
                }
                if(sc.pendLoss){
                    if(selfRes<sc.pendLoss.minRes)sc.pendLoss.minRes=selfRes;
                    if(nowMs>=sc.pendLoss.until){
                        if(sc.pendLoss.boosts===0&&(nowMs-sc.lastSelfBoostAt)>600){
                            const lMeas=sc.pendLoss.base-sc.pendLoss.minRes;
                            if(lMeas>=0&&lMeas<=10){
                                cal.bittenLoss=(cal.nLoss===0&&lMeas>=1)?lMeas:Math.max(0.0,Math.min(10.0,cal.bittenLoss*0.5+lMeas*0.5));
                                cal.nLoss++;
                                _saveCal();
                            }
                        }
                        sc.pendLoss=null;
                    }
                }
                if(sc.segReady&&sc.segBoosts>=4&&(nowMs-sc.lastSelfBoostAt)>220&&(nowMs-sc.lastSelfBiteAt)>450&&(nowMs-sc.lastOppBiteAt)>450){
                    const drop=sc.segStartRes-selfRes;
                    const perB=drop/sc.segBoosts;
                    if(drop>=1&&perB>=0.5&&perB<=4.0){
                        cal.boostCost=cal.nBoost===0?perB:Math.max(0.5,Math.min(4.0,cal.boostCost*0.45+perB*0.55));
                        cal.nBoost++;
                        _saveCal();
                    }
                    sc.segStartRes=selfRes;
                    sc.segBoosts=0;
                }else if(!sc.segReady&&selfRes<selfMax-1&&(nowMs-sc.lastSelfBiteAt)>450&&(nowMs-sc.lastOppBiteAt)>450){
                    sc.segStartRes=selfRes;
                    sc.segBoosts=0;
                    sc.segReady=!0;
                }
                sc.lastRes=selfRes;
            }

            const isLowRes=!!(ent[_lowResProp]||(ent.status&&ent.status.lowResource));
            const isBoosting=!!(ent[_boostProp]||(ent.status&&ent.status.boosting));
            const curOa=(typeof ent[_oaProp]==='number'&&Number.isFinite(ent[_oaProp]))?ent[_oaProp]:NaN;
            const tgtPos=ent.target&&ent.target.position;
            const tx=(tgtPos&&Number.isFinite(tgtPos.x))?tgtPos.x:NaN;
            const ty=(tgtPos&&Number.isFinite(tgtPos.y))?tgtPos.y:NaN;
            let st=ent._xenoOppResState;
            if(!st||st.arenaRef!==_arena||st.species!==ent.species||st.resType!==resType){
                const seedWalk=(sc&&sc.hasSelfCal&&_self.species===ent.species&&sc.selfWalkSpd>0.025)?sc.selfWalkSpd:0.092;
                st={
                    arenaRef:_arena,
                    species:ent.species,
                    resType:resType,
                    enteredAt:nowMs,
                    pct:isLowRes?25:100,
                    displayPct:isLowRes?25:100,
                    wasLowRes:isLowRes,
                    wasBoosting:isBoosting,
                    lastBoostAt:0,
                    lastAnyBiteAt:0,
                    boostsCount:0,
                    boostCostUnits:cal.boostCost,
                    calByLowRes:!1,
                    lastOppBites:oppBites,
                    lastSelfBites:selfBites,
                    walkSpeed:seedWalk,
                    spdHist:[],
                    lastHistAt:0,
                    emaFast:seedWalk,
                    highFrames:0,
                    lastOa:curOa,
                    lastTargetX:tx,
                    lastTargetY:ty,
                    hasLastTarget:Number.isFinite(curOa)&&Number.isFinite(tx)&&Number.isFinite(ty),
                    srvSpd:0,
                    prevSrvSpd:0,
                    prevSrvVx:0,
                    prevSrvVy:0,
                    hasPrevVec:!1,
                    srvBurstUntil:0,
                    prevX:ent.position?ent.position.x:NaN,
                    prevY:ent.position?ent.position.y:NaN,
                };
                ent._xenoOppResState=st;
            }
            if(!st.calByLowRes){
                st.boostCostUnits=cal.boostCost;
            }
            const dOppB=oppBites-st.lastOppBites;
            const dSelfB=selfBites-st.lastSelfBites;
            st.lastOppBites=oppBites;
            st.lastSelfBites=selfBites;
            if(dOppB>0||dSelfB>0)st.lastAnyBiteAt=nowMs;

            if(Number.isFinite(curOa)&&curOa!==st.lastOa&&Number.isFinite(tx)&&Number.isFinite(ty)){
                if(!st.hasLastTarget||!Number.isFinite(st.lastOa)){
                    st.lastOa=curOa;st.lastTargetX=tx;st.lastTargetY=ty;st.hasLastTarget=!0;
                }else{
                    const dtSrv=curOa-st.lastOa;
                    if(dtSrv<0||dtSrv>500){
                        st.lastOa=curOa;st.lastTargetX=tx;st.lastTargetY=ty;st.hasPrevVec=!1;
                    }else if(dtSrv>=15){
                        const svx=(tx-st.lastTargetX)/dtSrv;
                        const svy=(ty-st.lastTargetY)/dtSrv;
                        const rawSrv=Math.hypot(svx,svy);
                        if(Number.isFinite(rawSrv)&&rawSrv>=0&&rawSrv<2.5){
                            st.prevSrvSpd=st.srvSpd;
                            st.srvSpd=rawSrv;
                            const accel=rawSrv-st.prevSrvSpd;
                            const accelVec=st.hasPrevVec?Math.hypot(svx-st.prevSrvVx,svy-st.prevSrvVy):0;
                            st.prevSrvVx=svx;st.prevSrvVy=svy;st.hasPrevVec=!0;
                            if(rawSrv>=0.048&&rawSrv<0.26&&!isBoosting&&(nowMs-st.lastBoostAt)>500&&(nowMs-st.lastAnyBiteAt)>250){
                                st.spdHist.push(rawSrv);
                                if(st.spdHist.length>24)st.spdHist.shift();
                                st.walkSpeed=_xenoCalcWalkSpeed(st);
                                st.lastHistAt=nowMs;
                            }
                            const walk=st.walkSpeed;
                            let srvThresh=Math.max(0.072,walk*1.21);
                            if(sc&&_self.species===ent.species&&sc.hasSelfCal&&sc.selfBoostPeak>0&&sc.selfWalkSpd>0.048){
                                const calRatio=Math.max(1.16,Math.min(1.55,(sc.selfBoostPeak/sc.selfWalkSpd)*0.82));
                                srvThresh=Math.min(srvThresh,walk*calRatio);
                            }
                            const biteFree=(nowMs-st.lastAnyBiteAt)>200;
                            if(biteFree&&(rawSrv>srvThresh||(accel>Math.max(0.018,walk*0.21)&&rawSrv>Math.max(0.068,walk*1.10))||(accelVec>Math.max(0.028,walk*0.36)&&rawSrv>Math.max(0.062,walk*1.04)))){
                                st.srvBurstUntil=nowMs+260;
                            }
                        }
                        st.lastOa=curOa;st.lastTargetX=tx;st.lastTargetY=ty;st.hasLastTarget=!0;
                    }
                }
            }
            let rawHt=(typeof ent[_htProp]==='number'&&Number.isFinite(ent[_htProp])&&ent[_htProp]>=0&&ent[_htProp]<2.5)?ent[_htProp]:-1;
            if(rawHt<0&&ent.position){
                if(Number.isFinite(st.prevX)&&Number.isFinite(st.prevY)){
                    rawHt=Math.hypot(ent.position.x-st.prevX,ent.position.y-st.prevY)/dtMs;
                }else{
                    rawHt=0;
                }
            }
            if(ent.position){
                st.prevX=ent.position.x;
                st.prevY=ent.position.y;
            }
            if(!Number.isFinite(rawHt)||rawHt<0||rawHt>=2.5)rawHt=0;
            st.emaFast=st.emaFast*0.45+rawHt*0.55;
            if(rawHt>=0.048&&rawHt<0.26&&!isBoosting&&nowMs>st.srvBurstUntil&&(nowMs-st.lastBoostAt)>500&&(nowMs-st.lastHistAt)>=75&&(nowMs-st.lastAnyBiteAt)>250){
                st.spdHist.push(rawHt);
                if(st.spdHist.length>24)st.spdHist.shift();
                st.walkSpeed=_xenoCalcWalkSpeed(st);
                st.lastHistAt=nowMs;
            }
            const frameThresh=Math.max(0.074,st.walkSpeed*1.22);
            if(rawHt>frameThresh||st.emaFast>frameThresh*0.96){
                st.highFrames++;
            }else{
                st.highFrames=0;
            }
            const boostEdge=isBoosting&&!st.wasBoosting;
            st.wasBoosting=isBoosting;
            const minCd=Math.max(450,boostCd*0.88);
            const biteClear=(nowMs-st.lastAnyBiteAt)>180;
            const speedBoost=biteClear&&(nowMs<=st.srvBurstUntil||st.highFrames>=2);
            let boostedThisTick=!1;
            if((nowMs-st.enteredAt)>250&&((boostEdge&&(nowMs-st.lastBoostAt)>=Math.max(350,minCd*0.65))||((isBoosting||speedBoost)&&(nowMs-st.lastBoostAt)>=minCd))){
                st.lastBoostAt=nowMs;
                st.boostsCount++;
                st.pct=Math.max(0,st.pct-st.boostCostUnits*unitToPct);
                boostedThisTick=!0;
            }
            if(dOppB>0&&dOppB<=5){
                st.pct=Math.min(100,st.pct+dOppB*cal.biteGain*unitToPct);
            }
            if(dSelfB>0&&dSelfB<=5){
                st.pct=Math.max(0,st.pct-dSelfB*cal.bittenLoss*unitToPct);
            }
            if(isLowRes){
                if(!st.wasLowRes){
                    if(st.pct>26&&st.boostsCount>=4){
                        const adj=Math.min(0.8,((st.pct-25)/unitToPct)/st.boostsCount*0.45);
                        st.boostCostUnits=Math.min(4.0,st.boostCostUnits+adj);
                        st.calByLowRes=!0;
                    }
                    st.pct=Math.min(st.pct,25);
                }else if(st.pct>25){
                    st.pct=25;
                }
            }else{
                if(st.wasLowRes){
                    st.pct=Math.max(st.pct,28);
                }
                if(st.pct<26){
                    if(boostedThisTick){
                        st.boostCostUnits=Math.max(0.5,st.boostCostUnits-0.08);
                        st.calByLowRes=!0;
                    }
                    st.pct=26;
                }
            }
            st.wasLowRes=isLowRes;
            st.displayPct+=(st.pct-st.displayPct)*Math.min(1,dtMs*0.022);

            let rb=ent._xenoOppResBar;
            if(!rb||!rb.container||rb.container.destroyed){
                const CtorC=ent.health.container.constructor;
                const CtorG=ent.health.wrapper.constructor;
                const CtorL=ent.health.label&&ent.health.label.constructor;
                const c=new CtorC();
                const bg=new CtorG();
                const fill=new CtorG();
                bg.pivot.set(15,1.75);
                fill.pivot.set(15,1.75);
                c.addChild(bg,fill);
                let lbl=null;
                if(typeof CtorL==='function'){
                    lbl=new CtorL({style:{fontFamily:'Arial'}});
                    lbl.anchor.set(0.5,0.54);
                    lbl.style.fontSize=3.5;
                    c.addChild(lbl);
                }
                ent.HUD.addChild(c);
                rb={container:c,bg:bg,fill:fill,label:lbl,lastW:-1,lastColor:'',lastRounded:null,lastTxtVal:null};
                ent._xenoOppResBar=rb;
            }
            if(rb.container.parent!==ent.HUD)ent.HUD.addChild(rb.container);
            rb.container.visible=!0;
            const pal=_g&&_g.colors&&_g.colors.ui&&_g.colors.ui.resourceBar;
            const fallbackCols=['#4E66E4','#ff6000','#ff884c'];
            const barColor=(pal&&pal[resType])||fallbackCols[resType]||'#4E66E4';
            const rounded=!(_g&&_g.settings&&_g.settings.rendering&&_g.settings.rendering.roundedCorners===!1);
            if(rb.lastRounded!==rounded){
                rb.lastRounded=rounded;
                rb.bg.clear();
                if(typeof rb.bg[_rrFn]==='function')rb.bg[_rrFn](0,0,30,3.5,1.5,rounded);
                else if(rounded&&typeof rb.bg.roundRect==='function')rb.bg.roundRect(0,0,30,3.5,1.5);
                else rb.bg.rect(0,0,30,3.5);
                rb.bg.fill({color:'black',alpha:0.25});
                rb.lastW=-1;
            }
            const fillW=Math.max(0,Math.min(30,30*(st.displayPct/100)));
            const qW=Math.round(fillW*4);
            if(qW!==rb.lastW||barColor!==rb.lastColor){
                rb.lastW=qW;
                rb.lastColor=barColor;
                rb.fill.clear();
                if(fillW>0.15){
                    const rw=Math.max(1.2,fillW);
                    const rad=Math.min(1.5,rw/2);
                    if(typeof rb.fill[_rrFn]==='function')rb.fill[_rrFn](0,0,rw,3.5,rad,rounded);
                    else if(rounded&&typeof rb.fill.roundRect==='function')rb.fill.roundRect(0,0,rw,3.5,rad);
                    else rb.fill.rect(0,0,rw,3.5);
                    rb.fill.fill({color:barColor,alpha:0.95});
                }
            }
            if(rb.label){
                const valTxt=Math.max(0,Math.round(st.pct));
                if(valTxt!==rb.lastTxtVal){
                    rb.lastTxtVal=valTxt;
                    rb.label.text=valTxt;
                    rb.label.style.fontSize=3.5;
                }
                rb.label.visible=!0;
                rb.label.alpha=1;
            }
            const szY=(ent.size&&ent.size.y)?ent.size.y:60;
            const szX=(ent.size&&ent.size.x)?ent.size.x:60;
            const hpBaseW=(ent.health.size&&ent.health.size.x)?ent.health.size.x:30;
            const hpBaseH=(ent.health.size&&ent.health.size.y)?ent.health.size.y:7;
            const scY=Math.max(0,1+0.3*Math.log2(Math.max(1,szX)/hpBaseW));
            const estHq=(typeof ent[_hqProp]==='number'&&ent[_hqProp]>0)?ent[_hqProp]:(hpBaseH*scY);
            const hpAlpha=(ent.health.container&&typeof ent.health.container.alpha==='number')?Math.max(0,Math.min(1,ent.health.container.alpha)):((ent.health.value<100)?1:0);
            const topEdgeY=-szY/2-2.2*scY;
            const hpSlotY=-(szY+estHq)/2-4;
            const belowHpY=hpSlotY+(hpBaseH*0.5+1.8+1.75)*scY;
            const resY=topEdgeY+(belowHpY-topEdgeY)*hpAlpha;
            const rot=(_g&&_g.camera&&typeof _g.camera.angle==='number')?-_g.camera.angle:0;
            rb.container.scale.set(scY);
            rb.container.rotation=rot;
            rb.container.x=Math.sin(-rot)*resY;
            rb.container.y=Math.cos(-rot)*resY;
            rb.container.alpha=1;
        }else{
            if(ent._xenoOppResBar&&ent._xenoOppResBar.container&&!ent._xenoOppResBar.container.destroyed&&ent._xenoOppResBar.container.visible){
                ent._xenoOppResBar.container.visible=!1;
            }
            if(ent._xenoOppResState&&(!_arena||ent._xenoOppResState.arenaRef!==_arena)){
                delete ent._xenoOppResState;
            }
        }
    }
    if(ent.health&&(xeno.v1UiEnabled||ent.health._xenoV1Active))_xenoSyncV1Health(ent);
    if(xeno.v1UiEnabled||ent._xenoHasV1Chat)_xenoSyncV1ChatBubbles(ent);
    if(CAPS.hideWorld&&xeno.hideWorldEnabled&&xenoIsLocalPlayerEntity(ent)){
        if(ent.container&&!ent.container.visible&&!ent.hole)ent.container.visible=!0;
        if(ent.HUD&&!ent.HUD.visible)ent.HUD.visible=!0;
    }
    if(ent.container&&ent.container.parent){
        ent._xenoLastParent=ent.container.parent;
        if(!ent.hole){
            _xenoAnimalLayer=ent.container.parent;
            if(!_xenoPosMatchesWorld&&ent.container.position&&ent.position&&Math.abs(ent.container.position.x-ent.position.x)<1&&Math.abs(ent.container.position.y-ent.position.y)<1){
                _xenoPosMatchesWorld=!0;
            }
        }
    }
}

let _xenoV1SqTex=null;
function _xenoGetV1SqTex(refTex){
    if(_xenoV1SqTex&&!_xenoV1SqTex.destroyed)return _xenoV1SqTex;
    const TexCtor=(refTex&&refTex.constructor&&typeof refTex.constructor.from==='function')?refTex.constructor:window._xenoTexCls;
    if(!TexCtor)return null;
    try{
        const c=document.createElement('canvas');
        c.width=32;c.height=32;
        const ctx=c.getContext('2d');
        ctx.fillStyle='#ffffff';
        ctx.fillRect(0,0,32,32);
        _xenoV1SqTex=TexCtor.from(c);
        return _xenoV1SqTex;
    }catch(e){return null;}
}

const _XENO_V1_BIOME_CHAT_COLORS=[0x09992F,0xFFFFFF,0x8A7908,0x007EC0,0xBF4F0B];
function _xenoIsChatBubbleNode(ch){
    return !!(ch&&!ch.destroyed&&ch.children&&ch.children.length===2&&typeof ch.children[0]?.clear==='function'&&typeof ch.children[1]?.text==='string');
}
function _xenoSyncV1ChatBubble(ch,ownerEnt){
    if(!_xenoIsChatBubbleNode(ch))return;
    const bg=ch.children[0];
    const txt=ch.children[1];
    if(!bg||bg.destroyed||!txt||txt.destroyed)return;
    const active=!!xeno.v1UiEnabled;
    if(active){
        if(ownerEnt)ownerEnt._xenoHasV1Chat=!0;
        const bId=(ownerEnt&&typeof ownerEnt.biome==='number')?ownerEnt.biome:0;
        const col=_XENO_V1_BIOME_CHAT_COLORS[bId]??0x09992F;
        const fs=(txt.style&&typeof txt.style.fontSize==='number')?txt.style.fontSize:10;
        const padX=Math.max(1.5,fs*0.18);
        const padY=Math.max(1.2,fs*0.14);
        const bw=Math.max(4,(txt.width||0)+padX*2);
        const bh=Math.max(4,(txt.height||0)+padY*2);
        const qW=Math.round(bw*4);
        const qH=Math.round(bh*4);
        if(!bg._xenoV1Applied||bg._xenoV1Col!==col||bg._xenoV1W!==qW||bg._xenoV1H!==qH){
            bg._xenoV1Applied=!0;
            bg._xenoV1Col=col;
            bg._xenoV1W=qW;
            bg._xenoV1H=qH;
            bg.clear();
            bg.rect(0,0,bw,bh);
            bg.fill({color:col,alpha:0.8});
            bg.pivot.set(bw/2,bh/2);
        }
        if(txt.tint!==0xF1C34C)txt.tint=0xF1C34C;
        if(txt.alpha!==1)txt.alpha=1;
    }else if(bg._xenoV1Applied){
        bg._xenoV1Applied=!1;
        delete bg._xenoV1Col;
        delete bg._xenoV1W;
        delete bg._xenoV1H;
        const g=getGame();
        const rounded=!(g&&g.settings&&g.settings.rendering&&g.settings.rendering.roundedCorners===!1);
        const fs=(txt.style&&typeof txt.style.fontSize==='number')?txt.style.fontSize:10;
        const mw=(txt.width||0)+7;
        const mh=(txt.height||0)+4;
        const rrFn=CP_ENT.roundRectFn||'xu';
        bg.clear();
        if(typeof bg[rrFn]==='function')bg[rrFn](0,0,mw,mh,Math.min(10,fs)/2,rounded);
        else if(rounded&&typeof bg.roundRect==='function')bg.roundRect(0,0,mw,mh,Math.min(10,fs)/2);
        else bg.rect(0,0,mw,mh);
        bg.fill({color:'black',alpha:0.25});
        bg.pivot.set(mw/2,mh/2);
        txt.tint=0xF1C34C;
        txt.alpha=0.95;
    }
}
function _xenoSyncV1ChatBubbles(ent){
    if(!ent||ent.destroyed)return;
    let found=!1;
    const scan=(hud)=>{
        if(!hud||hud.destroyed||!hud.children)return;
        const arr=hud.children;
        for(let i=0;i<arr.length;i++){
            const ch=arr[i];
            if(!ch||ch===ent._xenoOppResBar?.container||(ent.health&&ch===ent.health.container))continue;
            if(ch._xenoIsChatBubble||_xenoIsChatBubbleNode(ch)){
                if(!ch._xenoIsChatBubble){
                    ch._xenoIsChatBubble=!0;
                    if(!ch._xenoChatOwner&&ent.type==='animal')ch._xenoChatOwner=ent;
                }
                const owner=ch._xenoChatOwner||ent;
                if(owner===ent||!owner||owner.destroyed){
                    _xenoSyncV1ChatBubble(ch,owner);
                    if(xeno.v1UiEnabled)found=!0;
                }
            }
        }
    };
    if(ent.HUD)scan(ent.HUD);
    if(ent.hole&&ent.hole.HUD)scan(ent.hole.HUD);
    if(!xeno.v1UiEnabled&&!found)ent._xenoHasV1Chat=!1;
}

function _xenoSyncV1Health(ent){
    const h=ent&&ent.health;
    if(!h||!h.container||h.container.destroyed||!h.wrapper||!h.bar)return;
    const active=!!xeno.v1UiEnabled;
    if(active){
        if(!h._xenoV1Active){
            h._xenoV1Active=!0;
            h._xenoOrigSizeX=h.size?h.size.x:30;
            h._xenoOrigSizeY=h.size?h.size.y:7;
            h._xenoOrigTex=h.bar.texture;
            h._xenoOrigTint=h.bar.tint;
            if(h.label){
                h._xenoOrigLabelTint=h.label.tint;
                h._xenoOrigLabelAnchorX=h.label.anchor?h.label.anchor.x:0.5;
                h._xenoOrigLabelAnchorY=h.label.anchor?h.label.anchor.y:0.54;
                h._xenoOrigLabelFontSize=h.label.style?h.label.style.fontSize:7;
            }
            h._xenoLastW=-1;
            h._xenoLastH=-1;
        }
        const rad=(ent.size&&typeof ent.size.x==='number'&&ent.size.x>0)?(ent.size.x/2):25;
        const sc=Math.max(1.5,rad/25);
        const w=20*sc;
        const hh=5*sc;
        if(h.size){
            h.size.x=w;
            h.size.y=hh;
        }
        const qW=Math.round(w*2);
        const qH=Math.round(hh*2);
        if(h._xenoLastW!==qW||h._xenoLastH!==qH){
            h._xenoLastW=qW;
            h._xenoLastH=qH;
            h.wrapper.clear();
            h.wrapper.rect(0,0,w,hh);
            h.wrapper.fill({color:0x000000,alpha:0.35});
            h.wrapper.pivot.set(w/2,hh/2);
            h.bar.pivot.set(0,hh/2);
            h.bar.position.set(-w/2,0);
            h.bar.height=hh;
        }
        const sqTex=_xenoGetV1SqTex(h.bar.texture);
        if(sqTex&&h.bar.texture!==sqTex)h.bar.texture=sqTex;
        h.bar.tint=0x16D729;
        const hpVal=Math.max(0,Math.min(100,typeof h.value==='number'?h.value:100));
        h.bar.width=w*(hpVal/100);
        h.bar.height=hh;
        if(h.container.scale)h.container.scale.set(1,1);
        const v1Y=-(rad+Math.max(11,10*(rad/25)));
        const rot=h.container.rotation||0;
        h.container.x=Math.sin(-rot)*v1Y;
        h.container.y=Math.cos(-rot)*v1Y;
        if(h.label){
            h.label.visible=!0;
            h.label.tint=0xFFFFFF;
            h.label.alpha=0.75;
            if(h.label.anchor)h.label.anchor.set(0.5,0.54);
            if(h.label.position)h.label.position.set(0,0);
            const fs=Math.max(5.5,hh*0.9);
            if(h.label.style&&h.label.style.fontSize!==fs)h.label.style.fontSize=fs;
            const hpTxt=hpVal.toFixed(1);
            if(h.label.text!==hpTxt)h.label.text=hpTxt;
            if(h.label.scale){
                h.label.scale.set(1);
                const lw=h.label.width||0;
                if(lw>w*0.92&&lw>0)h.label.scale.set((w*0.92)/lw);
            }
        }
    }else if(h._xenoV1Active){
        h._xenoV1Active=!1;
        const ow=h._xenoOrigSizeX||30;
        const oh=h._xenoOrigSizeY||7;
        if(h.size){
            h.size.x=ow;
            h.size.y=oh;
        }
        if(h._xenoOrigTex)h.bar.texture=h._xenoOrigTex;
        h.bar.pivot.set(0,oh/2);
        h.bar.position.set(-ow/2,0);
        h.bar.height=oh;
        if(h._xenoOrigTint!==undefined)h.bar.tint=h._xenoOrigTint;
        const g=getGame();
        const rounded=!(g&&g.settings&&g.settings.rendering&&g.settings.rendering.roundedCorners===!1);
        const rrFn=CP_ENT.roundRectFn||'xu';
        h.wrapper.clear();
        if(typeof h.wrapper[rrFn]==='function')h.wrapper[rrFn](0,0,ow,oh,2.5,rounded);
        else if(rounded&&typeof h.wrapper.roundRect==='function')h.wrapper.roundRect(0,0,ow,oh,2.5);
        else h.wrapper.rect(0,0,ow,oh);
        h.wrapper.fill({color:'black',alpha:0.25});
        h.wrapper.pivot.set(ow/2,oh/2);
        if(h.label){
            if(h._xenoOrigLabelTint!==undefined)h.label.tint=h._xenoOrigLabelTint;
            h.label.alpha=h.container.alpha;
            if(h.label.anchor)h.label.anchor.set(h._xenoOrigLabelAnchorX??0.5,h._xenoOrigLabelAnchorY??0.54);
            if(h.label.position)h.label.position.set(0,0);
            if(h.label.scale)h.label.scale.set(1);
            if(h.label.style)h.label.style.fontSize=oh;
            const rawHp=(ent.target&&typeof ent.target.health==='number')?ent.target.health:h.value;
            h.label.text=String(Math.max(+(ent.spawned!==!1),Math.floor(rawHp)));
            h.label.visible=!!(g&&g.settings&&g.settings.rendering&&g.settings.rendering.showHpNumbers);
        }
        h.labelValue=void 0;
        h.localHeight=void 0;
        delete h._xenoLastW;
        delete h._xenoLastH;
        delete h._xenoOrigSizeX;
        delete h._xenoOrigSizeY;
        delete h._xenoOrigTex;
        delete h._xenoOrigTint;
        delete h._xenoOrigLabelTint;
        delete h._xenoOrigLabelAnchorX;
        delete h._xenoOrigLabelAnchorY;
        delete h._xenoOrigLabelFontSize;
    }
}

function _xenoSyncPerfEntity(ent){
    if(!ent)return;
    const isPigStink=ent.type==='ability'&&((SPEC_REFS.abilEnum&&SPEC_REFS.abilEnum.fart!=null)?ent.species===SPEC_REFS.abilEnum.fart:ent.species===0);
    if(isPigStink){
        if(ent._xenoPerfActive){
            ent._xenoPerfActive=!1;
            delete ent._xenoPerfVarLen;
            if(ent.bubblesContainer)ent.bubblesContainer.visible=!0;
            if(ent.variations&&Array.isArray(ent.variations)){
                const vars=ent.variations;
                for(let i=0;i<vars.length;i++){
                    const v=vars[i];
                    if(v.sprite)v.sprite.visible=!0;
                    if(v.circle)v.circle.visible=!0;
                }
            }
            if(ent.container&&ent._xenoOrigFilters!==undefined){
                ent.container.filters=ent._xenoOrigFilters;
                delete ent._xenoOrigFilters;
            }
        }
        return;
    }
    if(xeno.perfModeEnabled){
        ent._xenoPerfActive=!0;
        if(ent.type==='river'&&ent.flow&&ent.flow.visible)ent.flow.visible=!1;
        if(ent.bubblesContainer&&ent.bubblesContainer.visible)ent.bubblesContainer.visible=!1;
        const vars=ent.variations;
        if(vars&&Array.isArray(vars)&&ent._xenoPerfVarLen!==vars.length){
            ent._xenoPerfVarLen=vars.length;
            for(let i=0;i<vars.length;i++){
                const v=vars[i];
                if(v.sprite)v.sprite.visible=!1;
                if(v.circle)v.circle.visible=!1;
            }
        }
        if(ent.container&&ent.container.filters&&ent.container.filters.length>0){
            ent._xenoOrigFilters=ent.container.filters;
            ent.container.filters=[];
        }
        if(ent.name&&ent.name.style&&ent.name.style.dropShadow!==!1){
            ent._xenoOrigDropShadow=ent.name.style.dropShadow;
            ent._xenoOrigStrokeThickness=ent.name.style.strokeThickness;
            ent.name.style.dropShadow=!1;
            ent.name.style.strokeThickness=0;
        }
    }else if(ent._xenoPerfActive){
        ent._xenoPerfActive=!1;
        delete ent._xenoPerfVarLen;
        if(ent.type==='river'&&ent.flow)ent.flow.visible=!0;
        if(ent.variations&&Array.isArray(ent.variations)){
            const vars=ent.variations;
            for(let i=0;i<vars.length;i++){
                const v=vars[i];
                if(v.sprite)v.sprite.visible=!0;
                if(v.circle)v.circle.visible=!0;
            }
        }
        if(ent.container&&ent._xenoOrigFilters!==undefined){
            ent.container.filters=ent._xenoOrigFilters;
            delete ent._xenoOrigFilters;
        }
        if(ent.name&&ent.name.style&&ent._xenoOrigDropShadow!==undefined){
            ent.name.style.dropShadow=ent._xenoOrigDropShadow;
            ent.name.style.strokeThickness=ent._xenoOrigStrokeThickness;
            delete ent._xenoOrigDropShadow;
            delete ent._xenoOrigStrokeThickness;
        }
    }
}

function _xenoWrapUpdateProto(proto){
    let uProto=proto;
    while(uProto&&uProto!==Object.prototype&&!Object.prototype.hasOwnProperty.call(uProto,'update')){
        uProto=Object.getPrototypeOf(uProto);
    }
    if(!uProto||uProto===Object.prototype||uProto._xenoUpdateWrapped)return;
    const _origUpdate=uProto.update;
    if(typeof _origUpdate!=='function')return;
    uProto._xenoUpdateWrapped=!0;
    const _wrappedUpdate=function(dt,time){
        const prevEnt=_xenoActiveEnt;
        const isOuter=(prevEnt!==this);
        if(!isOuter){
            return _origUpdate.call(this,dt,time);
        }
        _xenoActiveEnt=this;
        const isAnimal=this.type==='animal';
        if(!isAnimal){
            try{
                const res=_origUpdate.call(this,dt,time);
                if(CAPS.hideWorld&&xeno.hideWorldEnabled&&this.type!=='arena'){
                    let keepHole=!1;
                    if(this.type==='hole'){
                        const g=getGame();
                        const me=g&&g.player;
                        const hasSelfBubble=!!(this.HUD&&this.HUD.children&&this.HUD.children.some(c=>c&&!c.destroyed&&c._xenoIsChatBubble&&(c._xenoChatOwner===me||xenoIsLocalPlayerEntity(c._xenoChatOwner))));
                        if((me&&me.hole===this)||hasSelfBubble){
                            keepHole=!0;
                            this._xenoHideHoleKeep=!0;
                            if(this.container&&!this.container.visible)this.container.visible=!0;
                            if(this.shadow&&this.shadow.sprite&&this.shadow.sprite.visible)this.shadow.sprite.visible=!1;
                            if(this.outline&&this.outline.visible)this.outline.visible=!1;
                            if(this.layer1&&this.layer1.visible)this.layer1.visible=!1;
                            if(this.layer2&&this.layer2.visible)this.layer2.visible=!1;
                            if(this.layer3&&this.layer3.visible)this.layer3.visible=!1;
                            if(this.layer4&&this.layer4.visible)this.layer4.visible=!1;
                            if(this.HUD){
                                if(!this.HUD.visible)this.HUD.visible=!0;
                                const hch=this.HUD.children;
                                for(let i=0;i<hch.length;i++){
                                    const c=hch[i];
                                    if(!c||c.destroyed)continue;
                                    const isMine=!!(c._xenoIsChatBubble&&(c._xenoChatOwner===me||xenoIsLocalPlayerEntity(c._xenoChatOwner)));
                                    if(!isMine){
                                        if(c.visible)c.visible=!1;
                                    }else{
                                        if(!c.visible)c.visible=!0;
                                        if(xeno.v1UiEnabled||c._xenoV1Applied)_xenoSyncV1ChatBubble(c,c._xenoChatOwner||me||this);
                                    }
                                }
                            }
                        }
                    }
                    if(!keepHole){
                        if(this._xenoHideHoleKeep)_xenoRestoreHoleFromKeep(this);
                        if(this.container&&this.container.visible)this.container.visible=!1;
                        if(this.HUD&&this.HUD.visible)this.HUD.visible=!1;
                    }
                }else if(this._xenoHideHoleKeep){
                    _xenoRestoreHoleFromKeep(this);
                }
                if(this.type==='hole'&&this.HUD&&(xeno.v1UiEnabled||this._xenoHasV1Chat)){
                    const hch=this.HUD.children;
                    if(hch){
                        let any=!1;
                        for(let i=0;i<hch.length;i++){
                            const c=hch[i];
                            if(c&&(c._xenoIsChatBubble||_xenoIsChatBubbleNode(c))){
                                _xenoSyncV1ChatBubble(c,c._xenoChatOwner||this);
                                if(xeno.v1UiEnabled)any=!0;
                            }
                        }
                        this._xenoHasV1Chat=any;
                    }
                }
                if(this.health&&(xeno.v1UiEnabled||this.health._xenoV1Active))_xenoSyncV1Health(this);
                if(xeno.perfModeEnabled||this._xenoPerfActive)_xenoSyncPerfEntity(this);
                return res;
            }finally{
                _xenoActiveEnt=prevEnt;
            }
        }
        const oldAngle=xeno.turnSpeedEnabled?this.angle:0;
        let res;
        try{
            res=_origUpdate.call(this,dt,time);
        }finally{
            _xenoActiveEnt=prevEnt;
        }
        try{
            _xenoPostUpdateAnimal(this,oldAngle,dt,time);
            if(xeno.perfModeEnabled||this._xenoPerfActive)_xenoSyncPerfEntity(this);
        }catch(err){}
        return res;
    };
    try{
        Object.defineProperty(uProto,'update',{value:_wrappedUpdate,writable:!0,configurable:!0});
    }catch(e){
        try{uProto.update=_wrappedUpdate;}catch(e2){}
    }
}

function _xenoHookCleanupProto(proto){
    let cProto=proto;
    while(cProto&&cProto!==Object.prototype&&!Object.prototype.hasOwnProperty.call(cProto,'cleanup')){
        cProto=Object.getPrototypeOf(cProto);
    }
    if(!cProto||cProto===Object.prototype||cProto._xenoCleanupHooked)return;
    const _origCleanup=cProto.cleanup;
    if(typeof _origCleanup!=='function')return;
    cProto._xenoCleanupHooked=!0;
    cProto.cleanup=function(...args){
        if(this.type==='animal')_xenoTrackedAnimals.delete(this);
        else if(this.type==='food')_xenoTrackedFoods.delete(this);
        else if(this.type==='river')_xenoTrackedRivers.delete(this);
        else if(this.type==='hole')_xenoTrackedHoles.delete(this);
        if(this._xenoOppResBar){
            try{
                const rc=this._xenoOppResBar.container;
                if(rc&&!rc.destroyed&&!rc.parent&&typeof rc.destroy==='function')rc.destroy({children:!0});
            }catch(e){}
            this._xenoOppResBar=null;
        }
        let gfxKey=CP_ENT.gfxArr;
        if(gfxKey&&Array.isArray(this[gfxKey])&&this[gfxKey].length>0){
            const arr=this[gfxKey];
            for(let i=0;i<arr.length;i++){
                const ctx=arr[i];
                if(ctx&&!ctx.destroyed&&typeof ctx.destroy==='function'){
                    try{ctx.destroy();}catch(e){}
                }
            }
            arr.length=0;
        }else if(!gfxKey){
            try{
                const keys=Object.keys(this);
                for(let i=0;i<keys.length;i++){
                    const k=keys[i];
                    if(k==='children'||k==='layers'||k.startsWith('_xeno'))continue;
                    const arr=this[k];
                    if(!Array.isArray(arr)||arr.length===0)continue;
                    const el=arr[0];
                    if(el&&typeof el==='object'&&!el.destroyed&&typeof el.destroy==='function'&&!('parent'in el)&&!('texture'in el)){
                        CP_ENT.gfxArr=k;
                        for(let j=0;j<arr.length;j++){
                            const ctx=arr[j];
                            if(ctx&&!ctx.destroyed&&typeof ctx.destroy==='function'){
                                try{ctx.destroy();}catch(e){}
                            }
                        }
                        arr.length=0;
                        break;
                    }
                }
            }catch(e){}
        }
        return _origCleanup.apply(this,args);
    };
}

const _XENO_V1_FOOD_B64={"coconut":["data:image/webp;base64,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","data:image/webp;base64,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"],"sea_weed":["data:image/webp;base64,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","data:image/webp;base64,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"],"nut":["data:image/webp;base64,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","data:image/webp;base64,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"],"conch":["data:image/webp;base64,UklGRu4bAABXRUJQVlA4TOIbAAAvK8FKEFUHhDaSJEnO5M96uqvrHgARMQF+Nv+nb/kZ03Q3KHqWbd9evfQEbZtzyyxQtzuZQ1dnaNu8MaLVVTKk65kVO0zUD+Rex2ajk1xWTXQNmeg2mX1n+Z56Xbl+hnRbxm2SbHjQ7YcqLJC0t9C2vJB0mhyebXlAeszV4RFJDteQJ/JtM0QfaTZ1jmaRTiFJnxlBtm++2TfNsav5teJX/Eor1v6vl+Ts/P/jfzHvuKbq+/3+vvdfLWcmJJmuGlwAyeSwonLJAlAx413BkO6sgod5VMixKhVaQWQmLi4yqnU4V4eT2xuIZk42wKRYsY1sFbTZQDwzR+MG+oTzC/hYLFUynmQP2qCdFdS47IB/ciobYGZmmfFkQ+0io+85rcZGlg9oVtQ6zKiHNK5gxs6JnQ2EZfcGwgtguJHMrdIxEAMAINBk267Ztm3+ZNu2bdu2bWfLkQAAZDJl27Zt9/+jbc3M6L8s2rbh2Fp7nEshzWuDyCH1acX/t2W3lZn/Jn/Oue7nfe7ruZ4Vr3oUt6jRJbrEHXGIRHcdgDvRXaOtiHt0ibYjDtHd/VjEBuBOXBGH6G4rIivxYQgMYQ8Ad4vuRJcBuBM16gDcNe64IxbdNbq7RLvCikQG4O4ygB1xGIA7UeMZBO7uQ1iRqFGjdrcBbIs7YtGOxRNxVsTdYQC0ClYIAgMABBPbtm3btm3btm3btm3berZt15LENpIjSRQKe96bNlPV3fukk23bo03RTvxzzvnX+u/u/TzvfO9z25gSC2sCJUMSQUWVRgEdHlbXZ2MdoCCWtCihR8F6wghKUICBrOAp/tGFke2+Gg042NGBBUxkGIIFRgFS1gEH1XavCcoMYsYDDqji29OvImq3sW2rSkwBpAwh0XP3993/feVSDI0QwY1kW3Uk9pSAPOWfzWPmd48n5l2j/7Jg243b5mJgUDTFbF24gCSUz8kn/UiAA+3AAd8kAUgSqCgSxxT/wXUES6ShCW6TAkjIEc14dNBGAd4IgzEQ2AEIOfZxg1AEI7ZUsscHj6xRhhV0NQxrVkOKLfIxgswXebcoEMd4ATYA+B9NO08hxD0teMBdq/52+EjHBUdRLL5IvDk2vaJAvdrqE5JDRpnxHgWjHIT6HCriEOladIdQE6E1CNlQ1HpqbzsO5K6axN1qbjturKGsk9bWdpzS4KshUFIfapsLwLUD56VFmZK0bpLZiUl2O8luRUaRVTNApy6Kl6T0KYiCmr6XWtzV8VeOeDKij1qxypakyG1ENqFdK3py3shQU27zDloNb35/+kQt+8KisAaS5DWtkU0dBx3kzBZG8VS7BlGXQ0hSemrabSRvR9un1hNnPneE80py0js7yljqBDKNDFFdcPhzaj0O7XK8tSMfrYHVRxpRXuqM7IqlDsPQSandyGJQfam4hpC9EYtFQyddUfZEY6pO2wEpb6GcsIGRpHctggidlDoMUtuR42z0i2jlJLPdoZD5+wZIg/1G/O7thD5WV6DTSe2Has+AgbHZoMGCEvqYidORgMFCFjnpAblbNODQAdSqJavnVm5HFFUd9RCQs3GMnT7UisYM4RRD2AhhIyaDazQ0cRtiY31OT1Cn1cgQ9blCwJRaTtfXB9okqy0HQ6nZLGAqOMpB7RhFfi3K9ngJYzrZnIK5lMFg6IhC7b4R+kYWKLJQ0sifhYCr1K+v5IcPqCyMjLDApAsOUXpJaq8/5FRjYVAlCyhUR0mKMZ738x2RPdFKbtHPIpifceW4nJQ15FDQyJ4WyFgdZ4RftW2SHfEkr9mOqMlbDBpyi0XiMExzHV8ta+zcvMCp5TS0a5wzXTj6/sNP+oV5hUOOcdw1TDPVCY4hudqX34Kqt4u9oJBrBmH4tRRlwYRaswRezWIeygVhpmDpEbGyRv40dJYwm8N8CgkF00ikVIWxdRgWDDWXsqhlW4XMAmLpRAbV55KGEMwbBNNePxt0hw9UcjpbFjCHxdKJyIk8YJB2O1p2YrPQX3MS4wv0NCj9DOJdlWSZRzx7blNKDrEoPMKAZyZcI0Ut2fdnAYxR349hvv/6Wv4pUZufLUnrIpXfUR5pBYlECWkuDGnn23Okvv5lC53b2hNPrhYcoiH7HeBKTrCkp42GQ0eYf1loetMrcO66qJZsFbjulVpMLYjWT+Kxs3dEbZhzH09twLjZgyzb4oUT82VR23EOHnpEvJ+7S/VKEKVli8YCrgerTVNvO6KyaBE4se6WCpUMsBohj4GTUbZ47fZRGtt0OwXtwjFUP0hESSVeFbuI9O0s4ufcP5qXVcdjsG2QTkwpbHwfSg6EFgtE9R/asbcQ4yTIaLKt6hYxTcsYG1jWOaKERphPILAoxUDY2OxYRyZghoCKSHainMY67pqFLg7CxrAylzMDQu18R0nNrm9lq7KwiNkIqSCVKyPQbAREyYzyGj01i5UpRWKO1TPkaTGsg6QoM72vY8rPqoeMWxZh+xUHzOdQwJG4HlGq9eD/DActU8orZUdiPsHzDhl6OEBDYB6k0t8c5bcImF+d/edPYxWNkNqM14JhuYrAQXlc3+QyMvV5I3vR/ihyXGmxsRhhPb5iM5XgOelUfxc5WwUMG+V3NqeU+/MlUsuJHA3ADKyYbqVS7m67RZ+qW9V5V6XRi8vynC7YZAD2V8TsPsotyW6NVesW/Sx+9E9PM/ViIUztTJf9PzXKx1XVpnn80jGqWaf/P/HRMyhQkx4YVCqgC350l/x5I+SEbx6LQUuBovsZ6es03heOCO01v5WHubl2Rybio8wpO1fzjuXGBRZVNlBbpqPELjRE58hrYTdK7v833lTgUoqewcFgddzNIybyNP8f8qdeUXaiOf1oxhEijZp47q485+aUocCrUQuR/tyW/qFrRvFYNTAqxf9ylXwkqFOp1VAapff0H/cFVjNAaQUCbOj8EPa9ovxu+B5veZWC3R8sEO53W5xPVn0ujsjq6Na8XYpU3ThqpLr5x27x/b+kbnM2unvxNv52nfkC0GSqFH7ou61RUrKoYUaS6bm7VqVuYP1b/Oi25HMHrexjWhgvPm3CVO6JPbgOsr7NXbKjjGR5zS2Hav71P2oJoMuQlsYyRaR6ALqs2rZp2nYoO3E+1oi5RjHb+QRHwyXpPTOYqn601mNFLd5MGdNCSYX9mZ1U3TBJ8QvEsbZYD+PslU3XZSwapNvz52+gga2RWBnX2o25EFzBOBmWHg9w9CGgpMpmG/u8JKNrp2N1ekWLP10mae2mWetG9c+gkQ77/Y4HQ7wiUDMcDRDZbbccqoNJW8PwcpnLKsP3u0ZunNHxzxPnp4FDqHYqdtTrlcm6Z9Z6zcSPWbKrGEAaDUBoOWh/6+IfkhW16g9zixdT9tE7it6l5bSOxU4LA4UOv+IsijLDqXqMqC3hUvbSdcUktWFcycgMgknhb9uthJrMX2VPLQ5VLmaZQctDktwmDIga4F90Lo7bDDQ7CWVfLa/9VizFYoRssHAigrCiYVBUcPyzyfLpmbcF2Gs4aji85gxTYtfSHgOOdLyGKCvDkKEAvVGI7s41MAGvvJ2G44azZMFYSc3huOutryTbEklOK3NP8HdEEbK4UadTtCVePP4e/1mfI+s1cdEKUEitJgfZvcWgFkIZ4ffjN59knxjgZ8dioZHu+lqCKHLKNqBGsrePjoqmDmAUzxVERSnOnmS1iQ64sg/mowBZWm+ggD7/4hFHgFlpdLVRaABbDX+szHocoTMKsHPRlkCK+E++FmU1JxsfdVQe4nTQy4ziSBOZnVqFeifU8ij7++jkBQJEinwvyW1SmZG64xmyqtpk9STF/qwpmldWKESGcA4i98s8jhJppj9N6u2pdbLZF0HpcMUku03jyJkniEea2/G3xqKkEjqObppmSrvuhEXfqnA0ktvTp2ReduB3aecn7OMAUGtlLUepEB/TvzQOg1B5XnOOpOovE+lKouXgmlNYhuRxGAuqHAKFMHXTU2vEOjS2DqgDZDkEKY+Rcfgz9pjG27KfUkuPGqGeUJEL4OAYnTxSRuhtUVyJsEDNje6kqns7aoeAOshKeZRM6TlFmH6ZEZgcbte/E7xYCAfn7ISOAiljIRTCXDK/TCk5zHiiLe6K2CagDmMleMGyMgeRQ8EIa5FZ0Zciq6uzoPsI4xTWMpBhFnGX2vx5YY6b05+SZ2ebLF7oPgJZK4mUrVwSx9x+CObMGYE985SboC2EQP6coZKR7V0hlXfCdGS0rNR4FNrsDGVrKIxsdhVTIIUByeZeyePUt0Jyw5nXlpB1pbwqIz/aU7aG7c2b/WMQslmLmnNmI7lbarj1IHZUf1ZT5NOm67Va6s3GZu2pF97AgyQ2AAz25zRVyFLLSx0Gwfx9s1Gvgy31tubHgOyBge2pOh0GDYVwzb7H7Dwb7YXjJKja8m+YrV6yDrp3kbIL9Klpl5rwjMadVA2b7chic0I9XALabkMRvPEqt+tVx2xMjvuGRZL+lws+IVMtxQdgIWulbsyHe52i93j5SNOPPJfdJxyK2+pFY6Glc3flK5Gu/rkgGLJ1oX0kC4c3dbCvQOhCzbjowKFjt6oOKC/cbk2VURcU7+Wdp4Kz5/LSxF5VawwK5z94WPIejmwwwpksd06kNd9lN0JW/W5mD4+BpokUINSu25BGM+jZkJyYpdLiw7CHO0vHg4uUzAKiKUOynp7N72R2Psoe1m+Kg4uE+qFWx1Fy833Y7xWyepSYPaznhCY1vp/hARiyNVlEYOd9njGCZCKv9Rv28FRqAHPKMoonNkerolWj02MPWKdjYmsscNqIFlNjOx4+p0UGpoEBsIf1lwyn2ApyIISAvJoXL4nCZlv8hZ8ZrmUofYSZENaS05kTr/HiL/0Mno7kZQbyMEyoeQX95vnDZ6ElxqU2nD2CAjTjdWITk3xuxc9Kihhil+b3l5XxE0eW6bY8/+d6ThrkaGIax9oeKyPjJ3CXVV07+MMjoMc0bnGURvoLcsyfkfETE5LVExF+dpdG6brvB5dFLdlhMMiHG9ks0LM9XGzUxGriSMEKMBjmW6M8RKq+hIwGGPL2mQ0eIufIhputycjcVoD/cz0rNJFWXR94FtZWszF5389ktTINP28QKZk9DMfZfAgG8mwYkTXyvuzt9Xp37Tyuew/kGnmYC2QzBVlrCAGwIy42+kxkPXUQqwaHP8vuaARhJt9lOhLrYuQgZyUGGgx6Ct/Y7hj9IHnnbYswy8oGicTc/BGwoC3qLVCyg6nZzAg/cjTQ3sk/e6RaaL7L8cumfocRgLxTKz4UltmYmnLff/ZIEujZkC6b/e+L5yl4AAUTDpJaTkdaHb8v/SiWw8HbFiNRbCqZUb3wXCIPQi5210bjnQo5DA6s9yrZGevNo3PcablaSotsmT6KH9zY7AsNOrTIQJSVjue/qol8Y2shStJ6H8JVnPy3JGksyVgv+qufV/XbWnSOxuK7Hm18lPeGMs9n1TLdl8Gw374d82gCi+a0L0P+LaODydxSKAc8jHqhPHiMr73NM7qDrOrcyc/hRbAuHuhzpWfu3zwnQmQ130Z+9rZOacsoI/x6HSj3BNgZyWq1Kn62x0qEEmABDJled1ik547qoq/MuTCSgWsaVW2dRPe1LH9417Zo2wH5mwurKVDai8xx14R/8MNfyZXEvGzf/DdElpwjsrdBC0jNZjCbRG6RrqghZc0eHPSMRlFcJDJ/26Mzr2B4c1VxJbsVf2/sLNcMJkQ0p+AjadNTZQ2y1iiMvxn6KprrJvJSguHPi4jF34T/puQRENwQkFa2KouUifwW+LA+E1eYzN+26kgvDHEbEwbAaWDepcrrEosB8jcXdubKhLGFKF7WIZM1VX42xxI72e4IAIZWQ6x3mQkOMC8wzL50XXZdppqL/DzHCbVtgmnTdVNOiSvG8LMSAycQb1FIGGLJe050w0CkCiyJNeH5WbSOyMacPTq0HRsUrkq3xHU++FlQhkiXvQQsE0FGcVWWKDsrBP8w8TGRa/MBwnzKFX9yLp8Aqoig5h0w6FrifkBLxJkXmexjHZa4hOBh7xdBTui6QCxTNWV+4FAQqZm2xbrbsW91DMSDCrFjxB9uRbB1kOvQrjW3hYFemV0nLpDC3m92eE5Gvs8vwJd0Vo1jjFyHYwd14E8TMsX+PhA07KrdMLiru1knmchts/MNCyYIiyAiDFzq7v0q5OD8kan04XDc1Zs2phN5dRhyXV28yl4seg73PAkyYtGIPMipz45lK/WEfAMs5YhLI7dvV6xPVxnaI/fzhioRW0fCbbk+U5M9gpYgGEq/lDrQV2ipsqXPB/l92SkjromMqP/d9BRiTLb4/kerYe0k7AjPMLe9quvwNNAB5HtJE0dc8FgI8Gr0JlkDEeJLA9EXSsSocI1GLro20oXCobB7KTZbJmYqXURWZ5Sjg51IUgWEFsmmq9Quq1Wr0SAjSbcvqI69wZzifk8nogpfi45jP7QLaNMNeUqdZi2r/jSRpYdqMejs6NyPOuEpq36ykgVvkiF7opw+lvXMxeNKBzHCT0TYuWu9hSVMeuClWqTFgXDcFoG9xj+/kitJnbeNEJwYFh7ctXoZYxciRfP86Iknpsgip5tlRVfQNBOJotkaq2UyZNxpsfAOev2HMUOponnPMK144pzP4AkeDjprORoGq4VQs+dgXnt1KyqyO/a2rKn5DFvqUxDhio1PJitrENz23HLMY/yc1JhxDmDmetlh1sKd1Oh+NI7EBX/Bm7jEdhXOQkCfI/yc1NiZ8ObVXSixXup7BCc1uvuRjNmX1LRdk8Yxf4l4lU65Tcpaw3HohjetOwX9SvSt0tlxDih4HymraoE06mKLAxCSiDgH3CNAJY3qaZ6Ihkh5ZRV7voVRTc1mi6A2rBtm2XuETS3IgTBqNHgF9JI1OdxZB53cjzCpqz4GNS53XQVzkTXZ3znZWZqb25fFBS4bCf6CLbPsPLIm9caRUMgyb8BoLC3qokUUqrzayJwk3Ygb5iepPdS6gmyby7ZsKanVcfmI8kIvxpDzZXh/vUuRJR2VZHbIb9dGq1336y61dScqYa1rOLp5iER/4ZJYLU+Iv8qN82sQa/pJwhYr9xzUXT6luPcbYyfImP9vktbFjQGXMRo3u9h1wiyqfhYXKe66K4VPGTRN8m9FzXP7YKrYqpeNuGb+tmrdMn/iqu5M/fyn90NrqljhU5TXxi3yyLNs5tq+ckRlqdhisj9MsL2VcM9K5hfwb8/VjVgXZeLoSAAFrxiYZLozx8LhOa/aqKWV1UKo41HsYF4UEV+me23YTlbz/afM9PGjX3nloCZza0EOXjChvcv13yISxMtxvXqwku0aIiCuHgv3ZMX5jrIzRlqjxMBeQTeW1XwZ/dnd+qsGbK95KilRXCFOg1JFG5HVAeTezwHtH/N+A6oJqktfyz9Psbv8zSuJDhm04NY9F/zWZ7ny6HsKY4Xu/giRoid7RWNd1uR49+xiPBWiku2MHLVqVPfbkmxcXibF68afyK8Z+tT3HnueJpWaz9SKLRdrv+Hgenk6J03sMUxnjY7pphk6FX64KpkZS3px5W3HlBaOpE2tx1PQ5g3t+kKvLuxlVVcOH/b3/r9jsoUzobcuGjO0VBpB9gojJ3HPgx7szO2Sx1zDRJWa7lXnpdmsvdL1kjWafOhuITa6/JjHXIOrxAIYUVWINGHglfZ0pIexNRqjbvnoSvAes3a653P9C6ffZcBBYXRPlvr5yrw0MWupOzd7niSnRbSRQfSKuxNM1aWTyM5c7xc1+vPYLzCaGDt9m1e94Y9MXRzbL1Cx1Rhc1NhTQ+VIIBJFDyReebghLx8wC6Vltb+Pt2SNPLXYFHmqzdqcJ5V9KeWGyE+vys+6EndqsO941NjgZ7FgIBYw1W9mPGf/GJddlBx33AgXGB2HaF98RHvCvjH+XC9JzvU+6tTWh5NjJ7yDmxDsUXh+57dnYuKYlcblOqJOneYvRfoX07BIt8G+EqrfLHDOU1+6x1lHqUwNPCdPjrFrxpOBvi3xq1Fs9uDAz79f1TxzZMQRphxEXyg9XiDgOKd0K7Qm2Mk4ZKvbeDfSBxvrtM8YYl7g49FjDH/XkHclQyTU40SdWb1oLobHPMb/dxt1wCR9G8RI5f/fczsiIIre/Odil6eoco/w/91BnbpYd6SLlE47PnToS0ZKHUhe7sDy0qal8Rhzx+rYUszPX1QWPWJb/ZUlT3r70khRzcUjTkJL/LHOZ+Yx5mZ1aq19esRup/LAxcc9fWwHd9K5dtFCTrcSqXrk1lgjuynM9CGP2Hw2O5wzSfMcKGYycaJLY70a4XP9jdWp1HLylQ2iz0GgdUs6dPpz4w6bXfmvX5o1Nr4nZZu4Wqa+lyis+cQ+8iu3pZEjrVau+dN11V0eZ/kwsMptfNcgYYu2Ig841By5r3Yfx/Z/SeN6OY3aMvX4xNjExa0J0tOnqYZCneeatlU85RG/a2vP7hNrnvX03By0RZLsSlTbT7P1HtNDSPBlRvoaFn10DKKl5TUt2aNK0lvG1HGUpavuJAekUvPZhG6v2HyWBaVb1G4wPm/eoCy9VmrpAeKoB72nu0300qNm5ia1i4iQP3t2Kr3jkJzKcnI4WPSMdXGjugwWN4oHoX4SX04YqR8ky0Y/LQAWN6s3IOgncUBpo8sJ623U4xtbtRvW/2DkuD91GOS+I2NShuWkZrOLDfNMecajNuGW9Q6k0AdzXents4fJbFvw/Z5pvkDs/ty2tgPzztymBv/GML4xzyLe398R4R9w6zobzDGQ1JjqDSWr44+UZHR8Yy2zfrzbV4tsaG4uu33pweLwZ72vFSWV6Kte53ET6yFbjN8GL0Ace3NV79WERWxkMm5kQ8omshZqsxchI2eSfeHZvVN4WUA3NzO6ZBfgaSY01Zl7C8oZnqR1Gb6QqVe9wA3te7IpKC/HO7R90zR9W1VDefbPJqacmAvOF3BTu71MlJUGQ0bkuGvzCbKkvKx9A25tVwq5mTLB4fWtTLbHi5FBLVOByA2ue+IR+wdyTWo1+frHuyOLKMDEbW4tIffQQk73O2F4D0/KkOPq4lb3q0ikptzT5QjH2pq/n1q0vz7y6GHbQt8NbzgeItGw07BTcYTzAfbdHbnEFiGdbnsLSL+/AvSNLLWcMvKkMW9cfunIJm77v9DNbxOR7rbv/R4HF7RG9qpq1iVq88XIqMX2A8rroK9EgWaXPdEJWy+RSR0G2x1l3qBD/PFKkVe9Dl7+lgmz4eti/XTNo004hoWRjnoYmC6EUJj6mhPXt3DiGu+51w+XF42ZnsguAFPZhNdIy1tDlFhuUmqmcar+lBpqXDrfi2Xf257XVFfTZpOL7Tc+r7EOrkkLcS/0uqsnFzp8YbH9XuB1GOit+f/Cr+dPp/L67DzXz4jTu7V18ZrtomvZaxa9rjbOF3gt9w18v8lMx5mRG97rvLcf9E6bZmEKB1rLtaEExJsCzXimi96vASc80F5wOMs6vGnR4xHA8jmtHROe+W0xxp9/6gdD9uo+oY1MBavjXmsM3qRpL3vZy+STwiQH","data:image/webp;base64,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"],"lilypad":["data:image/webp;base64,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","data:image/webp;base64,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"],"raspberry":["data:image/webp;base64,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","data:image/webp;base64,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"],"starfish":["data:image/webp;base64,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","data:image/webp;base64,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"],"watermelon":["data:image/webp;base64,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","data:image/webp;base64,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"],"watermelon_slice":["data:image/webp;base64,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","data:image/webp;base64,UklGRnAXAABXRUJQVlA4TGMXAAAvK8FKEO8HK5Jt18rMWueRQQOSEIk+vnI4Z9uAHdtu3OY+AtQy4x5cj4tOR/nfBDzAbSTJkRTZR+Tz38zTnsw07Ei2VVWNuzuJeATES0j8OU+uS4CSRXK445EcI3uYyTnMeKTnQ66RY7iTPdxxJ3vkHut+Isk1ksOMETMeyR5GjBAkBgsJgREjBBKEgAlooqEZLxsnGTQ60bKSJkanjUM6rbRJk06bdNppkaaVDAxx0rTSYj1ZT1qsSitp2umTVaTTopUYOzUaGomAGFDYCBgB4qBxcIjpk6vP28Xj5hn39ZQhJpOYTvhFmCErAkJQERQSkYF/2AQMUG1wAwGjCRsNGqADvUUCAhDApiAB4SBHKqANNRkRiEAsGkgbNgARowoCkIMEJOAPRFADCWADETPCgwxpMyZQJGLRnylHp4Waz1QHY9i22CEF6A4luHPYOlgz2zr0HU7fFDttRWeYVPUf+jn+v/+pRuRytV3/vvf7/N789fUtPu7jM46/XCfYwQm21qlrn9msnfzF9b2Pn1y/eb1f13+sM5zFifUfa2t9XtcAYlg4k+uAYsSI0ZrFEbPgn5pbHjBGWLBwxcjb+vHy9fH088Rg0EhSmN0//6qB52kNRMQE8H+/4idUP2CivgmoCfoEFEheuU/0TdWOp9bO5IV1ThQnAbtJZFjpJjrj5ZjbOofhjmvQCY91TJI7B8PkRxzJBNtqJ3phTSaR8RbXrnWdXMQaTdSWNZqEvg3aCX077aS043ASpWmmpa9D3jGiXCsHdypAdQFcl73KoAD2eXsCHN78npptW2sbaUo1pIYZMLPrmQNyWTGGE0PsMMuOKtCxbKXhN/dAeoUacj/pvfepaa2I/sOCZLdt8+A3lpucHhDEA8sn7Wrb20ZOMxt+Lp1DB25DMqaBzRRAMIE3aMI1uJTNaXKGKNPZvs0cEfgJAb90GdF/WLRtRW3O4dXXiHTKxCNJ219Itu22bahmSe6996pk/0vC0QoE0tLQERAfkJxH9B8SG0mKpMhaalo4LBh4e9K2zWmzbduGAyenrkvRQcFRloNyDkbLooIiVCF0x16e0T2kuyUKI5Lcdu9MxcFl0Y7oPyzaVuo4N1IJIukzBXQy+nv7v3jzg6SEl7v1PFGuNh4mHqw7KW2xUFlLMghcetIaO4kFvQIhNp9QcECgnVwkE+K2mjywSCZ2kVCO4QeTxtnor2znGWyPjG0xQWCfIrDDZMGkdHhJlJwurS8oMV28OkVoB9bHFGGo6p0knUUpZbV7pKFDGKRgjEmNc9nirKLHgt3Ad4xWI/SarSmxaTdRNKhaLtm0lh7Z2Z9DKZhFITTKRnKgWo9xWuwIfTbQV3DmUMqdoE+QAlEIF0zIHaDPjQM++t/vxGWr7d9nDuNfPtq7b+CzxZafN3hljH//TXh/IFqSgkt79kQd5P8dUQzvKUlSagyFwOpvmK3Eb8fevdVxSsW1JNqEYdV9h+iwG1lPYmxrL+z2wFbC2wTEH4t3LxspGb+wILrg8UEPFg8PqwSsKLfywu6kADIFq9ED1pLo2Lhj18H4cgl2nPjRSqCDRdF2LOfQlTDeT8ClEDyTBDrQCUo2dug+BoRul+BUXOF9m8EFCR0GVhxinIrxK3thFfR9T1cAuDbb8BtzDLnQVuiDIY0/AWtUXuj8CvWhapbC/wjD+x6N4N2s9FQM9C2aWPLewAS9x7XGv9SWHNDLY3idwhTcsItTCUjXbJkD8LftDh16ghFVuWgwhQ5LJuE8/AOmyi7n/PAdtfq2bkff92Q1GTG6WWNuhWmODXMrs0/Bh1LHTMMT3rMfF73xgpMfJhC1bvKeRbALPnoOngyqsplC2FC3HPUHA978RuWLMCW0lt1yAPYTf2HuDYwUnLuqJTBKg80EjwHwQ1nW+F221CasYHwxhNfWJPzmLbUpw76vZ6UR5laFm6y1ovpPPjG+YRdpNM9bKqi4GIqK3o1fdlzw7bM+0sZYD3v9I7AZVySUmwXtcwDMgoriTbcYnkEr2kjhevwx2JE30bmiz6wS5ggKYFBxUyH655jLfmSTMMcgCzYTHPVXqLTRKNbU0/hpbHtceRUwB8BxhH5vxv3+qvTVKkt4As1VG1UwB8Ca42M3UH8Kd94KHW0Lnplt28T3fWo7AppVrojEYHn+0BvQGq3ZpGN7acYZ7pl7Kj75G6SFwVXOHnmoT8+ZWTgOFMME/A1YmsMnoaxbQ+CzbyjHjuLUeQjCnik4zeHaIqj4dhxmoXjdsPBIbqmB82d9SwQVx/EzCljiveQFxODRAqc5muoKfMxyAMpiwLcGWyhkdb4EDyVltH1Dw6Ci7vGX+FyJe6M9npFXgd6RQH+Bz4PL61FNZ8hfumcsxLngK6v+4ib4hhewbrXgh011YUEfUxOq7GjfBZnR3rIMOfJt/bISEmqAlVN6ogNG9S/p6jXbtnhgYUe5GVh5Xfeg4hFQNREhGb+qV2EJ50nh4NuG6LvBXZCvPraRt0gXJw2FNbFzmZs+o/ndK4pA4PMc9wezS4OFVR2GhJdqJHnKEOZQgQ+u/moX/5pwOxM8ZbhBBT4QogXusFtJ8JQBFpkHidgFx6Jj8miATLogca7W3FNqq7LroO97DoHqrDbA+CqjcTNBdSZUjt0tLxaldd7ew3MAQoVd2tCQoaevwGd4Pn64SgsMVF7ULPyTgQU+AbPv8VA4OdI2qPj3EkKG3SnQU09Xgc+LnyBonArP6Fy51711FfhcQOAGEwMYi9Y0rSCZrVahE7VsoNGcprRNExif1ILmOCZqJldmtr28TwoMr3pq5qHudzEgDqE5jiUt46/7SRThPCEgjpXMAXgNcciuNlDPLtQmqGgg8InjTVHmnM60GyUFPrEYTHXOHIHGia9h9Z4rEw1xzwJ6dh0NBT4Qj979FohD9d5Q/QYRwaoq0AueUq96z5s+JsTyAvoSqoEeDh0u8ImK/AQ6bzzQzaF7k0JcSAMeajeqCXw+JBAZXgcDMdEsY/DVEmLDvzeAJ75iQcUHKcRHnQI7DvUqn/X0ExMfLG8B0dWr0FHSQXw4oYzNcKCWwOcSojSeEzNMayXw+dDFSTSkhuHrUCeBz3uIVL9LDTu9z6X7vlkmBG1ux/3+cLrcn1hpBGsdz0Q1OKBDl3gHcdZNE1IJHSTdyfp0t2RNbAhfeKSMSVARZup/hflka9ACd7JiqIC+74Xxns/Ud4q6B/0S55qHkhIWuGQM4lh9rZkWb65D0dMmqLj4Y7WBY27p97aU7mQXPFR0LE12ML5xs3cDm+voa8bilBXDu4/FYoswfA8bEu+D70jP4H0iinTqmuwSs4xBqPVqkMZhwJLP7pV481fNtEhEqIrAZ6NFRcC3Pm8X01G/1+32hrONlQ1enJyMMygQ9YqgwCeA6g+UH2/BvOv6bT7jbSCtsijBgSqnDUSvwxYaMHGmSMd2uiKAw0LPnIRsDS101AEBRCsza7CLBxUJYB9kDvrgEIW3DA0ISx02k+Jai6BiDyTg5BZapqCDpkskQAavG0IHpkAEb/uVJvC/BAU+PVCBI60VgTeL8Xl/lw5KSBFU8eo9dHC5fkUNuGD89U9DCKyuqJFIsQoeX1ESottAphB+9sXXQIr+LTGF8Dfc72khfKaGMcZz4QKfFGjB6xqmED2i+EugRqevGY6o4kvurX2xJAdvDEybZSXHX//6CciBzQ0zt+6F4Oo9j3ughyI0DG2JwDL4hucEBavKQJyJZfaHIYjD1frk3boO2Ew4oyiEuElOHdtwDgBJxt0tFEL5NiWJvTAyOSSulM3LLzC8S2javrlzYJb/lH1QcQbMLDFAE4ecgWFYlCrwIYrweodg2GKOGbRj21BF8GKdcjZ2BXToPumoin3cpyfcs4WPz0QVTrAkwJ6hPIHP+54u3DMbw+pjeUHFnz4BugjuNeD5kjyReez36bqp0dmeEPyCqZ60eZh9F7vve0yV6i7vrpKbcVr23HsmwuKvv8X+Cpy2j9LwqWt2ktorp2Uez8yqgfFrxJ+LTfDTWTcu5tma6onOqS9xrfWHO0U1fDg4s2+e5uPcDnCBj33VGWPZQTu3E5sZr2fjPlKUwMeNoCKcuO0x4g069h9wdcld/0scR3ZYBxWB3zhq5ZQJYQtqlSYKZwxCwtrcLRubQORY8itc4OMK+IzYDYQXxqHs7fkS+iz0Gsug4ikuMnfHtiF716EJ0d0WukSTthyBDwQlbhR79+DO1chGJzctYA4dSceE1cyG7UzNyxF/vbLEwPd4LzPEPJoxyC6oiFvWxsYRmqbX1JIi8OEY/YEb9zzBHtzY693YNGxN5zIEPm8/45mwhP2A2ujpRH99aTrCe0GIwOdXph0gpZnH1G9wwiN1X+irhu31hhDfl3FY/z4k9usAXyoTbKpFX+NGeYMOFebci4LPwqULflVjDX1I5yw3gU8KzAFg3gOJzXE+Hu7AhasB5cbrvGfbGIIO3TcC0iUQK3Rh5dKrdlLxegMW+BBp3LbRKcXrVVjgQyQsvwC/o22NFdbQeZhRGWLUJCrUAW6LEPhQSW5KoQuaTfMvdLTfk8nhTgavyqTECBf4SDpUIrhDg4fPGDvA4QncsU0m4Q3GPCufM54jVIlJoSM0lbcFTOGAIGDSmhaYO3TvfvJe27nkanArPS3KubJ18MIRd3hP1eJxavmzivYHmejDa/y39zUEP8vDBxhBLVeYJ1dejR94dO4qNXlK0N5/5NBLBH67qBC9eXNl7I96iEVCNcegFVndeWiuNMLghWdlWGcMZuejAJIUQwlIKUneeLhN5z3iryou1HlV3zAHAO4kcaEloNmzHXo35/cpgS/tb8yEhjkA15qmLYwEa0LPt6faHx4pPo36+jn4hmxcLKWR5c5bghU9rZKTb3uBuJyTFFYzxljg89xYzqIhYaBFrmgyaOnXYCHfIwp4axoO56lajIuKL8hlKx2YnGzPeMXx6lWD7+Jjna/AJ+vGW1wyO2+/FCILxTQh2/gVWpyacJnL16F7avkbeMCElL6Mv4AUtfVosOO1zRQW9ddiq3Fd2B4DYGZM5n5ZiNDklKn2Z5BTfdURP7HBMdFk21zg8xtTkrtQhnFK6fmD6w82GL6m9ZYEgU+5CJjvTyMUCToyVc13bwZ5LzSFpcvOsRD4GM+sqHj2mRI2sXMrgpj+F3j2Jg9SXXKzsO/xnPG0C9JeVDwxjxda7LfWgP65Pkq5Lo62CG7F4RpU3LfXB2HNFPvJHesF6G+L4CQD0vHRxPDlrKd8pnzkeCA4DmnbqpDTjf4I+PFACK+Qhvh9GLZA3UgEPrpD3apKkIZ+XW8iGJUXWhqbYGjLqN6DASle+5EM7cCD8BDRVP/atzYp9FlgKvA5Nc7zi2pzko2CwaTNS0JDQXhKoIS0FIo3PKdqcQBOH+1BG+l80LXVnaKE+25WNI09HazHzsgEPvfIzgZN2PqrPfYA73JuoRRklbh59kVkw2Q/hipIjhacbzOPVHzwoW1iK0n2oBHaopE3HZ3AB26L5S/a2dp15kGgn8U9O5W965Q1HEkH3A/H7v22LfOVFILsgOUw2R9fA60KH3d2kp0vhHfMIZqH2gGxRI0dQWlYrHCcf0SWArW5f6Fu1DSUCpN4cf4l1gHy2ZJa4sKCoHRkHJ90YqiNsLTYJSH32vbhOZHTisNKU3uN0pEx7Fh7a6gNrzAmCkqyoZHgavtL6MI4aEUKK8PdJp0939UZjuTxLKH2Ax3PB7aagGqtQ/tHWfZAgQ+1e48XYwslaMVtd2I+AyrwITbCytTEfCWJi3l+x49PqQ12PjdQggP3P3We8BvRePElsWM4Xn1OcRKZCu7/UwyL4NpHsxXMv53rKC1aZTj27H9a70KW0vF5ZSeiz4m4da6NMf7rH7vOnu2zEp77JJPUKBfym9dG9Q+E7EHRdzLSnbvsbxNtOxQkXcV8Rnit4N/K9CILi8A+qmP6TZr4qswk+nPQo4J9x9peNkUv8yjM3S0oTsTz3DCILw3WCo5UoraLsZRpnHjMtWXMo5D/J/QzwwVwI3NU/cgy855fHWhGotYCZDX+UuYQ7RL5TvCyihECdjfXdJQE2Dw/iB0vTIkwNjvnUTZdzI0r7ZWFE5EokVzexo7s02/I3G7o+PaYQUXw364nZlJOIWOFQREf5A0RKpbcl1wnY7j9e+5laWmbRCR1qHF7/SRyFAhpxuRWCjPFZODfTOyNghBka+Msax89PVhog2zIkLvngSdkhjQsP63JNy4Rj449LgNmR3XRrMV9RsRaguM7V3NK1ZSJ7fTIGy4ZSkyU4bXvnTwjuEe/MVJ2SlK+QWbFK84FlaVk2GTZrfr+qefHgovewjAScpLXyFi4uWVjz9HwBk6V6MuXisveTnjY0T9vLXSKUUIpNiOH/SBgLXYIhKk6fyh73qlK40JzTAlWUbo2UgH7UcB0y/GJgcfNchwIJ3d/fAu8fHO6NZJKmJTonLb4jS4HPws7DLXGrfK78+XERrKPpfsZpniDkkptk3Tm41acf4l+dkoKdNMsa9L5ZoadThoxiMrt+VrXUXJpiY8VhnOPhm3oBRsm2qxfkWL/JATOR1jvzk2doMQHlxpt/pJzbXMTfzhRJL+WR42CH7nCJx+Z9YLc3XClWJsNQNpqNHWP7fDZ6JuVHN8UTTe201YjF4qf1y9m7ChW29MNIdoeQ/vee4a7eeKwoV6LnNABY2It+s3S2+ET3jKFL47vfcnfDV7X5HtuekJ8ZkbuF7z1MGWXtZz1G3npGIriJ7oLvAnxu1C6flltia6rCKJR/vFp4jYvYyNNuKlSTGqKSTQ6b99W4jAW9p9kSsS3I3/fnVKNop/0AV6vTN7ejkpk8iI+LVEx3hJz1W3e7F3X2zt/qPvmsfAY5C/vh3NEdypMwqScFOkN0XvbUw9t4tCabpHFpHt7mROCgLHUVQVRYIx5sZQvPXRGK6oRHStAjhd6iqWR8C3bUYVg09UNVZtPX26vcmJ09ELHT+s/syOyiH34b/lGqz2RNbrj/x7DRrMF77PIVc7sgA8FNWPDiCKbyvNe77ZWOXw9Bscg9JjLGO+OcBckR2KCx/zIj4I9y11WHjr9hbze6jr+yS/54y5CaTFTggtrZGbSQ0MqRtigO9Nerqb9zu3d+YUrBZEfhe/RMY7CIPDDQxCwWHgX44PEqhc3j63ReC5TbWfov9CF9lJ6Eo2RpCmbZcjIqnIt8XMoNbaUbhU8W4xG3V6rdd28umlcX1xXr2o313cPzc7LYDheLOStutOpgTFWUToHLxs9yZSwldZ7TTK0gjN/4g3WDUK2po133z7ar/aKvFqvFlIteatQSmyDEGQqSPm5LQU7vNXTdAJtduWotX04rz8tDekbExNMNaJhrGAF8HcOdnknUXxyWzfkvRm+7T0sPmVuLfh4qufLezOjxvw8KoQs3be5mqywvt8kc2uGjxRPf8cp+PU0yTbOUAQmuIyn/ya6yftH7KO7FMFfObbag4VaW4N1aH3nJVFKiVB37UlZaC9WtFg+zfd5isbqPM+D2yVy2bbai44iK0scVCkyKwO6iZkP40qlPXmyp8xqb8sUnTXD1CuAs/HN+Rh/ioarhN+tFyK8o1WqkXw239sEs9lwU1trr9Z1WiP8pEJRW1vlnHOPd2UkH65n27bVfq229FrFnktxmNIiz/O1n9ZsNkecx3nOB+umrmu9Acu67ZTBTo3itFa3qh2uRmt58xOpqqosHGuv/nl05KhzXMuQDpapjbXc8UAF4KxqunkrTdlIPXq8utrOQlEsXJ1Xmj/anxX6fLVtrSHs30hT+22D2a3nxWDODptK4q9VCvyRe/Th7GHDVSfFF9lya3JrHVtrsDxtvr57a61N82lmWGHqsOPbbqvHthZPmbScvIEtd+Zr1D2YjhFHi73AvttpF4bBdedwitJR/pMdD8PQu7W5DW7Prx+tt3hk8OM7HAajSRDcJgrzwnAQjgJ/cj4KJkEQ+I927t3+h8JuAQA="],"kelp":["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAAEsCAYAAAB5fY51AABJlElEQVR42u19CZRc1XVtg8AauoUQQmhCQkxmEFiMBgyYgAMyIAYBUkuouyQQaOzXNXSpp+quIjJRMNHH+rLAGAghmNlMYZCZIvVP1iJe+Y5/vpcXi89iYYyxHYhHnMRO4vj9u++7t/t1qaq76g5vqnPXOkvq7urqevfdu9855+6zT1MTDRo0aNCgQYMGDRo0aNCgQYMGDRo0aNCgQYMGDRo0aNCgQYMGDRo0aNCgQYMGDRo0aNCgQYMGDRo0aNCgQYMGDRo0aNCgQYMGDRo0aNCgQSPxozg0jdksZscyW8RsMbMzmZ0tDP8/ldkJzI5iNoPZwTRxNGjQsAVKE5jNZ3YOs2XMNjC7h9n3mLmK9m1mO5jdyuwaZucJ0JtKE06DBo16AGo6s6uY3cnsTQ1QUrV/YrabWSv3ymjQoEGjDKQQqm1m9v0QAGo8+4DZY8w28fCSBg0aDQtUHczeiiBIjWW/YvY0szTPkdGgQSPxQNXN7P2YAVU1+3dfCDmPbi4NGskBKiS2X0sIUFWz95jl+UEBDRo0YgtWu5j9PuFgVW7vC29yJi0AGjTiAVSfZfaPDQZUlextZp3EA6NBI7pglSGgqmj3MTuJFggNGtEAqkOZPU7ANK79jNk2Zs20aGjQCAesrmD2QwKjuu0hfihBgwaNwMBqPbP/JvDRJqr20mKiQcMuWPUHvbkPLH3LPaj0gjux+E13cvFRt7n4Dbdl8CF36uBfcsP/pxQfcScVn3A/VXzGnVB62T2guDdO/K4dFC7SoGEerLbb27j73INLz7mHDP6FO6f/z91Pb+13T8t2umenN7nnO7e4W1c3u72rpriFlZPdgdZJ7uCKSW5RGP5fYN/rZz/ruXGK29XW7J7beat7ZmaLuziXdo/bOuDO7t/B3vsBDnoHll6NcrhIvC4aNAyA1U7TGxRe0GEDX3NPzndzUAIQwfpWTXa7GfAApAA+ufYWN8ssk2px02umcussM/791FT+GrwWv5Nnv4v3AIjhPQutkznAXbQlxYHs6J4/YX//Hu6VRZIaQYMGDSWw2m06xDuq93YOHAXhFQFgOisAkQ0DoAHIAGKwP960yr2g42b3xHyPe0ThK8wLezIqwPXPzIq0AGnQqB2s7jG5Cef2fdm9eHM7D9/gDQUFUuMZPkv36incC8PnQ0h5TE+Jh6gRCCH/U3i402hB0qBRHax2mdp0SJZf4NzsLtm4IlJAVckQWsILg+fnhZBr3EVdW3n4CO8wZPB6hNnxtDhp0BgNVjtMbTKEf0tvXcbDMCfCQDVWCAnvC/m1SzeuZOCV5+B1QPGNMIHrQ3FiO5kWa7I2Hsnh1j9n200l1ZHchlcFryWOYOU3R3hf8LwQ0sLzwmkmaBUhe10PMjufFm48N9s8oVm0W8jglsvhkpbR2PPXa2ITfar0NE+qg4rgrI03UFUNHZnh+uB1IeeF/NzBpefDBK4/iHV+Di3k6G+0vNAoql3LiEb5HHaY2Dggc16+4YbYhoAqwIVTTnDBLmPgdUpXF+d8RSRRf36DreHjo03CLQ7NZvac4k19jv8+Dcxjm4mNgtwOwCrX3pxYz2qskJGfNrKQEXMAqgRIsAeW9oQNXn9IbIThtXhLCznrf/Zd83fFodFyZnOi8mGvY/aR5s38iL9PY4PV1cx+o7sxwGHCRs2yTeusaSywqgRe8LqQ6/ojRpMA235i8amoqaWeGuM1u0OUNdV6ze8yy4XtWX1k6AZ+1LCeVnHocGY/1p1DlL5cuf465mGY3fTlZvL1wea6JvNwEYcQEQgXy5ttQLerndnRMVivpzH7e43rfYbZEWF88OcM37jnGhSwtLXXEfZcxWgLJsDKDzRplOL4jJfdSGsvM/Hz8t9JVwCzMPldyOvBC/2cs457pCFTI6rRJXDqeJPopj0tIuv0INHD0sQ1/pTZtUEn2G3crHyDgdWzunM2q/8uvgHTmmGg/N2MqAPMtXl1hHlN47WIoh4Rhvf31yOGBWL4bOB1IVw8qvdL7kGlF6OsKPE9UfGwSnTPPjowIINiq50+AT8NztOq/TSw/ti+ccDqQd35Orywa5hjpV0aw4CkqwykugxZvsp7Asikh+a/BifgJH0fy3Ndsnm1e8LWPlYR8HicNL0kkG1gtozZxczOFiAzX3T3bmY2cZTGfXFoAv/a+/5UZrNEp6XTmV3KbA2zB4RSq83P/0wQG22e5YuY1wBgdaf+aeDXOHtdt8wGQNFlGKBUwMwPYP5rCtL7AiEVeS7I6hw68PUkihZ+m9mbEftMOdubrdXyBaxPOFhpE0PB7EaCHZvb0chTZYUETFhgNS6AMWqGlLQJKnSUea4r11/vXtixlpNRIUhICq3W7F3bG2635QuA9O8pCQWr9brzA1XPJRtbeT5IB6ykXlVXhM0PXtn20Qn8IMJF/F3QIiB/g+JrKEcQwFixOTY33T8FcAF/l0CwukFXhx2JYeRautp0Euwt3HOJOlhVAi9/2JgWYaMTYLiIEqDzWAkQhAchCU1AY8yW29p0U+sXi1PWMronQWA1l9m/6BUyv85rA7tXqzPYPc8qfmBVDbzCAC6EqOB04WQW9YtQwohZoj6KtsvWxjtYRTFA40J2JwSw3tC9qXiy97ONogJWcjMnAawqhYwy1xV0kh6fAYqpyHd9zrnFXdi7jTwvNfuuzc337cAbA8QbrF7SnYPFuQwPR3RqA5MGVhWBKySvyw9euE+oYTyue4CfNB5YfLWhwAfy1gcUX1P53WZbG3BHCBPxLC9hiR9YPa177eAG6YFVSywS7MZzXSEBlzxphOwNEvYXblnL1SPAmYtgsw2jNr/3T93pA/dGzsO6JqQJ+TEvEo4PWD2se80L2AIAfUFn8yTZs6o1SZ8JCbhkzkuy6vHg+Wx6o3tMd4nXMyaFLoHWbThJBTBHK4flbcQZqsfx0U7QGZ0j7cYRMwq7OTFUhcUeJ+pCkOCVEYz6sMqB8LfxWXDiKAEMvRtx6jht8H7erDZOQIU+AaB7tK5dwj3J6J0SjmzIt1TKSKCCaWiy3mGWiShYaYfMIIbyZhEaXKtsg3pWNZ8uhsCkr6QikRe5L4SQslvQsd1Fd2bhf/IEfgSabowyKLqifhUNduFVAXjxuTWLyOfY3pR1K2N+qvg0T0YansAXIlXKY6DkBqAOrpUOMZQ8q9rzXFLhIipyOLzhxo1euzMA2flszwAc0LMRqhwIJbGXggKyCaWXuILtkb3b3TOyDgcnfLacKKGClwhPK7pM95HN+WG9H+7zrNQBXYYttV6aHTJY3WGiwSmeWnlFrpW/3IaAqXbw4qeLyHOlIqbjJdqd5XyNZ9H2bIABxgUCyD6Ty/JGHAAzqM0CXMALO7j0HAObPfzEDt7PaHrRPv41vg+eJEJR5KGaiw+zVMRXee4UoR7eHw9P/E1wz7p8+UAY8qtHFHZGvJZwZIM+Ue+Hg5vbnrqYT66lJ8JjoQCXAbCCYREiv6EKVjgVIxAyQUYNP1ysBcjwmdH+rJetGYSUADScTMIK4l+sJ4Ad6iLBFQOf73z2L65VgiA8Jvl6GZ7i9/JlAOVfayDO4gQ7+moNI5t0S/3u5R5WDd/K8zNQyLToyj7G5TViEgbCTs92cu+KwKqxS4BsgFtGii8Kb00qYmR8Aos1r7W1HmUD3ld89LC8jbpY5YPi6LOHXTAKeBewsgbLMbjd5LyhQnA0BuVcKw3hPQIbm7kuL2QMQ7Mrajr5W9l8eLnofbrr/tow8jafqBzXw/XEzUdJgwG3shb7RIRtMwxe+4MmPhvyD3CvdcGK8lYBel6p+HtenQqeFa7/UuZoGOj9eHtsEs1ILEOWVrqiCA/PyHTw4t6Ajmbf4qec6td8hBDS1/4sC3u2KRND+UZJEViFVQaUF6eMWZ/ks5NgAMN1wsEw0GV7T5gnY0epfGgc0SJZKJEbCT60HW8e/KswGl0uruN6rxWxt/bfx8ED12LXYbETgERGr6urilpqEgDMi4auc2cM3K277n/E7LCwuUcf1PvBIYQGz2oUd6jN62YC1m8IhDgZMi6uco0TTLDXTWmxE30h+gAmS4KSAGDINxs62V8aBbKkkuQvCHFwqUefdHkhIo5fNcloJsDrQt5m3Pv/J6beHzwXuNaZlA6LPVywyo/TXGK4U84Y4VS+wZL2w3LPvtxXHMALTgRqHw2s/YhUpnjdOerP3/Ruc/tWTqmY3MONBnAhIR1gbsu6waXmWuw6YJUKB6wqte2SHsRIP8LqIUU6Nfr1ML6RawC/pIWO/NSxfTStIIoABrAyRPTeGbX6ufdVdHPGy+GAxAaVTTS8jDtYHcbACiCs0zgiE6BntV9+pgJvx1RX6PSa0VwhW+3GIgtgo9qdtVScs6DpCwgDwaI3Ig0VwYLfbpWLwekg2LbjhT8yTIxr66UZA1/lC0AHrGQ7riBCmK4KG8j2xqm0OeVnqPYZkw5imfaWUWFktQ7dpukLIDCj1ZmBtf8DZodEEbAmq3odqPauhd2Nm4jcD0oLFEXCQjEw+hEG6uSsOgWLPR9AriXotlq1gFh6VF1dsr2vsVqejc6FTR02k/MNAjMcCQNr/7fMvhhlDai6iZQowAQnq9ZmoM4amd9q5TIcUQeu+VyA73rlZqe2iaGjZYWjzeAeFUJWCR8bjUbh98Y6NRvqwmlAE1kDJTfS1kZdtO5M9eT7ZKWecRK4kOOKWnIeBwZ+6oYyWFnIWw03bmiPL1vbKVP1lN5Xo5xAjhIm1AUr6VllO0yt/964yAL/u4ogGCQsVF1bnFZJETEcv0IrKEyggpwHZHCxAPTByuzmK1/gToJq3Byf9yU9r3zCc15ZTaCShrWKRieG9sAdcWq6oKS2iaNTLquiWTqAU0V4NVA+QLio2WJMSSkUCUtUszu6YGVws8mNm21Pfv2bH7wyKU95NUng5Zd7dgxRF1B8b2gPxKyXaHFopsqFNhe/oV2m4jeU/UDfBxpAYM4H0egSDTURomIx6TQ6tQFWOZ+WeaOpCzg+2kQu5vku/rkZAJu6l9hzJ+Z7zUk6xXIo6L3XQnFQrYGSveIQps3t+7LxkBFgC8qFDAGdiOSs/OGfs6Yx5VAqzW865WlCxSlZbypX5afIGC6De6EptkNB7x02bfA+fqJmY2OlRa4LsjbwgnASogte+F2EsrjxeU2gNe1ZNUr4pzvfCKtyEQ8XvZNcMx4yPH/sA6xZg6q/rzTFfhSHfqZy8fBUcINsV57Dk/PAawUHL2hY11a7uI83AVicS3PgQ94trQkKJsFqJGRoCQSo/Jrj/O+v9mR3t7KQHI0UEJpvXe1J9HaNavzQYpQ/ZMLr8ue6oqQ1nzF0L3nJ22qPywjnwBBYvdGUiFEc2qZevtIaeItxgBdOKs/ztVgCqx694iDsD/InJHGghY3XYjOa3DCmwCrT3mIXoISnikOFQXYyCzoK/jbCbfTXA5DD64QoI1q1g9qBr6Eye0bG4Q8HzHFePDDwHngvGe6kI5DrCpvbZeMkV0o4YY0b7A+6tykxw5NjUZqI85xbuQscxsLFIuEtlsRmGuQdSibxzYVNlkm1GN0kaQ5Wejkr+SS26VVJjxR1nQAmHDDg4YLDDLSBqkcuF3y5g0p/zXvu4T1ArsWROh4G3Td6fwcglm1viUCuKzjg8p/+mQ7lcXKNhwo65BgCq79tStxQ1I+aIYqEk55DSRvyrGzkqhwfTQTsZ9SVwev0wMnWSes+nhfE/Yd3hvQA1oH0aIMGMKcs7LVZbeDv1uMY/Px4wKIszHBrvb1NiRzFoWmqkwL2eldIXlYQG0FXdaH8BNDk55NEXIQP8KTQ3y68LsPPcbFDbDh4d+iP1xMweNmiRozqh2jhgePlq67jXZoN3pPXmhI9ikMPq0wMSJ+Xb1ieSLAqVx/QOQHsNPw0Rgs2hGZY5Jqtx40begHgwAN5MXhfBdFzLx2G16WY68qXHTzYOMXF++Fhg842hvmHLzUlfhSH5qhOEBK0pnlZoYaAKb0W8ia5OOWfS+anLPeKNBo+QmYbyX18bpMHIfWz6b1T0lwtJ37towX7bDwMLYSAsOebGmYUh55SLXNR7SiTtHzVcGLd8EJHx2DkiUAgDLqMyVzt5ussef81QTXxcl5dbc2hgJdf8qXcbHPi4G2CX4Vco+E5fqSpoQZaxytOFk6PdGsMw+b46Ega+2sATSZjPW2x6/gm/1TxmcRIUKOQ/si+P+PUCWxeeF1B8r2cMcxaiiHlEUHPyDo2DkXuaWrIoehl4fgbR7I6i061rk930UrNcq0Q0EINIObzfGcd55glBagq2dTBv+ShEfI58LqyAZFpg1xnoH/gflqSEL+tqWGHhpeFdvZIBivxqoZlfkc2vWPZo+r05ap0wCprmDiIfCBCJkMdUGJjB5Ve4GVYHk2iNdBcl80OzLiXIOROKL1sY946mhp+oJpbcQKhugCaQ72bNy2Od72wSiQ9U+Y0scvzF7pEwxESqCGg8rVOw6kRyJqNBFb716veP5zrAscsLHKqXlL9evfCLWv5iamFOfqI2XUEVh5gHaY6kTgRwo0yVfrib7NUj6i/U03psk0fqEyTQPEeW8WTGHyqRgaqSoXr8DQhzw3OWa4t2qfR8iQX4e3cvjttzcsLPBKiMQq07lOdUOQj+tlTsd6clCPKLMbrEFNLQS5nPRuWJ7FFAoXcjdeQ9nECqTFOGNHYFuVGYPT3BszrqgeoICVusLSm3HYROFUGrGZmH6strjf4jVOpMxyPXb5fk1Bfm6tcWRdj05LFpnNVMr8RQq7qTWZ3MnOYbWJ2K7MN4ussb6ZZHPpOVMEL4TJ4XZDaBik1H5LXJSVgJFDhPtotiRrqJGAaG7Ru0wkNcYSrkwPIt+l1KDFZP5ZeY9arKqycxMOc5uLDtjf4L5jdzuwkoTI7oY77P1kQik9ldpUAuTejxKiHVpSkRgRVCgRvCusCBfcATUgeTSjtsXmt/5vZWQRItS3av9XpRoNwR4WuUC9o2a7IN5mMldrclgmgb1t7InsKH4tEU973owBe0EiD3BCS3AASnLSa5nUhFQCZHpyEIzRF7WQAJN6dBEL1Lc5FOhOOpx/E4VQ5Vrr1fKqGZH+nyYp8oXOEJzJ0uywu8D3Mjgp4jcxntpnZ96OQ60J9K/KoAC9dCRyphAEOFfKMQfUdYPZrZjcSAKktyAfVT3me4R6F6oLxJ+LzbfYbX/qpCqZOAKV0CJ7KFkOHtwLj5IwVVhaHpjPLMHsn9JCx+CoHL0jg4MGJZH0fB7DJ/CHqP8SRp8hYA3iwyK5OAKmFPduCCN399i1mCwl41BfoRGb/T/UGzCjsdpfeukyzxq/Feldl01X5jugKZFiXu9x+xWy75uHKUcwWM7tI5KpWiyQ8EvB9zEpCmdafw5KJe3y/IF6L5P0qZkuYncPsePHzn0WCIlF6mq9FJMfB8TpXKKrCA4PBI4N4HrrTINwLoRTql8wGCHDMgFanzs1AfuEyxXzWKBfdkLeVtwhU0nC92BQTi9+0tcAf5oBT2/07WIRuAJLl/Hi8OPTdgDbi94RI5ANRU5JA4h4Mexj+H+LneZnZAgIas6D1pM5NwVMNuQAd0CrX884rJtN5+3cbgmxrvRMkw62Zyu3/MDt3nHs1g9k1omHutyNIT/hn4pdx+5BZP4GLPQb8j3RuEETn+lZN0fa0nAqSuONZzidva0M5Mi1IoChPslhas7vKvZnHrJX/XLHfJFng9hCnjtCwClpL9U5xXuMnZVyKZq25+kCZOJXJU26+73FvKmVHQoTL3DIwRJ7ueJbgDYSLMxqg3qPNHyt7jdmxBCbBgdZ2nRuGkzKoT25dPcWYpEw1PSPbOkdSBgZeFYQMrXJxikNnM8sTQMXW3uP3j0YooPW/9EDrZX4qY8LTCqssI29fBuaHzK4XpTK/ow0fW/sJnf6FD1gnM/svXZ4MQOtSA6eHgXbSEcqRlmVg3qGNHnv7gFkvgUV0QOsWEzcW3JclisJ/QRtUAgCw8/ruoA0Znv0+4p8vOBIvjXFBak7Z13eauMmoO0R4FUV5XJlUh1cF5UjIQRNohG4/iJgX+p8idJ9DIBEuQJ3AbJ04gn1X3Jx3xdfrxM+fMHHT0UUEoNUdkWYWXD6ES8C0cgKoxaQ6mY7kSrgHEfdyMi6N0IHqtjr0sD4WR7VGOghLuRCTHWhUuipDOfWiLWt4mQYBQ6TtzgpUj0+slkJ5ZUwTCCjCB6rjmL2ueDN/amphoLsIRNFQrBpk+ycAFby8CztuMt06PEG2L5okzP3XMuojt4gI4EONxPljQujwVAKIaIFVitm/aS6c/zAn0LbHPW7rAE9ygx1vE7i6RaNSHAA0kkd1QOk1lpN71p1U+oZ7SPHr7uEDX3Hn9v+pe3TvgHtid949Nd/pnp7b7J6Z3eB+NnML837Xup/rXOOek76Zf30G+/5nuhz3BPbahb2D7tzCdnf64Ffd5uKDrNj4Kfb+rwR5PU+Ps76PrkGIUNY9rgpcpodG3Z7Vv0VxU6HpJiRC4HEVWicbEWeDZA2UFKS8LQT1oJKaXHDay4DpOQ4khw/c5R7TU+BABPDJCc2n4oqJvNGD1JACRw5zLbsZefWYZTr57Gd4DV4L2Rb8bnHFJHew1RPRu8BJcbADAE4f3M1BrMmu6N2zdax5CBFOYzZL2DQCgvgA1utR33SopkeYBl0pJMKxueAZjWpOUUHONiOaUUitIyhSwms7Pdvpzu7/H7Z1uEPynF7lXtOswpe5pwRviF97GSABcHJlXYmMyAj7FGO7BZgNtHqABi/t093d7qGD97B7amXuH6MNnfwEe+xanR82cDenQ5yd3sSF1rAB0ZQAgAST3gJKgPBzAB1Y6YcOfJ15Gy8mDqCmlB7iIdkpLIy7qONGDhTwnJAHzFuQDFYFMoAY7gtX8ty83D15a9ZtKRr3bh+kjZ1cwPo47hsW3hd62E0pfoM3roSBhgCtb4AbpHMT17Ov9KQ7k4V3i/Jp9/NOGye1Sq+zkrcZ1T5+AK7rblnCQ8cpRaPUkR20uZPJs6KTr1h4Ua8zL+qvWHK7yEO8pRuu4vkiAFSOy+a0xK4m0+95wUMGcCGBb/AkkkpjEgZY6wgMoh3qTS3e5x7b08e9qALzoBDi4cAgE2OAGkvjDOH8F7a0uhNLxpo93EwbPTmA9RABQ9TC2z08IY3ENHJRfeL0jXfySRBAjVVhAK8RHuShg3ebmFNQbU6kzZ4MwHqXQCIaOTjwoE7c2uVessU7AcVJXtK8qPrKolrca2+9nPPCDMzx39Jmjz9Yzalfx+oFAhjD4R5ACiEQQiGAVK69MUGqmpTP8nV/zHlcVtjwNGIFWFNVNtmcAkmr6DDLAVLHd/dyT6ogjvfBJSOQGhu0QHY1cA9ISC/moPVP9d70aYNf4+Q/bD4CodrCPX/iXOaksuRJ1VWZgPBwQd9tJu7JCtr48QWs3So3/TRW1oEjaJAVCZQqEVuf4TV1CPcu7ljJc1J9AqTSEfNgxtO8T/stJcz3vVqahJiwDDOsOZBjNe/Pz5kdSZs/noDVqlqbtnTDUnfVTX/EN+UERs5sZIBCnR5O9uBFeRyppTwn1SNKh9IRAyfHR9z0ype8UhqcRJbbeL0ec22jX58VPR/le5sCLx4ess+4goWHeBho3rMXafPHE7Dmqd70acWvuTesu4yHN5dvvJYTGlH5n/g8VPENzjI/bHAXTwYDoHD9vAxm1QhHyokIQElPaFQLNF8Bc6WO2H6rtYv2WL8j/2ZaE7zwe13tXngIEq3mvbyNACCeoKWs1og6sP5VnmYVgGvJpuvck/NZlrN5gDOzk6D9BBBGrRsOG3BtFzjtw/VwsKgkzJ2ynI/sx1gNXLoCNP/fzApWvqNBeYASxGWbrueereY9XkkAED/AyqsnlF/mIIWFKE90cDQPVQAkmBEiYbMfGANFBGg3IfeEBDnyJIvyGffc9M2cZoAcFK/TWz1lWN0gHUGA8ntOYQBTPeAlDx0cxWtHuI2Hh+Z9/yWzBQQC8QOt51RvOvIJyCtUqsqH8B5yOZdtvt5dnNviHtn/JQ4I3pNxbwjAtJeD7MTSE5yoCWACoxxCdPwED2oPSJAzr1HqQeUimCiX+adsqmU4zxRVgBoLuKR36ih6WtfeegVfV5rr4mUCgKq4MDOqH2w2s49UbzqUKftXTqraXxBPUwAAAKGHgRg8FYjHwYtBHmh24cs8aY1TR9SQIQwDsHhh5d4xAQj0CrwWIHhw6ZvupNKjDBTv5zkmvO+Cvj9hvKced3HXFv43PY0mTxtrOO8kk+OpaHKRRoFUe8uoZHicQKoqaKXU81rgaBlgw/cTOnEcOJbZGmYPMHtbzM3b4us1/OcR+rAdOuHUF7asqDmfkxb66QAugJjUrsLXXb5woWPtIRxkYAjPzsrc6p6VvZX/X37fYa+RSWW/UF+/8JakYN2wt5Qa/0g+aiAlry2OnlStoJVW9LQynKN1BVdT1QStpQ0MVAOiQ3XMOllrtOxCqIfTm7SGxEjGl4vJSWurnpfJtY28Tp5EDR+px5DVPXyyJ+YhlwAvyranJZPwEAMESVcDsH7E7LAGA6qFzL6lOF/f4r8f8gVM1+gw4h7HkuzwauLSej5yOan20Z5UVwNZXnC6VPNZyJeCYqLpZT3ZQGB1I7Nfa87Xr/n7hHwh/To0gAtZ8hohGYFWDeGeIEMmJSdlArSyijI6mFN4+Ef1lfSbsyYfrK41AFZ+0Ard03pZR7r36vVXUq1clRKVTIOFeyqgpUq8xe+BzIxDF40N+N/MTkkwWB1hsofocHgY8kUtEBwVpQtAKynUfTU6SMl8VFrQDwik6vC0FEALr0fDjSWblvGTY40N+HcJBqxnLNGGBsK+sG6dC0CN4UCD5LPKw7y0LIMJmWEed9BSYcRjveFkGAX6mhvwjgSCVc4iz/EnUbjAv9bJZ4F20Hvj5MSBVqUwjyfMq5SjkKlZrk0nn3WFCX7W2oQBlm2F4WPDvsC5zP5FR8UAhcFw052Yh3blzVkJoAKiOyjmQrOiSBoNZTU24G+ZfTohYDUngGqSNVG40M06F4FC6BvWXRobffLRpM2WEU6UT26FwCn6SXi8HhUM4GdBYUNjDf9NQgDr8QAA64GoXOyjOhcC1zwqSfiKulDluacyqgGBVHzzWcijnpTP6m7EO2MOVncFVK/7dlQu+BBmP9C5mJNYEv4aRndwLAPQWCqaflUDz5pHhXWUII82qVR1jSA0nDG4U3czbowpWO1SV2NRUlmZGZUL/6IuAp/DagBxgqOThB8l1Zsarf00ymoUqiNAiBOpVC2tgOoB5FIhH6S5hq+IEVAt0OFTQlRgQulFld+dFaVJ6NC54aj1gvCaLhO+nMuUH8Nosycvn9WhEBpCJcSAftYPmR0aA7Dq1+FRei39XuQn/Qq/OyFqk6GVz8JT7soNV/PF52jU3kllBtrIjWeq+SzkUVHvqglaT0cYqI5n9oYp7TiF33szipOinc+CHveVG67hoKOj751tp82rq/wZV+9Up/MOWtVpbujdEduT85k9FQHl3jujiuTIZ/2HzsVBsA+LJ6sLWinytMbTUa/W6cbflKLcKnXMiQqYyXyWCtUBv498loFOT7dFYB8eZx6o9rJ64KdUf/+qKMfJN+tOzkxWc9h68yVahdKOIAnmCaCG58DfdsvfcosrqqbqO2H1/66/FVjYVA9lfhYLDXtXTeYHQAY2eC7EEhsrrPV5/V9iYP6C6u9Pj3py7zbdCZrbv51X2OvKE2eqnAg2ivckxQszKbWGqfU2Wx1WnQi58UVaUfQPVIdje/pNbPKNAe21o3h9Y3HoE1sh3fz+bbzHgeLvfz8ux6cP6U4UmlOg9kunn59URsgl8HRwP6XV9hGAMgFKNuspg2pkUTc9hgEdHpSHDt5tYrPfYrGcppfZB7bzT+iB0L7mQp3eopvjRE57RXfCFvTdxhdQJqXXaJOfILa1xL45Q76sJZbs55e21AreOICJz2zb69Ip3eli6wTabWheEhlPy/OkcgEUKvvkoL7i3pQ6zz0l36n6Ho/GjU17JLOfmwAttAzT7ZwseyTGTXtqdA6qZbiW0YkgQNXcedrXLzEfwXwWOIEXddxoqu1cXmHvTOfJapywBeBJlRs6tsNRQIg8sfSY6vucEMcSgBVCrVE7POSnhwZAK+p8rdGJ8hGWfmdEvSgtz0sk7W0Al05o6OnBT3Y/0+UEc7RfHJrG7HRmDs/7hERBgMDh6bnNHKjQVQpt8BTf6+M4F1muNzGZswpf5hOpw9Pyg1aUvK18eaK8PVkAVYvHlbNwQJIXoK+jB48emYYA4V0R1qHP3yJmq5jdw+x7UehyjibCULEAUHcK7TB8L7b0Dk3Q6jUxqShWhSwNZ8Sv1d8sNp/wtXpSuTZfb8RUsgFqPOCy8RDR04P3mrKCahMFULHlVZ2cz/IIRu4raNVBaFPxPX/F7KAkaO/cYWKCoaUF9O9e3WxEtZQ/4deMNFzNB5GPEvrkaRHqNSJIVb8XU43fC50kPD4LNjPWXdLAClELCLOFlZNHPSyLKybxpLvi+25vSsxA+YKBiUYiEO4r4mxToNXpC01MbZZy4qYkbJb/XbLK3W66DJdZ4cGkkoSXTPhJpUcTAVSoKDmv8yYu7cRTLL49hPV6ccdK94DS6yrv/Xuej0vUKA49aMaVfYlPOvIMNkKTepuXjkXcTBNAaRyQmHt44L1Um7IiTLp84zJTdIfQgApsfh7+rW6uOOdoejybeV6Kf2NXUyJHcehhUzfhVHaSs9wA7aFyMnikmHq8gmBZnpKNQT4qvWYkd4eW7pANxlE+PFaUqPSVWS839jP2GrwWv9OloUVVL2iZ4m7JJLwqaOHar2AF+hpEysANGlbI/V7gpDhQda+eMqZGGJePVvOuYIc1JXYUhx4zdVMgtwxPa2tbs9FuPH7g8osAlgsDlpcQORECJsk2xxMVwDPI8hMw5ADx83PZE/fM7AZOEDyuu5d3SQaNZB6b07mF7fz/+B5Oy9Cm7Qz2WrR/xzVuZYsf71VgT2WAmARr09fRIRLgXYZAK6MBWgD2yzZfH3lPC5JN4DAivBsQ92e868PrUBan+Dcfa0r8MAhazcUH+dMB6qVB6L5HlbiZFnkIzAMM//+80+Yuzm1xF/YV+YlXS/EveDduT+5WhRy5jwsvooJ/avE+d07hDg54IFvCE0MSV5d+MtaprokQMZ1SBy0ANUQnJ+t137Fw4vctd/rgbsYf6+A5N9z/WhUsEB3g/sEjU/z7Rzc1xDAYHh5Y2sObZQ5L1KxtjOQ0QpW+lV7o9sVNy9yzsuu5R4RasImlJ3QWYZ3hx6v8wQGPDCFIoXUy90jSKTPAXh4ihlEk7c9poYTHUN2hVsiHE0wUKF+ypZV7Sd1izuu5JvzeLPXc1TtNDTWKQ/eZvImz2RMfi0mS4JJkacFVAhAgHIPoIUK0hb2D3NvRkAExbHv558ED5Jr1V/B7YRK40pqcLcmBU1asEKeHyxkvEAAdrCe1h5M6AVII+bAOML+qzH5+MrhlpU7uKtPUcKM4tNPkTUW4go0Moqnt5LB9L8pbVAOtXph3IQvxTujOM/f/bhNNFKwbGpeeykJGzp+7cYo5zpZmXssrIm/WKqzHvcF1IQ9oLxm/j6/nIwZ2uIvymWFGug5I+a8BdYOHq5Nj32lq2GFAS6sSOW4JC5Pi5m1hM8KLAkAhX4INgcMFSElrPAlDNXx2XAc8rpypkF2c5OqBln65F+4V8kY4rDARgiOpj3AT+lznda7lIShyg/g7JhsQ4/AF4bvGZ800NfTABBjeKAiTFuXT7jKW2+ox9IS3YUh8ImkNkFqy6TruleCpGgcvql5VWZkUTmseXDgGZLFNgJbMrYHHhDANXKZae/gdUHqF5Rof5znH49lJLbhSyEUWh0O9Fitd0mW9pEbN4LtNNDho3cjs16Y3Ck7HzkvfxF3gWo55g/CisGGQLMfihKuPuq7pg19VbVgZoxq2PVwNAQckXYZqQ3X4WqZAS7acQxIbRFOEcLMKf84PI3AAAs8JlRogcSL3hRM9nM7h9YWVHt9NUkRsr78etu7g8cZODjqioLWQ2ZCNzQJAQHEnkpX5tuYQQKqFc5fgYcAdx1MVTzkUoiYZpKrdC3hbvMzK4EOgK2TQkhUTuC54SZJwi9AO/8pwH//mQsixwrNdumGpjt7VOwRSlYHrIVuJzBkDO5nHtZafKNoMFbFw5QJFqAeyJkh9eOoGRTmIsh1Ueo4fkCB5nTaheZaaqiyLbRK0xuxOHnLZE7w5zX6MGQKn6qA1YFsLCMfvAC7cyLxmuIgnJudGsScr3g/MaIQ/oFuAsNnoADWW0iVyKrryQU6VbuB1gVaqJbG1n7hGPDhBNFW8V3sIlMYHrRUmJJfHpkI8yTcNmOFInspj4+Ei5uEnZMtIgwWRN4EHhTwEclEAKOQG8F5Ti/cnPh9lOs8Ibhm8USdEkmm+rTn2dJhq82JA4+s4AqTaQAs68S/aZw+/ztnDcJmR6+Ie02pZHOwZvkbYgYQpTnVOZLwomVxFiEPgo3Oq+zw/ykeIaCSXpKhmmtcs44kiWOHBivBb4/48RkBUP3D1BreB9nFC4OTSw9xbAnsbXgC+BpkvIYnybzPbITTF1zFrZ7ZayPi2i+9tEE0R3gzqc4EcC9AywZPKpNQ9rS4hAJiEMq6lG67SSUtA72o2AZAaaJ3G7O/JI6nZvsv1iopDy5mdx7uaFIdmMjtYYe4niM4uxzPrYPaWrc8NPhOXxV6tn9dSZcbny5LxTky9K+QHNcuIdhHw6AMXPIPfEiCNsk/E6So8o5OYNQdwH2aKpgpW8lpL1y/l4YwuaPHegwbyWrFqryZkcTR02l3eboyGsc2CJ/0bDQ5S74gqgcUh34tppovZPerDs4yz1s4OQqaE3uot7wsR4wBcyOEhtJ6kJ4fTS0Bjpxbx4wbyolAwfj2zWRG8F0fx42/DhyEQEAQ73gSPKZtq0VMvLcttmVa89ZNhVYURZXHz/L5tOnNPNAaLG6XFHtk0dPuJ4KQtjtH9wAHJf5icB8iqoBu4iWR8OqUnv8x/r91Tfcik1HtJOqOaoYyW5+aKDCm1UBAn2jhx1Zjv3/GHD41ASnueTQBIfcisnzfgjO+9OJHZPtOaZ0gid7WZScbrNrvwgx6ANFvWfKSaUm26TMo6177/e6roiHm5umauQa+pkXYXgUmwm2VzmO2/NbsEH52we3G7yXkCxQR1iKgqcAyEYTlDSqb58h6U7S1VbbzOS6ocMIAgZHw0FVH/gQAkXI/rsYgC1O98lIM5Cb8Pa02e6oJTJAXtzBRP2+k+PVbHJdOEVfwO8nzH9PTrzu+ZBBzhb5iZ3M31QCIK+aizG/AefJrZ35hLxr8imPGXG0l481NEy13Ax0vmqybxER6jrAk9OzXn9R4Ci+htnIygAwQBUL9g9gCzNbHOR5mdf6P0B2iJ4UTMhHa8v6QnHyBY6RwkeK3XmnktK/TGNOby/9LijPbGmWUh1/U+s0dEScsimuSqc180CVqQ7UE4ZEKCWZ4i+pvp2gKqLtEvUTcHh8JxDY0raZ+jhRmfDYSSk6vqrJt7S3gLqLs7h9l8msi65vwWZv9lUhQQUkHdq80omTqWclsj3aibtaSipdoqvEsomWrO3220IOO9mSYIEuTpzM5ndqGoxTtdMOxn0CQZmeermf3YFGhBI1021jXZExH0AxP5LT/x1DFQ1Lzy5kt0ujZLe50WIg0atYPW4cxeMqcb/zKX/jHFjB+ls+XzuPIqXC1DpT3I18GzMtAb8d9I54oGDTXgesBkXgua+ailyxnsBu746vRq9bgQ+mUMFk+nU54CA7p8G5inFC08GjTUQWubSdCaMbhzWLvfFGh1VmGsA5Qywyq1LcM/MwVUkp0P5dBjegom5udOWnA0aOiDVodpCewvbGnl8tc29KY6xyjBMS3Eh1pKQ57Vi7TQaNAwB1o3MPsXk4oPaFCLUMpGdxzbInz4zMjJHdn/JRPz8XMuO06DBg2joDWX2Wumu0+Ds9RjqB9iECJ8UF1FL0GEt4bmYQUtLho07AGX0VpQdGGGCudyA1I1tq2wchJvX49eAoaun/oKRnyxSw3y0wW58zzxr+RTzeKcKxpRv487TJdNIbxCQh7aUVELAZGvAm0BnW4MNjy5gxZS9Bb2UaLzy711lty8KVjuVxEpNLL3ttNGT8ozhZopaApORFpyXbnhakYI/VOT1/ogLaDoAdQHBm+wv+zmaJroyNzvlcx+aRq4Dh/4CmfIo2N31iBvq55cVU4k1qFAYaAu0G9P0MIJd9E2CwneD0JQAF1MNyD0+7+A2cvmG+m+5h7VW3KvYgludPMOogO0LF7G31vCclVob2b4up6mBRPeQp0fEd32T3g+AK20aIS5HnbauL/o4H1sTx+XGQaQ5CwBF0LQwRWTuHrqwt6irjRMJXuWFkk4C/M4Zs9HVDX0Z4Kd3Uw3KpS10WHr3h5Uet6d37/N/bzT5hZaJ/PkfCalT/7sY2EnirMvcFLuPJanmlB60cbnJ88qhMU4k8ff8dFkf4hE+kJZJ0YVHyqFitBIh1CgVIKANDOS41J8z9+OS5bqwDODsF7vKu/1sEsY4/6E7rw7bfBe94DiG7bW4cO0KIJfhHHuNeg1k6AR5HqB4sM3bd9bUAzQBAMqCYtzW7iXBGInQAzhHazAwkiAGYAMqhGn5NPck5pSeoiB36u2195OWgzBh3+vJ6Sf4MckjBbYugHl4e2g7zEACDkv6HCB3AnDCR/IqV6otzfIz9NNCyHYRZcS+jxJa4T6C97qikZigCpi9ktO96AR6MK7qwEWlpegp2HKE3+hwYHKFfSOBbQgglt4s02qTcaqqzMNlfUyJ2YHMTaN1lDAi+86Zh818IJ7n/IONa+VaaYVSWNs/8jss7Qogl2Abcx+Y/9UZw+rF3uKJ0Obiw+6LcW/4P/ia3zfS4zuC3sBfp+3G6NRaZ1MiEgD3CjY73mncBqBL0KjbcvLAQrHzlBlRFErSH/d7IgZjOXiioluaflE9q939Izvgy+DivhF7Oh5bmE7P3o2WB1fPzOZWoX518k2kfcjr2rEXqOmEcGfBBoHK3hOIOTxAlYGRpLY11WB2CeF/LOiw69H7pvCfwfFr3iPU7scd1bhz9nx9DNhLMoHuSxO466RPLP3gqUnvMI9b7TM+nR3N+dYnZVdz+0zbC2goQUeaOj/B4UHkElDBi6skYkEKHYX4g2maQuHDe5yz2XkPOgaAXBMCLLB6wLYoYRiyabruKd2xMAOXqoR4IL8HQ+FGmt9mO7CPY43/hJfP2Cwg4GOey5Z7N2rp3BCKJjs+H+/KKeR7PaLO1ZyIIMEDB6WIXnldHhjcTHONanRPW3wa5xlvOyWJXxh2aqmhycGDwwNDC7bfL170tYuvkCJfGp0bSwMslYUYb/0xgcEK93rdFPDehBrAq/HusDvA8gAYPDKDx+4i5NGidoQ/0X5hombM6H0gntabjOXt8WTL0jNInhvfSx0hBIkJHbhdQUYGryTOHlbNEIwLH88Xit75CuhOQXv2ZQKAwAM74WcKEpz4O3DK0dKAes1QPJokYDGzMK8z1T4BykOuOydllop1Wry6Yr2UfP7tgW5MF/iHkm818NsXqAbRG6KFRij8QQOX9AxB6CStrh2HF9KAflQrNdT2YHOIcWvB1Wm8yqzYwh01BdnzsSNQCKUy9iGoAY5nvgapEcQXizsG+R1ZQEB11N848cPqB4JCqiOKOzgaQMcwiDvFMa6gfeFAx2EjfDKkbi3JCfjt99Q8b3aAr3CRHGpdOPTEe5ugqcqnqhoIXVsTyHIBP1DkQcuL0f1SFChH9phXdRxIw/PcAoclTWCz4Jc6JKNy3jn5gByXc8wO4KAqLZFeiizH+rlq17kyUw8neLS9DIr5G4BXJ6KZGCnRw9EDrg8cb23ggIqeRCDh1s+QkC1n9Ko8MqR6zqRJf9BYLY4Lz9ldi0B0viL9XFdtUdoXMOdjkoIWE9DAQBXgdMilvF2UuD5BMjPmRnifT84aMLnlNJfumczvhSAauvq5th0c4ZXjofx0vVL+anlQaVnbc5TL4HS2E9WrZNA5IR6b5wSq5bi1VqM42kKTxGnRgGWAT3COwoFd89PN3W4Uk+LrlPyndxT6Y7xWkGeq08k6FGhYUHbXdqTzA4jgBq9cA/XkauFJ3LxllXGPCvHZ9W+H8RCz7W18JwKcis4Xg9wY7/HmeN27vVi0cvxX4MEqgnM+wbz/Npbr+AnxukYP9TK86CDonuO93CzMn8/YraUgGpkEWvJ1KInG542umDl+J5ekugHb0eaJApK6wwIvBCy3LDuUi6di1KQADf6H5jtFp7QxDrv6QTRIftUXw/IT8JQ94Q0MfKDCLdxD52EgJV/3SI5j/AW+TiLa4Ra1vNJ0JjERfkM58rogJXje1pl25v5za/FcsM1hy2BcLwQwuBawY5GaBNCWcc/CBWEdQKEWpldL/5dLb5/p+iIHXLd3D7ucXjMdDPlV+Otn3o9dhufA8RorBEk5i0d3uxsdMB6R3Xy0EASnofuTU6LbiU4Jcq31Q5YXWWvz8IDC2BxoqOKR4XoC5J8GhsDWRj8Jdkf0LEEDo6/280YDzT+ICwr47ENXv2iIN9SKuFZfqLfgGClLHE8qfSoe836K5Q77To+SoEKUI0FXvDSMha9LmeYw8WoEBuvESeKrzc8UIEZjvTAcvYQs1UrWskbz4+zJsrXV/n6cCyGiSgJQ1maBeLpDzlnsoHAaqa6wNpefoIG91clFJQbvssQUFVbpF1tLcOA6lhkzRdFuc/hA19pSKCaWryfE4VR1G6rVtTxrZtcBRBSWR+5MhkjW16XLPex4G39luvUNQhgKbOYUXJTUEyyy0VnA6jGWpgZm8C11nua4gQMHgb0lxoDqO7jBcO47kCAqt38A06+H97bVi7UWx8tPCI5eWvWRvF9PulgdbTOIkVSMa2cr5oaCFhVDxftJuhxooj5wUYOWNImcKC6RnCpggj98pa88f2Aq80LF20VW+NBDx2vKaW/Mn1fbk8yYL2gdkT9Ok8kYlM6isn1MMCq0sLMWD5ZROU/jrnPYBsbWk7xB6q9PJkODxIHLVxBIWUxmS48qi7LQDX+w83soYE8ScTagJCg4fu0K4lgpcxoR50dtNXrDQX9YWDYgLUfcIlTLMfCxkuv8ar+ETIBuALmcBkjfGJjIWeJU79ui2U0jk8GOwprxZZXjv2DdQfQQkIeKhUG79nDSQOst1RLKpZuWDqcC6pv47bUTVHQeU39yflm61wueFwoRzk9t4mHVFEHKoQsyFVyvf2VnoKCYxWoWob1+qPyUAsinQD6AyopJpYeM3n/nk8KWC1UnQQ8CXjpjUIeolqy1P89vEZyZsYqg8BrcoYBbDg5P87fNwVcyHF9Nn0LP1UEEzwqIAXplDmFO7jeviyhsTkf0guNKlAFkU6At4XwGs4AJHYM3s9XkgBYT+gk2lULifNVj5S9kKzWMptRP0+NnBzpHnNX4nHhMzkWNynygAiv4cEc09PPeW3hgNQznJF+OnsgLd1wFQ/78m3NVvJTlU7+4gBUFassDK4RgBYeluBsHcvWAoGWB1azVS8crOWtdR5bSze/IsWgjLTnaCz6ker5Ee8rbzAEsC3Ni7+DOkw8YVGriOoBmyJxB5a+xXNp8/u38ZM+8INkZxnbdX6VuFRdMTW+ntmekMBlKn8niaYGpZnfiCtgKcmIzBjYyZODKgt5v82fssss9oeOOQNH4UEBlzSww/tFm7KzMuvdBX23cfY4vKD6E7P7OLsanhsIi9Cwx0ZA8tzTLp8UmA6VU+G+xBakRjHmWyr2zzSR14KTYFABd2/cwGqS6lE2EoIq3lVWeFc2OS01hRzt5jyuTHswRdYyVAJnB9Il+D8WME4akQiH+gFO7pBvQjiHf+exr/F9/BzAhDxUWuTMIJGDTQBAtLHBxlffMPMAiQxAibDe5sO3h+WLL9+4jD1wvtGAnhZIZQoXiaRwacVE5U0XdpccpyyPZgS4RB2aE+C1yc+P5CwACMXXSIjLRqGykWiv6JyN1wGc/AniMObdoyg0xypPlS9jv8t8ps3ooGoyXpCQve49RkDrhbgA1i/UdK5ustrwNMgN5PWhM+dtyVIOJ2RQjto8+7lUcQGqfFn4nwlY2aGWki+DdapvRB2sNqs2B8BEJW1TZQxvpJwIETobGLicUQ+FlliEfvlyCRofv9CJ2Nzi86EMCqoghkDrtSgD1vdVLgonSN0J8K7GOr00zeHqjEAYHPRcmjzkCLIYvlz40Yn4PGOOPdpDnynQuiuKYDVdleV8Nass71yb7I2WNXhiFdRpaPSAqiUWQBWETloQjS+Wr/tj96StXaZAa2XUAKtf5UIwIbK1fNI9BNO5ltHAlZwc1/CJn5gzU2Rd696UzEmtSc5DBIl4Q6D1S2YLogRYH9bfW/A5rqIZxumSn7/lnYZ5p2KobrfZDThtgXGd9+W44vpUdyqURXVFHKS6yh4YSQ3RkdNCPwUDoPVyrDWv5vXfzssznCBzSqJUBbwjgBQkTHAz0KgST5LPdHVwHlIf+1m/eI3JpgZOBaKrFRFB/qSPttfl7KdF1VKRkxTN3FTLKK6cE8GQTs4n1vsITWV/kw9qnNLnqtBTkNM6Nd9pArT6owBYt6l0OrnAaQ+MyoCbgJsDad3z0jdxEqTXSXdfRRIrfgbWNhpxoqSEkyrbWwzntexpdlXzupwIeVJyU0U95KsUfkfBmxoOmds9UML6xoO4yPiMBVGnideB2IuDLZB80YUJa3pRPs3/xdeLc1vcs7Lr+b7w9slkXnuKBr8AOiiYykS8AU/rwygA1sf1fnAoZMK7ss2Elu2+EXriJqkoc6JsYW5hO2fiD6w0150lCAnn8tAlE+CJVaUazEz7iFhenFQTonDAIbv28AiBgQnACZ/tQqeNVybgVA8PYpA/wVpHmRXaf9XatASvQ2cmyDtBhAC1pog60P8QXhhaqLXefIl7fHePLmgdHSZYnaDyodFLDcl2m11ECqJhw8LeQSNFvtDHRmkKVA/6DTXqHFa8DGDz5iu0KivPealsyGqF5Rnx/rn2ltgAlP9z5iJw0geghOfUJ4rGIXn8GeYVoV4Tev4AFwu67aPXPastBQCiRAve2k2pz/GHv8Z7tocJWNvqr+J/mQNJtt18sh1PH9Sz4cbCK7LRYBK6Usf0FHgyEovIBGh1hiB/4s955Ybld4RVAKNKJj0naTjOlzI8XW3xqumrpvIRdDt65JPwMEcEgnWMsG1u/3Z3cunhSGiaQYHjC1tWuCfns6rvcV+YgPWzulUZBndyl9ao+kCbp/n0eeYeHz5wl0nJjKoG5UYk6BHb63pbw8n4kBQG8hX66uVEAW51G60Plm+LX9Gx/9rD4k7JMA95UjTNRRszqGdAnx8SPVFVisU+hva+wu++FRZYnaRyoXBpewx0QJGhH7giAA5PRXFv4DcO7vnS9Uv5AYKzVh+0cu0tkdj0+Rqsqy3mOlOy5Cng/BQ8WCS08eC+bPP1PCF+RGEHD/HipMMPQFWMYmaEAVj5+hsNvOAu2XgdP3LXBSo8keBRGZZ7VdYlh/uO3JZJkimZbSXPYKkfHKTYGvnipmXu4q4tvNDYoBZVXCw0D+u9+mVk7lLe1HIj47Tisk3X81OMMDyqsXJbOD5GSYNOiDissRURTytJFlQjkPJ0BdY8cp4I97BuQZpuxM7d4eWwikPzVMPBXoVSnLRQR4QWOMTjotRQYX9C7Jd4510sVN0QMUOelvFWa0EJI3JBQxEFYM1OMtutJs7WHgZgtar0nQMJs57TQWx4LDY8nU5hR6nglsSjY/H9XH6YnyKu1ac9kKelZ34elU3eGfJhyEt9kd17EDMhnVQrD6qB7OgwAGt3vR/00MG7OeXAqYNUiaNdEOPi0F+vUpcY5LUKmnktAi09LpVNoJLlXj0igQ5vClpSXhUFgVN0mO4KdIaTt2ZrPh2UPfVA+oxSnkqFdIe8BZprmAItAq4agKrNrry0zKciTYF1itzl9MHdpjsrJ9H6Y0FnQM4JT5+xlBCkkqSkKQTcP+8hZjtUgLgWQ8OGG9ZdqvW0l/NDgBVungpAhdwU0hu4r2H1eYyhvRyWd3WrCjsWLnM1OoPMVXleVTGoCfxXZncyaym7vhyzd23wteBp6ag/BFnKEzegQvjXaanfodQ8R3iP9mUL+v4kbmHfd5jtZFZg1sesR/xbEN//juW/H6IeVnHo4Xo/MOL6gTHY7ShFAFVBpThZKY6uxTX1eGbvmfzbMxmtA6DVpXGCOEIwJdAaIX7aC/9kuReK31FcHNET6u8y28VsObOLmC0Wsk8zmE2ucV9PZjZH1AcvY/agQbAKUXFUQZ0BMX6+LByUIQ42MH4eQBnCW8w6FK53l9kTxPt49+WtGieIju9UKt/ACXWb4o8AKqzNkSqKfVEBpw/EoVerAJdmi3t9EbMXtcLAUJVGFdQZQGdAsbN/cckGqFgQKCSOJFCNvu7rmH1k6jOh+h05EBO0h0YCreE8lUXiZ14AFZQJoIgQAYD6HbN7ma1mdlRI+75XAKXZKCaAD75Ohc7g123HBsUmQ2uvmbxQ2dqNfsEo56M4NJvZcyZpD5Cq6TUCWskOD20n1L0clbcmz0uv5Ws2ZJD6mVBCOTtivRuOEsB5b1mXrLc4gx2k0FD1rvb/wA/VO/lH9w4Mc5GwMLayhXcVC4lAqousR2VcYbVa8egenhvB8bizVv/0qithyXjrQDVc7jWJFyGjADlEkPqF6Jx+UlNchtcta0aUP+AH9d4I8JBkmQq0fiChAW0fCzf8PZ4oD2Ye1jP7bzM1iK+753bexDeNPokxGaCV94kM2gr9QPjsE+Ve4PvZFsKrYr8XOdJFTTSsuIN1qzMgVyNzA1duuNoGb+UTZneEMB9Lmf3IzDXs4zK3oHWYYF7Hmp5gOUfl+BLq0CgPqdzrHWYZAhW7G3S1yokYJF6Rs8LJmAXP6nFmh4Y4J4cxe8nU9UDFURe0uKWmjtJOjwuPyqaKwkju9HKeUAc3MGCQ+hWz7cxmEZgEsznvrfcmQTkRhFEkMw2fuNjNU9U/N4+Yurbjevq0VUwdX34m6r39ZGGyTY8KoSW4VChIP2Ig8DzV28w6CUCC35R1s79P69rCRevRg9DgAtgd0fnZbZIVD10t3Q49jqXmrSZ007lqh2WlT56nYh7+1euv5PSZA0qvBAVSfxDrYQ4BRzibcY6KfCrcbyTdDS2CnzNbEfF52maMFc9OrDB/CJVM6MXnQtLW2q/VWABtxmSeCp49GoB+qvRU0GHfQQQa4W7E5fXLBj/ktq+5kCXeXzSxEMC2PTImc5U3tQFA/UDuz4RevJTsse1tlStKBNnMVdb8yTxVQKVewZ5Q06hpE+5SyV/BEhsCBkR7wEHF5Ruv4Uqtulyt4a7ThoBrv047InmeFTpU6QA7TqN9PDonoaoiQJ1/kCc3E0BEbwO+U+/NRC81A1pW22M8ZytEGGuMFc8JpqaE51KeBHNOAs14TRsqmAzxMqmRjtKV2tLbliPGwQ4S6mj2GZDC51PRYnTT8G+8WSpdkieWHtddFN0JmLurmf3YVJML5AORQDaZ6+ksayefTo2AUMbXJLXezs+dluWI/UAFzXQbTXMr2NPM5hMoRHvTXR8CsS6XoPn7IrMfmORqgfSYsaT9FBYI1Zqjkkqfl29cxk/+AmqT9Qp5VPHZcDsDBqvuBM7hIcxeMzVHEJAD7YGXPEUMVKzlqITSJ0q7AFSooghgLb6bqIdngwDWd1RCQsUFckfC5/J5U5vpkOLX+eblEjVJBqo2rxclcngI/QLyqD5J/FpM6AabrFLMq0hleKtB5tQYKx4yvRCYK7ROThxQdTMqx4Do6zencEdQOSpXKG220OaP5+ZqVvGuFAGro4Hm9R5zG2yfe9LWLt7kQkd6OfT8lAj7oJ12teiSfNjgriA70VCeKiGb67v133wlOsPBDTav201uuOmDX3WvYCFi/6p4eVs4PJC66WhAik40luSHqtn7icybNjBg7Qpg0Xy7Qee22+Q8wrM9LbeZF0/r1iHaNCmBg5DvSkaKhab/4QNfYWHfS0EC1b/z1m40EreplgeweHY08PwaY8VLw+ZHkhpKrzbpD3WBFCOqdqNDMqckXMtDPhA9P1V6Mgw9KijnTqPNncwNNSeABXRNg8+x0SYXsvj8WHb8D9FEJOWzAXtcMtSDHlph5SQersKTmsdAygCpWEfnn4ifDbCh3rW8kGbQHPMmF6+ZnluU9Rzf3ctDL+SJ8m1m22PBcwIYIgQFQEF2uLh8IqdboAD5hO48y6/dzU40nwtTL50UPhtsM+WstuGi4Z/rx2zMM4iWswtfds/KrudNawssfwTPC8ACoPHLv/DCZdQapjxPSQISXrN19RThNU3mOSipKHshox8gfwZSK8QaPUmX0Hv5RaTdFI0wNtIzlhZVB03ufnN9u82NfHDpm/xUEUKB8IAWd23hOaWOtYfwhHiuQrNSeEsI6U7Jp7kq6vz+bTxXNrV4P3+/gIqO62uTRaOhN9ERzH5qXJOdRrX5voXZfwW3yfdx0AGPDvkvGBQ6UXTtVS7sjRIgVbOPeRs2GjTEJrrWIGj9MNQGEvGYb6OF0wk28qhoVN1EVwiw0QWrK2gya5pvFE4/SqBEOSoa6pvoUNFiK36tueI755uZ/YZAijrR0FDfRB2i5Vb8WnPFc76PYfZqAwPVvbHR9qcR6Y00g5M/wVhHmY0st/G+voZ4Vsbnu8jslw0CUj9hNkCdaGjY3FAH0yRYn+P5JrtOR8x+x+wuZsfSjaZBI1nA1cvsgwSA1H8Kdduz6abSoJF84LpDKGXGCaR+IUiy59ANpEGj8UBrAidOegTKqILU98WJ5yK6YTRo0JDgdQKzO5n9a8gA9ab4HFcxm043hgYNGuOB1+nMHNEA9CcWwek7Ig+F1nDHc4+PBg0aNDQB7FhmS5itEd7PmzUrw3pUlS3id+E1nS/ebzJNLA0aNIICsQmiS1IzD908m8ZsqvgeUVVo0KBBgwYNGjRo0KBBgwYNGjRo0KBBgwYNGjRo0KBBg4aF8f8BdVr35TNqMwcAAAAASUVORK5CYII=","data:image/png;base64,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"]};
const _xenoV1TexCache=new Map();
let _xenoFoodTexFn=null;

function _xenoFindFoodTexMethod(val){
    if(_xenoFoodTexFn)return _xenoFoodTexFn;
    let p=Object.getPrototypeOf(val);
    while(p&&p!==Object.prototype){
        const keys=Object.getOwnPropertyNames(p);
        for(let i=0;i<keys.length;i++){
            const k=keys[i];
            if(k==='constructor'||k.startsWith('_xeno'))continue;
            let d;
            try{d=Object.getOwnPropertyDescriptor(p,k);}catch(e){continue;}
            if(!d||typeof d.value!=='function')continue;
            let src='';
            try{src=Function.prototype.toString.call(d.value);}catch(e){continue;}
            if(src.includes('foods/')&&src.includes('edible')){
                _xenoFoodTexFn=k;
                return k;
            }
        }
        p=Object.getPrototypeOf(p);
    }
    return null;
}

async function _xenoGetV1FoodTex(slug,edible){
    const pair=_XENO_V1_FOOD_B64[slug];
    if(!pair)return null;
    const src=edible?pair[1]:pair[0];
    if(!src)return null;
    const key=slug+':'+(edible?1:0);
    const cached=_xenoV1TexCache.get(key);
    if(cached){
        const cur=await cached;
        if(cur&&!cur.destroyed&&!(cur.source&&cur.source.destroyed))return cur;
        if(_xenoV1TexCache.get(key)===cached)_xenoV1TexCache.delete(key);
    }
    const job=(async()=>{
        const img=new Image();
        img.crossOrigin='anonymous';
        const decoded=new Promise((resolve)=>{
            let done=!1;
            const fin=(ok)=>{if(!done){done=!0;resolve(ok);}};
            img.onload=()=>fin(!0);
            img.onerror=()=>fin(!1);
            img.src=src;
            if(typeof img.decode==='function'){
                img.decode().then(()=>fin(!0)).catch(()=>{});
            }
            if(img.complete&&img.naturalWidth>0)fin(!0);
        });
        const ok=await decoded;
        if(!ok)return null;
        const texCls=(window.PIXI&&window.PIXI.Texture&&typeof window.PIXI.Texture.from==='function')?window.PIXI.Texture:((window._xenoTexCls&&typeof window._xenoTexCls.from==='function')?window._xenoTexCls:null);
        if(!texCls)return null;
        try{return texCls.from(img);}catch(e){return null;}
    })();
    _xenoV1TexCache.set(key,job);
    const tex=await job;
    if(!tex||tex.destroyed||(tex.source&&tex.source.destroyed)){
        if(_xenoV1TexCache.get(key)===job)_xenoV1TexCache.delete(key);
        return null;
    }
    return tex;
}

function _xenoHookFoodProto(val){
    if(!val||val.type!=='food')return;
    if(!window._xenoTexCls&&val.base&&val.base.texture&&val.base.texture.constructor&&typeof val.base.texture.constructor.from==='function'){
        window._xenoTexCls=val.base.texture.constructor;
    }
    const fn=_xenoFindFoodTexMethod(val);
    if(!fn)return;
    let fProto=Object.getPrototypeOf(val);
    while(fProto&&fProto!==Object.prototype&&!Object.prototype.hasOwnProperty.call(fProto,fn)){
        fProto=Object.getPrototypeOf(fProto);
    }
    if(!fProto||fProto===Object.prototype||fProto._xenoFoodTexHooked)return;
    const _origFoodTex=fProto[fn];
    if(typeof _origFoodTex!=='function')return;
    fProto._xenoFoodTexHooked=!0;
    fProto[fn]=async function(...args){
        const req=(this._xenoFoodReq=(this._xenoFoodReq||0)+1);
        if(!window._xenoTexCls&&this.base&&this.base.texture&&this.base.texture.constructor&&typeof this.base.texture.constructor.from==='function'){
            window._xenoTexCls=this.base.texture.constructor;
        }
        const slug=SPEC_REFS.foodEnum&&SPEC_REFS.foodEnum[this.species];
        if(xeno.v1AssetsEnabled&&slug&&_XENO_V1_FOOD_B64[slug]){
            const tex=await _xenoGetV1FoodTex(slug,!!this.edible);
            if(this._xenoFoodReq!==req||this.destroyed||!this.base||this.base.destroyed)return this;
            if(xeno.v1AssetsEnabled&&tex){
                this.base.texture=tex;
                return this;
            }
        }
        const r=await _origFoodTex.apply(this,args);
        if(!window._xenoTexCls&&this.base&&this.base.texture&&this.base.texture.constructor&&typeof this.base.texture.constructor.from==='function'){
            window._xenoTexCls=this.base.texture.constructor;
        }
        if(xeno.v1AssetsEnabled&&slug&&_XENO_V1_FOOD_B64[slug]&&this._xenoFoodReq===req&&!this.destroyed&&this.base&&!this.base.destroyed&&window._xenoTexCls){
            const tex=await _xenoGetV1FoodTex(slug,!!this.edible);
            if(xeno.v1AssetsEnabled&&this._xenoFoodReq===req&&!this.destroyed&&this.base&&!this.base.destroyed&&tex){
                this.base.texture=tex;
            }
        }
        return r;
    };
}

function xenoRefreshV1FoodAssets(){
    for(const ent of _xenoTrackedFoods){
        if(!ent||ent.destroyed||!ent.spawned)continue;
        _xenoHookFoodProto(ent);
        const slug=SPEC_REFS.foodEnum&&SPEC_REFS.foodEnum[ent.species];
        if(!slug||!_XENO_V1_FOOD_B64[slug])continue;
        if(_xenoFoodTexFn&&typeof ent[_xenoFoodTexFn]==='function'){
            Promise.resolve(ent[_xenoFoodTexFn]()).catch(()=>{});
        }
    }
}

function _xenoResolveCls(entry){
    if(!entry||typeof entry!=='function')return null;
    if(entry.prototype)return entry;
    try{const c=entry();return (c&&c.prototype)?c:null;}catch(e){return null;}
}

function _xenoHookOwnerPosProto(proto){
    if(_xenoOwnerPosHooked||!proto)return;
    let fn=CP_ENT.setOwnerPosFn||null;
    let owner=proto;
    while(owner&&owner!==Object.prototype){
        if(fn&&Object.prototype.hasOwnProperty.call(owner,fn))break;
        if(!fn){
            try{
                const names=Object.getOwnPropertyNames(owner);
                for(let i=0;i<names.length;i++){
                    const k=names[i];
                    if(k==='constructor')continue;
                    const d=Object.getOwnPropertyDescriptor(owner,k);
                    if(!d||typeof d.value!=='function'||d.value.length!==1)continue;
                    const s=String(d.value);
                    if(s.includes('this.previous.position.set(')&&s.includes('this.container.position.set(')){
                        fn=k;break;
                    }
                }
            }catch(e){}
            if(fn)break;
        }
        owner=Object.getPrototypeOf(owner);
    }
    if(!owner||owner===Object.prototype||!fn||typeof owner[fn]!=='function')return;
    if(owner._xenoOwnerPosHooked){_xenoOwnerPosHooked=!0;return;}
    const _origOp=owner[fn];
    owner._xenoOwnerPosHooked=!0;
    _xenoOwnerPosHooked=!0;
    owner[fn]=function(pos){
        try{
            if(pos){
                const g=getGame();
                const p=g&&g.player;
                if(p&&p.position){
                    if(pos===p.position||(Number.isFinite(pos.x)&&Number.isFinite(pos.y)&&Math.abs(pos.x-p.position.x)<0.5&&Math.abs(pos.y-p.position.y)<0.5)){
                        this._xenoOwnedBySelf=!0;
                    }else{
                        this._xenoOwnedBySelf=!1;
                    }
                }
            }
        }catch(e){}
        return _origOp.apply(this,arguments);
    };
}

function _xenoMinDistSqToEnt(epts,a){
    if(!a||!a.position)return Infinity;
    const rad=(a.size&&typeof a.size.x==='number'&&a.size.x>0)?(a.size.x*0.5):50;
    const ang=typeof a.angle==='number'?a.angle:0;
    const mx=Number.isFinite(a.position.x)?(a.position.x+Math.cos(ang)*rad):NaN;
    const my=Number.isFinite(a.position.y)?(a.position.y+Math.sin(ang)*rad):NaN;
    const pts=[a.position,a.previous&&a.previous.position,a.target&&a.target.position,(Number.isFinite(mx)&&Number.isFinite(my))?{x:mx,y:my}:null];
    let best=Infinity;
    for(let i=0;i<epts.length;i++){
        const ep=epts[i];
        if(!ep||!Number.isFinite(ep.x)||!Number.isFinite(ep.y))continue;
        for(let j=0;j<pts.length;j++){
            const pp=pts[j];
            if(!pp||!Number.isFinite(pp.x)||!Number.isFinite(pp.y))continue;
            const dx=ep.x-pp.x,dy=ep.y-pp.y;
            const d2=dx*dx+dy*dy;
            if(d2<best)best=d2;
        }
    }
    return best;
}

function _xenoIsOwnFireball(ent,p,fallbackMaxR){
    if(!ent||!p)return !1;
    if(ent._xenoOwnedBySelf===!0)return !0;
    if(ent._xenoOwnedBySelf===!1)return !1;
    const epts=[ent.position,ent.previous&&ent.previous.position,ent.target&&ent.target.position];
    const dSelf=_xenoMinDistSqToEnt(epts,p);
    const maxR=fallbackMaxR||Math.max(420,(p.size&&p.size.x?p.size.x:100)*3.8);
    if(!Number.isFinite(dSelf)||dSelf>maxR*maxR)return !1;
    for(const a of _xenoTrackedAnimals){
        if(!a||a===p||a.destroyed||a.spawned===!1||xenoIsLocalPlayerEntity(a))continue;
        const dOther=_xenoMinDistSqToEnt(epts,a);
        if(dOther<dSelf*0.72)return !1;
    }
    return !0;
}

function _xenoHookFireballProto(proto){
    if(!proto)return;
    const fbFn=CP_SKIN.fbPathFn;
    if(!fbFn||typeof proto[fbFn]!=='function'||proto._xenoFbHooked)return;
    proto._xenoFbHooked=!0;
    const _origOw=proto[fbFn];
    proto[fbFn]=async function(){
        try{
            if(xeno.skinChangerEnabled){
                const g=getGame();
                const p=g&&g.player;
                const ov=p?xenoGetSkinOverrideFor(p):null;
                if(ov&&p&&_xenoIsOwnFireball(this,p)){
                    const fbKey=_XENO_FIREBALL_ALIASES[ov]||ov;
                    let ok=_XENO_KNOWN_FIREBALLS.has(fbKey);
                    if(!ok){
                        if(_xenoFbProbeCache.has(fbKey)){
                            ok=!!_xenoFbProbeCache.get(fbKey);
                        }else if(typeof window.__xenoCanLoadS3==='function'){
                            const {s3PublicUrl}=_xenoGetConfig();
                            const abilUrl=s3PublicUrl+'/items/abilities/fireball/'+fbKey+'/dynamic/0.webp';
                            ok=!!(await window.__xenoCanLoadS3(abilUrl));
                            _xenoFbProbeCache.set(fbKey,ok);
                        }
                    }
                    if(ok){
                        this.skin=fbKey;
                    }else{
                        this.skin='';
                        const slug=xenoGetEntitySlug(p);
                        this.subspecies=(slug==='king_dragon'&&this.subspeciesEnum&&this.subspeciesEnum.KING_DRAGON!=null)?this.subspeciesEnum.KING_DRAGON:0;
                    }
                }
            }
        }catch(e){}
        return _origOw.apply(this,arguments);
    };
}

function _xenoHookTornadoProto(proto){
    if(!proto||typeof proto.init!=='function'||proto._xenoTornHooked)return;
    proto._xenoTornHooked=!0;
    const _origTornInit=proto.init;
    proto.init=async function(...args){
        try{
            if(xeno.skinChangerEnabled){
                const g=getGame();
                const p=g&&g.player;
                const ov=p?xenoGetSkinOverrideFor(p):null;
                if(ov&&p&&xenoGetEntitySlug(p)==='phoenix'){
                    const maxR=Math.max(450,(p.size&&p.size.x?p.size.x:100)*4);
                    if(_xenoIsOwnFireball(this,p,maxR)){
                        this.subspecies=Object.prototype.hasOwnProperty.call(_XENO_TORNADO_SUBSPECIES,ov)?_XENO_TORNADO_SUBSPECIES[ov]:0;
                    }
                }
            }
        }catch(e){}
        return _origTornInit.apply(this,args);
    };
}

function _xenoHookSinkholeProto(proto){
    if(!proto||typeof proto.init!=='function'||proto._xenoSinkHooked)return;
    proto._xenoSinkHooked=!0;
    const _origSinkInit=proto.init;
    proto.init=async function(...args){
        try{
            if(xeno.skinChangerEnabled){
                const g=getGame();
                const p=g&&g.player;
                const ov=p?xenoGetSkinOverrideFor(p):null;
                if(ov&&p&&xenoGetEntitySlug(p)==='lava_monster'){
                    const maxR=Math.max(300,(p.size&&p.size.x?p.size.x:100)*2.5);
                    if(_xenoIsOwnFireball(this,p,maxR)){
                        this.subspecies=ov==='lava_monster_belphegor'?1:0;
                    }
                }
            }
        }catch(e){}
        return _origSinkInit.apply(this,args);
    };
}

function _xenoInstallAbilityHooks(){
    if(_xenoAbilHooksDone||!CAPS.skin)return;
    const g=getGame();
    const abils=g&&GP.classes&&g[GP.classes]&&g[GP.classes].abilities;
    if(!abils)return;
    try{
        const fbCls=_xenoResolveCls(abils.fireball);
        const ftCls=_xenoResolveCls(abils.fire_tornado);
        const skCls=_xenoResolveCls(abils.sinkhole);
        if(fbCls&&fbCls.prototype){
            _xenoHookOwnerPosProto(fbCls.prototype);
            _xenoHookFireballProto(fbCls.prototype);
        }
        if(ftCls&&ftCls.prototype){
            _xenoHookOwnerPosProto(ftCls.prototype);
            _xenoHookTornadoProto(ftCls.prototype);
        }
        if(skCls&&skCls.prototype){
            _xenoHookOwnerPosProto(skCls.prototype);
            _xenoHookSinkholeProto(skCls.prototype);
        }
        if(fbCls&&ftCls&&skCls)_xenoAbilHooksDone=!0;
    }catch(e){}
}

function _xenoHookEntity(val){
    if(!val||typeof val!=='object'||!val.type||!val.position||!val.container)return;
    const proto=Object.getPrototypeOf(val);
    if(!proto)return;
    if(!window._xenoTexCls&&val.base&&val.base.texture&&val.base.texture.constructor&&typeof val.base.texture.constructor.from==='function'){
        window._xenoTexCls=val.base.texture.constructor;
    }
    if(val.type==='animal'){
        _xenoTrackedAnimals.add(val);
        if(val.container&&val.container.parent){
            val._xenoLastParent=val.container.parent;
            if(!val.hole)_xenoAnimalLayer=val.container.parent;
        }
        if(!_xenoGxHooked&&val.effects)_xenoHookEffects(val.effects);
    }else if(val.type==='food'){
        _xenoTrackedFoods.add(val);
        _xenoHookFoodProto(val);
    }else if(val.type==='river'){
        _xenoTrackedRivers.add(val);
    }else if(val.type==='hole'){
        _xenoTrackedHoles.add(val);
    }
    if(!proto._xenoEntProtoDone){
        proto._xenoEntProtoDone=!0;
        _xenoHookCleanupProto(proto);
        if(val.type==='animal'){
            if(CAPS.skin||CAPS.showHoleAnimals||CAPS.showUnderwaterAnimals){
                xenoTryHookWb();
                if(CAPS.skin)_xenoWrapSubclassInit(val);
            }
            if(typeof proto.chat==='function'&&!proto._xenoChatHooked){
                proto._xenoChatHooked=!0;
                const _origChat=proto.chat;
                const _origAb1=proto.startAbility1;
                const _origAb2=proto.startAbility2;
                if(typeof _origAb1==='function'){
                    proto.startAbility1=function(...args){
                        this._xenoAbilityChat=!0;
                        try{return _origAb1.apply(this,args)}finally{this._xenoAbilityChat=!1}
                    };
                }
                if(typeof _origAb2==='function'){
                    proto.startAbility2=function(...args){
                        this._xenoAbilityChat=!0;
                        try{return _origAb2.apply(this,args)}finally{this._xenoAbilityChat=!1}
                    };
                }
                const _invokeChatTracked=(ent,args)=>{
                    const targetHole=ent&&ent.hole;
                    const ownHud=ent&&ent.HUD;
                    const holeHud=targetHole&&targetHole.HUD;
                    const ownPre=(ownHud&&ownHud.children)?ownHud.children.length:0;
                    const holePre=(holeHud&&holeHud.children)?holeHud.children.length:0;
                    const r=_origChat.apply(ent,args);
                    try{
                        const tagFrom=(hud,startIdx)=>{
                            if(!hud||!hud.children)return;
                            for(let i=Math.max(0,startIdx);i<hud.children.length;i++){
                                const ch=hud.children[i];
                                if(_xenoIsChatBubbleNode(ch)){
                                    ch._xenoIsChatBubble=!0;
                                    ch._xenoChatOwner=ent;
                                    if(xeno.v1UiEnabled)_xenoSyncV1ChatBubble(ch,ent);
                                }
                            }
                        };
                        if(ownHud&&ownHud.children&&ownHud.children.length>ownPre)tagFrom(ownHud,ownPre);
                        if(holeHud&&holeHud.children&&holeHud.children.length>holePre){
                            tagFrom(holeHud,holePre);
                            if(CAPS.hideWorld&&xeno.hideWorldEnabled&&xenoIsLocalPlayerEntity(ent)){
                                if(targetHole.container)targetHole.container.visible=!0;
                                holeHud.visible=!0;
                            }
                        }
                    }catch(e){}
                    return r;
                };
                proto.chat=function(msg){
                    if(CAPS.chatTrans&&xeno.inboundTransEnabled&&!this._xenoAbilityChat&&typeof msg==='string'){
                        const g=getGame();
                        const isSelf=!!(g&&g.player&&this===g.player);
                        const trimmed=msg.trim();
                        if(!isSelf&&trimmed){
                            const tl=xeno.inboundLang||'en';
                            const cacheKey=tl+'\0'+trimmed;
                            if(_xenoTransCache.has(cacheKey)){
                                return _invokeChatTracked(this,[_xenoTransCache.get(cacheKey)]);
                            }
                            const self=this;
                            const transPromise=xenoTranslate(trimmed,tl);
                            self._xenoChatQueue=(self._xenoChatQueue||Promise.resolve()).then(async()=>{
                                const translated=await transPromise;
                                const hudTarget=(self.hole&&CP_ENT.holeVis&&!self[CP_ENT.holeVis])?self.hole:self;
                                if(self.spawned!==!1&&!self.destroyed&&hudTarget&&hudTarget.spawned!==!1&&hudTarget.HUD&&!hudTarget.HUD.destroyed){
                                    const out=(translated&&translated.trim())?translated.trim():msg;
                                    _invokeChatTracked(self,[out]);
                                }
                            }).catch(()=>{});
                            return this;
                        }
                    }
                    return _invokeChatTracked(this,arguments);
                };
            }
        }else if(CAPS.skin&&val.type==='ability'){
            _xenoHookOwnerPosProto(proto);
            const fbFn=CP_SKIN.fbPathFn;
            if(fbFn&&typeof val[fbFn]==='function'&&'skin'in val){
                _xenoHookFireballProto(proto);
            }
            if(SPEC_REFS.abilEnum&&val.species===SPEC_REFS.abilEnum.fire_tornado){
                _xenoHookTornadoProto(proto);
            }
            if(SPEC_REFS.abilEnum&&val.species===SPEC_REFS.abilEnum.sinkhole){
                _xenoHookSinkholeProto(proto);
            }
        }
        _xenoWrapUpdateProto(proto);
    }else if(!proto._xenoUpdateWrapped&&typeof val.update==='function'){
        _xenoWrapUpdateProto(proto);
    }
}

let updateSliderVisualsById=null;

const XENO_TRANSLATIONS={
    en:{
        nav_general:'General',nav_graphics:'Graphics',nav_movement:'Movement',nav_misc:'Misc',
        nav_keybinds:'Keybinds',nav_config:'Config',
        h_general:'General',h_graphics:'Visual Overrides',h_movement:'Movement',h_misc:'Misc',
        h_keybinds:'System Binds',h_config:'Configuration',
        t_zoom:'Custom Zoom',d_zoom:'Zoom farther out or in past the normal limit',
        t_zoomlvl:'Zoom Level',d_zoomlvl:'FOV zoom multiplier (0.5x to 3.0x)',lbl_multiplier:'Multiplier',
        t_alldragons:'All Dragons',d_alldragons:'Turn every animal sprite into the classic dragon',
        t_skinchanger:'Skin Changer',d_skinchanger:'Equip any skin on your current animal (client-side)',
        lbl_skin_default:'Default',lbl_skin_nospawn:'Default (Not In Game)',
        t_perf:'Performance Mode',d_perf:'Disable lightning, bubbles, terrain details, and name shadows for higher FPS',
        t_hideworld:'Hide World',d_hideworld:'Hide map terrain and fill the background with your picked color',
        t_turnspeed:'Turn Speed',d_turnspeed:'Override how fast your animal turns and pick a turn curve',
        t_turnintensity:'Turnspeed Intensity',d_turnintensity:'How fast your animal turns (degrees/sec)',lbl_intensity:'Intensity',
        t_outbound:'Outbound Translation',d_outbound:'Auto-translate your chat messages before sending',
        t_inbound:'Inbound Translation',d_inbound:'Auto-translate incoming chat from other players',
        t_hidepanel:'Hide Panel',t_togglezoom:'Toggle Zoom',t_toggleturn:'Toggle Turn Speed',
        t_togglehide:'Toggle Hide World',t_toggledragons:'Toggle All Dragons',t_toggleperf:'Toggle Performance Mode',
        t_language:'Language',d_language:'Menu language',
        t_hideopenbtn:'Hide Watermark Button',d_hideopenbtn:'Hide the floating X button in the corner when the panel is closed',
        t_showwins:'Show Wins',d_showwins:'Show 1v1 win counts under player names outside arenas',
        t_oppresbar:'Show Opponent Resource Bar',d_oppresbar:'Show an estimated water/lava/energy bar under your 1v1 opponent\'s HP bar',
        t_showhole:'Show Hole Animals',d_showhole:'See animals hiding inside holes',
        t_showunderwater:'Show Underwater Animals',d_showunderwater:'See animals diving underwater',
        t_top1dot:'Top 1 Dot',d_top1dot:'Show #1 player as a big gold dot on your minimap',
        t_turnwithmlock:'Turn w/ MLock',d_turnwithmlock:'Keep aiming and turning while movement lock is on',
        t_antikick:'Anti-Kick',d_antikick:'Send a tiny keep-alive aim update every 45s to help stop AFK kicks',
        t_hidemenu:'Main Menu [M]',d_hidemenu:'Press M to open/close the main menu in-game, or hide it before spawning',
        t_v1assets:'V1 Assets',d_v1assets:'Use classic Season 1 sprites for coconut, seaweed, kelp, arctic nut, conch, lilypad, raspberry, starfish, and watermelon',
        t_v1ui:'V1 UI',d_v1ui:'Use classic Season 1 styling for the in-game HUD',
        btn_save:'Save Configuration',btn_reset:'Reset Defaults',
    },
    ru:{
        nav_general:'Основное',nav_graphics:'Графика',nav_movement:'Движение',nav_misc:'Разное',
        nav_keybinds:'Клавиши',nav_config:'Настройки',
        h_general:'Основное',h_graphics:'Визуальные настройки',h_movement:'Движение',h_misc:'Разное',
        h_keybinds:'Системные клавиши',h_config:'Конфигурация',
        t_zoom:'Масштаб',d_zoom:'Отдаляй или приближай камеру сверх обычного лимита',
        t_zoomlvl:'Уровень масштаба',d_zoomlvl:'Множитель обзора (0.5x – 3.0x)',lbl_multiplier:'Множитель',
        t_alldragons:'Все Драконы',d_alldragons:'Заменяет модель всех животных на классического дракона',
        t_skinchanger:'Смена скина',d_skinchanger:'Ставит любой скин на твое животное (видно только тебе)',
        lbl_skin_default:'По умолчанию',lbl_skin_nospawn:'По умолчанию (вне игры)',
        t_perf:'Режим производительности',d_perf:'Убирает молнии, пузыри, детали карты и тени ников для большего FPS',
        t_hideworld:'Скрыть мир',d_hideworld:'Убирает карту и заливает фон выбранным цветом',
        t_turnspeed:'Скорость поворота',d_turnspeed:'Меняет скорость разворота и плавность кривой',
        t_turnintensity:'Интенсивность поворота',d_turnintensity:'Скорость разворота (градусов/сек)',lbl_intensity:'Интенсивность',
        t_outbound:'Исходящий перевод',d_outbound:'Автоперевод твоих сообщений перед отправкой в чат',
        t_inbound:'Входящий перевод',d_inbound:'Автоперевод сообщений других игроков в чате',
        t_hidepanel:'Скрыть панель',t_togglezoom:'Масштаб',t_toggleturn:'Скорость поворота',
        t_togglehide:'Скрыть мир',t_toggledragons:'Все Драконы',t_toggleperf:'Режим производительности',
        t_language:'Язык',d_language:'Язык меню',
        t_hideopenbtn:'Скрыть кнопку XENO',d_hideopenbtn:'Прячет кнопку X в углу, когда панель закрыта',
        t_showwins:'Показать победы',d_showwins:'Показывает победы 1v1 под никами вне арен',
        t_oppresbar:'Ресурс соперника',d_oppresbar:'Тонкая шкала воды/лавы/энергии под полосой HP соперника в 1v1',
        t_showhole:'Животные в норах',d_showhole:'Видно животных, спрятавшихся в норах',
        t_showunderwater:'Животные под водой',d_showunderwater:'Видно животных, нырнувших под воду',
        t_top1dot:'Точка Топ 1',d_top1dot:'Большая золотая точка для топ-1 игрока на миникарте',
        t_turnwithmlock:'Поворот при MLock',d_turnwithmlock:'Позволяет целиться и крутиться с включенным MLock',
        t_antikick:'Анти-кик',d_antikick:'Каждые 45с шлет микро-обновление прицела против AFK-кика',
        t_hidemenu:'Главное меню [M]',d_hidemenu:'Нажми M в игре, чтобы открыть/закрыть главное меню, или скроет его до спавна',
        t_v1assets:'Ассеты V1',d_v1assets:'Классические спрайты 1-го сезона для кокоса, водорослей, ламинарии, арктического ореха, ракушки, кувшинки, малины, морской звезды и арбуза',
        t_v1ui:'Интерфейс V1',d_v1ui:'Классический стиль 1-го сезона для внутриигрового HUD',
        btn_save:'Сохранить',btn_reset:'Сбросить',
    },
    tr:{
        nav_general:'Genel',nav_graphics:'Grafik',nav_movement:'Hareket',nav_misc:'Diğer',
        nav_keybinds:'Tuşlar',nav_config:'Ayarlar',
        h_general:'Genel',h_graphics:'Görsel Ayarlar',h_movement:'Hareket',h_misc:'Diğer',
        h_keybinds:'Sistem Tuşları',h_config:'Yapılandırma',
        t_zoom:'Özel Zoom',d_zoom:'Normal sınırın ötesinde yakınlaştır veya uzaklaştır',
        t_zoomlvl:'Zoom Seviyesi',d_zoomlvl:'Kamera zoom çarpanı (0.5x – 3.0x)',lbl_multiplier:'Çarpan',
        t_alldragons:'Tüm Ejderhalar',d_alldragons:'Tüm hayvanları klasik ejderha görünümüne çevirir',
        t_skinchanger:'Görünüm Değiştirici',d_skinchanger:'Hayvanına istediğin skini uygular (sadece sende görünür)',
        lbl_skin_default:'Varsayılan',lbl_skin_nospawn:'Varsayılan (Oyunda Değil)',
        t_perf:'Performans Modu',d_perf:'Daha yüksek FPS için şimşek, baloncuk, arazi detayı ve isim gölgelerini kapatır',
        t_hideworld:'Dünyayı Gizle',d_hideworld:'Haritayı gizler ve arka planı seçtiğin renkle doldurur',
        t_turnspeed:'Dönüş Hızı',d_turnspeed:'Hayvanın dönüş hızını ve dönüş eğrisini ayarlar',
        t_turnintensity:'Dönüş Yoğunluğu',d_turnintensity:'Dönüş hızı (derece/sn)',lbl_intensity:'Yoğunluk',
        t_outbound:'Giden Çeviri',d_outbound:'Sohbete gönderdiğin mesajları otomatik çevirir',
        t_inbound:'Gelen Çeviri',d_inbound:'Diğer oyuncuların sohbet mesajlarını otomatik çevirir',
        t_hidepanel:'Paneli Gizle',t_togglezoom:'Zoom',t_toggleturn:'Dönüş Hızı',
        t_togglehide:'Dünyayı Gizle',t_toggledragons:'Tüm Ejderhalar',t_toggleperf:'Performans Modu',
        t_language:'Dil',d_language:'Menü dili',
        t_hideopenbtn:'XENO Butonunu Gizle',d_hideopenbtn:'Panel kapalıyken köşedeki X butonunu gizler',
        t_showwins:'Galibiyetleri Göster',d_showwins:'1v1 arenalar dışında da isimlerin altında arena galibiyetlerini gösterir',
        t_oppresbar:'Rakip Kaynak Çubuğu',d_oppresbar:'1v1 arenada rakibin can çubuğunun altında tahmini su/lav/enerji çubuğu gösterir',
        t_showhole:'Delikteki Hayvanları Göster',d_showhole:'Deliklerin içine saklanan hayvanları görünür yapar',
        t_showunderwater:'Su Altındaki Hayvanları Göster',d_showunderwater:'Dalan hayvanları su altındayken görünür yapar',
        t_top1dot:'Top 1 Noktası',d_top1dot:'Mini haritada #1 oyuncuyu büyük altın nokta olarak gösterir',
        t_turnwithmlock:'MLock ile Dön',d_turnwithmlock:'Hareket kilidi açıkken nişan alıp dönmeni sağlar',
        t_antikick:'Anti-Kick',d_antikick:'AFK atılmasını önlemek için her 45 sn\'de bir ufak nişan güncellemesi yollar',
        t_hidemenu:'Ana Menü [M]',d_hidemenu:'Oyundayken ana menüyü açıp kapatmak için M\'ye bas (menüdeyken gizler)',
        t_v1assets:'V1 Varlıkları',d_v1assets:'Hindistan cevizi, deniz yosunu, su yosunu (kelp), arktik fındık, deniz kabuğu, nilüfer, ahududu, denizyıldızı ve karpuz için klasik 1. Sezon görünümlerini kullanır',
        t_v1ui:'V1 Arayüzü',d_v1ui:'Oyun içi HUD için klasik 1. Sezon görünümünü kullanır',
        btn_save:'Kaydet',btn_reset:'Sıfırla',
    },
    ar:{
        nav_general:'عام',nav_graphics:'جرافيكس',nav_movement:'حركة',nav_misc:'متنوع',
        nav_keybinds:'مفاتيح',nav_config:'إعدادات',
        h_general:'عام',h_graphics:'التعديلات البصرية',h_movement:'الحركة',h_misc:'متنوع',
        h_keybinds:'مفاتيح النظام',h_config:'التهيئة',
        t_zoom:'تكبير مخصص',d_zoom:'تكبير أو تصغير الكاميرا أبعد من الحد العادي',
        t_zoomlvl:'مستوى التكبير',d_zoomlvl:'معامل التقريب (0.5x إلى 3.0x)',lbl_multiplier:'معامل',
        t_alldragons:'كل التنانين',d_alldragons:'يحول شكل كل الحيوانات إلى التنين الكلاسيكي',
        t_skinchanger:'مغير المظهر',d_skinchanger:'يركب أي سكن على حيوانك الحالي (عندك فقط)',
        lbl_skin_default:'افتراضي',lbl_skin_nospawn:'افتراضي (خارج اللعبة)',
        t_perf:'وضع الأداء',d_perf:'يعطل البرق والفقاعات وتفاصيل الخريطة وظل الأسماء لزيادة FPS',
        t_hideworld:'إخفاء العالم',d_hideworld:'يخفي تضاريس الخريطة ويملأ الخلفية باللون المختار',
        t_turnspeed:'سرعة الدوران',d_turnspeed:'يتحكم بسرعة التفاف الحيوان ونوع المنحنى',
        t_turnintensity:'شدة الدوران',d_turnintensity:'سرعة الالتفاف (درجة/ثانية)',lbl_intensity:'شدة',
        t_outbound:'ترجمة الرسائل الصادرة',d_outbound:'يترجم رسائلك تلقائياً قبل إرسالها في الدردشة',
        t_inbound:'ترجمة الرسائل الواردة',d_inbound:'يترجم رسائل اللاعبين الآخرين في الدردشة تلقائياً',
        t_hidepanel:'إخفاء اللوحة',t_togglezoom:'التكبير',t_toggleturn:'سرعة الدوران',
        t_togglehide:'إخفاء العالم',t_toggledragons:'كل التنانين',t_toggleperf:'وضع الأداء',
        t_language:'اللغة',d_language:'لغة القائمة',
        t_hideopenbtn:'إخفاء زر XENO',d_hideopenbtn:'يخفي زر X العائم في الزاوية عند إغلاق اللوحة',
        t_showwins:'إظهار الانتصارات',d_showwins:'يعرض عدد انتصارات 1v1 تحت الأسماء خارج الساحات',
        t_oppresbar:'شريط موارد الخصم',d_oppresbar:'يعرض شريط ماء/حمم/طاقة تقديري أسفل شريط دم الخصم في 1v1',
        t_showhole:'إظهار حيوانات الجحور',d_showhole:'يُظهر الحيوانات المختبئة داخل الجحور',
        t_showunderwater:'إظهار الحيوانات تحت الماء',d_showunderwater:'يُظهر الحيوانات الغائصة تحت الماء',
        t_top1dot:'نقطة الأول',d_top1dot:'يضع نقطة ذهبية كبيرة لصاحب المركز #1 على الخريطة المصغرة',
        t_turnwithmlock:'الدوران مع القفل',d_turnwithmlock:'يسمح لك بالتصويب والدوران أثناء قفل الحركة',
        t_antikick:'منع الطرد',d_antikick:'يرسل تحديث تصويب بسيط كل 45 ثانية لمنع طرد AFK',
        t_hidemenu:'القائمة الرئيسية [M]',d_hidemenu:'اضغط M لفتح/إغلاق القائمة داخل اللعب أو إخفائها قبل الدخول',
        t_v1assets:'موارد V1',d_v1assets:'استخدام الأشكال الكلاسيكية للموسم الأول لجوز الهند والأعشاب البحرية وعشب البحر والجوْز القطبي والصدفة والزنبق والتوت ونجم البحر والبطيخ',
        t_v1ui:'واجهة V1',d_v1ui:'استخدام المظهر الكلاسيكي للموسم الأول لواجهة اللعب فقط',
        btn_save:'حفظ',btn_reset:'إعادة ضبط',
    },
    de:{
        nav_general:'Allgemein',nav_graphics:'Grafik',nav_movement:'Bewegung',nav_misc:'Sonstiges',
        nav_keybinds:'Tasten',nav_config:'Einstellungen',
        h_general:'Allgemein',h_graphics:'Visuelle Optionen',h_movement:'Bewegung',h_misc:'Sonstiges',
        h_keybinds:'Systembelegung',h_config:'Konfiguration',
        t_zoom:'Benutzerzoom',d_zoom:'Weiter raus- oder reinzoomen als im Standardlimit',
        t_zoomlvl:'Zoomstufe',d_zoomlvl:'Zoom-Multiplikator (0.5x bis 3.0x)',lbl_multiplier:'Multiplikator',
        t_alldragons:'Alle Drachen',d_alldragons:'Ersetzt jedes Tier-Sprite durch den klassischen Drachen',
        t_skinchanger:'Skin-Wechsler',d_skinchanger:'Rüstet jeden Skin für dein aktuelles Tier aus (nur bei dir sichtbar)',
        lbl_skin_default:'Standard',lbl_skin_nospawn:'Standard (Nicht im Spiel)',
        t_perf:'Leistungsmodus',d_perf:'Deaktiviert Blitze, Blasen, Kartendetails und Namensschatten für mehr FPS',
        t_hideworld:'Welt ausblenden',d_hideworld:'Blendet die Karte aus und füllt den Hintergrund mit deiner Farbe',
        t_turnspeed:'Drehgeschwindigkeit',d_turnspeed:'Passt Drehgeschwindigkeit und Drehkurve deines Tieres an',
        t_turnintensity:'Drehintensität',d_turnintensity:'Drehtempo (Grad/Sekunde)',lbl_intensity:'Intensität',
        t_outbound:'Ausgehende Übersetzung',d_outbound:'Übersetzt deine Chat-Nachrichten automatisch vor dem Senden',
        t_inbound:'Eingehende Übersetzung',d_inbound:'Übersetzt eingehende Chat-Nachrichten anderer Spieler',
        t_hidepanel:'Panel ausblenden',t_togglezoom:'Zoom',t_toggleturn:'Drehgeschwindigkeit',
        t_togglehide:'Welt ausblenden',t_toggledragons:'Alle Drachen',t_toggleperf:'Leistungsmodus',
        t_language:'Sprache',d_language:'Menüsprache',
        t_hideopenbtn:'XENO-Button ausblenden',d_hideopenbtn:'Versteckt den X-Button in der Ecke, wenn das Panel zu ist',
        t_showwins:'Siege anzeigen',d_showwins:'Zeigt 1v1-Siege unter Spielernamen auch außerhalb von Arenen',
        t_oppresbar:'Gegner-Ressourcenleiste',d_oppresbar:'Zeigt eine geschätzte Wasser-/Lava-/Energieleiste unter der HP-Leiste des 1v1-Gegners',
        t_showhole:'Tiere in Höhlen zeigen',d_showhole:'Macht Tiere in Höhlen sichtbar',
        t_showunderwater:'Unterwassertiere zeigen',d_showunderwater:'Macht tauchende Tiere unter Wasser sichtbar',
        t_top1dot:'Top-1-Punkt',d_top1dot:'Markiert Platz #1 mit einem großen Goldpunkt auf der Minimap',
        t_turnwithmlock:'Drehen mit MLock',d_turnwithmlock:'Weiter zielen und drehen, während Movement-Lock aktiv ist',
        t_antikick:'Anti-Kick',d_antikick:'Sendet alle 45s ein minimales Keep-Alive-Aim-Update gegen AFK-Kicks',
        t_hidemenu:'Hauptmenü [M]',d_hidemenu:'Drücke M zum Öffnen/Schließen des Hauptmenüs im Spiel (oder zum Ausblenden im Menü)',
        t_v1assets:'V1 Assets',d_v1assets:'Klassische Season-1-Sprites für Kokosnuss, Seetang, Kelp, Arktische Nuss, Muschel, Seerose, Himbeere, Seestern und Wassermelone verwenden',
        t_v1ui:'V1 UI',d_v1ui:'Klassisches Season-1-Design für das In-Game-HUD verwenden',
        btn_save:'Speichern',btn_reset:'Zurücksetzen',
    },
    fr:{
        nav_general:'Général',nav_graphics:'Graphismes',nav_movement:'Mouvement',nav_misc:'Divers',
        nav_keybinds:'Touches',nav_config:'Config',
        h_general:'Général',h_graphics:'Options visuelles',h_movement:'Mouvement',h_misc:'Divers',
        h_keybinds:'Touches système',h_config:'Configuration',
        t_zoom:'Zoom personnalisé',d_zoom:'Dézoomer ou zoomer au-delà de la limite normale',
        t_zoomlvl:'Niveau de zoom',d_zoomlvl:'Multiplicateur FOV (0.5x à 3.0x)',lbl_multiplier:'Multiplicateur',
        t_alldragons:'Tous les dragons',d_alldragons:'Remplace tous les animaux par le dragon classique',
        t_skinchanger:'Changeur de skin',d_skinchanger:'Équipe n\'importe quel skin sur ton animal (côté client)',
        lbl_skin_default:'Par défaut',lbl_skin_nospawn:'Par défaut (Hors jeu)',
        t_perf:'Mode performance',d_perf:'Coupe éclairs, bulles, détails du terrain et ombres des pseudos pour plus de FPS',
        t_hideworld:'Cacher le monde',d_hideworld:'Cache le terrain et remplit le fond avec la couleur choisie',
        t_turnspeed:'Vitesse de rotation',d_turnspeed:'Modifie la vitesse de rotation et sa courbe',
        t_turnintensity:'Intensité de rotation',d_turnintensity:'Vitesse de rotation (degrés/sec)',lbl_intensity:'Intensité',
        t_outbound:'Traduction sortante',d_outbound:'Traduit automatiquement tes messages avant envoi',
        t_inbound:'Traduction entrante',d_inbound:'Traduit automatiquement les messages des autres joueurs',
        t_hidepanel:'Cacher le panneau',t_togglezoom:'Zoom',t_toggleturn:'Vitesse rotation',
        t_togglehide:'Cacher monde',t_toggledragons:'Tous dragons',t_toggleperf:'Mode performance',
        t_language:'Langue',d_language:'Langue du menu',
        t_hideopenbtn:'Cacher le bouton XENO',d_hideopenbtn:'Cache le bouton flottant X quand le panneau est fermé',
        t_showwins:'Afficher les victoires',d_showwins:'Affiche les victoires 1v1 sous les pseudos hors arène',
        t_oppresbar:'Barre de ressource adverse',d_oppresbar:'Affiche une barre eau/lave/énergie estimée sous la barre de PV de l\'adversaire 1v1',
        t_showhole:'Animaux dans les trous',d_showhole:'Rend visibles les animaux cachés dans les trous',
        t_showunderwater:'Animaux sous l\'eau',d_showunderwater:'Rend visibles les animaux qui plongent sous l\'eau',
        t_top1dot:'Point Top 1',d_top1dot:'Affiche le joueur #1 avec un gros point doré sur la minicarte',
        t_turnwithmlock:'Tourner avec MLock',d_turnwithmlock:'Permet de viser et tourner même avec Movement Lock actif',
        t_antikick:'Anti-Kick',d_antikick:'Envoie une micro-mise à jour de visée toutes les 45s contre le kick AFK',
        t_hidemenu:'Menu principal [M]',d_hidemenu:'Appuie sur M pour ouvrir/fermer le menu en jeu, ou le cacher avant de spawn',
        t_v1assets:'Assets V1',d_v1assets:'Utiliser les sprites classiques de la Saison 1 pour noix de coco, algue, varech, noix arctique, conque, nénuphar, framboise, étoile de mer et pastèque',
        t_v1ui:'Interface V1',d_v1ui:'Utiliser le style classique de la Saison 1 pour le HUD en jeu',
        btn_save:'Sauvegarder',btn_reset:'Réinitialiser',
    },
    es:{
        nav_general:'General',nav_graphics:'Gráficos',nav_movement:'Movimiento',nav_misc:'Otros',
        nav_keybinds:'Teclas',nav_config:'Config',
        h_general:'General',h_graphics:'Opciones visuales',h_movement:'Movimiento',h_misc:'Otros',
        h_keybinds:'Teclas del sistema',h_config:'Configuración',
        t_zoom:'Zoom personalizado',d_zoom:'Aleja o acerca la cámara más allá del límite normal',
        t_zoomlvl:'Nivel de zoom',d_zoomlvl:'Multiplicador de campo de visión (0.5x a 3.0x)',lbl_multiplier:'Multiplicador',
        t_alldragons:'Todos los dragones',d_alldragons:'Cambia el sprite de todos los animales al dragón clásico',
        t_skinchanger:'Cambiador de skin',d_skinchanger:'Equipa cualquier skin a tu animal actual (solo local)',
        lbl_skin_default:'Predeterminado',lbl_skin_nospawn:'Predeterminado (Fuera de partida)',
        t_perf:'Modo rendimiento',d_perf:'Desactiva rayos, burbujas, detalles del mapa y sombras de nombres para más FPS',
        t_hideworld:'Ocultar mundo',d_hideworld:'Oculta el mapa y rellena el fondo con el color que elijas',
        t_turnspeed:'Velocidad de giro',d_turnspeed:'Cambia qué tan rápido gira tu animal y la curva de giro',
        t_turnintensity:'Intensidad de giro',d_turnintensity:'Velocidad de giro (grados/seg)',lbl_intensity:'Intensidad',
        t_outbound:'Traducción saliente',d_outbound:'Traduce tus mensajes del chat automáticamente antes de enviar',
        t_inbound:'Traducción entrante',d_inbound:'Traduce automáticamente el chat de otros jugadores',
        t_hidepanel:'Ocultar panel',t_togglezoom:'Zoom',t_toggleturn:'Velocidad giro',
        t_togglehide:'Ocultar mundo',t_toggledragons:'Todos dragones',t_toggleperf:'Modo rendimiento',
        t_language:'Idioma',d_language:'Idioma del menú',
        t_hideopenbtn:'Ocultar botón XENO',d_hideopenbtn:'Oculta el botón flotante X cuando el panel está cerrado',
        t_showwins:'Mostrar victorias',d_showwins:'Muestra victorias 1v1 bajo los nombres fuera de arenas',
        t_oppresbar:'Barra de recurso del rival',d_oppresbar:'Muestra una barra estimada de agua/lava/energía bajo la barra de vida del rival en 1v1',
        t_showhole:'Mostrar animales en madrigueras',d_showhole:'Deja ver a los animales escondidos en madrigueras',
        t_showunderwater:'Mostrar animales bajo el agua',d_showunderwater:'Deja ver a los animales buceando bajo el agua',
        t_top1dot:'Punto Top 1',d_top1dot:'Marca al jugador #1 con un punto dorado grande en el minimapa',
        t_turnwithmlock:'Girar con MLock',d_turnwithmlock:'Te deja seguir apuntando y girando con el bloqueo de movimiento activo',
        t_antikick:'Anti-Kick',d_antikick:'Envía una micro-actualización de mira cada 45s para evitar kick por AFK',
        t_hidemenu:'Menú principal [M]',d_hidemenu:'Pulsa M para abrir/cerrar el menú en partida, u ocultarlo antes de entrar',
        t_v1assets:'Recursos V1',d_v1assets:'Usar sprites clásicos de la Temporada 1 para coco, alga, kelp, nuez ártica, caracola, nenúfar, frambuesa, estrella de mar y sandía',
        t_v1ui:'Interfaz V1',d_v1ui:'Usar el estilo clásico de la Temporada 1 para el HUD dentro de la partida',
        btn_save:'Guardar',btn_reset:'Restablecer',
    },
};

function applyXenoLang(){
    const lang=xeno.currentLang||'en';
    const T=XENO_TRANSLATIONS[lang]||XENO_TRANSLATIONS['en'];
    const gui=_xenoById('xeno-gui');
    if(!gui)return;

    
    const contentArea=gui.querySelector('.content-area');
    if(contentArea){
        contentArea.dir=lang==='ar'?'rtl':'ltr';
        contentArea.style.textAlign=lang==='ar'?'right':'';
    }

    
    const navMap={general:'nav_general',graphics:'nav_graphics',movement:'nav_movement',misc:'nav_misc',keybinds:'nav_keybinds',config:'nav_config'};
    gui.querySelectorAll('.nav-btn[data-target]').forEach(btn=>{
        const k=navMap[btn.dataset.target];
        if(k){const span=btn.querySelector('.nav-text');if(span)span.textContent=T[k];}
    });

    
    gui.querySelectorAll('.nav-item[data-target]').forEach(item=>{
        const k=navMap[item.dataset.target];
        if(k)item.textContent=T[k];
    });

    
    const paneHeaders={general:'h_general',graphics:'h_graphics',movement:'h_movement',misc:'h_misc',keybinds:'h_keybinds',config:'h_config'};
    Object.keys(paneHeaders).forEach(id=>{
        const pane=gui.querySelector('#'+id+' .header h1');
        if(pane)pane.textContent=T[paneHeaders[id]];
    });

    
    const boxMap=[
        {id:'xeno-toggle-zoom',       t:'t_zoom',       d:'d_zoom'},
        {id:'xeno-slider-zoom',       t:'t_zoomlvl',    d:'d_zoomlvl'},
        {id:'xeno-toggle-skinchanger',t:'t_skinchanger',d:'d_skinchanger'},
        {id:'xeno-toggle-alldragons', t:'t_alldragons', d:'d_alldragons'},
        {id:'xeno-toggle-perf',       t:'t_perf',       d:'d_perf'},
        {id:'xeno-toggle-hideworld',  t:'t_hideworld',  d:'d_hideworld'},
        {id:'xeno-toggle-turnspeed',  t:'t_turnspeed',  d:'d_turnspeed'},
        {id:'xeno-slider-turnspeed',  t:'t_turnintensity',d:'d_turnintensity'},
        {id:'xeno-toggle-outbound',   t:'t_outbound',   d:'d_outbound'},
        {id:'xeno-toggle-inbound',    t:'t_inbound',    d:'d_inbound'},
        {id:'xeno-dropdown-lang',     t:'t_language',   d:'d_language'},
        {id:'xeno-toggle-hideopenbtn',t:'t_hideopenbtn',d:'d_hideopenbtn'},
        {id:'xeno-toggle-showwins',   t:'t_showwins',   d:'d_showwins'},
        {id:'xeno-toggle-oppresbar',  t:'t_oppresbar',  d:'d_oppresbar'},
        {id:'xeno-toggle-showholeanimals',t:'t_showhole',d:'d_showhole'},
        {id:'xeno-toggle-showunderwateranimals',t:'t_showunderwater',d:'d_showunderwater'},
        {id:'xeno-toggle-top1dot',    t:'t_top1dot',    d:'d_top1dot'},
        {id:'xeno-toggle-turnwithmlock',t:'t_turnwithmlock',d:'d_turnwithmlock'},
        {id:'xeno-toggle-antikick',   t:'t_antikick',   d:'d_antikick'},
        {id:'xeno-toggle-hidemenu',   t:'t_hidemenu',   d:'d_hidemenu'},
        {id:'xeno-toggle-v1assets',   t:'t_v1assets',   d:'d_v1assets'},
        {id:'xeno-toggle-v1ui',       t:'t_v1ui',       d:'d_v1ui'},
    ];
    boxMap.forEach(({id,t,d})=>{
        const el=gui.querySelector('#'+id);
        if(!el)return;
        const box=el.closest('.setting-box');
        if(!box)return;
        const titleEl=box.querySelector('.setting-info .title');
        const descEl=box.querySelector('.setting-info .desc');
        if(titleEl&&T[t])titleEl.textContent=T[t];
        if(descEl&&T[d])descEl.textContent=T[d];
    });
    xenoRefreshSkinDropdown();

    
    const zoomSlider=gui.querySelector('#xeno-slider-zoom .slider-data>span');
    if(zoomSlider)zoomSlider.textContent=T.lbl_multiplier;
    const turnSlider=gui.querySelector('#xeno-slider-turnspeed .slider-data>span');
    if(turnSlider)turnSlider.textContent=T.lbl_intensity;

    
    const bindMap={keyHidePanel:'t_hidepanel',keyZoom:'t_togglezoom',keyTurnSpeed:'t_toggleturn',keyHideWorld:'t_togglehide',keyAllDragons:'t_toggledragons',keyPerfMode:'t_toggleperf'};
    gui.querySelectorAll('.keybind-btn[data-bind]').forEach(btn=>{
        const k=bindMap[btn.dataset.bind];
        if(!k)return;
        const box=btn.closest('.setting-box');
        if(!box)return;
        const titleEl=box.querySelector('.setting-info .title');
        if(titleEl&&T[k])titleEl.textContent=T[k];
    });

    
    const saveBtn=gui.querySelector('#xeno-btn-save');
    const resetBtn=gui.querySelector('#xeno-btn-reset');
    if(saveBtn)saveBtn.textContent=T.btn_save;
    if(resetBtn)resetBtn.textContent=T.btn_reset;
    
}

function buildGUI(){
    if(!document.body){
        document.addEventListener('DOMContentLoaded', buildGUI, {once:!0});
        return;
    }
    if(_xenoById('xeno-gui'))return;

    _xenoHostEl=document.getElementById('xeno-host')||document.createElement('div');
    _xenoHostEl.id='xeno-host';
    if(!_xenoHostEl.parentNode)document.body.appendChild(_xenoHostEl);
    _xenoShadowRoot=_xenoHostEl.shadowRoot||_xenoHostEl.attachShadow({mode:'open'});

    const styleEl=document.createElement('style');
    styleEl.id='xeno-v2-style';
    styleEl.textContent=__XENO_GUI_CSS__;
    _xenoShadowRoot.appendChild(styleEl);

    const tempDiv=document.createElement('div');
    tempDiv.innerHTML=__XENO_GUI_HTML__;
    const _introLogoEl=tempDiv.querySelector('#intro-logo');
    if(_introLogoEl&&XENO_MENU_LOGO_SRC)_introLogoEl.src=XENO_MENU_LOGO_SRC;
    while(tempDiv.firstChild){
        _xenoShadowRoot.appendChild(tempDiv.firstChild);
    }

    const gui=_xenoById('xeno-gui');
    if(!gui)return;
    const openFab=_xenoById('open-fab');
    const closeBtn=_xenoById('close-btn');
    const viewPanes=_xenoQSA('#xeno-gui .view-pane');
    const navBtns=_xenoQSA('#xeno-gui .nav-btn');
    const dropdownLists=_xenoQSA('#xeno-gui .dropdown-list');
    const mobileNavHeadSpan=_xenoQS('#xeno-gui .mobile-nav .dropdown-head span');

    let isListeningForKeybind=false;
    let activeKeybindBtn=null;
    let currentTranslateX=0, currentTranslateY=0;
    let initialTranslateX=0, initialTranslateY=0;
    let startX=0, startY=0;
    let dragRaf=null, resizeTimer=null;
    let maxX=0, maxY=0;

    const updateBounds=()=>{
        const guiWidth=(gui&&gui.offsetWidth)||900;
        const guiHeight=(gui&&gui.offsetHeight)||560;
        maxX=Math.max(0, (window.innerWidth-guiWidth)/2);
        maxY=Math.max(0, (window.innerHeight-guiHeight)/2);
    };

    updateSliderVisualsById=(wrapper, val)=>{
        if(!wrapper)return;
        const min=parseFloat(wrapper.dataset.min);
        const max=parseFloat(wrapper.dataset.max);
        const step=parseFloat(wrapper.dataset.step);
        const input=wrapper.querySelector('.slider-input');
        const fill=wrapper.querySelector('.slider-fill');
        const knob=wrapper.querySelector('.slider-knob');
        const clamped=Math.max(min, Math.min(max, val));
        const percentage=Math.max(0, Math.min(1, (clamped-min)/(max-min)));
        if(fill)fill.style.transform=`scaleX(${percentage})`;
        if(knob){
            knob.style.left=`${(percentage*100).toFixed(4)}%`;
            knob.style.transform='translate3d(-6px, -3px, 0) rotate(45deg)';
        }
        if(input)input.value=(step%1!==0)?clamped.toFixed(1):Math.round(clamped);
    };

    const initializeSliders=()=>{
        const sliderZoom=_xenoById('xeno-slider-zoom');
        if(sliderZoom)updateSliderVisualsById(sliderZoom, xeno.zoomLevel);
        const sliderTurn=_xenoById('xeno-slider-turnspeed');
        if(sliderTurn)updateSliderVisualsById(sliderTurn, xeno.turnSpeed);
    };

    const switchTab=(viewId)=>{
        viewPanes.forEach(v=>v.classList.remove('active'));
        navBtns.forEach(n=>n.classList.remove('active'));
        const target=_xenoById(viewId);
        if(target)target.classList.add('active');
        const desktopNav=_xenoQS(`#xeno-gui .nav-btn[data-target="${viewId}"]`);
        if(desktopNav)desktopNav.classList.add('active');
        const mobileItem=_xenoQS(`#xeno-gui .nav-item[data-target="${viewId}"]`);
        if(mobileNavHeadSpan&&mobileItem)mobileNavHeadSpan.innerText=mobileItem.innerText;
        if(viewId==='graphics'){
            if(CAPS.skin&&xeno.skinChangerEnabled)xenoEnsureCatalogLoaded();
            xenoRefreshSkinDropdown();
        }
        initializeSliders();
    };

    const introBg=_xenoById('intro-bg');
    const introText=_xenoById('intro-text');
    if(introBg&&!_xenoById('intro-version')){
        const iv=document.createElement('div');
        iv.id='intro-version';
        iv.textContent='XENO MODPACK v'+XENO_VERSION;
        introBg.appendChild(iv);
    }
    let introDone=!(introBg&&introText);

    const syncOpenFab=()=>{
        if(!openFab)return;
        const guiHidden=gui.classList.contains('hidden');
        const hideFab=!introDone||!guiHidden||(!xenoIsMobile()&&!!xeno.hideOpenBtn);
        openFab.classList.toggle('hidden', hideFab);
    };

    const toggleGui=()=>{
        const isHidden=gui.classList.contains('hidden');
        if(isHidden){
            gui.classList.remove('hidden');
            gui.style.transform=`translate3d(${currentTranslateX}px, ${currentTranslateY}px, 0) scale(1)`;
            gui.style.opacity='1';
            gui.style.pointerEvents='auto';
            if(xeno.skinChangerEnabled)xenoEnsureCatalogLoaded();
            xenoRefreshSkinDropdown();
            initializeSliders();
        }else{
            gui.classList.add('hidden');
            gui.style.transform=`translate3d(${currentTranslateX}px, ${currentTranslateY+30}px, 0) scale(0.96)`;
            gui.style.opacity='0';
            gui.style.pointerEvents='none';
        }
        syncOpenFab();
    };

    

    if(openFab){
        openFab.addEventListener('click',e=>{
            e.stopPropagation();
            if(openFab.classList.contains('hidden')||!gui.classList.contains('hidden'))return;
            toggleGui();
        });
    }
    if(closeBtn){
        closeBtn.addEventListener('click',e=>{
            e.stopPropagation();
            if(gui.classList.contains('hidden'))return;
            toggleGui();
        });
    }

    updateBounds();
    initializeSliders();

    if(introBg&&introText){
        const introBar=_xenoById('intro-bar-fill');
        const introStatus=_xenoById('intro-status');
        const introPct=_xenoById('intro-pct');
        const setBarVisual=(pct)=>{
            const clamped=Math.max(0,Math.min(100,pct));
            if(introBar)introBar.style.transform=`scaleX(${(clamped/100).toFixed(4)})`;
            if(introPct)introPct.textContent=Math.round(clamped)+'%';
        };
        const setStatus=(label)=>{
            if(introStatus)introStatus.textContent=label;
        };

        const checkDefs=[
            {
                pending:'VERIFYING CONFIG',
                pct:16,
                run:()=>{
                    let ok=!1;
                    try{
                        const cfgOk=!!(JSON.parse(JSON.stringify(xeno))&&XENO_DEFAULTS);
                        const fnsOk=typeof buildGUI==='function'&&typeof applyXenoLang==='function'&&typeof getGame==='function';
                        ok=!!(cfgOk&&fnsOk&&XENO_VERSION);
                    }catch(e){}
                    return ok?'CONFIG VERIFIED':'CONFIG WARN';
                }
            },
            {
                pending:'VERIFYING STYLES',
                pct:34,
                run:()=>{
                    let ok=!1;
                    try{
                        const cssOk=!!(styleEl&&styleEl.textContent&&(!styleEl.sheet||styleEl.sheet.cssRules.length>10));
                        ok=!!(cssOk&&_xenoShadowRoot&&gui);
                    }catch(e){}
                    return ok?'STYLES VERIFIED':'STYLES WARN';
                }
            },
            {
                pending:'VERIFYING BINDS',
                pct:52,
                run:()=>{
                    let btnCount=0, btnsOk=!0;
                    try{
                        const navs=gui.querySelectorAll('.nav-btn');
                        const toggles=gui.querySelectorAll('.mono-toggle');
                        const sliders=gui.querySelectorAll('.mono-slider-wrapper');
                        const drops=gui.querySelectorAll('.mono-dropdown');
                        const binds=gui.querySelectorAll('.keybind-btn[data-bind]');
                        const acts=gui.querySelectorAll('#xeno-btn-save, #xeno-btn-reset, #close-btn');
                        btnCount=navs.length+toggles.length+sliders.length+drops.length+binds.length+acts.length+(openFab?1:0);
                        let bindsOk=!0;
                        binds.forEach(b=>{if(!(b.dataset.bind in xeno))bindsOk=!1;});
                        let slidersOk=!0;
                        sliders.forEach(s=>{if(!s.querySelector('input.slider-input')||!s.querySelector('.slider-fill'))slidersOk=!1;});
                        const handlersOk=typeof syncAllToggles==='function'&&typeof syncAllKeybindButtons==='function'&&typeof syncAllDropdowns==='function'&&typeof initializeSliders==='function';
                        btnsOk=navs.length>=6&&toggles.length>=10&&acts.length>=3&&bindsOk&&slidersOk&&handlersOk;
                    }catch(e){btnsOk=!1;}
                    return btnsOk?`BINDS VERIFIED (${btnCount})`:'BINDS WARN';
                }
            },
            {
                pending:'VERIFYING HOOKS',
                pct:70,
                run:()=>{
                    let activeCaps=0, totalCaps=0, modOk=!0;
                    try{
                        const capVals=Object.values(CAPS||{});
                        totalCaps=capVals.length;
                        activeCaps=capVals.filter(Boolean).length;
                        const hooksOk=typeof xenoApplyHideWorld==='function'&&typeof xenoTryCameraHook==='function'&&typeof xenoTryNetHook==='function'&&typeof xenoTryMovLockHook==='function';
                        modOk=totalCaps>0&&hooksOk;
                    }catch(e){modOk=!1;}
                    return modOk?`HOOKS VERIFIED (${activeCaps}/${totalCaps})`:'HOOKS PARTIAL';
                }
            },
            {
                pending:'VERIFYING ADBLOCK',
                pct:86,
                run:()=>{
                    let adOk=!0;
                    try{
                        adOk=!!(window.nitroAds&&window.scalibur&&SPEC_REFS&&SKIN_REFS);
                    }catch(e){adOk=!1;}
                    return adOk?'ADBLOCK VERIFIED':'ADBLOCK PARTIAL';
                }
            },
            {
                pending:'VERIFYING MENU',
                pct:100,
                run:()=>{
                    let menuOk=!0;
                    try{
                        if(typeof xenoInitMainMenu==='function')xenoInitMainMenu();
                        else if(typeof xenoSyncMainMenu==='function')xenoSyncMainMenu();
                        menuOk=!!(document.getElementById('xeno-menu-theme-style')&&XENO_MENU_LOGO_SRC);
                    }catch(e){menuOk=!1;}
                    return menuOk?'READY':'MENU WARN';
                }
            }
        ];

        const rawDurs=checkDefs.map(()=>300+Math.random()*300);
        const settleMs=300+Math.random()*200;
        const startLagMs=90;
        let cumTime=0;
        let prevPct=0;
        const steps=checkDefs.map((def,idx)=>{
            const dur=rawDurs[idx];
            const start=cumTime;
            cumTime+=dur;
            const sPct=prevPct;
            prevPct=def.pct;
            return {
                pending:def.pending,
                run:def.run,
                dur,
                start,
                end:cumTime,
                startPct:sPct,
                endPct:def.pct,
                started:!1,
                done:!1
            };
        });
        const totalStepsMs=cumTime;

        const finishIntroExit=()=>{
            introDone=!0;
            void introBg.offsetHeight;
            introBg.classList.add('phase-exit');
            gui.classList.remove('hidden');
            gui.style.pointerEvents='auto';
            syncOpenFab();
            const removeIntro=()=>{try{if(introBg.isConnected)introBg.remove();}catch(e){}};
            introBg.addEventListener('transitionend',(ev)=>{
                if(ev.target===introBg&&ev.propertyName==='transform')removeIntro();
            },{once:!0});
            setTimeout(removeIntro,940);
        };

        requestAnimationFrame(()=>{
            requestAnimationFrame(()=>{
                introBg.classList.add('phase-in');
                setBarVisual(0);
                setStatus(steps[0].pending);
                const startTs=performance.now()+startLagMs;
                const tickIntro=(now)=>{
                    const elapsed=now-startTs;
                    if(elapsed<0){
                        requestAnimationFrame(tickIntro);
                        return;
                    }
                    let curPct=100;
                    let activeStep=null;
                    for(let i=0;i<steps.length;i++){
                        const st=steps[i];
                        if(elapsed>=st.start&&!st.started){
                            st.started=!0;
                            setStatus(st.pending);
                        }
                        if(elapsed>=st.end&&!st.done){
                            st.done=!0;
                            const label=st.run();
                            setStatus(label);
                        }
                        if(elapsed<st.end){
                            activeStep=st;
                            const u=Math.max(0,Math.min(1,(elapsed-st.start)/st.dur));
                            const smoothU=0.55*u+0.45*(u*u*(3-2*u));
                            curPct=st.startPct+(st.endPct-st.startPct)*smoothU;
                            break;
                        }
                    }
                    setBarVisual(curPct);
                    if(elapsed>=totalStepsMs&&!activeStep){
                        setBarVisual(100);
                        introBg.classList.add('phase-done');
                        setStatus('XENO READY');
                        setTimeout(finishIntroExit,settleMs);
                        return;
                    }
                    requestAnimationFrame(tickIntro);
                };
                requestAnimationFrame(tickIntro);
            });
        });
    }else{
        introDone=!0;
        gui.classList.remove('hidden');
        gui.style.pointerEvents='auto';
        syncOpenFab();
    }

    window.addEventListener('resize', ()=>{
        clearTimeout(resizeTimer);
        resizeTimer=setTimeout(()=>{
            syncHideOpenBtnVisibility();
            syncOpenFab();
            if(gui.classList.contains('hidden'))return;
            updateBounds();
            if(currentTranslateX>maxX||currentTranslateX<-maxX||currentTranslateY>maxY||currentTranslateY<-maxY){
                currentTranslateX=Math.round(Math.max(-maxX, Math.min(maxX, currentTranslateX)));
                currentTranslateY=Math.round(Math.max(-maxY, Math.min(maxY, currentTranslateY)));
                initialTranslateX=currentTranslateX;
                initialTranslateY=currentTranslateY;
                gui.style.transform=`translate3d(${currentTranslateX}px, ${currentTranslateY}px, 0) scale(1)`;
            }
            initializeSliders();
        }, 100);
    });

    const dragGui=(e)=>{
        const {clientX, clientY}=e;
        if(dragRaf)cancelAnimationFrame(dragRaf);
        dragRaf=requestAnimationFrame(()=>{
            const proposedX=initialTranslateX+(clientX-startX);
            const proposedY=initialTranslateY+(clientY-startY);
            currentTranslateX=Math.round(Math.max(-maxX, Math.min(maxX, proposedX)));
            currentTranslateY=Math.round(Math.max(-maxY, Math.min(maxY, proposedY)));
            gui.style.transform=`translate3d(${currentTranslateX}px, ${currentTranslateY}px, 0) scale(1)`;
        });
    };

    const stopDragGui=()=>{
        if(dragRaf)cancelAnimationFrame(dragRaf);
        document.removeEventListener('pointermove', dragGui);
        document.removeEventListener('pointerup', stopDragGui);
        initialTranslateX=currentTranslateX;
        initialTranslateY=currentTranslateY;
        gui.style.transition='transform 0.4s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.3s ease-out';
    };

    gui.addEventListener('pointerdown', e=>{
        if(e.target.closest('input, .mono-toggle, .slider-track, .dropdown-head, .dropdown-list, .action-btn, .nav-btn, .color-picker, .close-btn'))return;
        startX=e.clientX;
        startY=e.clientY;
        gui.style.transition='none';
        document.addEventListener('pointermove', dragGui);
        document.addEventListener('pointerup', stopDragGui);
    });

    const toggles=[
        {
            id: 'xeno-toggle-zoom',
            prop: 'zoomEnabled',
            action: (v)=>{
                if(v)xenoApplyZoom();
                else{
                    const _g=getGame();
                    if(_g?.settings?.rendering)_g.settings.rendering.zoom=1;
                    if(_g?.camera){
                        const res=_g?.loop?.resolution??1;
                        _g.camera.zoom=1*res;
                        if(_g.camera.target)_g.camera.target.zoom=1;
                        if(_g.camera.targetZoom!==undefined)_g.camera.targetZoom=1*res;
                    }
                }
            }
        },
        {
            id: 'xeno-toggle-skinchanger',
            prop: 'skinChangerEnabled',
            action: (v)=>{
                if(v)xenoEnsureCatalogLoaded();
                xenoRefreshSkinDropdown();
                xenoRefreshPlayerSkin();
            }
        },
        {
            id: 'xeno-toggle-alldragons',
            prop: 'allDragonsEnabled',
            action: (v)=>{}
        },
        {
            id: 'xeno-toggle-perf',
            prop: 'perfModeEnabled',
            action: (v)=>{
                const g=getGame();
                _xenoSyncRendererGc(g&&g.loop&&g.loop.renderer);
                for(const r of _xenoTrackedRivers){
                    if(!r||r.destroyed)continue;
                    _xenoSyncPerfEntity(r);
                }
            }
        },
        {
            id: 'xeno-toggle-hideworld',
            prop: 'hideWorldEnabled',
            action: (v)=>{xenoApplyHideWorld();}
        },
        {
            id: 'xeno-toggle-turnspeed',
            prop: 'turnSpeedEnabled',
            action: (v)=>{}
        },
        {
            id: 'xeno-toggle-hideopenbtn',
            prop: 'hideOpenBtn',
            action: (v)=>{syncOpenFab();}
        },
        {
            id: 'xeno-toggle-showwins',
            prop: 'showWinsEnabled',
            action: (v)=>{}
        },
        {
            id: 'xeno-toggle-oppresbar',
            prop: 'oppResourceBarEnabled',
            action: (v)=>{}
        },
        {
            id: 'xeno-toggle-outbound',
            prop: 'outboundTransEnabled',
            action: (v)=>{}
        },
        {
            id: 'xeno-toggle-inbound',
            prop: 'inboundTransEnabled',
            action: (v)=>{}
        },
        {
            id: 'xeno-toggle-showholeanimals',
            prop: 'showHoleAnimalsEnabled',
            action: (v)=>{}
        },
        {
            id: 'xeno-toggle-showunderwateranimals',
            prop: 'showUnderwaterAnimalsEnabled',
            action: (v)=>{}
        },
        {
            id: 'xeno-toggle-top1dot',
            prop: 'top1DotEnabled',
            action: (v)=>{
                _xenoCancelTop1Recycle();
                _xenoTop1BadSince=0;
                if(v){
                    _xenoSpecChallFailedServer=null;
                    xenoTryMinimapHook(0);
                }
                _xenoSyncSpectateLifecycle(!1);
            }
        },
        {
            id: 'xeno-toggle-turnwithmlock',
            prop: 'turnWithMLockEnabled',
            action: (v)=>{
                const g=getGame();
                const net=g&&g.network;
                if(CAPS.movlock&&g&&g[CP_LOCK.movLock]&&net&&typeof _xenoOrigNetSend==='function'&&(!net.readyState||net.readyState==='open')&&CP_LOCK.lockPkt!=null&&CP_LOCK.lockKey){
                    if(v){
                        _xenoOrigNetSend.call(net,CP_LOCK.lockPkt,{[CP_LOCK.lockKey]:!1});
                        const sr=CP_LOCK.input?g[CP_LOCK.input]:null;
                        _xenoResetLockState();
                        xenoSendLockedPtr(g,sr,!0);
                    }else{
                        _xenoResetLockState();
                        _xenoOrigNetSend.call(net,CP_LOCK.lockPkt,{[CP_LOCK.lockKey]:!0});
                    }
                }
            }
        },
        {
            id: 'xeno-toggle-antikick',
            prop: 'antiKickEnabled',
            action: (v)=>{
                if(v){
                    _xenoAntiKickLastAt=performance.now();
                    xenoSendAntiKickPacket();
                }
            }
        },
        {
            id: 'xeno-toggle-hidemenu',
            prop: 'hideMenuEnabled',
            action: (v)=>{if(typeof xenoSyncHideMenu==='function')xenoSyncHideMenu();}
        },
        {
            id: 'xeno-toggle-v1assets',
            prop: 'v1AssetsEnabled',
            action: (v)=>{xenoRefreshV1FoodAssets();}
        },
        {
            id: 'xeno-toggle-v1ui',
            prop: 'v1UiEnabled',
            action: (v)=>{if(typeof xenoSyncV1Ui==='function')xenoSyncV1Ui();}
        }
    ];
    if(xeno.top1DotEnabled){
        xenoTryMinimapHook(0);
        _xenoSyncSpectateLifecycle(!1);
    }

    const hideOpenBtnBox=_xenoById('xeno-box-hideopenbtn');
    const syncHideOpenBtnVisibility=()=>{
        if(hideOpenBtnBox)hideOpenBtnBox.style.display=xenoIsMobile()?'none':'';
    };
    syncHideOpenBtnVisibility();
    setTimeout(()=>{syncHideOpenBtnVisibility();syncOpenFab();}, 500);

    const syncAllToggles=()=>{
        toggles.forEach(({id, prop})=>{
            const el=_xenoById(id);
            if(el)el.classList.toggle('on', !!xeno[prop]);
        });
    };
    syncAllToggles();

    const syncAllKeybindButtons=()=>{
        _xenoQSA('#xeno-gui .keybind-btn').forEach(btn=>{
            const prop=btn.dataset.bind;
            if(prop){
                const key=xeno[prop];
                btn.innerText=key?`[ ${key.toUpperCase()} ]`:'[ NONE ]';
            }
        });
    };
    syncAllKeybindButtons();

    const turnStyleMap={
        'linear': 'Linear (Default)',
        'ease-out': 'Ease Out',
        'ease-in': 'Ease In',
        'instant': 'Instant'
    };
    const langLabelMap={
        'en':'\ud83c\uddfa\ud83c\uddf8 English (EN)',
        'ru':'\ud83c\uddf7\ud83c\uddfa Russian (RU)',
        'tr':'\ud83c\uddf9\ud83c\uddf7 Turkish (TR)',
        'ar':'\ud83c\uddf8\ud83c\udde6 Arabic (AR)',
        'de':'\ud83c\udde9\ud83c\uddea German (DE)',
        'fr':'\ud83c\uddeb\ud83c\uddf7 French (FR)',
        'es':'\ud83c\uddea\ud83c\uddf8 Spanish (ES)'
    };
    const syncAllDropdowns=()=>{
        const turnDrop=_xenoById('xeno-dropdown-turnstyle');
        if(turnDrop){
            const hSpan=turnDrop.querySelector('.dropdown-head span');
            if(hSpan)hSpan.innerText=turnStyleMap[xeno.turnStyle]||'Linear (Default)';
        }
        const outDrop=_xenoById('xeno-dropdown-outbound');
        if(outDrop){
            const hSpan=outDrop.querySelector('.dropdown-head span');
            if(hSpan)hSpan.innerText=langLabelMap[xeno.outboundLang]||langLabelMap.en;
        }
        const inDrop=_xenoById('xeno-dropdown-inbound');
        if(inDrop){
            const hSpan=inDrop.querySelector('.dropdown-head span');
            if(hSpan)hSpan.innerText=langLabelMap[xeno.inboundLang]||langLabelMap.en;
        }
        const uiDrop=_xenoById('xeno-dropdown-lang');
        if(uiDrop){
            const hSpan=uiDrop.querySelector('.dropdown-head span');
            if(hSpan)hSpan.innerText=langLabelMap[xeno.currentLang]||langLabelMap.en;
        }
    };
    syncAllDropdowns();

    const _capDisable=(ids)=>{
        for(let i=0;i<ids.length;i++){
            const el=_xenoById(ids[i]);
            if(!el)continue;
            const box=el.closest('.setting-box')||el;
            box.setAttribute('data-cap-disabled','1');
            box.title='Unavailable in this bundle update';
        }
    };
    if(!CAPS.zoom)_capDisable(['xeno-toggle-zoom','xeno-slider-zoom','xeno-bind-zoom']);
    if(!CAPS.skin)_capDisable(['xeno-toggle-skinchanger','xeno-dropdown-skin']);
    if(!CAPS.chatTrans)_capDisable(['xeno-toggle-outbound','xeno-toggle-inbound']);
    if(!CAPS.hideWorld)_capDisable(['xeno-toggle-hideworld','xeno-color-hideworld','xeno-bind-hideworld']);
    if(!CAPS.entityHooks)_capDisable(['xeno-toggle-alldragons','xeno-bind-alldragons']);
    if(!CAPS.showHoleAnimals)_capDisable(['xeno-toggle-showholeanimals']);
    if(!CAPS.showUnderwaterAnimals)_capDisable(['xeno-toggle-showunderwateranimals']);
    if(!CAPS.top1Dot)_capDisable(['xeno-toggle-top1dot']);
    if(!CAPS.movlock)_capDisable(['xeno-toggle-turnwithmlock']);
    if(!CAPS.antiKick)_capDisable(['xeno-toggle-antikick']);

    const colorPicker=_xenoById('xeno-color-hideworld');
    if(colorPicker){
        colorPicker.value=xeno.hideWorldColor||'#000000';
        colorPicker.oninput=colorPicker.onchange=(e)=>{
            xeno.hideWorldColor=e.target.value;
            if(CAPS.hideWorld&&xeno.hideWorldEnabled)xenoApplyHideWorld();
            xenoSave();
        };
    }

    document.addEventListener('click', e=>{
        if(!_xenoEventInGui(e,gui))dropdownLists.forEach(l=>l.classList.remove('open'));
    });

    gui.addEventListener('click', e=>{
        e.stopPropagation();

        const dropHead=e.target.closest('.dropdown-head');
        const dropItem=e.target.closest('.dropdown-item');

        if(!dropHead&&!dropItem){
            dropdownLists.forEach(l=>l.classList.remove('open'));
        }else if(dropHead){
            const list=dropHead.nextElementSibling;
            const wasOpen=list&&list.classList.contains('open');
            dropdownLists.forEach(l=>l.classList.remove('open'));
            if(list&&!wasOpen)list.classList.add('open');
        }else if(dropItem){
            if(dropItem.classList.contains('nav-item')){
                switchTab(dropItem.dataset.target);
            }else{
                const dropdown=dropItem.closest('.mono-dropdown');
                if(dropdown){
                    const s=dropdown.querySelector('.dropdown-head span');
                    if(s)s.innerText=dropItem.innerText;
                    if(dropdown.id==='xeno-dropdown-turnstyle'){
                        const ds=dropItem.dataset&&dropItem.dataset.style;
                        if(ds&&['linear','ease-out','ease-in','instant'].includes(ds)){
                            xeno.turnStyle=ds;
                        }else{
                            const raw=dropItem.innerText.toLowerCase();
                            if(raw.includes('instant'))xeno.turnStyle='instant';
                            else if(raw.includes('linear'))xeno.turnStyle='linear';
                            else if(raw.includes('ease out')||raw.includes('ease-out'))xeno.turnStyle='ease-out';
                            else xeno.turnStyle='ease-in';
                        }
                        xenoSave();
                    }else if(dropdown.id==='xeno-dropdown-outbound'){
                        xeno.outboundLang=xenoParseLangItem(dropItem.innerText);
                        xenoSave();
                    }else if(dropdown.id==='xeno-dropdown-inbound'){
                        xeno.inboundLang=xenoParseLangItem(dropItem.innerText);
                        xenoSave();
                    }else if(dropdown.id==='xeno-dropdown-skin'){
                        if(xeno.skinChangerEnabled){
                            const g=getGame();
                            const p=g&&g.player;
                            const slug=(p&&p.type==='animal'&&p.spawned)?xenoGetEntitySlug(p):'';
                            if(slug){
                                const sk=dropItem.dataset.skin||'';
                                if(!xeno.selectedSkins||typeof xeno.selectedSkins!=='object')xeno.selectedSkins={};
                                if(sk)xeno.selectedSkins[slug]=sk;
                                else delete xeno.selectedSkins[slug];
                                xenoSave();
                                xenoRefreshPlayerSkin();
                            }
                        }
                        xenoRefreshSkinDropdown();
                    }else if(dropdown.id==='xeno-dropdown-lang'){
                        xeno.currentLang=xenoParseLangItem(dropItem.innerText);
                        xenoSave();
                        applyXenoLang();
                    }
                }
            }
            const parentList=dropItem.closest('.dropdown-list');
            if(parentList)parentList.classList.remove('open');
        }

        const keyBtn=e.target.closest('.keybind-btn');
        if(keyBtn){
            if(isListeningForKeybind&&activeKeybindBtn){
                activeKeybindBtn.classList.remove('listening');
                syncAllKeybindButtons();
            }
            activeKeybindBtn=keyBtn;
            isListeningForKeybind=true;
            keyBtn.innerText="Listening...";
            keyBtn.classList.add('listening');
        }else if(isListeningForKeybind&&activeKeybindBtn){
            activeKeybindBtn.classList.remove('listening');
            isListeningForKeybind=false;
            syncAllKeybindButtons();
            activeKeybindBtn=null;
        }

        const toggle=e.target.closest('.mono-toggle');
        if(toggle){
            const found=toggles.find(t=>t.id===toggle.id);
            if(found){
                xeno[found.prop]=!xeno[found.prop];
                toggle.classList.toggle('on', !!xeno[found.prop]);
                found.action(xeno[found.prop]);
                xenoSave();
            }
        }

        const navBtn=e.target.closest('.nav-btn');
        if(navBtn&&navBtn.dataset&&navBtn.dataset.target)switchTab(navBtn.dataset.target);

        const saveBtn=e.target.closest('#xeno-btn-save');
        if(saveBtn){
            xenoSave();
            showToggleHud("Configuration Saved", true);
        }

        const resetBtn=e.target.closest('#xeno-btn-reset');
        if(resetBtn){
            Object.assign(xeno, XENO_DEFAULTS, {selectedSkins: {}});
            xenoSave();
            _xenoSpecChallFailedServer=null;
            _xenoSyncSpectateLifecycle(!1);
            syncAllToggles();
            syncAllDropdowns();
            applyXenoLang();
            xenoRefreshPlayerSkin();
            xenoRefreshSkinDropdown();
            syncOpenFab();
            syncAllKeybindButtons();
            initializeSliders();
            if(colorPicker)colorPicker.value=xeno.hideWorldColor;
            xenoApplyHideWorld();
            const _g=getGame();
            if(_g?.settings?.rendering)_g.settings.rendering.zoom=1;
            if(_g?.camera){
                const res=_g?.loop?.resolution??1;
                _g.camera.zoom=1*res;
                if(_g.camera.target)_g.camera.target.zoom=1;
                if(_g.camera.targetZoom!==undefined)_g.camera.targetZoom=1*res;
            }
            const _rend=_g&&_g.loop&&_g.loop.renderer;
            _xenoSyncRendererGc(_rend);
            if(typeof xenoSyncHideMenu==='function')xenoSyncHideMenu();
            xenoRefreshV1FoodAssets();
            if(typeof xenoSyncV1Ui==='function')xenoSyncV1Ui();
            showToggleHud("Defaults Restored", true);
        }
    });

    let activeSlider=null, sliderRaf=null, cRect=null;
    const updateSliderFromClientX=(clientX)=>{
        if(!activeSlider||!cRect)return;
        const min=parseFloat(activeSlider.dataset.min);
        const max=parseFloat(activeSlider.dataset.max);
        const step=parseFloat(activeSlider.dataset.step);
        let pct=(clientX-cRect.left)/cRect.width;
        pct=Math.max(0, Math.min(1, pct));
        const val=min+((max-min)*pct);
        const snapped=Math.round(val/step)*step;
        const finalVal=(step%1!==0)?parseFloat(snapped.toFixed(1)):Math.round(snapped);
        updateSliderVisualsById(activeSlider, finalVal);
        if(activeSlider.id==='xeno-slider-zoom'){
            xeno.zoomLevel=finalVal;
            xenoApplyZoom();
        }else if(activeSlider.id==='xeno-slider-turnspeed'){
            xeno.turnSpeed=finalVal;
        }
        xenoSave();
    };

    gui.addEventListener('pointerdown', e=>{
        const track=e.target.closest('.slider-track');
        if(track){
            activeSlider=track.closest('.mono-slider-wrapper');
            cRect=track.getBoundingClientRect();
            updateSliderFromClientX(e.clientX);
            const moveHandler=(ev)=>{
                if(sliderRaf)cancelAnimationFrame(sliderRaf);
                sliderRaf=requestAnimationFrame(()=>updateSliderFromClientX(ev.clientX));
            };
            const upHandler=()=>{
                if(sliderRaf)cancelAnimationFrame(sliderRaf);
                document.removeEventListener('pointermove', moveHandler);
                document.removeEventListener('pointerup', upHandler);
                activeSlider=null;
                cRect=null;
            };
            document.addEventListener('pointermove', moveHandler);
            document.addEventListener('pointerup', upHandler);
        }
    });

    gui.addEventListener('input', e=>{
        if(e.target.classList.contains('slider-input')){
            const wrapper=e.target.closest('.mono-slider-wrapper');
            if(!wrapper)return;
            const min=parseFloat(wrapper.dataset.min);
            const max=parseFloat(wrapper.dataset.max);
            let val=parseFloat(e.target.value);
            if(isNaN(val))val=min;
            val=Math.max(min, Math.min(max, val));
            updateSliderVisualsById(wrapper, val);
            if(wrapper.id==='xeno-slider-zoom'){
                xeno.zoomLevel=val;
                xenoApplyZoom();
            }else if(wrapper.id==='xeno-slider-turnspeed'){
                xeno.turnSpeed=val;
            }
            xenoSave();
        }
    });

    window.addEventListener('keydown', e=>{
        if(!e.key)return;
        if(isListeningForKeybind&&activeKeybindBtn){
            e.preventDefault();
            e.stopPropagation();
            if(['Control','Shift','Alt','Meta'].includes(e.key))return;
            const bindProp=activeKeybindBtn.dataset.bind;
            if(e.key==='Escape'){
                xeno[bindProp]='';
            }else{
                xeno[bindProp]=e.key.toLowerCase();
            }
            activeKeybindBtn.classList.remove('listening');
            isListeningForKeybind=false;
            syncAllKeybindButtons();
            activeKeybindBtn=null;
            xenoSave();
            return;
        }

        if(e.ctrlKey||e.metaKey||e.altKey)return;
        const pathTarget=e.composedPath?e.composedPath()[0]:e.target;
        const shActive=(_xenoShadowRoot&&_xenoShadowRoot.activeElement)||null;
        const target=pathTarget||shActive||e.target||document.activeElement;
        if(target&&(target.tagName==='INPUT'||target.tagName==='TEXTAREA'||target.tagName==='SELECT'||target.isContentEditable))return;
        if(document.activeElement&&(document.activeElement.tagName==='INPUT'||document.activeElement.tagName==='TEXTAREA'||document.activeElement.tagName==='SELECT'||document.activeElement.isContentEditable))return;
        if(shActive&&(shActive.tagName==='INPUT'||shActive.tagName==='TEXTAREA'||shActive.tagName==='SELECT'||shActive.isContentEditable))return;
        const ci=document.getElementById('chatInput');
        if(ci&&(target===ci||document.activeElement===ci))return;

        const k=e.key.toLowerCase();
        if(xeno.keyHidePanel&&k===xeno.keyHidePanel){
            toggleGui();
            return;
        }
        if(CAPS.zoom&&xeno.keyZoom&&k===xeno.keyZoom){
            xeno.zoomEnabled=!xeno.zoomEnabled;
            syncAllToggles();
            if(!xeno.zoomEnabled){
                const _g=getGame();
                if(_g?.settings?.rendering)_g.settings.rendering.zoom=1;
                if(_g?.camera){
                    const res=_g?.loop?.resolution??1;
                    _g.camera.zoom=1*res;
                    if(_g.camera.target)_g.camera.target.zoom=1;
                    if(_g.camera.targetZoom!==undefined)_g.camera.targetZoom=1*res;
                }
            }else{
                xenoApplyZoom();
            }
            showToggleHud("Custom Zoom", xeno.zoomEnabled);
            xenoSave();
            return;
        }
        if(xeno.keyTurnSpeed&&k===xeno.keyTurnSpeed){
            xeno.turnSpeedEnabled=!xeno.turnSpeedEnabled;
            syncAllToggles();
            showToggleHud("Turn Speed", xeno.turnSpeedEnabled);
            xenoSave();
            return;
        }
        if(CAPS.hideWorld&&xeno.keyHideWorld&&k===xeno.keyHideWorld){
            xeno.hideWorldEnabled=!xeno.hideWorldEnabled;
            syncAllToggles();
            xenoApplyHideWorld();
            showToggleHud("Hide World", xeno.hideWorldEnabled);
            xenoSave();
            return;
        }
        if(CAPS.entityHooks&&xeno.keyAllDragons&&k===xeno.keyAllDragons){
            xeno.allDragonsEnabled=!xeno.allDragonsEnabled;
            syncAllToggles();
            showToggleHud("All Dragons", xeno.allDragonsEnabled);
            xenoSave();
            return;
        }
        if(xeno.keyPerfMode&&k===xeno.keyPerfMode){
            xeno.perfModeEnabled=!xeno.perfModeEnabled;
            syncAllToggles();
            const _g=getGame();
            _xenoSyncRendererGc(_g&&_g.loop&&_g.loop.renderer);
            showToggleHud("Performance Mode", xeno.perfModeEnabled);
            xenoSave();
            return;
        }
        if(k==='m'){
            const g=getGame();
            const p=g&&g.player;
            const inGame=!!(p&&p.spawned!==!1&&!(p.container&&p.container.destroyed));
            const scrState=SPEC_REFS.screenState;
            if(inGame&&scrState&&'currentScreen' in scrState){
                if(scrState.currentScreen==='menu'){
                    scrState.currentScreen='HUD';
                    showToggleHud("Main Menu", !1);
                }else{
                    if(xeno.hideMenuEnabled){
                        xeno.hideMenuEnabled=!1;
                        syncAllToggles();
                        if(typeof xenoSyncHideMenu==='function')xenoSyncHideMenu();
                        xenoSave();
                    }
                    scrState.currentScreen='menu';
                    showToggleHud("Main Menu", !0);
                }
                return;
            }
            xeno.hideMenuEnabled=!xeno.hideMenuEnabled;
            syncAllToggles();
            if(typeof xenoSyncHideMenu==='function')xenoSyncHideMenu();
            showToggleHud("Main Menu", !xeno.hideMenuEnabled);
            xenoSave();
            return;
        }
        if(['1','2','3','4','5','6'].includes(e.key)){
            const idx=parseInt(e.key)-1;
            if(navBtns[idx])switchTab(navBtns[idx].dataset.target);
        }
    });

    ['mousedown','pointerdown','click','contextmenu','wheel','touchstart','keydown','keyup','keypress'].forEach(ev=>{
        gui.addEventListener(ev, e=>e.stopPropagation());
        if(openFab)openFab.addEventListener(ev, e=>e.stopPropagation());
    });
}

const _XENO_TPS_CAP=256;
const _xenoTpsArrAt=new Float64Array(_XENO_TPS_CAP);
const _xenoTpsSrvTs=new Float64Array(_XENO_TPS_CAP);
let _xenoTpsHead=0;
let _xenoTpsCount=0;
let _xenoTpsLastVal=0;
let _xenoTpsHooked=!1;
let _xenoHudStyleEl=null;
let _xenoTpsSlotEl=null;
let _xenoTpsInnerEl=null;
let _xenoTpsReadoutEl=null;
let _xenoTpsLastText='';
let _xenoWasInArena=!1;
let _xenoArenaResShiftPx=null;
let _xenoArenaResShiftKey='';
const _XENO_ARENA_HIDE_SLOTS=['leaderboard','minimap','xpBar','coins','tooltip','players','dash','ability1','ability2','dive','drop','climb','arena','zoomLock','zoomIn','zoomOut'];

function xenoEnsureHudStyle(){
    const head=document.head||document.documentElement;
    if(!head)return;
    if(_xenoHudStyleEl&&_xenoHudStyleEl.isConnected)return;
    _xenoHudStyleEl=document.getElementById('xeno-hud-style')||document.createElement('style');
    _xenoHudStyleEl.id='xeno-hud-style';
    _xenoHudStyleEl.textContent=
        'body.xeno-hide-menu #app > .screen:not(#spectateMenu):not(:has(#gameUI)):not(:has(#spectateMenu)){opacity:0!important;visibility:hidden!important;pointer-events:none!important;}'+
        'body.xeno-in-arena .xeno-arena-hide{display:none!important;opacity:0!important;pointer-events:none!important;}'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="leaderboard"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="minimap"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="xpBar"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="coins"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="tooltip"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="players"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="dash"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="ability1"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="ability2"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="dive"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="drop"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="climb"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="arena"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="zoomLock"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="zoomIn"]),'+
        'body.xeno-in-arena #gameUI .hudSlot:has([data-hud-slot="zoomOut"]){display:none!important;opacity:0!important;pointer-events:none!important;}'+
        '.xeno-fps-shifted{translate:var(--xeno-fps-shift,0px) 0!important;}'+
        'body.xeno-in-arena .xeno-arena-res-shift{translate:0 var(--xeno-res-shift,0px)!important;}'+
        'body.xeno-in-arena .xeno-arena-tr-slot{left:var(--xeno-ar-left,auto)!important;bottom:auto!important;right:var(--xeno-ar-right,2px)!important;top:var(--xeno-ar-top,0px)!important;width:auto!important;height:auto!important;transform:none!important;margin:0!important;padding:0!important;line-height:1!important;}'+
        'body.xeno-in-arena .xeno-arena-tr-slot .hudSlotInner,body.xeno-in-arena .xeno-arena-tr-slot .hudReadout,body.xeno-in-arena #xeno-tps-slot,body.xeno-in-arena #xeno-tps-slot .hudSlotInner,body.xeno-in-arena #xeno-tps-slot .hudReadout{width:auto!important;height:auto!important;justify-content:flex-start!important;padding:0!important;margin:0!important;line-height:1!important;}'+
        '#xeno-tps-slot{position:fixed;pointer-events:none!important;white-space:nowrap!important;width:auto!important;height:auto!important;z-index:1;margin:0!important;}';
    head.appendChild(_xenoHudStyleEl);
}

let _xenoV1UiStyleEl=null;
let _xenoV1UiLastActive=null;
let _xenoV1BarObserver=null;
let _xenoV1BarObsTarget=null;
function _xenoParseV1BarText(raw,slotName,forceLow){
    const s=(raw||'').trim();
    const pctMatch=s.match(/(\d+(?:\.\d+)?)\s*%?/);
    const pctNum=pctMatch?parseFloat(pctMatch[1]):NaN;
    const pctStr=pctMatch?(pctMatch[1]+'%'):'';
    const isLow=!!(forceLow||(!Number.isNaN(pctNum)&&pctNum<=25));
    let label=s;
    if(pctMatch)label=s.replace(pctMatch[0],'');
    label=label.replace(/[:\-|]+/g,' ').trim().toUpperCase();
    if(!label)label=(slotName==='oxygenBar')?'OXYGEN':'WATER';
    if(isLow&&!label.startsWith('LOW '))label='LOW '+label;
    return {title:label,val:pctStr,isLow:isLow};
}
function _xenoSyncV1BarSlot(gameUI,slotName,active){
    const slot=gameUI.querySelector('[data-hud-slot="'+slotName+'"] .container');
    if(!slot)return;
    let overlay=slot.querySelector('.xeno-v1-bar-label');
    if(!active){
        slot.classList.remove('xeno-v1-low');
        if(overlay&&overlay.style.display!=='none')overlay.style.display='none';
        return;
    }
    const nativeLbl=slot.querySelector('.label');
    const raw=nativeLbl?(nativeLbl.textContent||''):'';
    const parsed=_xenoParseV1BarText(raw,slotName,slot.classList.contains('low-warn'));
    slot.classList.toggle('xeno-v1-low',parsed.isLow);
    if(!overlay){
        overlay=document.createElement('div');
        overlay.className='xeno-v1-bar-label';
        const tSpan=document.createElement('span');
        tSpan.className='xeno-v1-bar-title';
        const vSpan=document.createElement('span');
        vSpan.className='xeno-v1-bar-val';
        overlay.appendChild(tSpan);
        overlay.appendChild(vSpan);
        slot.appendChild(overlay);
    }
    if(overlay.style.display!=='')overlay.style.display='';
    const tEl=overlay.firstElementChild;
    const vEl=overlay.lastElementChild;
    if(tEl&&tEl.textContent!==parsed.title)tEl.textContent=parsed.title;
    if(vEl&&vEl.textContent!==parsed.val)vEl.textContent=parsed.val;
}
function _xenoSyncV1AllBars(gameUI,active){
    if(!gameUI)return;
    _xenoSyncV1BarSlot(gameUI,'resourceBar',active);
    _xenoSyncV1BarSlot(gameUI,'oxygenBar',active);
}
function xenoEnsureV1UiStyle(){
    const head=document.head||document.documentElement;
    if(!head)return;
    if(_xenoV1UiStyleEl&&_xenoV1UiStyleEl.isConnected)return;
    _xenoV1UiStyleEl=document.getElementById('xeno-v1-ui-style')||document.createElement('style');
    _xenoV1UiStyleEl.id='xeno-v1-ui-style';
    const P='body.xeno-v1-ui:not(.xeno-on-menu) #gameUI';
    const G='body.xeno-v1-ui:not(.xeno-on-menu)';
    _xenoV1UiStyleEl.textContent=
        '@keyframes xenoV1LowBarPulse{0%,100%{opacity:1}50%{opacity:0.4}}'+
        P+'{--ui-font-stack:Arial,sans-serif;--radius-sm:0px;--radius-md:0px;--radius-lg:0px;font-family:Arial,sans-serif!important;font-weight:400!important;font-variant-numeric:normal!important;letter-spacing:0!important;text-shadow:1px 1px 0 #000!important;}'+
        P+' h1,'+P+' h2,'+P+' h3,'+P+' p,'+P+' span,'+P+' div,'+P+' input,'+P+' button{font-family:Arial,sans-serif!important;font-weight:400!important;font-variant-numeric:normal!important;letter-spacing:0!important;text-shadow:1px 1px 0 #000!important;}'+
        P+' .HUDBox{background:rgba(0,0,0,0.2)!important;border:none!important;outline:none!important;border-radius:0!important;box-shadow:none!important;}'+
        P+' #leaderboard{--board:#FEED92;--quests:#4AE05E;--hunts:#FF911E;--chat:#8CCEF4;width:27dvmin!important;max-width:30dvmin!important;background:rgba(0,0,0,0.2)!important;border:none!important;outline:none!important;border-radius:0!important;box-shadow:none!important;}'+
        P+' #leaderboard .section{border:none!important;border-left:none!important;border-radius:0!important;}'+
        P+' #leaderboard .section + .section{border-top:1px solid rgba(255,255,255,0.12)!important;}'+
        P+' #leaderboard .section[style*="--board"] .head{background:transparent!important;border:none!important;justify-content:center!important;padding:1.15dvmin 1.2dvmin 0.7dvmin!important;}'+
        P+' #leaderboard .section[style*="--board"] .head:hover{background:rgba(255,255,255,0.05)!important;}'+
        P+' #leaderboard .section[style*="--board"] .headIcon,'+P+' #leaderboard .section[style*="--board"] .headSummary,'+P+' #leaderboard .section[style*="--board"] .caret{display:none!important;}'+
        P+' #leaderboard .section[style*="--board"] .headTitle{color:#FFFFFF!important;font-size:2.25dvmin!important;font-weight:400!important;line-height:1!important;text-align:center!important;}'+
        P+' #leaderboard .head{background:rgba(0,0,0,0.2)!important;border:none!important;border-left:2px solid var(--c,#4AE05E)!important;border-radius:0!important;color:#FFFFFF!important;padding:0.65dvmin 1dvmin!important;font-size:1.45dvmin!important;}'+
        P+' #leaderboard .head:hover{background:rgba(9,153,47,0.45)!important;}'+
        P+' #leaderboard .head[aria-expanded="true"]{background:rgba(0,0,0,0.28)!important;}'+
        P+' #leaderboard .headTitle{font-weight:400!important;}'+
        P+' #leaderboard .caret{color:#FFFFFF!important;opacity:0.8!important;}'+
        P+' #leaderboard .dots i{background:rgba(0,0,0,0.45)!important;border:none!important;border-radius:0!important;}'+
        P+' #leaderboard .dots i.done{background:#4AE05E!important;}'+
        P+' #leaderboardContent{padding:0.15dvmin 1.3dvmin 1.1dvmin!important;gap:0.2dvmin!important;}'+
        P+' .leaderboardEntry{border:none!important;background:transparent!important;border-radius:0!important;margin:0!important;padding:0!important;gap:0.35em!important;font-size:1.58dvmin!important;line-height:1.3!important;color:#FFFFFF!important;}'+
        P+' .leaderboardEntry .leaderboardRank,'+P+' .leaderboardEntry.rank1 .leaderboardRank,'+P+' .leaderboardEntry.rank2 .leaderboardRank,'+P+' .leaderboardEntry.rank3 .leaderboardRank{min-width:auto!important;text-align:left!important;color:#FFFFFF!important;opacity:1!important;}'+
        P+' .leaderboardEntry .leaderboardName{flex:0 1 auto!important;line-height:1.3!important;color:#FFFFFF!important;}'+
        P+' .leaderboardEntry .leaderboardScore{margin-left:0!important;color:#FFFFFF!important;opacity:1!important;}'+
        P+' .leaderboardEntry .leaderboardScore::before{content:"(";}'+
        P+' .leaderboardEntry .leaderboardScore::after{content:")";}'+
        P+' .leaderboardEntry.main{background:transparent!important;border:none!important;margin:0!important;padding:0!important;border-radius:0!important;}'+
        P+' .leaderboardEntry.main > *,'+P+' .leaderboardEntry.main .leaderboardRank,'+P+' .leaderboardEntry.main .leaderboardName,'+P+' .leaderboardEntry.main .leaderboardScore{color:#FEED92!important;opacity:1!important;}'+
        P+' .questBar{background:rgba(0,0,0,0.35)!important;border:none!important;border-radius:0!important;}'+
        P+' .questBar i{background:#4AE05E!important;border-radius:0!important;}'+
        P+' .quest.done .questCount{color:#4AE05E!important;}'+
        P+' .huntEntry{border-radius:0!important;}'+
        P+' .huntEntry.rolled .huntMeta{color:#FEED92!important;}'+
        P+' .chainLine{background:rgba(0,0,0,0.25)!important;border:none!important;border-radius:0!important;padding:0.45dvmin 0.75dvmin!important;margin:0.35dvmin 0.9dvmin 0.85dvmin!important;}'+
        P+' .chatLog .line,'+P+' #chatLogTop .line{color:#FFFFFF!important;border-radius:0!important;}'+
        P+' .chatLog .mute,'+P+' #chatLogTop .mute,'+P+' .chatLog .unmute,'+P+' #chatLogTop .unmute{background:rgba(0,0,0,0.35)!important;border:none!important;border-radius:0!important;color:#FFFFFF!important;}'+
        P+' .chatLog .mute:hover,'+P+' #chatLogTop .mute:hover,'+P+' .chatLog .unmute:hover,'+P+' #chatLogTop .unmute:hover{background:#09992F!important;}'+
        P+' [data-hud-slot="minimap"]{background:transparent!important;border:none!important;outline:none!important;border-radius:0!important;box-shadow:none!important;}'+
        P+' #minimap{background:transparent!important;border:none!important;outline:none!important;border-radius:0!important;box-shadow:none!important;}'+
        P+' [data-hud-slot="xpBar"] .container,'+P+' [data-hud-slot="resourceBar"] .container,'+P+' [data-hud-slot="oxygenBar"] .container{background-color:rgba(0,0,0,0.35)!important;border-radius:0!important;border:none!important;outline:none!important;box-shadow:none!important;}'+
        P+' [data-hud-slot="xpBar"] .bar,'+P+' [data-hud-slot="resourceBar"] .bar,'+P+' [data-hud-slot="oxygenBar"] .bar{border-radius:0!important;transition:transform 0.12s linear!important;}'+
        P+' [data-hud-slot="xpBar"] .bar{background-color:#F3C553!important;}'+
        P+' [data-hud-slot="xpBar"] .label{color:#FFFFFF!important;opacity:1!important;font-weight:400!important;}'+
        P+' [data-hud-slot="resourceBar"] .container:has(.xeno-v1-bar-label) .label,'+P+' [data-hud-slot="oxygenBar"] .container:has(.xeno-v1-bar-label) .label{display:none!important;}'+
        P+' .xeno-v1-bar-label{position:absolute;inset:0;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:0.4dvmin;pointer-events:none;line-height:1;text-align:center;white-space:nowrap;text-shadow:1px 1px 0 #000!important;font-family:Arial,sans-serif!important;font-weight:400!important;}'+
        P+' .xeno-v1-bar-title,'+P+' .xeno-v1-bar-val{font-size:1.3dvmin;line-height:1;letter-spacing:0!important;margin:0!important;}'+
        P+' [data-hud-slot="resourceBar"] .container:not(.low-warn):not(.xeno-v1-low) .label,'+P+' [data-hud-slot="oxygenBar"] .container:not(.low-warn):not(.xeno-v1-low) .label,'+
        P+' [data-hud-slot="resourceBar"] .container:not(.low-warn):not(.xeno-v1-low) .xeno-v1-bar-label,'+P+' [data-hud-slot="oxygenBar"] .container:not(.low-warn):not(.xeno-v1-low) .xeno-v1-bar-label{color:rgba(255,255,255,0.5)!important;opacity:1!important;font-weight:400!important;}'+
        P+' [data-hud-slot="resourceBar"] .container.low-warn,'+P+' [data-hud-slot="resourceBar"] .container.xeno-v1-low,'+
        P+' [data-hud-slot="oxygenBar"] .container.low-warn,'+P+' [data-hud-slot="oxygenBar"] .container.xeno-v1-low{animation:xenoV1LowBarPulse 1.2s ease-in-out infinite!important;}'+
        P+' [data-hud-slot="resourceBar"] .container.low-warn .label,'+P+' [data-hud-slot="resourceBar"] .container.xeno-v1-low .label,'+
        P+' [data-hud-slot="oxygenBar"] .container.low-warn .label,'+P+' [data-hud-slot="oxygenBar"] .container.xeno-v1-low .label,'+
        P+' [data-hud-slot="resourceBar"] .container.low-warn .xeno-v1-bar-label,'+P+' [data-hud-slot="resourceBar"] .container.xeno-v1-low .xeno-v1-bar-label,'+
        P+' [data-hud-slot="oxygenBar"] .container.low-warn .xeno-v1-bar-label,'+P+' [data-hud-slot="oxygenBar"] .container.xeno-v1-low .xeno-v1-bar-label,'+
        P+' [data-hud-slot="resourceBar"] .container.low-warn .xeno-v1-bar-label > span,'+P+' [data-hud-slot="resourceBar"] .container.xeno-v1-low .xeno-v1-bar-label > span,'+
        P+' [data-hud-slot="oxygenBar"] .container.low-warn .xeno-v1-bar-label > span,'+P+' [data-hud-slot="oxygenBar"] .container.xeno-v1-low .xeno-v1-bar-label > span{color:#F35F53!important;opacity:1!important;font-weight:400!important;}'+
        P+' [data-hud-slot="xpBar"] .low-warn::after,'+P+' [data-hud-slot="resourceBar"] .low-warn::after,'+P+' [data-hud-slot="oxygenBar"] .low-warn::after{content:none!important;display:none!important;animation:none!important;box-shadow:none!important;}'+
        'body:not(.xeno-v1-ui) .xeno-v1-bar-label{display:none!important;}'+
        P+' button.abilityButton,'+P+' button.abilityButton:hover,'+P+' button.abilityButton:focus,'+P+' button.abilityButton:focus-visible{background:rgba(0,0,0,0.2)!important;border:none!important;outline:none!important;border-radius:0!important;box-shadow:none!important;scale:1!important;}'+
        P+' button.abilityButton:active,'+P+' button.abilityButton.active{background:rgba(74,224,94,0.7)!important;border:none!important;outline:none!important;box-shadow:none!important;scale:1!important;}'+
        P+' #dashButton:active,'+P+' #dashButton.active,'+P+' #diveButton:active,'+P+' #diveButton.active{background:rgba(206,206,206,0.2)!important;border:none!important;outline:none!important;box-shadow:none!important;scale:1!important;}'+
        P+' button.abilityButton.disabled,'+P+' button.abilityButton.disabled:hover{opacity:1!important;background:rgba(0,0,0,0.04)!important;border:none!important;outline:none!important;box-shadow:none!important;}'+
        P+' button.abilityButton.disabled > img{opacity:0.42!important;}'+
        P+' button.abilityButton > span{opacity:1!important;font-weight:400!important;font-size:1.65dvmin!important;text-transform:none!important;letter-spacing:0!important;text-shadow:none!important;top:14%!important;bottom:auto!important;color:#FFFFFF!important;}'+
        P+' #dropButton > span{top:50%!important;translate:0 -50%!important;font-size:3dvmin!important;}'+
        P+' button.abilityButton > img{max-width:78%!important;max-height:78%!important;margin-top:12%!important;}'+
        P+' button.abilityButton .cooldownRing{display:none!important;}'+
        P+' button.abilityButton .cooldownBar{display:block!important;background:rgba(0,0,0,0.35)!important;border:none!important;outline:none!important;border-radius:0!important;}'+
        P+' button.abilityButton .cooldownBarFill{background:#F3C553!important;border-radius:0!important;}'+
        P+' button.hudIconButton,'+P+' #zoomLockButton,'+P+' #zoomInButton,'+P+' #zoomOutButton,'+P+' #settingsButton2,'+P+' #chatButton,'+P+' [data-hud-slot="arena"] button.HUDBox{background:rgba(0,0,0,0.2)!important;border:none!important;outline:none!important;border-radius:0!important;box-shadow:none!important;color:#FFFFFF!important;}'+
        P+' button.hudIconButton:hover,'+P+' #zoomLockButton:hover,'+P+' #zoomInButton:hover,'+P+' #zoomOutButton:hover,'+P+' #settingsButton2:hover,'+P+' #chatButton:hover{background:rgba(9,153,47,0.65)!important;scale:1!important;}'+
        P+' button.hudIconButton:active,'+P+' button.hudIconButton.active,'+P+' #zoomLockButton:active,'+P+' #zoomInButton:active,'+P+' #zoomOutButton:active{background:rgba(206,206,206,0.28)!important;scale:0.96!important;}'+
        P+' #zoomLockButton.locked{background:rgba(190,168,21,0.45)!important;color:#FEED92!important;}'+
        P+' [data-hud-slot="arena"] button.HUDBox{background:#09992F!important;border-bottom:3px solid #116c17!important;}'+
        P+' [data-hud-slot="arena"] button.HUDBox:hover{background:#0aa633!important;scale:1!important;}'+
        P+' .coinsCounterWrap{background:rgba(0,0,0,0.2)!important;border:none!important;border-radius:0!important;}'+
        P+' .coinsCounter{border-radius:0!important;color:#FEED92!important;}'+
        P+' .coinsCounter.anon{color:rgba(255,255,255,0.68)!important;}'+
        P+' .coinGain{color:#FEED92!important;}'+
        P+' .hudReadout,'+P+' #xeno-tps-slot .hudReadout,'+P+' #gameStats,'+P+' [data-hud-slot="players"] .hudReadout{background:transparent!important;border:none!important;padding:0!important;box-shadow:none!important;color:#FFFFFF!important;font-weight:400!important;text-shadow:1px 1px 0 #000!important;}'+
        P+' #chatInput:not(.touch){box-sizing:border-box!important;width:200px!important;height:35px!important;padding:8px!important;background:rgba(9,153,47,0.85)!important;border:none!important;border-top:1px solid #dddddd!important;border-radius:0!important;outline:none!important;font-family:Arial,sans-serif!important;font-size:25px!important;line-height:1!important;text-align:left!important;color:#f1c34c!important;text-shadow:1px 1px 0 #000!important;box-shadow:none!important;}'+
        P+' #arenaAndChat:not(:has(#arenaRequest)) #chatInput:not(.touch){margin-top:0!important;translate:0 -32px!important;}'+
        P+' #chatInput:not(.touch)::placeholder{color:rgba(255,255,255,0.58)!important;font-size:25px!important;text-shadow:none!important;}'+
        P+' #chatInput.touch{background:rgba(9,153,47,0.85)!important;border:none!important;border-top:1px solid #dddddd!important;border-radius:0!important;outline:none!important;text-align:left!important;color:#f1c34c!important;text-shadow:1px 1px 0 #000!important;box-shadow:none!important;}'+
        P+' #chatInput.touch::placeholder{color:rgba(255,255,255,0.58)!important;text-shadow:none!important;}'+
        P+' #chatLogTop{background:rgba(0,0,0,0.25)!important;border:none!important;border-radius:0!important;}'+
        P+' #arenaInviteModal{background:rgba(0,0,0,0.45)!important;border:2px solid #09992F!important;border-radius:0!important;}'+
        P+' #arenaInviteModal .portrait,'+P+' #arenaInviteModal .statChip,'+P+' #arenaInviteModal .timerTrack{border-radius:0!important;}'+
        P+' #arenaInviteModal .statChip{background:rgba(0,0,0,0.35)!important;border:none!important;}'+
        P+' #arenaInviteModal .timerFill{background:#0aa633!important;}'+
        P+' #arenaInviteModal .timer.urgent .timerFill{background:#F35F53!important;}'+
        P+' #arenaInviteModal .actionBtn{border-radius:0!important;border:none!important;}'+
        P+' #arenaInviteModal .actionBtn.accept{background:#0aa633!important;border-bottom:3px solid #116c17!important;color:#FFFFFF!important;}'+
        P+' #arenaInviteModal .actionBtn.decline{background:#CF6259!important;border-bottom:3px solid #8c2e27!important;color:#FFFFFF!important;}'+
        P+' #arenaInviteModal .blockBtn{border-radius:0!important;background:rgba(0,0,0,0.35)!important;border:none!important;color:#FFFFFF!important;}'+
        P+' #arenaRequest{background:rgba(0,0,0,0.28)!important;border:none!important;border-radius:0!important;padding:0.6dvmin 1.2dvmin!important;}'+
        P+' .tooltip{background:#058a2d!important;border:3px solid #09992F!important;border-radius:0!important;color:#FFFFFF!important;}'+
        G+' #upgradeMenu{--ui-font-stack:Arial,sans-serif;font-family:Arial,sans-serif!important;font-weight:400!important;gap:1.8dvmin!important;}'+
        G+' #upgradeMenu h1,'+G+' #upgradeMenu h2,'+G+' #upgradeMenu h3,'+G+' #upgradeMenu p,'+G+' #upgradeMenu span,'+G+' #upgradeMenu div,'+G+' #upgradeMenu button{font-family:Arial,sans-serif!important;font-weight:400!important;letter-spacing:0!important;}'+
        G+' #upgradeMenu .menuStep{gap:1.8dvmin!important;}'+
        G+' #upgradeMenu #upgradeText{color:#FFFFFF!important;font-size:2.5dvmin!important;font-weight:400!important;text-shadow:1px 1px 0 #000!important;}'+
        G+' #upgradeMenu #autoSpawnTimer{color:rgba(255,255,255,0.85)!important;font-size:1.7dvmin!important;margin-top:-1dvmin!important;text-shadow:1px 1px 0 #000!important;}'+
        G+' #upgradeMenu #autoSpawnTimer.urgent{color:#ff2222!important;animation:xenoV1LowBarPulse 1.2s ease-in-out infinite!important;}'+
        G+' #upgradeMenu #upgradeHint,'+G+' #upgradeMenu .headerLine{display:none!important;}'+
        G+' #upgradeMenu #upgrades{gap:2dvmin!important;}'+
        G+' #upgradeMenu .upgradeSlot,'+G+' #upgradeMenu #skinPicker .pickerSlots button{border-radius:0!important;border:none!important;outline:none!important;box-shadow:none!important;width:13.5dvmin!important;height:13.5dvmin!important;padding:0!important;backdrop-filter:none!important;}'+
        G+' #upgradeMenu #upgrades .upgradeSlot:first-child{width:16.2dvmin!important;height:16.2dvmin!important;}'+
        G+' #upgradeMenu .upgradeSlot:hover,'+G+' #upgradeMenu #skinPicker .pickerSlots button:hover{backdrop-filter:none!important;outline:none!important;box-shadow:inset 0 0 0 999px rgba(255,255,255,0.2)!important;}'+
        G+' #upgradeMenu .upgradeSlot.rarity-common,'+G+' #upgradeMenu .upgradeSlot.rarity-uncommon,'+G+' #upgradeMenu .upgradeSlot.rarity-rare,'+G+' #upgradeMenu .upgradeSlot.rarity-epic,'+G+' #upgradeMenu .upgradeSlot.rarity-legendary,'+G+' #upgradeMenu .upgradeSlot.rarity-mythic,'+G+' #upgradeMenu .upgradeSlot.rarity-special,'+G+' #upgradeMenu .upgradeSlot.rolled{outline:none!important;box-shadow:none!important;}'+
        G+' #upgradeMenu .upgradeSlot.rarity-common:hover,'+G+' #upgradeMenu .upgradeSlot.rarity-uncommon:hover,'+G+' #upgradeMenu .upgradeSlot.rarity-rare:hover,'+G+' #upgradeMenu .upgradeSlot.rarity-epic:hover,'+G+' #upgradeMenu .upgradeSlot.rarity-legendary:hover,'+G+' #upgradeMenu .upgradeSlot.rarity-mythic:hover,'+G+' #upgradeMenu .upgradeSlot.rarity-special:hover,'+G+' #upgradeMenu .upgradeSlot.rolled:hover{outline:none!important;box-shadow:inset 0 0 0 999px rgba(255,255,255,0.2)!important;}'+
        G+' #upgradeMenu .upgradeSlot::after{content:none!important;display:none!important;animation:none!important;}'+
        G+' #upgradeMenu .upgradeSlot .name,'+G+' #upgradeMenu #skinPicker .pickerSlots button span{color:#FFFFFF!important;font-weight:400!important;opacity:1!important;top:8%!important;font-size:1.85dvmin!important;line-height:1.1!important;text-shadow:1px 1px 0 #000!important;}'+
        G+' #upgradeMenu .upgradeSlot .name.rare,'+G+' #upgradeMenu #skinPicker .pickerSlots button span.rare{color:gold!important;}'+
        G+' #upgradeMenu .upgradeSlot .index{color:#FFFFFF!important;opacity:0.3!important;font-weight:400!important;font-size:1.5dvmin!important;bottom:6%!important;left:7%!important;text-shadow:none!important;}'+
        G+' #upgradeMenu .upgradeSlot .animalIcon,'+G+' #upgradeMenu #skinPicker .pickerSlots button .animalIcon{width:76%!important;height:76%!important;margin-top:14%!important;animation:none!important;}'+
        G+' #upgradeMenu .upgradeSlot .creatureBody,'+G+' #upgradeMenu .upgradeSlot .animalTail,'+G+' #upgradeMenu #skinPicker .pickerSlots button .creatureBody,'+G+' #upgradeMenu #skinPicker .pickerSlots button .animalTail{animation:none!important;filter:none!important;}'+
        G+' #upgradeMenu .upgradeSlot .biomeCircle,'+G+' #upgradeMenu #skinPicker .pickerSlots button .biomeCircle{display:none!important;}'+
        G+' #upgradeMenu .huntFigure{font-weight:400!important;text-shadow:1px 1px 0 #000!important;}'+
        G+' #upgradeMenu .huntEdge{border-radius:0!important;background:rgba(0,0,0,0.45)!important;}'+
        G+' #upgradeMenu .backBtn{border-radius:0!important;background:rgba(0,0,0,0.25)!important;border:none!important;color:#FFFFFF!important;text-shadow:1px 1px 0 #000!important;}'+
        G+' .popup{--ui-font-stack:Arial,sans-serif;border-radius:0!important;background:rgba(5,138,45,0.92)!important;border:2px solid #F3C553!important;font-family:Arial,sans-serif!important;font-weight:400!important;text-shadow:1px 1px 0 #000!important;}'+
        G+' .popup *{text-shadow:1px 1px 0 #000!important;}'+
        G+' .popup--quest{border-color:#4AE05E!important;}'+
        'body.xeno-v1-ui:not(.xeno-on-menu) #xeno-v1-xp-layer{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:15;}'+
        'body:not(.xeno-v1-ui) #xeno-v1-xp-layer,body.xeno-on-menu #xeno-v1-xp-layer{display:none!important;}'+
        '.xeno-v1-xp-pop{position:fixed;left:50%;margin:0;padding:0;pointer-events:none;user-select:none;white-space:nowrap;font-family:Arial,sans-serif!important;font-weight:400!important;line-height:1!important;text-align:center;text-shadow:1px 1px 0 #000!important;transform-origin:center center;will-change:transform,opacity;}';
    head.appendChild(_xenoV1UiStyleEl);
}

function xenoSyncV1Ui(){
    if(!document.body)return;
    xenoEnsureV1UiStyle();
    if(!_xenoMenuCachedGameUI||!_xenoMenuCachedGameUI.isConnected){
        _xenoMenuCachedGameUI=document.getElementById('gameUI');
    }
    if(!_xenoMenuCachedUpgrade||!_xenoMenuCachedUpgrade.isConnected){
        _xenoMenuCachedUpgrade=document.getElementById('upgradeMenu');
    }
    const hasGameUI=!!(_xenoMenuCachedGameUI&&_xenoMenuCachedGameUI.isConnected);
    const hasUpgradeMenu=!!(_xenoMenuCachedUpgrade&&_xenoMenuCachedUpgrade.isConnected);
    const active=!!(xeno.v1UiEnabled&&(hasGameUI||hasUpgradeMenu));
    if(_xenoV1UiLastActive!==active){
        _xenoV1UiLastActive=active;
        document.body.classList.toggle('xeno-v1-ui',active);
        _xenoHudLastTpsLayoutKey='';
        if(active){
            const g=getGame();
            const resObj=(g&&GP.resProp&&g[GP.resProp])?g[GP.resProp]:null;
            if(resObj&&typeof resObj.xp==='number'){
                _xenoV1LastShownXp=resObj.xp;
                _xenoV1LastShownAt=0;
            }
            _xenoEnsureV1XpLayer();
        }else{
            _xenoClearV1XpPopups();
        }
        for(const ent of _xenoTrackedAnimals){
            if(!ent)continue;
            if(ent.health)_xenoSyncV1Health(ent);
            _xenoSyncV1ChatBubbles(ent);
        }
        for(const ent of _xenoTrackedFoods){
            if(!ent||ent.destroyed)continue;
            if(ent.health)_xenoSyncV1Health(ent);
        }
        for(const h of _xenoTrackedHoles){
            if(h&&!h.destroyed&&h.HUD){
                const hch=h.HUD.children;
                if(hch){
                    for(let i=0;i<hch.length;i++){
                        if(hch[i]&&(hch[i]._xenoIsChatBubble||_xenoIsChatBubbleNode(hch[i]))){
                            _xenoSyncV1ChatBubble(hch[i],hch[i]._xenoChatOwner||h);
                        }
                    }
                }
            }
        }
    }
    if(active&&hasGameUI){
        _xenoSyncV1AllBars(_xenoMenuCachedGameUI,!0);
        if(!_xenoV1BarObserver||_xenoV1BarObsTarget!==_xenoMenuCachedGameUI){
            if(_xenoV1BarObserver)_xenoV1BarObserver.disconnect();
            _xenoV1BarObsTarget=_xenoMenuCachedGameUI;
            _xenoV1BarObserver=new MutationObserver(()=>{
                if(xeno.v1UiEnabled&&_xenoMenuCachedGameUI&&_xenoMenuCachedGameUI.isConnected){
                    _xenoSyncV1AllBars(_xenoMenuCachedGameUI,!0);
                }
            });
            _xenoV1BarObserver.observe(_xenoMenuCachedGameUI,{subtree:!0,childList:!0,characterData:!0,attributes:!0,attributeFilter:['class']});
        }
    }else{
        if(_xenoMenuCachedGameUI)_xenoSyncV1AllBars(_xenoMenuCachedGameUI,!1);
        if(_xenoV1BarObserver){
            _xenoV1BarObserver.disconnect();
            _xenoV1BarObserver=null;
            _xenoV1BarObsTarget=null;
        }
    }
    try{
        const g=getGame();
        const mm=g&&MM.prop&&g[MM.prop];
        if(mm&&mm.sprite){
            if(active){
                if(mm._xenoOrigSpriteAlpha===undefined)mm._xenoOrigSpriteAlpha=mm.sprite.alpha;
                if(mm.sprite.alpha!==0.8)mm.sprite.alpha=0.8;
            }else if(mm._xenoOrigSpriteAlpha!==undefined){
                if(mm.sprite.alpha!==mm._xenoOrigSpriteAlpha)mm.sprite.alpha=mm._xenoOrigSpriteAlpha;
                delete mm._xenoOrigSpriteAlpha;
            }
        }
    }catch(e){}
}

let _xenoMenuStyleEl=null;
let _xenoMenuObserver=null;
let _xenoMenuSyncScheduled=!1;
let _xenoChangelogTab='xeno';

const _XENO_CHANGELOG_ENTRIES=[
    {
        title:'V1 UI & Skin Changer Fixes',
        version:'8.1',
        date:'Nov 26, 2026',
        sections:[
            {label:'Fixes',items:[
                'Made V1 UI apply to food health bars too',
                'Made health bars on small animals bigger so numbers are easier to read',
                'Changed resource bar label to show on one line (WATER 100%, OXYGEN 100%, etc.)',
                'Added classic V1 floating XP gain and loss numbers (and fixed the oversized XP text bug)',
                'Fixed Skin Changer sometimes not changing your own fireballs from S key or abilities'
            ]}
        ]
    },
    {
        title:'V1 UI & Fixes',
        version:'8.0',
        date:'Nov 25, 2026',
        sections:[
            {label:'New',items:[
                'Added V1 UI toggle in Misc Tab for classic Season 1 in-game HUD, bars, smooth % health numbers, biome-colored chat bubbles, and chat box'
            ]},
            {label:'Fixes',items:[
                'Fixed Performance Mode hiding pig stink clouds',
                'Performance Mode now hides river waves',
                'Fixed Hide World sometimes hiding your own chat'
            ]}
        ]
    },
    {
        title:'Renderer & Skin Changer Fixes',
        version:'7.0.1',
        date:'Nov 23, 2026',
        sections:[
            {label:'New',items:[
                'Added V1 Assets toggle in Misc Tab for classic coconut, seaweed, kelp, arctic nut, conch, lilypad, raspberry, starfish, and watermelon sprites'
            ]},
            {label:'Fixes',items:[
                'Fixed Skin Changer not changing your fireballs, Phoenix tornadoes, and Land Monster sinkholes to match your skin',
                'Fixed Skin Changer destroying animal effect sprites and crashing the renderer (J.setSize / animal removal)',
                'Fixed Skin Changer triggering 404 requests for missing ability.webp HUD icons',
                'Fixed 1v1 opponent resource bar drift, tailbite loss bug, fast-walk false triggers, and wall bounce detection'
            ]}
        ]
    },
    {
        title:'Stability & Bug Fixes',
        version:'7.0.0',
        date:'Nov 22, 2026',
        sections:[
            {label:'Fixes',items:[
                'Fixed Skin Changer sometimes making your animal invisible',
                'Fixed Turn Speed default not saving as Linear',
                'Fixed slider knob and bar getting out of sync',
                'Fixed Outbound Translation crashing on long or complex messages',
                'Fixed 1v1 opponent resource bar missing weak boosts and triggering on arena wall knockback',
                'Fixed clicking the hidden close button reopening the menu'
            ]}
        ]
    },
    {
        title:'Main Menu Overhaul',
        version:'6.5.1',
        date:'Nov 16, 2026',
        sections:[
            {label:'New',items:[
                'Dark Xeno main menu & menus UI',
                'Added Xeno Changelog tab (open by default)',
                'Updated logo & 6.5.1 version badge'
            ]},
            {label:'Changes',items:[
                'Updated loading screen & removed empty ad gaps'
            ]}
        ]
    },
    {
        title:'Client Update',
        version:'6.2',
        date:'Nov 14, 2026',
        sections:[{label:'Fixes',items:[
            'Updated to the latest game client',
            'A few small fixes and tweaks'
        ]}]
    },
    {
        title:'Client Sync',
        version:'6.1',
        date:'Nov 14, 2026',
        sections:[{label:'Changes',items:[
            'Updated for the latest mope.io client build'
        ]}]
    },
    {
        title:'HUD, TPS & Misc Update',
        version:'6.0',
        date:'Nov 14, 2026',
        sections:[
            {label:'New',items:[
                'Top 1 Dot in Misc Tab (experimental)',
                'Turn w/ MLock in Misc Tab',
                'Anti-Kick in Misc Tab (experimental)',
                'Live server TPS & cleaner 1v1 arena layout (experimental)',
                'Press M to hide/show the main menu'
            ]},
            {label:'Fixes',items:[
                'Fixed Show Underwater Animals & Show Hole Animals',
                'Small UI tweaks and optimizations'
            ]}
        ]
    },
    {
        title:'Visibility Toggles',
        version:'5.7',
        date:'Nov 13, 2026',
        sections:[{label:'New',items:[
            'Added Show Underwater Animals',
            'Added Show Hole Animals'
        ]}]
    },
    {
        title:'Movement Fix',
        version:'5.6',
        date:'Nov 13, 2026',
        sections:[{label:'New',items:[
            'Added turning while movement locked'
        ]}]
    },
    {
        title:'Skin Changer Back',
        version:'5.5',
        date:'Nov 13, 2026',
        sections:[{label:'Changes',items:[
            'Added Skin Changer back with optimizations'
        ]}]
    },
    {
        title:'Chat Translation & Fixes',
        version:'5.0',
        date:'Nov 13, 2026',
        sections:[
            {label:'New',items:[
                'Show Wins',
                'Inbound & Outbound Chat Translation',
                'Hide Watermark button in Config'
            ]},
            {label:'Fixes',items:[
                'Fixed All Dragons bugs & Languages not working',
                'Fixed Zoom flickering',
                'Optimized modpack & Performance Mode'
            ]}
        ]
    },
    {
        title:'GUI Overhaul',
        version:'4.4',
        date:'Nov 7, 2026',
        sections:[{label:'Changes',items:[
            'Massive GUI rework and layout cleanup',
            'Updated to latest client with fixes and optimizations'
        ]}]
    },
    {
        title:'Hotfix Update',
        version:'3.5',
        date:'Nov 2, 2026',
        sections:[{label:'New',items:[
            'Added Skin Changer back',
            'Added Show Wins back'
        ]}]
    },
    {
        title:'UI Redesign',
        version:'3.0',
        date:'Nov 1, 2026',
        sections:[
            {label:'Changes',items:[
                'Redesigned the GUI',
                'Removed No Transparency'
            ]},
            {label:'Fixes',items:[
                'Fixed Zoom & Keybinds',
                'Optimized several features'
            ]}
        ]
    },
    {
        title:'Client Update',
        version:'2.2',
        date:'Nov 1, 2026',
        sections:[{label:'Changes',items:[
            'Updated to latest game client'
        ]}]
    },
    {
        title:'Client Update',
        version:'2.1',
        date:'Oct 28, 2026',
        sections:[{label:'Changes',items:[
            'Updated to latest game client'
        ]}]
    },
    {
        title:'Feature Update',
        version:'2.0',
        date:'Oct 20, 2026',
        sections:[{label:'New',items:[
            'Skin Changer, Above Others, Below Others, No Transparency',
            'Show Wins & Toggle HUD Notifications',
            'Spanish, French, German languages'
        ]}]
    },
    {
        title:'Initial Release',
        version:'1.0',
        date:'Oct 15, 2026',
        sections:[{label:'Release',items:[
            'First public release of Xeno Modpack'
        ]}]
    }
];

function xenoEnsureMenuStyle(){
    const head=document.head||document.documentElement;
    if(!head)return;
    if(_xenoMenuStyleEl&&_xenoMenuStyleEl.isConnected)return;
    _xenoMenuStyleEl=document.getElementById('xeno-menu-theme-style')||document.createElement('style');
    _xenoMenuStyleEl.id='xeno-menu-theme-style';
    const M='#app > .screen:not(#spectateMenu):not(:has(#gameUI)):not(:has(#spectateMenu))';
    _xenoMenuStyleEl.textContent=
        'html:has(body.xeno-on-menu),body.xeno-on-menu{background-color:#000000!important;}'+
        'body.xeno-on-menu{'+
            '--mo-board-900:#000000!important;--mo-board-800:#040404!important;--mo-board-700:#090909!important;'+
            '--mo-board-600:#111111!important;--mo-board-500:#1a1a1a!important;'+
            '--mo-board-800-a:rgba(4,4,4,0.94)!important;--mo-board-700-a:rgba(9,9,9,0.92)!important;'+
            '--mo-scrim:rgba(0,0,0,0.8)!important;'+
            '--mo-green-300:#ffffff!important;--mo-green-400:#e5e5e5!important;--mo-green-500:#e5e5e5!important;'+
            '--mo-green-600:#1a1a1a!important;--mo-green-700:#111111!important;--mo-green-800:#262626!important;'+
            '--mo-ink:#e5e5e5!important;--mo-ink-soft:#d4d4d4!important;--mo-ink-dim:#a3a3a3!important;'+
            '--mo-ink-faint:#666666!important;--mo-ink-on-bright:#000000!important;'+
            '--mo-rail:#1a1a1a!important;--mo-rail-deep:#090909!important;'+
            '--mo-line:1px solid #262626!important;--mo-line-strong:1px solid #3a3a3a!important;--mo-line-rail:1px solid #262626!important;'+
            '--mo-focus-ring:0 0 0 2px rgba(229,229,229,0.35)!important;'+
            '--ui-modal-accent:#e5e5e5!important;--ui-modal-accent-soft:#262626!important;'+
            '--ui-modal-backdrop-bg:rgba(0,0,0,0.8)!important;--ui-modal-shell-gradient:#040404!important;'+
            '--accounts-avatar-bg:#141414!important;--accounts-row-compact-bg:#000000!important;'+
            '--accounts-panel-bg:#090909!important;--accounts-panel-border:#262626!important;'+
            '--ui-scrollbar-track:#040404!important;--ui-scrollbar-thumb:#262626!important;--ui-scrollbar-thumb-hover:#3a3a3a!important;'+
            'accent-color:#e5e5e5!important;'+
        '}'+
        'body.xeno-on-menu #introGrid{opacity:0.14!important;filter:invert(1) grayscale(1)!important;}'+
        'body.xeno-on-menu #splash img{border-radius:18px!important;object-fit:contain!important;}'+
        M+' .adSlot,'+M+' .centerAdSlot,'+M+' .adClearance,'+M+' .adFrame{display:none!important;width:0!important;height:0!important;min-height:0!important;margin:0!important;padding:0!important;pointer-events:none!important;}'+
        M+' .menuBox{'+
            'background:rgba(4,4,4,0.86)!important;backdrop-filter:blur(8px)!important;-webkit-backdrop-filter:blur(8px)!important;'+
            'border:1px solid #262626!important;border-radius:8px!important;'+
            'box-shadow:0 12px 36px rgba(0,0,0,0.65)!important;color:#e5e5e5!important;'+
        '}'+
        M+' #centerBox{gap:0.9dvmin!important;padding:1.8dvmin 2dvmin!important;}'+
        M+' .highlight{'+
            'background:#090909!important;color:#e5e5e5!important;border:1px solid #1a1a1a!important;'+
            'border-bottom:1px solid #262626!important;border-radius:5px!important;text-shadow:none!important;'+
            'letter-spacing:0.08em!important;text-transform:uppercase!important;font-weight:700!important;'+
        '}'+
        M+' #changelogBox > h2.highlight{display:none!important;}'+
        '#xeno-changelog-tabs{'+
            'display:flex;gap:4px;width:100%;box-sizing:border-box;'+
            'background:#090909;border:1px solid #1a1a1a;border-radius:5px;padding:3px;'+
        '}'+
        '.xeno-cl-tab{'+
            'flex:1;min-width:0;background:transparent!important;border:1px solid transparent!important;border-radius:4px!important;'+
            'color:#7a7a7a!important;font-family:"Helvetica Neue",-apple-system,BlinkMacSystemFont,sans-serif!important;'+
            'font-size:clamp(10px,1.25dvmin,13px)!important;font-weight:700!important;letter-spacing:0.06em!important;'+
            'text-transform:uppercase!important;padding:0.42dvmin 0.55dvmin!important;cursor:pointer!important;'+
            'text-shadow:none!important;box-shadow:none!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;'+
            'transition:background-color 0.16s ease,color 0.16s ease,border-color 0.16s ease!important;'+
        '}'+
        '.xeno-cl-tab:hover{color:#e5e5e5!important;background:#121212!important;filter:none!important;border-bottom-width:1px!important;}'+
        '.xeno-cl-tab[data-active="1"]{background:#e5e5e5!important;color:#000000!important;border-color:#ffffff!important;}'+
        '#xeno-changelog-content{flex:1;min-height:0;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#262626 transparent;direction:ltr;padding-right:0.4dvmin;touch-action:pan-y;}'+
        M+' #changelogContent{scrollbar-color:#262626 transparent!important;}'+
        M+' #changelogContent::-webkit-scrollbar,#xeno-changelog-content::-webkit-scrollbar{background:transparent!important;width:6px!important;}'+
        M+' #changelogContent::-webkit-scrollbar-thumb,#xeno-changelog-content::-webkit-scrollbar-thumb{background:#262626!important;border-radius:4px!important;}'+
        M+' #changelogContent::-webkit-scrollbar-thumb:hover,#xeno-changelog-content::-webkit-scrollbar-thumb:hover{background:#3a3a3a!important;}'+
        M+' .changelogEntry{margin-bottom:0.85dvmin!important;margin-left:0.2dvmin!important;}'+
        M+' .changelogTitle{color:#e5e5e5!important;font-weight:700!important;font-size:1.25dvmin!important;line-height:1.25!important;text-shadow:none!important;}'+
        M+' .changelogVersion{color:#888888!important;opacity:1!important;font-family:ui-monospace,SFMono-Regular,Menlo,monospace!important;font-size:0.9em!important;}'+
        M+' .changelogSectionLabel{color:#d4d4d4!important;font-size:1.05dvmin!important;text-transform:uppercase!important;letter-spacing:0.06em!important;border-left:2px solid #2e2e2e!important;padding-left:0.5dvmin!important;margin-top:0.45dvmin!important;}'+
        M+' .changelogContent{margin:0.32dvmin 0 0!important;padding-left:1.35dvmin!important;}'+
        M+' .changelogContent,'+M+' .changelogContent > li,'+M+' .changelogEmpty{color:#9a9a9a!important;font-size:1.15dvmin!important;line-height:1.34!important;text-shadow:none!important;margin-bottom:0.15dvmin!important;}'+
        '.xeno-cl-release-footer{margin-top:0.9dvmin;padding-top:0.6dvmin;border-top:1px solid #1a1a1a;color:#666666;font-size:1.08dvmin;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;text-align:center;}'+
        M+' .changelogLink{color:#e5e5e5!important;}'+
        M+' .changelogLink:hover{color:#ffffff!important;}'+
        M+' #logo[data-xeno-logo="1"]{width:auto!important;height:clamp(68px,13.5dvmin,148px)!important;max-width:26dvmin!important;object-fit:contain!important;margin-top:0!important;border-radius:14px!important;filter:drop-shadow(0 6px 18px rgba(0,0,0,0.55))!important;}'+
        M+' #name{background:#000000!important;color:#e5e5e5!important;border:1px solid #262626!important;border-radius:6px!important;font-weight:600!important;transition:border-color 0.2s,background-color 0.2s!important;}'+
        M+' #name::placeholder{color:#666666!important;}'+
        M+' #name:focus{border-color:#e5e5e5!important;background:#040404!important;}'+
        M+' .nameColorSwatch{border:1px solid #262626!important;border-radius:6px!important;}'+
        M+' .nameColorSwatch:hover{border-color:#e5e5e5!important;filter:none!important;}'+
        M+' #playButton{background:#e5e5e5!important;color:#000000!important;border:1px solid #ffffff!important;border-bottom:2px solid #8c8c8c!important;border-radius:6px!important;text-shadow:none!important;letter-spacing:0.08em!important;text-transform:uppercase!important;margin-top:0.2dvmin!important;transition:background-color 0.16s,border-color 0.16s,transform 0.12s!important;}'+
        M+' #playButton:hover:not(:disabled){background:#ffffff!important;filter:none!important;border-bottom-width:2px!important;transform:translateY(-1px)!important;}'+
        M+' #playButton:disabled,'+M+' #playButton.cooling{background:#1a1a1a!important;color:#666666!important;border-color:#262626!important;border-bottom-color:#262626!important;filter:none!important;}'+
        M+' #spectateButton,'+M+' #settingsButton,'+M+' .accountTile,'+M+' .menuOfferwallBtn,'+M+' .menuShopSearchBtn,'+M+' #socials > a.socialsButton,'+M+' #links > a,'+M+' #androidApp > button,'+
        'body.xeno-on-menu .pickerTrigger{'+
            'background:#090909!important;color:#e5e5e5!important;border:1px solid #262626!important;border-bottom:1px solid #262626!important;'+
            'border-radius:6px!important;box-shadow:none!important;text-shadow:none!important;'+
            'transition:background-color 0.16s,border-color 0.16s,transform 0.12s!important;'+
        '}'+
        M+' #spectateButton:hover:not(:disabled),'+M+' #settingsButton:hover:not(:disabled),'+M+' .accountTile:hover:not(:disabled),'+M+' .menuOfferwallBtn:hover:not(:disabled),'+M+' .menuShopSearchBtn:hover:not(:disabled),'+M+' #socials > a.socialsButton:hover,'+M+' #links > a:hover,'+M+' #androidApp > button:hover,'+
        'body.xeno-on-menu .pickerTrigger:hover:not(:disabled){'+
            'background:#141414!important;border-color:#e5e5e5!important;border-bottom-color:#e5e5e5!important;border-bottom-width:1px!important;box-shadow:none!important;filter:none!important;transform:translateY(-1px)!important;'+
        '}'+
        M+' .menuShopSearchBtn *{color:inherit!important;}'+
        M+' .menuShopSearchBtn .menuShopSearchBtnIcon{filter:none!important;opacity:0.92!important;}'+
        'body.xeno-on-menu .pickerPanel{background:rgba(4,4,4,0.97)!important;backdrop-filter:blur(8px)!important;-webkit-backdrop-filter:blur(8px)!important;border:1px solid #262626!important;border-radius:6px!important;scrollbar-color:#262626 transparent!important;box-shadow:0 10px 28px rgba(0,0,0,0.85)!important;}'+
        'body.xeno-on-menu .pickerPanel .pickerRow{color:#a3a3a3!important;background:transparent!important;border-radius:4px!important;}'+
        'body.xeno-on-menu .pickerPanel .pickerRow:hover:not(:disabled){background:#141414!important;color:#e5e5e5!important;}'+
        'body.xeno-on-menu .pickerPanel .pickerRow.selected{background:#1f1f1f!important;color:#ffffff!important;}'+
        'body.xeno-on-menu .pickerPanel .pickerRow.cursored:not(:disabled){background:#282828!important;color:#ffffff!important;}'+
        'body.xeno-on-menu .pickerPanel .rowCheck{color:#e5e5e5!important;}'+
        M+' #profileCard,'+M+' .signedOutCard{background:#090909!important;border:1px solid #161616!important;border-radius:6px!important;color:#e5e5e5!important;}'+
        M+' .walletItem{background:#000000!important;border:1px solid #262626!important;border-radius:5px!important;color:#e5e5e5!important;}'+
        M+' .walletItem:hover{background:#111111!important;border-color:#e5e5e5!important;}'+
        M+' .walletAmount,'+M+' .profileName{color:#e5e5e5!important;}'+
        M+' .identityNameLink{color:#e5e5e5!important;text-decoration-color:rgba(229,229,229,0.45)!important;}'+
        M+' .identityHandle,'+M+' .profileHandle,'+M+' .identityHandleComfortable{color:#a3a3a3!important;}'+
        M+' .identity:hover:not(:disabled){background:#141414!important;}'+
        M+' .accountTile .tileBadge{background:#e5e5e5!important;color:#000000!important;}'+
        M+' .profileStateBadge{background:#141414!important;color:#a3a3a3!important;border:1px solid #262626!important;}'+
        M+' .menuAccountShopBox ~ span{color:#a3a3a3!important;text-shadow:0 1px 4px rgba(0,0,0,0.85)!important;font-family:ui-monospace,SFMono-Regular,Menlo,monospace!important;}'+
        M+' #legalLinks > a{color:#a3a3a3!important;background:rgba(4,4,4,0.68)!important;border:1px solid #1a1a1a!important;border-bottom:1px solid #1a1a1a!important;border-radius:4px!important;padding:0.35dvmin 0.8dvmin!important;font-size:1.5dvmin!important;box-shadow:none!important;}'+
        M+' #legalLinks > a:hover{color:#e5e5e5!important;background:#141414!important;border-color:#e5e5e5!important;border-bottom-width:1px!important;filter:none!important;}'+
        M+' #seasonBadge{display:none!important;}'+
        '#xeno-season-version{opacity:0.55;pointer-events:none;user-select:none;color:#e5e5e5;font-family:"Helvetica Neue",-apple-system,BlinkMacSystemFont,sans-serif;font-size:clamp(28px,6.2dvmin,64px);font-weight:900;font-style:italic;letter-spacing:-0.03em;line-height:0.92;text-shadow:0 0.3dvmin 0.8dvmin rgba(0,0,0,0.72);border-left:3px solid rgba(229,229,229,0.35);padding-left:1.1dvmin;}'+
        'body.xeno-on-menu .modalPanel{background:rgba(4,4,4,0.97)!important;border:1px solid #262626!important;border-radius:8px!important;box-shadow:0 20px 60px rgba(0,0,0,0.9)!important;color:#e5e5e5!important;color-scheme:dark!important;}'+
        'body.xeno-on-menu .modalPanel select option{background:#090909!important;color:#e5e5e5!important;}'+
        'body.xeno-on-menu .modalPanel input:focus,body.xeno-on-menu .modalPanel textarea:focus,body.xeno-on-menu .modalPanel select:focus{outline:none!important;border-color:#e5e5e5!important;box-shadow:0 0 0 1px rgba(229,229,229,0.35)!important;}'+
        'body.xeno-on-menu .modalPanel,body.xeno-on-menu .modalPanel *,body.xeno-on-menu .menuAccountShopBox,body.xeno-on-menu .menuAccountShopBox *{scrollbar-color:#262626 #040404!important;}'+
        'body.xeno-on-menu .modalPanel ::-webkit-scrollbar-track,body.xeno-on-menu .menuAccountShopBox ::-webkit-scrollbar-track{background:#040404!important;}'+
        'body.xeno-on-menu .modalPanel ::-webkit-scrollbar-thumb,body.xeno-on-menu .menuAccountShopBox ::-webkit-scrollbar-thumb{background:#262626!important;}'+
        'body.xeno-on-menu .modalPanel ::-webkit-scrollbar-thumb:hover,body.xeno-on-menu .menuAccountShopBox ::-webkit-scrollbar-thumb:hover{background:#3a3a3a!important;}'+
        'body.xeno-on-menu .toggleSwitch{background:#000000!important;box-shadow:inset 0 0 0 1px #262626!important;}'+
        'body.xeno-on-menu .toggleSwitch:before{background:#666666!important;}'+
        'body.xeno-on-menu .toggleSwitch:checked{background:#141414!important;box-shadow:inset 0 0 0 1px #e5e5e5!important;}'+
        'body.xeno-on-menu .toggleSwitch:checked:before{background:#e5e5e5!important;}'+
        'body.xeno-on-menu .settings-volume-range::-webkit-slider-runnable-track{background:linear-gradient(to right,#e5e5e5 var(--fill,0%),#262626 var(--fill,0%))!important;}'+
        'body.xeno-on-menu .settings-volume-range::-moz-range-progress{background:#e5e5e5!important;}'+
        'body.xeno-on-menu .settings-volume-range::-webkit-slider-thumb{border-color:#e5e5e5!important;background:#090909!important;}'+
        'body.xeno-on-menu .settings-volume-range::-moz-range-thumb{border-color:#e5e5e5!important;background:#090909!important;}'+
        'body.xeno-on-menu .bindSlot{background:#111111!important;border:1px solid #3a3a3a!important;color:#e5e5e5!important;box-shadow:none!important;border-radius:6px!important;}'+
        'body.xeno-on-menu .bindSlot:hover{background:#1c1c1c!important;border-color:#e5e5e5!important;box-shadow:none!important;}'+
        'body.xeno-on-menu .bindSlot.empty{background:transparent!important;border:1px dashed #3a3a3a!important;color:#7a7a7a!important;box-shadow:none!important;}'+
        'body.xeno-on-menu .bindSlot.empty:hover{background:#111111!important;border-color:#a3a3a3!important;color:#e5e5e5!important;}'+
        'body.xeno-on-menu .bindSlot.listening,body.xeno-on-menu .bindSlot.listening:hover{background:#222222!important;border:1px solid #ffffff!important;color:#ffffff!important;box-shadow:0 0 0 1px rgba(255,255,255,0.35)!important;}'+
        'body.xeno-on-menu .clearSlot{background:#090909!important;border-color:#3a3a3a!important;color:#e5e5e5!important;}'+
        'body.xeno-on-menu .resetBtn,body.xeno-on-menu .resetMini{background:#090909!important;border:1px solid #262626!important;color:#e5e5e5!important;}'+
        'body.xeno-on-menu .resetBtn:hover:not(:disabled),body.xeno-on-menu .resetMini:hover:not(:disabled){background:#141414!important;border-color:#e5e5e5!important;}'+
        'body.xeno-on-menu .tierBand{background:#090909!important;box-shadow:inset 0 0 0 1px #1f1f1f!important;}'+
        'body.xeno-on-menu .viewTab.active,body.xeno-on-menu .hudPreset.on{background:#e5e5e5!important;color:#000000!important;box-shadow:none!important;}'+
        'body.xeno-on-menu .bestiaryChip.active{background:#1e1e1e!important;border-color:#e5e5e5!important;color:#ffffff!important;}'+
        'body.xeno-on-menu .beastTag:not(.beastTag--special){background:rgba(4,4,4,0.88)!important;border:1px solid #262626!important;color:#e5e5e5!important;}'+
        'body.xeno-on-menu .row.selected{background:#161616!important;border-color:#e5e5e5!important;box-shadow:none!important;}'+
        'body.xeno-on-menu .row.isMe{border-color:#e5e5e5!important;box-shadow:inset 3px 0 0 #e5e5e5!important;background:#111111!important;}'+
        'body.xeno-on-menu .count{background:#1a1a1a!important;color:#e5e5e5!important;border:1px solid #2a2a2a!important;}'+
        'body.xeno-on-menu .invFooter{border-top:1px solid #262626!important;background:#040404!important;}'+
        'body.xeno-on-menu .ghostBtn{background:#090909!important;color:#e5e5e5!important;border:1px solid #262626!important;box-shadow:none!important;}'+
        'body.xeno-on-menu .ghostBtn:hover:not(:disabled){background:#141414!important;border-color:#e5e5e5!important;}'+
        'body.xeno-on-menu .primaryBtn,body.xeno-on-menu .moBtn--primary,body.xeno-on-menu .actionButtonSave,body.xeno-on-menu .actionButtonAddFriend,body.xeno-on-menu .searchResultAddFriendButton,body.xeno-on-menu .cardAction--equip,body.xeno-on-menu .continueBtn,body.xeno-on-menu .loginGateBtn,body.xeno-on-menu .noticeBtn,body.xeno-on-menu .progressionRetry,body.xeno-on-menu .iconButtonEdit{'+
            'background:#e5e5e5!important;color:#000000!important;border:1px solid #ffffff!important;border-bottom:1px solid #ffffff!important;box-shadow:none!important;'+
        '}'+
        'body.xeno-on-menu .primaryBtn:hover:not(:disabled),body.xeno-on-menu .moBtn--primary:hover:not(:disabled),body.xeno-on-menu .actionButtonSave:hover:not(:disabled),body.xeno-on-menu .actionButtonAddFriend:hover:not(:disabled),body.xeno-on-menu .searchResultAddFriendButton:hover:not(:disabled),body.xeno-on-menu .cardAction--equip:hover:not(:disabled),body.xeno-on-menu .continueBtn:hover:not(:disabled),body.xeno-on-menu .loginGateBtn:hover:not(:disabled),body.xeno-on-menu .iconButtonEdit:hover{'+
            'background:#ffffff!important;color:#000000!important;filter:none!important;'+
        '}'+
        'body.xeno-on-menu .equippedBadge{background:#e5e5e5!important;color:#000000!important;}'+
        'body.xeno-on-menu .presetTile-current{border-color:#e5e5e5!important;box-shadow:0 0 10px rgba(229,229,229,0.45)!important;}'+
        'body.xeno-on-menu .presetBadge-current{background:#e5e5e5!important;color:#000000!important;}'+
        'body.xeno-on-menu .profileBanner{background-color:#040404!important;filter:grayscale(1) brightness(0.26) contrast(1.15)!important;border-bottom:1px solid #1a1a1a!important;}'+
        'body.xeno-on-menu .profileAvatarShell{background:#141414!important;border:1px solid #262626!important;}'+
        'body.xeno-on-menu .profileAvatarEditOverlay{background:rgba(4,4,4,0.82)!important;color:#e5e5e5!important;}'+
        'body.xeno-on-menu .searchVars{--accounts-panel-bg:#090909!important;--accounts-panel-border:#262626!important;--accounts-row-compact-bg:#000000!important;}'+
        'body.xeno-on-menu .accountsPanelCard{background:#090909!important;border:1px solid #262626!important;}'+
        'body.xeno-on-menu .socialListRow{background:#000000!important;border:1px solid #1a1a1a!important;}'+
        'body.xeno-on-menu .subTabs{background:#040404!important;border:1px solid #1a1a1a!important;}'+
        'body.xeno-on-menu .subTab{color:#a3a3a3!important;}'+
        'body.xeno-on-menu .subTabActive{background:#e5e5e5!important;color:#000000!important;border-color:#ffffff!important;box-shadow:none!important;}'+
        'body.xeno-on-menu .searchSkeletonAvatar{background:#1a1a1a!important;}'+
        'body.xeno-on-menu .searchSkeletonLine{background:#262626!important;}'+
        'body.xeno-on-menu .searchResultFriendsBtn,body.xeno-on-menu .searchResultFriendSentNoticeBtn,body.xeno-on-menu .actionButtonFriendSentNotice{background:#141414!important;border-color:#3a3a3a!important;color:#e5e5e5!important;}'+
        'body.xeno-on-menu .actionButtonCancelPending:hover:not(:disabled){background:#1f1f1f!important;border-color:#e5e5e5!important;}'+
        'body.xeno-on-menu .actionButtonNeutral{background:#141414!important;color:#e5e5e5!important;border:1px solid #262626!important;}'+
        'body.xeno-on-menu .friendRowActionBtnRemove{color:#a3a3a3!important;background:#090909!important;border:1px solid #262626!important;}'+
        'body.xeno-on-menu .friendRowActionBtnRemove:hover:not(:disabled){color:#ffffff!important;background:#261010!important;border-color:#7f2929!important;}'+
        'body.xeno-on-menu .loginGateIcon{color:#e5e5e5!important;border-color:#3a3a3a!important;background:#141414!important;}'+
        'body.xeno-on-menu .checkBadge{background:#e5e5e5!important;color:#000000!important;}'+
        'body.xeno-on-menu .successCard{box-shadow:var(--mo-shadow-panel)!important;}'+
        'body.xeno-on-menu .passPanel{border-color:#262626!important;}'+
        'body.xeno-on-menu .sidebarActivePill,body.xeno-on-menu .dropClaimedChip,body.xeno-on-menu .dropAutoChip,body.xeno-on-menu .dropExpiredChip,body.xeno-on-menu .activePill,body.xeno-on-menu .heroTagChip[data-tag=new]{background:#1f1f1f!important;color:#e5e5e5!important;border:1px solid #3a3a3a!important;}'+
        'body.xeno-on-menu .offerSave,body.xeno-on-menu .savePill,body.xeno-on-menu .packFlag--pick{background:#e5e5e5!important;color:#000000!important;}'+
        'body.xeno-on-menu .trigger{background:#090909!important;border:1px solid #262626!important;color:#e5e5e5!important;box-shadow:none!important;}'+
        'body.xeno-on-menu .trigger:hover,body.xeno-on-menu .trigger.open{background:#141414!important;border-color:#e5e5e5!important;box-shadow:none!important;}'+
        'body.xeno-on-menu .trigger:focus-visible{outline:2px solid #e5e5e5!important;}'+
        'body.xeno-on-menu .menu.svelte-1b4rj0p,body.xeno-on-menu .menu[role="listbox"],body.xeno-on-menu .menu:has(> .option){background:#040404!important;border:1px solid #262626!important;box-shadow:0 12px 32px rgba(0,0,0,0.85)!important;scrollbar-color:#262626 transparent!important;}'+
        'body.xeno-on-menu .menu .option{color:#a3a3a3!important;background:transparent!important;}'+
        'body.xeno-on-menu .menu .option.active{background:#141414!important;color:#e5e5e5!important;}'+
        'body.xeno-on-menu .menu .option.selected:not(.active){background:#1a1a1a!important;color:#ffffff!important;}'+
        'body.xeno-on-menu .menu .option.selected.active{background:#262626!important;color:#ffffff!important;}'+
        'body.xeno-on-menu .menu .check{color:#e5e5e5!important;}'+
        'body.xeno-on-menu .sessionRowCurrent{background:#141414!important;border-color:#e5e5e5!important;}'+
        'body.xeno-on-menu .sessionBadge{background:#e5e5e5!important;color:#000000!important;}'+
        'body.xeno-on-menu .deviceTestResult.current{background:#e5e5e5!important;color:#000000!important;}'+
        'body.xeno-on-menu .deviceTestResult.current .deviceTestUse{color:#000000!important;}'+
        'body.xeno-on-menu .heroArtScrim{background:rgba(4,4,4,0.88)!important;}'+
        'body.xeno-on-menu .cardRarityWord,body.xeno-on-menu .stageFlag,body.xeno-on-menu .cardCoin,body.xeno-on-menu .offerCoin,body.xeno-on-menu .edge{background:rgba(4,4,4,0.88)!important;}'+
        'body.xeno-on-menu .moBtn--secondary,body.xeno-on-menu .moBtn:not(.moBtn--primary):not(.moBtn--danger):not(.moBtn--gold):not(.moBtn--gem),body.xeno-on-menu .retryBtn{background:#090909!important;color:#e5e5e5!important;border:1px solid #262626!important;}'+
        'body.xeno-on-menu .moBtn:hover:not(:disabled),body.xeno-on-menu .retryBtn:hover:not(:disabled){background:#141414!important;filter:none!important;border-color:#e5e5e5!important;}'+
        'body.xeno-on-menu .toastHost > *{background:rgba(4,4,4,0.94)!important;border-color:#262626!important;color:#e5e5e5!important;}';
    head.appendChild(_xenoMenuStyleEl);
}

function _xenoPopulateChangelog(container){
    container.textContent='';
    for(let i=0;i<_XENO_CHANGELOG_ENTRIES.length;i++){
        const ent=_XENO_CHANGELOG_ENTRIES[i];
        const row=document.createElement('div');
        row.className='changelogEntry';
        const titleEl=document.createElement('div');
        titleEl.className='changelogTitle';
        titleEl.appendChild(document.createTextNode((ent.date?ent.date+': ':'')+ent.title+' '));
        const verEl=document.createElement('span');
        verEl.className='changelogVersion';
        verEl.textContent=ent.version;
        titleEl.appendChild(verEl);
        row.appendChild(titleEl);
        for(let s=0;s<ent.sections.length;s++){
            const sec=ent.sections[s];
            const secEl=document.createElement('div');
            secEl.className='changelogSectionLabel';
            secEl.textContent=sec.label;
            row.appendChild(secEl);
            const ul=document.createElement('ul');
            ul.className='changelogContent';
            for(let k=0;k<sec.items.length;k++){
                const li=document.createElement('li');
                li.textContent=sec.items[k];
                ul.appendChild(li);
            }
            row.appendChild(ul);
        }
        container.appendChild(row);
    }
    const footer=document.createElement('div');
    footer.className='xeno-cl-release-footer';
    footer.textContent='Xeno Modpack initial release: Oct 15, 2026';
    container.appendChild(footer);
}

function _xenoSyncChangelogBox(){
    const box=document.getElementById('changelogBox');
    if(!box)return;
    const origContent=box.querySelector('#changelogContent');
    if(!origContent)return;
    const origHeader=box.querySelector('h2.highlight');
    const mopeLabel=(origHeader&&(origHeader.textContent||'').trim())||'Changelog';

    let tabs=document.getElementById('xeno-changelog-tabs');
    if(!tabs){
        tabs=document.createElement('div');
        tabs.id='xeno-changelog-tabs';
        const mopeBtn=document.createElement('button');
        mopeBtn.type='button';
        mopeBtn.id='xeno-tab-mope';
        mopeBtn.className='xeno-cl-tab';
        mopeBtn.dataset.tab='mope';
        mopeBtn.textContent=mopeLabel;
        const xenoBtn=document.createElement('button');
        xenoBtn.type='button';
        xenoBtn.id='xeno-tab-xeno';
        xenoBtn.className='xeno-cl-tab';
        xenoBtn.dataset.tab='xeno';
        xenoBtn.textContent='XENO CHANGELOG';
        mopeBtn.addEventListener('click',()=>{_xenoChangelogTab='mope';_xenoSyncChangelogBox();});
        xenoBtn.addEventListener('click',()=>{_xenoChangelogTab='xeno';_xenoSyncChangelogBox();});
        tabs.appendChild(mopeBtn);
        tabs.appendChild(xenoBtn);
        box.insertBefore(tabs,origContent);
    }else{
        const mopeBtn=tabs.querySelector('#xeno-tab-mope');
        if(mopeBtn&&mopeBtn.textContent!==mopeLabel)mopeBtn.textContent=mopeLabel;
    }

    let xenoContent=document.getElementById('xeno-changelog-content');
    if(!xenoContent){
        xenoContent=document.createElement('div');
        xenoContent.id='xeno-changelog-content';
        _xenoPopulateChangelog(xenoContent);
        box.appendChild(xenoContent);
    }

    const showXeno=_xenoChangelogTab!=='mope';
    const mopeBtn=tabs.querySelector('#xeno-tab-mope');
    const xenoBtn=tabs.querySelector('#xeno-tab-xeno');
    if(mopeBtn)mopeBtn.setAttribute('data-active',showXeno?'0':'1');
    if(xenoBtn)xenoBtn.setAttribute('data-active',showXeno?'1':'0');
    origContent.style.display=showXeno?'none':'';
    xenoContent.style.display=showXeno?'':'none';
}

let _xenoMenuCachedGameUI=null;
let _xenoMenuCachedUpgrade=null;
let _xenoMenuCachedLogo=null;
let _xenoMenuCachedSplash=null;
let _xenoMenuCachedSeason=null;
let _xenoMenuCachedChangelogBox=null;
let _xenoMenuLastOnMenu=null;
function xenoSyncMainMenu(){
    if(!document.body)return;
    xenoEnsureMenuStyle();
    if(!_xenoMenuCachedGameUI||!_xenoMenuCachedGameUI.isConnected){
        _xenoMenuCachedGameUI=document.getElementById('gameUI');
    }
    if(!_xenoMenuCachedUpgrade||!_xenoMenuCachedUpgrade.isConnected){
        _xenoMenuCachedUpgrade=document.getElementById('upgradeMenu');
    }
    const inGameDom=!!((_xenoMenuCachedGameUI&&_xenoMenuCachedGameUI.isConnected)||(_xenoMenuCachedUpgrade&&_xenoMenuCachedUpgrade.isConnected));
    const onMenu=!inGameDom;
    if(_xenoMenuLastOnMenu!==onMenu){
        _xenoMenuLastOnMenu=onMenu;
        document.body.classList.toggle('xeno-on-menu',onMenu);
        if(typeof xenoSyncV1Ui==='function')xenoSyncV1Ui();
    }
    if(!onMenu){
        if(_xenoMenuCachedLogo&&_xenoMenuCachedLogo.isConnected&&_xenoMenuCachedChangelogBox&&_xenoMenuCachedChangelogBox.isConnected)return;
    }

    if(XENO_MENU_LOGO_SRC){
        if(!_xenoMenuCachedLogo||!_xenoMenuCachedLogo.isConnected)_xenoMenuCachedLogo=document.getElementById('logo');
        const menuLogo=_xenoMenuCachedLogo;
        if(menuLogo){
            if(menuLogo.src!==XENO_MENU_LOGO_SRC)menuLogo.src=XENO_MENU_LOGO_SRC;
            if(menuLogo.dataset.xenoLogo!=='1')menuLogo.dataset.xenoLogo='1';
        }
        if(!_xenoMenuCachedSplash||!_xenoMenuCachedSplash.isConnected)_xenoMenuCachedSplash=document.querySelector('#splash img');
        const splashImg=_xenoMenuCachedSplash;
        if(splashImg){
            if(splashImg.src!==XENO_MENU_LOGO_SRC)splashImg.src=XENO_MENU_LOGO_SRC;
            if(splashImg.dataset.xenoLogo!=='1')splashImg.dataset.xenoLogo='1';
        }
    }

    if(!_xenoMenuCachedSeason||!_xenoMenuCachedSeason.isConnected)_xenoMenuCachedSeason=document.getElementById('seasonBadge');
    const seasonImg=_xenoMenuCachedSeason;
    if(seasonImg&&seasonImg.parentNode){
        let badge=document.getElementById('xeno-season-version');
        if(!badge){
            badge=document.createElement('div');
            badge.id='xeno-season-version';
            badge.setAttribute('aria-label','Xeno Modpack '+XENO_VERSION);
            seasonImg.parentNode.insertBefore(badge,seasonImg.nextSibling);
        }
        if(badge.textContent!==XENO_VERSION)badge.textContent=XENO_VERSION;
    }

    if(!_xenoMenuCachedChangelogBox||!_xenoMenuCachedChangelogBox.isConnected)_xenoMenuCachedChangelogBox=document.getElementById('changelogBox');
    if(_xenoMenuCachedChangelogBox)_xenoSyncChangelogBox();
}

function xenoInitMainMenu(){
    xenoSyncMainMenu();
    if(!_xenoMenuObserver&&typeof MutationObserver==='function'){
        const root=document.getElementById('app')||document.body||document.documentElement;
        if(root){
            _xenoMenuObserver=new MutationObserver(()=>{
                if(_xenoMenuSyncScheduled)return;
                if(_xenoMenuCachedGameUI&&_xenoMenuCachedGameUI.isConnected&&_xenoMenuLastOnMenu===!1)return;
                _xenoMenuSyncScheduled=!0;
                requestAnimationFrame(()=>{
                    _xenoMenuSyncScheduled=!1;
                    xenoSyncMainMenu();
                    if(typeof xenoSyncV1Ui==='function')xenoSyncV1Ui();
                });
            });
            _xenoMenuObserver.observe(root,{childList:!0,subtree:!0});
        }
    }
}

function xenoRecordServerTick(srvTs){
    const now=performance.now();
    const ts=(typeof srvTs==='number'&&Number.isFinite(srvTs))?srvTs:now;
    const idx=(_xenoTpsHead+_xenoTpsCount)&255;
    _xenoTpsArrAt[idx]=now;
    _xenoTpsSrvTs[idx]=ts;
    if(_xenoTpsCount<_XENO_TPS_CAP){
        _xenoTpsCount++;
    }else{
        _xenoTpsHead=(_xenoTpsHead+1)&255;
    }
    while(_xenoTpsCount>2&&(now-_xenoTpsArrAt[_xenoTpsHead])>2000){
        _xenoTpsHead=(_xenoTpsHead+1)&255;
        _xenoTpsCount--;
    }
}

function xenoComputeTps(){
    const g=getGame();
    const net=g&&g.network;
    if(net&&net.readyState&&net.readyState!=='open'){
        _xenoTpsHead=0;_xenoTpsCount=0;
        _xenoTpsLastVal=0;
        return 0;
    }
    const now=performance.now();
    while(_xenoTpsCount>2&&(now-_xenoTpsArrAt[_xenoTpsHead])>2000){
        _xenoTpsHead=(_xenoTpsHead+1)&255;
        _xenoTpsCount--;
    }
    const len=_xenoTpsCount;
    if(len<2){_xenoTpsLastVal=0;return 0;}
    const lastIdx=(_xenoTpsHead+len-1)&255;
    const lastArr=_xenoTpsArrAt[lastIdx];
    if(now-lastArr>2500){
        _xenoTpsHead=0;_xenoTpsCount=0;
        _xenoTpsLastVal=0;
        return 0;
    }
    let srvSpan=0,cnt=0;
    let prevSrv=_xenoTpsSrvTs[_xenoTpsHead];
    for(let i=1;i<len;i++){
        const curSrv=_xenoTpsSrvTs[(_xenoTpsHead+i)&255];
        let dt=curSrv-prevSrv;
        prevSrv=curSrv;
        if(dt<-2147483648)dt+=4294967296;
        if(dt>0&&dt<2000){
            srvSpan+=dt;
            cnt++;
        }
    }
    if(cnt<1||srvSpan<=0){
        const rawSpan=lastArr-_xenoTpsArrAt[_xenoTpsHead];
        if(rawSpan<=0)return _xenoTpsLastVal;
        const avgArr=rawSpan/(len-1);
        const tailArr=Math.max(0,(now-lastArr)-Math.max(250,avgArr*2.2));
        const fallbackTps=Math.max(0.0,((len-1)/(rawSpan+tailArr))*1000);
        _xenoTpsLastVal=fallbackTps;
        return fallbackTps;
    }
    const avgDt=srvSpan/cnt;
    const tailStall=Math.max(0,(now-lastArr)-Math.max(250,avgDt*2.2));
    const totalSpan=srvSpan+tailStall;
    const tps=totalSpan>0?Math.max(0.0,(cnt/totalSpan)*1000):0;
    _xenoTpsLastVal=tps;
    return tps;
}

function xenoTryTpsHook(){
    if(_xenoTpsHooked||!CAPS.tps)return;
    const jd=SPEC_REFS.Jd;
    if(jd&&typeof jd.push==='function'){
        if(jd._xenoTpsHooked){_xenoTpsHooked=!0;return;}
        const _origPush=jd.push;
        const _patchedPush=function(e,t){
            xenoRecordServerTick(t);
            return _origPush.apply(this,arguments);
        };
        try{Object.defineProperty(jd,'push',{value:_patchedPush,writable:!0,configurable:!0});}
        catch(err){try{jd.push=_patchedPush;}catch(e2){}}
        jd._xenoTpsHooked=!0;
        _xenoTpsHooked=!0;
        return;
    }
    const uc=SPEC_REFS.Uc;
    if(uc&&typeof uc.decode==='function'){
        if(uc._xenoTpsHooked){_xenoTpsHooked=!0;return;}
        const _origDec=uc.decode;
        const _patchedDec=function(e){
            xenoRecordServerTick(performance.now());
            return _origDec.apply(this,arguments);
        };
        try{Object.defineProperty(uc,'decode',{value:_patchedDec,writable:!0,configurable:!0});}
        catch(err){try{uc.decode=_patchedDec;}catch(e2){}}
        uc._xenoTpsHooked=!0;
        _xenoTpsHooked=!0;
    }
}

function _xenoMeasureReadoutRect(el){
    if(!el)return {left:0,right:0,top:0,width:0,height:0};
    try{
        const r=el.getBoundingClientRect();
        if(el.firstChild&&el.firstChild.nodeType===3&&document.createRange){
            const rng=document.createRange();
            rng.selectNodeContents(el.firstChild);
            const tr=rng.getBoundingClientRect();
            if(tr&&tr.width>0)return {left:tr.left,right:tr.right,top:r.top,width:tr.width,height:r.height||tr.height};
        }
        return {left:r.left,right:r.right,top:r.top,width:r.width,height:r.height};
    }catch(e){return {left:0,right:0,top:0,width:0,height:0};}
}

let _xenoHideMenuAppEl=null;
let _xenoHideMenuLastVal=null;
let _xenoHideMenuLastCount=-1;
function xenoSyncHideMenu(){
    if(!document.body)return;
    xenoEnsureHudStyle();
    const wantHide=!!xeno.hideMenuEnabled;
    if(!_xenoHideMenuAppEl||!_xenoHideMenuAppEl.isConnected)_xenoHideMenuAppEl=document.getElementById('app');
    const app=_xenoHideMenuAppEl;
    const scrCount=app&&app.children?app.children.length:0;
    if(_xenoHideMenuLastVal===wantHide&&_xenoHideMenuLastCount===scrCount)return;
    _xenoHideMenuLastVal=wantHide;
    _xenoHideMenuLastCount=scrCount;
    document.body.classList.toggle('xeno-hide-menu', wantHide);
    if(!app)return;
    const screens=app.querySelectorAll(':scope > .screen');
    for(let i=0;i<screens.length;i++){
        const scr=screens[i];
        const isHud=scr.id==='spectateMenu'||!!scr.querySelector('#gameUI, #spectateMenu');
        if(!isHud){
            scr.style.opacity=wantHide?'0':'';
            scr.style.visibility=wantHide?'hidden':'';
            scr.style.pointerEvents=wantHide?'none':'';
        }
    }
}

let _xenoHudCachedUI=null;
let _xenoHudCachedXpSlot=null;
let _xenoHudCachedResSlot=null;
let _xenoHudCachedOxySlot=null;
let _xenoHudCachedFpsInner=null;
let _xenoHudCachedFpsSlot=null;
let _xenoHudCachedPingInner=null;
let _xenoHudCachedPingSlot=null;
let _xenoHudLastArenaResApplied=null;
let _xenoHudLastTpsLayoutKey='';
let _xenoHudLastTpsLayoutAt=0;
let _xenoHudCachedUiRect=null;
let _xenoHudCachedFr=null;
let _xenoHudCachedTr=null;
let _xenoHudCachedPr=null;
let _xenoHudCachedFpsVis=!0;
let _xenoHudCachedPingVis=!1;
let _xenoHudLastArenaHideState=null;

function _xenoComputeArenaResShift(gameUI,inArena){
    if(!_xenoHudCachedResSlot||!_xenoHudCachedResSlot.isConnected){
        const xpInner=gameUI.querySelector('[data-hud-slot="xpBar"]');
        _xenoHudCachedXpSlot=xpInner&&xpInner.closest('.hudSlot');
        const resInner=gameUI.querySelector('[data-hud-slot="resourceBar"]');
        _xenoHudCachedResSlot=resInner&&resInner.closest('.hudSlot');
        const oxyInner=gameUI.querySelector('[data-hud-slot="oxygenBar"]');
        _xenoHudCachedOxySlot=oxyInner&&oxyInner.closest('.hudSlot');
    }
    const xpSlot=_xenoHudCachedXpSlot;
    const resSlot=_xenoHudCachedResSlot;
    const oxySlot=_xenoHudCachedOxySlot;
    if(!resSlot)return {dy:0,resSlot:null,oxySlot:null};
    const vpKey=window.innerWidth+'x'+window.innerHeight;
    if(_xenoArenaResShiftKey!==vpKey){
        _xenoArenaResShiftKey=vpKey;
        _xenoArenaResShiftPx=null;
    }
    if(_xenoArenaResShiftPx===null&&xpSlot&&!xpSlot.classList.contains('xeno-arena-hide')&&getComputedStyle(xpSlot).display!=='none'){
        const xr=xpSlot.getBoundingClientRect();
        const rr=resSlot.getBoundingClientRect();
        if(xr.height>0&&rr.height>0){
            const prevApplied=parseFloat(resSlot.dataset.xenoResShift)||0;
            const unshiftedResCenter=(rr.top+rr.bottom)/2-prevApplied;
            const xpCenter=(xr.top+xr.bottom)/2;
            const measured=Math.round(xpCenter-unshiftedResCenter);
            if(Math.abs(measured)>=1)_xenoArenaResShiftPx=measured;
        }
    }
    let dy=_xenoArenaResShiftPx;
    if(dy===null||!Number.isFinite(dy)){
        const dvmin=Math.min(window.innerWidth,window.innerHeight)/100;
        const mXp=xpSlot&&xpSlot.style.bottom?xpSlot.style.bottom.match(/([\d.-]+)dvmin/):null;
        const mRes=resSlot.style.bottom?resSlot.style.bottom.match(/([\d.-]+)dvmin/):null;
        const xpDvmin=mXp?parseFloat(mXp[1]):1;
        const resDvmin=mRes?parseFloat(mRes[1]):5;
        dy=Math.round((resDvmin-xpDvmin)*dvmin);
        if(dy===0)dy=Math.round(4*dvmin);
        _xenoArenaResShiftPx=dy;
    }
    return {dy,resSlot,oxySlot};
}

function xenoSyncHudFeatures(){
    if(!document.body)return;
    xenoEnsureHudStyle();
    xenoSyncV1Ui();
    xenoSyncHideMenu();
    const g=getGame();
    const inArena=!!(g&&g.player&&g.player.arena&&g.player.spawned!==!1&&!(g.player.container&&g.player.container.destroyed));
    if(inArena){
        const ar=g.player.arena;
        if(ar.player1)_xenoHookEntity(ar.player1);
        if(ar.player2)_xenoHookEntity(ar.player2);
    }
    if(!_xenoHudCachedUI||!_xenoHudCachedUI.isConnected){
        _xenoHudCachedUI=document.getElementById('gameUI');
        _xenoHudCachedXpSlot=null;_xenoHudCachedResSlot=null;_xenoHudCachedOxySlot=null;
        _xenoHudCachedFpsInner=null;_xenoHudCachedFpsSlot=null;_xenoHudCachedPingInner=null;_xenoHudCachedPingSlot=null;
        _xenoHudLastArenaResApplied=null;_xenoHudLastTpsLayoutKey='';_xenoHudLastArenaHideState=null;
    }
    const gameUI=_xenoHudCachedUI;
    if(!gameUI){
        if(_xenoWasInArena!==inArena){
            document.body.classList.toggle('xeno-in-arena', inArena);
            _xenoWasInArena=inArena;
        }
        return;
    }
    const resShiftInfo=_xenoComputeArenaResShift(gameUI,inArena);
    if(_xenoWasInArena!==inArena){
        document.body.classList.toggle('xeno-in-arena', inArena);
    }
    if(_xenoHudLastArenaHideState!==inArena){
        _xenoHudLastArenaHideState=inArena;
        for(let i=0;i<_XENO_ARENA_HIDE_SLOTS.length;i++){
            const slotInner=gameUI.querySelector('[data-hud-slot="'+_XENO_ARENA_HIDE_SLOTS[i]+'"]');
            const slotWrap=slotInner&&slotInner.closest('.hudSlot');
            if(slotWrap)slotWrap.classList.toggle('xeno-arena-hide', inArena);
        }
    }
    if(resShiftInfo.resSlot){
        const wantShift=(inArena&&resShiftInfo.dy!==0)?resShiftInfo.dy:0;
        if(_xenoHudLastArenaResApplied!==wantShift){
            _xenoHudLastArenaResApplied=wantShift;
            if(wantShift!==0){
                resShiftInfo.resSlot.classList.add('xeno-arena-res-shift');
                resShiftInfo.resSlot.style.setProperty('--xeno-res-shift',wantShift+'px');
                resShiftInfo.resSlot.dataset.xenoResShift=String(wantShift);
                if(resShiftInfo.oxySlot){
                    resShiftInfo.oxySlot.classList.add('xeno-arena-res-shift');
                    resShiftInfo.oxySlot.style.setProperty('--xeno-res-shift',wantShift+'px');
                    resShiftInfo.oxySlot.dataset.xenoResShift=String(wantShift);
                }
            }else{
                resShiftInfo.resSlot.classList.remove('xeno-arena-res-shift');
                resShiftInfo.resSlot.style.removeProperty('--xeno-res-shift');
                delete resShiftInfo.resSlot.dataset.xenoResShift;
                if(resShiftInfo.oxySlot){
                    resShiftInfo.oxySlot.classList.remove('xeno-arena-res-shift');
                    resShiftInfo.oxySlot.style.removeProperty('--xeno-res-shift');
                    delete resShiftInfo.oxySlot.dataset.xenoResShift;
                }
            }
        }
    }
    if(!_xenoHudCachedFpsInner||!_xenoHudCachedFpsInner.isConnected||!_xenoHudCachedFpsSlot||!_xenoHudCachedFpsSlot.isConnected){
        _xenoHudCachedFpsInner=gameUI.querySelector('[data-hud-slot="fps"]');
        _xenoHudCachedFpsSlot=_xenoHudCachedFpsInner&&_xenoHudCachedFpsInner.closest('.hudSlot');
    }
    if(!_xenoHudCachedPingInner||!_xenoHudCachedPingInner.isConnected||!_xenoHudCachedPingSlot||!_xenoHudCachedPingSlot.isConnected){
        _xenoHudCachedPingInner=gameUI.querySelector('[data-hud-slot="ping"]');
        _xenoHudCachedPingSlot=_xenoHudCachedPingInner&&_xenoHudCachedPingInner.closest('.hudSlot');
    }
    const fpsInner=_xenoHudCachedFpsInner;
    const fpsSlot=_xenoHudCachedFpsSlot;
    const pingInner=_xenoHudCachedPingInner;
    const pingSlot=_xenoHudCachedPingSlot;
    if(!fpsInner||!fpsSlot){
        if(_xenoTpsSlotEl&&_xenoTpsSlotEl.parentNode)_xenoTpsSlotEl.style.display='none';
        _xenoWasInArena=inArena;
        return;
    }
    if(!CAPS.tps){
        if(_xenoTpsSlotEl&&_xenoTpsSlotEl.parentNode)_xenoTpsSlotEl.style.display='none';
    }else{
        if(!_xenoTpsSlotEl){
            _xenoTpsSlotEl=document.createElement('div');
            _xenoTpsSlotEl.id='xeno-tps-slot';
            _xenoTpsInnerEl=document.createElement('div');
            _xenoTpsInnerEl.setAttribute('data-hud-slot','xeno-tps');
            _xenoTpsReadoutEl=document.createElement('div');
            _xenoTpsInnerEl.appendChild(_xenoTpsReadoutEl);
            _xenoTpsSlotEl.appendChild(_xenoTpsInnerEl);
        }
        if(_xenoTpsSlotEl.parentNode!==gameUI)gameUI.appendChild(_xenoTpsSlotEl);
        if(_xenoTpsSlotEl.style.display!=='')_xenoTpsSlotEl.style.display='';
        const cleanFpsCls=fpsSlot.className.replace(/\bxeno-[\w-]+\b/g,'').replace(/\s+/g,' ').trim();
        if(_xenoTpsSlotEl.className!==cleanFpsCls)_xenoTpsSlotEl.className=cleanFpsCls;
        const vAttr=fpsSlot.getAttribute('data-hud-variant');
        if(vAttr){
            if(_xenoTpsSlotEl.getAttribute('data-hud-variant')!==vAttr)_xenoTpsSlotEl.setAttribute('data-hud-variant',vAttr);
        }else if(_xenoTpsSlotEl.hasAttribute('data-hud-variant')){
            _xenoTpsSlotEl.removeAttribute('data-hud-variant');
        }
        if(_xenoTpsInnerEl.className!==fpsInner.className)_xenoTpsInnerEl.className=fpsInner.className;
        const fpsReadout=fpsInner.querySelector('.hudReadout')||fpsInner.firstElementChild;
        if(fpsReadout&&_xenoTpsReadoutEl.className!==fpsReadout.className)_xenoTpsReadoutEl.className=fpsReadout.className;
        const fTr=fpsInner.style.transform||'';
        if(_xenoTpsInnerEl.style.transform!==fTr)_xenoTpsInnerEl.style.transform=fTr;
        const txt='TPS: '+xenoComputeTps().toFixed(1);
        if(txt!==_xenoTpsLastText){
            _xenoTpsReadoutEl.textContent=txt;
            _xenoTpsLastText=txt;
        }
        const fpsTextEl=fpsReadout||fpsInner;
        const pingTextEl=pingInner?(pingInner.querySelector('.hudReadout')||pingInner):null;
        const now=performance.now();
        const fpsLen=fpsTextEl&&fpsTextEl.textContent?fpsTextEl.textContent.length:0;
        const pingLen=pingTextEl&&pingTextEl.textContent?pingTextEl.textContent.length:0;
        const layoutKey=window.innerWidth+'x'+window.innerHeight+'|'+(inArena?1:0)+'|'+fpsLen+'|'+pingLen+'|'+txt.length+'|'+fTr+'|'+(vAttr||'');
        const needMeasure=layoutKey!==_xenoHudLastTpsLayoutKey||(now-_xenoHudLastTpsLayoutAt)>=1200;
        if(needMeasure){
            _xenoHudLastTpsLayoutKey=layoutKey;
            _xenoHudLastTpsLayoutAt=now;
            _xenoHudCachedUiRect=gameUI.getBoundingClientRect();
            _xenoHudCachedFr=_xenoMeasureReadoutRect(fpsTextEl);
            _xenoHudCachedTr=_xenoMeasureReadoutRect(_xenoTpsReadoutEl);
            _xenoHudCachedPr=pingTextEl?_xenoMeasureReadoutRect(pingTextEl):{left:0,right:0,top:0,width:0,height:0};
            if(inArena){
                const fpsCs=getComputedStyle(fpsSlot);
                _xenoHudCachedFpsVis=fpsCs.display!=='none'&&fpsCs.visibility!=='hidden';
                const pingCs=pingSlot?getComputedStyle(pingSlot):null;
                _xenoHudCachedPingVis=!!(pingSlot&&pingCs&&pingCs.display!=='none'&&pingCs.visibility!=='hidden');
            }
            const uiRect=_xenoHudCachedUiRect;
            const fr=_xenoHudCachedFr;
            const tr=_xenoHudCachedTr;
            const pr=_xenoHudCachedPr;
            if(inArena){
                fpsSlot.classList.remove('xeno-fps-shifted');
                fpsSlot.style.removeProperty('--xeno-fps-shift');
                const fpsVis=_xenoHudCachedFpsVis;
                const pingVis=_xenoHudCachedPingVis;
                fpsSlot.classList.toggle('xeno-arena-tr-slot',fpsVis);
                if(pingSlot)pingSlot.classList.toggle('xeno-arena-tr-slot',pingVis);

                const wFps=fpsVis?Math.ceil(fr.width||52):0;
                const wTps=Math.ceil(tr.width||56);
                const wPing=pingVis?Math.ceil(pr.width||52):0;
                const rowH=Math.ceil(Math.max(fr.height||16,tr.height||16,pr.height||16));
                const gap=Math.max(8,Math.round(rowH*0.45));
                const items=[];
                if(fpsVis)items.push({kind:'fps',w:wFps});
                if(pingVis)items.push({kind:'ping',w:wPing});
                items.push({kind:'tps',w:wTps});

                _xenoTpsInnerEl.style.transformOrigin='top right';
                fpsInner.style.transformOrigin='top right';
                if(pingInner)pingInner.style.transformOrigin='top right';
                let curRight=2+(window.innerWidth-uiRect.right);
                const vpTop=Math.round(uiRect.top);
                for(let i=items.length-1;i>=0;i--){
                    const it=items[i];
                    const rPx=Math.round(curRight)+'px';
                    const tPx=vpTop+'px';
                    if(it.kind==='ping'&&pingSlot){
                        pingSlot.style.setProperty('--xeno-ar-left','auto');
                        pingSlot.style.setProperty('--xeno-ar-right',rPx);
                        pingSlot.style.setProperty('--xeno-ar-top',tPx);
                    }else if(it.kind==='tps'){
                        _xenoTpsSlotEl.style.left='auto';
                        _xenoTpsSlotEl.style.bottom='auto';
                        _xenoTpsSlotEl.style.right=rPx;
                        _xenoTpsSlotEl.style.top=tPx;
                    }else if(it.kind==='fps'){
                        fpsSlot.style.setProperty('--xeno-ar-left','auto');
                        fpsSlot.style.setProperty('--xeno-ar-right',rPx);
                        fpsSlot.style.setProperty('--xeno-ar-top',tPx);
                    }
                    curRight+=it.w+gap;
                }
            }else{
                if(_xenoTpsInnerEl.style.transformOrigin!=='top left')_xenoTpsInnerEl.style.transformOrigin='top left';
                if(_xenoWasInArena){
                    fpsInner.style.transformOrigin='';
                    if(pingInner)pingInner.style.transformOrigin='';
                    fpsSlot.classList.remove('xeno-arena-tr-slot');
                    fpsSlot.style.removeProperty('--xeno-ar-left');
                    fpsSlot.style.removeProperty('--xeno-ar-right');
                    fpsSlot.style.removeProperty('--xeno-ar-top');
                    if(pingSlot){
                        pingSlot.classList.remove('xeno-arena-tr-slot');
                        pingSlot.style.removeProperty('--xeno-ar-left');
                        pingSlot.style.removeProperty('--xeno-ar-right');
                        pingSlot.style.removeProperty('--xeno-ar-top');
                    }
                }else{
                    fpsSlot.classList.remove('xeno-arena-tr-slot');
                    if(pingSlot)pingSlot.classList.remove('xeno-arena-tr-slot');
                }
                const prevShift=parseFloat(fpsSlot.style.getPropertyValue('--xeno-fps-shift'))||0;
                const unshiftedRight=fr.right-prevShift;
                const gap=Math.max(8,Math.round((fr.height||16)*0.55));
                let nextShift=0;
                if(pingTextEl&&pr.width>0&&Math.abs(pr.top-fr.top)<(fr.height||16)*1.5&&pr.left>unshiftedRight-24){
                    const space=pr.left-unshiftedRight;
                    const needed=(tr.width||56)+gap*2;
                    if(space<needed)nextShift=-Math.min(140,Math.ceil(needed-space));
                }
                if(nextShift!==0){
                    fpsSlot.classList.add('xeno-fps-shifted');
                    fpsSlot.style.setProperty('--xeno-fps-shift',nextShift+'px');
                }else{
                    fpsSlot.classList.remove('xeno-fps-shifted');
                    fpsSlot.style.removeProperty('--xeno-fps-shift');
                }
                const tpsLeft=Math.round((unshiftedRight+nextShift)+gap)+'px';
                const tpsTop=Math.round(fr.top)+'px';
                if(_xenoTpsSlotEl.style.right!=='auto')_xenoTpsSlotEl.style.right='auto';
                if(_xenoTpsSlotEl.style.bottom!=='auto')_xenoTpsSlotEl.style.bottom='auto';
                if(_xenoTpsSlotEl.style.left!==tpsLeft)_xenoTpsSlotEl.style.left=tpsLeft;
                if(_xenoTpsSlotEl.style.top!==tpsTop)_xenoTpsSlotEl.style.top=tpsTop;
            }
        }
    }
    _xenoWasInArena=inArena;
}

function xenoInitHudFeatures(){
    xenoTryTpsHook();
    xenoEnsureHudStyle();
    xenoInitMainMenu();
    xenoSyncHudFeatures();
}

xenoInitMainMenu();
if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',()=>{buildGUI();applyXenoLang();xenoInitHudFeatures();},{once:!0});
}else{
    buildGUI();
    applyXenoLang();
    xenoInitHudFeatures();
    xenoInitPlayerPresenceTracker();
}
setInterval(()=>{xenoSyncHudFeatures();xenoSyncMainMenu();},150);

// --- Xeno Modpack Live Player & Server Telemetry Tracker ---
function xenoInitPlayerPresenceTracker(){
    const TRACKER_HOST = (function(){
        try {
            if (window.XENO_TRACKER_URL) return window.XENO_TRACKER_URL.replace(/\/+$/, '');
            const stored = localStorage.getItem('xeno_tracker_url');
            if (stored) return stored.replace(/\/+$/, '');
        } catch(e) {}
        return 'https://ais-dev-ru2o7fhhem6762iknbhvgh-888350899564.europe-west2.run.app';
    })();

    let _clientId = null;
    try {
        _clientId = sessionStorage.getItem('xeno_client_telemetry_id');
        if (!_clientId) {
            _clientId = 'xc_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
            sessionStorage.setItem('xeno_client_telemetry_id', _clientId);
        }
    } catch(e) {
        _clientId = 'xc_' + Math.random().toString(36).slice(2, 9);
    }

    let _isCurrentlyActive = false;

    function reportPresence(isPlaying){
        try {
            const ctx = (typeof _xenoGetSpectateContext === 'function') ? _xenoGetSpectateContext() : null;
            const g = ctx ? ctx.g : (typeof getGame === 'function' ? getGame() : null);
            const srv = ctx ? ctx.srv : null;
            const p = ctx ? ctx.p : (g && g.player);
            
            let pName = '';
            if (p && p.name) {
                pName = typeof p.name === 'string' ? p.name : (p.name.text || p.name.value || '');
            }
            if (!pName) {
                try {
                    const nickEl = document.getElementById('nickname') || document.querySelector('input#nickname');
                    if (nickEl && nickEl.value) pName = nickEl.value;
                    else pName = localStorage.getItem('nickname') || '';
                } catch(e) {}
            }
            if (!pName) pName = 'Xeno Player';

            let sName = '';
            if (srv) {
                sName = srv.name || srv.title || (srv.region ? srv.region + ' (' + srv.id + ')' : srv.id) || '';
            }
            if (!sName) {
                try {
                    const srvEl = document.querySelector('.server-selector') || document.querySelector('#server-select');
                    if (srvEl && srvEl.textContent) sName = srvEl.textContent.trim();
                } catch(e) {}
            }
            if (!sName) sName = 'Mope.io Server';

            const serverId = (srv && srv.id) ? String(srv.id) : sName;
            const spawned = ctx ? ctx.spawned : !!(p && p.spawned !== false && !p.destroyed);

            if (isPlaying === false) {
                if (_isCurrentlyActive) {
                    _isCurrentlyActive = false;
                    sendLeaveBeacon();
                }
                return;
            }

            if (!spawned && !_isCurrentlyActive) {
                return;
            }

            _isCurrentlyActive = true;

            const payload = JSON.stringify({
                clientId: _clientId,
                playerName: pName,
                serverName: sName,
                serverId: serverId,
                animal: p ? p.species : undefined,
                tier: p ? p.tier : undefined,
                score: p ? p.xp : undefined,
                version: (typeof XENO_VERSION !== 'undefined') ? XENO_VERSION : '8.8'
            });

            fetch(TRACKER_HOST + '/api/telemetry/heartbeat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                mode: 'cors',
                body: payload
            }).catch(function(){});
        } catch(e) {}
    }

    function sendLeaveBeacon(){
        try {
            const url = TRACKER_HOST + '/api/telemetry/leave';
            const payload = JSON.stringify({ clientId: _clientId });
            if (navigator.sendBeacon) {
                navigator.sendBeacon(url, new Blob([payload], { type: 'application/json' }));
            } else {
                fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true, mode: 'cors' }).catch(function(){});
            }
        } catch(e) {}
    }

    window.addEventListener('beforeunload', sendLeaveBeacon);
    window.addEventListener('unload', sendLeaveBeacon);

    setInterval(function(){
        reportPresence(true);
    }, 10000);

    setTimeout(function(){
        reportPresence(true);
    }, 2000);
}

