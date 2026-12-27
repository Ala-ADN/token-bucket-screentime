// ==UserScript==
// @name         Quiet time · messages and Stories
// @namespace    local.quiet-time
// @version      1.1.0
// @description  One refillable time balance for Messenger, Instagram Direct and Stories. Closes the timed tab at zero.
// @match        https://*.facebook.com/*
// @match        https://*.messenger.com/*
// @match        https://*.instagram.com/*
// @run-at       document-start
// @inject-into  content
// @noframes
// @grant        window.close
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// ==/UserScript==

(() => {
  'use strict';
  // Minutes. Start on first use and at local midnight. Refill while away, up to capacity.
  const plan = { start: 5, perHour: 3, capacity: 12, daily: 45 };
  const MIN = 60000, KEY = 'quiet-clock-v1';
  const cap = plan.capacity * MIN, limit = plan.daily * MIN;
  const midnight = t => new Date(t).setHours(0,0,0,0);
  const remaining = s => Math.max(0, Math.min(s.free,limit-s.spent));
  function calculate(old, now, since = null) {
    if (!old || ![old.at,old.free,old.spent].every(Number.isFinite)) {
      old = {at:now,free:plan.start*MIN,spent:0};
    }
    const day = midnight(now);
    let {at,free,spent} = old;
    if (day !== midnight(at)) {
      // Discard yesterday's balance. Refill from today's midnight, including offline time.
      at = day; free = plan.start*MIN; spent = 0;
    }
    const elapsed = Math.max(0, now-at);
    const use = since === null ? 0 : Math.min(elapsed,Math.max(0, now-since));
    // Refill only during time not spent using the balance.
    free = Math.min(cap, free+(elapsed-use)*plan.perHour/60);
    const debit = Math.max(0, Math.min(use,free,limit-spent));
    return {at:now,free:Math.max(0,free-debit),spent:spent+debit};
  }
  function route(host,path) {
    const h = host.toLowerCase(), p = path.toLowerCase();
    if (/^\/(accounts|login(\.php)?|logout(\.php)?|checkpoint|challenge|auth|recover|two_step_verification|two_factor|security|privacy|settings|help|dialog|oauth|device|consent|policies|legal|confirmemail\.php|reg|signup|password|identify|hacked)(\/|$)/.test(p)) return 'pass';
    if (/(^|\.)messenger\.com$/.test(h)) return 'meter';
    if (/^(www\.|m\.)?instagram\.com$/.test(h)) {
      if (p==='/') return 'tray';
      return /^\/(direct|stories)(\/|$)/.test(p) ? 'meter' : 'stop';
    }
    if (/^(www\.|m\.|mbasic\.|web\.|touch\.|mobile\.|free\.|basic\.|[a-z]{2}-[a-z]{2}\.)?facebook\.com$/.test(h)) {
      return /^\/(messages|messenger|calls)(\/|$)/.test(p) ? 'meter' : 'stop';
    }
    return 'pass';
  }
  function unlockTime(s) {
    const tomorrow = new Date(s.at); tomorrow.setHours(24,0,0,0);
    const wait = limit-s.spent < MIN ? Infinity : Math.max(0, MIN-s.free)*60/plan.perHour;
    return Math.min(tomorrow.getTime(),s.at+Math.ceil(wait));
  }
  // No page content, account identifiers, URLs or message text are stored.
  function init() {
    const root=document.documentElement;
    const style=document.createElement('style');
    style.textContent=`
      html[data-quiet-gate] body {visibility:hidden!important;pointer-events:none!important}
      html[data-quiet-gate] {overflow:hidden!important}
      html[data-quiet-tray] main article,html[data-quiet-tray] [role=article],
      html[data-quiet-tray] [role=feed] {display:none!important}
    `;
    root.append(style);
    const host=document.createElement('div');
    host.style.cssText='all:initial!important;display:block!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important';
    const shadow=host.attachShadow({mode:'closed'});
    // Construct the controls without inserting untrusted HTML.
    const node=(tag,parent,label='')=>{
      const n=document.createElement(tag); n.textContent=label; parent.append(n); return n;
    };
    node('style',shadow,`
      *{box-sizing:border-box} [hidden]{display:none!important}
      section,button{color-scheme:dark;font:16px/1.5 system-ui,sans-serif;color:#f2f2f3}
      section{height:100%;display:grid;place-items:center;background:#101113;pointer-events:auto;overflow:auto;text-align:center}
      div{width:min(100vw,30rem);padding:1.25rem}
      h1{font-size:clamp(1.6rem,5vw,2.3rem);font-weight:500;line-height:1.15;letter-spacing:-.035em;margin:0}
      h1.clock{font-size:clamp(3rem,12vw,5rem);font-weight:400;font-variant-numeric:tabular-nums;letter-spacing:-.05em}
      p{margin:.65rem 0 1.6rem;color:#c4c6cb;white-space:pre-line}
      button,a{pointer-events:auto;cursor:pointer}
      button{border:0;border-radius:4px;padding:.5rem 1.25rem;background:#f2f2f3;color:#101113;font-weight:500}
      a,#leave{color:#c4c6cb;text-decoration:underline;text-underline-offset:4px;padding:.5rem;background:none;font-weight:400}
      #leave{display:block;margin:.65rem auto 0;font-size:.9rem}
      :focus-visible{outline:2px solid #eee;outline-offset:4px}
      #badge{position:absolute;top:5px;left:50%;transform:translateX(-50%);font-size:13px;font-weight:400;padding:4px 10px;background:#17181b;color:#f2f2f3;white-space:nowrap;font-variant-numeric:tabular-nums}
      #badge.last{color:#ffe0a6}
    `);
    const gate=node('section',shadow), box=node('div',gate), title=node('h1',box), desc=node('p',box);
    const enter=node('button',box,'Start');
    const messenger=node('a',box,'Messenger'); messenger.href='https://www.facebook.com/messages/';
    const direct=node('a',box,'Instagram Direct'); direct.href='https://www.instagram.com/direct/inbox/';
    const stories=node('a',box,'Stories'); stories.href='https://www.instagram.com/';
    const leave=node('button',box,'Close tab'); leave.id='leave';
    function closeTab(){
      // Violentmonkey grants window.close for the calling tab only.
      try {window.close();} catch { /* The page stays covered if closing is denied. */ }
    }
    leave.onclick=closeTab;
    const badge=node('button',shadow); badge.id='badge'; badge.title='Pause and save the remaining time';
    root.append(host);
    // Keep keyboard focus out of the page while the stop screen is up.
    let madeInert=null;
    function guard(block){
      if(block && document.body && !document.body.hasAttribute('inert')){
        madeInert=document.body;
        madeInert.setAttribute('inert','');
      }
      if(!block && madeInert){madeInert.removeAttribute('inert'); madeInert=null;}
    }
    let mode='', running=false, since=null, resumeUntil=0, pausedHere=false, priorFocus=null;
    let latest=GM_getValue(KEY,null);
    const read=now=>calculate(latest,now);
    function store(s) { latest=s; GM_setValue(KEY,s); }
    function settle(now) {
      if(since===null) return;
      // A suspended browser or sleeping computer should not drain the balance.
      const s=calculate(latest,now,now-since>5000 ? null : since);
      if(now-since>5000){running=false;resumeUntil=0;}
      since=null; store(s);
      if(remaining(s)<1){running=false;pausedHere=false;resumeUntil=0;}
    }
    function screen(block) {
      const change=root.hasAttribute('data-quiet-gate')!==block;
      gate.hidden=!block; badge.hidden=block||mode==='pass';
      guard(block);
      if(!change) return;
      if(block) priorFocus=document.activeElement;
      root.toggleAttribute('data-quiet-gate',block);
      if(block){
        for(const v of document.querySelectorAll('video,audio')){
          if(!v.srcObject && !v.paused && mode!=='meter') v.pause();
        }
        if(!enter.hidden) enter.focus({preventScroll:true});
      }else if(priorFocus?.isConnected) priorFocus.focus({preventScroll:true});
    }
    function silenceStories(){
      if(!location.hostname.endsWith('instagram.com'))return;
      const selector=mode==='tray' ? 'article video,[role=article] video,[role=feed] video' :
        !running && (mode==='stop'||location.pathname.startsWith('/stories/')) ? 'video' : '';
      if(selector) for(const v of document.querySelectorAll(selector)) if(!v.srcObject&&!v.paused)v.pause();
    }
    function render(now=Date.now()){
      const next=route(location.hostname,location.pathname);
      const wasActive=since!==null;
      if(wasActive)settle(now);
      // Never close an idle tab, a fresh visit, or a page that has left the timed routes.
      const expired=wasActive && remaining(latest)<1 && (next==='meter'||next==='tray');
      if(mode!==next){
        if(!['tray','meter'].includes(mode)||!['tray','meter'].includes(next)){
          running=false;resumeUntil=0;
        }
        mode=next;
        root.toggleAttribute('data-quiet-tray',mode==='tray');
      }
      silenceStories();
      const stop=mode==='stop', pass=mode==='pass';
      messenger.hidden=!stop||!location.hostname.endsWith('facebook.com');
      direct.hidden=stories.hidden=!stop||!location.hostname.endsWith('instagram.com');
      title.className='';
      if(stop||pass){
        enter.hidden=true;
        title.textContent='Feed blocked';
        desc.textContent='Still available';
        screen(stop);return;
      }
      if(!latest || midnight(latest.at)!==midnight(now))store(read(now));
      const s=read(now), left=remaining(s);
      if(!document.hasFocus()||document.hidden){
        if(running){running=false;resumeUntil=now+15000;}
      }else if(resumeUntil>now && left>0){
        running=true;resumeUntil=0;
      }
      if(left<1){running=false;pausedHere=false;}
      if(running){
        since=now;
        badge.textContent=(left<=MIN?'Tab closes in '+Math.ceil(left/1000)+'s':Math.ceil(left/MIN)+' min')+'  ·  Pause';
        badge.className=left<=MIN?'last':'';
        screen(false);return;
      }
      const ready=left>=MIN || (left>=1000 && (pausedHere || (limit-s.spent<MIN && s.free>=limit-s.spent)));
      enter.hidden=!ready;
      const at=new Date(Math.ceil(unlockTime(s)/60000)*60000).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
      if(ready){
        const seconds=Math.floor(left/1000);
        title.className='clock';
        title.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
        desc.textContent='Time left. This tab closes at zero.';
      }else{
        title.textContent=limit-s.spent<MIN?'Done for today':'Time is refilling';
        desc.textContent='Available again at '+at+'.';
      }
      screen(true);
      if(expired)closeTab();
    }
    enter.onclick=()=>{if(!enter.hidden){running=true;pausedHere=true;resumeUntil=0;render();}};
    badge.onclick=()=>{running=false;resumeUntil=0;render();};
    GM_addValueChangeListener(KEY,(_k,_prev,value,remote)=>{
      if(remote&&value&&(!latest||value.at>=latest.at)) latest=value;
    });
    const refresh=()=>render();
    for(const ev of ['focus','blur','pageshow','popstate','hashchange'])window.addEventListener(ev,refresh);
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('pagehide',()=>{settle(Date.now());running=false;resumeUntil=0;});
    render();
    setInterval(()=>{if(!document.hidden||since!==null)refresh();},1000);
  }
  if(document.documentElement) init();
  else {
    const observer=new MutationObserver(()=>{if(document.documentElement){observer.disconnect();init();}});
    observer.observe(document,{childList:true});
  }
})();
