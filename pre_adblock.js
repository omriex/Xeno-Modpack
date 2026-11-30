(function(){
if(window.__xenoAdblockInstalled)return;
window.__xenoAdblockInstalled=!0;
function _xenoIsAdUrl(u){
    if(typeof u!=='string'||!u)return !1;
    const s=u.toLowerCase();
    if(s.startsWith('/')&&!s.startsWith('//'))return !1;
    return s.includes('nitropay')||s.includes('scalibur')||s.includes('rubicon')||s.includes('id5-api')||s.includes('captify')||s.includes('pubads')||s.includes('arcspan')||s.includes('doubleclick')||s.includes('googlesyndication')||s.includes('adscend')||/\/ads-\d+\.js/i.test(s);
}
try{
    if(!document.getElementById('xeno-adblock-style')){
        const st=document.createElement('style');
        st.id='xeno-adblock-style';
        st.textContent='#ad_300x250,#ad_728x90,#left_ad_160x600,#right_ad_160x600,#videoAdWrapper,.nitroAds,.adSlot,.centerAdSlot,.adFrame,.adClearance,iframe[src*="xsolla"],iframe[src*="adscend"]{display:none!important;pointer-events:none!important;width:0!important;height:0!important;min-height:0!important;margin:0!important;padding:0!important;opacity:0!important;}';
        const t=document.head||document.documentElement||document.body;
        if(t)t.appendChild(st);
        else document.addEventListener('DOMContentLoaded',()=>{const h=document.head||document.documentElement||document.body;if(h&&!st.isConnected)h.appendChild(st);},{once:!0});
    }
}catch(e){}
const _xenoFireLoad=(el)=>{
    if(!el||el._xenoLoadFired)return;
    el._xenoLoadFired=!0;
    const fire=()=>{try{el.dispatchEvent(new Event('load'));}catch(e){}};
    if(typeof queueMicrotask==='function')queueMicrotask(fire);else setTimeout(fire,0);
};
const _fireBannerRendered=(id)=>{
    if(typeof id!=='string'||!id||id==='videoAd')return;
    const fire=()=>{try{document.dispatchEvent(new CustomEvent('nitroAds.rendered',{detail:{adUnitCode:id}}));}catch(e){}};
    if(typeof queueMicrotask==='function')queueMicrotask(fire);else setTimeout(fire,0);
};
const _mockNitroQueue=[];
_mockNitroQueue.push=function(...items){
    for(const args of items){
        if(!args)continue;
        if(args[0]==='createAd'&&args[1])_fireBannerRendered(args[1][0]);
        if(args[2]&&typeof args[2]==='function')try{args[2]({});}catch(e){}
    }
    return 0;
};
const mockNitro={
    createAd:(id)=>{_fireBannerRendered(id);return Promise.resolve({});},
    addUserToken:()=>{},
    queue:_mockNitroQueue
};
try{Object.defineProperty(window,'nitroAds',{get:()=>mockNitro,set:()=>{},configurable:!0});}catch(e){}
const _mockScalibur=[];
_mockScalibur.push=function(){return 0;};
_mockScalibur.onSpaNavigate=function(){};
try{Object.defineProperty(window,'scalibur',{get:()=>_mockScalibur,set:()=>{},configurable:!0});}catch(e){}
const mockCrazy={SDK:{ad:{requestAd:()=>{}},banner:{requestBanner:()=>{},requestResponsiveBanner:()=>{},clearBanner:()=>{}},game:{},user:{}}};
try{Object.defineProperty(window,'CrazyGames',{get:()=>mockCrazy,set:()=>{},configurable:!0});}catch(e){}
try{
    const origScriptDesc=Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype,'src');
    if(origScriptDesc&&origScriptDesc.set&&origScriptDesc.get){
        Object.defineProperty(HTMLScriptElement.prototype,'src',{
            configurable:!0,
            set:function(val){
                const sVal=val==null?'':String(val);
                if(_xenoIsAdUrl(sVal)){
                    this._xenoBlockedSrc=sVal;
                    this.setAttribute('data-xeno-blocked','1');
                    _xenoFireLoad(this);
                    return;
                }
                return origScriptDesc.set.call(this,val);
            },
            get:function(){return this._xenoBlockedSrc!==undefined?this._xenoBlockedSrc:origScriptDesc.get.call(this);}
        });
    }
    const NOANIM_KEY='_xeno_noanim_v1';
    const S3CLEAN_KEY='_xeno_s3_clean_v1';
    const S3MISSING_KEY='_xeno_s3_missing_v2';
    const _blankB64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const _blankPngDataUri='data:image/png;base64,'+_blankB64;
    const _blankPng=Uint8Array.from(atob(_blankB64),c=>c.charCodeAt(0));
    const _xenoReadStore=(k)=>{try{const r=localStorage.getItem(k);return r?JSON.parse(r):{};}catch(e){return {};}};
    const _xenoWriteStore=(k,o)=>{
        try{
            const keys=Object.keys(o);
            if(keys.length>450){
                const now=Date.now();
                for(let i=0;i<keys.length;i++){
                    if(!o[keys[i]]||o[keys[i]]<now)delete o[keys[i]];
                }
                const rem=Object.keys(o);
                for(let i=0;i<rem.length-400;i++)delete o[rem[i]];
            }
            localStorage.setItem(k,JSON.stringify(o));
        }catch(e){}
    };
    const _noAnimMap=_xenoReadStore(NOANIM_KEY);
    const _now=Date.now();
    if(!_noAnimMap['ostrich_baby_gold'])_noAnimMap['ostrich_baby_gold']=_now+604800000;
    const _s3Clean=_xenoReadStore(S3CLEAN_KEY);
    const _s3Missing=_xenoReadStore(S3MISSING_KEY);
    const _s3Inflight=new Map();
    const _probePending=new Map();
    let _probeSeq=0;
    const _hasExtBridge=()=>{
        try{return !!(document.documentElement&&document.documentElement.dataset&&document.documentElement.dataset.xenoExtBridge==='1');}catch(e){return !1;}
    };
    window.addEventListener('message',(ev)=>{
        const d=ev&&ev.data;
        if(!d||d.__xenoProbe!=='res'||!d.id)return;
        const cb=_probePending.get(d.id);
        if(cb){
            _probePending.delete(d.id);
            cb({ok:!!d.ok,status:d.status||0});
        }
    });
    const _probeInflight=new Map();
    const _xenoBgProbe=(url)=>{
        if(!_hasExtBridge())return Promise.resolve(null);
        const key=typeof url==='string'?url:'';
        if(!key)return Promise.resolve(null);
        const existing=_probeInflight.get(key);
        if(existing)return existing;
        const p=new Promise((resolve)=>{
            const id='xp_'+(++_probeSeq)+'_'+Math.random().toString(36).slice(2,7);
            const tid=setTimeout(()=>{
                _probePending.delete(id);
                resolve(null);
            },1800);
            _probePending.set(id,(res)=>{
                clearTimeout(tid);
                resolve(res);
            });
            try{window.postMessage({__xenoProbe:'req',id,url:key},'*');}catch(e){clearTimeout(tid);_probePending.delete(id);resolve(null);}
        }).finally(()=>{_probeInflight.delete(key);});
        _probeInflight.set(key,p);
        return p;
    };
    const _xenoNormUrl=(u)=>{
        if(typeof u!=='string'||!u)return '';
        return u.split('#')[0];
    };
    const _xenoIsMissingS3=(u)=>{
        const k=_xenoNormUrl(u);
        if(!k)return !1;
        const exp=_s3Missing[k];
        if(exp&&exp>Date.now())return !0;
        if(exp)delete _s3Missing[k];
        return !1;
    };
    const _xenoMarkMissingS3=(u)=>{
        const k=_xenoNormUrl(u);
        if(!k)return;
        _s3Missing[k]=Date.now()+604800000;
        _xenoWriteStore(S3MISSING_KEY,_s3Missing);
    };
    const _xenoIsCleanS3=(u)=>{
        const k=_xenoNormUrl(u);
        if(!k)return !1;
        const exp=_s3Clean[k];
        return !!(exp&&exp>Date.now());
    };
    const _xenoMarkCleanS3=(u)=>{
        const k=_xenoNormUrl(u);
        if(!k)return;
        if(!_s3Clean[k]||_s3Clean[k]<Date.now()){
            _s3Clean[k]=Date.now()+86400000;
            _xenoWriteStore(S3CLEAN_KEY,_s3Clean);
        }
    };
    const _xenoBlankResponseFor=(u)=>{
        const clean=String(u||'').split('?')[0].split('#')[0].toLowerCase();
        if(clean.endsWith('.json'))return new Response('{}',{status:200,headers:{'Content-Type':'application/json'}});
        return new Response(_blankPng,{status:200,headers:{'Content-Type':'image/png'}});
    };
    window.__xenoIsAssetMissing=(u)=>_xenoIsMissingS3(u);
    window.__xenoHasExtBridge=_hasExtBridge;
    const _canLoadInflight=new Map();
    window.__xenoCanLoadS3=async function(u){
        if(typeof u!=='string'||!u)return !1;
        if(_xenoIsMissingS3(u))return !1;
        if(_xenoIsCleanS3(u))return !0;
        const norm=_xenoNormUrl(u);
        const pending=_canLoadInflight.get(norm);
        if(pending)return pending;
        const job=(async()=>{
            if(_hasExtBridge()){
                const pr=await _xenoBgProbe(u);
                if(!pr)return !1;
                if(pr.ok){_xenoMarkCleanS3(u);return !0;}
                if(pr.status===403||pr.status===404)_xenoMarkMissingS3(u);
                return !1;
            }
            try{
                const res=await origFetch(u,{method:'HEAD',mode:'cors',credentials:'omit'});
                if(res&&res.ok){_xenoMarkCleanS3(u);return !0;}
                if(res&&(res.status===403||res.status===404))_xenoMarkMissingS3(u);
            }catch(e){}
            return !1;
        })().finally(()=>{_canLoadInflight.delete(norm);});
        _canLoadInflight.set(norm,job);
        return job;
    };

    const _xenoFireError=(el)=>{
        if(!el)return;
        const fire=()=>{try{el.dispatchEvent(new Event('error'));}catch(e){}};
        if(typeof queueMicrotask==='function')queueMicrotask(fire);else setTimeout(fire,0);
    };
    const _isSkinAbilImg=(u)=>/\/items\/[^/]+\/ability\.webp(?:[?#]|$)/i.test(u);
    const origImgDesc=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
    const origSetAttr=Element.prototype.setAttribute;
    const origGetAttr=Element.prototype.getAttribute;
    const origRemAttr=Element.prototype.removeAttribute;
    const _handleSkinAbilImg=(el,sVal,applyFn)=>{
        if(!el.crossOrigin)try{el.crossOrigin='anonymous';}catch(e){}
        if(_xenoIsMissingS3(sVal)){
            el._xenoBlockedImgSrc=sVal;
            _xenoFireError(el);
            return;
        }
        if(_xenoIsCleanS3(sVal)||!_hasExtBridge()){
            delete el._xenoBlockedImgSrc;
            return applyFn(sVal);
        }
        el._xenoBlockedImgSrc=sVal;
        _xenoBgProbe(sVal).then((pr)=>{
            if(el._xenoBlockedImgSrc!==sVal)return;
            if(pr&&!pr.ok&&(pr.status===403||pr.status===404)){
                _xenoMarkMissingS3(sVal);
                try{el.dispatchEvent(new Event('error'));}catch(e){}
                return;
            }
            delete el._xenoBlockedImgSrc;
            if(pr&&pr.ok)_xenoMarkCleanS3(sVal);
            try{applyFn(sVal);}catch(e){}
        });
    };
    if(origImgDesc&&origImgDesc.set&&origImgDesc.get){
        Object.defineProperty(HTMLImageElement.prototype,'src',{
            configurable:!0,
            set:function(val){
                let sVal=val==null?'':String(val);
                delete this._xenoBlockedImgSrc;
                if(sVal.includes('s3.mope.io/')){
                    if(_isSkinAbilImg(sVal)){
                        return _handleSkinAbilImg(this,sVal,(u)=>origImgDesc.set.call(this,u));
                    }
                    if(_xenoIsMissingS3(sVal))sVal=_blankPngDataUri;
                    else if(!this.crossOrigin)try{this.crossOrigin='anonymous';}catch(e){}
                }
                return origImgDesc.set.call(this,sVal);
            },
            get:function(){return this._xenoBlockedImgSrc!==undefined?this._xenoBlockedImgSrc:origImgDesc.get.call(this);}
        });
    }
    Element.prototype.setAttribute=function(name,val){
        if(typeof name==='string'&&name.toLowerCase()==='src'){
            const sVal=String(val);
            if(this instanceof HTMLScriptElement&&_xenoIsAdUrl(sVal)){
                this._xenoBlockedSrc=sVal;
                origSetAttr.call(this,'data-xeno-blocked','1');
                _xenoFireLoad(this);
                return;
            }
            if(this instanceof HTMLImageElement){
                delete this._xenoBlockedImgSrc;
                if(sVal.includes('s3.mope.io/')){
                    if(_isSkinAbilImg(sVal)){
                        return _handleSkinAbilImg(this,sVal,(u)=>origSetAttr.call(this,name,u));
                    }
                    if(_xenoIsMissingS3(sVal)){
                        return origSetAttr.call(this,name,_blankPngDataUri);
                    }
                    if(!this.crossOrigin)try{this.crossOrigin='anonymous';}catch(e){}
                }
            }
        }
        return origSetAttr.call(this,name,val);
    };
    Element.prototype.getAttribute=function(name){
        if(this instanceof HTMLImageElement&&typeof name==='string'&&name.toLowerCase()==='src'&&this._xenoBlockedImgSrc!==undefined){
            return this._xenoBlockedImgSrc;
        }
        return origGetAttr.call(this,name);
    };
    Element.prototype.removeAttribute=function(name){
        if(this instanceof HTMLImageElement&&typeof name==='string'&&name.toLowerCase()==='src'){
            delete this._xenoBlockedImgSrc;
        }
        return origRemAttr.call(this,name);
    };

    const _isAssetConsoleNoise=(args)=>{
        try{
            let msg='';
            for(let i=0;i<args.length;i++){
                const a=args[i];
                if(typeof a==='string')msg+=a+' ';
                else if(a&&typeof a.message==='string')msg+=a.message+' ';
            }
            if(!msg)return !1;
            const low=msg.toLowerCase();
            if(low.includes('texture loader')&&(low.includes('not found')||low.includes('placeholder')||low.includes('failed')))return !0;
            if((low.includes('[assets]')||low.includes('loadtextures')||low.includes('failed to load')||low.includes('could not load')||low.includes('unable to load')||low.includes('404'))&&(low.includes('s3.mope.io')||low.includes('mope-prod')||low.includes('.webp')||low.includes('/items/')||low.includes('/inventory/skins/')||low.includes('placeholder')))return !0;
        }catch(e){}
        return !1;
    };
    const origConsoleErr=console.error;
    console.error=function(...args){
        if(_isAssetConsoleNoise(args))return;
        return origConsoleErr.apply(this,args);
    };
    const origConsoleWarn=console.warn;
    console.warn=function(...args){
        if(_isAssetConsoleNoise(args))return;
        return origConsoleWarn.apply(this,args);
    };
    const origFetch=window.fetch;
    window.fetch=async function(...args){
        const rawReq=args[0];
        const reqUrl=typeof rawReq==='string'?rawReq:(rawReq&&rawReq.url?rawReq.url:'');
        if(_xenoIsAdUrl(reqUrl))return new Response('{}',{status:200,headers:{'Content-Type':'application/json'}});
        const animMatch=typeof reqUrl==='string'&&reqUrl.match(/\/inventory\/skins\/([^/?#]+)\/animation(?:[?#]|$)/i);
        if(animMatch){
            let skinKey=animMatch[1];
            try{skinKey=decodeURIComponent(skinKey);}catch(e){}
            const exp=_noAnimMap[skinKey];
            if(exp&&exp>Date.now()){
                return new Response('{"animation":null}',{status:200,headers:{'Content-Type':'application/json'}});
            }
            if(_hasExtBridge()&&!_s3Clean[reqUrl]){
                const pr=await _xenoBgProbe(reqUrl);
                if(pr&&!pr.ok&&(pr.status===403||pr.status===404)){
                    _noAnimMap[skinKey]=Date.now()+604800000;
                    _xenoWriteStore(NOANIM_KEY,_noAnimMap);
                    return new Response('{"animation":null}',{status:200,headers:{'Content-Type':'application/json'}});
                }
                if(pr&&pr.ok)_xenoMarkCleanS3(reqUrl);
            }
            try{
                const res=await origFetch.apply(this,args);
                if(res&&(res.status===403||res.status===404)){
                    _noAnimMap[skinKey]=Date.now()+604800000;
                    _xenoWriteStore(NOANIM_KEY,_noAnimMap);
                    return new Response('{"animation":null}',{status:200,headers:{'Content-Type':'application/json'}});
                }
                return res;
            }catch(e){
                return new Response('{"animation":null}',{status:200,headers:{'Content-Type':'application/json'}});
            }
        }
        if(typeof reqUrl==='string'&&reqUrl.includes('s3.mope.io/')){
            if(_xenoIsMissingS3(reqUrl))return _xenoBlankResponseFor(reqUrl);
            const normUrl=_xenoNormUrl(reqUrl);
            const existing=_s3Inflight.get(normUrl);
            if(existing){
                const r=await existing;
                return r.clone();
            }
            const job=(async()=>{
                if(_hasExtBridge()&&!_xenoIsCleanS3(reqUrl)){
                    const pr=await _xenoBgProbe(reqUrl);
                    if(pr&&!pr.ok&&(pr.status===403||pr.status===404)){
                        _xenoMarkMissingS3(reqUrl);
                        return _xenoBlankResponseFor(reqUrl);
                    }
                    if(pr&&pr.ok)_xenoMarkCleanS3(reqUrl);
                }
                const init=Object.assign({},args[1]||{});
                if(!init.mode)init.mode='cors';
                if(!init.credentials)init.credentials='omit';
                try{
                    const res=await origFetch.call(this,typeof rawReq==='string'?reqUrl:new Request(rawReq,init),typeof rawReq==='string'?init:undefined);
                    if(res&&res.ok){
                        _xenoMarkCleanS3(reqUrl);
                        return res;
                    }
                    if(res&&(res.status===403||res.status===404)){
                        _xenoMarkMissingS3(reqUrl);
                        return _xenoBlankResponseFor(reqUrl);
                    }
                    return res;
                }catch(err){
                    _xenoMarkMissingS3(reqUrl);
                    return _xenoBlankResponseFor(reqUrl);
                }
            })();
            _s3Inflight.set(normUrl,job);
            try{
                const out=await job;
                return out.clone();
            }finally{
                _s3Inflight.delete(normUrl);
            }
        }
        return origFetch.apply(this,args);
    };
    const origOpen=XMLHttpRequest.prototype.open;
    const _mockXhr=(xhr,bodyText)=>{
        const mockSend=()=>{
            try{Object.defineProperty(xhr,'readyState',{value:4,configurable:!0,writable:!0})}catch(e){}
            try{Object.defineProperty(xhr,'status',{value:200,configurable:!0,writable:!0})}catch(e){}
            try{Object.defineProperty(xhr,'responseText',{value:bodyText,configurable:!0,writable:!0})}catch(e){}
            try{Object.defineProperty(xhr,'response',{value:bodyText,configurable:!0,writable:!0})}catch(e){}
            if(xhr.onload)try{xhr.onload()}catch(e){}
            if(xhr.onreadystatechange)try{xhr.onreadystatechange()}catch(e){}
            try{xhr.dispatchEvent(new Event('load'))}catch(e){}
        };
        try{Object.defineProperty(xhr,'send',{value:mockSend,configurable:!0,writable:!0})}catch(e){xhr.send=mockSend;}
        try{Object.defineProperty(xhr,'setRequestHeader',{value:()=>{},configurable:!0,writable:!0})}catch(e){xhr.setRequestHeader=()=>{};}
        try{Object.defineProperty(xhr,'abort',{value:()=>{},configurable:!0,writable:!0})}catch(e){xhr.abort=()=>{};}
    };
    XMLHttpRequest.prototype.open=function(method,url,...rest){
        if(_xenoIsAdUrl(url)){
            _mockXhr(this,'{}');
            return;
        }
        if(typeof url==='string'){
            const animMatch=url.match(/\/inventory\/skins\/([^/?#]+)\/animation(?:[?#]|$)/i);
            if(animMatch){
                let skinKey=animMatch[1];
                try{skinKey=decodeURIComponent(skinKey);}catch(e){}
                const exp=_noAnimMap[skinKey];
                if(exp&&exp>Date.now()){
                    _mockXhr(this,'{"animation":null}');
                    return;
                }
            }
            if(url.includes('s3.mope.io/')&&_xenoIsMissingS3(url)){
                const clean=url.split('?')[0].split('#')[0].toLowerCase();
                _mockXhr(this,clean.endsWith('.json')?'{}':'');
                return;
            }
        }
        return origOpen.apply(this,[method,url,...rest]);
    };
}catch(e){}
})();