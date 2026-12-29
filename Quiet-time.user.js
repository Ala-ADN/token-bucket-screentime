// ==UserScript==
// @name         Quiet time · messages and Stories
// @namespace    local.quiet-time
// @version      2.1.0
// @description  Time messages, Stories, profiles, posts and individual Reels. Block feeds and keep YouTube search and videos untimed.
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
  // A username can look like a top-level route. Keep feed and discovery routes reserved.
  const igReserved=new Set(('about accounts ads api blog challenge channels clips create developer developers '+
    'direct directory discover download explore feed feeds following foryou hashtags home live login music '+
    'notifications p popular press reel reels saved search share stories suggested suggestions tags trending tv web').split(' '));
  const fbReserved=new Set(('ads bookmarks business community discover events explore favorites feed feeds '+
    'friends fundraisers games gaming groups home latest live marketplace media memories menu messages '+
    'news newsfeed notifications pages people permalink photo photos posts profile public reel reels saved '+
    'search share shorts stories story suggested trending video videos watch web').split(' '));
  const igHost=/^(www\.|m\.)?instagram\.com$/i;
  const fbHost=/^(www\.|m\.|mbasic\.|web\.|touch\.|mobile\.|free\.|basic\.|[a-z]{2}-[a-z]{2}\.)?facebook\.com$/i;
  function reelId(host,path) {
    // Preserve case in Instagram shortcodes. Bare Reels tabs never identify a video.
    if(igHost.test(host)){
      const m=path.match(/^\/(?:[\w.]+\/)?reels?\/([\w-]+)\/?$/i);
      if(m && !/^(audio|create|explore|feed|following|liked|saved|trending|videos)$/i.test(m[1])) return m[1];
    }
    if(fbHost.test(host)){
      return path.match(/^\/reels?\/(\d+)\/?$/i)?.[1] ||
             path.match(/^\/share\/r\/([\w-]+)\/?$/i)?.[1] || null;
    }
    return null;
  }
  function route(host,path,search='') {
    const h = host.toLowerCase(), p = path.toLowerCase();
    if (/^(www\.|m\.)?youtube\.com$/.test(h)) {
      const discovery=p==='/' || /^\/(shorts|feed\/(trending|explore))(\/|$)/.test(p);
      return discovery ? 'search' : 'pass';
    }
    if (/(^|\.)fb\.watch$/.test(h)) return 'stop';
    if (/^\/(accounts|login(\.php)?|logout(\.php)?|checkpoint|challenge|auth|recover|two_step_verification|two_factor|security|privacy|settings|help|dialog|oauth|device|consent|policies|legal|confirmemail\.php|reg|signup|password|identify|hacked)(\/|$)/.test(p)) return 'pass';
    if (/(^|\.)messenger\.com$/.test(h)) return 'meter';
    if (reelId(h,path)) return 'reel';
    const name=p.match(/^\/([\w.]+)\/?$/)?.[1];
    if (igHost.test(h)) {
      if (p==='/') return 'tray';
      if (/^\/(direct|stories)(\/|$)/.test(p)) return 'meter';
      if (/^\/(?:[\w.]+\/)?(?:p|tv)\/[\w-]+\/?$/.test(p)) return 'meter';
      if (/^\/_u\/[\w.]+\/?$/.test(p)) return 'meter';
      return name && name.length<=30 && !igReserved.has(name) ? 'meter' : 'stop';
    }
    if (fbHost.test(h)) {
      if (/^\/(messages|messenger|calls)(\/|$)/.test(p)) return 'meter';
      const params=new URLSearchParams(search);
      if (p==='/profile.php' && /^\d+$/.test(params.get('id'))) return 'meter';
      if (/^\/(?:story|permalink)\.php$/.test(p) && params.get('story_fbid')) return 'meter';
      if (/^\/photo(?:\.php|\/)?$/.test(p) && params.get('fbid')) return 'meter';
      if (/^\/(?:[\w.]+\/posts|groups\/[\w.-]+\/(?:posts|permalink)|share\/p)\/[\w-]+\/?$/.test(p)) return 'meter';
      if (/^\/people\/[^/]+\/\d+\/?$/.test(p)) return 'meter';
      if (/^\/[\w.]+\/photos\/(?:[\w.]+\/)?\d+\/?$/.test(p)) return 'meter';
      return name && !name.endsWith('.php') && !fbReserved.has(name) ? 'meter' : 'stop';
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
  const reelCSS = `
    html[data-quiet-reel], html[data-quiet-reel] body {
      overflow:hidden!important; overscroll-behavior:none!important; touch-action:pinch-zoom!important
    }
    html[data-quiet-reel] :is([aria-label="Next reel" i],[aria-label="Previous reel" i],
      [aria-label="Next video" i],[aria-label="Previous video" i]),
    html[data-quiet-reel] :is(button,[role=button]):has(svg:is([aria-label="Next" i],[aria-label="Previous" i]))
      { display:none!important }
  `;
  const facebookCSS = `
    :is([role=navigation],[role=banner]) a:is([href="/"],[href^="/watch"],[href^="/marketplace"],
      [href^="/groups"],[href^="/gaming"],[href^="/reel"]) { display:none!important }
  `;

  // Single-page apps can change routes without reloading the userscript.
  function watchPath(refresh) {
    let path=location.pathname+location.search;
    const check=()=>{
      const current=location.pathname+location.search;
      if(path===current) return;
      path=current;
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
    const instagram=igHost.test(location.hostname);
    const facebook=fbHost.test(location.hostname);
    const pageCSS=`
      html[data-quiet-gate] body {visibility:hidden!important;pointer-events:none!important}
      html[data-quiet-gate] {overflow:hidden!important}
    ` + (youtube ? youtubeCSS : instagram ? instagramCSS+reelCSS : facebook ? facebookCSS+reelCSS : '');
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
    const feedLock=Symbol('Reels feed');
    let lockedReel=null, reelVideo=null;
    function allowVideo(media) {
      if(!lockedReel || root.hasAttribute('data-quiet-gate') ||
         lockedReel!==reelId(location.hostname,location.pathname)) return false;
      if(reelVideo?.isConnected && media!==reelVideo) return false;
      const link=media.closest('a[href]');
      const linkedId=link && reelId(link.hostname,link.pathname);
      if(linkedId && linkedId!==lockedReel) return false;
      const rect=media.getBoundingClientRect();
      if(rect.height && (rect.bottom<=0 || rect.top>=window.innerHeight)) return false;
      reelVideo=media;
      return true;
    }
    // A blocked page can start playing video after the overlay is already visible.
    document.addEventListener('play',event=>{
      const media=event.target;
      if(!(media instanceof HTMLMediaElement)) return;
      const page=route(location.hostname,location.pathname,location.search);
      if(page==='stop'||page==='search'||(page==='reel'&&!allowVideo(media))||
          (page==='tray'&&media.closest('article,[role=article],[role=feed]'))||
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
        const blocked=route(location.hostname,location.pathname,location.search)==='search';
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
    // Only lock navigation inside a Reel. Normal posts, profiles and inboxes remain scrollable.
    if(instagram || facebook){
      function stopAdvance(event){
        if(!reelId(location.hostname,location.pathname)) return;
        if(event.ctrlKey || event.metaKey || event.altKey) return;
        if(event.type==='touchmove' && event.touches?.length>1) return;
        if(event.type==='keydown'){
          if(event.target.closest?.('input,textarea,select,[contenteditable=true],[role=textbox],[role=slider]')) return;
          if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End','j','k','J','K'].includes(event.key)) return;
        }
        if(event.type==='click'){
          const link=event.target.closest?.('a[href]');
          const id=link && reelId(link.hostname,link.pathname);
          const control=event.target.closest?.('button,[role=button]');
          const label=control?.getAttribute('aria-label') || control?.querySelector('svg[aria-label]')?.getAttribute('aria-label') || '';
          if(!(id && id!==lockedReel) && !/^(next|previous)( reel| video)?$/i.test(label)) return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      // Catch same-tab advances before a new document can reset the Reel lock.
      window.navigation?.addEventListener('navigate',event=>{
        if(!lockedReel || !event.cancelable || event.navigationType==='traverse') return;
        const dest=new URL(event.destination.url);
        const id=reelId(dest.hostname,dest.pathname);
        if(id && id!==lockedReel) event.preventDefault();
      });
      for(const type of ['wheel','touchmove','keydown','click']){
        window.addEventListener(type,stopAdvance,{capture:true,passive:false});
      }
    }
    function currentMode(){
      const page=route(location.hostname,location.pathname,location.search);
      if(page!=='reel'){
        // The Reels feed sometimes replaces its own URL with the first clip.
        lockedReel=page==='stop' && /\/reels?\/?$/i.test(location.pathname) ? feedLock : null;
        reelVideo=null;
        root.removeAttribute('data-quiet-reel');
        return page;
      }
      const id=reelId(location.hostname,location.pathname);
      lockedReel??=id;
      root.toggleAttribute('data-quiet-reel',true);
      // Fail closed if the site advances on its own. Leaving the viewer resets the lock.
      if(id!==lockedReel) return 'stop';
      return 'meter';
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
          if(!v.srcObject && !v.paused && (mode!=='meter'||lockedReel)) v.pause();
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
      const next=currentMode();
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
      if(lockedReel && lockedReel!==feedLock){
        for(const v of document.querySelectorAll('video')){
          if(!v.paused && (next==='stop'||!running||!allowVideo(v))) pauseMedia(v);
        }
      }
      const stop=mode==='stop', pass=mode==='pass';
      messenger.hidden=!stop||instagram;
      direct.hidden=stories.hidden=!stop||!instagram;
      links.hidden=!stop;
      desc.hidden=stop;
      if(stop||pass){
        availableAt.hidden=true;
        title.classList.remove('clock');
        enter.hidden=true;
        title.textContent=lockedReel && lockedReel!==feedLock?'One Reel at a time':'Feed blocked';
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
