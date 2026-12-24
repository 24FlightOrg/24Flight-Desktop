(function() {
    'use strict';

    // -----------------------------------------------------------------
    // WASM motion predictor (frontend/public/24Pilot/js/wasm/predictor.cpp)
    //
    // The interval is ONE variable: window.THREE_PREDICTOR_CONFIG.stepSeconds
    // Change it at any time and the 3D map picks it up live, no recompile:
    //     THREE_PREDICTOR_CONFIG.stepSeconds = 0.01;  // prediction interval (default 0.01)
    //     THREE_PREDICTOR_CONFIG.horizonSeconds = 2;  // how far ahead to predict
    //     THREE_PREDICTOR_CONFIG.enabled = false;     // fall back to plain lerp
    // Forecast coords: field 1 = world X, field 2 = world Z, field 3 = altitude ft.
    // -----------------------------------------------------------------
    const THREE_PREDICTOR_CONFIG = window.THREE_PREDICTOR_CONFIG = window.THREE_PREDICTOR_CONFIG || {
        stepSeconds: 0.01,     // <-- THE interval variable (seconds between predicted steps)
        horizonSeconds: 1.0,   // how far ahead (s) forecasts reach; steps = horizon / step
        // Ease-in after each packet (see updateAircraft): bigger error = longer ease.
        easeMinSeconds: 0.45,   // shortest ease (tiny errors) — a deliberate glide, never a snap
        easeMaxSeconds: 0.9,    // longest ease (huge errors) — always finishes before the next packet
        easeSecondsPerUnit: 0.02, // extra ease seconds per world-unit of error
        overshootEaseFraction: 0.5, // overshoot (along-track): peak ease-back speed <= this fraction of forward speed (never flies backwards)
        overshootLateralFraction: 0.5, // overshoot (sideways in a turn): peak ease-back speed <= this fraction of lateral speed
        overshootVerticalFraction: 0.5, // overshoot (above/below while climbing/descending): fade <= this fraction of climb rate
        undershootEaseFraction: 0.5, // undershoot (along-track): peak catch-up surge <= this fraction of forward speed (eases in gently, no rush)
        undershootLateralFraction: 0.5, // undershoot (sideways in a turn): peak catch-up surge <= this fraction of lateral speed
        undershootVerticalFraction: 0.5, // undershoot (below/above while climbing/descending): catch-up surge <= this fraction of climb rate
        // Distance-based smoothing floor (applies on EVERY axis, even ones with
        // no motion to budget against — e.g. sideways in straight flight,
        // vertical in level flight): the ease is stretched so the peak fade
        // speed never exceeds this many world-units/s. Bigger miss = longer,
        // gentler ease. The axis-speed caps above can only stretch further.
        easeSpeedCapUnitsPerSec: 7,
        // Guardrail: no axis ease may run longer than this (seconds). Keeps
        // a stopped aircraft's overshoot from easing forever while the
        // forecast carries the mesh away from a truth that never moves.
        easeMaxDurationSeconds: 10,
        // Guardrail: a reported ground speed at/below this (kt) counts as
        // "stopped" for clamping (mesh held at the latest truth).
        stoppedSpeedKt: 2,
        // Above this many world-units of error the aircraft is treated as a
        // fresh spawn (new flight / refile): it is placed at the truth
        // instantly, because easing across half the map would look broken.
        // Errors at/below this ALWAYS ease smoothly — never snap.
        teleportThreshold: 250,
        enabled: true,
        url: '/areas/map/js/wasm/predictor.wasm',
    };
    let predictorExports = null; // WASM exports once loaded; null = JS fallback
    const predictorIds = new Map(); // callsign -> WASM aircraft id
    let predictorNextId = 1;
    let predictorAppliedStep = null;
    let predictorAppliedHorizon = null;

    // Push the config into the WASM whenever it changes (cheap when unchanged,
    // and refreshed every frame so console edits apply in realtime).
    function predictorApplyConfig(force = false) {
        if (!predictorExports) return;
        const step = Number(THREE_PREDICTOR_CONFIG.stepSeconds);
        const horizon = Number(THREE_PREDICTOR_CONFIG.horizonSeconds);
        if (Number.isFinite(step) && step > 0 && (force || step !== predictorAppliedStep)) {
            predictorExports.predictor_set_step(step);
            predictorAppliedStep = step;
        }
        if (Number.isFinite(horizon) && horizon > 0 && (force || horizon !== predictorAppliedHorizon)) {
            predictorExports.predictor_set_horizon(horizon);
            predictorAppliedHorizon = horizon;
        }
    }
    // When the user changes the interval/horizon, every live aircraft's
    // forecast is rebuilt at the new resolution immediately (realtime).
    function predictorRefreshAll() {
        if (!predictorExports) return;
        predictorIds.forEach(id => predictorExports.predictor_forecast_refresh(id));
    }

    async function loadPredictorWasm() {
        try {
            const response = await fetch(THREE_PREDICTOR_CONFIG.url);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const buffer = await response.arrayBuffer();
            const { instance } = await WebAssembly.instantiate(buffer, {});
            predictorExports = instance.exports;
            predictorExports.predictor_init();
            predictorApplyConfig();
            console.info('[24Pilot 3D] WASM predictor loaded (step =', predictorExports.predictor_get_step(), 's)');
        } catch (err) {
            predictorExports = null;
            console.warn('[24Pilot 3D] WASM predictor unavailable, using JS fallback:', err);
        }
    }
    // Don't block first paint on the WASM; updates start on the JS path and
    // hand over to forecasts as soon as the module is ready.
    loadPredictorWasm();

    function predictorIdFor(callsign) {
        let id = predictorIds.get(callsign);
        if (id === undefined) {
            if (predictorIds.size >= 250) return -1; // WASM holds 256 aircraft slots
            id = predictorNextId++;
            if (id >= 256) { predictorNextId = 1; id = predictorNextId++; }
            predictorIds.set(callsign, id);
        }
        return id;
    }
    function predictorRelease(callsign) {
        const id = predictorIds.get(callsign);
        if (id !== undefined) {
            predictorIds.delete(callsign);
            if (predictorExports) predictorExports.predictor_reset(id);
        }
    }
    // Forecast state `ageSec` after the latest pushed sample (interpolated
    // between WASM steps; coasts past the horizon). Returns null when the
    // WASM path shouldn't drive this mesh. Fields beyond the basics carry
    // the predicted fluctuations: vsFpm, fpaDeg, turnRateDeg, speedRate.
    function predictorForecastAt(id, ageSec) {
        if (!predictorExports || id < 0) return null;
        const count = predictorExports.predictor_forecast_count(id);
        if (!count) return null;
        const ex = predictorExports;
        const at = (i, field) => ex.predictor_forecast_value(id, i, field);
        const safe = (i, field) => {
            const v = at(i, field);
            return Number.isFinite(v) ? v : 0;
        };
        if (ageSec <= 0) {
            // At the latest sample: step back one interval from step 0.
            const h0 = at(0, 4);
            const h1 = count > 1 ? at(1, 4) : h0;
            let dh = h1 - h0;
            if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
            return {
                x: at(0, 1) - (count > 1 ? at(1, 1) - at(0, 1) : 0),
                y: at(0, 2) - (count > 1 ? at(1, 2) - at(0, 2) : 0),
                altitude: at(0, 3) - (count > 1 ? at(1, 3) - at(0, 3) : 0),
                heading: h0 - dh,
                vsFpm: safe(0, 6), fpaDeg: safe(0, 7), turnRateDeg: safe(0, 8), speedRate: safe(0, 9),
            };
        }
        let lo = 0, hi = count - 1;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (at(mid, 0) < ageSec) lo = mid + 1; else hi = mid;
        }
        const i = Math.max(1, lo);
        const dtA = at(i - 1, 0), dtB = at(i, 0);
        const f = dtB > dtA ? (ageSec - dtA) / (dtB - dtA) : 0;
        const lerp = (field) => at(i - 1, field) + (at(i, field) - at(i - 1, field)) * f;
        let dh = at(i, 4) - at(i - 1, 4);
        if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
        return {
            x: lerp(1), y: lerp(2), altitude: lerp(3), heading: at(i - 1, 4) + dh * f,
            vsFpm: lerp(6), fpaDeg: lerp(7), turnRateDeg: lerp(8), speedRate: lerp(9),
        };
    }

    // Smoothstep (3t^2-2t^3): zero slope at both ends, so corrections ease
    // in and out instead of starting/stopping abruptly.
    function smoothstep01(t) {
        const c = THREE.MathUtils.clamp(t, 0, 1);
        return c * c * (3 - 2 * c);
    }


    const container = document.getElementById('three-map');
    const map2d = document.getElementById('map');
    const button2d = document.getElementById('map-2d-button');
    const button3d = document.getElementById('map-3d-button');
    const coordinatesDisplay = document.getElementById('three-map-coordinates');
    const cameraModesBar = document.getElementById('three-camera-modes');
    const rightPill = document.getElementById('three-right-pill');
    const homeBtn = document.getElementById('three-home-btn');
    const fovSlider = document.getElementById('three-fov-slider');
    const fovValue = document.getElementById('three-fov-value');
    const layersBtn = document.getElementById('three-layers-btn');
    const layersPanel = document.getElementById('three-layers-panel');
    const layersClose = document.getElementById('three-layers-close');
    const compassBtn = document.getElementById('three-compass');
    const compassRing = document.getElementById('three-compass-ring');
    const hudBar = document.getElementById('three-hud');
    const hudTraffic = document.getElementById('three-hud-traffic');
    const hudCam = document.getElementById('three-hud-cam');
    const hudCoords = document.getElementById('three-hud-coords');
    const tooltipEl = document.getElementById('three-tooltip');
    const flightSearch = document.getElementById('three-flight-search');
    const searchInput = document.getElementById('three-search-input');
    const searchClear = document.getElementById('three-search-clear');
    const searchResults = document.getElementById('three-search-results');
    const replayPanel = document.getElementById('three-replay-panel');
    const replayCallsign = document.getElementById('three-replay-callsign');
    const replayType = document.getElementById('three-replay-type');
    const replayRoute = document.getElementById('three-replay-route');
    const replayClose = document.getElementById('three-replay-close');
    const replayShare = document.getElementById('three-replay-share');
    const replayTimeEl = document.getElementById('three-replay-time');
    const replayAltEl = document.getElementById('three-replay-alt');
    const replaySpdEl = document.getElementById('three-replay-spd');
    const replayHdgEl = document.getElementById('three-replay-hdg');
    const replayScrubber = document.getElementById('three-replay-scrubber');
    const replayElapsed = document.getElementById('three-replay-elapsed');
    const replayDuration = document.getElementById('three-replay-duration');
    const replayRestart = document.getElementById('three-replay-restart');
    const replayBack = document.getElementById('three-replay-back');
    const replayPlay = document.getElementById('three-replay-play');
    const replayFwd = document.getElementById('three-replay-fwd');
    const replaySpeed = document.getElementById('three-replay-speed');
    const replaySurroundingChk = document.getElementById('three-replay-surrounding');
    const replaySurroundingCount = document.getElementById('three-replay-surrounding-count');
    const replayFullPathChk = document.getElementById('three-replay-fullpath');
    const replayFollowChk = document.getElementById('three-replay-follow');
    const optAirports = document.getElementById('three-opt-airports');
    const optWaypoints = document.getElementById('three-opt-waypoints');
    const optLabels = document.getElementById('three-opt-labels');
    const optVectors = document.getElementById('three-opt-vectors');
    const optTrails = document.getElementById('three-opt-trails');
    const airportJumpSelect = document.getElementById('three-airport-jump');
    const flightSidebar = document.getElementById('flight-sidebar');
    const sidebarNotch = document.getElementById('sidebar-notch');
    if (!container || typeof THREE === 'undefined') return;

    const PTFS = {
        minX: -49222.1,
        maxX: 47132.9,
        minY: -45890.8,
        maxY: 46139.2
    };
    const MAP_IMAGE_WIDTH = 14448;
    const MAP_IMAGE_HEIGHT = 13797;
    const TILE_LAYER = {
        urlTemplate: 'https://prod.24flight.org/ptfs/super/{z}/{y}/{x}.webp',
        minZoom: 0,
        maxZoom: 8,
        maxNativeZoom: 8,
        baseBakeZoom: 3, // 8x8 tiles (4096x4096) for full-map base & water mask
        tileSize: 512,
        keepBuffer: 2,
        maxCachedTiles: 256,
        maxConcurrentLoads: 6,
        maxAttachmentsPerFrame: 2,
        lodDebounceMs: 110
    };
    const WORLD_WIDTH = 1100;
    const WORLD_DEPTH = 1050.3;
    const TERRAIN_SIZE = 256;
    const Y_OFFSET = 8;
    const WAYPOINT_API_ALTITUDE = 3000;
    const LOCKED_ZERO_HEX = '#3b5a7e';
    const COLOR_MATCH_TOLERANCE = 16;
    const BLUE_SHADE_TOLERANCE = 58;
    const DEFAULT_CAMERA = {
        yaw: 0.65,
        pitch: 0.38,
        distance: 1050,
        targetX: 0,
        targetY: 0,
        targetZ: 0,
        fov: 48
    };

    const aircraftMeshes = new Map();
    const aircraftLabels = new Map();
    const aircraftVectors = new Map();
    const aircraftLiveTrails = new Map();
    const airportMarkers = [];
    const airportRings = [];
    let airportGroup = null;
    let airportsBuilt = false;
    let hemiLight = null;
    let sunLight = null;
    let waypointGroup = null;
    let waypointsBuilt = false;
    let layersPanelOpen = false;
    const pressedKeys = new Set();
    let hudTickTimer = 0;

    const SETTINGS_KEY = '24pilot.3d.settings.v1';
    const DEFAULT_SETTINGS = {
        airports: true,
        waypoints: true,
        labels: true,
        vectors: true,
        trails: false
    };

    function loadSettings() {
        try {
            const raw = localStorage.getItem(SETTINGS_KEY);
            if (!raw) return { ...DEFAULT_SETTINGS };
            const parsed = JSON.parse(raw);
            return { ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
        } catch {
            return { ...DEFAULT_SETTINGS };
        }
    }

    function saveSettings() {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch {
            // Ignore storage quota errors
        }
    }

    const settings = loadSettings();
    let aircraftTrail = null;
    let trailCallsign = null;
    let trailRequestId = 0;
    let trailLoading = false;
    let nextTrailRefresh = 0;
    let recordedTrailsCache = [];
    let recordedTrailsFetchedAt = 0;
    let recordedTrailsLoading = false;
    let recordedFlightGroup = null;
    let recorded2dLayer = null;
    let recordedRequestId = 0;
    let replayState = null; // { trail, surrounding, startTs, endTs, currentTs, playing, speed, showSurrounding, showFullPath, follow, mainMesh3d, mainLine3d, surrGroup3d, surrEntries3d, mainMarker2d, mainLine2d, surrEntries2d, lastFollowTs }
    let scene;
    let camera;
    let renderer;
    let is3d = false;
    let yaw = DEFAULT_CAMERA.yaw;
    let pitch = DEFAULT_CAMERA.pitch;
    let distance = DEFAULT_CAMERA.distance;
    let targetDistance = DEFAULT_CAMERA.distance;
    let cockpitYaw = 0;
    let cockpitPitch = 0;
    let dragging = false;
    let panning = false;
    let pointerMoved = false;
    let previousPointer = null;
    let targetX = DEFAULT_CAMERA.targetX;
    let targetY = DEFAULT_CAMERA.targetY;
    let targetZ = DEFAULT_CAMERA.targetZ;
    let topPanX = 0;
    let topPanZ = 0;
    let heightmapSamples = [];
    let terrainMesh = null;
    let allowedTerrainMask = null;

    let tileLayerGroup = null;
    const tileTextureCache = new Map();
    const activeTileMeshes = new Map();
    const pendingTileLoads = new Set();
    const tileLoadQueue = [];
    const readyTileAttachQueue = [];
    const flatTileGeometryCache = new Map();
    let desiredTileKeys = new Set();
    let lastTileLodKey = '';
    let lodDebounceTimer = null;

    const ALTITUDE_SCALE = 0.012;
    const AIRCRAFT_SCALE = 0.05;
    const MAX_AIRCRAFT_SCALE = 2.5;
    const MAX_ZOOM_DISTANCE = 1700;
    const SCALE_MIN_DISTANCE = MAX_ZOOM_DISTANCE * (AIRCRAFT_SCALE / MAX_AIRCRAFT_SCALE);
    const SHOW_COORDINATES = false;

    let activeCallsign = null;
    let openHooked = false;
    let closeHooked = false;
    let cameraMode = 'free';
    let isSidebarTucked = false;
    let lastFrameTime = performance.now();

    function lerpAngle(current, target, alpha) {
        let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (diff < -Math.PI) diff += Math.PI * 2;
        return current + diff * alpha;
    }

    function isAircraftLockedMode(mode) {
        return mode === 'orbit' || mode === 'chase' || mode === 'cockpit';
    }

    function getTrackedMesh() {
        if (activeCallsign) {
            return aircraftMeshes.get(activeCallsign) || null;
        }
        if (replayState && replayState.mainMesh3d) {
            return replayState.mainMesh3d;
        }
        return null;
    }

    function hasTrackedTarget() {
        return Boolean(getSelectedCallsign() || (replayState && replayState.mainMesh3d));
    }

    function getSelectedCallsign() {
        if (activeCallsign) return activeCallsign;
        if (typeof window.getSelectedAircraftCallsign === 'function') {
            const synced = window.getSelectedAircraftCallsign();
            if (synced) return synced;
        }
        if (flightSidebar && !flightSidebar.classList.contains('hidden')) {
            const fsCallsignEl = document.getElementById('fs-callsign');
            const domCallsign = fsCallsignEl ? fsCallsignEl.textContent.trim() : '';
            if (domCallsign && domCallsign !== '----') return domCallsign;
        }
        return null;
    }

    function focus3DCameraOnAircraft(callsign, preferOrbit = false) {
        if (!is3d || !callsign) return;
        const mesh = aircraftMeshes.get(callsign);
        if (!mesh) return;

        if (preferOrbit || cameraMode === 'free') {
            targetX = mesh.position.x;
            targetY = mesh.position.y;
            targetZ = mesh.position.z;
            distance = Math.min(distance, 90);
            targetDistance = distance;
            setCameraMode('orbit');
        }
        updateCamera();
    }

    function syncNotchAndCenter() {
        let rightEdge = 200;
        const flightVisible = flightSidebar && !flightSidebar.classList.contains('hidden');

        if (flightVisible) {
            getSelectedCallsign();
        } else if (activeCallsign && !is3d) {
            activeCallsign = null;
        }

        if (flightVisible && !isSidebarTucked) {
            rightEdge = 560;
        }

        ['aircraft-sidebar', 'users-sidebar', 'airport-sidebar'].forEach(id => {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                const rect = el.getBoundingClientRect();
                if (rect.width > 0 && rect.right > rightEdge) {
                    rightEdge = rect.right;
                }
            }
        });

        document.documentElement.style.setProperty('--active-sidebar-right', `${rightEdge}px`);

        if (sidebarNotch) {
            const showNotch = flightVisible;
            sidebarNotch.hidden = !showNotch;
            sidebarNotch.classList.toggle('expanded', showNotch && !isSidebarTucked);
            const arrow = sidebarNotch.querySelector('.sidebar-notch-arrow');
            if (arrow) {
                arrow.textContent = isSidebarTucked ? '›' : '‹';
            }
        }

        setCameraMode(cameraMode);
    }

    function setSidebarTucked(tucked) {
        isSidebarTucked = Boolean(tucked);
        if (flightSidebar) {
            flightSidebar.classList.toggle('sidebar-tucked', isSidebarTucked);
        }
        syncNotchAndCenter();
    }

    function observeSidebars() {
        const observer = new MutationObserver(() => {
            const flightVisible = flightSidebar && !flightSidebar.classList.contains('hidden');
            if (!flightVisible && activeCallsign && is3d) {
                activeCallsign = null;
                setSidebarTucked(false);
                if (cameraMode !== 'free') setCameraMode('free');
                clearAircraftTrail();
            }
            syncNotchAndCenter();
        });

        ['flight-sidebar', 'aircraft-sidebar', 'users-sidebar', 'airport-sidebar'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                observer.observe(el, {
                    attributes: true,
                    attributeFilter: ['class', 'style']
                });
            }
        });
        window.addEventListener('resize', syncNotchAndCenter);
        syncNotchAndCenter();
    }

    function setCameraMode(nextMode) {
        const hasTarget = hasTrackedTarget();
        if (isAircraftLockedMode(nextMode) && !hasTarget) {
            nextMode = 'free';
        }
        const modeChanged = cameraMode !== nextMode;
        cameraMode = nextMode;

        if (cameraMode === 'orbit' || cameraMode === 'chase') {
            distance = Math.min(distance, 90);
            targetDistance = distance;
        } else if (cameraMode === 'top' && modeChanged) {
            topPanX = 0;
            topPanZ = 0;
        } else if (cameraMode === 'cockpit' && modeChanged) {
            cockpitYaw = 0;
            cockpitPitch = 0;
        }

        if (cameraModesBar) {
            cameraModesBar.querySelectorAll('.three-cam-btn').forEach(btn => {
                const mode = btn.dataset.camMode;
                btn.classList.toggle('active', mode === cameraMode);
                if (isAircraftLockedMode(mode)) {
                    btn.disabled = !hasTarget;
                }
            });
        }
        if (hudCam) {
            hudCam.textContent = cameraMode.toUpperCase();
        }
    }

    function resetCameraToWorld() {
        setCameraMode('free');
        yaw = DEFAULT_CAMERA.yaw;
        pitch = DEFAULT_CAMERA.pitch;
        distance = DEFAULT_CAMERA.distance;
        targetDistance = DEFAULT_CAMERA.distance;
        targetX = DEFAULT_CAMERA.targetX;
        targetY = DEFAULT_CAMERA.targetY;
        targetZ = DEFAULT_CAMERA.targetZ;
        updateCamera();
        scheduleTileLodUpdate(true);
    }

    window.setSelectedAircraft = function(callsign, source = '3d') {
        const nextCallsign = callsign || null;
        const sidebarOpen = Boolean(flightSidebar && !flightSidebar.classList.contains('hidden'));
        if (activeCallsign === nextCallsign && !(nextCallsign === null && sidebarOpen) && source !== 'mode-switch' && source !== 'sidebar') return;
        const switchedAircraft = nextCallsign && activeCallsign !== nextCallsign;
        activeCallsign = nextCallsign;
        if (switchedAircraft || !activeCallsign) {
            topPanX = 0;
            topPanZ = 0;
        }

        if (!nextCallsign) {
            if (typeof window.closeAircraftSidebar === 'function') {
                window.closeAircraftSidebar();
            } else if (flightSidebar) {
                flightSidebar.classList.add('hidden');
                flightSidebar.setAttribute('aria-hidden', 'true');
                flightSidebar.style.display = 'none';
                flightSidebar.style.visibility = 'hidden';
                flightSidebar.style.opacity = '0';
                flightSidebar.style.zIndex = '';
            }
            if (typeof window.sync2DSelectedAircraft === 'function') {
                window.sync2DSelectedAircraft(null, { pan: false });
            }
            clearAircraftTrail();
            setSidebarTucked(false);
            if (source !== 'replay' && !replayState) {
                setCameraMode('free');
            } else {
                setCameraMode(cameraMode);
            }
        } else {
            setSidebarTucked(false);
            if (source === 'sidebar' && is3d) {
                focus3DCameraOnAircraft(nextCallsign, true);
            } else if (switchedAircraft && cameraMode !== 'free') {
                distance = Math.max(distance, 60);
                targetDistance = distance;
                setCameraMode('free');
            } else {
                setCameraMode(cameraMode);
            }

            if (is3d) {
                showAircraftTrail(nextCallsign);
            } else {
                clearAircraftTrail();
            }

            if (typeof window.openAircraftSidebar === 'function') {
                window.openAircraftSidebar(nextCallsign);
            } else if (flightSidebar) {
                flightSidebar.classList.remove('hidden');
                flightSidebar.setAttribute('aria-hidden', 'false');
                const fsCallsign = document.getElementById('fs-callsign');
                if (fsCallsign) fsCallsign.textContent = nextCallsign;
            }
        }

        syncNotchAndCenter();

        window.dispatchEvent(new CustomEvent('aircraftselectionchange', {
            detail: {
                callsign: nextCallsign,
                source
            }
        }));
    };

    function syncSidebarHooks() {
        if (!openHooked && typeof window.openAircraftSidebar === 'function' && !window.openAircraftSidebar._threeWrapped) {
            const originalOpen = window.openAircraftSidebar;
            const wrappedOpen = function(callsign, ...args) {
                const res = originalOpen.call(this, callsign, ...args);
                if (callsign) {
                    const changed = activeCallsign !== callsign;
                    activeCallsign = callsign;
                    if (replayState) clearRecordedFlight();
                    setSidebarTucked(false);

                    if (is3d) {
                        focus3DCameraOnAircraft(callsign, changed);
                        if (trailCallsign !== callsign) {
                            showAircraftTrail(callsign);
                        }
                    } else if (changed && cameraMode !== 'free') {
                        distance = Math.max(distance, 60);
                        targetDistance = distance;
                        setCameraMode('free');
                    } else {
                        setCameraMode(cameraMode);
                    }

                    if (changed) {
                        window.dispatchEvent(new CustomEvent('aircraftselectionchange', {
                            detail: {
                                callsign,
                                source: is3d ? '3d' : '2d'
                            }
                        }));
                    }
                }
                syncNotchAndCenter();
                return res;
            };
            wrappedOpen._threeWrapped = true;
            window.openAircraftSidebar = wrappedOpen;
            openHooked = true;
        }

        if (!closeHooked && typeof window.closeAircraftSidebar === 'function' && !window.closeAircraftSidebar._threeWrapped) {
            const originalClose = window.closeAircraftSidebar;
            const wrappedClose = function(...args) {
                if (activeCallsign !== null) {
                    activeCallsign = null;
                    setSidebarTucked(false);
                    if (cameraMode !== 'free') setCameraMode('free');
                    clearAircraftTrail();
                    window.dispatchEvent(new CustomEvent('aircraftselectionchange', {
                        detail: {
                            callsign: null,
                            source: is3d ? '3d' : '2d'
                        }
                    }));
                }
                const res = originalClose.call(this, ...args);
                syncNotchAndCenter();
                return res;
            };
            wrappedClose._threeWrapped = true;
            window.closeAircraftSidebar = wrappedClose;
            closeHooked = true;
        }
    }

    window.syncThreeMapSidebarHooks = syncSidebarHooks;

    if (document.readyState === 'complete') {
        syncSidebarHooks();
    } else {
        window.addEventListener('DOMContentLoaded', syncSidebarHooks);
        window.addEventListener('load', () => {
            syncSidebarHooks();
            renderWaypoints3D();
        });
    }

    function hexToRgb(hex) {
        const clean = String(hex).replace('#', '').trim();
        const num = parseInt(clean.length === 3
            ? clean.split('').map(c => c + c).join('')
            : clean, 16);
        return {
            r: (num >> 16) & 255,
            g: (num >> 8) & 255,
            b: num & 255
        };
    }

    function isSimilarBlueShade(r, g, b, target) {
        if (b <= r + 12 || b < g) return false;
        const dr = r - target.r;
        const dg = g - target.g;
        const db = b - target.b;
        return (dr * dr + dg * dg + db * db) <= (BLUE_SHADE_TOLERANCE * BLUE_SHADE_TOLERANCE);
    }

    function normalizeBlueWaterPixels(canvas, rewriteCanvas = true) {
        const width = canvas.width;
        const height = canvas.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        let imgData;
        try {
            imgData = ctx.getImageData(0, 0, width, height);
        } catch (err) {
            console.warn('Could not read pixels for blue-shade normalization:', err);
            return null;
        }

        const data = imgData.data;
        const total = width * height;
        const target = hexToRgb(LOCKED_ZERO_HEX);
        const allowed = new Uint8Array(total);
        allowed.fill(1);

        const queue = new Int32Array(total);
        let head = 0;
        let tail = 0;

        for (let p = 0, i = 0; p < total; p++, i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            if (
                Math.abs(r - target.r) <= COLOR_MATCH_TOLERANCE &&
                Math.abs(g - target.g) <= COLOR_MATCH_TOLERANCE &&
                Math.abs(b - target.b) <= COLOR_MATCH_TOLERANCE
            ) {
                allowed[p] = 0;
                queue[tail++] = p;
                if (rewriteCanvas) {
                    data[i] = target.r;
                    data[i + 1] = target.g;
                    data[i + 2] = target.b;
                }
            }
        }

        while (head < tail) {
            const p = queue[head++];
            const x = p % width;
            const y = (p - x) / width;

            const n0 = x > 0 ? p - 1 : -1;
            const n1 = x + 1 < width ? p + 1 : -1;
            const n2 = y > 0 ? p - width : -1;
            const n3 = y + 1 < height ? p + width : -1;

            if (n0 >= 0 && allowed[n0] === 1) {
                const idx = n0 * 4;
                if (isSimilarBlueShade(data[idx], data[idx + 1], data[idx + 2], target)) {
                    allowed[n0] = 0;
                    queue[tail++] = n0;
                    if (rewriteCanvas) {
                        data[idx] = target.r;
                        data[idx + 1] = target.g;
                        data[idx + 2] = target.b;
                    }
                }
            }
            if (n1 >= 0 && allowed[n1] === 1) {
                const idx = n1 * 4;
                if (isSimilarBlueShade(data[idx], data[idx + 1], data[idx + 2], target)) {
                    allowed[n1] = 0;
                    queue[tail++] = n1;
                    if (rewriteCanvas) {
                        data[idx] = target.r;
                        data[idx + 1] = target.g;
                        data[idx + 2] = target.b;
                    }
                }
            }
            if (n2 >= 0 && allowed[n2] === 1) {
                const idx = n2 * 4;
                if (isSimilarBlueShade(data[idx], data[idx + 1], data[idx + 2], target)) {
                    allowed[n2] = 0;
                    queue[tail++] = n2;
                    if (rewriteCanvas) {
                        data[idx] = target.r;
                        data[idx + 1] = target.g;
                        data[idx + 2] = target.b;
                    }
                }
            }
            if (n3 >= 0 && allowed[n3] === 1) {
                const idx = n3 * 4;
                if (isSimilarBlueShade(data[idx], data[idx + 1], data[idx + 2], target)) {
                    allowed[n3] = 0;
                    queue[tail++] = n3;
                    if (rewriteCanvas) {
                        data[idx] = target.r;
                        data[idx + 1] = target.g;
                        data[idx + 2] = target.b;
                    }
                }
            }
        }

        if (rewriteCanvas) {
            ctx.putImageData(imgData, 0, 0);
        }

        return allowed;
    }

    function buildAllowedTerrainMask(image) {
        const maxDim = 2048;
        const scale = Math.min(1, maxDim / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, width, height);

        const allowed = normalizeBlueWaterPixels(canvas, false);
        if (!allowed) return;

        const stride = width + 1;
        const sat = new Uint32Array(stride * (height + 1));
        for (let y = 1; y <= height; y++) {
            let rowSum = 0;
            const srcRowOffset = (y - 1) * width;
            const satRowOffset = y * stride;
            const prevSatRowOffset = (y - 1) * stride;
            for (let x = 1; x <= width; x++) {
                rowSum += allowed[srcRowOffset + (x - 1)];
                sat[satRowOffset + x] = sat[prevSatRowOffset + x] + rowSum;
            }
        }

        const padX = Math.max(1, Math.ceil(width / (TERRAIN_SIZE - 1)));
        const padY = Math.max(1, Math.ceil(height / (TERRAIN_SIZE - 1)));

        allowedTerrainMask = { width, height, stride, allowed, sat, padX, padY };
    }

    function isTerrainAllowedAt(x, z, checkCellFootprint = false) {
        if (!allowedTerrainMask) return false;
        const { width, height, stride, allowed, sat, padX, padY } = allowedTerrainMask;
        const u = THREE.MathUtils.clamp((x / WORLD_WIDTH) + 0.5, 0, 1);
        const v = THREE.MathUtils.clamp((z / WORLD_DEPTH) + 0.5, 0, 1);
        const px = Math.min(width - 1, Math.floor(u * width));
        const py = Math.min(height - 1, Math.floor(v * height));

        if (!checkCellFootprint) {
            return allowed[py * width + px] === 1;
        }

        const x0 = Math.max(0, px - padX);
        const y0 = Math.max(0, py - padY);
        const x1 = Math.min(width - 1, px + padX);
        const y1 = Math.min(height - 1, py + padY);

        const allowedCount =
            sat[(y1 + 1) * stride + (x1 + 1)] -
            sat[y0 * stride + (x1 + 1)] -
            sat[(y1 + 1) * stride + x0] +
            sat[y0 * stride + x0];

        const totalCount = (x1 - x0 + 1) * (y1 - y0 + 1);
        return allowedCount === totalCount;
    }

    // Fast bounding-box check to see if a tile contains any elevated land at all
    function tileHasAnyLand(minX, maxX, minZ, maxZ) {
        if (!allowedTerrainMask) return true;
        const { width, height, stride, sat } = allowedTerrainMask;
        const u0 = THREE.MathUtils.clamp((minX / WORLD_WIDTH) + 0.5, 0, 1);
        const u1 = THREE.MathUtils.clamp((maxX / WORLD_WIDTH) + 0.5, 0, 1);
        const v0 = THREE.MathUtils.clamp((minZ / WORLD_DEPTH) + 0.5, 0, 1);
        const v1 = THREE.MathUtils.clamp((maxZ / WORLD_DEPTH) + 0.5, 0, 1);

        const x0 = Math.max(0, Math.floor(u0 * width) - 1);
        const y0 = Math.max(0, Math.floor(v0 * height) - 1);
        const x1 = Math.min(width - 1, Math.ceil(u1 * width) + 1);
        const y1 = Math.min(height - 1, Math.ceil(v1 * height) + 1);

        const landPixels =
            sat[(y1 + 1) * stride + (x1 + 1)] -
            sat[y0 * stride + (x1 + 1)] -
            sat[(y1 + 1) * stride + x0] +
            sat[y0 * stride + x0];

        return landPixels > 0;
    }

    function terrainHeight(x, z, checkCellFootprint = false) {
        if (!isTerrainAllowedAt(x, z, checkCellFootprint)) return 0;

        if (heightmapSamples.length) {
            let highestHeight = 0;
            const constraints = heightmapSamples.filter(sample => sample.radius === 0);
            heightmapSamples.forEach(sample => {
                const distance = Math.hypot(x - sample.x, z - sample.z);
                if (sample.radius === 0) {
                    if (distance < 1) highestHeight = Math.max(highestHeight, sample.height);
                    return;
                }
                if (distance > sample.radius) return;
                const normalizedDistance = distance / sample.radius;
                const falloff = 1 - normalizedDistance;
                const smoothFalloff = falloff * falloff * (3 - 2 * falloff);
                let constraintFalloff = 1;
                constraints.forEach(constraint => {
                    const sourceToConstraint = Math.hypot(sample.x - constraint.x, sample.z - constraint.z);
                    if (sourceToConstraint > sample.radius) return;
                    const pointToConstraint = Math.hypot(x - constraint.x, z - constraint.z);
                    const normalizedConstraintDistance = Math.min(pointToConstraint / Math.max(sourceToConstraint, 1), 1);
                    const localFalloff = normalizedConstraintDistance * normalizedConstraintDistance * (3 - 2 * normalizedConstraintDistance);
                    constraintFalloff = Math.min(constraintFalloff, localFalloff);
                });
                highestHeight = Math.max(highestHeight, sample.height * smoothFalloff * constraintFalloff);
            });
            return highestHeight;
        }
        const broad = Math.sin(x * 0.012) * 18 + Math.cos(z * 0.015) * 14;
        const ridge = Math.sin((x + z) * 0.027) * 9;
        const island = Math.max(0, 1 - Math.hypot(x / 520, z / 490)) * 16;
        return Math.max(0, broad + ridge + island + 18);
    }

    // ILKL (Lukla) exception: aircraft ON THE GROUND within 1000 API units
    // of the airport are bumped to 524ft instead of 0ft. Lukla sits on a
    // high plateau the terrain model doesn't match, so grounded aircraft
    // there would otherwise sink/behave oddly at 0ft. Distance is measured
    // in API coordinates (the game's world units), converted both ways via
    // positionFromApi/apiCoordinatesFromWorld. ILKL pixel position is from
    // the airport data (data.js); its world position is resolved lazily
    // through positionFromFixPxPy (same path the airport markers use).
    const ILKL_PX = 10748.02, ILKL_PY = 4428.26;
    const ILKL_GROUND_BUMP_FT = 524;
    const ILKL_GROUND_RADIUS_API = 1000;
    let ilklWorldPos = null;

    // ILKL no-snap zone: within ILKL_GROUND_RADIUS_API of ILKL the height is
    // driven PURELY by altitude (terrain floors disabled entirely), and the
    // grounded 524ft bump blends in/out smoothly across a boundary band —
    // so crossing the radius, taking off, and landing near Lukla never snap.
    const ILKL_BLEND_BAND_API = 2500; // falloff width (API units) at the radius edge (~28 world units, so the fade takes seconds at flying speed, never a visible step)
    function ilklZoneWeight(x, z) {
        // 1 inside the radius, 0 outside, smooth (smoothstep) in the band.
        if (!ilklWorldPos) {
            try { ilklWorldPos = positionFromFixPxPy(ILKL_PX, ILKL_PY); } catch (e) { ilklWorldPos = null; }
            if (!ilklWorldPos) return 0;
        }
        const api = apiCoordinatesFromWorld(x, z);
        const ilklApi = apiCoordinatesFromWorld(ilklWorldPos.x, ilklWorldPos.z);
        const d = Math.hypot(api.x - ilklApi.x, api.y - ilklApi.y);
        const inner = ILKL_GROUND_RADIUS_API;
        const outer = inner + ILKL_BLEND_BAND_API;
        if (d <= inner) return 1;
        if (d >= outer) return 0;
        const t = (d - inner) / ILKL_BLEND_BAND_API; // 0 at inner edge, 1 at outer
        return 1 - t * t * (3 - 2 * t);
    }

    function aircraftWorldHeight(x, z, altitude, onGround = false) {
        // On-ground aircraft sit at exactly 0ft (with the ILKL exception
        // below): whatever altitude value the packet carries (often a noisy
        // few dozen feet on the roll), the mesh is placed on the terrain.
        // Airborne aircraft use their real altitude with continuous height
        // (no low-altitude snap). Pass the reported on-ground state for live
        // aircraft; trail/waypoint points omit it and use altitude as-is.
        const requested = Math.max(0, Number(altitude) || 0);
        const w = ilklZoneWeight(x, z); // 1 deep inside ILKL zone, 0 outside

        let rawAltitude;
        if (onGround) {
            // Grounded: 0ft normally, bumped to 524ft at ILKL — blended by
            // zone weight so crossing the radius on the ground is a smooth
            // rise/fall, never a step.
            rawAltitude = ILKL_GROUND_BUMP_FT * w;
        } else {
            rawAltitude = requested;
        }

        const scaledAltitude = rawAltitude * ALTITUDE_SCALE;
        if (w >= 1) {
            // INSIDE the ILKL zone: no terrain floor at all — height is pure
            // altitude. Terrain near Lukla is badly mismatched, and the old
            // floor clamps dragged aircraft up/down with it (visible snaps).
            return scaledAltitude;
        }
        const groundY = terrainHeight(x, z, false);
        const normalHeight = heightmapSamples.length
            ? Math.max(scaledAltitude, groundY + 0.35)
            : Math.max(groundY + scaledAltitude, groundY + 0.15);
        if (w <= 0) return normalHeight;
        // In the blend band: cross-fade between pure-altitude height and the
        // normal terrain-clamped height, so the zone edge itself can't snap.
        const pureHeight = scaledAltitude;
        return pureHeight * w + normalHeight * (1 - w);
    }

    function updateTerrainGeometry(mesh) {
        if (!mesh) return;
        const positions = mesh.geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
            const x = positions.getX(i);
            const z = -positions.getY(i);
            positions.setZ(i, terrainHeight(x, z, true));
        }
        positions.needsUpdate = true;
        mesh.geometry.computeVertexNormals();
    }

    function makeTerrain() {
        const geometry = new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_DEPTH, TERRAIN_SIZE - 1, TERRAIN_SIZE - 1);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
            color: 0xffffff
        }));
        mesh.rotation.x = -Math.PI / 2;
        updateTerrainGeometry(mesh);
        return mesh;
    }

    function getTileUrl(z, x, y) {
        return TILE_LAYER.urlTemplate
            .replace('{z}', z)
            .replace('{x}', x)
            .replace('{y}', y);
    }

    function loadTileImage(url) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error(`Failed to load tile: ${url}`));
            img.src = url;
        });
    }

    async function loadMapTexture(mesh) {
        const z = TILE_LAYER.baseBakeZoom;
        const gridCount = Math.pow(2, z);
        const tilePx = TILE_LAYER.tileSize;

        const canvas = document.createElement('canvas');
        canvas.width = gridCount * tilePx;
        canvas.height = gridCount * tilePx;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = LOCKED_ZERO_HEX;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const tileJobs = [];
        for (let ty = 0; ty < gridCount; ty++) {
            for (let tx = 0; tx < gridCount; tx++) {
                tileJobs.push(
                    loadTileImage(getTileUrl(z, tx, ty))
                        .then(img => {
                            ctx.drawImage(img, tx * tilePx, ty * tilePx, tilePx, tilePx);
                        })
                        .catch(() => {})
                );
            }
        }

        await Promise.all(tileJobs);

        normalizeBlueWaterPixels(canvas, true);

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        mesh.material.map = texture;
        mesh.material.needsUpdate = true;

        buildAllowedTerrainMask(canvas);
        updateTerrainGeometry(mesh);

        activeTileMeshes.forEach((tileMesh, key) => {
            const [tz, tx, ty] = key.split('/').map(Number);
            conformTileMeshToTerrain(tileMesh, tz, tx, ty);
        });

        if (waypointGroup) {
            scene.remove(waypointGroup);
            waypointGroup = null;
            waypointsBuilt = false;
            renderWaypoints3D();
        }
    }

    // GPU shader snaps nearby water blues to exact #3b5a7e with zero CPU canvas readback
    function createTileMaterial(texture, z) {
        const target = hexToRgb(LOCKED_ZERO_HEX);
        const targetLinear = new THREE.Color(target.r / 255, target.g / 255, target.b / 255).convertSRGBToLinear();
        const tol = BLUE_SHADE_TOLERANCE / 255;

        const mat = new THREE.MeshBasicMaterial({
            map: texture,
            polygonOffset: true,
            polygonOffsetFactor: -z,
            polygonOffsetUnits: -z
        });

        mat.onBeforeCompile = shader => {
            shader.uniforms.uWaterTarget = { value: new THREE.Vector3(targetLinear.r, targetLinear.g, targetLinear.b) };
            shader.uniforms.uWaterTolSq = { value: tol * tol };

            shader.fragmentShader =
                `uniform vec3 uWaterTarget;\nuniform float uWaterTolSq;\n` +
                shader.fragmentShader.replace(
                    '#include <map_fragment>',
                    `#include <map_fragment>
                    if (diffuseColor.b > diffuseColor.r + 0.02 && diffuseColor.b >= diffuseColor.g) {
                        vec3 diff = diffuseColor.rgb - uWaterTarget;
                        if (dot(diff, diff) <= uWaterTolSq) {
                            diffuseColor.rgb = uWaterTarget;
                        }
                    }`
                );
        };
        mat.customProgramCacheKey = () => 'ptfs-tile-water-snap-v1';
        return mat;
    }

    function getSharedFlatTileGeometry(z) {
        if (!flatTileGeometryCache.has(z)) {
            const gridCount = Math.pow(2, z);
            const geo = new THREE.PlaneGeometry(WORLD_WIDTH / gridCount, WORLD_DEPTH / gridCount, 1, 1);
            flatTileGeometryCache.set(z, geo);
        }
        return flatTileGeometryCache.get(z);
    }

    function conformTileMeshToTerrain(mesh, z, x, y) {
        const gridCount = Math.pow(2, z);
        const tileW = WORLD_WIDTH / gridCount;
        const tileD = WORLD_DEPTH / gridCount;
        const centerX = ((x + 0.5) / gridCount - 0.5) * WORLD_WIDTH;
        const centerZ = ((y + 0.5) / gridCount - 0.5) * WORLD_DEPTH;
        const yLift = 0.03 * (z - TILE_LAYER.baseBakeZoom + 1);

        const hasLand = tileHasAnyLand(
            centerX - tileW * 0.5,
            centerX + tileW * 0.5,
            centerZ - tileD * 0.5,
            centerZ + tileD * 0.5
        );

        if (!hasLand) {
            const sharedGeo = getSharedFlatTileGeometry(z);
            if (mesh.geometry !== sharedGeo) {
                if (!mesh.userData.isSharedGeo) mesh.geometry.dispose();
                mesh.geometry = sharedGeo;
                mesh.userData.isSharedGeo = true;
            }
            mesh.position.set(centerX, yLift, centerZ);
            return;
        }

        if (mesh.userData.isSharedGeo) {
            const segs = Math.max(2, Math.min(24, Math.round((TERRAIN_SIZE - 1) / gridCount)));
            mesh.geometry = new THREE.PlaneGeometry(tileW, tileD, segs, segs);
            mesh.userData.isSharedGeo = false;
        }

        mesh.position.set(centerX, 0, centerZ);
        const positions = mesh.geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
            const localX = positions.getX(i);
            const localZ = -positions.getY(i);
            positions.setZ(i, terrainHeight(centerX + localX, centerZ + localZ, true) + yLift);
        }
        positions.needsUpdate = true;
        mesh.geometry.computeVertexNormals();
    }

    function createTileMesh(z, x, y, texture) {
        const gridCount = Math.pow(2, z);
        const tileW = WORLD_WIDTH / gridCount;
        const tileD = WORLD_DEPTH / gridCount;
        const centerX = ((x + 0.5) / gridCount - 0.5) * WORLD_WIDTH;
        const centerZ = ((y + 0.5) / gridCount - 0.5) * WORLD_DEPTH;

        const hasLand = tileHasAnyLand(
            centerX - tileW * 0.5,
            centerX + tileW * 0.5,
            centerZ - tileD * 0.5,
            centerZ + tileD * 0.5
        );

        let geo;
        let isSharedGeo = false;
        if (!hasLand) {
            geo = getSharedFlatTileGeometry(z);
            isSharedGeo = true;
        } else {
            const segs = Math.max(2, Math.min(24, Math.round((TERRAIN_SIZE - 1) / gridCount)));
            geo = new THREE.PlaneGeometry(tileW, tileD, segs, segs);
        }

        const mat = createTileMaterial(texture, z);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.userData.isSharedGeo = isSharedGeo;

        if (isSharedGeo) {
            const yLift = 0.03 * (z - TILE_LAYER.baseBakeZoom + 1);
            mesh.position.set(centerX, yLift, centerZ);
        } else {
            conformTileMeshToTerrain(mesh, z, x, y);
        }
        return mesh;
    }

    function disposeTileMesh(mesh) {
        if (!mesh) return;
        if (tileLayerGroup) tileLayerGroup.remove(mesh);
        if (mesh.geometry && !mesh.userData.isSharedGeo) {
            mesh.geometry.dispose();
        }
        if (mesh.material) {
            mesh.material.dispose();
        }
    }

    function pruneTileCache() {
        if (tileTextureCache.size <= TILE_LAYER.maxCachedTiles) return;
        const entries = Array.from(tileTextureCache.entries())
            .filter(([key]) => !activeTileMeshes.has(key))
            .sort((a, b) => a[1].lastUsed - b[1].lastUsed);

        while (tileTextureCache.size > TILE_LAYER.maxCachedTiles && entries.length) {
            const [oldKey, entry] = entries.shift();
            entry.texture.dispose();
            tileTextureCache.delete(oldKey);
        }
    }

    function pumpTileLoadQueue() {
        while (pendingTileLoads.size < TILE_LAYER.maxConcurrentLoads && tileLoadQueue.length > 0) {
            const next = tileLoadQueue.shift();
            if (!next) continue;
            const { key, z, x, y } = next;
            if (!desiredTileKeys.has(key) || activeTileMeshes.has(key) || pendingTileLoads.has(key)) {
                continue;
            }

            pendingTileLoads.add(key);
            const loader = new THREE.TextureLoader();
            loader.setCrossOrigin('anonymous');
            loader.load(
                getTileUrl(z, x, y),
                texture => {
                    pendingTileLoads.delete(key);
                    texture.colorSpace = THREE.SRGBColorSpace;
                    texture.minFilter = THREE.LinearFilter;
                    texture.magFilter = THREE.LinearFilter;
                    texture.generateMipmaps = false;

                    tileTextureCache.set(key, { texture, lastUsed: performance.now() });
                    pruneTileCache();

                    if (desiredTileKeys.has(key) && !activeTileMeshes.has(key)) {
                        readyTileAttachQueue.push({ key, z, x, y, texture });
                    }
                    pumpTileLoadQueue();
                },
                undefined,
                () => {
                    pendingTileLoads.delete(key);
                    pumpTileLoadQueue();
                }
            );
        }
    }

    // Attaches at most N tiles per animation frame to prevent frame-time spikes
    function processReadyTileAttachments() {
        let attached = 0;
        while (attached < TILE_LAYER.maxAttachmentsPerFrame && readyTileAttachQueue.length > 0) {
            const item = readyTileAttachQueue.shift();
            if (!item || !desiredTileKeys.has(item.key) || activeTileMeshes.has(item.key)) continue;

            const mesh = createTileMesh(item.z, item.x, item.y, item.texture);
            tileLayerGroup.add(mesh);
            activeTileMeshes.set(item.key, mesh);
            attached++;
        }
    }

    function requestTile(z, x, y) {
        const key = `${z}/${x}/${y}`;
        if (activeTileMeshes.has(key) || !tileLayerGroup) return;

        const cached = tileTextureCache.get(key);
        if (cached) {
            cached.lastUsed = performance.now();
            if (!readyTileAttachQueue.some(item => item.key === key)) {
                readyTileAttachQueue.push({ key, z, x, y, texture: cached.texture });
            }
            return;
        }

        if (!pendingTileLoads.has(key) && !tileLoadQueue.some(item => item.key === key)) {
            tileLoadQueue.push({ key, z, x, y });
        }
    }

    function scheduleTileLodUpdate(immediate = false) {
        if (immediate) {
            if (lodDebounceTimer) {
                clearTimeout(lodDebounceTimer);
                lodDebounceTimer = null;
            }
            updateVisibleTilePyramid();
            return;
        }

        if (lodDebounceTimer) clearTimeout(lodDebounceTimer);
        lodDebounceTimer = setTimeout(() => {
            lodDebounceTimer = null;
            updateVisibleTilePyramid();
        }, TILE_LAYER.lodDebounceMs);
    }

    function updateVisibleTilePyramid() {
        if (!camera || !tileLayerGroup || !is3d) return;

        const viewportH = container.clientHeight || window.innerHeight || 720;
        const fovRad = THREE.MathUtils.degToRad(camera.fov);
        const visibleWorldHeight = 2 * targetDistance * Math.tan(fovRad * 0.5);
        const worldUnitsPerPixel = visibleWorldHeight / Math.max(1, viewportH);

        const targetGridCount = WORLD_DEPTH / (worldUnitsPerPixel * TILE_LAYER.tileSize);
        const computedZoom = Math.round(Math.log2(Math.max(1, targetGridCount)));
        const z = THREE.MathUtils.clamp(
            computedZoom,
            TILE_LAYER.baseBakeZoom,
            TILE_LAYER.maxNativeZoom
        );

        if (z <= TILE_LAYER.baseBakeZoom) {
            if (activeTileMeshes.size > 0) {
                activeTileMeshes.forEach(mesh => disposeTileMesh(mesh));
                activeTileMeshes.clear();
            }
            desiredTileKeys.clear();
            tileLoadQueue.length = 0;
            readyTileAttachQueue.length = 0;
            lastTileLodKey = `${z}`;
            return;
        }

        const gridCount = Math.pow(2, z);
        const aspect = (container.clientWidth || window.innerWidth || 1280) / Math.max(1, viewportH);
        const halfSpanZ = visibleWorldHeight * 0.65;
        const halfSpanX = halfSpanZ * aspect;

        const minU = THREE.MathUtils.clamp(((targetX - halfSpanX) / WORLD_WIDTH) + 0.5, 0, 1);
        const maxU = THREE.MathUtils.clamp(((targetX + halfSpanX) / WORLD_WIDTH) + 0.5, 0, 1);
        const minV = THREE.MathUtils.clamp(((targetZ - halfSpanZ) / WORLD_DEPTH) + 0.5, 0, 1);
        const maxV = THREE.MathUtils.clamp(((targetZ + halfSpanZ) / WORLD_DEPTH) + 0.5, 0, 1);

        const buf = TILE_LAYER.keepBuffer;
        const minTx = Math.max(0, Math.floor(minU * gridCount) - buf);
        const maxTx = Math.min(gridCount - 1, Math.floor(maxU * gridCount) + buf);
        const minTy = Math.max(0, Math.floor(minV * gridCount) - buf);
        const maxTy = Math.min(gridCount - 1, Math.floor(maxV * gridCount) + buf);

        const stateKey = `${z}:${minTx},${maxTx},${minTy},${maxTy}`;
        if (stateKey === lastTileLodKey) return;
        lastTileLodKey = stateKey;

        const centerTx = (minTx + maxTx) * 0.5;
        const centerTy = (minTy + maxTy) * 0.5;
        const nextDesired = new Set();
        const orderedCoords = [];

        for (let ty = minTy; ty <= maxTy; ty++) {
            for (let tx = minTx; tx <= maxTx; tx++) {
                const key = `${z}/${tx}/${ty}`;
                nextDesired.add(key);
                orderedCoords.push({
                    z,
                    tx,
                    ty,
                    distSq: (tx - centerTx) * (tx - centerTx) + (ty - centerTy) * (ty - centerTy)
                });
            }
        }
        desiredTileKeys = nextDesired;

        // Prioritize center tiles first so what you're looking at sharpens immediately
        orderedCoords.sort((a, b) => a.distSq - b.distSq);

        activeTileMeshes.forEach((mesh, key) => {
            if (!nextDesired.has(key)) {
                disposeTileMesh(mesh);
                activeTileMeshes.delete(key);
            }
        });

        // Clear stale queued loads from previous zoom levels
        tileLoadQueue.length = 0;

        orderedCoords.forEach(item => {
            requestTile(item.z, item.tx, item.ty);
        });
        pumpTileLoadQueue();
    }

    function positionFromApi(position) {
        if (!position) return null;
        const x = ((Number(position.x) - PTFS.minX) / (PTFS.maxX - PTFS.minX) - 0.5) * WORLD_WIDTH;
        const z = (((Number(position.y) - Y_OFFSET) - PTFS.minY) / (PTFS.maxY - PTFS.minY) - 0.5) * WORLD_DEPTH;
        return {
            x,
            z
        };
    }

    function apiCoordinatesFromWorld(x, z) {
        return {
            x: PTFS.minX + ((x / WORLD_WIDTH) + 0.5) * (PTFS.maxX - PTFS.minX),
            y: PTFS.minY + ((z / WORLD_DEPTH) + 0.5) * (PTFS.maxY - PTFS.minY) + Y_OFFSET
        };
    }

    function positionFromFixPxPy(px, py) {
        if (typeof window.waypointPositionToLatLng === 'function' && Array.isArray(window.ptfsBounds)) {
            const [lat, lng] = window.waypointPositionToLatLng(px, py);
            const [[minLat, minLng], [maxLat, maxLng]] = window.ptfsBounds;
            const apiX = PTFS.minX + ((lng - minLng) / (maxLng - minLng)) * (PTFS.maxX - PTFS.minX);
            const apiY = PTFS.minY + ((maxLat - lat) / (maxLat - minLat)) * (PTFS.maxY - PTFS.minY);
            return positionFromApi({ x: apiX, y: apiY });
        }

        const u = px / MAP_IMAGE_WIDTH;
        const v = py / MAP_IMAGE_HEIGHT;
        const apiX = PTFS.minX + u * (PTFS.maxX - PTFS.minX);
        const apiY = PTFS.minY + v * (PTFS.maxY - PTFS.minY);
        return positionFromApi({ x: apiX, y: apiY });
    }

    function createWaypointLabelSprite(name) {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');

        ctx.font = 'bold 28px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const text = String(name || '');
        const metrics = ctx.measureText(text);
        const padX = 18;
        const boxW = Math.min(canvas.width - 8, metrics.width + padX * 2);
        const boxH = 40;
        const boxX = (canvas.width - boxW) / 2;
        const boxY = (canvas.height - boxH) / 2;

        ctx.fillStyle = 'rgba(12, 22, 36, 0.82)';
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 8);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 130, 225, 0.75)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const material = new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthTest: true
        });
        const sprite = new THREE.Sprite(material);
        sprite.scale.set(24, 6, 1);
        sprite.renderOrder = 10;
        return sprite;
    }

    function renderWaypoints3D() {
        if (waypointsBuilt || !scene) return;
        const fixesList = Array.isArray(window.Fixes) ? window.Fixes : (typeof Fixes !== 'undefined' && Array.isArray(Fixes) ? Fixes : null);
        if (!fixesList || !fixesList.length) return;

        waypointGroup = new THREE.Group();
        waypointGroup.name = 'waypoints-3000';

        const beaconGeo = new THREE.OctahedronGeometry(1.6, 0);
        const beaconMat = new THREE.MeshStandardMaterial({
            color: 0xff66d9,
            emissive: 0x8a186e,
            emissiveIntensity: 0.9,
            roughness: 0.3
        });
        const stemMat = new THREE.LineBasicMaterial({
            color: 0xff66d9,
            transparent: true,
            opacity: 0.35
        });

        let addedCount = 0;

        fixesList.forEach(fix => {
            if (!fix || !Number.isFinite(Number(fix.px)) || !Number.isFinite(Number(fix.py))) return;
            if (fix.type && fix.type !== 'waypoint') return;

            const worldPos = positionFromFixPxPy(Number(fix.px), Number(fix.py));
            if (!worldPos) return;

            const y3000 = aircraftWorldHeight(worldPos.x, worldPos.z, WAYPOINT_API_ALTITUDE);
            const groundY = terrainHeight(worldPos.x, worldPos.z, false);

            const beacon = new THREE.Mesh(beaconGeo, beaconMat);
            beacon.position.set(worldPos.x, y3000, worldPos.z);
            waypointGroup.add(beacon);

            const stemGeo = new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(worldPos.x, groundY, worldPos.z),
                new THREE.Vector3(worldPos.x, y3000, worldPos.z)
            ]);
            waypointGroup.add(new THREE.Line(stemGeo, stemMat));

            if (fix.name) {
                const label = createWaypointLabelSprite(fix.name);
                label.position.set(worldPos.x, y3000 + 4.8, worldPos.z);
                waypointGroup.add(label);
            }

            addedCount++;
        });

        if (addedCount > 0) {
            waypointGroup.visible = Boolean(settings.waypoints);
            scene.add(waypointGroup);
            waypointsBuilt = true;

            const toggleWaypoints = document.getElementById('toggle-waypoints');
            if (toggleWaypoints) {
                toggleWaypoints.addEventListener('change', () => {
                    settings.waypoints = toggleWaypoints.checked;
                    saveSettings();
                    if (optWaypoints) optWaypoints.checked = settings.waypoints;
                    if (waypointGroup) waypointGroup.visible = settings.waypoints;
                });
            }
        }
    }

    function createAirportLabelSprite(code, name) {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = 'rgba(11, 16, 22, 0.84)';
        ctx.strokeStyle = 'rgba(126, 231, 135, 0.65)';
        ctx.lineWidth = 2;
        if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(14, 10, 228, 44, 8);
            ctx.fill();
            ctx.stroke();
        } else {
            ctx.fillRect(14, 10, 228, 44);
            ctx.strokeRect(14, 10, 228, 44);
        }

        ctx.font = 'bold 20px monospace';
        ctx.fillStyle = '#7ee787';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(code, 128, 25);

        ctx.font = '11px monospace';
        ctx.fillStyle = '#cbd5e1';
        const shortName = String(name || '').length > 26 ? `${String(name).slice(0, 25)}…` : String(name || '');
        ctx.fillText(shortName, 128, 44);

        const texture = new THREE.CanvasTexture(canvas);
        texture.needsUpdate = true;
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthTest: true
        }));
        sprite.scale.set(28, 7, 1);
        sprite.renderOrder = 11;
        return sprite;
    }

    function renderAirports3D() {
        if (airportsBuilt || !scene) return;
        const list = Array.isArray(window.airportList) ? window.airportList : (typeof airportList !== 'undefined' && Array.isArray(airportList) ? airportList : null);
        if (!list || !list.length) return;

        airportGroup = new THREE.Group();
        airportGroup.name = 'airports-3d';
        airportMarkers.length = 0;
        airportRings.length = 0;

        const AIRPORT_LABEL_ALTITUDE = 2000;
        const labelOffsetY = AIRPORT_LABEL_ALTITUDE * ALTITUDE_SCALE;

        const seen = new Set();
        const sorted = [];

        list.forEach(ap => {
            if (!ap || !ap.name || !Number.isFinite(Number(ap.px)) || !Number.isFinite(Number(ap.py))) return;
            const code = String(ap.name).trim().toUpperCase();
            if (seen.has(code)) return;
            seen.add(code);

            const worldPos = positionFromFixPxPy(Number(ap.px), Number(ap.py));
            if (!worldPos) return;
            const groundY = terrainHeight(worldPos.x, worldPos.z, false);

            const holder = new THREE.Group();
            holder.position.set(worldPos.x, groundY, worldPos.z);
            holder.userData = {
                type: 'airport',
                code,
                name: ap.airport || code,
                island: ap.island || '',
                worldX: worldPos.x,
                worldY: groundY,
                worldZ: worldPos.z
            };

            const label = createAirportLabelSprite(code, ap.airport || ap.island || '');
            label.position.set(0, labelOffsetY, 0);
            label.userData = holder.userData;
            holder.add(label);

            airportGroup.add(holder);
            airportMarkers.push(holder);
            sorted.push({ code, name: ap.airport || code, x: worldPos.x, y: groundY, z: worldPos.z });
        });

        if (airportMarkers.length > 0) {
            airportGroup.visible = Boolean(settings.airports);
            scene.add(airportGroup);
            airportsBuilt = true;

            if (airportJumpSelect) {
                airportJumpSelect.innerHTML = '<option value="">Select airport...</option>';
                sorted.sort((a, b) => a.code.localeCompare(b.code)).forEach(ap => {
                    const opt = document.createElement('option');
                    opt.value = ap.code;
                    opt.textContent = `${ap.code} · ${ap.name}`;
                    airportJumpSelect.appendChild(opt);
                });
            }
        }
    }

    function focusAirport(code) {
        if (!code) return;
        const marker = airportMarkers.find(m => m.userData?.code === String(code).toUpperCase());
        if (!marker) return;
        setCameraMode('free');
        targetX = marker.userData.worldX;
        targetY = marker.userData.worldY;
        targetZ = marker.userData.worldZ;
        distance = 95;
        targetDistance = 95;
        pitch = 0.72;
        updateCamera();
        scheduleTileLodUpdate(true);
    }

    function setLayersPanelOpen(open) {
        layersPanelOpen = Boolean(open);
        if (layersPanel) layersPanel.hidden = !layersPanelOpen;
        if (layersBtn) {
            layersBtn.classList.toggle('active', layersPanelOpen);
            layersBtn.setAttribute('aria-expanded', String(layersPanelOpen));
        }
    }

    function updateCursorCoordinates(event) {
        if (!SHOW_COORDINATES || !terrainMesh || !is3d || !hudCoords) return;
        const bounds = renderer.domElement.getBoundingClientRect();
        const pointer = new THREE.Vector2(
            ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
            -((event.clientY - bounds.top) / bounds.height) * 2 + 1
        );
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(pointer, camera);
        const intersection = raycaster.intersectObject(terrainMesh, false)[0];
        if (!intersection) {
            hudCoords.textContent = 'X: -- | Y: --';
            return;
        }
        const coordinates = apiCoordinatesFromWorld(intersection.point.x, intersection.point.z);
        hudCoords.textContent = `X: ${Math.round(coordinates.x)} | Y: ${Math.round(coordinates.y)}`;
    }

    function parseHardcodedHeightmap() {
        const heightmap = window.MANUAL_HEIGHTMAP || {};
        const apiToWorldScale = WORLD_WIDTH / (PTFS.maxX - PTFS.minX);
        return Object.entries(heightmap).map(([coordinates, point]) => {
            const [apiX, apiY] = coordinates.split(',').map(Number);
            const position = positionFromApi({
                x: apiX,
                y: apiY
            });
            const altitude = typeof point === 'object' ? point.altitude : point;
            const radius = typeof point === 'object' ? point.radius : 0;
            return {
                x: position.x,
                z: position.z,
                height: Number(altitude) * ALTITUDE_SCALE,
                radius: Math.max(Number(radius) * apiToWorldScale, 0)
            };
        }).filter(sample => Number.isFinite(sample.x) && Number.isFinite(sample.z) && Number.isFinite(sample.height) && Number.isFinite(sample.radius));
    }

    function formatFlightAge(ts) {
        const ms = Date.now() - (Number(ts) || 0);
        if (!Number.isFinite(ms) || ms < 0) return '';
        const mins = Math.floor(ms / 60000);
        if (mins < 1) return 'just now';
        if (mins < 60) return `${mins}m ago`;
        const hrs = Math.floor(mins / 60);
        if (hrs < 24) return `${hrs}h ago`;
        const days = Math.floor(hrs / 24);
        return `${days}d ago`;
    }

    function escapeHtml(text) {
        return String(text || '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[ch]));
    }

    async function fetchRecordedTrails(force = false) {
        const now = Date.now();
        if (recordedTrailsLoading) return;
        if (!force && recordedTrailsCache.length && (now - recordedTrailsFetchedAt) < 15000) return;
        recordedTrailsLoading = true;
        try {
            const res = await fetch('/api/trails', { cache: 'no-store' });
            if (!res.ok) return;
            const json = await res.json();
            if (Array.isArray(json.trails)) {
                recordedTrailsCache = json.trails;
                recordedTrailsFetchedAt = Date.now();
            }
        } catch {
            // Ignore transient network errors
        } finally {
            recordedTrailsLoading = false;
            if (searchResults && !searchResults.hidden) {
                renderSearchResults();
            }
        }
    }

    function formatDurationMMSS(ms) {
        const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
        const hrs = Math.floor(totalSec / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const secs = totalSec % 60;
        if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    function formatUtcTime(ts) {
        const d = new Date(Number(ts) || 0);
        if (Number.isNaN(d.getTime())) return '--:--:--';
        return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}Z`;
    }

    function interpolateTrackPoint(points, targetTs) {
        if (!Array.isArray(points) || !points.length) return null;
        if (targetTs < points[0].timestamp || targetTs > points[points.length - 1].timestamp) return null;
        if (points.length === 1) return points[0];

        let lo = 0;
        let hi = points.length - 1;
        while (lo + 1 < hi) {
            const mid = (lo + hi) >> 1;
            if (points[mid].timestamp <= targetTs) lo = mid;
            else hi = mid;
        }
        const a = points[lo];
        const b = points[hi];
        const span = b.timestamp - a.timestamp;
        const t = span > 0 ? Math.max(0, Math.min(1, (targetTs - a.timestamp) / span)) : 0;

        let heading = Number(a.heading) || 0;
        if (Number.isFinite(Number(b.heading))) {
            let diff = ((Number(b.heading) - heading + 180) % 360) - 180;
            if (diff < -180) diff += 360;
            heading = (heading + diff * t + 360) % 360;
        }

        return {
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
            altitude: (Number(a.altitude) || 0) + ((Number(b.altitude) || 0) - (Number(a.altitude) || 0)) * t,
            speed: (Number(a.speed) || 0) + ((Number(b.speed) || 0) - (Number(a.speed) || 0)) * t,
            heading,
            timestamp: targetTs
        };
    }

    function create2dPlaneIcon(headingDeg, colorHex) {
        const rot = Number(headingDeg) || 0;
        return L.divIcon({
            className: 'three-replay-2d-icon',
            html: `<svg width="20" height="20" viewBox="0 0 24 24" style="transform:rotate(${rot}deg);display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.8));"><path fill="${colorHex}" stroke="#0b1016" stroke-width="1.2" d="M12 2l2.2 6.5L21 12l-6.8 1.5L13 20l2 2h-6l2-2-1.2-6.5L3 12l6.8-3.5z"/></svg>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10]
        });
    }

    function createReplayPlane3d(colorHex, scaleFactor) {
        const g = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color: colorHex });
        const body = new THREE.Mesh(new THREE.ConeGeometry(1.5, 6.8, 6), mat);
        body.rotation.x = -Math.PI / 2;
        body.position.y = 1.2;
        g.add(body);
        const wing = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.35, 1.4), mat);
        wing.position.y = 1.1;
        g.add(wing);
        g.rotation.order = 'YXZ';
        g.scale.setScalar(scaleFactor);
        return g;
    }

    function disposeObjectTree(root) {
        if (!root) return;
        root.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) {
                if (obj.material.map) obj.material.map.dispose();
                obj.material.dispose();
            }
        });
    }

    function clearRecordedFlight() {
        recordedRequestId++;
        if (recordedFlightGroup && scene) {
            scene.remove(recordedFlightGroup);
            disposeObjectTree(recordedFlightGroup);
            recordedFlightGroup = null;
        }
        if (recorded2dLayer && window.leafletMap) {
            try {
                window.leafletMap.removeLayer(recorded2dLayer);
            } catch {
                // Ignore if already removed
            }
            recorded2dLayer = null;
        }
        replayState = null;
        window.isReplayActive = false;
        if (typeof window.set2dLiveAircraftHidden === 'function') {
            window.set2dLiveAircraftHidden(false);
        }
        if (replayPanel) replayPanel.hidden = true;
        setCameraMode(cameraMode);
        if (is3d) updateAircraft();
    }

    function updateReplayVisuals() {
        if (!replayState) return;
        const st = replayState;
        const curTs = st.currentTs;
        const total = Math.max(1, st.endTs - st.startTs);
        const elapsed = Math.max(0, curTs - st.startTs);

        // Update UI readouts
        if (replayScrubber) replayScrubber.value = String(Math.round((elapsed / total) * 1000));
        if (replayElapsed) replayElapsed.textContent = formatDurationMMSS(elapsed);
        if (replayTimeEl) replayTimeEl.textContent = formatUtcTime(curTs);
        if (replayPlay) replayPlay.textContent = st.playing ? '⏸ Pause' : '▶ Play';

        // Interpolate main flight
        const mainPt = interpolateTrackPoint(st.trail.points, curTs);
        if (mainPt) {
            if (replayAltEl) replayAltEl.textContent = `${Math.round(mainPt.altitude)}ft`;
            if (replaySpdEl) replaySpdEl.textContent = `${Math.round(mainPt.speed)}kt`;
            if (replayHdgEl) replayHdgEl.textContent = `${String(Math.round(mainPt.heading)).padStart(3, '0')}°`;
        }

        // Build full vs progressive main path
        const mainPtsForLine = st.showFullPath
            ? st.trail.points
            : st.trail.points.filter(p => p.timestamp <= curTs).concat(mainPt ? [mainPt] : []);

        // Update 3D visuals
        if (st.mainLine3d) {
            const verts = [];
            mainPtsForLine.forEach(pt => {
                const pos = positionFromApi(pt);
                if (!pos) return;
                verts.push(pos.x, aircraftWorldHeight(pos.x, pos.z, pt.altitude), pos.z);
            });
            st.mainLine3d.geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
            st.mainLine3d.visible = verts.length >= 6;
        }
        if (st.mainMesh3d) {
            if (mainPt) {
                const pos = positionFromApi(mainPt);
                if (pos) {
                    const y = aircraftWorldHeight(pos.x, pos.z, mainPt.altitude);
                    st.mainMesh3d.position.set(pos.x, y, pos.z);
                    st.mainMesh3d.rotation.y = -((mainPt.heading || 0) * Math.PI) / 180;
                    const camDist = camera ? camera.position.distanceTo(st.mainMesh3d.position) : 200;
                    st.mainMesh3d.scale.setScalar(Math.min(2.6, Math.max(0.45, camDist * 0.008)));
                    st.mainMesh3d.visible = !(cameraMode === 'cockpit' && !activeCallsign);
                    if (st.follow && is3d) {
                        targetX = pos.x;
                        targetY = y;
                        targetZ = pos.z;
                    }
                }
            } else {
                st.mainMesh3d.visible = false;
            }
        }

        // Update 3D surrounding airspace traffic
        if (st.surrGroup3d) {
            st.surrGroup3d.visible = st.showSurrounding;
            if (st.showSurrounding) {
                st.surrEntries3d.forEach(entry => {
                    const pt = interpolateTrackPoint(entry.points, curTs);
                    entry.mesh.visible = Boolean(pt);
                    entry.line.visible = st.showFullPath && entry.hasLine;
                    if (pt) {
                        const pos = positionFromApi(pt);
                        if (pos) {
                            const y = aircraftWorldHeight(pos.x, pos.z, pt.altitude);
                            entry.mesh.position.set(pos.x, y, pos.z);
                            entry.mesh.rotation.y = -((pt.heading || 0) * Math.PI) / 180;
                            const camDist = camera ? camera.position.distanceTo(entry.mesh.position) : 200;
                            entry.mesh.scale.setScalar(Math.min(2.0, Math.max(0.35, camDist * 0.0065)));
                        }
                    }
                });
            }
        }

        // Update 2D visuals
        if (recorded2dLayer && window.leafletMap && typeof window.apiPositionToLatLng === 'function') {
            if (st.mainLine2d) {
                const lls = [];
                mainPtsForLine.forEach(pt => {
                    if (Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y))) {
                        lls.push(window.apiPositionToLatLng(Number(pt.x), Number(pt.y)));
                    }
                });
                st.mainLine2d.setLatLngs(lls);
            }
            if (st.mainMarker2d) {
                if (mainPt && Number.isFinite(Number(mainPt.x)) && Number.isFinite(Number(mainPt.y))) {
                    const ll = window.apiPositionToLatLng(Number(mainPt.x), Number(mainPt.y));
                    st.mainMarker2d.setLatLng(ll);
                    st.mainMarker2d.setIcon(create2dPlaneIcon(mainPt.heading, '#ffe14b'));
                    if (!recorded2dLayer.hasLayer(st.mainMarker2d)) st.mainMarker2d.addTo(recorded2dLayer);
                    if (st.follow && !is3d) {
                        const nowMs = performance.now();
                        if (!st.lastFollowTs || nowMs - st.lastFollowTs > 150) {
                            st.lastFollowTs = nowMs;
                            window.leafletMap.panTo(ll, { animate: false });
                        }
                    }
                } else if (recorded2dLayer.hasLayer(st.mainMarker2d)) {
                    recorded2dLayer.removeLayer(st.mainMarker2d);
                }
            }
            st.surrEntries2d.forEach(entry => {
                if (!st.showSurrounding) {
                    if (recorded2dLayer.hasLayer(entry.line)) recorded2dLayer.removeLayer(entry.line);
                    if (recorded2dLayer.hasLayer(entry.marker)) recorded2dLayer.removeLayer(entry.marker);
                    return;
                }
                if (st.showFullPath) {
                    if (!recorded2dLayer.hasLayer(entry.line)) entry.line.addTo(recorded2dLayer);
                } else if (recorded2dLayer.hasLayer(entry.line)) {
                    recorded2dLayer.removeLayer(entry.line);
                }
                const pt = interpolateTrackPoint(entry.points, curTs);
                if (pt && Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y))) {
                    const ll = window.apiPositionToLatLng(Number(pt.x), Number(pt.y));
                    entry.marker.setLatLng(ll);
                    entry.marker.setIcon(create2dPlaneIcon(pt.heading, '#79c0ff'));
                    if (!recorded2dLayer.hasLayer(entry.marker)) entry.marker.addTo(recorded2dLayer);
                } else if (recorded2dLayer.hasLayer(entry.marker)) {
                    recorded2dLayer.removeLayer(entry.marker);
                }
            });
        }
    }

    async function loadRecordedFlight(id) {
        if (!id || !scene) return;
        const reqId = ++recordedRequestId;
        clearRecordedFlight();
        recordedRequestId = reqId;
        if (searchResults) searchResults.hidden = true;

        // Deselect any currently selected live aircraft when opening a recorded replay
        if (typeof window.setSelectedAircraft === 'function') {
            window.setSelectedAircraft(null, 'replay');
        }

        try {
            const res = await fetch(`/api/trails/${encodeURIComponent(id)}`, { cache: 'no-store' });
            if (!res.ok || reqId !== recordedRequestId) return;
            const json = await res.json();
            if (reqId !== recordedRequestId || !json || !json.trail) return;

            const trail = json.trail;
            const surrounding = Array.isArray(json.surroundingTrails) ? json.surroundingTrails : [];
            const pts = Array.isArray(trail.points) ? trail.points.filter(p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y))) : [];
            if (pts.length < 2) return;

            pts.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
            const startTs = Number(pts[0].timestamp) || Number(trail.startedAt) || Date.now();
            const endTs = Math.max(startTs + 1000, Number(pts[pts.length - 1].timestamp) || Number(trail.updatedAt) || startTs + 1000);

            // Compute 3D bounds & build 3D group
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
            const vertices = [];
            pts.forEach(pt => {
                const pos = positionFromApi(pt);
                if (!pos) return;
                const y = aircraftWorldHeight(pos.x, pos.z, pt.altitude);
                vertices.push(pos.x, y, pos.z);
                if (pos.x < minX) minX = pos.x;
                if (pos.x > maxX) maxX = pos.x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                if (pos.z < minZ) minZ = pos.z;
                if (pos.z > maxZ) maxZ = pos.z;
            });
            if (vertices.length < 6) return;

            const group = new THREE.Group();
            group.name = 'recorded-flight-path';

            const mainLine3d = new THREE.Line(
                new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3)),
                new THREE.LineBasicMaterial({ color: 0xffe14b, transparent: true, opacity: 0.95 })
            );
            group.add(mainLine3d);

            const startDot = new THREE.Mesh(
                new THREE.SphereGeometry(2.0, 10, 10),
                new THREE.MeshBasicMaterial({ color: 0x7ee787 })
            );
            startDot.position.set(vertices[0], vertices[1], vertices[2]);
            group.add(startDot);

            const lastIdx = vertices.length - 3;
            const endDot = new THREE.Mesh(
                new THREE.SphereGeometry(2.4, 10, 10),
                new THREE.MeshBasicMaterial({ color: 0xff6b6b })
            );
            endDot.position.set(vertices[lastIdx], vertices[lastIdx + 1], vertices[lastIdx + 2]);
            group.add(endDot);

            const mainMesh3d = createReplayPlane3d(0xffe14b, 1.0);
            group.add(mainMesh3d);

            const surrGroup3d = new THREE.Group();
            const surrEntries3d = [];
            surrounding.forEach(tr => {
                const spts = Array.isArray(tr.points) ? tr.points.filter(p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y))) : [];
                if (spts.length < 2) return;
                spts.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
                const sVerts = [];
                spts.forEach(p => {
                    const pos = positionFromApi(p);
                    if (!pos) return;
                    sVerts.push(pos.x, aircraftWorldHeight(pos.x, pos.z, p.altitude), pos.z);
                });
                const sLine = new THREE.Line(
                    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(sVerts, 3)),
                    new THREE.LineBasicMaterial({ color: 0x79c0ff, transparent: true, opacity: 0.35 })
                );
                const sMesh = createReplayPlane3d(0x79c0ff, 0.8);
                sMesh.visible = false;
                surrGroup3d.add(sLine);
                surrGroup3d.add(sMesh);
                surrEntries3d.push({ callsign: tr.callsign, points: spts, line: sLine, mesh: sMesh, hasLine: sVerts.length >= 6 });
            });
            group.add(surrGroup3d);

            scene.add(group);
            recordedFlightGroup = group;

            // Build 2D Leaflet layers
            let mainLine2d = null;
            let mainMarker2d = null;
            const surrEntries2d = [];
            if (typeof L !== 'undefined' && window.leafletMap && typeof window.apiPositionToLatLng === 'function') {
                const layerGroup = L.layerGroup();
                const latLngs = pts.map(pt => window.apiPositionToLatLng(Number(pt.x), Number(pt.y)));
                mainLine2d = L.polyline(latLngs, { color: '#ffe14b', weight: 3, opacity: 0.95 }).addTo(layerGroup);
                L.circleMarker(latLngs[0], { radius: 4.5, color: '#0b1016', weight: 1.5, fillColor: '#7ee787', fillOpacity: 1 }).addTo(layerGroup);
                L.circleMarker(latLngs[latLngs.length - 1], { radius: 5.5, color: '#0b1016', weight: 1.5, fillColor: '#ff6b6b', fillOpacity: 1 }).addTo(layerGroup);
                mainMarker2d = L.marker(latLngs[0], { icon: create2dPlaneIcon(pts[0].heading, '#ffe14b'), interactive: false });
                mainMarker2d.addTo(layerGroup);

                surrounding.forEach(tr => {
                    const spts = Array.isArray(tr.points) ? tr.points.filter(p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y))) : [];
                    if (spts.length < 2) return;
                    spts.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
                    const sLL = spts.map(p => window.apiPositionToLatLng(Number(p.x), Number(p.y)));
                    const sLine = L.polyline(sLL, { color: '#79c0ff', weight: 1.8, opacity: 0.4 });
                    const sMarker = L.marker(sLL[0], { icon: create2dPlaneIcon(spts[0].heading, '#79c0ff'), interactive: false });
                    if (tr.callsign) sMarker.bindTooltip(String(tr.callsign), { direction: 'top', offset: [0, -8] });
                    surrEntries2d.push({ callsign: tr.callsign, points: spts, line: sLine, marker: sMarker });
                });

                layerGroup.addTo(window.leafletMap);
                recorded2dLayer = layerGroup;
                if (!is3d) {
                    window.leafletMap.fitBounds(mainLine2d.getBounds(), { padding: [70, 70] });
                }
            }

            // Initialize replay state
            replayState = {
                trail: { ...trail, points: pts },
                surrounding,
                startTs,
                endTs,
                currentTs: startTs,
                playing: true,
                speed: Number(replaySpeed?.value) || 1,
                showSurrounding: replaySurroundingChk ? replaySurroundingChk.checked : true,
                showFullPath: replayFullPathChk ? replayFullPathChk.checked : true,
                follow: replayFollowChk ? replayFollowChk.checked : false,
                mainMesh3d,
                mainLine3d,
                surrGroup3d,
                surrEntries3d,
                mainMarker2d,
                mainLine2d,
                surrEntries2d,
                lastFollowTs: 0
            };

            // Populate custom replay panel UI
            if (replayCallsign) replayCallsign.textContent = trail.callsign || 'UNKNOWN';
            if (replayType) replayType.textContent = trail.aircraftType || '';
            if (replayRoute) {
                const route = (trail.origin || trail.destination)
                    ? `${trail.origin || '----'} → ${trail.destination || '----'}`
                    : 'No FPL route';
                replayRoute.textContent = `${route} · ${trail.playerName || 'Unknown'} · ${formatFlightAge(trail.updatedAt)}`;
            }
            if (replayDuration) replayDuration.textContent = formatDurationMMSS(endTs - startTs);
            if (replaySurroundingCount) replaySurroundingCount.textContent = `(${surrEntries3d.length})`;
            if (replayPanel) replayPanel.hidden = false;

            window.isReplayActive = true;
            if (typeof window.set2dLiveAircraftHidden === 'function') {
                window.set2dLiveAircraftHidden(true);
            }
            if (is3d) updateAircraft();

            updateReplayVisuals();
            setCameraMode(cameraMode);

            // Frame camera in 3D without forcing the user out of their preferred camera view
            if (is3d) {
                if (!isAircraftLockedMode(cameraMode) && cameraMode !== 'top') {
                    targetX = (minX + maxX) / 2;
                    targetY = (minY + maxY) / 2;
                    targetZ = (minZ + maxZ) / 2;
                    const span = Math.max(maxX - minX, maxZ - minZ, maxY - minY, 60);
                    distance = THREE.MathUtils.clamp(span * 1.45, 70, MAX_ZOOM_DISTANCE);
                    targetDistance = distance;
                    pitch = 0.72;
                }
                updateCamera();
                scheduleTileLodUpdate(true);
            }
        } catch {
            // Ignore failed load
        }
    }

    function renderSearchResults() {
        if (!searchResults || !searchInput) return;
        const q = searchInput.value.trim().toLowerCase();
        if (searchClear) searchClear.hidden = !q;

        const matches = [];
        const liveMap = window.lastAircraftData || {};
        const liveCallsigns = new Set();

        Object.entries(liveMap).forEach(([callsign, data]) => {
            if (!callsign) return;
            const type = data?.aircraftType || '';
            const pilot = data?.playerName || '';
            const origin = data?.flightPlan?.departing || '';
            const dest = data?.flightPlan?.arriving || '';
            const hay = `${callsign} ${type} ${pilot} ${origin} ${dest}`.toLowerCase();
            if (q && !hay.includes(q)) return;
            liveCallsigns.add(callsign);
            matches.push({
                kind: 'live',
                callsign,
                type,
                pilot,
                route: (origin || dest) ? `${origin || '----'} → ${dest || '----'}` : '',
                meta: `${Math.round(Number(data?.altitude) || 0)}ft`
            });
        });

        recordedTrailsCache.forEach(tr => {
            if (!tr || !tr.id) return;
            const hay = `${tr.callsign || ''} ${tr.aircraftType || ''} ${tr.playerName || ''} ${tr.origin || ''} ${tr.destination || ''} ${tr.route || ''} ${tr.squawk || ''}`.toLowerCase();
            if (q && !hay.includes(q)) return;
            matches.push({
                kind: 'rec',
                id: tr.id,
                callsign: tr.callsign || 'UNKNOWN',
                type: tr.aircraftType || '',
                pilot: tr.playerName || '',
                route: (tr.origin || tr.destination) ? `${tr.origin || '----'} → ${tr.destination || '----'}` : '',
                meta: formatFlightAge(tr.updatedAt)
            });
        });

        const limited = matches.slice(0, 30);
        if (!limited.length) {
            searchResults.innerHTML = `<div class="three-search-empty">${recordedTrailsLoading ? 'Loading recorded flights...' : 'No matching flights found.'}</div>`;
            searchResults.hidden = false;
            return;
        }

        searchResults.innerHTML = limited.map(item => {
            const badge = item.kind === 'live'
                ? '<span class="three-search-badge live">LIVE</span>'
                : '<span class="three-search-badge rec">REC</span>';
            const attr = item.kind === 'live'
                ? `data-kind="live" data-callsign="${escapeHtml(item.callsign)}"`
                : `data-kind="rec" data-id="${escapeHtml(item.id)}"`;
            const subLeft = [item.route, item.pilot].filter(Boolean).join(' · ') || 'No details';
            return `<button type="button" class="three-search-item" role="option" ${attr}>
                <div class="three-search-item-top">
                    ${badge}
                    <strong>${escapeHtml(item.callsign)}</strong>
                    <span class="three-search-type">${escapeHtml(item.type)}</span>
                </div>
                <div class="three-search-item-sub">
                    <span>${escapeHtml(subLeft)}</span>
                    <span>${escapeHtml(item.meta)}</span>
                </div>
            </button>`;
        }).join('');
        searchResults.hidden = false;
    }

    function clearAircraftTrail() {
        trailRequestId++;
        trailCallsign = null;
        if (aircraftTrail) {
            scene.remove(aircraftTrail);
            aircraftTrail.geometry.dispose();
            aircraftTrail.material.dispose();
            aircraftTrail = null;
        }
    }

    async function showAircraftTrail(callsign) {
        if (trailLoading) return;
        trailLoading = true;
        clearAircraftTrail();
        trailCallsign = callsign;
        const requestId = trailRequestId;
        try {
            if (typeof window.fetchAircraftPathPoints !== 'function') return;
            const points = await window.fetchAircraftPathPoints(callsign);
            if (requestId !== trailRequestId || trailCallsign !== callsign || !points.length) return;

            const vertices = [];
            points.forEach(point => {
                const position = positionFromApi(point);
                if (!position) return;
                const height = aircraftWorldHeight(position.x, position.z, point.altitude);
                vertices.push(position.x, height, position.z);
            });
            if (vertices.length < 6) return;

            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
            aircraftTrail = new THREE.Line(geometry, new THREE.LineBasicMaterial({
                color: 0xffe14b,
                linewidth: 2
            }));
            scene.add(aircraftTrail);

            nextTrailRefresh = performance.now() + 2000;
        } finally {
            trailLoading = false;
        }
    }

    function createAircraftLabel(callsign) {
        const canvas = document.createElement('canvas');
        canvas.width = 224;
        canvas.height = 60;
        const texture = new THREE.CanvasTexture(canvas);
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthTest: false
        }));
        sprite.scale.set(20, 5.4, 1);
        sprite.renderOrder = 15;
        sprite.userData = { canvas, texture, lastText: '', callsign };
        return sprite;
    }

    function refreshAircraftLabel(sprite, callsign, altitude, speed, isSelected, airborne) {
        const altText = airborne
            ? (altitude >= 18000 ? `FL${Math.round(altitude / 100)}` : `${Math.round(altitude)}ft`)
            : 'GND';
        const spdText = Number.isFinite(speed) && speed > 0 ? `${Math.round(speed)}kt` : '--';
        const key = `${callsign}|${altText}|${spdText}|${isSelected ? 1 : 0}|${airborne ? 1 : 0}`;
        if (sprite.userData.lastText === key) return;
        sprite.userData.lastText = key;

        const canvas = sprite.userData.canvas;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = isSelected ? 'rgba(68, 12, 24, 0.88)' : 'rgba(11, 16, 22, 0.78)';
        ctx.strokeStyle = isSelected ? 'rgba(255, 77, 109, 0.9)' : (airborne ? 'rgba(69, 217, 255, 0.65)' : 'rgba(255, 200, 87, 0.65)');
        ctx.lineWidth = 2;
        if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(10, 8, 204, 44, 7);
            ctx.fill();
            ctx.stroke();
        } else {
            ctx.fillRect(10, 8, 204, 44);
            ctx.strokeRect(10, 8, 204, 44);
        }

        ctx.font = 'bold 18px monospace';
        ctx.fillStyle = isSelected ? '#ff99ac' : (airborne ? '#7ce8ff' : '#ffd87a');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(callsign, 112, 23);

        ctx.font = '12px monospace';
        ctx.fillStyle = '#dcecf2';
        ctx.fillText(`${altText} · ${spdText}`, 112, 41);

        sprite.userData.texture.needsUpdate = true;
    }

    function createAircraft(callsign) {
        const group = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({
            color: 0x45d9ff,
            emissive: 0x063b4a,
            emissiveIntensity: 0.7,
            roughness: 0.35
        });
        const trimMat = new THREE.MeshStandardMaterial({
            color: 0xe7f5ff,
            emissive: 0x163746,
            emissiveIntensity: 0.35,
            roughness: 0.4
        });

        // Fuselage
        const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.7, 9.2, 8), bodyMat);
        fuselage.rotation.x = Math.PI / 2;
        fuselage.position.set(0, 1.5, 0.4);
        fuselage.userData = { tintable: true };
        group.add(fuselage);

        // Nose cone
        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.95, 3.0, 8), bodyMat);
        nose.rotation.x = -Math.PI / 2;
        nose.position.set(0, 1.5, -5.7);
        nose.userData = { tintable: true };
        group.add(nose);

        // Main wings
        const wings = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.36, 1.9), trimMat);
        wings.position.set(0, 1.4, -0.4);
        wings.userData = { tintable: true };
        group.add(wings);

        // Horizontal stabilizer
        const hStab = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.25, 1.1), trimMat);
        hStab.position.set(0, 1.65, 4.4);
        hStab.userData = { tintable: true };
        group.add(hStab);

        // Vertical tail fin
        const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.7, 2.0), bodyMat);
        vTail.position.set(0, 2.85, 4.1);
        vTail.userData = { tintable: true };
        group.add(vTail);

        // Nav lights (port red, starboard green) & top strobe
        const portLight = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
        portLight.position.set(-5.8, 1.45, -0.4);
        group.add(portLight);

        const stbdLight = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 6), new THREE.MeshBasicMaterial({ color: 0x34c759 }));
        stbdLight.position.set(5.8, 1.45, -0.4);
        group.add(stbdLight);

        const strobeLight = new THREE.Mesh(new THREE.SphereGeometry(0.38, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        strobeLight.position.set(0, 4.35, 4.1);
        strobeLight.userData = { isStrobe: true };
        group.add(strobeLight);

        group.rotation.order = 'YXZ';
        group.scale.setScalar(AIRCRAFT_SCALE);
        group.userData = {
            callsign,
            strobeLight,
            initialized: false,
            lastRawKey: '',
            lastPacketTime: performance.now(),
            packetDuration: 1.0,
            packetElapsed: 0,
            startPos: new THREE.Vector3(),
            endPos: new THREE.Vector3(),
            velocity: new THREE.Vector3(),
            targetHeading: 0
        };
        scene.add(group);
        aircraftMeshes.set(callsign, group);

        // Floating label
        const label = createAircraftLabel(callsign);
        scene.add(label);
        aircraftLabels.set(callsign, label);

        // Heading vector line
        const vecGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
        const vecLine = new THREE.Line(vecGeo, new THREE.LineBasicMaterial({
            color: 0x7ee787,
            transparent: true,
            opacity: 0.7
        }));
        vecLine.visible = false;
        scene.add(vecLine);
        aircraftVectors.set(callsign, vecLine);

        // Live breadcrumb trail
        const trailGeo = new THREE.BufferGeometry();
        const trailLine = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({
            color: 0x45d9ff,
            transparent: true,
            opacity: 0.48
        }));
        trailLine.visible = false;
        trailLine.userData = { points: [] };
        scene.add(trailLine);
        aircraftLiveTrails.set(callsign, trailLine);

        return group;
    }

    function removeAircraftVisuals(callsign) {
        predictorRelease(callsign);
        const mesh = aircraftMeshes.get(callsign);
        if (mesh) {
            scene.remove(mesh);
            aircraftMeshes.delete(callsign);
        }
        const label = aircraftLabels.get(callsign);
        if (label) {
            scene.remove(label);
            if (label.userData?.texture) label.userData.texture.dispose();
            if (label.material) label.material.dispose();
            aircraftLabels.delete(callsign);
        }
        const vec = aircraftVectors.get(callsign);
        if (vec) {
            scene.remove(vec);
            vec.geometry.dispose();
            vec.material.dispose();
            aircraftVectors.delete(callsign);
        }
        const trail = aircraftLiveTrails.get(callsign);
        if (trail) {
            scene.remove(trail);
            trail.geometry.dispose();
            trail.material.dispose();
            aircraftLiveTrails.delete(callsign);
        }
    }

    function updateAircraft(dt = 0) {
        const now = performance.now();
        const aircraft = window.lastAircraftData || {};
        const active = new Set();
        let airborneCount = 0;
        let groundCount = 0;
        const strobeOn = Math.floor(now / 120) % 10 === 0;

        Object.entries(aircraft).forEach(([callsign, data]) => {
            const point = positionFromApi(data && data.position);
            if (!point) return;
            active.add(callsign);

            const mesh = aircraftMeshes.get(callsign) || createAircraft(callsign);
            const state = mesh.userData;
            const altitude = Math.max(0, Number(data.altitude) || 0);
            const speed = Number(data.groundSpeed ?? data.groundspeed ?? data.speed) || 0;
            const isGrounded = Boolean(data.isOnGround || data.onGround);
            // On-ground aircraft render at exactly 0ft (see aircraftWorldHeight).
            const targetY = aircraftWorldHeight(point.x, point.z, altitude, isGrounded);
            const targetHeading = -((Number(data.heading) || 0) * Math.PI) / 180;
            const rawKey = `${point.x.toFixed(3)},${targetY.toFixed(3)},${point.z.toFixed(3)}`;
            let usedPredictor = false;

            if (!state.initialized) {
                mesh.position.set(point.x, targetY, point.z);
                mesh.rotation.y = targetHeading;
                state.startPos.copy(mesh.position);
                state.endPos.copy(mesh.position);
                state.velocity.set(0, 0, 0);
                state.targetHeading = targetHeading;
                state.lastRawKey = rawKey;
                state.lastPacketTime = now;
                state.lastSampleTs = now / 1000;
                state.initialized = true;
                // Seed the predictor so the first new packet already has history.
                if (predictorExports && THREE_PREDICTOR_CONFIG.enabled) {
                    predictorApplyConfig();
                    predictorExports.predictor_push(
                        predictorIdFor(callsign), now / 1000, point.x, point.z,
                        altitude, Number(data.heading) || 0, speed, 1, isGrounded ? 1 : 0);
                    state.predictorId = predictorIdFor(callsign);
                }
            } else if (rawKey !== state.lastRawKey) {
                const interval = THREE.MathUtils.clamp((now - state.lastPacketTime) / 1000, 0.25, 2.0);
                state.lastPacketTime = now;
                state.lastRawKey = rawKey;
                state.targetHeading = targetHeading;

                // Truth velocity in world units/s from the last two packets —
                // used below to keep overshoot easing from ever reversing
                // the aircraft's own motion on ANY axis (forward, sideways
                // in a turn, or up/down in a climb/descent).
                const truthVelX = interval > 0 ? (point.x - state.endPos.x) / interval : 0;
                const truthVelZ = interval > 0 ? (point.z - state.endPos.z) / interval : 0;
                const truthVelY = interval > 0 ? (targetY - state.endPos.y) / interval : 0;
                const truthSpeed = Math.hypot(truthVelX, truthVelZ);

                state.endPos.set(point.x, targetY, point.z);

                // --- EASE INTO THE NEW DATA, THEN RESUME PREDICTING ----------
                // The cycle, exactly:
                //   1. NEW PACKET lands. Wherever the mesh currently IS
                //      (forecasting from the previous packet), capture the
                //      FULL offset to the new truth — no damping, no
                //      filtering. The mesh has not moved yet, so capturing
                //      the full offset means zero jump at this instant.
                //   2. EASE: over the next easeSec, that offset fades to zero
                //      while the (re-based) forecast carries the aircraft
                //      forward — so the mesh glides slowly from where it was
                //      onto the true track. easeSec grows with the error
                //      distance and is clamped to finish before the next
                //      packet (~1s) expected, leaving pure-prediction time.
                //   3. RESUME PREDICTION: correction is dropped entirely;
                //      the mesh flies the raw 0.01s WASM forecast untouched
                //      until the next packet restarts the cycle.
                // The mesh NEVER jumps to a new packet position: every axis
                // eases smoothly, with duration proportional to how far off
                // it is (see the per-axis stretch below). The only instant
                // placement left is a genuine spawn/refile past
                // teleportThreshold (a quarter of the whole map).
                const errNow = mesh.position.distanceTo(state.endPos);
                const teleportThreshold = THREE_PREDICTOR_CONFIG.teleportThreshold ?? 250;
                const isTeleport = errNow > teleportThreshold;
                if (!state.correction) {
                    state.correction = {
                        from: new THREE.Vector3(),
                        currentOffset: new THREE.Vector3(),
                        startTs: 0,
                        easeSec: 0,
                    };
                }
                if (isTeleport) {
                    state.correction.from.set(0, 0, 0);
                    state.correction.currentOffset.set(0, 0, 0);
                    state.correction.easeSec = 0;
                } else {
                    state.correction.from.subVectors(mesh.position, state.endPos);
                    const cfg = THREE_PREDICTOR_CONFIG;
                    const easeMin = cfg.easeMinSeconds ?? 0.25;
                    const easeMax = cfg.easeMaxSeconds ?? 0.9;
                    const perUnit = cfg.easeSecondsPerUnit ?? 0.012;
                    // Longer ease for a bigger miss, but always done well
                    // before the next packet arrives.
                    const baseEaseSec = THREE.MathUtils.clamp(
                        easeMin + errNow * perUnit, easeMin,
                        Math.min(easeMax, Math.max(0.3, interval * 0.9)));

                    // --- OVERSHOOT + UNDERSHOOT ON EVERY AXIS ---------------
                    // Fading a captured offset moves the mesh TOWARD the
                    // truth along that axis. Per axis there are two shapes:
                    //
                    // OVERSHOOT (mesh past the truth in its direction of
                    // travel): fading would drag it back against its own
                    // motion — flying in reverse (along-track), sliding
                    // back across its track (lateral, in a turn), or
                    // reversing a climb/descent (vertical). Fix: stretch
                    // the fade so its peak rate stays a fraction of the
                    // aircraft's own speed on that axis. Net motion never
                    // reverses; the plane just keeps going and lets the
                    // truth catch up.
                    //
                    // UNDERSHOOT (mesh short of the truth — truth is AHEAD
                    // along the direction of travel): fading pulls the mesh
                    // forward onto the track, but at the normal ease rate
                    // that catch-up is a SURGE: peak added speed of
                    // 1.5*|off|/T on top of the forecast speed, which reads
                    // as a little lurch forward/sideways/up-down every
                    // packet. Fix: same stretch — cap the peak catch-up
                    // surge at a fraction of the aircraft's own speed on
                    // that axis, so it eases in gently and steadily instead
                    // of rushing. Applies the same way per axis:
                    //   * along-track: fell short flying forward
                    //     -> ease forward onto the track, no lurch.
                    //   * lateral: under-curved in a turn, truth is further
                    //     around the turn -> ease sideways onto the track.
                    //   * vertical: below truth while climbing (or above
                    //     while descending) -> ease up/down onto the track.
                    //
                    // In both cases the stretch formula is identical —
                    // T >= 1.5*|off| / (frac * |axisSpeed|) — only the
                    // fraction knob differs. If the stretch outlasts the
                    // packet gap, the leftover simply carries into the
                    // next capture — no snap. Each axis eases on its own
                    // duration.
                    const hdgRad = (Number(data.heading) || 0) * Math.PI / 180;
                    const fwdX = Math.sin(hdgRad), fwdZ = -Math.cos(hdgRad);
                    const latX = fwdZ, latZ = -fwdX; // right of heading, map frame
                    const of = state.correction.from;
                    const alongOff = of.x * fwdX + of.z * fwdZ;
                    const latOff = of.x * latX + of.z * latZ;
                    const vertOff = of.y; // world units (alt ft * ALTITUDE_SCALE)
                    // Aircraft's own speed along each axis (truth velocity,
                    // projected) — the budget the fade-out may spend.
                    const alongVel = truthVelX * fwdX + truthVelZ * fwdZ;
                    const latVel = truthVelX * latX + truthVelZ * latZ;
                    const vertVel = truthVelY;

                    // Stretch helper: offset + axis speed -> fade duration.
                    // Peak fade rate is 1.5*|off|/T (smoothstep's max slope),
                    // so capping the peak fade speed at S requires
                    // T >= 1.5*|off|/S. Two caps apply, and the STRONGER
                    // (longer T) wins:
                    //   1. Distance cap (always): S = easeSpeedCapUnitsPerSec.
                    //      This is the guarantee that a BIG miss eases SLOWLY
                    //      on every axis — including axes with no motion
                    //      (sideways in straight flight, vertical in level
                    //      flight), which previously fell back to the fast
                    //      base ease and looked like a jump.
                    //   2. Axis-speed cap: S = frac * |axisSpeed|, with the
                    //      fraction picked by sign — overshoot (off*vel>0)
                    //      uses the overshoot fraction (never reverses
                    //      motion); undershoot uses the undershoot fraction
                    //      (gentle catch-up, no surge). Skipped when the axis
                    //      has no speed to budget against.
                    // Duration therefore grows in proportion to distance,
                    // and NEVER collapses to a snap.
                    const speedCap = cfg.easeSpeedCapUnitsPerSec ?? 7;
                    const easeMaxDur = cfg.easeMaxDurationSeconds ?? 10;
                    // Guardrail clamp: whatever the distance/axis-speed caps
                    // demand, an ease never runs longer than easeMaxDur.
                    // (A genuinely stopped aircraft has truthSpeed ~0, so the
                    // overshoot stretch would otherwise run to 17s+ while
                    // the forecast carries the mesh away from a truth that
                    // never catches up — the runaway bug. The clamp bounds
                    // it; the stopped clamp below kills it entirely.)
                    const clampEase = (T) => Math.min(T, easeMaxDur);
                    const stretchedWithCap = (off, capSpeed) =>
                        clampEase(Math.max(baseEaseSec,
                            1.5 * Math.abs(off) / Math.max(0.05, capSpeed)));
                    const stretched = (off, vel, overFracCfg, underFracCfg) => {
                        let T = stretchedWithCap(off, speedCap);
                        if (Math.abs(off) >= 1e-6 && Math.abs(vel) >= 0.5) {
                            const frac = (off * vel > 0 ? overFracCfg : underFracCfg) ?? 0.5;
                            T = Math.max(T, stretchedWithCap(off, frac * Math.abs(vel)));
                        }
                        return T;
                    };

                    // Store the offset DECOMPOSED so the application side can
                    // fade each axis on its own clock and reassemble.
                    state.correction.along = alongOff;
                    state.correction.lateral = latOff;
                    state.correction.vertical = vertOff;
                    state.correction.fwd = { x: fwdX, z: fwdZ };
                    state.correction.lat = { x: latX, z: latZ };
                    state.correction.alongEaseSec = stretched(alongOff, alongVel, cfg.overshootEaseFraction, cfg.undershootEaseFraction);
                    state.correction.lateralEaseSec = stretched(latOff, latVel, cfg.overshootLateralFraction, cfg.undershootLateralFraction);
                    state.correction.verticalEaseSec = stretched(vertOff, vertVel, cfg.overshootVerticalFraction, cfg.undershootVerticalFraction);
                    // Overall ease ends when the slowest axis does.
                    state.correction.easeSec = Math.max(
                        state.correction.alongEaseSec,
                        state.correction.lateralEaseSec,
                        state.correction.verticalEaseSec);
                    state.correction.currentOffset.copy(state.correction.from);
                    state.correction.startTs = now / 1000;

                    // --- STOPPED AIRCRAFT: clamp to truth, never run off ----
                    // If the aircraft has stopped dead (reported speed ~0,
                    // and per the WASM guardrail, positions still), an
                    // overshoot ease is meaningless: the truth will never
                    // catch up because it isn't moving. Ease the mesh onto
                    // the stop point quickly and then HOLD it there — every
                    // frame the position is re-clamped to the latest truth
                    // while the aircraft remains stopped, so the forecast,
                    // the ease, and any stale velocity can never carry it
                    // away into the distance. Resumes normal behaviour the
                    // moment packets show it moving again.
                    const reportedSpeed = Number(data.groundSpeed ?? data.groundspeed ?? data.speed) || 0;
                    const stoppedKt = cfg.stoppedSpeedKt ?? 2;
                    const truthStill = Math.hypot(truthVelX, truthVelZ) < 0.5;
                    state.isStopped = reportedSpeed <= stoppedKt && truthStill;
                    if (state.isStopped) {
                        // Short settle onto the stop point, then hold.
                        const settleSec = Math.min(state.correction.easeSec, 0.6);
                        state.correction.alongEaseSec = settleSec;
                        state.correction.lateralEaseSec = settleSec;
                        state.correction.verticalEaseSec = settleSec;
                        state.correction.easeSec = settleSec;
                    }
                }

                // Feed the new sample to the WASM predictor. It refreshes the
                // forecast instantly; the mesh below then rides that forecast
                // (plus the fading correction) instead of snapping to it.
                if (predictorExports && THREE_PREDICTOR_CONFIG.enabled) {
                    predictorApplyConfig();
                    const pid = predictorIdFor(callsign);
                    state.predictorId = pid;
                    const ts = now / 1000;
                    if (isTeleport) {
                        predictorExports.predictor_reset(pid); // teleport: forget old track
                    }
                    predictorExports.predictor_push(
                        pid, ts, point.x, point.z, altitude,
                        Number(data.heading) || 0, speed, 1, isGrounded ? 1 : 0);
                    state.lastSampleTs = ts;
                }

                if (isTeleport) {
                    mesh.position.copy(state.endPos);
                    state.startPos.copy(state.endPos);
                    state.velocity.set(0, 0, 0);
                    state.packetElapsed = 0;
                    state.packetDuration = 1.0;
                } else {
                    state.startPos.copy(mesh.position);
                    state.velocity.subVectors(state.endPos, state.startPos).divideScalar(interval);
                    state.packetDuration = interval;
                    state.packetElapsed = 0;
                }
            } else {
                state.targetHeading = targetHeading;
            }

            state.packetElapsed += dt;
            let fc = null;
            if (predictorExports && THREE_PREDICTOR_CONFIG.enabled && state.predictorId !== undefined) {
                // Drive the mesh from the WASM forecast: `age` is how long
                // since the latest packet, so position = forecast(age), all
                // in 0.01s predicted steps including VS/FPA/turn/speed
                // fluctuations. Then apply the fading smooth-correction
                // offset captured when the last packet landed.
                const age = Math.max(0, now / 1000 - (state.lastSampleTs ?? now / 1000));
                fc = predictorForecastAt(state.predictorId, age);
                if (fc && Number.isFinite(fc.x) && Number.isFinite(fc.y)) {
                    const fcY = aircraftWorldHeight(fc.x, fc.y, Number.isFinite(fc.altitude) ? fc.altitude : altitude, isGrounded);
                    mesh.position.set(fc.x, fcY, fc.y);
                    // EASE-IN phase (see packet handler): while the ease is
                    // running we still carry the captured offset, fading it
                    // smoothly to zero so the mesh glides from where the last
                    // forecast left it onto the new true track. Each axis
                    // (along-track / lateral / vertical) fades on its OWN
                    // clock, because an overshoot on one axis stretches only
                    // that axis — the others settle on the normal schedule.
                    // Once every axis has settled the correction is dropped
                    // ENTIRELY and the mesh resumes flying the raw forecast,
                    // untouched, until the next packet restarts the ease.
                    if (state.correction && state.correction.easeSec > 0) {
                        const ageCorr = (now / 1000) - state.correction.startTs;
                        if (ageCorr < state.correction.easeSec) {
                            const c = state.correction;
                            const fade = (T) => T > 0 ? 1 - smoothstep01(ageCorr / T) : 0;
                            const alongNow = (c.along || 0) * fade(c.alongEaseSec);
                            const latNow = (c.lateral || 0) * fade(c.lateralEaseSec);
                            const vertNow = (c.vertical || 0) * fade(c.verticalEaseSec);
                            c.currentOffset.set(
                                c.fwd.x * alongNow + c.lat.x * latNow,
                                vertNow,
                                c.fwd.z * alongNow + c.lat.z * latNow);
                            mesh.position.add(c.currentOffset);
                        } else {
                            state.correction.easeSec = 0; // ease done: resume pure prediction
                            state.correction.currentOffset.set(0, 0, 0);
                        }
                    }
                    if (Number.isFinite(fc.heading)) {
                        state.targetHeading = -((fc.heading * Math.PI) / 180);
                    }
                    // STOPPED HOLD (see packet handler): while the aircraft
                    // is stopped, pin the mesh to the latest truth every
                    // frame. The forecast is parked by the WASM guardrails,
                    // but this JS clamp is the belt-and-braces guarantee
                    // that nothing — forecast, ease, stale velocity — can
                    // ever carry a stopped aircraft off into the distance.
                    if (state.isStopped) {
                        mesh.position.copy(state.endPos);
                    }
                    usedPredictor = true;
                }
            }
            if (!usedPredictor) {
                if (state.packetElapsed <= state.packetDuration) {
                    const t = state.packetElapsed / state.packetDuration;
                    mesh.position.lerpVectors(state.startPos, state.endPos, t);
                } else {
                    const extra = Math.min(state.packetElapsed - state.packetDuration, 0.4);
                    mesh.position.copy(state.endPos).addScaledVector(state.velocity, extra);
                }
            }

            const rotAlpha = 1 - Math.exp(-8 * dt);
            mesh.rotation.y = lerpAngle(mesh.rotation.y, state.targetHeading, rotAlpha);

            const airborne = !isGrounded;
            if (airborne) airborneCount++;
            else groundCount++;

            // Attitude from the PREDICTED fluctuations (updates every 0.01s
            // step, not just on 1s packets): vertical speed / flight-path
            // angle drives pitch, turn rate drives bank (roll).
            const verticalSpeed = (fc && Number.isFinite(fc.vsFpm))
                ? fc.vsFpm
                : (Number(data.verticalSpeed ?? data.vs ?? data.vspeed) || 0);
            const maxPitchRad = (25 * Math.PI) / 180;
            let targetPitch = airborne ?
                THREE.MathUtils.clamp((verticalSpeed / 3000) * maxPitchRad, -maxPitchRad, maxPitchRad) :
                0;
            if (fc && Number.isFinite(fc.fpaDeg) && airborne) {
                // Blend packet VS with predicted flight-path angle.
                const fpaPitch = -THREE.MathUtils.clamp(fc.fpaDeg * Math.PI / 180, -maxPitchRad, maxPitchRad);
                targetPitch = targetPitch * 0.35 + fpaPitch * 0.65;
            }
            mesh.rotation.x = THREE.MathUtils.lerp(mesh.rotation.x, targetPitch, rotAlpha);

            // Bank (roll) from predicted turn rate. Sign: mesh yaw is
            // rotation.y = -heading, so a rightward (positive) heading
            // change needs NEGATIVE rotation.z to bank INTO the turn.
            // Magnitude is DELIBERATELY gentle (visual, not physics): the
            // textbook atan(omega*v/g) hits ~35deg for a standard-rate turn
            // at jet speed and looks absurd on the stylised model, so we
            // map turn rate -> bank with a soft curve: ~2deg/s -> ~4deg,
            // ~6deg/s -> ~11deg, saturating near 22deg. Tiny heading
            // wiggles (<0.3deg/s) read as ~0deg.
            let targetRoll = 0;
            if (fc && Number.isFinite(fc.turnRateDeg) && airborne) {
                const tr = fc.turnRateDeg; // deg/s, + = right
                const mag = Math.abs(tr);
                const dead = 0.3; // deg/s dead-zone: ignore packet noise
                const soft = Math.max(0, mag - dead);
                // soft saturating curve: bank = 22deg * soft/(soft + 6)
                const bankDeg = 22 * (soft / (soft + 6));
                targetRoll = -(Math.sign(tr) * bankDeg) * Math.PI / 180;
            }
            // Slower roll response than yaw/pitch: bank eases in/out over
            // ~0.35s instead of tracking every packet wiggle. This is what
            // kills the "roll flips every second" look.
            const rollAlpha = 1 - Math.exp(-3.2 * dt);
            mesh.rotation.z = THREE.MathUtils.lerp(mesh.rotation.z, targetRoll, rollAlpha);
            if (Math.abs(mesh.rotation.z) < 0.0005) mesh.rotation.z = 0;

            const cameraDistance = camera.position.distanceTo(mesh.position);
            const distanceMultiplier = Math.max(1, cameraDistance / SCALE_MIN_DISTANCE);
            const dynamicScale = Math.min(MAX_AIRCRAFT_SCALE, AIRCRAFT_SCALE * distanceMultiplier);
            mesh.scale.setScalar(dynamicScale);

            const hideLiveForReplay = Boolean(replayState);
            const hideSelfCockpit = cameraMode === 'cockpit' && callsign === activeCallsign;
            mesh.visible = !hideLiveForReplay && !hideSelfCockpit;

            const isSelected = callsign === activeCallsign;
            const baseHex = isSelected ? 0xff4d6d : (airborne ? 0x45d9ff : 0xffc857);
            mesh.children.forEach(child => {
                if (child.userData?.tintable && child.material && child.material.color) {
                    child.material.color.setHex(baseHex);
                }
            });
            if (state.strobeLight) {
                state.strobeLight.visible = !hideLiveForReplay && strobeOn;
            }

            // Floating label
            const label = aircraftLabels.get(callsign);
            if (label) {
                label.visible = !hideLiveForReplay && Boolean(settings.labels) && !hideSelfCockpit;
                if (label.visible) {
                    refreshAircraftLabel(label, callsign, altitude, speed, isSelected, airborne);
                    const labelLift = Math.max(3.5, dynamicScale * 10);
                    label.position.set(mesh.position.x, mesh.position.y + labelLift, mesh.position.z);
                    const lScale = THREE.MathUtils.clamp(cameraDistance * 0.085, 6, 36);
                    label.scale.set(lScale, lScale * 0.27, 1);
                }
            }

            // Heading projection vector
            const vec = aircraftVectors.get(callsign);
            const showVec = !hideLiveForReplay && Boolean(settings.vectors) && airborne && !hideSelfCockpit;
            if (vec) {
                vec.visible = showVec;
                if (showVec) {
                    const len = THREE.MathUtils.clamp(speed * 0.08, 12, 42);
                    const dirX = -Math.sin(mesh.rotation.y);
                    const dirZ = -Math.cos(mesh.rotation.y);
                    const posAttr = vec.geometry.getAttribute('position');
                    posAttr.setXYZ(0, mesh.position.x, mesh.position.y, mesh.position.z);
                    posAttr.setXYZ(1, mesh.position.x + dirX * len, mesh.position.y, mesh.position.z + dirZ * len);
                    posAttr.needsUpdate = true;
                    vec.material.color.setHex(isSelected ? 0xff8fa3 : 0x7ee787);
                }
            }

            // Live local breadcrumb trail
            const trail = aircraftLiveTrails.get(callsign);
            if (trail) {
                const pts = trail.userData.points;
                const last = pts.length ? pts[pts.length - 1] : null;
                if (!last || Math.hypot(mesh.position.x - last.x, mesh.position.z - last.z) > 1.8 || Math.abs(mesh.position.y - last.y) > 0.8) {
                    pts.push({ x: mesh.position.x, y: mesh.position.y, z: mesh.position.z });
                    if (pts.length > 80) pts.shift();
                    if (settings.trails && pts.length >= 2) {
                        const arr = new Float32Array(pts.length * 3);
                        for (let i = 0; i < pts.length; i++) {
                            arr[i * 3] = pts[i].x;
                            arr[i * 3 + 1] = pts[i].y;
                            arr[i * 3 + 2] = pts[i].z;
                        }
                        trail.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
                    }
                }
                trail.visible = !hideLiveForReplay && Boolean(settings.trails) && pts.length >= 2 && callsign !== trailCallsign;
                trail.material.color.setHex(isSelected ? 0xff4d6d : 0x45d9ff);
            }
        });

        aircraftMeshes.forEach((mesh, callsign) => {
            if (!active.has(callsign)) {
                removeAircraftVisuals(callsign);
            }
        });
        if (trailCallsign && !active.has(trailCallsign)) clearAircraftTrail();

        if (hudTraffic && now >= hudTickTimer) {
            hudTickTimer = now + 400;
            hudTraffic.textContent = `ACFT: ${active.size} (${airborneCount} AIR / ${groundCount} GND)`;
        }
    }

    function resize() {
        if (!renderer || !camera) return;
        const rect = container.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width || container.clientWidth || window.innerWidth));
        const height = Math.max(1, Math.round(rect.height || container.clientHeight || window.innerHeight));
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        scheduleTileLodUpdate(true);
    }

    function updateCamera() {
        distance = THREE.MathUtils.lerp(distance, targetDistance, 0.14);
        const trackedMesh = getTrackedMesh();

        if (!trackedMesh && isAircraftLockedMode(cameraMode)) {
            setCameraMode('free');
        }

        if (compassRing) {
            const deg = ((yaw * 180) / Math.PI);
            compassRing.style.transform = `rotate(${deg.toFixed(1)}deg)`;
        }

        if (cameraMode === 'top') {
            if (trackedMesh) {
                targetX = trackedMesh.position.x + topPanX;
                targetY = trackedMesh.position.y;
                targetZ = trackedMesh.position.z + topPanZ;
            }
            const topBaseY = trackedMesh ? targetY : 0;
            const topY = topBaseY + Math.max(40, distance);
            camera.position.set(targetX + Math.sin(yaw) * 0.5, topY, targetZ + Math.cos(yaw) * 0.5);
            camera.lookAt(targetX, topBaseY, targetZ);
            scheduleTileLodUpdate(false);
            return;
        }

        if (cameraMode === 'orbit' && trackedMesh) {
            targetX = trackedMesh.position.x;
            targetY = trackedMesh.position.y;
            targetZ = trackedMesh.position.z;
            const y = targetY + Math.cos(pitch) * distance;
            const horizontal = Math.sin(pitch) * distance;
            camera.position.set(targetX + Math.sin(yaw) * horizontal, y, targetZ + Math.cos(yaw) * horizontal);
            camera.lookAt(targetX, targetY, targetZ);
            scheduleTileLodUpdate(false);
            return;
        }

        if (cameraMode === 'chase' && trackedMesh) {
            targetX = trackedMesh.position.x;
            targetY = trackedMesh.position.y;
            targetZ = trackedMesh.position.z;
            const chaseDistance = Math.max(12, Math.min(180, distance));
            const behindOffset = new THREE.Vector3(0, chaseDistance * 0.28, chaseDistance);
            behindOffset.applyEuler(trackedMesh.rotation);
            const desiredPos = trackedMesh.position.clone().add(behindOffset);
            camera.position.lerp(desiredPos, 0.18);
            camera.lookAt(trackedMesh.position);
            scheduleTileLodUpdate(false);
            return;
        }

        if (cameraMode === 'cockpit' && trackedMesh) {
            targetX = trackedMesh.position.x;
            targetY = trackedMesh.position.y;
            targetZ = trackedMesh.position.z;

            const seatOffset = new THREE.Vector3(0, 0.6, -0.6);
            seatOffset.applyEuler(trackedMesh.rotation);
            camera.position.copy(trackedMesh.position).add(seatOffset);

            const lookDir = new THREE.Vector3(0, 0, -1);
            const headEuler = new THREE.Euler(cockpitPitch, cockpitYaw, 0, 'YXZ');
            lookDir.applyEuler(headEuler).applyEuler(trackedMesh.rotation);
            camera.lookAt(camera.position.clone().add(lookDir));
            scheduleTileLodUpdate(false);
            return;
        }

        const isFollowingReplay = Boolean(replayState && replayState.follow && replayState.mainMesh3d);
        if (!isFollowingReplay) {
            targetY = 0;
        }
        const baseY = isFollowingReplay ? targetY : 0;
        const y = baseY + Math.cos(pitch) * distance;
        const horizontal = Math.sin(pitch) * distance;
        camera.position.set(targetX + Math.sin(yaw) * horizontal, y, targetZ + Math.cos(yaw) * horizontal);
        camera.lookAt(targetX, baseY, targetZ);
    }

    function init() {
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x3b5a7e);
        camera = new THREE.PerspectiveCamera(DEFAULT_CAMERA.fov, 1, 0.5, 3000);
        renderer = new THREE.WebGLRenderer({
            antialias: false,
            powerPreference: 'high-performance'
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        container.appendChild(renderer.domElement);
        hemiLight = new THREE.HemisphereLight(0xb9dcff, 0x1b2b25, 2.2);
        scene.add(hemiLight);
        sunLight = new THREE.DirectionalLight(0xffe6bd, 2.4);
        sunLight.position.set(-400, 800, 250);
        scene.add(sunLight);
        heightmapSamples = parseHardcodedHeightmap();
        terrainMesh = makeTerrain();
        scene.add(terrainMesh);
        tileLayerGroup = new THREE.Group();
        scene.add(tileLayerGroup);
        loadMapTexture(terrainMesh);
        renderWaypoints3D();
        renderAirports3D();
        syncSidebarHooks();
        if (coordinatesDisplay) coordinatesDisplay.hidden = !SHOW_COORDINATES;
        observeSidebars();
        updateCamera();
        resize();
        window.addEventListener('resize', resize);
        window.addEventListener('orientationchange', () => setTimeout(resize, 150));
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', resize);
        }

        [cameraModesBar, rightPill, sidebarNotch, layersPanel, compassBtn, hudBar, flightSearch, replayPanel].forEach(el => {
            if (!el) return;
            ['pointerdown', 'mousedown', 'click'].forEach(evt => {
                el.addEventListener(evt, event => event.stopPropagation());
            });
        });

        // Replay panel controls (2D & 3D)
        if (replayClose) {
            replayClose.addEventListener('click', () => clearRecordedFlight());
        }
        if (replayShare) {
            replayShare.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const trailId = replayState?.trail?.id || replayState?.trail?.sessionUuid;
                if (!trailId) return;
                const url = `${window.location.origin}/24Pilot?replay=${encodeURIComponent(trailId)}${is3d ? '&mode=3d' : ''}`;
                if (typeof window.copy24PilotShareLink === 'function') {
                    window.copy24PilotShareLink(url, replayShare);
                } else if (navigator.clipboard) {
                    navigator.clipboard.writeText(url).catch(() => {});
                }
            });
        }
        if (replayPlay) {
            replayPlay.addEventListener('click', () => {
                if (!replayState) return;
                if (replayState.currentTs >= replayState.endTs) {
                    replayState.currentTs = replayState.startTs;
                }
                replayState.playing = !replayState.playing;
                updateReplayVisuals();
            });
        }
        if (replayRestart) {
            replayRestart.addEventListener('click', () => {
                if (!replayState) return;
                replayState.currentTs = replayState.startTs;
                updateReplayVisuals();
            });
        }
        if (replayBack) {
            replayBack.addEventListener('click', () => {
                if (!replayState) return;
                replayState.currentTs = Math.max(replayState.startTs, replayState.currentTs - 15000);
                updateReplayVisuals();
            });
        }
        if (replayFwd) {
            replayFwd.addEventListener('click', () => {
                if (!replayState) return;
                replayState.currentTs = Math.min(replayState.endTs, replayState.currentTs + 15000);
                updateReplayVisuals();
            });
        }
        if (replaySpeed) {
            replaySpeed.addEventListener('change', () => {
                if (!replayState) return;
                replayState.speed = Number(replaySpeed.value) || 1;
            });
        }
        if (replayScrubber) {
            replayScrubber.addEventListener('input', () => {
                if (!replayState) return;
                const frac = Math.max(0, Math.min(1, Number(replayScrubber.value) / 1000));
                replayState.currentTs = replayState.startTs + (replayState.endTs - replayState.startTs) * frac;
                updateReplayVisuals();
            });
        }
        if (replaySurroundingChk) {
            replaySurroundingChk.addEventListener('change', () => {
                if (!replayState) return;
                replayState.showSurrounding = replaySurroundingChk.checked;
                updateReplayVisuals();
            });
        }
        if (replayFullPathChk) {
            replayFullPathChk.addEventListener('change', () => {
                if (!replayState) return;
                replayState.showFullPath = replayFullPathChk.checked;
                updateReplayVisuals();
            });
        }
        if (replayFollowChk) {
            replayFollowChk.addEventListener('change', () => {
                if (!replayState) return;
                replayState.follow = replayFollowChk.checked;
                updateReplayVisuals();
            });
        }

        // Flight search bar events (live + recorded flights)
        if (searchInput) {
            searchInput.addEventListener('focus', () => {
                renderSearchResults();
                fetchRecordedTrails(false);
            });
            searchInput.addEventListener('input', () => {
                renderSearchResults();
            });
            searchInput.addEventListener('keydown', event => {
                if (event.key === 'Escape') {
                    if (searchResults) searchResults.hidden = true;
                    searchInput.blur();
                }
            });
        }
        if (searchClear) {
            searchClear.addEventListener('click', () => {
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.focus();
                }
                renderSearchResults();
            });
        }
        if (searchResults) {
            searchResults.addEventListener('click', event => {
                const btn = event.target.closest('.three-search-item');
                if (!btn) return;
                if (btn.dataset.kind === 'live' && btn.dataset.callsign) {
                    const cs = btn.dataset.callsign;
                    clearRecordedFlight();
                    searchResults.hidden = true;
                    window.setSelectedAircraft(cs, 'sidebar');
                    if (!is3d && window.leafletMap && typeof window.apiPositionToLatLng === 'function') {
                        const liveData = (window.lastAircraftData || {})[cs];
                        if (liveData?.position && Number.isFinite(Number(liveData.position.x)) && Number.isFinite(Number(liveData.position.y))) {
                            const ll = window.apiPositionToLatLng(Number(liveData.position.x), Number(liveData.position.y));
                            window.leafletMap.setView(ll, Math.max(window.leafletMap.getZoom(), 5));
                        }
                    }
                } else if (btn.dataset.kind === 'rec' && btn.dataset.id) {
                    loadRecordedFlight(btn.dataset.id);
                }
            });
        }
        document.addEventListener('click', event => {
            if (flightSearch && searchResults && !searchResults.hidden && !flightSearch.contains(event.target)) {
                searchResults.hidden = true;
            }
        });

        // Hydrate layers panel controls from persisted settings
        if (optAirports) {
            optAirports.checked = Boolean(settings.airports);
            optAirports.addEventListener('change', () => {
                settings.airports = optAirports.checked;
                saveSettings();
                if (airportGroup) airportGroup.visible = settings.airports;
            });
        }
        if (optWaypoints) {
            optWaypoints.checked = Boolean(settings.waypoints);
            optWaypoints.addEventListener('change', () => {
                settings.waypoints = optWaypoints.checked;
                saveSettings();
                if (waypointGroup) waypointGroup.visible = settings.waypoints;
                const toggleWaypoints = document.getElementById('toggle-waypoints');
                if (toggleWaypoints) toggleWaypoints.checked = settings.waypoints;
            });
        }
        if (optLabels) {
            optLabels.checked = Boolean(settings.labels);
            optLabels.addEventListener('change', () => {
                settings.labels = optLabels.checked;
                saveSettings();
            });
        }
        if (optVectors) {
            optVectors.checked = Boolean(settings.vectors);
            optVectors.addEventListener('change', () => {
                settings.vectors = optVectors.checked;
                saveSettings();
            });
        }
        if (optTrails) {
            optTrails.checked = Boolean(settings.trails);
            optTrails.addEventListener('change', () => {
                settings.trails = optTrails.checked;
                saveSettings();
            });
        }
        if (layersBtn) {
            layersBtn.addEventListener('click', () => setLayersPanelOpen(!layersPanelOpen));
        }
        if (layersClose) {
            layersClose.addEventListener('click', () => setLayersPanelOpen(false));
        }
        if (airportJumpSelect) {
            airportJumpSelect.addEventListener('change', () => {
                if (airportJumpSelect.value) {
                    focusAirport(airportJumpSelect.value);
                    airportJumpSelect.value = '';
                }
            });
        }
        if (compassBtn) {
            compassBtn.addEventListener('click', () => {
                yaw = 0;
                updateCamera();
            });
        }

        // Keyboard shortcuts (search works in both 2D & 3D)
        window.addEventListener('keydown', event => {
            const tag = (event.target && event.target.tagName) ? event.target.tagName.toLowerCase() : '';
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || event.target?.isContentEditable) return;
            const k = event.key.toLowerCase();
            if (k === '/' && searchInput) {
                event.preventDefault();
                searchInput.focus();
                renderSearchResults();
                fetchRecordedTrails(false);
                return;
            }
            if (k === 'escape' && searchResults && !searchResults.hidden) {
                searchResults.hidden = true;
                return;
            }
            if (!is3d) return;
            if (k === 'escape') {
                if (layersPanelOpen) {
                    setLayersPanelOpen(false);
                } else if (activeCallsign) {
                    window.setSelectedAircraft(null, '3d');
                }
                return;
            }
            if (k === 'l') {
                setLayersPanelOpen(!layersPanelOpen);
                return;
            }
            if (k === 'r') {
                resetCameraToWorld();
                return;
            }
            const modeKeys = { '1': 'orbit', '2': 'chase', '3': 'cockpit', '4': 'top', '5': 'free' };
            if (modeKeys[k]) {
                setCameraMode(modeKeys[k]);
                updateCamera();
                return;
            }
            pressedKeys.add(k);
        });
        window.addEventListener('keyup', event => {
            pressedKeys.delete(event.key.toLowerCase());
        });
        window.addEventListener('blur', () => pressedKeys.clear());

        if (cameraModesBar) {
            cameraModesBar.addEventListener('click', event => {
                const btn = event.target.closest('.three-cam-btn');
                if (!btn || btn.disabled) return;
                setCameraMode(btn.dataset.camMode);
                if (flightSidebar && !flightSidebar.classList.contains('hidden')) {
                    setSidebarTucked(true);
                }
                updateAircraft();
                updateCamera();
                scheduleTileLodUpdate(true);
            });
        }

        if (sidebarNotch) {
            sidebarNotch.addEventListener('click', () => {
                setSidebarTucked(!isSidebarTucked);
            });
        }

        if (homeBtn) {
            homeBtn.addEventListener('click', resetCameraToWorld);
        }

        if (fovSlider) {
            fovSlider.addEventListener('input', () => {
                const nextFov = Number(fovSlider.value) || DEFAULT_CAMERA.fov;
                camera.fov = nextFov;
                camera.updateProjectionMatrix();
                if (fovValue) fovValue.textContent = `${nextFov}°`;
                scheduleTileLodUpdate(false);
            });
        }

        let pointerDownPos = null;
        let suppressNextClick = false;

        renderer.domElement.addEventListener('pointerdown', event => {
            event.preventDefault();
            panning = event.button === 2;
            dragging = event.button === 0;
            pointerMoved = false;
            suppressNextClick = false;
            pointerDownPos = {
                x: event.clientX,
                y: event.clientY
            };
            previousPointer = {
                x: event.clientX,
                y: event.clientY
            };
            renderer.domElement.setPointerCapture(event.pointerId);
        });

        renderer.domElement.addEventListener('pointermove', event => {
            updateCursorCoordinates(event);
            if (!dragging && !panning && is3d && tooltipEl) {
                const bounds = renderer.domElement.getBoundingClientRect();
                const pointer = new THREE.Vector2(
                    ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
                    -((event.clientY - bounds.top) / bounds.height) * 2 + 1
                );
                const raycaster = new THREE.Raycaster();
                raycaster.setFromCamera(pointer, camera);
                const visibleHoverMeshes = Array.from(aircraftMeshes.values()).filter(m => m && m.visible);
                const acHits = raycaster.intersectObjects(visibleHoverMeshes, true)
                    .filter(hit => hit.object && hit.object.visible && hit.object.material?.visible !== false);
                let acTarget = acHits[0]?.object;
                while (acTarget && !acTarget.userData?.callsign) acTarget = acTarget.parent;
                if (acTarget?.userData?.callsign) {
                    const cs = acTarget.userData.callsign;
                    const data = (window.lastAircraftData || {})[cs] || {};
                    const alt = Math.round(Number(data.altitude) || 0);
                    const spd = Math.round(Number(data.groundSpeed ?? data.groundspeed ?? data.speed) || 0);
                    const hdg = String(Math.round(Number(data.heading) || 0)).padStart(3, '0');
                    tooltipEl.innerHTML = `<strong>${cs}</strong><br><span class="three-tip-sub">${alt}ft · ${spd}kt · ${hdg}°</span>`;
                    tooltipEl.style.left = `${event.clientX + 14}px`;
                    tooltipEl.style.top = `${event.clientY + 14}px`;
                    tooltipEl.hidden = false;
                    renderer.domElement.style.cursor = 'pointer';
                } else {
                    const apHits = settings.airports && airportMarkers.length
                        ? raycaster.intersectObjects(airportMarkers, true)
                        : [];
                    let apTarget = apHits[0]?.object;
                    while (apTarget && apTarget.userData?.type !== 'airport') apTarget = apTarget.parent;
                    if (apTarget?.userData?.code) {
                        tooltipEl.innerHTML = `<strong>${apTarget.userData.code}</strong><br><span class="three-tip-sub">${apTarget.userData.name}</span>`;
                        tooltipEl.style.left = `${event.clientX + 14}px`;
                        tooltipEl.style.top = `${event.clientY + 14}px`;
                        tooltipEl.hidden = false;
                        renderer.domElement.style.cursor = 'pointer';
                    } else {
                        tooltipEl.hidden = true;
                        renderer.domElement.style.cursor = 'grab';
                    }
                }
            }
            if ((!dragging && !panning) || !previousPointer) return;
            if (tooltipEl) tooltipEl.hidden = true;
            if (pointerDownPos && Math.hypot(event.clientX - pointerDownPos.x, event.clientY - pointerDownPos.y) > 6) {
                pointerMoved = true;
            }
            if (panning && (cameraMode === 'free' || cameraMode === 'top')) {
                const panScale = distance / 700;
                const pointerX = (event.clientX - previousPointer.x) * panScale;
                const pointerY = (event.clientY - previousPointer.y) * panScale;
                const rightX = Math.cos(yaw);
                const rightZ = -Math.sin(yaw);
                const forwardX = -Math.sin(yaw);
                const forwardZ = -Math.cos(yaw);
                const dx = rightX * pointerX - forwardX * pointerY;
                const dz = rightZ * pointerX - forwardZ * pointerY;
                if (cameraMode === 'top' && getTrackedMesh()) {
                    topPanX -= dx;
                    topPanZ -= dz;
                } else {
                    targetX -= dx;
                    targetZ -= dz;
                }
                updateCamera();
                scheduleTileLodUpdate(false);
                previousPointer = {
                    x: event.clientX,
                    y: event.clientY
                };
                return;
            }
            if (dragging && cameraMode === 'cockpit') {
                cockpitYaw = Math.max(-2.1, Math.min(2.1, cockpitYaw - (event.clientX - previousPointer.x) * 0.006));
                cockpitPitch = Math.max(-1.1, Math.min(1.1, cockpitPitch - (event.clientY - previousPointer.y) * 0.005));
                previousPointer = {
                    x: event.clientX,
                    y: event.clientY
                };
                updateCamera();
                return;
            }
            if (dragging && cameraMode !== 'chase') {
                yaw -= (event.clientX - previousPointer.x) * 0.008;
                pitch = Math.max(0.2, Math.min(1.45, pitch - (event.clientY - previousPointer.y) * 0.006));
                previousPointer = {
                    x: event.clientX,
                    y: event.clientY
                };
                updateCamera();
            }
        });

        renderer.domElement.addEventListener('pointerup', event => {
            if (renderer.domElement.hasPointerCapture(event.pointerId)) {
                renderer.domElement.releasePointerCapture(event.pointerId);
            }
            if (event.button === 0) {
                if (pointerMoved) {
                    suppressNextClick = true;
                } else {
                    syncSidebarHooks();
                    const bounds = renderer.domElement.getBoundingClientRect();
                    const pointer = new THREE.Vector2(
                        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
                        -((event.clientY - bounds.top) / bounds.height) * 2 + 1
                    );
                    const raycaster = new THREE.Raycaster();
                    raycaster.setFromCamera(pointer, camera);
                    const visibleAircraftMeshes = Array.from(aircraftMeshes.values()).filter(m => m && m.visible);
                    const intersections = raycaster.intersectObjects(visibleAircraftMeshes, true)
                        .filter(hit => hit.object && hit.object.visible && hit.object.material?.visible !== false);

                    let target = intersections[0]?.object;
                    while (target && !target.userData?.callsign) {
                        target = target.parent;
                    }
                    const callsign = target?.userData?.callsign;

                    if (callsign) {
                        suppressNextClick = true;
                        window.setSelectedAircraft(callsign, '3d');
                    } else {
                        const apHits = settings.airports && airportMarkers.length
                            ? raycaster.intersectObjects(airportMarkers, true)
                            : [];
                        let apTarget = apHits[0]?.object;
                        while (apTarget && apTarget.userData?.type !== 'airport') apTarget = apTarget.parent;
                        if (apTarget?.userData?.code) {
                            suppressNextClick = true;
                            focusAirport(apTarget.userData.code);
                        } else if (cameraMode === 'chase' || cameraMode === 'cockpit') {
                            suppressNextClick = true;
                        } else {
                            suppressNextClick = false;
                            window.setSelectedAircraft(null, '3d');
                        }
                    }
                }
            }
            dragging = false;
            panning = false;
            pointerMoved = false;
            previousPointer = null;
            pointerDownPos = null;
        });

        renderer.domElement.addEventListener('click', event => {
            if (suppressNextClick) {
                event.stopPropagation();
                suppressNextClick = false;
            }
        }, true);

        renderer.domElement.addEventListener('contextmenu', event => event.preventDefault());
        renderer.domElement.addEventListener('wheel', event => {
            event.preventDefault();
            if (cameraMode === 'cockpit') return;
            const rawDelta = event.deltaMode === 1 ? event.deltaY * 24 : event.deltaY;
            const clampedDelta = THREE.MathUtils.clamp(rawDelta, -120, 120);
            const zoomFactor = 1 + clampedDelta * 0.001;
            const minDistance = cameraMode === 'free' ? 4 : 2;
            targetDistance = THREE.MathUtils.clamp(targetDistance * zoomFactor, minDistance, 1700);
            scheduleTileLodUpdate(false);
        }, {
            passive: false
        });

        renderer.domElement.style.touchAction = 'none';
        let pinchStartDist = null;
        let pinchStartTargetDist = null;
        let prevTwoFingerMid = null;
        renderer.domElement.addEventListener('touchstart', event => {
            if (event.touches.length === 2) {
                const t0 = event.touches[0];
                const t1 = event.touches[1];
                pinchStartDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
                pinchStartTargetDist = targetDistance;
                prevTwoFingerMid = {
                    x: (t0.clientX + t1.clientX) * 0.5,
                    y: (t0.clientY + t1.clientY) * 0.5
                };
                dragging = false;
                panning = false;
                pointerMoved = true;
            }
        }, { passive: true });
        renderer.domElement.addEventListener('touchmove', event => {
            if (event.touches.length !== 2) return;
            event.preventDefault();
            const t0 = event.touches[0];
            const t1 = event.touches[1];
            const curDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
            if (pinchStartDist && pinchStartDist > 0 && cameraMode !== 'cockpit') {
                const ratio = pinchStartDist / Math.max(curDist, 10);
                const minDistance = cameraMode === 'free' ? 4 : 2;
                targetDistance = THREE.MathUtils.clamp(pinchStartTargetDist * ratio, minDistance, 1700);
                scheduleTileLodUpdate(false);
            }
            const mid = {
                x: (t0.clientX + t1.clientX) * 0.5,
                y: (t0.clientY + t1.clientY) * 0.5
            };
            if (prevTwoFingerMid && (cameraMode === 'free' || cameraMode === 'top')) {
                const panScale = distance / 700;
                const pointerX = (mid.x - prevTwoFingerMid.x) * panScale;
                const pointerY = (mid.y - prevTwoFingerMid.y) * panScale;
                const rightX = Math.cos(yaw);
                const rightZ = -Math.sin(yaw);
                const forwardX = -Math.sin(yaw);
                const forwardZ = -Math.cos(yaw);
                const dx = rightX * pointerX - forwardX * pointerY;
                const dz = rightZ * pointerX - forwardZ * pointerY;
                if (cameraMode === 'top' && getTrackedMesh()) {
                    topPanX -= dx;
                    topPanZ -= dz;
                } else {
                    targetX -= dx;
                    targetZ -= dz;
                }
                updateCamera();
                scheduleTileLodUpdate(false);
            }
            prevTwoFingerMid = mid;
        }, { passive: false });
        renderer.domElement.addEventListener('touchend', event => {
            if (event.touches.length < 2) {
                pinchStartDist = null;
                pinchStartTargetDist = null;
                prevTwoFingerMid = null;
            }
        }, { passive: true });

        lastFrameTime = performance.now();
        const animate = () => {
            requestAnimationFrame(animate);
            const now = performance.now();
            const dt = Math.min((now - lastFrameTime) / 1000, 0.1);
            lastFrameTime = now;

            if (replayState) {
                if (replayState.playing) {
                    replayState.currentTs += dt * 1000 * replayState.speed;
                    if (replayState.currentTs >= replayState.endTs) {
                        replayState.currentTs = replayState.endTs;
                        replayState.playing = false;
                    }
                }
                updateReplayVisuals();
            }

            if (!is3d) return;

            // Realtime predictor config: pick up any console change to
            // THREE_PREDICTOR_CONFIG (step/horizon/enabled) this frame and
            // rebuild every forecast at the new interval right away.
            if (predictorExports) {
                const wantStep = Number(THREE_PREDICTOR_CONFIG.stepSeconds);
                const wantHorizon = Number(THREE_PREDICTOR_CONFIG.horizonSeconds);
                if (wantStep !== predictorAppliedStep || wantHorizon !== predictorAppliedHorizon) {
                    predictorApplyConfig(true);
                    predictorRefreshAll();
                }
            }

            if (!waypointsBuilt) renderWaypoints3D();
            if (!airportsBuilt) renderAirports3D();

            // Smooth keyboard pan & rotate
            if (pressedKeys.size > 0) {
                const panSpeed = Math.max(25, distance * 0.65) * dt;
                const rotSpeed = 1.4 * dt;
                if (pressedKeys.has('q')) yaw += rotSpeed;
                if (pressedKeys.has('e')) yaw -= rotSpeed;
                if (cameraMode === 'free' || cameraMode === 'top') {
                    const fx = -Math.sin(yaw);
                    const fz = -Math.cos(yaw);
                    const rx = Math.cos(yaw);
                    const rz = -Math.sin(yaw);
                    if (pressedKeys.has('w') || pressedKeys.has('arrowup')) {
                        targetX += fx * panSpeed;
                        targetZ += fz * panSpeed;
                    }
                    if (pressedKeys.has('s') || pressedKeys.has('arrowdown')) {
                        targetX -= fx * panSpeed;
                        targetZ -= fz * panSpeed;
                    }
                    if (pressedKeys.has('a') || pressedKeys.has('arrowleft')) {
                        targetX -= rx * panSpeed;
                        targetZ -= rz * panSpeed;
                    }
                    if (pressedKeys.has('d') || pressedKeys.has('arrowright')) {
                        targetX += rx * panSpeed;
                        targetZ += rz * panSpeed;
                    }
                }
            }

            // Pulse airport radar rings gently
            if (settings.airports && airportRings.length) {
                const pulse = 1 + Math.sin(now * 0.0028) * 0.14;
                for (let i = 0; i < airportRings.length; i++) {
                    airportRings[i].scale.set(pulse, pulse, 1);
                }
            }

            processReadyTileAttachments();
            updateAircraft(dt);
            updateCamera();
            if (trailCallsign && now >= nextTrailRefresh && typeof window.fetchAircraftPathPoints === 'function') {
                showAircraftTrail(trailCallsign);
            }
            renderer.render(scene, camera);
        };
        animate();
    }

    function setMode(next3d) {
        syncSidebarHooks();
        const currentCallsign = replayState ? null : (getSelectedCallsign() || trailCallsign || null);
        activeCallsign = currentCallsign;
        is3d = next3d;
        (map2d && map2d.classList.toggle('map-2d-hidden', true));
        container.hidden = !is3d;
        if (coordinatesDisplay) coordinatesDisplay.hidden = !(is3d && SHOW_COORDINATES);
        if (cameraModesBar) cameraModesBar.hidden = !is3d;
        if (rightPill) rightPill.hidden = !is3d;
        if (compassBtn) compassBtn.hidden = !is3d;
        if (hudBar) hudBar.hidden = !(is3d && SHOW_COORDINATES);
        if (!is3d) {
            setLayersPanelOpen(false);
            if (searchResults) searchResults.hidden = true;
            if (tooltipEl) tooltipEl.hidden = true;
            pressedKeys.clear();
        }
        button2d && button2d.classList.toggle('active', !is3d);
        button3d && button3d.classList.toggle('active', is3d);
        button2d && button2d.setAttribute('aria-pressed', String(!is3d));
        button3d && button3d.setAttribute('aria-pressed', String(is3d));

        setCameraMode(cameraMode);
        syncNotchAndCenter();

        if (is3d) {
            renderWaypoints3D();
            renderAirports3D();
            resize();
            updateAircraft();
            lastTileLodKey = '';
            scheduleTileLodUpdate(true);
            if (currentCallsign) {
                if (trailCallsign && trailCallsign !== currentCallsign) {
                    clearAircraftTrail();
                }
                showAircraftTrail(currentCallsign);
                focus3DCameraOnAircraft(currentCallsign, true);
                if (typeof window.openAircraftSidebar === 'function') {
                    window.openAircraftSidebar(currentCallsign);
                }
            } else if (!replayState) {
                clearAircraftTrail();
                setCameraMode('free');
            }
        } else {
            clearAircraftTrail();
            if (currentCallsign) {
                if (typeof window.openAircraftSidebar === 'function') {
                    window.openAircraftSidebar(currentCallsign);
                }
                if (typeof window.sync2DSelectedAircraft === 'function') {
                    window.sync2DSelectedAircraft(currentCallsign, { pan: true });
                }
            } else if (!replayState && typeof window.sync2DSelectedAircraft === 'function') {
                window.sync2DSelectedAircraft(null);
            }
            window.dispatchEvent(new CustomEvent('aircraftselectionchange', {
                detail: {
                    callsign: currentCallsign,
                    source: 'mode-switch'
                }
            }));
        }
    }

    button2d && button2d.addEventListener('click', event => {
        event.stopPropagation();
        setMode(false);
    });

    button3d && button3d.addEventListener('click', event => {
        event.stopPropagation();
        setMode(true);
    });

    window.is3DMapActive = () => Boolean(is3d);
    window.loadRecordedFlight = loadRecordedFlight;
    window.setThreeMapMode = setMode;

    init();

    // Handle deep-link query params: ?mode=3d, ?replay=<trailId|uuid>, ?flight=<sessionId|uuid|callsign>
    (function handleDeepLinks() {
        const params = new URLSearchParams(window.location.search);
        const wantMode = (params.get('mode') || '').trim().toLowerCase();
        const replayParam = (params.get('replay') || '').trim();
        const flightParam = (params.get('flight') || '').trim();

        if (wantMode === '3d') {
            setMode(true);
        }

        if (replayParam) {
            setTimeout(() => {
                loadRecordedFlight(replayParam);
            }, 350);
            return;
        }

        if (flightParam) {
            const needle = flightParam.toLowerCase();
            let attempts = 0;
            const maxAttempts = 20; // ~8s waiting for live aircraft WebSocket snapshot
            const trySelectLive = () => {
                attempts += 1;
                const data = window.lastAircraftData;
                if (data && typeof data === 'object') {
                    for (const [cs, ac] of Object.entries(data)) {
                        if (!ac) continue;
                        const matchSession = ac.sessionId && String(ac.sessionId).toLowerCase() === needle;
                        const matchUuid = ac.id && String(ac.id).toLowerCase() === needle;
                        const matchCallsign = cs.toLowerCase() === needle;
                        if (matchSession || matchUuid || matchCallsign) {
                            if (typeof window.setSelectedAircraft === 'function') {
                                window.setSelectedAircraft(cs, 'deep-link');
                            }
                            if (is3d) {
                                showAircraftTrail(cs);
                                focus3DCameraOnAircraft(cs, true);
                            } else if (typeof window.sync2DSelectedAircraft === 'function') {
                                window.sync2DSelectedAircraft(cs, { pan: true });
                            }
                            if (typeof window.openAircraftSidebar === 'function') {
                                window.openAircraftSidebar(cs);
                            }
                            return;
                        }
                    }
                }
                if (attempts < maxAttempts) {
                    setTimeout(trySelectLive, 400);
                } else {
                    // Flight is no longer live — fall back to opening its recorded replay
                    loadRecordedFlight(flightParam);
                }
            };
            setTimeout(trySelectLive, 350);
        }
    })();
})();