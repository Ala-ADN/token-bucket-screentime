// ==UserScript==
// @name         Quiet time · messages and Stories
// @namespace    local.quiet-time
// @version      2.0.0
// @description  Time Messenger, Instagram Direct and Stories. Block social feeds and keep YouTube search and videos untimed.
// @match        https://*.facebook.com/*
// @match        https://*.messenger.com/*
// @match        https://*.instagram.com/*
// @match        https://*.fb.watch/*
// @match        https://youtube.com/*
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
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
    if (/^(www\.|m\.)?youtube\.com$/.test(h)) {
      const discovery=p==='/' || /^\/(shorts|feed\/(trending|explore))(\/|$)/.test(p);
      return discovery ? 'search' : 'pass';
    }
    if (/(^|\.)fb\.watch$/.test(h)) return 'stop';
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
  // CSS also applies to content inserted after the initial page load.
  const youtubeCSS = `
    ytd-browse[page-subtype="home"], ytd-reel-shelf-renderer, ytm-reel-shelf-renderer,
    ytd-rich-shelf-renderer[is-shorts], ytm-shorts-lockup-view-model,
    ytm-shorts-lockup-view-model-v2, yt-shorts-lockup-view-model,
    ytd-watch-flexy #related, ytm-watch-next-secondary-results-renderer,
    .ytp-ce-element, .ytp-endscreen-content,
    a[href^="/shorts/"], a[href="/shorts"],
    ytd-guide-entry-renderer:has(a[href^="/shorts"]),
    ytd-mini-guide-entry-renderer:has(a[href^="/shorts"]),
    ytd-video-renderer:has(a[href^="/shorts/"]),
    ytd-rich-item-renderer:has(a[href^="/shorts/"]),
    ytm-video-with-context-renderer:has(a[href^="/shorts/"]) { display:none!important }
  `;
  const instagramCSS = `
    html[data-quiet-tray] main article,
    html[data-quiet-tray] [role=main] article,
    html[data-quiet-tray] [role=article],
    html[data-quiet-tray] [role=feed],
    html[data-quiet-tray] main a:is([href*="/p/"],[href*="/reel/"]),
    html[data-quiet-tray] main [role=listitem]:has(a:is([href*="/p/"],[href*="/reel/"])),
    a:is([href="/reels/"],[href="/reels"],[href="/explore/"],[href="/explore"]) { display:none!important }
  `;
  const facebookCSS = `
    :is([role=navigation],[role=banner]) a:is([href="/"],[href^="/watch"],[href^="/marketplace"],
      [href^="/groups"],[href^="/gaming"],[href^="/reel"]) { display:none!important }
  `;

  // Single-page apps can change routes without reloading the userscript.
  function watchPath(refresh) {
    let path=location.pathname;
    const check=()=>{
      if(path===location.pathname) return;
      path=location.pathname;
      refresh();
    };
    window.addEventListener('popstate',check);
    window.addEventListener('pageshow',check);
    window.navigation?.addEventListener('currententrychange',check);
    document.addEventListener('yt-navigate-finish',check);
    setInterval(check,300);
  }

  // Adopt the sheet directly where supported, even on pages restricting inline styles.
  function addStyles(target,css){
    if ('adoptedStyleSheets' in target) {
      try {
        const sheet=new CSSStyleSheet();
        sheet.replaceSync(css);
        target.adoptedStyleSheets=[...target.adoptedStyleSheets,sheet];
        return;
      } catch { /* Some userscript sandboxes do not share the page's CSSStyleSheet realm. */ }
    }
    const style=document.createElement('style');
    style.textContent=css;
    (target===document ? document.documentElement : target).append(style);
  }

  // No page content, account identifiers, URLs or message text are stored.
  function init() {
    const root=document.documentElement;
    const youtube=/^(www\.|m\.)?youtube\.com$/.test(location.hostname);
    const instagram=/^(www\.|m\.)?instagram\.com$/.test(location.hostname);
    const facebook=/(^|\.)facebook\.com$/.test(location.hostname);
    const pageCSS=`
      html[data-quiet-gate] body {visibility:hidden!important;pointer-events:none!important}
      html[data-quiet-gate] {overflow:hidden!important}
    ` + (youtube ? youtubeCSS : instagram ? instagramCSS : facebook ? facebookCSS : '');
    addStyles(document, pageCSS);
    const host=document.createElement('div');
    host.style.cssText='all:initial!important;display:block!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important';
    const shadow=host.attachShadow({mode:'closed'});
    // Construct the controls without inserting untrusted HTML.
    const node=(tag,parent,label='')=>{
      const n=document.createElement(tag); n.textContent=label; parent.append(n); return n;
    };
    addStyles(shadow,`
      section, button, input { color-scheme: dark; font: 16px system-ui, sans-serif; pointer-events: auto; }
      section:not([hidden]) {
        height: 100%; overflow: auto; display: grid; place-items: center;
        text-align: center; background: Canvas; color: CanvasText;
      }
      h1 { font-size: 24px; }
      h1.clock { font-size: min(72px, 18vw); }
      time:not([hidden]) { display: block; font-size: min(56px, 12vw); }
      #badge { position: absolute; top: 0; left: 50%; transform: translateX(-50%); font-size: 14px; }
    `);
    const gate=node('section',shadow), box=node('div',gate);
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
    function pauseMedia(media){
      if(!media.srcObject && !media.paused) media.pause();
    }
    // A blocked page can start playing video after the overlay is already visible.
    document.addEventListener('play',event=>{
      const media=event.target;
      if(!(media instanceof HTMLMediaElement)) return;
      const page=route(location.hostname,location.pathname);
      if(page==='stop'||page==='search'||(page==='tray'&&media.closest('article,[role=article],[role=feed]'))||
          (instagram&&location.pathname.startsWith('/stories/')&&root.hasAttribute('data-quiet-gate'))){
        pauseMedia(media);
      }
    },true);
    document.addEventListener('DOMContentLoaded',()=>guard(root.hasAttribute('data-quiet-gate')),{once:true});

    // YouTube never reads, writes or subscribes to the shared clock.
    if(youtube){
      const form=node('form',box);
      form.action=location.origin+'/results';
      form.method='get';
      const query=node('input',form);
      query.type='search';
      query.name='search_query';
      query.required=true;
      query.placeholder='Search YouTube';
      query.setAttribute('aria-label','Search YouTube');
      form.append(' ');
      node('button',form,'Search').type='submit';
      function updateYouTube(){
        const blocked=route(location.hostname,location.pathname)==='search';
        gate.hidden=!blocked;
        root.toggleAttribute('data-quiet-gate',blocked);
        guard(blocked);
        if(blocked){
          for(const media of document.querySelectorAll('video,audio')) pauseMedia(media);
          query.focus({preventScroll:true});
        }
      }
      updateYouTube();
      watchPath(updateYouTube);
      return;
    }
    const title=node('h1',box), desc=node('p',box);
    const availableAt=node('time',box);
    const links=node('p',box);
    const messenger=node('a',links,'Messenger'); messenger.href='https://www.facebook.com/messages/';
    const direct=node('a',links,'Instagram Direct'); direct.href='https://www.instagram.com/direct/inbox/';
    links.append(' ');
    const stories=node('a',links,'Stories'); stories.href='https://www.instagram.com/';
    const enter=node('button',box,'Start');
    box.append(' ');
    const leave=node('button',box,'Close tab'); leave.id='leave';
    function closeTab(){
      // The userscript manager grants window.close for the calling tab only.
      try {window.close();} catch { /* The page stays covered if closing is denied. */ }
    }
    leave.onclick=closeTab;
    const badge=node('button',shadow); badge.id='badge'; badge.title='Pause and save the remaining time';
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
      if(!instagram)return;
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
      messenger.hidden=!stop||instagram;
      direct.hidden=stories.hidden=!stop||!instagram;
      links.hidden=!stop;
      desc.hidden=stop;
      if(stop||pass){
        availableAt.hidden=true;
        title.classList.remove('clock');
        enter.hidden=true;
        title.textContent='Feed blocked';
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
        screen(false);return;
      }
      const ready=left>=MIN || (left>=1000 && (pausedHere || (limit-s.spent<MIN && s.free>=limit-s.spent)));
      enter.hidden=!ready;
      availableAt.hidden=ready;
      title.classList.toggle('clock',ready);
      if(ready){
        const seconds=Math.floor(left/1000);
        title.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
        desc.textContent='This tab closes at zero.';
      }else{
        title.textContent=limit-s.spent<MIN?'Done for today':'Time is refilling';
        desc.textContent='Available again at';
        availableAt.textContent=new Date(Math.ceil(unlockTime(s)/MIN)*MIN)
          .toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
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
    watchPath(refresh);
    for(const ev of ['focus','blur','pageshow','hashchange'])window.addEventListener(ev,refresh);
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
