/* TCAS Monitor page — thin view over the app-wide engine (js/tcas-engine.js,
 * loaded by the shell). Detection, audio alerts and indicators live in the
 * engine so they keep working on other pages; this script only renders the
 * table/status box and forwards the settings controls.
 *
 * The shell injects the engine asynchronously, so this page waits for
 * window.tcasEngine to appear (with a timeout) instead of assuming it is
 * ready on DOMContentLoaded. */
(function () {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initWithEngine(engine) {
    var playerInput = document.getElementById('player-input');
    var tcasToggle = document.getElementById('tcas-toggle');
    var statusBox = document.getElementById('tcas-alert-status');
    var tbody = document.getElementById('aircraft-table-body');

    var saved = engine.getState();

    if (playerInput) {
      playerInput.value = saved.playerUser || '';
      playerInput.addEventListener('input', function (e) {
        engine.setPlayerUser(e.target.value);
      });
    }
    if (tcasToggle) {
      tcasToggle.checked = saved.enabled;
      tcasToggle.addEventListener('change', function (e) {
        engine.setEnabled(e.target.checked);
      });
    }

    function render(snapshot) {
      if (statusBox) {
        if (!snapshot.enabled) {
          statusBox.className = 'alert-status-box';
          statusBox.style.color = '#718096';
          statusBox.textContent = 'OFFLINE';
        } else if (snapshot.playerInConflict) {
          statusBox.className = 'alert-status-box active-warning';
          statusBox.style.color = '';
          statusBox.textContent = '⚠️ TRAFFIC ALERT - CONFLICT DETECTED ⚠️';
        } else {
          statusBox.className = 'alert-status-box';
          statusBox.style.color = '';
          statusBox.textContent = 'MONITORING - NO CONFLICTS';
        }
      }

      if (!tbody) return;
      if (!snapshot.planeData || snapshot.planeData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-3); padding: 28px;">Awaiting network stream packets…</td></tr>';
        return;
      }

      var conflictSet = {};
      (snapshot.conflicts || []).forEach(function (c) { conflictSet[c] = true; });

      var html = '';
      snapshot.planeData.forEach(function (acft) {
        var isConflicted = !!conflictSet[acft.callsign];
        var isSelf = acft.playerName === snapshot.playerUser;
        var rowClass = isConflicted ? ' class="row-conflict"' : '';
        var nameLabel = isSelf
          ? '<strong>' + escapeHtml(acft.playerName) + ' [Self]</strong>'
          : escapeHtml(acft.playerName);
        var altitude = (acft.altitude || 0).toLocaleString();

        html += '<tr' + rowClass + '>' +
          '<td class="td-callsign">' + escapeHtml(acft.callsign) + '</td>' +
          '<td>' + nameLabel + '</td>' +
          '<td>' + altitude + ' ft</td>' +
          '<td>' + (acft.isOnGround ? 'On Ground' : 'Airborne') + '</td>' +
          '<td class="td-pos">' + Math.round(acft.posX || 0) + ', ' + Math.round(acft.posY || 0) + '</td>' +
          '</tr>';
      });
      tbody.innerHTML = html;
    }

    engine.onChange(render);
    render(engine.getState());
  }

  function waitForEngine() {
    var statusBox = document.getElementById('tcas-alert-status');
    var waited = 0;
    var timer = setInterval(function () {
      waited += 100;
      if (window.tcasEngine) {
        clearInterval(timer);
        initWithEngine(window.tcasEngine);
      } else if (waited >= 5000) {
        clearInterval(timer);
        if (statusBox) statusBox.textContent = 'TCAS engine unavailable';
      }
    }, 100);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', waitForEngine);
  } else {
    waitForEngine();
  }
})();
