/* 24Flight Desktop — app-wide TCAS engine.
 *
 * Loaded by the shared app shell (topbar.js) on every page, so conflict
 * detection, the audible alert, and the visual indicators keep working
 * when the user navigates away from the TCAS page — to the dashboard,
 * the map, the autopilot, anywhere in the app.
 *
 * Indicators:
 *   - Sidebar: the TCAS nav item gets a pulsing red badge + alert style.
 *   - Status bar: a TCAS item appears only while a conflict involves the
 *     user's own aircraft.
 *   - Native notification via the notificationService bridge.
 *   - The TCAS page itself (window.tcasEngine.onChange) re-renders its
 *     table/status box from the same state.
 *
 * Settings (own callsign, enabled) persist in localStorage so leaving and
 * returning to the page keeps them. */
(function () {
  'use strict';

  var HORIZONTAL_THRESHOLD = 500;
  var VERTICAL_THRESHOLD = 304.8;
  var CHECK_INTERVAL_MS = 500;
  var SOUND_INTERVAL_MS = 1000;
  var STORAGE_KEY = '24flight-tcas-settings';

  var state = {
    enabled: true,
    playerUser: '',
    planeData: [],
    conflicts: new Set(),
    playerInConflict: false,
    lastCheckAt: 0,
    audioInterval: null,
    notifiedConflictKey: ''
  };

  var audio = null;
  try {
    audio = new Audio('https://upload.wikimedia.org/wikipedia/commons/c/c3/Tcas_traffic.ogg');
  } catch (e) { audio = null; }

  // ---- persistence ---------------------------------------------------------
  function loadSettings() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (typeof saved.enabled === 'boolean') state.enabled = saved.enabled;
      if (typeof saved.playerUser === 'string') state.playerUser = saved.playerUser;
    } catch (e) { /* ignore */ }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        enabled: state.enabled,
        playerUser: state.playerUser
      }));
    } catch (e) { /* ignore */ }
  }

  // ---- subscribers ---------------------------------------------------------
  var listeners = [];
  function emit() {
    var snapshot = {
      enabled: state.enabled,
      playerUser: state.playerUser,
      planeData: state.planeData,
      conflicts: Array.from(state.conflicts),
      hasConflicts: state.conflicts.size > 0,
      playerInConflict: state.playerInConflict,
      lastCheckAt: state.lastCheckAt
    };
    listeners.forEach(function (fn) {
      try { fn(snapshot); } catch (e) { /* a bad listener shouldn't break TCAS */ }
    });
    renderShellIndicators(snapshot);
  }

  // ---- core detection (same math as the old page script) -------------------
  function checkTCAS() {
    state.lastCheckAt = Date.now();
    state.conflicts.clear();
    state.playerInConflict = false;

    if (state.enabled) {
      var planes = state.planeData;
      for (var i = 0; i < planes.length; i++) {
        var a1 = planes[i];
        if (a1.isOnGround || (a1.isOnGround === undefined && (a1.altitude || 0) < 161)) continue;
        for (var j = i + 1; j < planes.length; j++) {
          var a2 = planes[j];
          if (a2.isOnGround || (a2.isOnGround === undefined && (a2.altitude || 0) < 161)) continue;

          var dx = (a1.posX - a2.posX) * 0.56;
          var dy = (a1.posY - a2.posY) * 0.56;
          var horizontalSq = dx * dx + dy * dy;
          var vertical = Math.abs(((a1.altitude || 0) - (a2.altitude || 0)) * 0.3048);

          if (horizontalSq < HORIZONTAL_THRESHOLD * HORIZONTAL_THRESHOLD && vertical < VERTICAL_THRESHOLD) {
            state.conflicts.add(a1.callsign);
            state.conflicts.add(a2.callsign);
          }
        }
      }

      if (state.playerUser) {
        state.playerInConflict = planes.some(function (acft) {
          return state.conflicts.has(acft.callsign) && acft.playerName === state.playerUser;
        });
      }
    }

    syncAudio();
    notifyIfNewConflict();
    emit();
  }

  function syncAudio() {
    var shouldPlay = state.enabled && state.playerInConflict;
    if (shouldPlay && audio) {
      if (!state.audioInterval) {
        var tick = function () {
          try {
            audio.currentTime = 0;
            var p = audio.play();
            if (p && p.catch) p.catch(function (err) { console.warn('TCAS audio:', err); });
          } catch (e) { /* ignore */ }
        };
        tick();
        state.audioInterval = setInterval(tick, SOUND_INTERVAL_MS);
      }
    } else if (state.audioInterval) {
      clearInterval(state.audioInterval);
      state.audioInterval = null;
      try { audio.pause(); } catch (e) { /* ignore */ }
    }
  }

  function notifyIfNewConflict() {
    if (!state.enabled || !state.playerInConflict) {
      state.notifiedConflictKey = '';
      return;
    }
    var key = Array.from(state.conflicts).sort().join(',');
    if (key && key !== state.notifiedConflictKey) {
      state.notifiedConflictKey = key;
      try {
        if (window.notificationService && typeof window.notificationService.notify === 'function') {
          window.notificationService.notify('TCAS: traffic alert', 'Conflict detected involving ' + state.playerUser + '.');
        }
      } catch (e) { /* ignore */ }
    }
  }

  // ---- shell indicators ------------------------------------------------------
  function renderShellIndicators(snapshot) {
    // Sidebar badge on the TCAS nav item.
    var navItem = document.querySelector('.nav-item[data-tcas-nav]');
    if (navItem) renderNavBadge(navItem, snapshot);

    // Status-bar item (created once, toggled by visibility).
    var wrap = document.getElementById('sb-tcas-wrap');
    var valueEl = document.getElementById('sb-tcas-value');
    if (!wrap) return;
    if (snapshot.enabled && snapshot.playerInConflict) {
      wrap.style.display = '';
      if (valueEl) {
        valueEl.textContent = 'TRAFFIC ALERT';
        valueEl.className = 'sb-value tcas-alert-value';
      }
    } else if (snapshot.enabled && snapshot.hasConflicts) {
      wrap.style.display = '';
      if (valueEl) {
        valueEl.textContent = 'Conflicts nearby';
        valueEl.className = 'sb-value connecting';
      }
    } else {
      wrap.style.display = 'none';
    }
  }

  function renderNavBadge(navItem, snapshot) {
    var badge = navItem.querySelector('.nav-tcas-badge');
    if (!snapshot.enabled) {
      navItem.classList.remove('nav-tcas-alert');
      if (badge) badge.remove();
      return;
    }
    if (snapshot.playerInConflict) {
      navItem.classList.add('nav-tcas-alert');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'nav-tcas-badge';
        navItem.appendChild(badge);
      }
      badge.textContent = '!';
    } else {
      navItem.classList.remove('nav-tcas-alert');
      if (badge) badge.remove();
    }
  }

  // ---- data feed -------------------------------------------------------------
  function handleAircraftUpdate(aircraft) {
    try {
      state.planeData = Object.entries(aircraft).map(function (entry) {
        var callsign = entry[0];
        var data = entry[1] || {};
        return {
          callsign: callsign,
          playerName: data.playerName,
          altitude: data.altitude,
          isOnGround: data.isOnGround,
          posX: data.position ? data.position.x : 0,
          posY: data.position ? data.position.y : 0
        };
      });
    } catch (e) {
      console.error('TCAS: error updating plane data:', e);
    }
  }

  function start() {
    if (window['24data'] && typeof window['24data'].onMessage === 'function') {
      window['24data'].onMessage(function (data) {
        try {
          var msg = JSON.parse(data);
          if (msg.type === 'acft' && msg.payload) handleAircraftUpdate(msg.payload);
        } catch (e) { /* ignore malformed frames */ }
      });
    }
    setInterval(checkTCAS, CHECK_INTERVAL_MS);
    checkTCAS();
  }

  // ---- public API --------------------------------------------------------------
  loadSettings();

  window.tcasEngine = {
    getState: function () {
      return {
        enabled: state.enabled,
        playerUser: state.playerUser,
        planeData: state.planeData,
        conflicts: Array.from(state.conflicts),
        hasConflicts: state.conflicts.size > 0,
        playerInConflict: state.playerInConflict,
        lastCheckAt: state.lastCheckAt
      };
    },
    setEnabled: function (v) {
      state.enabled = !!v;
      saveSettings();
      checkTCAS();
    },
    setPlayerUser: function (name) {
      state.playerUser = (name || '').trim();
      saveSettings();
      checkTCAS();
    },
    onChange: function (fn) {
      if (typeof fn === 'function') listeners.push(fn);
      return function unsubscribe() {
        listeners = listeners.filter(function (f) { return f !== fn; });
      };
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
