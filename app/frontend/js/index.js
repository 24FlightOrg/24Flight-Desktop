async function init() {
  try {
    const greetingEl = document.getElementById('username-display');

    if (window.userData && typeof window.userData.globalname === 'function') {
      const globalname = await window.userData.globalname();
      greetingEl.textContent = globalname || 'Unknown';
    }

    if (window.userData && typeof window.userData.appVersion === 'function') {
      const ver = await window.userData.appVersion();
      const verEl = document.querySelector('.status-value[data-type="version"]');
      if (verEl && ver) verEl.textContent = 'v' + ver;
    }

    const connectionStatusEl = document.querySelector('.status-value[data-type="connection"]');
    const dataStreamEl = document.querySelector('.status-value[data-type="datastream"]');
    const activeFlightsEl = document.querySelector('.status-value[data-type="flights"]');

    const STATUS_CLASSES = ['online', 'offline', 'active', 'inactive', 'connecting', 'nointernet'];

    function setStatus(el, state, text) {
      if (!el) return;
      el.classList.remove(...STATUS_CLASSES);
      if (state) el.classList.add(state);
      const textEl = el.querySelector('.status-text') || el;
      textEl.textContent = text;
    }

    let netOnline = true;

    function renderStatus(wsStatus) {
      if (!netOnline) {
        setStatus(connectionStatusEl, 'nointernet', 'No internet');
        setStatus(dataStreamEl, 'nointernet', 'No internet');
        return;
      }
      if (wsStatus === 'online') {
        setStatus(connectionStatusEl, 'online', 'Online');
        setStatus(dataStreamEl, 'active', 'Active');
      } else if (wsStatus === 'connecting') {
        setStatus(connectionStatusEl, 'connecting', 'Reconnecting…');
        setStatus(dataStreamEl, 'connecting', 'Reconnecting…');
      } else {
        setStatus(connectionStatusEl, 'offline', 'Offline');
        setStatus(dataStreamEl, 'inactive', 'Inactive');
      }
    }

    function applyStatus(wsStatus) {
      renderStatus(wsStatus);
    }

    if (window.netStatus && typeof window.netStatus.getStatus === 'function') {
      try {
        const initial = await window.netStatus.getStatus();
        netOnline = !initial || initial.status !== 'offline';
      } catch (e) { /* ignore */ }
      window.netStatus.onUpdate((data) => {
        if (!data) return;
        netOnline = data.status !== 'offline';
        renderStatus(data.ws);
      });
    }

    if (window['24data']) {
      try {
        applyStatus(await window['24data'].getStatus());
      } catch (err) {
        console.warn('Failed to get initial WS status:', err);
      }

      window['24data'].onUpdate((data) => {
        if (data && data.status) applyStatus(data.status);
      });

      window['24data'].onMessage((data) => {
        try {
          const msg = JSON.parse(data);
          if (msg.type === 'acft' && msg.payload) {
            const count = Object.keys(msg.payload).length;
            if (activeFlightsEl) activeFlightsEl.textContent = count;
            if (window.appStatus) window.appStatus.setFlights(count);
          }
        } catch (e) {
          // ignore malformed frames
        }
      });
    } else {
      console.warn('24data API not available');
    }
  } catch (err) {
    console.warn('Dashboard init error:', err);
    const greetingEl = document.getElementById('username-display');
    if (greetingEl) greetingEl.textContent = 'Pilot';
  }
}

document.addEventListener('DOMContentLoaded', init);
