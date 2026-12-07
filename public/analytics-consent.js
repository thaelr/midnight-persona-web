/* First-party consent controller for midnightpersona.app. No third-party tags in the frame until opt-in. */
(() => {
  'use strict';
  const origin = 'https://midnightpersona.app';
  const ga = 'G-SZJ5CMGDQ3';
  const disable = 'ga-disable-' + ga;
  window[disable] = true;
  if (location.origin !== origin) return;

  const screens = {
    home: ['/', 'Midnight Persona'],
    homeEn: ['/en/', 'Midnight Persona'],
    homeRu: ['/ru/', 'Midnight Persona'],
    homeAr: ['/ar/', 'Midnight Persona'],
    characters: ['/#characters', 'Characters'],
    chats: ['/#chats', 'Chats'],
    terms: ['/terms', 'Terms'],
    privacy: ['/privacy', 'Privacy'],
    about: ['/about', 'About'],
    aboutRu: ['/about/ru', 'About'],
    aboutAr: ['/about/ar', 'About']
  };
  const homeScreens = new Map([['/', 'home'], ['/en', 'homeEn'], ['/ru', 'homeRu'], ['/ar', 'homeAr']]);
  const campaignKeys = new Set(['utm_source','utm_medium','utm_campaign','utm_term','utm_content',
    'utm_id','utm_source_platform','utm_creative_format','utm_marketing_tactic','gclid','gbraid','wbraid','yclid']);
  const sources = new Set(['google','yandex','bing','telegram','vk','facebook','instagram','youtube','newsletter']);
  const mediums = new Set(['organic','cpc','ppc','paidsearch','display','social','referral','email']);
  const recognizedHosts = new Set(['www.google.com','google.com','www.google.ru','www.google.co.il',
    'www.google.de','www.google.co.uk','www.google.fr','yandex.ru','ya.ru','yandex.com','www.yandex.com',
    'www.bing.com','bing.com','duckduckgo.com','www.youtube.com','t.me','vk.com','www.facebook.com',
    'www.instagram.com','www.reddit.com']);
  function cleanReferrer(raw) {
    try {
      const url = new URL(raw);
      return url.protocol === 'https:' && !url.port && recognizedHosts.has(url.hostname)
        ? 'https://' + url.hostname + '/' : '';
    } catch { return ''; }
  }
  function campaign() {
    const p = new URLSearchParams(location.search);
    const google = ['gclid','gbraid','wbraid'].some(key => p.has(key));
    const source = p.has('yclid') ? 'yandex' : google ? 'google' : p.get('utm_source')?.toLowerCase();
    const medium = p.has('yclid') || google ? 'cpc' : p.get('utm_medium')?.toLowerCase();
    return {source: sources.has(source) ? source : '', medium: mediums.has(medium) ? medium : ''};
  }
  function screen() {
    const path = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
    const legal = path === '/terms' || path === '/privacy';
    for (const [key, value] of new URLSearchParams(location.search)) {
      if (legal && key === 'lang' && /^(ru|en|ar)$/.test(value)) continue;
      if (!campaignKeys.has(key)) return null;
    }
    if (homeScreens.has(path)) {
      if (!location.hash) return homeScreens.get(path);
      return ({'#characters': 'characters', '#chats': 'chats'})[location.hash] || null;
    }
    if (location.hash) return null;
    return ({'/terms': 'terms', '/privacy': 'privacy', '/about': 'about',
      '/about/ru': 'aboutRu', '/about/ar': 'aboutAr'})[path] || null;
  }

  function metrikaId(value) {
    return typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value) ? Number(value) : 0;
  }

  /* Tags run in an empty first-party document with a fixed URL/title and no referrer.
     The parent only supplies an allowlisted screen name. It never supplies its URL or DOM. */
  if (location.pathname === '/analytics-frame' || location.pathname === '/analytics-frame.html') {
    if (window.parent === window || location.search || location.hash) return;
    let started = false;
    let yandex = 0;
    let previous = '';
    function load(src) {
      const tag = document.createElement('script');
      tag.async = true;
      tag.referrerPolicy = 'no-referrer';
      tag.src = src;
      document.head.append(tag);
    }
    function gtag() { window.dataLayer.push(arguments); }
    window.mpAnalyticsView = (name, counter, entry = {}) => {
      if (!Object.hasOwn(screens, name)) return;
      const [path, title] = screens[name];
      const url = origin + path;
      if (previous === url) return;
      const page = {page_location: url, page_title: title, page_referrer: previous || cleanReferrer(entry.referrer)};
      const labeled = new URL(url);
      if (!previous && sources.has(entry.source)) {
        page.campaign_source = entry.source;
        labeled.searchParams.set('utm_source', entry.source);
      }
      if (!previous && mediums.has(entry.medium)) {
        page.campaign_medium = entry.medium;
        labeled.searchParams.set('utm_medium', entry.medium);
      }
      document.title = title;
      if (!started) {
        started = true;
        // Some SDK initialization requests read the frame URL directly.
        // Only the first screen changes frame history; later views are explicit.
        history.replaceState(null, '', labeled.href);
        window[disable] = false;
        window.dataLayer = [];
        window.gtag = gtag;
        gtag('consent', 'default', {analytics_storage: 'granted', ad_storage: 'denied',
          ad_user_data: 'denied', ad_personalization: 'denied'});
        gtag('set', page);
        gtag('js', new Date());
        gtag('config', ga, {...page, send_page_view: true, allow_google_signals: false,
          allow_ad_personalization_signals: false});
        load('https://www.googletagmanager.com/gtag/js?id=' + ga);
        yandex = metrikaId(counter);
        if (yandex) {
          window.ym = function () { (window.ym.a ||= []).push(arguments); };
          window.ym.l = Date.now();
          window.ym(yandex, 'init', {url: labeled.href, referrer: page.page_referrer,
            defer: false, clickmap: false, trackLinks: false,
            trackHash: false, webvisor: false, accurateTrackBounce: false, ecommerce: false,
            sendTitle: false, childIframe: false});
          load('https://mc.yandex.ru/metrika/tag.js');
        }
      } else {
        gtag('set', page);
        gtag('event', 'page_view', {...page, send_to: ga});
        if (yandex) window.ym(yandex, 'hit', labeled.href, {title, referer: page.page_referrer});
      }
      previous = url;
    };
    window.mpAnalyticsStop = () => {
      window[disable] = true;
      if (yandex) window.ym(yandex, 'destruct');
    };
    return;
  }

  if (window.parent !== window || window.mpAnalyticsController) return;
  window.mpAnalyticsController = true;
  const counter = document.currentScript?.dataset.metrikaId || '';
  const yandex = metrikaId(counter);
  const key = 'mp.analytics.v1.' + (yandex || 'ga');
  let entry = screen() ? {...campaign(), referrer:cleanReferrer(document.referrer)} : {};
  // Private hash routes can return to the catalogue. An OAuth/payment callback
  // must finish its navigation without an overlay adding a history entry.
  const canPromptAfterNavigation = Boolean(screen()) || (!location.search && homeScreens.has(location.pathname.replace(/\/$/, '') || '/') &&
    /^#(?:chats\/[\w-]+|character\/\d+|profile)$/.test(location.hash));
  const remember = () => {
    try {
      const saved = localStorage.getItem(key);
      return ['yes', 'necessary', 'no'].includes(saved) ? saved : null;
    } catch { return null; }
  };
  let choice = remember();
  let frame;
  function stop() {
    if (!frame) return;
    frame.contentWindow?.mpAnalyticsStop?.();
    frame.remove();
    frame = null;
  }
  function sync() {
    if (!document.body) return;
    const name = screen();
    if (choice !== 'yes' || !name) { stop(); return; }
    if (!frame) {
      frame = document.createElement('iframe');
      frame.hidden = true;
      frame.title = 'Analytics';
      frame.setAttribute('aria-hidden', 'true');
      frame.referrerPolicy = 'no-referrer';
      frame.addEventListener('load', sync);
      frame.src = '/analytics-frame';
      document.body.append(frame);
      return;
    }
    if (frame.contentWindow?.mpAnalyticsView) {
      frame.contentWindow.mpAnalyticsView(name, counter, entry);
      entry = {};
    }
  }
  function clearIdentifiers() {
    const metricCookie = name => yandex && (['_ym_uid','_ym_d','_ym_isad','_ym_visorc'].includes(name)
      || name.startsWith('_ym' + yandex + '_') || name.startsWith('_ym_' + yandex + '_'));
    const names = document.cookie.split(';').map(item => item.trim().split('=')[0]);
    for (const name of names) {
      if (name !== '_ga' && name !== '_ga_SZJ5CMGDQ3' && !metricCookie(name)) continue;
      for (const domain of ['', '; Domain=midnightpersona.app']) {
        document.cookie = name + '=; Max-Age=0; Path=/; Secure; SameSite=Lax' + domain;
      }
    }
    if (!yandex) return;
    try {
      for (const name of Object.keys(localStorage)) {
        if (metricCookie(name)) localStorage.removeItem(name);
      }
    } catch { /* Storage can be disabled by the visitor. */ }
  }
  function setChoice(next, persist) {
    choice = next;
    if (persist) {
      try { localStorage.setItem(key, next); } catch { /* Applies to this page. */ }
    }
    if (next !== 'yes') {
      stop();
      clearIdentifiers();
    }
    sync();
    window.dispatchEvent(new Event('mp-analytics-choice'));
  }
  // Preserve existing choices and let the shared site dialog manage the interface.
  window.mpAnalyticsConsent = {
    getChoice: () => choice,
    choose(next) {
      if (['yes', 'necessary', 'no'].includes(next)) setChoice(next, true);
    },
    canPromptHere: () => canPromptAfterNavigation && Boolean(screen())
  };
  window.addEventListener('storage', e => {
    if (e.key === key || e.key === null) setChoice(remember(), false);
  });
  window.addEventListener('hashchange', sync);
  window.addEventListener('popstate', sync);
  window.addEventListener('mp-home-path', sync);
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', sync);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync, {once:true});
  else sync();
})();
