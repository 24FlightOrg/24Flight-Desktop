/* 24Flight Desktop — application shell.
   Builds the sidebar, moves page content into the main region, and wires up
   window controls, navigation, the status bar, and the signed-in user menu.

   Page contract: put content inside <div id="top-bar"></div> ... actually:
   every page still contains <div class="top-bar" id="top-bar"></div>, and the
   real page content should be wrapped in <div id="app-content">...</div>.
   Optionally set window.topBarSettings = { title, hideNav, hideSidebar,
   navActive } before this script loads. */
(function () {
  var ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4z"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>',
    autopilot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" opacity="0"/><path d="M2.5 19h19"/><path d="M12 3v3"/><path d="M5 21c4.5-6 9.5-9 14-9"/><circle cx="12" cy="8" r="2"/></svg>',
    tcas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>',
    overlay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/><path d="M7 12l3-4 2 3 3-5 2 6"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>'
  };

  var NAV = [
    { section: 'Main' },
    { id: 'home', label: 'Home', href: '/index.html', icon: ICONS.home },
    { section: 'Flight tools' },
    { id: 'map', label: 'Live Map', href: '/areas/map.html', icon: ICONS.map },
    { id: 'autopilot', label: 'Autopilot', href: '/areas/autopilot.html', icon: ICONS.autopilot },
    { id: 'tcas', label: 'TCAS Monitor', href: '/areas/tcas.html', icon: ICONS.tcas },
    { id: 'overlay', label: 'Game Overlay', href: '/areas/overlay.html', icon: ICONS.overlay }
  ];

  function loadScript(src) {
    var s = document.createElement('script');
    s.src = src;
    s.async = true;
    document.body.appendChild(s);
    return s;
  }

  function activeNavId(settings) {
    if (settings && settings.navActive) return settings.navActive;
    var p = window.location.pathname;
    if (p === '/' || p.indexOf('index.html') !== -1) return 'home';
    if (p.indexOf('/map.html') !== -1) return 'map';
    if (p.indexOf('/autopilot.html') !== -1) return 'autopilot';
    if (p.indexOf('/tcas.html') !== -1) return 'tcas';
    if (p.indexOf('/overlay.html') !== -1 && p.indexOf('/areas/') !== -1) return 'overlay';
    return null;
  }

  function renderSidebar(aside, settings) {
    var active = activeNavId(settings);
    var html = '<div class="sidebar-brand"><img class="sidebar-logo" src="/assets/24flight.png" alt=""><span class="sidebar-word-wrap"><span class="sidebar-word"><span class="num">24</span>Flight</span><span class="sidebar-sub" style="display:block;">Desktop</span></span></div>';
    html += '<nav class="sidebar-nav">';
    NAV.forEach(function (item) {
      if (item.section) {
        html += '<div class="nav-section-label">' + item.section + '</div>';
      } else {
        var tcasAttr = item.id === 'tcas' ? ' data-tcas-nav="1"' : '';
        html += '<a class="nav-item' + (item.id === active ? ' active' : '') + '"' + tcasAttr + ' href="' + item.href + '">' + item.icon + '<span class="nav-item-text">' + item.label + '</span></a>';
      }
    });
    html += '</nav>';
    html += '<div class="sidebar-foot">' +
      '<div class="sidebar-user"><span class="user-avatar" id="sb-avatar">?</span><span class="sidebar-user-info"><span class="sidebar-user-name" id="sb-username">Signed in</span><span class="sidebar-user-sub" style="display:block;">Pilot</span></span></div>' +
      '<button class="sidebar-logout" id="sb-logout" type="button">' + ICONS.logout + '<span>Sign out</span></button>' +
      '</div>';
    aside.innerHTML = html;
  }

  function wireWindowControls() {
    function bind(id, fn) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', function (e) { e.preventDefault(); try { fn(); } catch (err) { console.error(err); } });
    }
    var wc = window.windowControl;
    if (!wc) return;
    bind('minimize-btn', function () { wc.minimize(); });
    bind('maximize-btn', function () { wc.maximize(); });
    bind('close-btn', function () { wc.close(); });
  }

  function wireNavButtons() {
    var back = document.getElementById('nav-back');
    var fwd = document.getElementById('nav-forward');
    var reload = document.getElementById('nav-reload');
    if (back && window.history.length > 1) {
      back.style.display = '';
      back.addEventListener('click', function () { window.history.back(); });
    }
    if (fwd) {
      fwd.style.display = '';
      fwd.addEventListener('click', function () { window.history.forward(); });
    }
    if (reload) {
      reload.style.display = '';
      reload.addEventListener('click', function () { window.location.reload(); });
    }
  }

  function wireUser(aside) {
    var nameEl = aside.querySelector('#sb-username');
    var avatarEl = aside.querySelector('#sb-avatar');
    var logoutBtn = aside.querySelector('#sb-logout');

    if (window.userData && typeof window.userData.globalname === 'function') {
      window.userData.globalname().then(function (name) {
        if (!name) return;
        if (nameEl) nameEl.textContent = name;
        if (avatarEl) avatarEl.textContent = name.charAt(0).toUpperCase();
      }).catch(function () {});
    }
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async function () {
        logoutBtn.disabled = true;
        /* Main process revokes the token, clears the session, then opens the
           Clerk sign-in view directly — no local retry card in between. */
        try {
          if (window.userControl && typeof window.userControl.logout === 'function') {
            await window.userControl.logout();
          }
          return; // main drives the Clerk view; nothing else to navigate to
        } catch (err) { console.error('Logout error:', err); }
        /* Fallback only if the main process didn't take over: go to the local
           login page and let it auto-open Clerk (see login.html). */
        window.location.href = '/login.html?fromLogout=1';
      });
    }
  }

  var STATUS_CLASSES = ['online', 'offline', 'active', 'inactive', 'connecting', 'nointernet'];

  function setStatus(kind, state, text) {
    var valueEl = document.querySelector('[data-sb-value="' + kind + '"]');
    var dotEl = document.querySelector('.sb-dot[data-sb="' + kind + '"]');
    if (valueEl && text != null) valueEl.textContent = text;
    if (valueEl && state) {
      valueEl.classList.remove.apply(valueEl.classList, STATUS_CLASSES);
      valueEl.classList.add(state);
    }
    if (dotEl && state) {
      dotEl.classList.remove.apply(dotEl.classList, STATUS_CLASSES);
      dotEl.classList.add(state);
    }
  }

  /* Internet + live-stream state, derived from the main process. */
  var netState = { net: 'unknown', ws: 'unknown' };

  function renderNetStatus() {
    var banner = document.getElementById('offline-banner');
    var offline = netState.net === 'offline';
    if (banner) {
      banner.classList.toggle('visible', offline);
      banner.setAttribute('aria-hidden', offline ? 'false' : 'true');
    }
    if (offline) {
      setStatus('connection', 'nointernet', 'No internet');
      setStatus('datastream', 'nointernet', 'No internet');
    } else if (netState.ws === 'online') {
      setStatus('connection', 'online', 'Online');
      setStatus('datastream', 'active', 'Active');
    } else if (netState.ws === 'connecting') {
      setStatus('connection', 'connecting', 'Reconnecting…');
      setStatus('datastream', 'connecting', 'Reconnecting…');
    } else if (netState.ws === 'offline') {
      setStatus('connection', 'offline', 'Offline');
      setStatus('datastream', 'inactive', 'Inactive');
    }
  }

  function wireNetStatus() {
    if (!window.netStatus) return;
    function apply(data) {
      if (!data) return;
      if (data.status) netState.net = data.status;
      if (data.ws) netState.ws = data.ws;
      renderNetStatus();
    }
    if (typeof window.netStatus.getStatus === 'function') {
      window.netStatus.getStatus().then(apply).catch(function () {});
    }
    if (typeof window.netStatus.onUpdate === 'function') {
      window.netStatus.onUpdate(apply);
    }
    var retryBtn = document.getElementById('ob-retry');
    if (retryBtn) {
      retryBtn.addEventListener('click', async function () {
        retryBtn.disabled = true;
        retryBtn.textContent = 'Checking…';
        try {
          if (window.netStatus && typeof window.netStatus.retry === 'function') {
            apply(await window.netStatus.retry());
          }
        } catch (err) { /* ignore */ }
        retryBtn.disabled = false;
        retryBtn.textContent = 'Retry';
      });
    }
    window.addEventListener('offline', function () {
      netState.net = 'offline';
      renderNetStatus();
    });
    window.addEventListener('online', function () {
      if (window.netStatus && typeof window.netStatus.getStatus === 'function') {
        window.netStatus.getStatus().then(apply).catch(function () {
          netState.net = 'online';
          renderNetStatus();
        });
      } else {
        netState.net = 'online';
        renderNetStatus();
      }
    });
  }

  function wireStatusBar() {
    var clockEl = document.getElementById('sb-clock');
    function tick() {
      if (!clockEl) return;
      var now = new Date();
      function p(n) { return String(n).padStart(2, '0'); }
      clockEl.textContent = p(now.getUTCHours()) + ':' + p(now.getUTCMinutes()) + ':' + p(now.getUTCSeconds()) + ' UTC';
    }
    tick();
    setInterval(tick, 1000);

    if (window.userData && typeof window.userData.appVersion === 'function') {
      window.userData.appVersion().then(function (ver) {
        if (ver) setStatus('version', null, 'v' + ver);
      }).catch(function () {});
    }

    wireNetStatus();

    if (window['24data']) {
      function applyWs(status) {
        netState.ws = status;
        renderNetStatus();
      }
      if (typeof window['24data'].getStatus === 'function') {
        window['24data'].getStatus().then(applyWs).catch(function () {});
      }
      if (typeof window['24data'].onUpdate === 'function') {
        window['24data'].onUpdate(function (data) { if (data) applyWs(data.status); });
      }
    }
  }

  /* Pages can call this to push live values into the status bar. */
  window.appStatus = {
    set: setStatus,
    getNetState: function () { return { net: netState.net, ws: netState.ws }; },
    isOffline: function () { return netState.net === 'offline'; },
    setFlights: function (count) {
      var wrap = document.querySelector('.sb-flights-wrap');
      var el = document.querySelector('[data-sb-value="flights"]');
      if (wrap) wrap.style.display = '';
      if (el) el.textContent = count == null ? '--' : String(count);
    },
    setTitle: function (title) {
      var el = document.getElementById('top-bar-title');
      if (el && title) el.textContent = title;
    }
  };

  document.addEventListener('DOMContentLoaded', async function () {
    var mount = document.getElementById('top-bar');
    if (!mount) return;
    var settings = window.topBarSettings || {};

    try {
      var response = await fetch('/topbar/topbar.html');
      if (!response.ok) throw new Error('HTTP ' + response.status);
      var html = await response.text();

      /* Replace the placeholder mount with the full shell, then move the
         page's own content into the main region. */
      var template = document.createElement('template');
      template.innerHTML = html.trim();
      var shell = template.content.firstElementChild;
      mount.replaceWith(shell);

        var main = shell.querySelector('#app-main');
      var content = document.getElementById('app-content');
      if (content && main) {
        while (content.firstChild) main.appendChild(content.firstChild);
        content.remove();
      }

      /* Offline banner sits at the top of the main region, above page content. */
      if (main) {
        var banner = document.createElement('div');
        banner.className = 'offline-banner';
        banner.id = 'offline-banner';
        banner.setAttribute('role', 'alert');
        banner.setAttribute('aria-hidden', 'true');
        banner.innerHTML =
          '<svg class="ob-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="1" y1="1" x2="23" y2="23"/><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"/><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"/><path d="M10.71 5.05A16 16 0 0 1 22.58 9"/><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>' +
          '<span class="ob-text">No internet connection<span class="ob-sub">Check your connection — 24Flight will reconnect automatically.</span></span>' +
          '<button type="button" id="ob-retry">Retry</button>';
        main.insertBefore(banner, main.firstChild);
      }

      if (settings.title) {
        var titleEl = shell.querySelector('#top-bar-title');
        if (titleEl) titleEl.textContent = settings.title;
      }
      document.title = settings.title || document.title;

      var aside = shell.querySelector('#app-sidebar');
      if (settings.hideSidebar) {
        shell.style.gridTemplateColumns = '0 1fr';
        if (aside) aside.style.display = 'none';
      } else if (aside) {
        renderSidebar(aside, settings);
        wireUser(aside);
      }

      /* Aircraft detail window is a secondary window: no sidebar. */
      var p = window.location.pathname;
      if (p.indexOf('/areas/aircraft.html') !== -1) {
        shell.style.gridTemplateColumns = '0 1fr';
        if (aside) aside.style.display = 'none';
      }

      if (settings.hideNav) {
        ['nav-back', 'nav-forward', 'nav-reload'].forEach(function (id) {
          var el = document.getElementById(id);
          if (el) el.remove();
        });
      } else {
        wireNavButtons();
      }

      wireWindowControls();
      wireStatusBar();

      /* App-wide TCAS engine: conflict detection, audio alerts and the
         sidebar/status-bar indicators stay live on every page, so alerts
         keep firing after leaving the TCAS page. */
      loadScript('/js/tcas-engine.js');
    } catch (error) {
      console.error('Could not load the app shell:', error);
      mount.textContent = 'Failed to load app shell.';
      mount.style.cssText = 'padding:12px;color:#f2f3f5;font-family:sans-serif;';
    }
  });
})();
