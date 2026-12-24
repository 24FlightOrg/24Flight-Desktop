(function () {
    const disclaimerModal = document.getElementById('disclaimer-modal');
    const acceptDisclaimerBtn = document.getElementById('accept-disclaimer-btn');
    const apContainer = document.getElementById('ap-container');
    const callSignSelect = document.getElementById('call-sign-select');
    const waypointList = document.getElementById('waypoint-list');
    const addWaypointBtn = document.getElementById('add-waypoint-btn');
    const clearWaypointsBtn = document.getElementById('clear-waypoints-btn');
    const apToggleBtn = document.getElementById('ap-toggle-btn');
    const apCheckResults = document.getElementById('ap-check-results');
    const apOverrideBtn = document.getElementById('ap-override-btn');
    const routeStatus = document.getElementById('route-status');
    const waypointXInput = document.getElementById('waypoint-x');
    const waypointYInput = document.getElementById('waypoint-y');
    const waypointAltitudeInput = document.getElementById('waypoint-altitude');
    const yokeDisplay = document.getElementById('yoke-display');
    const yokeFill = document.getElementById('yoke-fill');
    const yokeValue = document.getElementById('yoke-value');
    const javaWorkerStatus = document.getElementById('java-worker-status');

    let map = null;
    let waypointMarkers = [];
    let polyline = null;
    let waypoints = [];
    const aircraftSet = new Set();

    function updateYokeDisplay(percentage) {
        // Clamp percentage to -100 to 100
        const clamped = Math.max(-100, Math.min(100, percentage));
        
        // Show the yoke display
        yokeDisplay.classList.remove('hidden');
        
        // Update the value text
        yokeValue.textContent = Math.round(clamped) + '%';
        
        // Update the fill bar
        // -100% = 0% width on left, 0% = 50% width from center, 100% = 100% width on right
        const centerPercent = 50;
        const fillPercent = centerPercent + (clamped / 2);
        
        if (clamped < 0) {
            // Left side - fill from center to left
            yokeFill.style.left = fillPercent + '%';
            yokeFill.style.right = 'auto';
            yokeFill.style.width = (centerPercent - fillPercent) + '%';
        } else {
            // Right side or center - fill from center to right
            yokeFill.style.left = centerPercent + '%';
            yokeFill.style.right = 'auto';
            yokeFill.style.width = (fillPercent - centerPercent) + '%';
        }
    }

    function showStatus(message, type = 'info') {
        routeStatus.textContent = message;
        routeStatus.className = `route-status ${type}`;
    }

    function setCallsignOptions() {
        const previousValue = callSignSelect.value;
        callSignSelect.innerHTML = '';

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = aircraftSet.size === 0 ? 'No aircraft available' : 'Select an aircraft';
        callSignSelect.appendChild(placeholder);

        Array.from(aircraftSet).sort().forEach((callsign) => {
            const option = document.createElement('option');
            option.value = callsign;
            option.textContent = callsign;
            if (callsign === previousValue) {
                option.selected = true;
            }
            callSignSelect.appendChild(option);
        });
    }

    function updateWaypointDisplay() {
        waypointList.innerHTML = '';
        if (waypoints.length === 0) {
            waypointList.innerHTML = '<em>No waypoints yet. Click the map or add coordinates manually.</em>';
            return;
        }

        waypoints.forEach((waypoint, index) => {
            const item = document.createElement('div');
            item.className = 'waypoint-item';

            const label = document.createElement('span');
            label.textContent = `#${index + 1}: X=${Math.round(waypoint.x)} Y=${Math.round(waypoint.y)} Alt=${Math.round(waypoint.altitude)}`;

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.textContent = 'Remove';
            removeBtn.addEventListener('click', () => {
                removeWaypoint(index);
            });

            item.appendChild(label);
            item.appendChild(removeBtn);
            waypointList.appendChild(item);
        });
    }

    function refreshMapPath() {
        if (!polyline) return;
        const latLngs = waypoints.map((waypoint) => {
            return map.options.crs.unproject(L.point(waypoint.x, waypoint.y));
        });
        polyline.setLatLngs(latLngs);
    }

    function addWaypoint(point) {
        waypoints.push(point);

        const marker = L.circleMarker(map.options.crs.unproject(L.point(point.x, point.y)), {
            radius: 6,
            color: '#74d8ff',
            fillColor: '#74d8ff',
            fillOpacity: 0.9,
            weight: 2,
        }).addTo(map);
        waypointMarkers.push(marker);

        updateWaypointDisplay();
        refreshMapPath();
        showStatus(`Added waypoint ${waypoints.length}.`, 'success');
    }

    function removeWaypoint(index) {
        if (index < 0 || index >= waypoints.length) return;
        waypoints.splice(index, 1);
        const marker = waypointMarkers.splice(index, 1)[0];
        if (marker) {
            map.removeLayer(marker);
        }
        updateWaypointDisplay();
        refreshMapPath();
    }

    function clearWaypoints() {
        waypoints = [];
        waypointMarkers.forEach((marker) => {
            if (map && marker) map.removeLayer(marker);
        });
        waypointMarkers = [];
        updateWaypointDisplay();
        refreshMapPath();
        showStatus('Waypoints cleared.', 'info');
    }

    function addWaypointFromMapClick(event) {
        const point = map.options.crs.project(event.latlng);
        addWaypoint({ x: point.x, y: point.y, altitude: 0 });
    }

    function initMap() {
        if (!window.L) {
            showStatus('Leaflet is unavailable; map cannot initialize.', 'error');
            return;
        }

        const imageWidth = 14453;
        const imageHeight = 13800;
        const mapMinZoom = 0;
        const mapMaxZoom = 5;
        const mapMaxResolution = 2.0;
        const mapMinResolution = Math.pow(2, mapMaxZoom) * mapMaxResolution;
        const mapExtent = [0, imageHeight, imageWidth, 0];

        const crs = L.CRS.Simple;
        crs.transformation = new L.Transformation(1, -mapExtent[0], -1, mapExtent[3] + imageHeight);
        crs.scale = function (zoom) {
            return Math.pow(2, zoom) / mapMinResolution;
        };
        crs.zoom = function (scale) {
            return Math.log(scale * mapMinResolution) / Math.LN2;
        };

        map = L.map('map', {
            crs,
            minZoom: mapMinZoom,
            maxZoom: mapMaxZoom,
            zoomSnap: 0.25,
            attributionControl: false,
            zoomControl: true,
        });

        L.tileLayer('https://prod.24flight.org/ptfs/regular/{z}/{x}/{y}.png', {
            minZoom: mapMinZoom,
            maxZoom: mapMaxZoom,
            tileSize: L.point(256, 512),
            noWrap: true,
            tms: false,
            nativeZooms: [1, 2, 3, 4, 5],
        }).addTo(map);

        map.fitBounds([
            crs.unproject(L.point(mapExtent[2], mapExtent[3])),
            crs.unproject(L.point(mapExtent[0], mapExtent[1]))
        ]);
        map.setView(crs.unproject(L.point(imageWidth / 2, imageHeight / 2)), 2);

        polyline = L.polyline([], {
            color: '#74d8ff',
            weight: 4,
            opacity: 0.85,
            dashArray: '6 4',
        }).addTo(map);

        map.on('click', addWaypointFromMapClick);
    }

    function addWaypointFromInputs() {
        const x = Number(waypointXInput.value);
        const y = Number(waypointYInput.value);
        const altitude = Number(waypointAltitudeInput.value) || 0;

        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            showStatus('Waypoint X and Y must be valid numbers.', 'error');
            return;
        }

        addWaypoint({ x, y, altitude });
        waypointXInput.value = '';
        waypointYInput.value = '';
        waypointAltitudeInput.value = '';
    }

    function buildRoutePayload() {
        const callsign = callSignSelect.value.trim();
        if (!callsign) {
            throw new Error('Please select an aircraft callsign.');
        }
        if (waypoints.length === 0) {
            throw new Error('Please add at least one waypoint.');
        }
        return {
            action: 'engage',
            route: {
                callsign,
                plannedAt: new Date().toISOString(),
                waypoints: waypoints.map((wp) => ({ x: wp.x, y: wp.y, altitude: wp.altitude }))
            }
        };
    }

    let autopilotRunning = false;
    let lastCheckProblems = [];

    function setRunningUI(running) {
        autopilotRunning = Boolean(running);
        if (!apToggleBtn) return;
        apToggleBtn.disabled = false;
        apToggleBtn.classList.toggle('is-running', autopilotRunning);
        apToggleBtn.textContent = autopilotRunning ? 'Stop autopilot' : 'Start autopilot';
    }

    function hideCheckResults() {
        lastCheckProblems = [];
        if (apCheckResults) {
            apCheckResults.classList.add('hidden');
            apCheckResults.innerHTML = '';
        }
        if (apOverrideBtn) apOverrideBtn.classList.add('hidden');
    }

    // Show every failed check with how to fix it, and reveal the small
    // bottom-right override so the user can start anyway if they want to.
    function showCheckFailures(problems) {
        lastCheckProblems = Array.isArray(problems) ? problems : [];
        if (apCheckResults) {
            apCheckResults.innerHTML = '';
            const heading = document.createElement('h2');
            heading.textContent = 'Autopilot can’t start yet — fix these first:';
            apCheckResults.appendChild(heading);
            const list = document.createElement('ul');
            lastCheckProblems.forEach((problem) => {
                const item = document.createElement('li');
                const title = document.createElement('strong');
                title.textContent = `${problem.title || 'Problem'}: `;
                item.appendChild(title);
                const detail = document.createElement('span');
                detail.textContent = problem.detail || '';
                item.appendChild(detail);
                if (problem.fix) {
                    const fix = document.createElement('div');
                    fix.className = 'fix';
                    fix.textContent = `Fix: ${problem.fix}`;
                    item.appendChild(fix);
                }
                list.appendChild(item);
            });
            apCheckResults.appendChild(list);
            const intro = document.createElement('p');
            intro.textContent = 'Fix the items above, then press Start autopilot to check again.';
            apCheckResults.appendChild(intro);
            const actions = document.createElement('div');
            actions.className = 'check-actions';

            // One-click fix for the Linux input problem: 24Flight asks for
            // the administrator password (polkit), sets up /dev/uinput
            // permissions, starts its own ydotool daemon, then re-checks.
            const canAutoFix = lastCheckProblems.some((p) => p && p.canAutoFix);
            if (canAutoFix && window.autopilot && typeof window.autopilot.setupInput === 'function') {
                const fixBtn = document.createElement('button');
                fixBtn.type = 'button';
                fixBtn.className = 'btn-primary';
                fixBtn.textContent = 'Fix it for me';
                fixBtn.title = '24Flight will ask for your administrator password, then set up keyboard-input permissions and start the ydotool daemon automatically — no terminal needed.';
                fixBtn.addEventListener('click', async () => {
                    fixBtn.disabled = true;
                    fixBtn.textContent = 'Waiting for password prompt…';
                    try {
                        const result = await window.autopilot.setupInput();
                        if (result && result.ok) {
                            showStatus(result.message || 'Input permissions fixed. Re-checking autopilot…', 'success');
                            await handleToggle();
                        } else {
                            fixBtn.disabled = false;
                            fixBtn.textContent = 'Fix it for me';
                            showStatus((result && result.message) || 'Automatic setup did not complete.', 'error');
                        }
                    } catch (err) {
                        fixBtn.disabled = false;
                        fixBtn.textContent = 'Fix it for me';
                        showStatus(`Automatic setup failed: ${err && err.message ? err.message : err}`, 'error');
                    }
                });
                actions.appendChild(fixBtn);
            }

            const recheckBtn = document.createElement('button');
            recheckBtn.type = 'button';
            recheckBtn.textContent = 'Check again';
            recheckBtn.addEventListener('click', () => handleToggle());
            actions.appendChild(recheckBtn);
            apCheckResults.appendChild(actions);
            apCheckResults.classList.remove('hidden');
        }
        if (apOverrideBtn) apOverrideBtn.classList.remove('hidden');
        showStatus('Autopilot check failed. See the list below for how to fix it.', 'error');
    }

    function stopAutopilot() {
        if (window.autopilot && typeof window.autopilot.stop === 'function') {
            try { window.autopilot.stop(); } catch (err) { console.warn('Autopilot stop failed:', err); }
        }
        // The main process also broadcasts state; update now so the button
        // never gets stuck on “Stop” if that message is missed.
        setRunningUI(false);
        hideCheckResults();
        showStatus('Autopilot stopped.', 'info');
    }

    // Send the route without running the pre-flight check (override path).
    function sendRouteNow() {
        try {
            const payload = buildRoutePayload();
            if (window.autopilot && typeof window.autopilot.sendRoute === 'function') {
                window.autopilot.sendRoute(payload);
                setRunningUI(true);
                hideCheckResults();
                showStatus('Route sent to the autopilot bridge.', 'success');
            } else {
                showStatus('Autopilot bridge is not available.', 'error');
            }
        } catch (err) {
            showStatus(err.message, 'error');
        }
    }

    // Merged Start/Stop: when running it stops; otherwise it runs the
    // readiness check first and only engages if every check passes.
    async function handleToggle() {
        if (autopilotRunning) {
            stopAutopilot();
            return;
        }
        if (!window.autopilot || typeof window.autopilot.check !== 'function') {
            // No bridge (preview outside Electron): fall back to old behaviour.
            sendRouteNow();
            return;
        }
        // Validate the route inputs before spending time on system checks.
        try {
            buildRoutePayload();
        } catch (err) {
            showStatus(err.message, 'error');
            return;
        }
        apToggleBtn.disabled = true;
        apToggleBtn.textContent = 'Checking autopilot…';
        try {
            const result = await window.autopilot.check();
            if (result && result.ok) {
                hideCheckResults();
                sendRouteNow();
            } else {
                apToggleBtn.disabled = false;
                apToggleBtn.textContent = 'Start autopilot';
                showCheckFailures((result && result.problems) || [{
                    id: 'unknown',
                    title: 'Autopilot check failed',
                    detail: 'The check reported a problem but gave no details.',
                    fix: 'Restart 24Flight Desktop and try again.',
                }]);
            }
        } catch (err) {
            apToggleBtn.disabled = false;
            apToggleBtn.textContent = 'Start autopilot';
            showCheckFailures([{
                id: 'check-error',
                title: 'Autopilot check could not run',
                detail: String(err && err.message ? err.message : err),
                fix: 'Restart 24Flight Desktop and try again. If it keeps failing, reinstall the app.',
            }]);
        }
    }

    function handleAutopilotAck(message) {
        if (!message || typeof message !== 'object') return;
        if (message.status === 'error') {
            setRunningUI(false);
            showStatus(`Autopilot error: ${message.error || 'unknown error'}`, 'error');
        } else if (message.status === 'started') {
            setRunningUI(true);
            hideCheckResults();
            showStatus('Autopilot started successfully.', 'success');
        } else {
            showStatus(`Autopilot acknowledged: ${message.status || 'received'}`, 'info');
        }
        console.log('Autopilot ACK:', message);
    }

    acceptDisclaimerBtn.addEventListener('click', () => {
        disclaimerModal.classList.add('hidden');
        apContainer.classList.remove('hidden');
        if (!map) initMap();
        setTimeout(() => {
            map.invalidateSize(true);
        }, 100);
        showStatus('Disclaimer accepted. Add a callsign and waypoints to begin.', 'info');
    });

    addWaypointBtn.addEventListener('click', addWaypointFromInputs);
    clearWaypointsBtn.addEventListener('click', clearWaypoints);
    if (apToggleBtn) apToggleBtn.addEventListener('click', handleToggle);
    if (apOverrideBtn) {
        apOverrideBtn.addEventListener('click', () => {
            // Deliberate escape hatch: the check already told the user what
            // is broken; starting anyway may mean it cannot steer.
            showStatus('Overriding the failed check — starting autopilot anyway.', 'info');
            sendRouteNow();
        });
    }

    if (window.autopilot && typeof window.autopilot.onAck === 'function') {
        window.autopilot.onAck(handleAutopilotAck);
    }

    if (window.autopilot && typeof window.autopilot.onState === 'function') {
        window.autopilot.onState((state) => {
            if (state && typeof state === 'object') setRunningUI(Boolean(state.engaged || state.isRunning));
        });
    }

    if (window.autopilot && typeof window.autopilot.getState === 'function') {
        window.autopilot.getState()
            .then((state) => {
                if (state && typeof state === 'object') setRunningUI(Boolean(state.engaged || state.isRunning));
            })
            .catch(() => { /* keep the default Start label */ });
    }

    function renderJavaStatus(st) {
        if (!javaWorkerStatus) return;
        if (!st) {
            javaWorkerStatus.textContent = 'Input worker: unavailable in this preview.';
            javaWorkerStatus.className = 'route-status info';
            return;
        }
        if (st.ready) {
            javaWorkerStatus.textContent = `Input worker ready (${st.backend || 'java'}).`;
            javaWorkerStatus.className = 'route-status success';
        } else if (st.error) {
            javaWorkerStatus.textContent = `Input worker: ${st.error}`;
            javaWorkerStatus.className = 'route-status error';
        } else {
            javaWorkerStatus.textContent = 'Input worker starting…';
            javaWorkerStatus.className = 'route-status info';
        }
    }

    if (window.autopilot && typeof window.autopilot.getJavaStatus === 'function') {
        window.autopilot.getJavaStatus()
            .then(renderJavaStatus)
            .catch(() => renderJavaStatus(null));
        if (typeof window.autopilot.onJavaStatus === 'function') {
            window.autopilot.onJavaStatus(renderJavaStatus);
        }
    } else {
        renderJavaStatus(null);
    }

    if (window.autopilot && typeof window.autopilot.onYokeUpdate === 'function') {
        window.autopilot.onYokeUpdate((data) => {
            console.log('Yoke update:', data.percentage);
            updateYokeDisplay(data.percentage);
        });
    }

    if (window['24data'] && typeof window['24data'].onMessage === 'function') {
        window['24data'].onMessage((raw) => {
            try {
                const payload = JSON.parse(raw);
                if (payload.type === 'acft' && payload.payload) {
                    Object.keys(payload.payload).forEach((callsign) => {
                        if (callsign && typeof callsign === 'string') {
                            aircraftSet.add(callsign);
                        }
                    });
                    setCallsignOptions();
                }
            } catch (err) {
                console.warn('Failed to parse 24data message', err);
            }
        });
    } else {
        showStatus('24data bridge is unavailable; dropdown may remain empty.', 'info');
    }
})();