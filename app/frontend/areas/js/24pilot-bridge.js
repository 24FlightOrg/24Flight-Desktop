/* 24Pilot bridge stub for the desktop app.
 *
 * The vendored upstream js/index.js (see scripts/sync-24pilot-map.js) creates
 * its own WebSocket on load. On desktop there is no socket to open — the
 * Electron main process already owns the wss://24flight.org/ws connection
 * and fans messages out to every renderer via window['24data'].
 *
 * This stub presents the same surface index.js uses (`addEventListener`,
 * `removeEventListener`, `send`, `onmessage`, `readyState`) while delegating
 * to the Electron bridge, so the upstream map code runs unmodified apart
 * from the WebSocket line swapped by the sync script.
 *
 * Message shapes are identical to the web socket: JSON text frames with
 * { type: 'acft' | 'flightplans' | 'controllers' | ..., payload, requestId }.
 *
 * Loaded BEFORE the vendored js/index.js. */
(function () {
  'use strict';

  var listeners = {};
  var pendingOpen = [];

  function emit(type, event) {
    var fns = (listeners[type] || []).slice();
    for (var i = 0; i < fns.length; i++) {
      try { fns[i](event); } catch (e) { console.error('[24Pilot bridge]', e); }
    }
    if (type === 'message' && typeof socket.onmessage === 'function') {
      try { socket.onmessage(event); } catch (e) { console.error('[24Pilot bridge]', e); }
    }
    if (type === 'open' && typeof socket.onopen === 'function') {
      try { socket.onopen(event); } catch (e) { console.error('[24Pilot bridge]', e); }
    }
  }

  var socket = {
    readyState: 0, // CONNECTING until preload reports the real status
    onmessage: null,
    onopen: null,
    onerror: null,
    onclose: null,
    binaryType: 'blob',

    addEventListener: function (type, fn) {
      if (typeof fn !== 'function') return;
      (listeners[type] = listeners[type] || []).push(fn);
      // index.js defers wsSend() calls until an 'open' event fires; if the
      // bridge is already open (or opens before a listener attaches), replay
      // the open event so those queued sends are not stranded.
      if (type === 'open' && socket.readyState === 1) {
        pendingOpen.push(fn);
      }
    },

    removeEventListener: function (type, fn) {
      var arr = listeners[type];
      if (!arr) return;
      var idx = arr.indexOf(fn);
      if (idx !== -1) arr.splice(idx, 1);
    },

    send: function (data) {
      if (typeof data !== 'string') {
        try { data = JSON.stringify(data); } catch (e) { return; }
      }
      if (window['24data'] && typeof window['24data'].send === 'function') {
        // The bridge expects parsed objects (it stringifies in main).
        try {
          window['24data'].send(JSON.parse(data));
        } catch (e) {
          window['24data'].send(data);
        }
      }
    },

    close: function () { /* owned by the main process; nothing to close */ }
  };

  function flushPendingOpen() {
    if (pendingOpen.length === 0) return;
    var fns = pendingOpen.splice(0, pendingOpen.length);
    fns.forEach(function (fn) {
      try { fn({ type: 'open' }); } catch (e) { /* ignore */ }
    });
  }

  function setReadyState(next) {
    var wasOpen = socket.readyState === 1;
    socket.readyState = next;
    if (next === 1 && !wasOpen) {
      emit('open', { type: 'open' });
      flushPendingOpen();
    }
  }

  function wireBridge() {
    var bridge = window['24data'];
    if (!bridge) return false;

    if (typeof bridge.onMessage === 'function') {
      bridge.onMessage(function (data) {
        // Forward live data to any open aircraft popup windows (the old
        // hand-rolled map did this via window.mapBridge; upstream index.js
        // doesn't, so the bridge does it here).
        try {
          var parsed = typeof data === 'string' ? JSON.parse(data) : data;
          if (parsed && window.mapBridge) {
            if (parsed.type === 'acft' && typeof window.mapBridge.sendAircraftData === 'function') {
              window.mapBridge.sendAircraftData(parsed.payload);
            } else if (parsed.type === 'flightplans' && typeof window.mapBridge.sendFlightPlans === 'function') {
              window.mapBridge.sendFlightPlans(parsed.payload);
            }
          }
        } catch (e) { /* ignore */ }
        emit('message', { data: typeof data === 'string' ? data : JSON.stringify(data) });
      });
    }
    if (typeof bridge.onUpdate === 'function') {
      bridge.onUpdate(function (data) {
        if (!data) return;
        if (data.status === 'online') setReadyState(1);
        else if (data.status === 'connecting') setReadyState(0);
        else if (data.status === 'offline') {
          setReadyState(2);
          emit('close', { type: 'close', code: 1006, wasClean: false });
        }
      });
    }
    if (typeof bridge.getStatus === 'function') {
      bridge.getStatus().then(function (status) {
        if (status === 'online') setReadyState(1);
        else if (status === 'connecting') setReadyState(0);
        else socket.readyState = 2;
      }).catch(function () { /* ignore */ });
    }
    return true;
  }

  // The preload bridge is registered before any page script runs, so this
  // normally wires immediately; retry briefly just in case.
  if (!wireBridge()) {
    var attempts = 0;
    var timer = setInterval(function () {
      attempts += 1;
      if (wireBridge() || attempts >= 50) clearInterval(timer);
    }, 100);
  }

  window.__24PilotBridgeSocket = socket;
})();
