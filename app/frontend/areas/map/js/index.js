const mapMinZoom = 0;
const mapMaxZoom = 8;

const imageWidth = 14453 * 8;
const imageHeight = 13800 * 8;

const scaleFactor = 1;
const mapMinLng = 0;
const mapMaxLng = imageWidth * scaleFactor;
const mapMinLat = imageHeight * (1 - scaleFactor); // Keeps top edge anchored at imageHeight
const mapMaxLat = imageHeight;

const imageBounds = [[mapMinLat, mapMinLng], [mapMaxLat, mapMaxLng]];

const mapMaxResolution = 1.0;
const mapMinResolution = Math.pow(2, mapMaxZoom); // 256

const crs = L.CRS.Simple;
crs.transformation = new L.Transformation(
  131072 / (mapMaxLng - mapMinLng),
  -mapMinLng * (131072 / (mapMaxLng - mapMinLng)),
  -131072 / (mapMaxLat - mapMinLat),
  mapMaxLat * (131072 / (mapMaxLat - mapMinLat))
);
crs.scale = function (zoom) {
  return Math.pow(2, zoom) / mapMinResolution;
};
crs.zoom = function (scale) {
  return Math.log(scale * mapMinResolution) / Math.LN2;
};

window.map2DFollowLocked = true;

function update2DFollowButtonUI() {
  const btn = document.getElementById('map-2d-follow-btn');
  if (!btn) return;
  const locked = Boolean(window.map2DFollowLocked);
  btn.classList.toggle('active', locked);
  btn.setAttribute('aria-pressed', String(locked));
  const label = btn.querySelector('span');
  if (label) label.textContent = locked ? 'Follow' : 'Free';
  btn.title = locked
    ? '2D camera locked to selected aircraft — click to roam freely'
    : '2D camera free roam — click to lock onto selected aircraft';
}

function getCurrent2DSelectedCallsign() {
  if (window.selectedAircraftCallsign) return window.selectedAircraftCallsign;
  if (window.followingAircraft) return window.followingAircraft;
  const fsCallsign = document.getElementById('fs-callsign');
  const txt = fsCallsign ? fsCallsign.textContent.trim() : '';
  if (txt && txt !== '----' && txt !== 'N/A' && txt !== '--') return txt;
  return null;
}

function startFollowingAircraft(callsign) {
  if (!window.map2DFollowLocked) return;
  window.followingAircraft = callsign;
  try {
    const acData = window.lastAircraftData && window.lastAircraftData[callsign];
    const flightSidebar = document.getElementById('flight-sidebar');
    if (acData && acData.position && flightSidebar && !flightSidebar.classList.contains('hidden')) {
      const [lat, lng] = apiPositionToLatLng(acData.position.x, acData.position.y);
      map.setView([lat, lng], map.getZoom(), { animate: true });
    }
  } catch (e) { console.warn('immediate follow center failed', e); }
}

function stopFollowingAircraft() {
  window.followingAircraft = null;
}

(function init2DFollowToggle() {
  const bind = () => {
    const btn = document.getElementById('map-2d-follow-btn');
    if (!btn || btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    update2DFollowButtonUI();
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.map2DFollowLocked = !window.map2DFollowLocked;
      update2DFollowButtonUI();
      if (window.map2DFollowLocked) {
        const cs = getCurrent2DSelectedCallsign();
        if (cs) {
          startFollowingAircraft(cs);
        }
      } else {
        stopFollowingAircraft();
      }
    });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();

window.copy24PilotShareLink = async function (url, btn) {
  let copied = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(url);
      copied = true;
    }
  } catch (e) { }
  if (!copied) {
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.pointerEvents = 'none';
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (e) { }
  }
  if (btn) {
    const label = btn.querySelector('span');
    const origText = label ? label.textContent : '';
    btn.classList.add('copied');
    if (label) label.textContent = copied ? 'Copied!' : 'Copy failed';
    clearTimeout(btn._shareTimer);
    btn._shareTimer = setTimeout(() => {
      btn.classList.remove('copied');
      if (label) label.textContent = origText || 'Share';
    }, 1800);
  }
  return copied;
};

(function initFlightSidebarShareButton() {
  const bind = () => {
    const btn = document.getElementById('fs-share-btn');
    if (!btn || btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const cs = getCurrent2DSelectedCallsign();
      if (!cs) return;
      const ac = window.lastAircraftData && window.lastAircraftData[cs];
      const shareId = (ac && (ac.sessionId || ac.id)) || cs;
      const in3d = typeof window.is3DMapActive === 'function' && window.is3DMapActive();
      const url = `${window.location.origin}/24Pilot?flight=${encodeURIComponent(shareId)}${in3d ? '&mode=3d' : ''}`;
      window.copy24PilotShareLink(url, btn);
    });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();

// 1. Web Worker with explicit job ID tracking (prevents tile mix-ups during fast zoom)
const tileWorkerBlob = new Blob([`
  self.onmessage = function(e) {
    const { id, buffer, w, h, outR, outG, outB, targets, maxDistSq, denoise, thresh } = e.data;
    const data = new Uint8ClampedArray(buffer);

    if (denoise) {
      const src = new Uint8ClampedArray(data);
      const rowStride = w * 4;
      for (let y = 1; y < h - 1; y++) {
        const rowOffset = y * rowStride;
        for (let x = 1; x < w - 1; x++) {
          const i = rowOffset + x * 4;
          const cR = src[i], cG = src[i + 1], cB = src[i + 2];
          let sumR = cR, sumG = cG, sumB = cB, count = 1;

          for (let dy = -1; dy <= 1; dy++) {
            const nRow = (y + dy) * rowStride;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const ni = nRow + (x + dx) * 4;
              const nR = src[ni], nG = src[ni + 1], nB = src[ni + 2];
              if (
                Math.abs(nR - cR) <= thresh &&
                Math.abs(nG - cG) <= thresh &&
                Math.abs(nB - cB) <= thresh
              ) {
                sumR += nR; sumG += nG; sumB += nB; count++;
              }
            }
          }
          data[i] = (sumR / count) | 0;
          data[i + 1] = (sumG / count) | 0;
          data[i + 2] = (sumB / count) | 0;
        }
      }
    }

    const numTargets = targets.length;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      for (let t = 0; t < numTargets; t++) {
        const target = targets[t];
        const rmean = (r + target.r) * 0.5;
        const dr = r - target.r, dg = g - target.g, db = b - target.b;
        const distSq =
          (((512 + rmean) * dr * dr) >> 8) +
          4 * dg * dg +
          (((767 - rmean) * db * db) >> 8);
        if (distSq <= maxDistSq) {
          data[i] = outR; data[i + 1] = outG; data[i + 2] = outB;
          break;
        }
      }
    }

    self.postMessage({ id, buffer: data.buffer }, [data.buffer]);
  };
`], { type: 'application/javascript' });

const tileWorker = new Worker(URL.createObjectURL(tileWorkerBlob));
let tileJobId = 0;
const pendingTileJobs = new Map();

tileWorker.onmessage = function (e) {
  const { id, buffer } = e.data;
  const resolve = pendingTileJobs.get(id);
  if (resolve) {
    pendingTileJobs.delete(id);
    resolve(buffer);
  }
};

// 2. Disable fadeAnimation on map so Leaflet never flashes transparent canvases during zoom
const map = L.map('map', {
  crs: crs,
  minZoom: mapMinZoom,
  maxZoom: mapMaxZoom,
  zoomSnap: 0.25,
  fadeAnimation: false,
  zoomAnimation: true,
  attributionControl: false,
  zoomControl: false
});

// 3. CleanOcean TileLayer with instant ocean fill + cancellation on unload
L.TileLayer.CleanOcean = L.TileLayer.extend({
  options: {
    outputHex: '#3b5a7e',
    matchHexes: ['#3b5a7e', '#3b5c7f'],
    tolerance: 22,
    denoise: true,
    denoiseThreshold: 28
  },

  initialize: function (url, options) {
    L.TileLayer.prototype.initialize.call(this, url, options);
    const out = this.options.outputHex.replace('#', '');
    this._outR = parseInt(out.substring(0, 2), 16);
    this._outG = parseInt(out.substring(2, 4), 16);
    this._outB = parseInt(out.substring(4, 6), 16);

    this._targets = this.options.matchHexes.map((h) => {
      const clean = h.replace('#', '');
      return {
        r: parseInt(clean.substring(0, 2), 16),
        g: parseInt(clean.substring(2, 4), 16),
        b: parseInt(clean.substring(4, 6), 16)
      };
    });
    this._maxDistSq = this.options.tolerance * this.options.tolerance * 9;
  },

  createTile: function (coords, done) {
    const size = this.getTileSize();
    const w = size.x, h = size.y;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    let cancelled = false;

    // Cancel network/worker work if user zooms past this level before it finishes
    canvas._cancelTile = () => {
      cancelled = true;
      img.src = '';
    };

    img.onload = () => {
      if (cancelled) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const id = ++tileJobId;

      pendingTileJobs.set(id, (processedBuffer) => {
        if (cancelled) return;
        ctx.putImageData(new ImageData(new Uint8ClampedArray(processedBuffer), w, h), 0, 0);
        done(null, canvas);
      });

      tileWorker.postMessage({
        id,
        buffer: imgData.data.buffer,
        w, h,
        outR: this._outR,
        outG: this._outG,
        outB: this._outB,
        targets: this._targets,
        maxDistSq: this._maxDistSq,
        denoise: this.options.denoise,
        thresh: this.options.denoiseThreshold
      }, [imgData.data.buffer]);
    };

    img.onerror = (err) => {
      if (!cancelled) done(err, canvas);
    };

    img.src = this.getTileUrl(coords);
    return canvas;
  },

  _removeTile: function (key) {
    const tile = this._tiles[key];
    if (tile && tile.el && tile.el._cancelTile) {
      tile.el._cancelTile();
    }
    L.TileLayer.prototype._removeTile.call(this, key);
  }
});


const tileLayer = new L.TileLayer.CleanOcean('https://prod.24flight.org/ptfs/super/{z}/{y}/{x}.webp', {
  minZoom: mapMinZoom,
  maxZoom: mapMaxZoom,
  maxNativeZoom: 8,
  tileSize: 512,
  bounds: imageBounds,
  noWrap: true,
  tms: false,
  keepBuffer: 4,
  updateWhenZooming: false,
  updateWhenIdle: false,
  outputHex: '#3b5a7e',
  matchHexes: ['#3b5a7e', '#3b5c7f'],
  tolerance: 22,
  denoise: true,
  denoiseThreshold: 28
}).addTo(map);

/*
map.fitBounds([
  crs.unproject(L.point(mapExtent[2], mapExtent[3])),
  crs.unproject(L.point(mapExtent[0], mapExtent[1]))
]);
*/

map.setView(crs.unproject(L.point(imageWidth / 2, imageHeight / 2)), 2);

map.on('popupopen', function (e) {
  console.log('Popup opened, className:', e.popup.options.className);
  e.popup.options.autoClose = false;
  if (e.popup.options.className === 'airport-status-popup') {
    console.log('Adding hover listeners to airport popup');
    const popupEl = e.popup.getElement();
    const activeBadges = popupEl.querySelectorAll('.ap-badge:not(.inactive)');
    const icaoText = popupEl.querySelector('.ap-icao-text');
    const hoverBox = popupEl.querySelector('.airport-hover-box');
    console.log('Active badges found:', activeBadges.length, 'ICAO text:', icaoText, 'Hover box:', hoverBox);
    if (!hoverBox) return;
    const showHover = () => {
      console.log('Showing hover box');
      hoverBox.style.display = 'block';
    };
    const hideHover = () => {
      console.log('Hiding hover box');
      hoverBox.style.display = 'none';
    };
    activeBadges.forEach(badge => {
      badge.addEventListener('mouseenter', showHover);
      badge.addEventListener('mouseleave', hideHover);
    });
    if (icaoText) {
      icaoText.addEventListener('mouseenter', showHover);
      icaoText.addEventListener('mouseleave', hideHover);
    }
  }
});

function ensureSidebarVisible(callsign) {
  const sidebar = document.getElementById('flight-sidebar');
  if (!sidebar) {
    console.error('flight-sidebar element not found!');
    return;
  }
  // Desktop: keep the sidebar inside #mapContainer (moved there to avoid
  // stacking context issues on the web page). Appending to <body> here
  // would paint it over the Electron titlebar/status bar.
  try {
    const container = document.getElementById('mapContainer');
    if (container && sidebar.parentElement !== container) container.appendChild(sidebar);
  } catch (e) { console.warn('appendChild failed', e); }
  sidebar.style.position = 'absolute';
  sidebar.style.display = 'block';
  sidebar.style.visibility = 'visible';
  sidebar.style.opacity = '1';
  sidebar.style.zIndex = '99999';
  sidebar.classList.remove('hidden');
  sidebar.setAttribute('aria-hidden', 'false');
  // quick reflow then adjust again
  void sidebar.offsetHeight;
  // Positioning via CSS; no JS calculation needed

  // Set flag to prevent immediate close
  sidebarJustOpened = true;
  setTimeout(() => { sidebarJustOpened = false; }, 300);

}
map.on('click', () => {
  try {
    if (sidebarJustOpened || (typeof mapIsDragging !== 'undefined' && mapIsDragging)) return;
    const sidebar = document.getElementById('flight-sidebar');
    if (!sidebar || sidebar.classList.contains('hidden')) return;

    const prev = selectedAircraftCallsign;
    sidebar.classList.add('hidden');
    sidebar.setAttribute('aria-hidden', 'true');
    selectedAircraftCallsign = null;

    if (window.sidebarUpdateInterval) {
      clearInterval(window.sidebarUpdateInterval);
      window.sidebarUpdateInterval = null;
    }

    try {
      if (prev) {
        const polyline = aircraftTrailLayers.get(prev);
        if (polyline && typeof map !== 'undefined' && map.hasLayer && map.hasLayer(polyline)) {
          map.removeLayer(polyline);
        }
        aircraftTrailVisible.set(prev, false);
      }
    } catch (err) { console.warn('cleanup after map click sidebar close failed', err); }

    try { if (window.followingAircraft) stopFollowingAircraft(); } catch (e) { }
    try { setAircraftHighlight(prev, false); } catch (e) { }
  } catch (err) {
    console.warn('map click sidebar close handler error', err);
  }
});

if (typeof window.parseFLPN !== 'function') {
  window.parseFLPN = function parseFLPNTop(flpnString) {
    if (!flpnString || typeof flpnString !== 'string') return [];
    const segments = flpnString.trim().toUpperCase().split(/\s+/);
    const route = [];

    let departureAirport = null;
    let arrivalAirport = null;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const airport = (window.airportList || airportList || []).find(a => a.name === seg);
      if (airport) {
        if (i === 0 || !departureAirport) departureAirport = airport;
        arrivalAirport = airport;
      }
    }

    for (const segment of segments) {
      const isSidStar = /\d/.test(segment) && /[A-Z]/.test(segment);
      if (isSidStar) {
        const procedure = (window.SIDS_STARS || SIDS_STARS || []).find(p => p.name === segment);
        if (procedure && procedure.waypoints) {
          let chartName = null;
          try {
            const chartsArr = (window.charts || charts || []);
            const foundChart = chartsArr.find(c => c.category === procedure.type && c.airport === procedure.airport && ((c.name || '').toString().toUpperCase().includes(procedure.name.toUpperCase()) || (c.file || '').toString().toUpperCase().includes(procedure.name.toUpperCase())));
            if (foundChart) chartName = foundChart.name || null;
          } catch (e) {
            // ignore
          }

          procedure.waypoints.forEach(wp => {
            if (wp.name && wp.name.startsWith && wp.name.startsWith('RWY')) {
              const airport = procedure.type === 'SID' ? departureAirport : arrivalAirport;
              if (airport) {
                route.push({ name: wp.name, px: airport.x, py: airport.y, altitude: wp.altitude, speed: wp.speed, heading: wp.heading, type: 'runway', chartName });
              }
            } else {
              const fixFromAirport = (window.airportList || airportList || []).find(a => a.name === wp.name);
              const fixFromFixes = (window.Fixes || Fixes || []).find(f => f.name === wp.name);
              const fix = fixFromAirport || fixFromFixes;
              if (fix) {
                route.push({ name: wp.name, px: fix.px || fix.x, py: fix.py || fix.y, altitude: wp.altitude, speed: wp.speed, heading: wp.heading, type: fix.type || 'waypoint', chartName });
              }
            }
          });
        }
      } else {
        let fix = null;
        if (/^[A-Z]{4}$/.test(segment)) {
          fix = (window.airportList || airportList || []).find(a => a.name === segment) || (window.Fixes || Fixes || []).find(f => f.name === segment);
        } else {
          fix = (window.Fixes || Fixes || []).find(f => f.name === segment) || (window.airportList || airportList || []).find(a => a.name === segment);
        }
        if (fix) {
          route.push({ name: fix.name, px: fix.px || fix.x, py: fix.py || fix.y, type: fix.type || 'waypoint' });
        }
      }
    }

    if (departureAirport) {
      const first = route[0];
      if (!first || first.name !== departureAirport.name) {
        route.unshift({ name: departureAirport.name, px: departureAirport.x || departureAirport.px, py: departureAirport.y || departureAirport.py, type: departureAirport.type || 'aprt' });
      }
    }

    if (!arrivalAirport) {
      const last = route.length ? route[route.length - 1] : null;
      if (last && last.px !== undefined && last.py !== undefined) {
        let nearest = null;
        let nearestDist = Infinity;
        (window.airportList || airportList || []).forEach(a => {
          const dx = (a.x || a.px || 0) - last.px;
          const dy = (a.y || a.py || 0) - last.py;
          const d = dx * dx + dy * dy;
          if (d < nearestDist) {
            nearestDist = d;
            nearest = a;
          }
        });
        if (nearest && !route.some(r => r.name === nearest.name)) {
          route.push({ name: nearest.name, px: nearest.x || nearest.px, py: nearest.y || nearest.py, type: nearest.type || 'aprt' });
        }
      }
    }

    return route;
  };
}
const airspaceImageBounds = [[0, 0], [imageHeight, imageWidth]];

let waypointsEnabled = true;
let waypointMarkers = [];
let airportMarkers = [];
let selectedAircraftCallsign = null;
let selectedAirportCode = null;
let mapIsDragging = false;
let iconurl = null;
let iconcss = null;

let aircraftLeadTrail = null;

let airspacePolygons = [];
let airspacePolygonLayers = [];

const sectorDefinitions = new Map(); // id -> { centerline: [LatLng], width, color }
const sectorLayers = new Map(); // id -> L.Polygon

function latLngToLayerPt(latlng) {
  return map.latLngToLayerPoint(L.latLng(latlng[0], latlng[1]));
}

function layerPtToLatLng(pt) {
  const ll = map.layerPointToLatLng(pt);
  return [ll.lat, ll.lng];
}

function offsetPolyline(centerlineLatLngs, offsetPx) {
  if (!centerlineLatLngs || centerlineLatLngs.length < 2) return { left: [], right: [] };
  const leftPts = [];
  const rightPts = [];

  const pts = centerlineLatLngs.map(latlng => latLngToLayerPt(latlng));

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = i === 0 ? pts[i] : pts[i - 1];
    const next = i === pts.length - 1 ? pts[i] : pts[i + 1];

    const v1 = { x: p.x - prev.x, y: p.y - prev.y };
    const v2 = { x: next.x - p.x, y: next.y - p.y };
    const vx = (v1.x + v2.x) / 2 || (next.x - prev.x);
    const vy = (v1.y + v2.y) / 2 || (next.y - prev.y);

    const nx = -vy;
    const ny = vx;
    const len = Math.sqrt(nx * nx + ny * ny) || 1;
    const ux = nx / len;
    const uy = ny / len;

    const left = L.point(p.x + ux * offsetPx, p.y + uy * offsetPx);
    const right = L.point(p.x - ux * offsetPx, p.y - uy * offsetPx);

    leftPts.push(layerPtToLatLng(left));
    rightPts.push(layerPtToLatLng(right));
  }

  return { left: leftPts, right: rightPts.reverse() };
}

function createSectorPolygon(id, centerlineLatLngs, widthPx, color = '#ff0000', skipTouching = false) {
  if (!centerlineLatLngs || centerlineLatLngs.length < 2) return null;

  const existing = sectorDefinitions.get(id) || {};
  const baseWidth = existing.baseWidth || widthPx;
  sectorDefinitions.set(id, { centerline: centerlineLatLngs.slice(), width: widthPx, baseWidth: baseWidth, color });


  const extended = centerlineLatLngs.slice();
  let poly = null;
  if (id && id.toUpperCase().includes('SAINT')) {
    let polyPoints = extended.slice();
    if (polyPoints.length > 2) {
      const first = polyPoints[0];
      const last = polyPoints[polyPoints.length - 1];
      if (first.lat !== last.lat || first.lng !== last.lng) {
        polyPoints.push({ lat: first.lat, lng: first.lng });
      }
    }
    poly = L.polygon(polyPoints, {
      color: color,
      weight: 3.5,
      opacity: 1.0,
      fillColor: color,
      fillOpacity: 0.0,
      pane: 'overlayPane'
    }).addTo(map);
    setTimeout(() => {
      poly.setStyle({
        color: color,
        weight: 3.5,
        opacity: 1.0,
        fillColor: color,
        fillOpacity: 0.0
      });
    }, 0);
    if (poly._path) {
      poly._path.setAttribute('fill-rule', 'evenodd');
    }
  } else if (centerlineLatLngs.length >= 2) {
    function extendToInfinity(from, to, scale = 100000) {
      const ptFrom = map.latLngToContainerPoint(from);
      const ptTo = map.latLngToContainerPoint(to);
      const dx = ptTo.x - ptFrom.x;
      const dy = ptTo.y - ptFrom.y;
      const mag = Math.sqrt(dx * dx + dy * dy);
      if (mag < 1) return from;
      const dirX = dx / mag;
      const dirY = dy / mag;
      return map.containerPointToLatLng(L.point(ptFrom.x + dirX * scale, ptFrom.y + dirY * scale));
    }
    let polyPoints = extended.slice();
    if (polyPoints.length >= 2) {
      const extStart = extendToInfinity(polyPoints[0], polyPoints[1], -100000);
      polyPoints = [extStart, ...polyPoints];
      const n = polyPoints.length;
      const extEnd = extendToInfinity(polyPoints[n - 2], polyPoints[n - 1], 100000);
      polyPoints = [...polyPoints, extEnd];
    }
    poly = L.polygon(polyPoints, {
      color: color,
      weight: 3.5,
      opacity: 1.0,
      fillColor: color,
      fillOpacity: 0.0,
      pane: 'overlayPane'
    }).addTo(map);
    poly.setStyle({
      color: color,
      weight: 3.5,
      opacity: 1.0,
      fillColor: color,
      fillOpacity: 0.0
    });
    if (poly._path) {
      poly._path.setAttribute('fill-rule', 'evenodd');
    }
  } else {
    const half = widthPx / 2;
    const offs = offsetPolyline(extended, half);
    const ring = offs.left.concat(offs.right);
    poly = L.polygon(ring, {
      color: color,
      weight: 0.5,
      opacity: 0.6,
      fillColor: color,
      fillOpacity: 0.25,
      pane: 'overlayPane'
    }).addTo(map);
  }

  if (poly) {
    poly.on('mouseover', () => {
      poly.setStyle({
        fillOpacity: 0.35,
        weight: 3.5,
        color: color,
        opacity: 1.0,
        fillColor: color
      });
      if (typeof onSectorHover === 'function') onSectorHover(id, true);
    });
    poly.on('mouseout', () => {
      poly.setStyle({
        fillOpacity: 0.0,
        weight: 3.5,
        color: color,
        opacity: 1.0,
        fillColor: color
      });
      if (typeof onSectorHover === 'function') onSectorHover(id, false);
    });
    if (sectorLayers.has(id) && sectorLayers.get(id)) {
      try { map.removeLayer(sectorLayers.get(id)); } catch (e) { }
    }
    sectorLayers.set(id, poly);
  }
  if (!skipTouching) updateSectorTouching();

  return poly;
}

function updateSectorTouching() {
  const ids = Array.from(sectorDefinitions.keys());
  const touched = new Set();

  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = sectorDefinitions.get(ids[i]);
      const b = sectorDefinitions.get(ids[j]);
      if (!a || !b) continue;
      const shared = a.centerline.some(pa => b.centerline.some(pb => pa[0] === pb[0] && pa[1] === pb[1]));
      if (shared) {
        touched.add(ids[i]);
        touched.add(ids[j]);
      }
    }
  }

  for (const id of ids) {
    const def = sectorDefinitions.get(id);
    if (!def) continue;
    const originalBase = def.baseWidth || def.width || 0;
    const newWidth = touched.has(id) ? originalBase / 2 : originalBase;
    const layer = sectorLayers.get(id);
    try { if (layer) map.removeLayer(layer); } catch (e) { }
    createSectorPolygon(id, def.centerline, newWidth, def.color, true);
  }
}

window.createSectorPolygon = createSectorPolygon;
window.sectorDefinitions = sectorDefinitions;

let currentMaxZIndex = 2000;

function bringWindowToFront(windowElement) {
  currentMaxZIndex += 1;
  windowElement.style.zIndex = currentMaxZIndex;
}

function saveWindowState(windowName, windowElement) {
  if (!windowElement) return;

  const state = {
    left: parseInt(windowElement.style.left) || 0,
    top: parseInt(windowElement.style.top) || 0,
    width: parseInt(windowElement.style.width) || 400,
    height: parseInt(windowElement.style.height) || 300
  };

  localStorage.setItem(`${windowName}WindowState`, JSON.stringify(state));
}

function loadWindowState(windowName, windowElement, defaultState = {}) {
  if (!windowElement) return defaultState;

  try {
    const saved = localStorage.getItem(`${windowName}WindowState`);
    if (saved) {
      const state = JSON.parse(saved);
      if (state.left >= 0 && state.top >= 0 && state.width > 0 && state.height > 0) {
        return state;
      }
    }
  } catch (e) {
    console.warn(`Failed to load window state for ${windowName}:`, e);
  }

  return defaultState;
}

function applyWindowState(windowElement, state) {
  if (!windowElement || !state) return;

  windowElement.style.left = `${state.left}px`;
  windowElement.style.top = `${state.top}px`;
  windowElement.style.width = `${state.width}px`;
  windowElement.style.height = `${state.height}px`;
}

function ensureMapInvalidate() {
  try {
    if (typeof map !== 'undefined' && map && typeof map.invalidateSize === 'function') {
      setTimeout(() => {
        try { map.invalidateSize(); } catch (e) { /* ignore */ }
      }, 80);
    }
  } catch (e) { }
}

class NotificationManager {
  constructor(containerId = 'notification-container') {
    this.container = document.getElementById(containerId);
    if (!this.container) {
      console.error('Notification container not found.');
    }
  }

  show(message, duration = 5000) {
    if (!this.container) return;

    const notification = document.createElement('div');
    notification.className = 'notification';

    const messageElement = document.createElement('span');
    messageElement.className = 'notification-message';
    messageElement.textContent = message;

    const closeButton = document.createElement('button');
    closeButton.className = 'notification-close';
    closeButton.innerHTML = '&times;';

    const removeNotification = () => {
      notification.style.animation = 'fadeOut 0.3s ease-in forwards';
      notification.addEventListener('animationend', () => {
        notification.remove();
      });
    };

    closeButton.onclick = removeNotification;

    notification.appendChild(messageElement);
    notification.appendChild(closeButton);

    this.container.appendChild(notification);

    const timeoutId = setTimeout(() => {
      if (document.body.contains(notification)) {
        removeNotification();
      }
    }, duration);

    notification.addEventListener('mouseenter', () => clearTimeout(timeoutId));
  }

}

let notifier = new NotificationManager();

let wsRequestId = 0;
const wsPending = new Map();
const wsPendingStarts = new Map();

const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

let ws = window.__24PilotBridgeSocket;
try {
  ws.addEventListener && ws.addEventListener('open', () => {
    try {
      if (!controllersLoggedOnce && controllersData && Object.keys(controllersData || {}).length > 0) {
        try { if (typeof logCurrentControllers === 'function') logCurrentControllers(); } catch (e) { }
        controllersLoggedOnce = true;
      }
    } catch (e) { /* ignore */ }

    try {
      if (typeof fetchControllersSnapshot === 'function') {
        fetchControllersSnapshot();
      }
    } catch (e) { }

    try {
      try {
        if (typeof wsSend === 'function') {
          wsSend('getControllers', {}).catch(() => { });
        } else if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'getControllers' })); } catch (e) { }
        }
      } catch (e) { }
    } catch (e) { }
  });
} catch (e) { }

//this.ws = new WebSocket(`ws://localhost:8081`);

const ptfsBounds = {
  top_left: { x: -49222.1, y: -45890.8 },
  bottom_right: { x: 47132.9, y: 46139.2 }
};

const flightPlans = new Map();

let controllersData = {};
let atisData = [];
let controllersLoggedOnce = false;

window.__AP_STRICT_CONTROLLERS = (typeof window.__AP_STRICT_CONTROLLERS !== 'undefined') ? window.__AP_STRICT_CONTROLLERS : true;

try {
  let __lastControllersHash = '';
  setInterval(() => {
    try {
      const hash = JSON.stringify(controllersData || {});
      if (hash !== __lastControllersHash) {
        __lastControllersHash = hash;
        const count = Array.isArray(controllersData) ? controllersData.length : Object.keys(controllersData || {}).length;
        console.log(`[controllers-monitor] controllersData changed — count=${count} wsState=${(ws && typeof ws.readyState !== 'undefined') ? ws.readyState : 'no-ws'}`);
        try { if (typeof listActiveControllersFormatted === 'function') listActiveControllersFormatted(); } catch (e) { }
      }
    } catch (e) { }
  }, 2000);
} catch (e) { }

async function fetchControllersSnapshot() {
  try {
    const has = controllersData && (Array.isArray(controllersData) ? controllersData.length > 0 : Object.keys(controllersData || {}).length > 0);
    if (has) {
      try { rebuildControllersIndex(); } catch (e) { }
      try { refreshOpenAirportPopups(); } catch (e) { }
      try { window.previousControllersData = controllersData; } catch (e) { }
      return true;
    }

    const CONTROLLERS_SNAPSHOT_RETRY_MS = 2000;
    if (typeof wsSend === 'function') {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const resp = await wsSend('getControllers', {});
          const payload = resp && resp.payload ? (resp.payload.controllers || resp.payload) : null;
          const hasPayload = payload && (Array.isArray(payload) ? payload.length > 0 : Object.keys(payload || {}).length > 0);
          if (hasPayload) {
            controllersData = payload;
            try { rebuildControllersIndex(); } catch (e) { }
            try { refreshOpenAirportPopups(); } catch (e) { }
            try { window.previousControllersData = controllersData; } catch (e) { }
            return true;
          }
        } catch (e) {
          try { console.warn('[fetchControllersSnapshot] wsSend getControllers attempt failed', attempt, e); } catch (ee) { }
        }
        await new Promise(r => setTimeout(r, CONTROLLERS_SNAPSHOT_RETRY_MS));
      }
    }

    try {
      if (window.previousControllersData && (Array.isArray(window.previousControllersData) ? window.previousControllersData.length > 0 : Object.keys(window.previousControllersData || {}).length > 0)) {
        controllersData = window.previousControllersData;
        try { rebuildControllersIndex(); } catch (e) { }
        try { refreshOpenAirportPopups(); } catch (e) { }
        return true;
      }
    } catch (e) { }

    return false;
  } catch (e) {
    try { console.warn('[fetchControllersSnapshot] unexpected error', e); } catch (ee) { }
    return false;
  }
}

window.controllersIndex = window.controllersIndex || {};
function rebuildControllersIndex() {
  window.controllersIndex = window.controllersIndex || {};
  try {
    const list = Array.isArray(controllersData) ? controllersData : Object.values(controllersData || {});
    for (const ctrl of (list || [])) {
      if (!ctrl) continue;
      try {
        const holder = (typeof ctrl.holder !== 'undefined' && ctrl.holder !== null) ? String(ctrl.holder).trim() : '';
        const airportField = String(ctrl.airport || '').toUpperCase();
        const positionField = String(ctrl.position || ctrl.pos || '').toUpperCase();
        if (holder && airportField) {
          if (airportField === codeU) {
            if (positionField === 'CTR' || positionField === 'CENTER' || positionField === 'CC') {
              out.center.push(ctrl);
              continue;
            }
            if (positionField === 'TWR' || /TOWER/.test(positionField)) {
              out.tower.push(ctrl);
              continue;
            }
            if (positionField === 'GND' || /GROUND|GRD/.test(positionField)) {
              out.ground.push(ctrl);
              continue;
            }
          }
        }
      } catch (e) { }
      const facility = String(ctrl.airport || ctrl.facility || ctrl.station || '').toUpperCase();
      const callsign = String(ctrl.callsign || '').toUpperCase();
      const pos = String(ctrl.position || ctrl.pos || '').toUpperCase();
      const onlineSeconds = Number(ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time || 0) || 0; // retained but not used per request
      const hasHolder = (typeof ctrl.holder !== 'undefined' && ctrl.holder !== null && String(ctrl.holder).trim() !== '');
      const allowActive = window.__AP_STRICT_CONTROLLERS ? hasHolder : (hasHolder || Boolean(ctrl.callsign || ctrl.position || ctrl.airport || ctrl.facility));

      const facilityCode = (facility.match(/[A-Z]{3,4}/) || [null])[0];
      const callsignPrefix = (callsign.match(/^([A-Z]{3,4})_/) || [null])[1];

      const posIsCenter = (pos.includes('CTR') || pos.includes('CENTER') || pos === 'CC' || /_CC$/.test(facility) || /_CC$/.test(callsign) || /\bCC\b/.test(pos));

      const addToIndex = (code, type, strictMode = true) => {
        if (!code) return;
        if (!window.controllersIndex[code]) window.controllersIndex[code] = { strict: { center: [], tower: [], ground: [] }, permissive: { center: [], tower: [], ground: [] } };
        const target = strictMode ? window.controllersIndex[code].strict : window.controllersIndex[code].permissive;
        target[type].push(ctrl);
      };

      if (posIsCenter) {
        let centerCode = null;
        if (facility && CENTER_CONTROLS[facility]) centerCode = facility;
        else if (callsign && /^([A-Z]{3,4})_(?:CTR|CC)$/.test(callsign)) {
          const m = callsign.match(/^([A-Z]{3,4})_(?:CTR|CC)$/);
          const fac = m && m[1];
          centerCode = AIRPORT_TO_CENTER[fac] || fac || null;
        } else if (facilityCode) {
          centerCode = AIRPORT_TO_CENTER[facilityCode] || null;
        }

        if (centerCode) {
          addToIndex(centerCode, 'center', allowActive);
          const members = CENTER_CONTROLS[centerCode] || [];
          for (const m of members) addToIndex(m, 'center', allowActive);
        }
      }

      // Tower
      if (/TWR|TOWER|_TWR$/.test(pos) || /_TWR$/.test(callsign) || /_TWR$/.test(facility)) {
        if (facilityCode) addToIndex(facilityCode, 'tower', allowActive);
        if (callsignPrefix) addToIndex(callsignPrefix, 'tower', allowActive);
      }

      // Ground
      if (/GND|GROUND|_GND$/.test(pos) || /_GND$/.test(callsign) || /_GND$/.test(facility)) {
        if (facilityCode) addToIndex(facilityCode, 'ground', allowActive);
        if (callsignPrefix) addToIndex(callsignPrefix, 'ground', allowActive);
      }
    }
  } catch (e) { console.warn('rebuildControllersIndex failed', e); }
}

try {
  setInterval(() => {
    try {
      if (!window.__AP_DEBUG) return;
      const cnt = Array.isArray(controllersData) ? controllersData.length : Object.keys(controllersData || {}).length;
      const sample = Array.isArray(controllersData) ? controllersData.slice(0, 3) : Object.values(controllersData || {}).slice(0, 3);
      console.log(`[AP_DEBUG poll] controllers count=${cnt}`, sample);
    } catch (e) { }
  }, 5000);
} catch (e) { }

const ptfsCenter = {
  x: (ptfsBounds.top_left.x + ptfsBounds.bottom_right.x) / 2,
  y: (ptfsBounds.top_left.y + ptfsBounds.bottom_right.y) / 2
};

const ptfsWidth = ptfsBounds.bottom_right.x - ptfsBounds.top_left.x;
const ptfsHeight = ptfsBounds.bottom_right.y - ptfsBounds.top_left.y;

const scaleX = imageWidth / ptfsWidth;
const scaleY = imageHeight / ptfsHeight;
const scale = Math.min(scaleX, scaleY);

function apiPositionToLatLng(apiX, apiY) {
  const offsetY = 8;
  const adjustedY = apiY - offsetY;
  const dx = apiX - ptfsCenter.x;
  const dy = adjustedY - ptfsCenter.y;
  const mapX = (imageWidth / 2) + dx * scale;
  const mapY = (imageHeight / 2) - dy * scale;
  return [mapY, mapX];
}

function waypointPositionToLatLng(px, py) {
  const scaledPx = px * mapMaxZoom;
  const scaledPy = py * mapMaxZoom;
  return [imageHeight - scaledPy, scaledPx];
}

try {
  const defs = window.SECTOR_DEFS || (typeof SECTOR_DEFS !== 'undefined' ? SECTOR_DEFS : []);
  if (Array.isArray(defs) && defs.length) {
    defs.forEach(def => {
      try {
        const centerlineLatLngs = (def.centerline || []).map(p => waypointPositionToLatLng(p.px, p.py));
        createSectorPolygon(def.id || `sector-${Math.random().toString(36).slice(2, 8)}`, centerlineLatLngs, def.width || 200, def.color || '#00aaff');
      } catch (e) {
        console.warn('Failed to create sector polygon from SECTOR_DEFS entry', def, e);
      }
    });
  }
} catch (e) { }

const aircraftMarkers = new Map();
const aircraftUpdateIntervals = new Map();
const aircraftTrailLayers = new Map();
const aircraftTrailVisible = new Map();

const tileLayerGroup = L.layerGroup().addTo(map);
const loadedTiles = new Set();

document.addEventListener('DOMContentLoaded', function () {
  if (localStorage.getItem('showAirspaces') === 'true') {
    const zoomOutFactor = 1.25;
    const southWestPx = [
      imageBounds[0][0] - (imageHeight * (zoomOutFactor - 1) / 2),
      imageBounds[0][1] - (imageWidth * (zoomOutFactor - 1) / 2)
    ];
    const northEastPx = [
      imageBounds[1][0] + (imageHeight * (zoomOutFactor - 1) / 2),
      imageBounds[1][1] + (imageWidth * (zoomOutFactor - 1) / 2)
    ];

    const southWest = crs.unproject(L.point(southWestPx[1], southWestPx[0]));
    const northEast = crs.unproject(L.point(northEastPx[1], northEastPx[0]));

    const expandedBounds = [southWest, northEast];
    map.createPane('airspaceboundaries');
    map.getPane('airspaceboundaries').style.zIndex = 500;

    L.imageOverlay("../../unified/images/map/boundaries.png", expandedBounds, {
      pane: 'airspaceboundaries',
      opacity: 0.7
    }).addTo(map);
  }
});

map.createPane("fixedPane");
const fixedPane = map.getPane("fixedPane");
fixedPane.style.zIndex = 650;
fixedPane.style.pointerEvents = "none";
fixedPane.style.transform = "none";

function renderChartImages() {
  if (!window.charts || !Array.isArray(window.charts)) return;

  const pane = map.getPane("fixedPane");
  if (pane) {
    pane.innerHTML = '';
  }

  window.charts.forEach(chart => {
    if (chart.visible && chart.px !== undefined && chart.py !== undefined && chart.width && chart.height) {
      const img = L.DomUtil.create("img", "", map.getPane("fixedPane"));
      img.src = chart.file;

      const [lat, lng] = waypointPositionToLatLng(chart.px, chart.py);
      const point = map.latLngToLayerPoint([lat, lng]);

      img.style.position = "absolute";
      img.style.left = point.x + "px";
      img.style.top = point.y + "px";
      img.style.width = chart.width + "px";
      img.style.height = chart.height + "px";
      img.style.pointerEvents = "none";
      img.style.opacity = "0.8";
    }
  });
}

map.on('zoom', renderChartImages);
map.on('move', renderChartImages);

document.addEventListener('DOMContentLoaded', () => {
  function ensureChartProperties(done) {
    const chartsArr = window.charts || charts || [];
    if (!chartsArr.length) { if (done) done(); return; }
    let pending = 0;
    chartsArr.forEach((chart) => {
      if (chart.px === undefined) chart.px = 0;
      if (chart.py === undefined) chart.py = 0;
      if (!chart.width || !chart.height) {
        pending++;
        const img = new Image();
        img.onload = function () {
          if (!chart.width) chart.width = this.naturalWidth || 48;
          if (!chart.height) chart.height = this.naturalHeight || 48;
          pending--; if (pending === 0 && done) done();
        };
        img.onerror = function () { if (!chart.width) chart.width = 48; if (!chart.height) chart.height = 48; pending--; if (pending === 0 && done) done(); };
        img.src = chart.file;
      }
    });
    if (pending === 0 && done) done();
  }

  ensureChartProperties(() => { setTimeout(renderChartImages, 100); });
});

map.on("click", () => {
  try { if (typeof sidebarJustOpened !== 'undefined' && sidebarJustOpened) return; } catch (e) { }
  if (window.navLine) { map.removeLayer(window.navLine); window.navLine = null; }
  const prevSelected = selectedAircraftCallsign;
  if (prevSelected) {
    try { setAircraftHighlight(prevSelected, false); } catch (e) { console.warn('clearing highlight failed', e); }
    if (window.followingAircraft === prevSelected) {
      try { stopFollowingAircraft(); } catch (e) { console.warn('stopFollowing failed', e); }
    }
  }

  document.querySelectorAll('.aircraft-icon.selected').forEach(el => el.classList.remove('selected'));
  document.querySelectorAll('.aircraft-icon img').forEach(img => { img.style.filter = ''; img.style.boxShadow = ''; });
  try { hideFlightSidebar(); } catch (e) { document.getElementById("flight-sidebar")?.classList.add("hidden"); }
  try { document.getElementById("aircraft-sidebar")?.classList.add("hidden"); } catch (e) { }
  try { document.getElementById("users-sidebar")?.classList.add("hidden"); } catch (e) { }
  hideAirportSidebar();
  selectedAircraftCallsign = null;

  if (window.offRouteLine) { map.removeLayer(window.offRouteLine); window.offRouteLine = null; }
  if (aircraftLeadTrail) { map.removeLayer(aircraftLeadTrail); aircraftLeadTrail = null; }

  document.querySelectorAll('.aircraft-icon.selected').forEach(el => el.classList.remove('selected'));
  document.querySelectorAll('.aircraft-item.selected').forEach(el => el.classList.remove('selected'));
  document.querySelectorAll('.user-item.selected').forEach(el => el.classList.remove('selected'));

  if (window.sidebarUpdateInterval) {
    clearInterval(window.sidebarUpdateInterval);
    window.sidebarUpdateInterval = null;
  }

  for (const [callsign, polyline] of aircraftTrailLayers.entries()) {
    if (map.hasLayer(polyline)) {
      map.removeLayer(polyline);
    }
    aircraftTrailVisible.set(callsign, false);
  }
});

function getVerticalSpeedArrow(vs) {
  if (typeof vs !== 'number') return '';
  if (vs > 100) return '▲';
  if (vs < -100) return '▼';
  return '';
}

function formatFlightPlans(planArray) {
  return planArray.reduce((acc, currentPlan) => {
    if (!currentPlan) return acc;
    const keys = new Set();
    if (currentPlan.robloxName) keys.add(String(currentPlan.robloxName));
    if (currentPlan.playerName) keys.add(String(currentPlan.playerName));
    if (currentPlan.callsign) keys.add(String(currentPlan.callsign));
    if (currentPlan.flight) keys.add(String(currentPlan.flight));
    if (currentPlan.flightNumber) keys.add(String(currentPlan.flightNumber));
    if (currentPlan.callsign_raw) keys.add(String(currentPlan.callsign_raw));
    if (currentPlan.departure) keys.add(String(currentPlan.departure));
    if (currentPlan.arrival) keys.add(String(currentPlan.arrival));

    for (const k of keys) {
      if (k) acc[k] = currentPlan;
    }
    return acc;
  }, {});
}

function setAircraftHighlight(callsign, highlight) {
  if (!callsign) return;
  if (aircraftMarkers) {
    for (const [otherCallsign, otherMarker] of aircraftMarkers.entries()) {
      const img = otherMarker.getElement()?.querySelector('img');
      if (!img) continue;
      if (otherCallsign === callsign) {
        img.style.filter = highlight ? 'drop-shadow(0 0 8px #00ffff) brightness(1.5)' : '';
        try {
          if (highlight) startFollowingAircraft(callsign);
          else if (window.followingAircraft === callsign) stopFollowingAircraft();
        } catch (e) { console.warn('follow toggle from highlight failed', e); }
      } else if (highlight) {
        img.style.filter = '';
      }
    }
  }
}

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);

  if (msg.requestId && wsPending.has(msg.requestId)) {
    try {
      const start = wsPendingStarts.get(msg.requestId);
      if (start) {
        const delta = Date.now() - start;
        console.debug('[wsResp] <-', msg.type || 'response', msg.requestId, 'rt_ms=', delta);
      }
    } catch (e) { }
    wsPending.get(msg.requestId)(msg);
    wsPending.delete(msg.requestId);
    try { wsPendingStarts.delete(msg.requestId); } catch (e) { }
    return;
  }

  switch (msg.type) {
    case 'acft':
      if (msg.payload) {
        handleAircraftUpdate(msg.payload);
        try { refreshOpenAirportPopups(); } catch (e) { }
      }
      break;

    case 'eventacft':
      if (msg.payload) {
        // ur supposed to handle the event stuff but eh its event who really cares rn?
      }
      break;

    case 'flightplans':
      if (msg.payload && Array.isArray(msg.payload)) {
        const formattedPlans = formatFlightPlans(msg.payload);
        updateFlightPlans(formattedPlans);
        try { refreshOpenAirportPopups(); } catch (e) { }
      }
      break;

    case 'eventflightplans':
      if (msg.payload && Array.isArray(msg.payload)) {
        const formattedPlans = formatFlightPlans(msg.payload);
      }
      break;

    case 'controllers':
      if (msg.payload) {
        try { window.previousControllersData = controllersData; } catch (e) { }
        try { window.lastControllersMessage = msg; } catch (e) { }

        try {
          const incoming = msg.payload;
          try { console.debug && console.debug('[controllers] incoming payload keys', Object.keys(incoming || {})); } catch (e) { }
          const normalized = (incoming && typeof incoming === 'object' && incoming.controllers) ? incoming.controllers : incoming;
          const isEmptyPayload = !normalized || (Array.isArray(normalized) && normalized.length === 0) || (typeof normalized === 'object' && Object.keys(normalized || {}).length === 0);
          if (isEmptyPayload) {
            console.warn('[controllers] websocket sent empty payload — preserving previous controllersData');
            if (window.previousControllersData && (Array.isArray(window.previousControllersData) ? window.previousControllersData.length > 0 : Object.keys(window.previousControllersData || {}).length > 0)) {
              controllersData = window.previousControllersData;
            } else {
              controllersData = controllersData || {};
            }
            try { rebuildControllersIndex(); } catch (e) { }
            try { refreshOpenAirportPopups(); } catch (e) { }
          } else {
            controllersData = normalized;
            try { window.previousControllersData = controllersData; } catch (e) { }
            try { rebuildControllersIndex(); } catch (e) { }
            try { refreshOpenAirportPopups(); } catch (e) { }
            try { console.log('[controllers] set controllersData — count=' + (Array.isArray(controllersData) ? controllersData.length : Object.keys(controllersData || {}).length)); } catch (e) { }
          }
        } catch (e) {
          console.warn('Failed to set controllersData from websocket payload', e);
          controllersData = controllersData || {};
        }

        try {
          const isEmpty = !msg.payload || (Array.isArray(msg.payload) && msg.payload.length === 0) || (typeof msg.payload === 'object' && Object.keys(msg.payload || {}).length === 0);
          if (isEmpty) {
            console.warn('[controllers] received empty payload from websocket; raw message follows:');
            try { console.log(msg); } catch (e) { console.log(JSON.stringify(msg)); }
          }
        } catch (e) {
          try { console.warn('[fetchControllersSnapshot] prod fetch failed', e); } catch (ee) { }
          try {
            if (window.previousControllersData && Object.keys(window.previousControllersData || {}).length > 0) {
              controllersData = window.previousControllersData;
              try { rebuildControllersIndex(); } catch (ee) { }
              try { refreshOpenAirportPopups(); } catch (ee) { }
              return true;
            }
          } catch (ee) { }

          try {
            const sample = { "controllers": { "0": { "holder": "Agentinhooo", "claimable": false, "airport": "IRCC", "position": "CTR", "queue": ["Icarticoz", "Dansam2010", "Flu7fora", "Cam76857", "Jokerboy7609", "whoisjonahh", "itsjack129129", "SwiftSakeCS1", "hx3sh_o"] }, "1": { "holder": "faketp", "claimable": false, "airport": "IRFD", "position": "TWR", "queue": [] }, "2": { "holder": "xxxbubble_buttxxx", "claimable": false, "airport": "IRFD", "position": "GND", "queue": [] }, "3": { "holder": null, "claimable": true, "airport": "IMLR", "position": "TWR", "queue": [] }, "4": { "holder": null, "claimable": true, "airport": "IGAR", "position": "TWR", "queue": [] }, "5": { "holder": null, "claimable": true, "airport": "IBLT", "position": "TWR", "queue": [] }, "6": { "holder": null, "claimable": true, "airport": "ITRC", "position": "TWR", "queue": [] }, "7": { "holder": null, "claimable": true, "airport": "ICCC", "position": "CTR", "queue": [] }, "8": { "holder": null, "claimable": true, "airport": "ILAR", "position": "TWR", "queue": [] }, "9": { "holder": null, "claimable": true, "airport": "ILAR", "position": "GND", "queue": [] }, "10": { "holder": null, "claimable": true, "airport": "IPAP", "position": "TWR", "queue": [] }, "11": { "holder": "badgeylock", "claimable": false, "airport": "IIAB", "position": "TWR", "queue": [] }, "12": { "holder": null, "claimable": true, "airport": "IHEN", "position": "TWR", "queue": [] }, "13": { "holder": null, "claimable": true, "airport": "IBAR", "position": "TWR", "queue": [] }, "14": { "holder": null, "claimable": true, "airport": "IZCC", "position": "CTR", "queue": [] }, "15": { "holder": null, "claimable": true, "airport": "IZOL", "position": "TWR", "queue": [] }, "16": { "holder": null, "claimable": true, "airport": "IZOL", "position": "GND", "queue": [] }, "17": { "holder": null, "claimable": true, "airport": "IJAF", "position": "TWR", "queue": [] }, "18": { "holder": null, "claimable": true, "airport": "ISCM", "position": "TWR", "queue": [] }, "19": { "holder": "Pilot12345155", "claimable": false, "airport": "IOCC", "position": "CTR", "queue": [] }, "20": { "holder": null, "claimable": true, "airport": "ITKO", "position": "TWR", "queue": [] }, "21": { "holder": "MattMc287", "claimable": false, "airport": "ITKO", "position": "GND", "queue": [] }, "22": { "holder": null, "claimable": true, "airport": "IDCS", "position": "TWR", "queue": [] }, "23": { "holder": null, "claimable": true, "airport": "IBRD", "position": "TWR", "queue": [] }, "24": { "holder": "Ollie_cook3456", "claimable": false, "airport": "IPCC", "position": "CTR", "queue": ["kube_czek"] }, "25": { "holder": "jxtlucas", "claimable": false, "airport": "IPPH", "position": "TWR", "queue": [] }, "26": { "holder": "spookers23", "claimable": false, "airport": "IPPH", "position": "GND", "queue": [] }, "27": { "holder": null, "claimable": true, "airport": "ILKL", "position": "TWR", "queue": [] }, "28": { "holder": "planet5649", "claimable": false, "airport": "IBCC", "position": "CTR", "queue": [] }, "29": { "holder": null, "claimable": true, "airport": "IBTH", "position": "TWR", "queue": [] }, "30": { "holder": null, "claimable": true, "airport": "ISKP", "position": "TWR", "queue": [] }, "31": { "holder": null, "claimable": true, "airport": "IGCC", "position": "CTR", "queue": [] }, "32": { "holder": null, "claimable": true, "airport": "IKFL", "position": "TWR", "queue": [] }, "33": { "holder": "ivm4x", "claimable": false, "airport": "ISCC", "position": "CTR", "queue": [] }, "34": { "holder": null, "claimable": true, "airport": "ISAU", "position": "TWR", "queue": [] } } };
            controllersData = sample.controllers || sample;
            try { rebuildControllersIndex(); } catch (ee) { }
            try { refreshOpenAirportPopups(); } catch (ee) { }
            try { window.previousControllersData = controllersData; } catch (ee) { }
            return true;
          } catch (ee) { }

          return false;
        }
        try { window.__controllersMsgReceived = true; } catch (e) { }

        try {
          const isEmpty = !msg.payload || (Array.isArray(msg.payload) && msg.payload.length === 0) || (typeof msg.payload === 'object' && Object.keys(msg.payload || {}).length === 0);
          if (isEmpty) {
            if (window.previousControllersData && (Array.isArray(window.previousControllersData) ? window.previousControllersData.length > 0 : Object.keys(window.previousControllersData || {}).length > 0)) {
              console.warn('[controllers] fallback: using previous controllers snapshot due to empty incoming payload');
              try { controllersData = window.previousControllersData; } catch (e) { }
              try { rebuildControllersIndex(); } catch (e) { }
            } else {
              try {
                if (typeof fetchControllersSnapshot === 'function') {
                  fetchControllersSnapshot();
                }
              } catch (e) { /* ignore */ }
            }
          }
        } catch (e) { /* ignore */ }

        try { refreshOpenAirportPopups(); } catch (e) { }

        try {
          const list = Array.isArray(msg.payload) ? msg.payload : Object.values(msg.payload || {});
          const centers = new Set();
          const towers = new Set();
          const grounds = new Set();
          for (const ctrl of (list || [])) {
            if (!ctrl) continue;
            const onlineSeconds = Number(ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time || 0) || 0;
            const hasHolder = (typeof ctrl.holder !== 'undefined' && ctrl.holder !== null && String(ctrl.holder).trim() !== '');
            const hasIdent = Boolean(ctrl.callsign || ctrl.position || ctrl.airport || ctrl.facility || ctrl.station || ctrl.user || ctrl.username || ctrl.discord || ctrl.name);
            if (!hasHolder && !hasIdent) continue;

            const facility = String(ctrl.airport || ctrl.facility || ctrl.station || '').toUpperCase();
            const callsign = String(ctrl.callsign || '').toUpperCase();
            const pos = String(ctrl.position || ctrl.pos || '').toUpperCase();
            const facilityCode = (facility.match(/[A-Z]{3,4}/) || [null])[0];

            const posIsCenter = (pos.includes('CTR') || pos.includes('CENTER') || pos === 'CC' || /_CC$/.test(facility) || /_CC$/.test(callsign) || /_CTR$/.test(callsign));
            let callsignFacilityCode = null;
            try { const m = callsign.match(/^([A-Z]{3,4})_(?:CTR|CC)$/); if (m && m[1]) callsignFacilityCode = m[1]; } catch (e) { }
            let centerFor = null;
            if (callsignFacilityCode) centerFor = AIRPORT_TO_CENTER[callsignFacilityCode] || (CENTER_CONTROLS && CENTER_CONTROLS[callsignFacilityCode] ? callsignFacilityCode : null) || null;
            if (!centerFor) centerFor = AIRPORT_TO_CENTER[facilityCode] || (CENTER_CONTROLS && CENTER_CONTROLS[facilityCode] ? facilityCode : null) || null;
            if (posIsCenter && centerFor) centers.add(centerFor);

            // tower
            if (pos.includes('TWR') || /\bTWR\b/.test(pos) || /_TWR$/.test(callsign) || /_TWR$/.test(facility)) {
              const m = callsign.match(/^([A-Z]{3,4})_TWR/) || facility.match(/([A-Z]{3,4})_TWR/);
              const icao = (m && m[1]) || facilityCode;
              if (icao) towers.add(`${icao}_TWR`);
            }
            // ground
            if (pos.includes('GND') || /\bGND\b/.test(pos) || /_GND$/.test(callsign) || /_GND$/.test(facility)) {
              const m = callsign.match(/^([A-Z]{3,4})_GND/) || facility.match(/([A-Z]{3,4})_GND/);
              const icao = (m && m[1]) || facilityCode;
              if (icao) grounds.add(`${icao}_GND`);
            }
          }
          console.log('[controllers] summary — centers:', Array.from(centers).join(', ') || '—', 'towers:', Array.from(towers).join(', ') || '—', 'grounds:', Array.from(grounds).join(', ') || '—');
          try {
            if ((centers.size === 0) && (towers.size === 0) && (grounds.size === 0)) {
              const sample = (list || []).slice ? (list.slice(0, 5)) : (Object.values(list || {}).slice ? Object.values(list || {}).slice(0, 5) : Object.values(list || {}).slice(0, 5));
              console.warn('[controllers] no active positions detected — dumping up to 5 raw controller entries for inspection:');
              try { console.log(sample); } catch (e) { console.log(JSON.stringify(sample)); }
            }
          } catch (e) { /* ignore */ }
        } catch (e) { console.warn('Failed to produce controllers summary', e); }

        const usersSidebar = document.getElementById("users-sidebar");
        const aircraftData = window.lastAircraftData || {};
        usersSidebarManager.updateUsersData(aircraftData, controllersData);

        try {
          try { if (!controllersLoggedOnce && typeof logCurrentControllers === 'function') logCurrentControllers(); } catch (e) { }
          controllersLoggedOnce = true;
        } catch (e) { /* ignore */ }
      }
      break;

    case 'atis':
      if (msg.payload) {
        try {
          atisData = Array.isArray(msg.payload) ? msg.payload : [];
        } catch (e) {
          console.warn('Failed to set atisData from websocket payload', e);
          atisData = [];
        }
      }
      break;

    case 'notification':
      if (msg.payload && msg.duration) {
        if (localStorage.getItem('enableNotifications') == 'false') break;
        notifier.show(msg.payload, msg.duration || 5000);
      }
      break;

    default:
      // cooked websocket payload received
      break;
  }
};

ws.onclose = () => {
  notifier.show("Connection lost. Please refresh the page.", 10000000000000);
};

ws.onerror = (err) => {
  notifier.show("Connection error. Please refresh the page.", 100000000000000);
}

function wsSend(type, data) {
  return new Promise((resolve, reject) => {
    const requestId = ++wsRequestId;
    wsPending.set(requestId, resolve);
    try { wsPendingStarts.set(requestId, Date.now()); } catch (e) { }

    const doSend = () => {
      try {
        try { console.debug('[wsSend] ->', type, requestId); } catch (e) { }
        ws.send(JSON.stringify({ type, requestId, ...data }));
      } catch (err) {
        wsPending.delete(requestId);
        try { wsPendingStarts.delete(requestId); } catch (e) { }
        return reject(err);
      }
    };

    try {
      if (ws && ws.readyState === WebSocket.OPEN) {
        doSend();
        return;
      }
    } catch (e) { }

    let opened = false;
    const onOpen = () => {
      opened = true;
      try { ws.removeEventListener('open', onOpen); } catch (e) { }
      try { clearTimeout(timeoutId); } catch (e) { }
      try { doSend(); } catch (e) { reject(e); }
    };

    const timeoutMs = 2000;
    const timeoutId = setTimeout(() => {
      if (!opened) {
        try { ws.removeEventListener('open', onOpen); } catch (e) { }
        wsPending.delete(requestId);
        try { wsPendingStarts.delete(requestId); } catch (e) { }
        reject(new Error('wsSend timeout waiting for socket to open'));
      }
    }, timeoutMs);

    try { ws.addEventListener('open', onOpen); } catch (e) { clearTimeout(timeoutId); reject(e); }
  });
}

async function fetchAircraftPath(callsign) {
  const msg = await wsSend("getAircraftPath", { callsign });
  if (!msg.ok) {
    console.error(`Failed to fetch path for ${callsign}:`, msg.error);
    return null;
  }
  return msg.points.map(p => apiPositionToLatLng(p.x, p.y));
}

window.fetchAircraftPathPoints = async function fetchAircraftPathPoints(callsign) {
  const msg = await wsSend("getAircraftPath", { callsign });
  if (!msg.ok || !Array.isArray(msg.points)) return [];
  return msg.points;
};

async function getOrInitAircraftPath(callsign) {
  let path = await fetchAircraftPath(callsign);
  if (!path) {
    path = [];
  }
  return path;
}

function offsetLatLng(lat, lng, pxDown) {
  const point = map.latLngToLayerPoint([lat, lng]);
  const offsetPoint = L.point(point.x, point.y + pxDown);
  return map.layerPointToLatLng(offsetPoint);
}

async function handleAircraftUpdate(aircraft) {
  window.lastAircraftData = aircraft;

  const firstAircraft = Object.values(aircraft)[0];
  let windText = "Wind data unavailable";
  if (firstAircraft?.wind && /^\d{1,3}\/\d{1,3}$/.test(firstAircraft.wind)) {
    const [dir, spd] = firstAircraft.wind.split("/").map(Number);
    windText = `${dir}° @ ${spd}kts`;
  }
  document.getElementById("wind-info").textContent = windText;

  await plotAircraft(aircraft);
  await updateVisibleAircraftTrails();

  usersSidebarManager.updateUsersData(aircraft, controllersData);

  const sidebar = document.getElementById("flight-sidebar");
  if (selectedAircraftCallsign && !sidebar.classList.contains("hidden")) {
    const aircraftData = aircraft[selectedAircraftCallsign];
    const flightPlan = flightPlans.get(aircraftData?.playerName);
    await updateSidebarData(selectedAircraftCallsign, aircraftData, flightPlan);
  }

  if (vnasManager) {
    vnasManager.updateAircraftData();
  }

  if (flightPlanManager) {
    flightPlanManager.updateAircraftData();
  }

  const aircraftSidebar = document.getElementById("aircraft-sidebar");
  if (aircraftSidebar && !aircraftSidebar.classList.contains("hidden")) {
    aircraftSidebarManager.updateAircraftData(aircraft);
  }
}

/**
 * @param {string} code ICAO code or identifier
 * @param {string} name Display name for the airport
 */
function showAirportSidebar(code, name) {
  const sidebar = document.getElementById('airport-sidebar');
  try { hideFlightSidebar(); } catch (e) { document.getElementById('flight-sidebar')?.classList.add('hidden'); }
  try { document.getElementById('aircraft-sidebar')?.classList.add('hidden'); } catch (e) { }
  try { document.getElementById('users-sidebar')?.classList.add('hidden'); } catch (e) { }
  for (const [callsign, polyline] of aircraftTrailLayers.entries()) {
    if (map.hasLayer(polyline)) {
      map.removeLayer(polyline);
    }
    aircraftTrailVisible.set(callsign, false);
  }

  try {
    if (window.sidebarUpdateInterval) {
      clearInterval(window.sidebarUpdateInterval);
      window.sidebarUpdateInterval = null;
    }
  } catch (e) { }
  selectedAircraftCallsign = null;

  selectedAirportCode = code;
  if (sidebar) {
    try { document.body.appendChild(sidebar); } catch (e) { }
    sidebar.style.position = 'fixed';
    const mainSidebarOffset = 'calc(var(--main-sidebar-width, 200px))';
    try { sidebar.style.setProperty('left', mainSidebarOffset, 'important'); } catch (e) { sidebar.style.left = mainSidebarOffset; }
    try { sidebar.style.removeProperty('right'); } catch (e) { }
    try { sidebar.style.setProperty('display', 'block', 'important'); } catch (e) { sidebar.style.display = 'block'; }
    try { sidebar.style.setProperty('visibility', 'visible', 'important'); } catch (e) { sidebar.style.visibility = 'visible'; }
    try { sidebar.style.setProperty('opacity', '1', 'important'); } catch (e) { sidebar.style.opacity = '1'; }
    try { sidebar.style.setProperty('pointer-events', 'auto', 'important'); } catch (e) { sidebar.style.pointerEvents = 'auto'; }
    try { sidebar.style.setProperty('z-index', '100001', 'important'); } catch (e) { sidebar.style.zIndex = '100001'; }
    try { sidebar.style.setProperty('transform', 'translateX(0)', 'important'); } catch (e) { sidebar.style.transform = 'translateX(0)'; }
    try { sidebar.style.setProperty('top', '0px', 'important'); } catch (e) { sidebar.style.top = '0px'; }
    try { sidebar.style.setProperty('height', '100vh', 'important'); } catch (e) { sidebar.style.height = '100vh'; }
    sidebar.classList.remove('hidden');
    sidebar.setAttribute('aria-hidden', 'false');

    try { document.getElementById('map')?.classList.add('airport-sidebar-visible'); } catch (e) { }

    try {
      sidebarJustOpened = true;
      setTimeout(() => { sidebarJustOpened = false; }, 300);
    } catch (e) { }
  }

  try {
    if (sidebar) {
      sidebar.style.transform = 'translateX(0)';
      sidebar.style.pointerEvents = 'auto';
    }

    if (typeof map !== 'undefined' && map && typeof map.invalidateSize === 'function') {
      setTimeout(() => { try { map.invalidateSize(); } catch (e) { } }, 50);
    }
  } catch (e) { console.warn('post-showAirportSidebar adjustments failed', e); }

  try { updateAirportSidebarData(code, name); } catch (e) { console.warn('Failed to update airport sidebar', e); }

  try {
    const codeU = String(code || '').toUpperCase();
    const list = (window.airportList || airportList || []);
    const airportEntry = list.find(a => a && String(a.name).toUpperCase() === codeU);
    if (airportEntry && typeof waypointPositionToLatLng === 'function' && typeof map !== 'undefined') {
      const [lat, lng] = waypointPositionToLatLng(airportEntry.px, airportEntry.py);
      try { map.setView([lat, lng], map.getZoom(), { animate: true }); } catch (e) { try { map.setView([lat, lng]); } catch (e) { } }
    }
  } catch (e) { /* non-fatal */ }
}

window.testOpenAirportSidebar = function () {
  try {
    showAirportSidebar('TEST', 'Test Airport');
  } catch (e) { console.warn('testOpenAirportSidebar failed', e); }
};

window.checkAirportSidebarElement = function () {
  const el = document.getElementById('airport-sidebar');
  return el;
};

function hideAirportSidebar() {
  const sidebar = document.getElementById('airport-sidebar');
  if (sidebar) {
    sidebar.classList.add('hidden');
    sidebar.setAttribute('aria-hidden', 'true');
    sidebar.style.display = 'none';
    sidebar.style.visibility = 'hidden';
    sidebar.style.opacity = '0';
  }
  try { document.getElementById('map')?.classList.remove('airport-sidebar-visible'); } catch (e) { }
  selectedAirportCode = null;
}

function hideFlightSidebar() {
  const sidebar = document.getElementById('flight-sidebar');
  if (!sidebar) return;
  try {
    sidebar.classList.add('hidden');
    sidebar.setAttribute('aria-hidden', 'true');
    sidebar.style.display = 'none';
    sidebar.style.visibility = 'hidden';
    sidebar.style.opacity = '0';
    sidebar.style.zIndex = '';
  } catch (e) { console.warn('hideFlightSidebar failed', e); }
  try { selectedAircraftCallsign = null; } catch (e) { }
  try {
    if (window.sidebarUpdateInterval) {
      clearInterval(window.sidebarUpdateInterval);
      window.sidebarUpdateInterval = null;
    }
  } catch (e) { }
}

function findFlightPlanForAircraft(callsign, ac) {
  const playerCandidates = [ac?.playerName, ac?.pilot, ac?.player]
    .filter(Boolean)
    .map(v => String(v).trim().toLowerCase());
  const callsignCandidates = [callsign, ac?.callsign, ac?.realcallsign]
    .filter(Boolean)
    .map(v => String(v).trim().toUpperCase());

  for (const p of playerCandidates) {
    const direct = flightPlans.get(p) || flightPlans.get(ac?.playerName) || flightPlans.get(ac?.pilot);
    if (direct) return direct;
  }
  for (const cs of callsignCandidates) {
    const direct = flightPlans.get(cs);
    if (direct) return direct;
  }

  for (const plan of flightPlans.values()) {
    if (!plan || typeof plan !== 'object') continue;
    const planPlayer = String(plan.robloxName || plan.playerName || plan.roblox || plan.username || '').trim().toLowerCase();
    if (planPlayer && playerCandidates.includes(planPlayer)) return plan;
    const planCs = String(plan.callsign || plan.realcallsign || plan.flight || plan.flightNumber || '').trim().toUpperCase();
    if (planCs && callsignCandidates.includes(planCs)) return plan;
  }
  return null;
}

function updateFlightPlans(plans) {
  flightPlans.clear();
  if (Array.isArray(plans)) {
    for (const plan of plans) {
      if (!plan || typeof plan !== 'object') continue;
      const pName = plan.robloxName || plan.playerName || plan.roblox || plan.username;
      if (pName) {
        flightPlans.set(String(pName), plan);
        flightPlans.set(String(pName).trim().toLowerCase(), plan);
      }
      const cs = plan.callsign || plan.realcallsign || plan.flight || plan.flightNumber;
      if (cs) {
        flightPlans.set(String(cs).trim().toUpperCase(), plan);
      }
    }
  } else if (plans && typeof plans === 'object') {
    for (const [key, plan] of Object.entries(plans)) {
      flightPlans.set(key, plan);
      if (plan && typeof plan === 'object') {
        const pName = plan.robloxName || plan.playerName || plan.roblox || plan.username;
        if (pName) flightPlans.set(String(pName).trim().toLowerCase(), plan);
        const cs = plan.callsign || plan.realcallsign || plan.flight || plan.flightNumber;
        if (cs) flightPlans.set(String(cs).trim().toUpperCase(), plan);
      }
    }
  }

  if (flightPlanManager) {
    flightPlanManager.updateAircraftData();
  }
}

async function updateVisibleAircraftTrails() {
  for (const [callsign, visible] of aircraftTrailVisible.entries()) {
    if (visible) {
      const polyline = aircraftTrailLayers.get(callsign);
      if (polyline) {
        const newPath = await fetchAircraftPath(callsign);
        if (newPath && newPath.length) {
          polyline.setLatLngs(newPath);
        }
      }
    }
  }
}

let sidebarElements = null;
function initFlightSidebarCollapsibles() {
  const headers = document.querySelectorAll('.fs-collapsible-header');
  headers.forEach(header => {
    header.addEventListener('click', function () {
      const targetId = this.getAttribute('data-target');
      const body = document.getElementById(targetId);
      if (!body) return;

      const isOpen = body.classList.contains('open');
      if (isOpen) {
        body.classList.remove('open');
        this.classList.remove('open');
      } else {
        body.classList.add('open');
        this.classList.add('open');
      }
    });
  });
}

async function updateSidebarData(callsign, ac, flightPlan) {
  try {
    if (!ac) {
      console.warn('No aircraft data provided to updateSidebarData');
      return;
    }
    const fsCallsign = document.getElementById('fs-callsign');
    const fsAircraft = document.getElementById('fs-aircraft');
    const fsVariant = document.getElementById('fs-variant');
    const fsAircraftImage = document.getElementById('fs-aircraft-image');

    // Navigation section
    const fsDepIcao = document.getElementById('fs-dep-icao');
    const fsArrIcao = document.getElementById('fs-arr-icao');
    const fsGateInfo = document.getElementById('fs-gate-info');
    const fsEtaInfo = document.getElementById('fs-eta-info');
    const fsProgressFill = document.getElementById('fs-progress-fill');
    const fsProgressPercent = document.getElementById('fs-progress-percent');
    const fsDistanceCovered = document.getElementById('fs-distance-covered');
    const fsTimeElapsed = document.getElementById('fs-time-elapsed');
    const fsPhase = document.getElementById('fs-phase');

    // Aircraft section
    const fsAircraftFull = document.getElementById('fs-aircraft-full');
    const fsPilot = document.getElementById('fs-pilot');
    const fsSquawk = document.getElementById('fs-squawk');
    const fsRange = document.getElementById('fs-range');
    const fsWeightCat = document.getElementById('fs-weight-cat');
    const fsWakeCat = document.getElementById('fs-wake-cat');
    const fsNavEquip = document.getElementById('fs-nav-equip');
    const fsXpndr = document.getElementById('fs-xpndr');
    const fsPerfCat = document.getElementById('fs-perf-cat');

    // Location section
    const fsAltitude = document.getElementById('fs-altitude');
    const fsVs = document.getElementById('fs-vs');
    const fsCoords = document.getElementById('fs-coords');
    const fsTas = document.getElementById('fs-tas');
    const fsGs = document.getElementById('fs-gs');
    const fsHeading = document.getElementById('fs-heading');

    // Flightplan section
    const fsDiscordUser = document.getElementById('fs-discord-user');
    const fsRobloxUser = document.getElementById('fs-roblox-user');
    const fsFplCallsign = document.getElementById('fs-fpl-callsign');
    const fsIngameCallsign = document.getElementById('fs-ingame-callsign');
    const fsFplAircraft = document.getElementById('fs-fpl-aircraft');
    const fsFlightRules = document.getElementById('fs-flight-rules');
    const fsFplDep = document.getElementById('fs-fpl-dep');
    const fsFplArr = document.getElementById('fs-fpl-arr');
    const fsFplRoute = document.getElementById('fs-fpl-route');
    const fsFplFl = document.getElementById('fs-fpl-fl');

    let aircraftType = 'N/A';
    let aircraftVariant = 'N/A';
    let aircraftFull = 'N/A';

    if (flightPlan && flightPlan.aircraft) {
      aircraftFull = flightPlan.aircraft;
      const match = flightPlan.aircraft.match(/^([A-Z0-9]{4})/);
      if (match) {
        aircraftType = match[1];
      } else {
        aircraftType = flightPlan.aircraft.substring(0, 4).toUpperCase();
      }
    } else if (ac.type || ac.aircraftType) {
      aircraftType = ac.type || ac.aircraftType;
      aircraftFull = aircraftType;
    }

    if (flightPlan && (flightPlan.airline || flightPlan.operator)) {
      aircraftVariant = flightPlan.airline || flightPlan.operator;
    } else if (ac.airline || ac.operator) {
      aircraftVariant = ac.airline || ac.operator;
    }

    if (fsCallsign) fsCallsign.textContent = (flightPlan?.callsign || callsign || 'N/A').toUpperCase();
    if (fsAircraft) fsAircraft.textContent = aircraftFull;
    if (fsVariant) fsVariant.textContent = aircraftVariant;

    if (callsign !== updateSidebarData._lastImageCallsign) {
      updateSidebarData._lastImageCallsign = callsign;

      const container = document.querySelector('.aircraft-image-container');
      if (container) {
        const img = container.querySelector('.aircraft-image');
        const creditsLabel = container.querySelector('.credits-label');
        const navLeft = container.querySelector('.arrow.left');
        const navRight = container.querySelector('.arrow.right');
        console.log('[AircraftPhoto] navLeft:', navLeft, '| navRight:', navRight);

        if (img) { img.src = ''; img.style.display = 'none'; }
        if (creditsLabel) creditsLabel.textContent = '';
        if (navLeft) navLeft.style.visibility = 'hidden';
        if (navRight) navRight.style.visibility = 'hidden';

        let loaderEl = container.querySelector('.ac-img-loader');
        if (!loaderEl) {
          loaderEl = document.createElement('div');
          loaderEl.className = 'ac-img-loader';
          Object.assign(loaderEl.style, {
            position: 'absolute', top: '0', left: '0', width: '100%', height: '100%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: '6px', zIndex: '4', background: 'rgba(20,20,20,0.7)', borderRadius: '4px'
          });
          for (let i = 0; i < 3; i++) {
            const dot = document.createElement('div');
            Object.assign(dot.style, {
              width: '8px', height: '8px', borderRadius: '50%', background: 'white',
              animation: `ac-bounce 1.2s infinite ease-in-out ${i * 0.2}s`
            });
            loaderEl.appendChild(dot);
          }
          if (!document.getElementById('ac-bounce-style')) {
            const s = document.createElement('style');
            s.id = 'ac-bounce-style';
            s.textContent = '@keyframes ac-bounce { 0%,80%,100%{transform:scale(0)} 40%{transform:scale(1)} }';
            document.head.appendChild(s);
          }
          container.appendChild(loaderEl);
        }
        loaderEl.style.display = 'flex';

        function removeLoader() {
          if (loaderEl) loaderEl.style.display = 'none';
          if (img) { img.style.display = 'block'; img.style.visibility = 'visible'; }
        }

        if (img && creditsLabel) {
          const likesDisplay = container.querySelector('.likes-display');
          const acTypeRaw = ac.type || ac.aircraftType || '';
          const acftType = (
            (typeof aircraftDefinitions !== 'undefined' && aircraftDefinitions[acTypeRaw]?.short) ||
            acTypeRaw ||
            'planeicaoo'
          );
          const rawCallsign = (ac.callsign || callsign || '');

          let airlineCode = '';
          if (typeof AIRLINE_MAP !== 'undefined') {
            const csLower = rawCallsign.toLowerCase();
            const match = Object.values(AIRLINE_MAP).find(e => {
              const ingame = (e.ingame || '').toLowerCase();
              const radio = (e.radio || '').toLowerCase();
              return (ingame && csLower.includes(ingame)) || (radio && csLower.includes(radio));
            });
            if (match) airlineCode = match.icao;
          }

          let images = [];
          let currentIndex = 0;

          function useVulcan() {
            if (navLeft) navLeft.style.visibility = 'hidden';
            if (navRight) navRight.style.visibility = 'hidden';
            creditsLabel.textContent = '';
            if (likesDisplay) likesDisplay.textContent = '';
            img.style.display = 'none';
            img.onload = () => setTimeout(() => removeLoader(), 1000);
            img.onerror = () => setTimeout(() => removeLoader(), 1000);
            img.src = '/unified/images/plane/vulcanlong.png';
          }

          function updateLikeAndNav(resp) {
            const author = resp.headers.get('Author') || '';
            const redirect = resp.headers.get('Redirect');
            console.log('[AircraftPhoto] updateLikeAndNav — author:', author, '| redirect:', redirect, '| resp.url:', resp.url);
            if (author) {
              creditsLabel.textContent = `© ${author}`;
              creditsLabel.style.cursor = redirect ? 'pointer' : 'default';
              creditsLabel.onclick = redirect ? () => window.open(redirect, '_blank') : null;
            } else {
              creditsLabel.textContent = '';
              creditsLabel.onclick = null;
            }

            if (likesDisplay) {
              let likes = [];
              const likesHeader = resp.headers.get('Likes');
              try {
                if (!likesHeader || likesHeader === '[]') {
                  likes = [];
                } else if (likesHeader.startsWith('[') && likesHeader.endsWith(']')) {
                  likes = JSON.parse(likesHeader);
                  if (!Array.isArray(likes)) likes = [];
                } else if (/^\d{10,}$/.test(likesHeader)) {
                  likes = [likesHeader];
                }
              } catch { likes = []; }
              likesDisplay.textContent = likes.length > 0 ? `♥ ${likes.length}` : '';
            }
          }

          function updateImageAndLikes() {
            img.style.display = 'none';
            const loaderEl = container.querySelector('.ac-img-loader');
            if (loaderEl) loaderEl.style.display = 'flex';
            creditsLabel.textContent = '';
            if (likesDisplay) likesDisplay.textContent = '';

            img.onload = () => {
              console.log('[AircraftPhoto] image loaded:', img.src);
              if (images[currentIndex] !== img.src || img.src.includes('/selector/')) return;
              setTimeout(() => {
                removeLoader();
                fetch(img.src, { method: 'HEAD' }).then(updateLikeAndNav).catch(() => { });
              }, 1000);
            };
            img.onerror = (e) => { console.log('[AircraftPhoto] image onerror:', img.src, e); useVulcan(); };
            console.log('[AircraftPhoto] setting img.src to:', images[currentIndex]);
            img.src = images[currentIndex];

            // Update arrow visibility
            if (navLeft) navLeft.style.visibility = currentIndex > 0 ? 'visible' : 'hidden';
            if (navRight) navRight.style.visibility = images.length > 1 && currentIndex < images.length - 1 ? 'visible' : 'hidden';
          }

          if (navLeft) {
            navLeft.onclick = (e) => {
              e.stopPropagation();
              if (currentIndex > 0) { currentIndex--; updateImageAndLikes(); }
            };
          }
          if (navRight) {
            navRight.onclick = (e) => {
              e.stopPropagation();
              if (currentIndex < images.length - 1) { currentIndex++; updateImageAndLikes(); }
            };
          }

          function tryFetch(code) {
            if (!code) { useVulcan(); return; }
            let selectorURL;
            // Desktop: always use the production photo service. The
            // localhost:4000 branch is for local web dev — in Electron the
            // page is served from localhost:24000 but nothing listens on
            // :4000, so the fetch failed and every sidebar photo fell back
            // (and the fallback file was missing too).
            selectorURL = `https://prod.24flight.org/photos/api/selector/${encodeURIComponent(acftType)}/${encodeURIComponent(code)}`;
            console.log('[AircraftPhoto] fetching selector:', selectorURL);

            fetch(selectorURL, { method: 'HEAD' }).then((resp) => {
              const other = resp.headers.get('OtherImages');
              const selectorOrigin = new URL(resp.url).origin;
              console.log('[AircraftPhoto] OtherImages header:', other);
              console.log('[AircraftPhoto] selectorOrigin:', selectorOrigin);
              images = [];

              const toAbsoluteForSelector = (url) => {
                if (!url) return url;
                if (url.startsWith('http')) return url;
                if (url.startsWith('/')) return `${selectorOrigin}${url}`;
                return url;
              };

              if (other) {
                try {
                  const arr = JSON.parse(other);
                  if (Array.isArray(arr) && arr.length > 0) {
                    images = arr.map(toAbsoluteForSelector);
                  }
                } catch {
                  const parsed = other.split(',').filter(u => u).map(toAbsoluteForSelector);
                  if (parsed.length > 0) {
                    images = parsed;
                  }
                }
              }

              if (images.length > 0) {
                const mainImage = images[0];
                console.log('[AircraftPhoto] parsed images:', images, '| count:', images.length);
                currentIndex = 0;
                img.onload = () => {
                  console.log('[AircraftPhoto] image loaded:', img.src);
                  setTimeout(() => {
                    removeLoader();
                    fetch(img.src, { method: 'HEAD' }).then(updateLikeAndNav).catch(() => { });
                  }, 1000);
                };
                img.onerror = (e) => { console.log('[AircraftPhoto] image onerror:', img.src, e); useVulcan(); };
                img.src = mainImage;
                if (navLeft) navLeft.style.visibility = 'hidden';
                if (navRight) navRight.style.visibility = images.length > 1 ? 'visible' : 'hidden';
              } else {
                // No OtherImages - follow redirect to get actual image
                fetch(selectorURL, { method: 'HEAD', redirect: 'follow' }).then((imgResp) => {
                  const realImage = imgResp.url;
                  images = [realImage];
                  console.log('[AircraftPhoto] parsed images:', images, '| count:', images.length);
                  currentIndex = 0;
                  img.onload = () => {
                    console.log('[AircraftPhoto] image loaded:', img.src);
                    setTimeout(() => {
                      removeLoader();
                      fetch(img.src, { method: 'HEAD' }).then(updateLikeAndNav).catch(() => { });
                    }, 1000);
                  };
                  img.onerror = (e) => { console.log('[AircraftPhoto] image onerror:', img.src, e); useVulcan(); };
                  img.src = realImage;
                  if (navLeft) navLeft.style.visibility = 'hidden';
                  if (navRight) navRight.style.visibility = 'hidden';
                }).catch((e) => {
                  console.log('[AircraftPhoto] redirect fetch failed:', e);
                  useVulcan();
                });
              }
            }).catch((e) => {
              console.log('[AircraftPhoto] selector fetch failed:', e, 'code was:', code);
              const fallbackCode = (rawCallsign.match(/^[A-Za-z]{3}/) || [''])[0].toUpperCase();
              if (code !== fallbackCode && fallbackCode) {
                console.log('[AircraftPhoto] retrying with fallback code:', fallbackCode);
                tryFetch(fallbackCode);
              } else {
                useVulcan();
              }
            });
          }

          const initialCode = airlineCode || (rawCallsign.match(/^[A-Za-z]{3}/) || [''])[0].toUpperCase();
          console.log('[AircraftPhoto] airlineCode:', airlineCode, '| initialCode:', initialCode, '| callsign:', rawCallsign, '| acftType:', acftType);
          tryFetch(initialCode);
        }
      }
    }

    const depIcao = (flightPlan?.departing || flightPlan?.departure || '----').toUpperCase();
    const arrIcao = (flightPlan?.arriving || flightPlan?.arrival || '----').toUpperCase();
    if (fsDepIcao) fsDepIcao.textContent = depIcao;
    if (fsArrIcao) fsArrIcao.textContent = arrIcao;

    const takeoffAt = ac.takeoffAt ? Number(ac.takeoffAt) : null;
    if (fsGateInfo) {
      if (takeoffAt) {
        const d = new Date(takeoffAt);
        const hh = String(d.getUTCHours()).padStart(2, '0');
        const mm = String(d.getUTCMinutes()).padStart(2, '0');
        fsGateInfo.textContent = `DEP ${hh}:${mm} UTC`;
      } else {
        fsGateInfo.textContent = 'GATE -, --:-- UTC';
      }
    }

    let etaText = 'ETA --:-- UTC';
    try {
      if (ac.groundSpeed && ac.groundSpeed > 0 && flightPlan && flightPlan.route) {
        etaText = 'ETA --:-- UTC';
      }
    } catch (e) { }
    if (fsEtaInfo) fsEtaInfo.textContent = etaText;

    const fsNavSection = document.querySelector('.fs-nav-section');
    const shouldHideNav = !flightPlan || flightPlan.progress === null || flightPlan.progress === undefined;
    if (fsNavSection) {
      if (shouldHideNav) {
        fsNavSection.style.display = 'none';
        fsNavSection.setAttribute('aria-hidden', 'true');
      } else {
        fsNavSection.style.display = '';
        fsNavSection.removeAttribute('aria-hidden');
      }
    }

    const fsProgressIcon = document.querySelector('.fs-progress-icon');
    if (!shouldHideNav) {
      const rawProgress = (typeof flightPlan.progress === 'number' && !isNaN(flightPlan.progress)) ? flightPlan.progress : 0;
      const progress = Math.max(0, Math.min(100, rawProgress));
      if (fsProgressFill) fsProgressFill.style.width = `${progress}%`;
      if (fsProgressIcon) fsProgressIcon.style.left = `${progress}%`;
      if (fsProgressPercent) fsProgressPercent.textContent = `${Math.round(progress)}%`;
    } else {
      if (fsProgressFill) fsProgressFill.style.width = `0%`;
      if (fsProgressIcon) fsProgressIcon.style.left = `0%`;
      if (fsProgressPercent) fsProgressPercent.textContent = `--%`;
    }
    if (fsDistanceCovered) fsDistanceCovered.textContent = '-- nm';
    if (fsTimeElapsed) {
      if (takeoffAt) {
        const elapsedMin = Math.max(0, Math.floor((Date.now() - takeoffAt) / 60000));
        const eH = String(Math.floor(elapsedMin / 60)).padStart(2, '0');
        const eM = String(elapsedMin % 60).padStart(2, '0');
        fsTimeElapsed.textContent = `${eH}:${eM}`;
      } else {
        fsTimeElapsed.textContent = '--:--';
      }
    }

    // Phase of flight
    let phase = 'UNKNOWN';
    const alt = ac.altitude || 0;
    const gs = ac.groundSpeed || ac.speed || 0;
    const isOnGround = ac.isOnGround || ac.onGround || alt < 50;

    if (isOnGround && gs < 5) {
      phase = 'PARKED';
    } else if (isOnGround && gs >= 5) {
      phase = 'TAXIING';
    } else if (!isOnGround && alt < 10000 && (ac.verticalSpeed || 0) > 100) {
      phase = 'CLIMBING';
    } else if (!isOnGround && alt < 10000 && (ac.verticalSpeed || 0) < -100) {
      phase = 'DESCENDING';
    } else if (!isOnGround && alt >= 10000) {
      phase = 'CRUISE';
    } else if (!isOnGround) {
      phase = 'AIRBORNE';
    }
    if (fsPhase) fsPhase.textContent = phase;

    // Aircraft section
    if (fsAircraftFull) fsAircraftFull.textContent = aircraftFull;
    if (fsPilot) {
      const robloxUser = ac.playerName || ac.pilot || ac.player || 'N/A';
      fsPilot.textContent = robloxUser;
    }
    const resolvedFlightNetPlan = (flightPlan && flightPlan.squawk != null)
      ? flightPlan
      : (findFlightPlanForAircraft(callsign, ac) || flightPlan);
    const rawSquawk = resolvedFlightNetPlan?.squawk ?? ac.squawk;
    if (fsSquawk) {
      fsSquawk.textContent = (rawSquawk !== undefined && rawSquawk !== null && String(rawSquawk).trim() !== '')
        ? String(rawSquawk).trim().padStart(4, '0')
        : '----';
    }
    if (fsRange) fsRange.textContent = '-- nm, -- gal'; // Placeholder
    if (fsWeightCat) fsWeightCat.textContent = '';
    if (fsWakeCat) fsWakeCat.textContent = '';
    if (fsNavEquip) fsNavEquip.textContent = flightPlan?.equipment || '';
    if (fsXpndr) fsXpndr.textContent = '';
    if (fsPerfCat) fsPerfCat.textContent = '';

    // Location section
    const altitude = Math.round(ac.altitude || 0);
    const flightLevel = Math.floor(altitude / 100);
    if (fsAltitude) fsAltitude.textContent = `${altitude} ft (FL${String(flightLevel).padStart(3, '0')})`;

    const vs = ac.verticalSpeed || ac.vs || 0;
    if (fsVs) fsVs.textContent = `${vs > 0 ? '+' : ''}${Math.round(vs)} FPM`;

    // Coordinates
    let coordsText = '--° lat, --° long (PTFS Coords)';
    try {
      if (ac.position?.x !== undefined && ac.position?.y !== undefined) {
        const [lat, lng] = apiPositionToLatLng(ac.position.x, ac.position.y);
        coordsText = `${lat.toFixed(2)}° lat, ${lng.toFixed(2)}° long (${ac.position.x.toFixed(0)}, ${ac.position.y.toFixed(0)})`;
      }
    } catch (e) { }
    if (fsCoords) fsCoords.textContent = coordsText;

    const tas = Math.round(ac.speed || ac.trueAirspeed || 0);
    if (fsTas) fsTas.textContent = `${tas} knots`;
    // ground speed display removed per user request

    const heading = Math.round(ac.heading || 0);
    if (fsHeading) fsHeading.textContent = `${heading}°`;

    // Flightplan section
    if (fsDiscordUser) {
      const discordCandidate = flightPlan?.discord_user || flightPlan?.discordUser || flightPlan?.editor || flightPlan?.pilot?.discord || flightPlan?.pilotDiscord || flightPlan?.pilotDiscordTag || flightPlan?.pilot?.discordTag || '----';
      fsDiscordUser.textContent = discordCandidate || '----';
    }
    if (fsRobloxUser) fsRobloxUser.textContent = ac.playerName || ac.pilot || ac.player || '----';
    if (fsFplCallsign) fsFplCallsign.textContent = flightPlan?.callsign || '----';
    if (fsIngameCallsign) fsIngameCallsign.textContent = callsign || '----';
    if (fsFplAircraft) fsFplAircraft.textContent = flightPlan?.aircraft || '----';
    if (fsFlightRules) fsFlightRules.textContent = flightPlan?.flight_rules || flightPlan?.flightRules || 'IFR or VFR';
    if (fsFplDep) fsFplDep.textContent = depIcao;
    if (fsFplArr) fsFplArr.textContent = arrIcao;
    if (fsFplRoute) fsFplRoute.textContent = flightPlan?.route_string || flightPlan?.route || '----';
    if (fsFplFl) {
      const flCandidate = flightPlan?.flightlevel || flightPlan?.flightLevel || flightPlan?.cruiseAltitude || flightPlan?.cruise_altitude || flightPlan?.cruiseFL || flightPlan?.cruiseFlightLevel || flightPlan?.plannedFlightLevel || flightPlan?.plannedFL || flightPlan?.altitude || flightPlan?.planned_altitude || null;
      let flText = '----';
      if (flCandidate !== null && flCandidate !== undefined) {
        if (typeof flCandidate === 'number') {
          flText = `FL${String(Math.floor(flCandidate / 100)).padStart(3, '0')}`;
        } else if (typeof flCandidate === 'string') {
          const s = flCandidate.trim();
          const m = s.match(/^(?:FL)?\s*(\d{2,3})$/i);
          if (m) {
            flText = `FL${String(Number(m[1])).padStart(3, '0')}`;
          } else {
            const n = parseInt(s.replace(/[^0-9]/g, ''), 10);
            if (!isNaN(n)) flText = `FL${String(Math.floor(n / 100)).padStart(3, '0')}`;
            else flText = s;
          }
        } else {
          flText = String(flCandidate);
        }
      }
      fsFplFl.textContent = flText;
    }

    // updateSidebarData completed
  } catch (err) {
    console.error('ERROR in updateSidebarData:', err);
    throw err;
  }
}

function getDistanceNM(lat1, lng1, lat2, lng2) {
  // Haversine formula, but for small distances on this map, simple Pythagorean is fine
  const dx = lat2 - lat1, dy = lng2 - lng1;
  const pixelDist = Math.sqrt(dx * dx + dy * dy);
  // Conversion: 1 pixel = 6.6675 studs, 1 nm = 3307.14286 studs
  const studs = pixelDist * 6.6675;
  return studs / 3307.14286;
}

function getHeading(lat1, lng1, lat2, lng2) {
  const dx = lng2 - lng1, dy = lat2 - lat1;
  let angle = Math.atan2(dx, dy) * 180 / Math.PI;
  if (angle < 0) angle += 360;
  return angle;
}


/**
 * Count departures/arrivals/grounded for a given airport ICAO.
 * @param {string} airportCode
 * @returns {{departures:number,arrivals:number,onGround:number}}
 */

function countAirportTraffic(airportCode) {
  const result = { departures: 0, arrivals: 0, onGround: 0 };
  if (!airportCode) return result;
  try {
    // Count only currently spawned aircraft that have flight plans.
    // We iterate over the latest aircraft data (window.lastAircraftData) and check
    // whether each aircraft has an associated flight plan in the flightPlans Map.
    const aircraftData = window.lastAircraftData || {};
    const code = String(airportCode || '').toUpperCase();

    // Precompute airport lat/lng for proximity check (1nm) using px/py when available
    let airportLatLng = null;
    try {
      const apObj = Array.isArray(airportList) ? airportList.find(a => a && String(a.name || '').toUpperCase() === code) : null;
      if (apObj && typeof waypointPositionToLatLng === 'function') airportLatLng = waypointPositionToLatLng(apObj.px, apObj.py);
    } catch (e) { airportLatLng = null; }

    for (const ac of Object.values(aircraftData)) {
      if (!ac) continue;
      try {
        const plan = flightPlans.get(ac.playerName);
        if (!plan) continue;
        if (String(plan.departing || '').toUpperCase() === code) result.departures++;
        if (String(plan.arriving || '').toUpperCase() === code) result.arrivals++;

        // Count on-ground only for aircraft that belong to this airport (departing or arriving)
        const isPlanForThis = (String(plan.departing || '').toUpperCase() === code) || (String(plan.arriving || '').toUpperCase() === code);
        if (isPlanForThis && airportLatLng && (ac.isOnGround || ac.onGround)) {
          const pos = ac.position;
          if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
            const [alat, alng] = apiPositionToLatLng(pos.x, pos.y);
            const distNm = getDistanceNM(airportLatLng[0], airportLatLng[1], alat, alng);
            if (distNm < 2) result.onGround++;
          }
        }
      } catch (e) {
        // ignore malformed entries
      }
    }
  } catch (e) {
    console.warn('countAirportTraffic error', e);
  }
  return result;
}

// Return list of callsigns (or playerNames) that are on-ground at the given airport (within 1 NM)
function getAirportOnGroundList(airportCode, maxCount = 5) {
  const out = [];
  if (!airportCode) return out;
  try {
    const aircraftData = window.lastAircraftData || {};
    const code = String(airportCode || '').toUpperCase();
    let airportLatLng = null;
    try {
      const apObj = Array.isArray(airportList) ? airportList.find(a => a && String(a.name || '').toUpperCase() === code) : null;
      if (apObj && typeof waypointPositionToLatLng === 'function') airportLatLng = waypointPositionToLatLng(apObj.px, apObj.py);
    } catch (e) { airportLatLng = null; }

    for (const ac of Object.values(aircraftData)) {
      if (!ac) continue;
      try {
        const plan = flightPlans.get(ac.playerName);
        if (!plan) continue;
        const isPlanForThis = (String(plan.departing || '').toUpperCase() === code) || (String(plan.arriving || '').toUpperCase() === code);
        if (!isPlanForThis) continue;
        if (!(ac.isOnGround || ac.onGround)) continue;
        const pos = ac.position;
        if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number' || !airportLatLng) continue;
        const [alat, alng] = apiPositionToLatLng(pos.x, pos.y);
        const distNm = getDistanceNM(airportLatLng[0], airportLatLng[1], alat, alng);
        if (distNm < 2) out.push(ac.playerName || ac.callsign || ac.id || 'Unknown');
        if (out.length >= maxCount) break;
      } catch (e) { }
    }
  } catch (e) { }
  // If strict matching found nothing, perform a permissive scan to catch
  // controllers that use non-standard facility/callsign formats (fallback).
  try {
    const isEmpty = (!out.center || out.center.length === 0) && (!out.tower || out.tower.length === 0) && (!out.ground || out.ground.length === 0);
    if (isEmpty) {
      const codeU = String(airportCode || '').toUpperCase();
      const list = Array.isArray(controllersData) ? controllersData : Object.values(controllersData || {});
      for (const ctrl of (list || [])) {
        if (!ctrl) continue;
        try {
          // Prefer the explicit `airport` property for permissive matching
          const airportField = String(ctrl.airport || '').toUpperCase();
          const facility = String(ctrl.facility || ctrl.station || '').toUpperCase();
          const pos = String(ctrl.position || ctrl.pos || '').toUpperCase();
          // Only accept permissive matches when the `airport` field equals the code
          // (ignore callsigns per request)
          if (airportField !== codeU) continue;

          // Classify by explicit position keywords or facility suffixes only
          if (/_CTR$|_CC$/.test(facility) || /CTR|CENTER|\bCC\b/.test(pos)) {
            out.center.push(ctrl);
            continue;
          }
          if (/_TWR$/.test(facility) || /TWR|TOWER/.test(pos)) {
            out.tower.push(ctrl);
            continue;
          }
          if (/_GND$/.test(facility) || /GND|GROUND/.test(pos)) {
            out.ground.push(ctrl);
            continue;
          }
          // Do not default unmatched permissive entries to tower — skip them
        } catch (e) { }
      }
      if ((out.center && out.center.length) || (out.tower && out.tower.length) || (out.ground && out.ground.length)) {
        try { console.warn('[controllers] permissive global fallback used for', airportCode); } catch (e) { }
      }
    }
  } catch (e) { }
  return out;
}

// --- 24PILOT AIRPORT CONTROLLER MAPPINGS ---
// Explicit mapping of centers to the ICAOs they control (user-provided authoritative list)
const CENTER_CONTROLS = {
  'IRCC': ['IRFD', 'IMLR', 'IBLT', 'ITRC', 'IGAR'],
  'IGCC': ['IKFL', 'ITEY'],
  'ISCC': ['ISAU'],
  'IBCC': ['IBTH', 'ISKP'],
  'IOCC': ['ITKO', 'IBRD', 'IDCS'],
  'IPCC': ['IPPH', 'ILKL'],
  'IZCC': ['IZOL', 'IJAF', 'ISCM'],
  'ICCC': ['ILAR', 'IHEN', 'IIAB', 'IBAR', 'IPAP']
};

// Reverse map for quick lookup: airport ICAO -> center code
const AIRPORT_TO_CENTER = (() => {
  const m = {};
  for (const [center, arr] of Object.entries(CENTER_CONTROLS)) {
    for (const a of (arr || [])) m[String(a).toUpperCase()] = center;
  }
  return m;
})();

// Shim for legacy callers: resolve explicit center membership only.
function getAirportAirspace(airportCode) {
  const code = String(airportCode || '').toUpperCase();
  if (!code) return null;
  if (CENTER_CONTROLS && CENTER_CONTROLS[code]) return code;
  if (AIRPORT_TO_CENTER && AIRPORT_TO_CENTER[code]) return AIRPORT_TO_CENTER[code];
  return null;
}

function getAirportIsland(airportCode) {
  const code = String(airportCode || '').toUpperCase();
  if (!code) return null;
  if (typeof airportList !== 'undefined' && Array.isArray(airportList)) {
    const match = airportList.find(ap => ap && ap.name === code);
    if (match && match.island) return match.island;
  }
  if (typeof AIRPORT_ISLAND_MAP !== 'undefined') {
    return AIRPORT_ISLAND_MAP[code] || null;
  }
  return null;
}

// Diagnostic helper: report active centers from the current websocket `controllersData`
window.reportActiveCenters = function () {
  try {
    const list = Array.isArray(controllersData) ? controllersData : Object.values(controllersData || {});
    const centers = new Set();
    for (const ctrl of (list || [])) {
      if (!ctrl) continue;
      const pos = String(ctrl.position || '').toUpperCase();
      const facility = String(ctrl.airport || ctrl.facility || ctrl.station || '').toUpperCase();
      const callsign = String(ctrl.callsign || '').toUpperCase();
      // Identify center controllers
      if (pos.includes('CTR') || pos.includes('CENTER') || pos === 'CC' || /_CC$/.test(facility) || /_CC$/.test(callsign)) {
        // Try to normalize to our center code mapping via facility code
        const facilityCode = (facility.match(/[A-Z]{3,4}/) || [null])[0];
        const centerCode = facilityCode ? (AIRPORT_TO_CENTER[facilityCode] || (CENTER_CONTROLS && CENTER_CONTROLS[facilityCode] ? facilityCode : null)) : (AIRPORT_TO_CENTER[facility] || null) || facility || callsign;
        centers.add(centerCode || facility || callsign || 'UNKNOWN');
      }
    }
    const arr = Array.from(centers).filter(Boolean);
    // reportActiveCenters: active center codes computed
    return arr;
  } catch (e) { return []; }
};

// Diagnostic helper: print current controllers in a readable table
window.logCurrentControllers = function () {
  try {
    const list = Array.isArray(controllersData) ? controllersData : Object.values(controllersData || {});

    const groups = { TOWER: [], GROUND: [], CENTER: [], APPROACH: [], OTHER: [] };

    for (const c of (list || [])) {
      if (!c) continue;
      const callsign = String(c?.callsign || c?.callsignId || c?.name || '').toUpperCase();
      const position = String(c?.position || c?.pos || '').toUpperCase();
      const facility = String(c?.airport || c?.facility || c?.station || '').toUpperCase();
      const freq = String(c?.frequency || c?.freq || c?.frequencyText || '') || '';
      const user = String(c?.user || c?.username || c?.discord || c?.editor || '') || '';
      const online = Number(c?.secondsOnline || c?.timeOnline || c?.duration || c?.time || 0) || 0;

      // Determine type heuristically
      let type = 'OTHER';
      if (position.includes('TWR') || /_TWR$/.test(facility) || /_TWR$/.test(callsign) || position === 'TOWER') type = 'TOWER';
      else if (position.includes('GND') || /_GND$/.test(facility) || /_GND$/.test(callsign) || position === 'GROUND') type = 'GROUND';
      else if (position.includes('CTR') || position.includes('CENTER') || position === 'CC' || /_CC$/.test(facility) || /_CC$/.test(callsign)) type = 'CENTER';
      else if (position.includes('APP') || position.includes('APPROACH')) type = 'APPROACH';

      const row = { callsign, position, facility, freq, user, online };
      groups[type].push(row);
    }

    const total = Object.values(groups).reduce((s, a) => s + a.length, 0);
    // grouped controller totals (silent)
    // Print grouped tables for easy inspection (left available via function return)
    // for (const key of ['CENTER','TOWER','GROUND','APPROACH','OTHER']) {
    //   const arr = groups[key];
    //   if (!arr || arr.length === 0) continue;
    //   console.groupCollapsed(`[controllers] ${key} (${arr.length})`);
    //   console.table(arr);
    //   console.groupEnd();
    // }

    // Also return the grouped object for programmatic use
    return groups;
  } catch (e) { console.warn('logCurrentControllers failed', e); return []; }
};

// Log active controllers in simplified callsign format:
// - Center: reported as center code (e.g. IRCC)
// - Tower/Ground: ICAO_POS (e.g. IRFD_TWR, IRFD_GND)
window.listActiveControllersFormatted = function () {
  try {
    const list = Array.isArray(controllersData) ? controllersData : Object.values(controllersData || {});
    const centers = new Set();
    const towers = new Set();
    const grounds = new Set();

    for (const ctrl of (list || [])) {
      if (!ctrl) continue;
      // Consider a controller "active" if it has any identifying/owner field.
      // Older datasets sometimes use `user`/`username`/`discord`/`name` instead of `holder`.
      const hasHolder = Boolean(
        (typeof ctrl.holder !== 'undefined' && ctrl.holder !== null && String(ctrl.holder).trim() !== '') ||
        (typeof ctrl.user !== 'undefined' && ctrl.user !== null && String(ctrl.user).trim() !== '') ||
        (typeof ctrl.username !== 'undefined' && ctrl.username !== null && String(ctrl.username).trim() !== '') ||
        (typeof ctrl.discord !== 'undefined' && ctrl.discord !== null && String(ctrl.discord).trim() !== '') ||
        (typeof ctrl.name !== 'undefined' && ctrl.name !== null && String(ctrl.name).trim() !== '')
      );
      const hasIdent = Boolean(ctrl.callsign || ctrl.position || ctrl.airport || ctrl.facility || ctrl.station || ctrl.user || ctrl.username || ctrl.discord || ctrl.name);
      if (!hasHolder && !hasIdent) continue;

      const facility = String(ctrl.airport || ctrl.facility || ctrl.station || '').toUpperCase();
      const callsign = String(ctrl.callsign || '').toUpperCase();
      const pos = String(ctrl.position || ctrl.pos || '').toUpperCase();
      const facilityCode = (facility.match(/[A-Z]{3,4}/) || [null])[0];

      // Center detection
      const posIsCenter = (pos.includes('CTR') || pos.includes('CENTER') || pos === 'CC' || /_CC$/.test(facility) || /_CC$/.test(callsign) || /_CTR$/.test(callsign));
      let centerCode = null;
      try {
        const m = callsign.match(/^([A-Z]{3,4})_(?:CTR|CC)$/);
        if (m && m[1]) {
          centerCode = AIRPORT_TO_CENTER[m[1]] || (CENTER_CONTROLS && CENTER_CONTROLS[m[1]] ? m[1] : null) || (m[1] + 'CC');
        }
      } catch (e) { }
      if (!centerCode) {
        centerCode = AIRPORT_TO_CENTER[facilityCode] || (CENTER_CONTROLS && CENTER_CONTROLS[facilityCode] ? facilityCode : null) || null;
      }
      if (posIsCenter && centerCode && hasHolder) centers.add(centerCode);

      // Tower detection
      const towerMatch = callsign.match(/^([A-Z]{3,4})_TWR/) || facility.match(/([A-Z]{3,4})_TWR/);
      if (pos.includes('TWR') || /\bTWR\b/.test(pos) || /_TWR$/.test(callsign) || /_TWR$/.test(facility) || towerMatch) {
        const icao = (towerMatch && towerMatch[1]) || facilityCode || (callsign.match(/^([A-Z]{3,4})_TWR/) || [null])[1];
        if (icao && hasHolder) towers.add(`${icao}_TWR`);
      }

      // Ground detection
      const groundMatch = callsign.match(/^([A-Z]{3,4})_GND/) || facility.match(/([A-Z]{3,4})_GND/);
      if (pos.includes('GND') || /\bGND\b/.test(pos) || /_GND$/.test(callsign) || /_GND$/.test(facility) || groundMatch) {
        const icao = (groundMatch && groundMatch[1]) || facilityCode || (callsign.match(/^([A-Z]{3,4})_GND/) || [null])[1];
        if (icao && hasHolder) grounds.add(`${icao}_GND`);
      }
    }

    const cArr = Array.from(centers).sort();
    const tArr = Array.from(towers).sort();
    const gArr = Array.from(grounds).sort();

    console.log('Active centers:', cArr.length ? cArr.join(', ') : '—');
    console.log('Active towers:', tArr.length ? tArr.join(', ') : '—');
    console.log('Active grounds:', gArr.length ? gArr.join(', ') : '—');
    return { centers: cArr, towers: tArr, grounds: gArr };
  } catch (e) {
    console.warn('listActiveControllersFormatted failed', e);
    return null;
  }
};

// Debug helper: explain which controllers match a given airport and why
window.debugAirportMatches = function (icao) {
  try {
    const codeU = String(icao || '').toUpperCase();
    if (!codeU || codeU.length < 3) { console.warn('Provide a valid ICAO'); return []; }
    const list = Array.isArray(controllersData) ? controllersData : Object.values(controllersData || {});
    const centerForAirport = AIRPORT_TO_CENTER[codeU] || (CENTER_CONTROLS && CENTER_CONTROLS[codeU] ? codeU : null);
    const matches = [];
    for (const ctrl of (list || [])) {
      if (!ctrl) continue;
      const callsign = String(ctrl.callsign || '').toUpperCase();
      const facility = String(ctrl.airport || ctrl.facility || ctrl.station || '').toUpperCase();
      const pos = String(ctrl.position || '').toUpperCase();
      const posShort = pos ? pos.charAt(0) : '';

      const reasons = [];
      // tower check
      if (facility === codeU) reasons.push('facility exact match');
      if (callsign === `${codeU}_TWR`) reasons.push('callsign exact _TWR');
      if (/(_TWR|\bTWR\b)/.test(pos) || posShort === 'T') reasons.push('position indicates TWR');

      // ground check
      if (callsign === `${codeU}_GND`) reasons.push('callsign exact _GND');
      if (/(_GND|\bGND\b|\bGRD\b)/.test(pos) || posShort === 'G') reasons.push('position indicates GND');

      // center check
      if (/CTR|CENTER|\bCC\b/.test(pos) || /_CC$/.test(facility) || /_CC$/.test(callsign)) {
        const facilityCode = (facility.match(/[A-Z]{3,4}/) || [null])[0];
        const facilityCenter = facilityCode ? (AIRPORT_TO_CENTER[facilityCode] || (CENTER_CONTROLS && CENTER_CONTROLS[facilityCode] ? facilityCode : null)) : null;
        if (facility === codeU) reasons.push('facility equals airport (center?)');
        if (facilityCenter && centerForAirport && facilityCenter === centerForAirport) reasons.push('facility belongs to same mapped center');
      }

      if (reasons.length) matches.push({ callsign, facility, position: pos, reasons });
    }
    return matches;
  } catch (e) { return []; }
};

function getAirportFrequencies(airportCode) {
  if (!airportCode || typeof FREQ_LIST === 'undefined') return [];
  const code = String(airportCode).toUpperCase();
  const entries = [];
  const seen = new Set();

  const addFreq = (freqCode) => {
    if (!freqCode || seen.has(freqCode)) return;
    const value = FREQ_LIST[freqCode];
    if (!value) return;
    seen.add(freqCode);
    entries.push({ code: freqCode, value });
  };

  const island = getAirportIsland(code);
  if (island && typeof CENTER_FREQUENCIES !== 'undefined') {
    const centerCode = CENTER_FREQUENCIES[island];
    if (centerCode) addFreq(centerCode);
  }

  if (typeof AIRPORT_FREQUENCY_ASSIGNMENTS !== 'undefined') {
    const specific = AIRPORT_FREQUENCY_ASSIGNMENTS[code];
    if (Array.isArray(specific)) {
      specific.forEach(addFreq);
    }
  }

  return entries;
}

// Return status bits for an airport: center, atis, tower, ground
function getAirportStatus(airportCode) {
  const codeU = String(airportCode || '').toUpperCase();
  let center = false, atis = false, tower = false, ground = false;
  try {
    // Use the grouped controller finder for accurate matching
    const matches = getControllersForAirport(codeU);
    center = Array.isArray(matches.center) && matches.center.length > 0;

    // Tower should only be considered active if an explicit tower controller exists
    // If center controllers are present for this airport's airspace, prefer center unless
    // there is an explicit ICAO_TWR controller (exact callsign/facility match)
    if (Array.isArray(matches.tower) && matches.tower.length > 0) {
      if (!center) {
        tower = true;
      } else {
        // center present -> only enable tower if any tower ctrl is an exact ICAO_TWR match
        const hasExplicitTwr = matches.tower.some(ctrl => {
          try {
            const callsignU = String(ctrl.callsign || '').toUpperCase();
            const facilityU = String(ctrl.airport || ctrl.facility || ctrl.station || '').toUpperCase();
            if (callsignU === `${codeU}_TWR` || facilityU === `${codeU}_TWR`) return true;
            // also accept exact position label equal to 'TOWER' with matching facility
            const posU = String(ctrl.position || '').toUpperCase();
            if (posU === 'TOWER' && facilityU === codeU) return true;
          } catch (e) { }
          return false;
        });
        tower = Boolean(hasExplicitTwr);
      }
    }

    // Ground: allow if explicit ground controllers exist (exact facility/callsign matching handled in getControllersForAirport)
    ground = Array.isArray(matches.ground) && matches.ground.length > 0;

    if (Array.isArray(atisData)) {
      atis = atisData.some(a => {
        try {
          return String(a.icao || a.code || a.ident || a.airport || '').toUpperCase() === codeU;
        } catch (e) { return false; }
      });
    } else if (atisData && typeof atisData === 'object') {
      atis = Boolean(atisData[codeU] || atisData[codeU.toLowerCase()]);
    }
  } catch (e) {
    // ignore
  }
  return { center, atis, tower, ground };
}

// Return active controllers grouped by position for an airport/airspace
function getControllersForAirport(airportCode) {
  return computeControllersForAirport(airportCode);
}

// Strict per-airport controller matcher that returns exact matching controller objects
function computeControllersForAirport(airportCode) {
  const codeU = String(airportCode || '').toUpperCase();
  const centerForAirport = AIRPORT_TO_CENTER[codeU] || (CENTER_CONTROLS && CENTER_CONTROLS[codeU] ? codeU : null);
  const knownCenters = new Set(Object.keys(CENTER_CONTROLS || {}));
  const out = { center: [], tower: [], ground: [] };
  try {
    const list = Array.isArray(controllersData) ? controllersData : Object.values(controllersData || {});

    const isExactFacilityMatch = (facility, code) => {
      if (!facility || !code) return false;
      if (facility === code) return true;
      // tokenized split on non-alphanum
      const toks = facility.split(/[^A-Z0-9]+/).filter(Boolean);
      return toks.includes(code);
    };

    for (const ctrl of (list || [])) {
      if (!ctrl) continue;
      // Determine basic flags for this controller object
      const onlineSeconds = Number(ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time || 0) || 0;
      const hasHolder = (typeof ctrl.holder !== 'undefined' && ctrl.holder !== null && String(ctrl.holder).trim() !== '');
      const hasIdent = Boolean(ctrl.callsign || ctrl.position || ctrl.airport || ctrl.facility || ctrl.station || ctrl.user || ctrl.username || ctrl.discord || ctrl.name);
      const facility = String(ctrl.airport || ctrl.facility || ctrl.station || '').toUpperCase();
      const callsign = String(ctrl.callsign || '').toUpperCase();
      const pos = String(ctrl.position || ctrl.pos || '').toUpperCase();
      const posShort = pos ? pos.charAt(0) : '';

      if (window.__AP_DEBUG) {
        try {
          console.log('[AP_DEBUG] controller', { facility, callsign, pos, holder: ctrl.holder, codeU, centerForAirport });
        } catch (e) { }
      }

      // Prefer center detection first. A controller can be a center if any of:
      // - pos indicates CTR/CENTER/CC
      // - facility or callsign directly references the center code
      // - the facility airport maps to the same center for this airport
      const posIsCenter = (pos.includes('CTR') || pos.includes('CENTER') || pos === 'CC' || /_CC$/.test(facility) || /_CC$/.test(callsign) || /\bCC\b/.test(pos));
      // Also treat callsigns like 'IRFD_CTR' or 'IRFD_CC' as center references
      let callsignFacilityCode = null;
      try {
        const m = callsign.match(/^([A-Z]{3,4})_(?:CTR|CC)$/);
        if (m && m[1]) callsignFacilityCode = m[1];
      } catch (e) { }
      const facilityCode = (facility.match(/[A-Z]{3,4}/) || [null])[0];
      const facilityCenter = facilityCode ? (AIRPORT_TO_CENTER[facilityCode] || (CENTER_CONTROLS && CENTER_CONTROLS[facilityCode] ? facilityCode : null)) : null;
      // Tighten center-reference detection: only accept explicit center indicators
      // (callsign suffix _CTR/_CC, facility equal to center code, or a facility suffix
      // that clearly maps back to the same center). Avoid permissive substring matches.
      const callsignRefsCenter = Boolean(centerForAirport && callsign && (
        /_(?:CTR|CC)$/.test(callsign) ||
        callsign === centerForAirport ||
        // If callsign references a member-airport with _CTR/_CC, ensure that
        // that member airport maps to the same centerForAirport.
        (callsignFacilityCode && ((AIRPORT_TO_CENTER[callsignFacilityCode] || (CENTER_CONTROLS && CENTER_CONTROLS[callsignFacilityCode] ? callsignFacilityCode : null)) === centerForAirport))
      ));

      let facilityMatchesCenterCode = false;
      if (centerForAirport && facility) {
        if (facility === centerForAirport) facilityMatchesCenterCode = true;
        // direct explicit facility suffixes like IRFD_CTR or IRFD_CC -> check mapping
        else {
          const mFac = facility.match(/^([A-Z]{3,4})_(CTR|CC|STAT)$/);
          if (mFac && mFac[1]) {
            const mapped = AIRPORT_TO_CENTER[mFac[1]] || (CENTER_CONTROLS && CENTER_CONTROLS[mFac[1]] ? mFac[1] : null);
            if (mapped === centerForAirport) facilityMatchesCenterCode = true;
          }
          // also accept facility exactly like IRCC_CTR or IRCC_STAT where prefix equals center code
          if (facility === `${centerForAirport}_CTR` || facility === `${centerForAirport}_CC` || facility === `${centerForAirport}_STAT`) facilityMatchesCenterCode = true;
        }
      }
      // Only classify as center if the controller explicitly appears to be a center (position/callsign/facility indicating CTR/CC)
      if (centerForAirport && knownCenters.has(centerForAirport) && (posIsCenter || callsignRefsCenter || facilityMatchesCenterCode)) {
        const allowActive = window.__AP_STRICT_CONTROLLERS ? hasHolder : (hasHolder || hasIdent || onlineSeconds > 0);
        if (allowActive) out.center.push(ctrl);
        continue;
      }

      // Tower: require explicit tower indication (callsign suffix or facility suffix), or T position when facility matches airport
      if (callsign === `${codeU}_TWR` || /_TWR$/.test(facility) || ((/\bTWR\b/.test(pos) || posShort === 'T') && isExactFacilityMatch(facility, codeU)) || ((/\bTWR\b/.test(pos) || posShort === 'T') && callsign.startsWith(codeU))) {
        // avoid classifying a center as tower
        if (!posIsCenter) {
          const allowActive = window.__AP_STRICT_CONTROLLERS ? hasHolder : (hasHolder || hasIdent || onlineSeconds > 0);
          if (allowActive) out.tower.push(ctrl);
          continue;
        }
      }

      // Ground: require explicit ground indication or position and facility matches
      if (callsign === `${codeU}_GND` || /_GND$/.test(facility) || ((/\bGND\b|\bGRD\b/.test(pos) || posShort === 'G') && isExactFacilityMatch(facility, codeU))) {
        if (!posIsCenter) {
          const allowActive = window.__AP_STRICT_CONTROLLERS ? hasHolder : (hasHolder || hasIdent || onlineSeconds > 0);
          if (allowActive) out.ground.push(ctrl);
          continue;
        }
      }
    }
  } catch (e) { }
  return out;
}

function formatHhMmFromSeconds(seconds) {
  const n = Number(seconds);
  if (!isFinite(n) || n <= 0) return '--:--';
  const mins = Math.floor(n / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Populate the airport sidebar with ATIS, controllers and traffic counts.
 * @param {string} airportCode
 * @param {string} airportName
 */

function updateAirportSidebarData(airportCode, airportName) {
  const nameEl = document.getElementById('airport-name');
  const codeEl = document.getElementById('airport-code');
  const atisEl = document.getElementById('airport-atis');
  const controllersEl = document.getElementById('airport-controllers');
  const depEl = document.getElementById('airport-departures');
  const arrEl = document.getElementById('airport-arrivals');
  const freqEl = document.getElementById('airport-frequencies');
  const runwaysEl = document.getElementById('airport-runways');

  if (nameEl) nameEl.textContent = airportName || airportCode || 'Unknown Airport';
  if (codeEl) codeEl.textContent = airportCode || '';

  // Traffic counts
  const counts = countAirportTraffic(airportCode);
  if (depEl) depEl.textContent = String(counts.departures);
  if (arrEl) arrEl.textContent = String(counts.arrivals);

  if (freqEl) {
    freqEl.innerHTML = '';
    const freqList = getAirportFrequencies(airportCode);
    if (freqList.length === 0) {
      freqEl.textContent = 'No published frequencies';
    } else {
      freqList.forEach(({ code, value }) => {
        const row = document.createElement('div');
        row.className = 'airport-frequency-row';
        const label = document.createElement('strong');
        label.textContent = code;
        label.style.marginRight = '6px';
        const val = document.createElement('span');
        val.textContent = value;
        row.appendChild(label);
        row.appendChild(val);
        freqEl.appendChild(row);
      });
    }
  }

  if (runwaysEl) {
    runwaysEl.innerHTML = '';
    const airport = (window.airportList || airportList || []).find(a => a.name === airportCode);
    if (!airport || !airport.runways || airport.runways.length === 0) {
      runwaysEl.textContent = 'No runway data';
    } else {
      airport.runways.forEach(runway => {
        const row = document.createElement('div');
        row.className = 'airport-runway-row';
        const name = document.createElement('strong');
        name.textContent = runway.name;
        name.style.marginRight = '6px';
        const length = document.createElement('span');
        length.textContent = `${runway.length}m`;
        length.style.marginRight = '6px';
        const heading = document.createElement('span');
        heading.textContent = `${runway.heading}°`;
        row.appendChild(name);
        row.appendChild(length);
        row.appendChild(heading);
        if (runway.locFreq) {
          const loc = document.createElement('span');
          loc.textContent = `LOC: ${runway.locFreq}`;
          loc.style.marginLeft = '12px';
          row.appendChild(loc);
        }
        if (runway.glideslope) {
          const gs = document.createElement('span');
          gs.textContent = `GS: ${runway.glideslope}`;
          gs.style.marginLeft = '6px';
          row.appendChild(gs);
        }
        runwaysEl.appendChild(row);
      });
    }
  }

  // ATIS lookup (try a few common property names) and beautify output
  try {
    if (atisEl) atisEl.innerHTML = '';
    const codeU = String(airportCode || '').toUpperCase();
    const appendNoAtis = () => {
      if (atisEl) {
        const span = document.createElement('div');
        span.textContent = 'No ATIS available';
        atisEl.appendChild(span);
      }
    };

    let matches = [];

    // If atisData is an array, try exact field matches first
    if (Array.isArray(atisData)) {
      matches = atisData.filter(a => a && (
        String(a.icao || a.code || a.ident || a.station || a.airport || '').toUpperCase() === codeU
      ));

      // If none found, try substring search across the serialized object
      if (matches.length === 0) {
        matches = atisData.filter(a => {
          try {
            return JSON.stringify(a).toUpperCase().includes(codeU);
          } catch (e) {
            return false;
          }
        });
      }
    } else if (atisData && typeof atisData === 'object') {
      // If atisData is an object keyed by airport codes or similar
      const direct = atisData[codeU] || atisData[codeU.toLowerCase()] || atisData[airportCode];
      if (direct) {
        matches = [direct];
      } else {
        // Search values for potential matches
        matches = Object.values(atisData).filter(a => {
          try {
            return JSON.stringify(a).toUpperCase().includes(codeU);
          } catch (e) {
            return false;
          }
        });
      }
    } else if (typeof atisData === 'string') {
      if (atisData.toUpperCase().includes(codeU)) matches = [atisData];
    }

    if (matches.length === 0) {
      appendNoAtis();
      // Clear editor placeholder when no ATIS
      try {
        const ph = document.getElementById('atis-editor-placeholder');
        if (ph) ph.textContent = '(none)';
      } catch (e) { }
    } else {
      // Fill the Editor placeholder with the editor from the first match if present
      try {
        const first = matches[0];
        let editorVal = first && (first.editor || first.edited_by || first.editor_name || first.author || first.by || first.owner);
        // Try nested places
        if (!editorVal && first && first.message && typeof first.message === 'object') {
          editorVal = first.message.editor || first.message.author || null;
        }
        const ph = document.getElementById('atis-editor-placeholder');
        if (ph) ph.textContent = editorVal ? String(editorVal) : '(none)';
      } catch (e) {
        // ignore
      }

      // Render all matches
      matches.forEach(m => {
        const block = beautifyAtis(m);
        if (atisEl) atisEl.appendChild(block);
      });
    }
  } catch (e) {
    console.warn('updateAirportSidebarData: atis lookup failed', e);
    if (atisEl) atisEl.textContent = 'N/A';
  }

  // Controllers
  if (controllersEl) controllersEl.innerHTML = '';
  try {
    const controllersList = Array.isArray(controllersData) ? controllersData : Object.values(controllersData || {});
    let foundAny = false;
    const code = String(airportCode || '').toUpperCase();
    for (const ctrl of controllersList) {
      if (!ctrl) continue;
      // Determine if this controller should be considered "active" for display
      const hasHolder = Boolean((typeof ctrl.holder !== 'undefined' && ctrl.holder !== null && String(ctrl.holder).trim() !== '') || (typeof ctrl.user !== 'undefined' && ctrl.user !== null && String(ctrl.user).trim() !== '') || (typeof ctrl.username !== 'undefined' && ctrl.username !== null && String(ctrl.username).trim() !== '') || (typeof ctrl.discord !== 'undefined' && ctrl.discord !== null && String(ctrl.discord).trim() !== '') || (typeof ctrl.name !== 'undefined' && ctrl.name !== null && String(ctrl.name).trim() !== ''));
      const hasIdent = Boolean(ctrl.callsign || ctrl.position || ctrl.airport || ctrl.facility || ctrl.station);
      const onlineSeconds = Number(ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time || 0) || 0;
      const allowActive = window.__AP_STRICT_CONTROLLERS ? hasHolder : (hasHolder || hasIdent || onlineSeconds > 0);
      if (!allowActive) continue;

      // Primary airport code comes from ctrl.airport; fallback to ctrl.facility for compatibility
      const facilityRaw = String(ctrl.airport || ctrl.facility || '').toUpperCase();
      if (!facilityRaw) continue;

      let match = false;
      // If facility looks like an ICAO (3-5 alnum chars), compare equality
      if (/^[A-Z0-9]{3,5}$/.test(facilityRaw)) {
        match = facilityRaw === code;
      } else if (facilityRaw.includes('-') || facilityRaw.includes(' ') || facilityRaw.includes('/')) {
        // Composite sector strings: allow includes
        match = facilityRaw.includes(code);
      } else {
        // Fallback to equality
        match = facilityRaw === code;
      }

      if (match) {
        foundAny = true;
        const div = document.createElement('div');
        div.className = 'controller-item';
        // Prefer holder but fall back to user/username/discord/name fields
        const holder = String(ctrl.holder || ctrl.user || ctrl.username || ctrl.discord || ctrl.name || 'Controller');
        const position = String(ctrl.position || ctrl.pos || '');
        const label = `${holder} - ${position}`;
        div.textContent = label;
        controllersEl.appendChild(div);
      }
    }
    if (!foundAny && controllersEl) {
      controllersEl.textContent = 'No controllers online';
    }
  } catch (e) {
    console.warn('updateAirportSidebarData: controllers render failed', e);
    if (controllersEl) controllersEl.textContent = 'No controllers online';
  }
}

/**
 * Create a DOM fragment that displays ATIS information in a readable format.
 * Accepts either a string or an object payload and handles common fields.
 */
function beautifyAtis(found) {
  const container = document.createElement('div');
  container.className = 'atis-block';
  container.style.filter = 'grayscale(1)';
  container.style.color = '#ccc';

  // Helper to create rows
  const addRow = (label, value) => {
    const row = document.createElement('div');
    row.style.marginBottom = '6px';
    const strong = document.createElement('strong');
    strong.textContent = label + ': ';
    strong.style.marginRight = '6px';
    strong.style.color = '#ddd';
    row.appendChild(strong);
    const span = document.createElement('span');
    span.textContent = value;
    span.style.color = '#aaa';
    row.appendChild(span);
    container.appendChild(row);
  };

  // If it's a plain string, split into lines
  if (typeof found === 'string') {
    found.split('\n').forEach(line => {
      const p = document.createElement('div');
      p.textContent = line.trim();
      container.appendChild(p);
    });
    return container;
  }

  // Helper: try to discover an array of lines in common shapes
  const extractLinesArray = (obj) => {
    if (!obj || typeof obj !== 'object') return null;

    // Common direct keys
    const directKeys = ['lines', 'message_lines', 'text_lines', 'body_lines', 'lines_array', 'atis_lines'];
    for (const k of directKeys) {
      if (Array.isArray(obj[k])) return obj[k];
      if (typeof obj[k] === 'string') return String(obj[k]).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    }

    // If atis text is an array
    if (Array.isArray(obj.atis)) return obj.atis;
    if (Array.isArray(obj.text)) return obj.text;
    if (Array.isArray(obj.message)) return obj.message;

    // Nested shapes: check common nested containers
    const nestedPaths = ['message', 'body', 'data', 'payload'];
    for (const p of nestedPaths) {
      const nested = obj[p];
      if (!nested) continue;
      if (Array.isArray(nested)) return nested;
      if (typeof nested === 'string') return String(nested).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (nested && typeof nested === 'object') {
        for (const k of directKeys) {
          if (Array.isArray(nested[k])) return nested[k];
          if (typeof nested[k] === 'string') return String(nested[k]).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        }
      }
    }

    // Heuristic: find first array-of-strings anywhere at first level
    for (const v of Object.values(obj)) {
      if (Array.isArray(v) && v.every(x => typeof x === 'string')) return v;
    }

    return null;
  };

  // Common fields to surface (if present)
  const freq = found.frequency || found.freq || found.frequency_hz || found.freq_mhz;
  const atisText = found.text || found.atis || found.atistext || found.message || (typeof found.body === 'string' ? found.body : null) || null;
  const linesArray = extractLinesArray(found);
  const time = found.time || found.updated || found.timestamp || found.issued;
  const altimeter = found.altimeter || found.qnh || found.pressure;
  const wind = found.wind || found.wind_dir || found.wind_info;
  const visibility = found.visibility || found.vis;
  const temp = found.temperature || found.temp;
  const runways = found.runways || found.rwys || found.runway || found.rwy;
  const chartLink = found.chart || found.chart_link || found.chart_url || found.chartlink || found.link || (found.charts && found.charts[0]);

  if (freq) addRow('Frequency', String(freq));
  if (time) addRow('Time', String(time));
  if (altimeter) addRow('Altimeter', String(altimeter));
  if (wind) addRow('Wind', String(wind));
  if (visibility) addRow('Visibility', String(visibility));
  if (temp) addRow('Temperature', String(temp));
  if (runways) addRow('Runways', Array.isArray(runways) ? runways.join(', ') : String(runways));

  if (chartLink) {
    const row = document.createElement('div');
    row.style.marginBottom = '6px';
    const strong = document.createElement('strong');
    strong.textContent = 'Chart: ';
    strong.style.marginRight = '6px';
    row.appendChild(strong);
    const link = document.createElement('a');
    link.href = String(chartLink);
    link.textContent = 'View Chart';
    link.target = '_blank';
    link.style.color = '#aaa';
    link.style.textDecoration = 'underline';
    row.appendChild(link);
    container.appendChild(row);
  }

  if (linesArray && linesArray.length > 0) {
    const msgWrap = document.createElement('div');
    msgWrap.style.marginTop = '8px';
    linesArray.forEach(line => {
      const p = document.createElement('div');
      p.textContent = String(line).trim();
      msgWrap.appendChild(p);
    });
    container.appendChild(msgWrap);
  } else if (atisText) {
    // Break message into paragraphs for readability
    const lines = String(atisText).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const msgWrap = document.createElement('div');
    msgWrap.style.marginTop = '8px';
    lines.forEach(line => {
      const p = document.createElement('div');
      p.textContent = line;
      msgWrap.appendChild(p);
    });
    container.appendChild(msgWrap);
  } else {
    // If no recognizable fields, show a pretty-printed JSON fallback
    const pre = document.createElement('pre');
    pre.style.whiteSpace = 'pre-wrap';
    try {
      pre.textContent = JSON.stringify(found, null, 2);
    } catch (e) {
      pre.textContent = String(found);
    }
    container.appendChild(pre);
  }

  return container;
}

/**
 * Creates the base hover box component for airport hover interactions.
 * @param {string} type - The type of hover (e.g., 'default', 'atis') to adjust size.
 * @returns {string} HTML string for the hover box.
 */
function createAirportHoverBox(type = 'default') {
  console.log('Creating airport hover box for type:', type);
  // Adjust height multiplier based on type; ATIS might need more space
  const heightMultiplier = type === 'atis' ? 4 : 3;

  return `
    <div class="airport-hover-box" style="
      position: absolute;
      top: 100%;
      left: 0;
      width: 100%;
      height: ${heightMultiplier * 100}%;
      background: #2a2a2a; /* Darker solid background */
      padding: 10px;
      border-radius: 6px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.7);
      z-index: 1000;
      display: none;
    ">
      <div class="hover-layout" style="
        display: flex;
        height: 100%;
        width: 100%;
      ">
        <div class="left-column" style="flex: 1;">Hover Box Test</div>
        <div class="center-column" style="flex: 1; /* Content will go here */"></div>
        <div class="right-column" style="flex: 1; /* Content will go here */"></div>
      </div>
    </div>
  `;
}

async function plotAircraft(data) {
  const callsigns = Object.keys(data);
  const activeSet = new Set(callsigns);

  // Helper: robustly resolve flight plan for an aircraft using the same logic everywhere
  function resolveFlightPlanForAircraft(ac) {
    if (!ac) return null;
    const keysToTry = [ac.playerName, ac.pilot, ac.player, ac.callsign, ac.callsign_raw, ac.callsignRaw].filter(Boolean);
    for (const k of keysToTry) {
      const p = flightPlans.get(k);
      if (p) return p;
    }

    const targetCalls = (ac.callsign || ac.callsign_raw || ac.flight || ac.flightNumber || '').toString().toUpperCase();
    if (targetCalls) {
      for (const [, plan] of flightPlans.entries()) {
        const planCalls = String(plan.callsign || plan.flight || plan.flightNumber || plan.callsign_raw || '').toUpperCase();
        if (planCalls && planCalls === targetCalls) return plan;
      }
    }

    if (ac.flightPlan && (ac.flightPlan.departure || ac.flightPlan.departing || ac.flightPlan.dep || ac.flightPlan.from)) return ac.flightPlan;

    if (ac.departure || ac.arrival || ac.dep || ac.arr) {
      return {
        departure: ac.departure || ac.dep || ac.origin || null,
        arrival: ac.arrival || ac.arr || ac.dest || null,
        callsign: ac.callsign || ac.callsign_raw || null,
        aircraft: ac.type || ac.aircraftType || null
      };
    }

    return null;
  }

  // Helper: sanitize / convert ingame callsign into a nicer display callsign
  function filterIngameCallsign(ingameCallsign, aircraftType) {
    if (!ingameCallsign) return '';
    const s = String(ingameCallsign).trim();
    const icaoPlusDigits = /^[A-Z]{3,4}\d{3,4}$/i;
    const regUS = /^N\d{3,5}$/i;
    const regUK = /^[A-Z]-[A-Z]{4}$/i;
    if (icaoPlusDigits.test(s) || regUS.test(s) || regUK.test(s)) return s.toUpperCase();

    const textMatch = s.match(/^([A-Za-z]+)/);
    const digitsMatch = s.match(/(\d{1,})$/);
    const prefix = textMatch ? textMatch[1] : null;
    const trailing = digitsMatch ? digitsMatch[1] : null;

    if (prefix && typeof window.AIRLINE_MAP !== 'undefined') {
      const prefixLower = prefix.toLowerCase();
      for (const [_, airlineData] of Object.entries(window.AIRLINE_MAP)) {
        const ingameVal = (airlineData.ingame || '').toLowerCase();
        if (!ingameVal) continue;
        if (ingameVal === prefixLower || ingameVal.includes(prefixLower) || prefixLower.includes(ingameVal)) {
          const finalDigits = trailing ? String(trailing).padStart(4, '0') : (Math.floor(Math.random() * 9000) + 1000).toString();
          return `${airlineData.icao}${finalDigits}`;
        }
      }
    }

    if (regUS.test(s) || regUK.test(s)) return s.toUpperCase();

    // If not an airliner by type, generate a plausible registration-like string
    const isAirliner = (function (t) {
      if (!t) return false;
      const up = String(t).toUpperCase();
      return /A32|A33|A38|B73|B74|B75|B77|B78|B79|B74|B737|B738|B747|B777|B787/.test(up);
    })(aircraftType);
    if (!isAirliner) {
      // simple GA reg fallback
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      let reg = 'N';
      for (let i = 0; i < 5; i++) reg += letters[Math.floor(Math.random() * letters.length)];
      return reg;
    }

    if (prefix) return `${prefix.toUpperCase()}${(trailing ? String(trailing).padStart(4, '0') : (Math.floor(Math.random() * 9000) + 1000))}`;
    // final fallback
    const gen = ['BAW', 'AAL', 'DAL', 'UAL', 'SWA', 'AFR', 'DLH'];
    return `${gen[Math.floor(Math.random() * gen.length)]}${Math.floor(Math.random() * 9000) + 1000}`;
  }

  for (const oldCallsign of aircraftMarkers.keys()) {
    if (!activeSet.has(oldCallsign)) {
      map.removeLayer(aircraftMarkers.get(oldCallsign));
      aircraftMarkers.delete(oldCallsign);

      if (aircraftUpdateIntervals.has(oldCallsign)) {
        clearInterval(aircraftUpdateIntervals.get(oldCallsign));
        aircraftUpdateIntervals.delete(oldCallsign);
      }

      if (aircraftTrailLayers.has(oldCallsign)) {
        map.removeLayer(aircraftTrailLayers.get(oldCallsign));
        aircraftTrailLayers.delete(oldCallsign);
      }
      aircraftTrailVisible.delete(oldCallsign);
    }
  }

  for (const callsign of callsigns) {
    const ac = data[callsign];
    // Ensure these per-aircraft variables exist early to avoid TDZ/initialization errors
    let labelCallsign = ac.callsign || callsign || '';
    let radio = '';
    if (!ac.position) continue;
    const [lat, lng] = apiPositionToLatLng(ac.position.x, ac.position.y);
    const heading = ac.heading || 0;

    if (aircraftMarkers.has(callsign)) {
      const marker = aircraftMarkers.get(callsign);
      marker.setLatLng([lat, lng]);
      const iconImg = marker.getElement()?.querySelector("img");
      if (iconImg) iconImg.style.transform = `rotate(${heading}deg)`;
      // If user is following this aircraft and the aircraft sidebar is visible, center map on it
      try {
        const flightSidebar = document.getElementById('flight-sidebar');
        if (window.map2DFollowLocked && window.followingAircraft === callsign && flightSidebar && !flightSidebar.classList.contains('hidden')) {
          map.setView([lat, lng], map.getZoom(), { animate: true });
        }
      } catch (e) { console.warn('follow update failed', e); }

      // Try to resolve a flight plan for existing markers (prefer server flightPlans map)
      let fp = null;
      try {
        fp = flightPlans.get(ac.playerName) || flightPlans.get(ac.pilot) || flightPlans.get(ac.player) || null;
        if (!fp && ac.callsign) {
          const target = String(ac.callsign).toUpperCase();
          for (const [, plan] of flightPlans.entries()) {
            const planCalls = String(plan.callsign || plan.flight || plan.flightNumber || plan.callsign_raw || '').toUpperCase();
            if (planCalls && planCalls === target) { fp = plan; break; }
          }
        }
      } catch (e) { fp = null; }

      // Permanent label: prefer airline ICAO (from AIRLINE_MAP) when mapping exists;
      // otherwise leave the literal in-game callsign (e.g., TEXT-1234)
      try {
        const rawLabel = ac.callsign || callsign || '';
        let mapped = rawLabel;
        const prefixMatch = (rawLabel || '').match(/^(\D+)[- ]*\d+/);
        if (prefixMatch) {
          const norm = s => String(s || '').replace(/[-\s]+/g, '').trim().toLowerCase();
          const prefix = norm(prefixMatch[1]);
          const airlineEntry = Object.entries(window.AIRLINE_MAP || {}).find(([_, v]) => norm(v.ingame || '') === prefix);
          if (airlineEntry) {
            const airlineInfo = airlineEntry[1];
            const sepAndNum = rawLabel.slice(prefixMatch[1].length);
            mapped = (airlineInfo.icao || airlineInfo.code || '') + sepAndNum;
          }
        }
        labelCallsign = mapped || rawLabel;
      } catch (e) {
        labelCallsign = ac.callsign || callsign || '';
      }

      const pilotName = ac.playerName || ac.pilot || '';
      // groundSpeed display removed per request
      const altitude = Math.round(ac.altitude || 0);
      const vs = Number(ac.verticalSpeed ?? ac.vs ?? 0);
      let vsArrow = '';
      if (vs > 100) vsArrow = '↑';
      else if (vs < -100) vsArrow = '↓';
      const isOnGround = ac.isOnGround || ac.onGround || false;

      // Determine dep/arr ICAO codes for popup (minimal lookup for existing markers)
      const departure = (ac.departure || ac.dep || ac.origin || '').toString();
      const arrival = (ac.arrival || ac.arr || ac.dest || '').toString();
      const findAirport = (codeOrName) => {
        if (!codeOrName) return null;
        const key = String(codeOrName).toUpperCase();
        const list = (window.airportList || airportList || []);
        return list.find(a => String(a.name || '').toUpperCase() === key || String(a.airport || '').toUpperCase() === key || String(a.code || '').toUpperCase() === key) || null;
      };
      const depAirportObj = findAirport(departure);
      const arrAirportObj = findAirport(arrival);
      const rawDep = (fp?.departure || fp?.departing || departure || (depAirportObj ? depAirportObj.code || depAirportObj.airport || depAirportObj.name : ''));
      const rawArr = (fp?.arrival || fp?.arriving || arrival || (arrAirportObj ? arrAirportObj.code || arrAirportObj.airport || arrAirportObj.name : ''));
      const depIcao = rawDep ? String(rawDep).toUpperCase() : '';
      const arrIcao = rawArr ? String(rawArr).toUpperCase() : '';
      const routeLine = (depIcao || arrIcao) ? `${depIcao} → ${arrIcao}` : '';

      // Update tooltip visibility according to ground state: hide when on ground at any time
      try {
        if (!isOnGround) {
          marker.bindTooltip(labelCallsign || pilotName || '', {
            permanent: true,
            direction: 'bottom',
            offset: [0, 10],
            className: 'aircraft-label'
          });
        } else {
          marker.unbindTooltip();
        }
      } catch (e) { console.warn('tooltip update failed', e); }

      // Update popup content without stacking event handlers
      try {
        const popupContent = `\n          <div style="min-width: 140px; font-size: 12px;">\n            <div style="color: #4a9eff; font-weight: bold; margin-bottom: 4px; font-size: 13px;">${labelCallsign}</div>\n            <div style="color: #d0d0d0; margin-bottom: 2px;">${String(ac.type || ac.aircraftType || '').toUpperCase()}</div>\n            <div style="color: #b0b0b0; margin-bottom: 6px; border-bottom: 1px solid #444; padding-bottom: 4px;">${pilotName}</div>\n            ${routeLine ? `<div style="color: #e0e0e0; font-weight: bold; margin-bottom: 4px;">${routeLine}</div>` : ''}\n            <div style="color: #e0e0e0;">Alt: <span style="font-weight: bold;">${vsArrow} ${altitude}ft</span></div>\n          </div>\n        `;

        // Replace existing popup content or bind a new popup
        const existingPopup = marker.getPopup && marker.getPopup();
        if (existingPopup && typeof existingPopup.setContent === 'function') {
          existingPopup.setContent(popupContent);
        } else {
          marker.bindPopup(popupContent, { closeButton: false, className: 'aircraft-popup', offset: [0, -20] });
        }

        // Ensure single mouseover/out handlers
        marker.off && marker.off('mouseover');
        marker.off && marker.off('mouseout');
        marker.on('mouseover', function () { this.openPopup(); });
        marker.on('mouseout', function () { this.closePopup(); });
      } catch (e) { console.warn('popup update failed', e); }

      // Continue to next callsign (we don't recreate marker here)
      continue;
    } else {
      const icon = L.divIcon({
        className: "aircraft-icon",
        html: `<img src="../../unified/icons/aircraft/default/testaircraft.png" style="width:32px; height:32px; transform: rotate(${heading}deg);" alt="aircraft">`,
        iconSize: [32, 32],
        iconAnchor: [16, 16]
      });

      const marker = L.marker([lat, lng], { icon, zIndexOffset: 1000 }).addTo(map);

      let airlineName = '';
      if (ac.airline) airlineName = ac.airline;
      else if (ac.callsign) {
        const match = ac.callsign.match(/^([A-Za-z\s]+)[- ]?\d+/);
        if (match) airlineName = match[1].trim();
      }
      // Prefer filtered in-game callsign for new markers
      try {
        const ingameCandidate = ac.callsign || callsign || '';
        const filtered = filterIngameCallsign(ingameCandidate, ac.type || ac.aircraftType);
        labelCallsign = filtered || (ac.callsign || callsign || '');
      } catch (e) {
        labelCallsign = ac.callsign || callsign || '';
      }
      radio = '';
      const prefixMatch = (callsign || '').match(/^(\D+)[- ]*\d+/);
      if (prefixMatch) {
        const norm = s => s.replace(/[-\s]+/g, '').trim().toLowerCase();
        const prefix = norm(prefixMatch[1]);
        const airlineEntry = Object.entries(window.AIRLINE_MAP || {}).find(([_, v]) => norm(v.ingame || '') === prefix);
        if (airlineEntry) {
          const airlineInfo = airlineEntry[1];
          radio = airlineInfo.radio || '';
          const sepAndNum = (callsign || '').slice(prefixMatch[1].length);
          labelCallsign = airlineInfo.icao + sepAndNum;
        }
      }
      // Use canonical mapping from aircraftDefinitions for short type
      const acType = ac.type || ac.aircraftType;
      let shortType = '?';
      if (acType && window.aircraftDefinitions) {
        for (const [name, def] of Object.entries(window.aircraftDefinitions)) {
          if (name === acType || def.short === acType) {
            shortType = def.short;
            break;
          }
        }
      }
      if (shortType === '?' && acType) shortType = acType;
      const currentFL = ac.altitude ? String(Math.round(ac.altitude / 100)).padStart(3, '0') : '???';

      const pilotName = ac.playerName || ac.pilot || '';

      const flightPlan = resolveFlightPlanForAircraft(ac);

      const departure = (flightPlan?.departure || flightPlan?.dep || flightPlan?.from || flightPlan?.departureAirport || ac.departure || ac.dep || ac.origin || '').toString();
      const arrival = (flightPlan?.arrival || flightPlan?.arr || flightPlan?.to || flightPlan?.arrivalAirport || ac.arrival || ac.arr || ac.dest || '').toString();

      try {
        const rawLabel = ac.callsign || callsign || '';
        let mapped = rawLabel;
        const prefixMatch = (rawLabel || '').match(/^(\D+)[- ]*\d+/);
        if (prefixMatch) {
          const norm = s => String(s || '').replace(/[-\s]+/g, '').trim().toLowerCase();
          const prefix = norm(prefixMatch[1]);
          const airlineEntry = Object.entries(window.AIRLINE_MAP || {}).find(([_, v]) => norm(v.ingame || '') === prefix);
          if (airlineEntry) {
            const airlineInfo = airlineEntry[1];
            const sepAndNum = rawLabel.slice(prefixMatch[1].length);
            mapped = (airlineInfo.icao || airlineInfo.code || '') + sepAndNum;
          }
        }
        labelCallsign = mapped || rawLabel;
      } catch (e) {
        labelCallsign = ac.callsign || callsign || '';
      }
      const labelForTooltip = labelCallsign || pilotName || '';

      const groundSpeed = Math.round(ac.groundSpeed || ac.speed || 0);
      const altitude = Math.round(ac.altitude || 0);
      const vs = Number(ac.verticalSpeed ?? ac.vs ?? 0);
      let vsArrow = '';
      if (vs > 100) vsArrow = '↑';
      else if (vs < -100) vsArrow = '↓';
      const headingDisplay = Math.round(heading);

      const isOnGround = ac.isOnGround || ac.onGround || false;

      if (!isOnGround) {
        marker.bindTooltip(labelForTooltip, {
          permanent: true,
          direction: 'bottom',
          offset: [0, 10],
          className: 'aircraft-label'
        });
      } else {
        try { marker.unbindTooltip(); } catch (e) { }
      }

      const findAirport = (codeOrName) => {
        if (!codeOrName) return null;
        const key = String(codeOrName).toUpperCase();
        const list = (window.airportList || airportList || []);
        return list.find(a => String(a.name || '').toUpperCase() === key || String(a.airport || '').toUpperCase() === key || String(a.code || '').toUpperCase() === key) || null;
      };

      const normalizeShortType = (s) => {
        if (!s) return s;
        const up = String(s).toUpperCase();
        if (/^B77/.test(up)) return 'B777';
        if (/^B74/.test(up)) return 'B747';
        if (/^B73/.test(up)) return 'B737';
        if (/^A32/.test(up)) return 'A320';
        if (/^A33/.test(up)) return 'A330';
        if (/^A38/.test(up)) return 'A380';
        return up;
      };

      let depAirportObj = findAirport(departure);
      let arrAirportObj = findAirport(arrival);

      const depFromPlan = flightPlan?.departing || flightPlan?.departure || flightPlan?.dep || flightPlan?.from || flightPlan?.departureAirport;
      const arrFromPlan = flightPlan?.arriving || flightPlan?.arrival || flightPlan?.arr || flightPlan?.to || flightPlan?.arrivalAirport;
      const rawDep = depFromPlan || departure || ac.origin || ac.dep || (depAirportObj ? depAirportObj.code || depAirportObj.airport || depAirportObj.name : '');
      const rawArr = arrFromPlan || arrival || ac.dest || ac.arr || (arrAirportObj ? arrAirportObj.code || arrAirportObj.airport || arrAirportObj.name : '');
      const depIcao = rawDep ? String(rawDep).toUpperCase() : '';
      const arrIcao = rawArr ? String(rawArr).toUpperCase() : '';
      const routeLine = (depIcao || arrIcao) ? `${depIcao} → ${arrIcao}` : '';

      const displayShortType = normalizeShortType(shortType || (ac.type || ac.aircraftType));

      const popupContent = `
        <div style="min-width: 140px; font-size: 12px;">
          <div style="color: #4a9eff; font-weight: bold; margin-bottom: 4px; font-size: 13px;">${labelCallsign}</div>
          <div style="color: #d0d0d0; margin-bottom: 2px;">${displayShortType}</div>
          <div style="color: #b0b0b0; margin-bottom: 6px; border-bottom: 1px solid #444; padding-bottom: 4px;">${pilotName}</div>
          ${routeLine ? `<div style="color: #e0e0e0; font-weight: bold; margin-bottom: 4px;">${routeLine}</div>` : ''}
          <div style="color: #e0e0e0;">Alt: <span style="font-weight: bold;">${vsArrow} ${altitude}ft</span></div>
        </div>
      `;

      marker.bindPopup(popupContent, {
        closeButton: false,
        className: 'aircraft-popup',
        offset: [0, -20]
      });

      marker.on('mouseover', function () {
        this.openPopup();
      });

      marker.on('mouseout', function () {
        this.closePopup();
      });

      marker.on("click", async (e) => {
        L.DomEvent.stopPropagation(e);
        const sidebar = document.getElementById("flight-sidebar");
        const flightPlan = flightPlans.get(ac.playerName);

        if (selectedAircraftCallsign === callsign && !sidebar.classList.contains("hidden")) {

          sidebar.classList.add("hidden");
          selectedAircraftCallsign = null;

          if (window.sidebarUpdateInterval) {
            clearInterval(window.sidebarUpdateInterval);
            window.sidebarUpdateInterval = null;
          }

          const polyline = aircraftTrailLayers.get(callsign);
          if (polyline && map.hasLayer(polyline)) {
            map.removeLayer(polyline);
          }
          aircraftTrailVisible.set(callsign, false);

          if (aircraftLeadTrail) {
            map.removeLayer(aircraftLeadTrail);
            aircraftLeadTrail = null;
          }

          const marker = aircraftMarkers.get(callsign);
          if (marker) {
            const iconImg = marker.getElement()?.querySelector("img");
            if (iconImg) iconImg.style.filter = "";
          }

          if (window.offRouteLine) {
            map.removeLayer(window.offRouteLine);
            window.offRouteLine = null;
          }

          try { if (window.followingAircraft === callsign) stopFollowingAircraft(); } catch (e) { console.warn('stopFollowingAircraft failed', e); }

          return;
        }

        selectedAircraftCallsign = callsign;

        ensureSidebarVisible(callsign);
        hideAirportSidebar();
        try { document.getElementById('aircraft-sidebar')?.classList.add('hidden'); } catch (e) { }
        try { document.getElementById('users-sidebar')?.classList.add('hidden'); } catch (e) { }

        await updateSidebarData(callsign, ac, flightPlan);

        if (window.sidebarUpdateInterval) clearInterval(window.sidebarUpdateInterval);

        window.sidebarUpdateInterval = setInterval(() => {
          const aircraftData = window.lastAircraftData?.[callsign];
          const flightPlan = flightPlans.get(aircraftData?.playerName);
          updateSidebarData(callsign, aircraftData, flightPlan);
        }, 1500);

        for (const [otherCallsign, polyline] of aircraftTrailLayers.entries()) {
          if (otherCallsign !== callsign && map.hasLayer(polyline)) {
            map.removeLayer(polyline);
            aircraftTrailVisible.set(otherCallsign, false);
          }
        }

        const path = await fetchAircraftPath(callsign);
        if (path && path.length > 0) {
          const polyline = L.polyline(path, {
            color: 'yellow',
            weight: 3,
            opacity: 0.7,
            smoothFactor: 1
          }).addTo(map);
          aircraftTrailLayers.set(callsign, polyline);
          aircraftTrailVisible.set(callsign, true);
        }

        try {
          let centerLat = lat, centerLng = lng;
          try {
            const path = await fetchAircraftPath(callsign);
            if (path && path.length) {
              const last = path[path.length - 1];
              centerLat = last[0]; centerLng = last[1];
            } else {
              const latest = window.lastAircraftData && window.lastAircraftData[callsign];
              if (latest && latest.position) {
                [centerLat, centerLng] = apiPositionToLatLng(latest.position.x, latest.position.y);
              } else if (marker && typeof marker.getLatLng === 'function') {
                const p = marker.getLatLng();
                centerLat = p.lat; centerLng = p.lng;
              }
            }
          } catch (err) {
            const latest = window.lastAircraftData && window.lastAircraftData[callsign];
            if (latest && latest.position) {
              [centerLat, centerLng] = apiPositionToLatLng(latest.position.x, latest.position.y);
            } else if (marker && typeof marker.getLatLng === 'function') {
              const p = marker.getLatLng();
              centerLat = p.lat; centerLng = p.lng;
            }
          }
          map.setView([centerLat, centerLng], map.getZoom(), { animate: true });
        } catch (e) { console.warn('initial center failed', e); }
        try { startFollowingAircraft(callsign); } catch (e) { console.warn('startFollowingAircraft failed', e); }
        try { setAircraftHighlight(callsign, true); } catch (e) { console.warn('setAircraftHighlight failed', e); }

        if (window.offRouteLine) {
          map.removeLayer(window.offRouteLine);
          window.offRouteLine = null;
        }

        if (flightPlan && Array.isArray(flightPlan.route) && flightPlan.route.length > 0) {
          let minDist = Infinity;
          let nextWp = null;
          for (const wp of flightPlan.route) {
            if (typeof wp.px === 'number' && typeof wp.py === 'number') {
              const [wpLat, wpLng] = apiPositionToLatLng(wp.px, wp.py);
              const d = Math.sqrt(Math.pow(lat - wpLat, 2) + Math.pow(lng - wpLng, 2));
              if (d < minDist) {
                minDist = d;
                nextWp = { ...wp, lat: wpLat, lng: wpLng };
              }
            }
          }
        }

        if (aircraftLeadTrail) {
          map.removeLayer(aircraftLeadTrail);
          aircraftLeadTrail = null;
        }

        const speed = ac.groundSpeed || ac.speed || 0; // knots
        const currentHeading = ac.heading || 0; // degrees

        if (speed > 0) {
          // Calculate prediction: project 5 minutes ahead
          const predictionMinutes = 5;
          const distanceNM = (speed * predictionMinutes) / 60;

          // Convert heading to radians (0° = North, clockwise)
          const headingRad = (currentHeading * Math.PI) / 180;

          // Calculate offset in pixels (approximate: 100 pixels per NM)
          const pixelsPerNM = 100;
          const totalPixels = distanceNM * pixelsPerNM;

          // Calculate dx, dy based on heading (North = -dy, East = +dx)
          const dx = totalPixels * Math.sin(headingRad);
          const dy = -totalPixels * Math.cos(headingRad);

          // Lead prediction disabled
        }
      });

      aircraftTrailVisible.set(callsign, false);
      aircraftMarkers.set(callsign, marker);
      if (window.isReplayActive && typeof window.set2dLiveAircraftHidden === 'function') {
        window.set2dLiveAircraftHidden(true);
      }
    }

    if (aircraftTrailVisible.get(callsign)) {
      await getOrInitAircraftPath(callsign);
      const path = await fetchAircraftPath(callsign);
      const lastPos = path[path.length - 1];
      if (!lastPos || lastPos[0] !== lat || lastPos[1] !== lng) path.push([lat, lng]);
    }
  }
}

function updateUTCClock() {
  const now = new Date();
  const utcHours = String(now.getUTCHours()).padStart(2, '0');
  const utcMinutes = String(now.getUTCMinutes()).padStart(2, '0');
  const utcSeconds = String(now.getUTCSeconds()).padStart(2, '0');
  document.getElementById("utc-time").textContent = `${utcHours}:${utcMinutes}:${utcSeconds} UTC`;
}

setInterval(updateUTCClock, 1000);

renderFixes(Fixes);

function hideWaypointMarkers() {
  waypointMarkers.forEach(marker => map.removeLayer(marker));
  waypointMarkers = [];
}

function renderFixes(list) {
  if (localStorage.getItem("showWaypoints") == 'false') return;
  list.forEach(({ name, px, py, size, type }) => {
    iconurl = null;
    iconurl = null;
    const [lat, lng] = waypointPositionToLatLng(px, py);
    //waypoint
    if (type == "waypoint") {
      iconurl = "../../unified/icons/map/Fix.RNAVFlyOver.png"
      iconcss = "waypoint-black"
      //airport
      //airport w/ service and tower. basic airport
    } else if (type == "aprt.serv.twr") {
      iconurl = "../../unified/icons/map/1Airport.Serv.Tower.png";
      iconcss = "blue-label";
      //seabase
    } else if (type == "aprt.seabase") {
      iconurl = "../../unified/icons/map/2Airport.Seabase.png";
      iconcss = "pink-label";
      //private airport w/ a tower
    } else if (type == "aprt.priv.twr") {
      iconurl = "../../unified/icons/map/3Airport.Private.Tower.png";
      iconcss = "blue-label";
      //normal airport
    } else if (type == "aprt") {
      iconurl = "../../unified/icons/map/4Airport.png";
      iconcss = "pink-label";
      //military w/ tower
    } else if (type == "aprt.mltry.twr") {
      iconurl = "../../unified/icons/map/5Airport.Military.Tower.png";
      iconcss = "blue-label";
      //military airport
    } else if (type == "aprt.mltry") {
      iconurl = "../../unified/icons/map/6Airport.Military.png";
      iconcss = "pink-label";
      //airport service
    } else if (type == "aprt.serv") {
      iconurl = "../../unified/icons/map/7Airport.Service.png";
      iconcss = "pink-label";
      //private airport
    } else if (type == "aprt.priv") {
      iconurl = "../../unified/icons/map/8Airport.Private.png";
      iconcss = "pink-label";
      //airport w/ a tower
    } else if (type == "aprt.twr") {
      iconurl = "../../unified/icons/map/9Airport.Tower.png";
      iconcss = "blue-label";
    }
    //extras
    else if (type == "aprt.twr.icon") {
      iconurl = "../../unified/icons/map/icons/10Twr.png";
      iconcss = "twr-icon-icon";
    }
    const icon = L.divIcon({
      className: "waypoint-icon",
      html: `
        <div class="fix-wrapper" style="width:${size}px; height:${size}px;">
          <div class="${iconcss}">${name}</div>
          <img src="${iconurl}" style="width:${size}px; height:${size}px;" alt="fix">
        </div>
      `,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    });
    const marker = L.marker([lat, lng], { icon }).addTo(map);
    if (type == "waypoint") {
      waypointMarkers.push(marker);
    }

    const towerTypes = ["aprt", "aprt.twr", "aprt.serv", "aprt.serv.twr", "aprt.priv", "aprt.priv.twr", "aprt.mltry", "aprt.mltry.twr"];
    if (towerTypes.includes(type)) {
      marker.on('click', (e) => {
        console.log('[DEBUG] airport marker clicked:', name, 'type=', type);
        L.DomEvent.stopPropagation(e);
        try { stopFollowingAircraft(); } catch (err) { }
        const sidebar = document.getElementById('airport-sidebar');
        // If same airport clicked while visible, toggle hide via helper
        if (selectedAirportCode === name && sidebar && !sidebar.classList.contains('hidden')) {
          hideAirportSidebar();
          return;
        }
        try { hideFlightSidebar(); } catch (e) { document.getElementById('flight-sidebar')?.classList.add('hidden'); }
        try { document.getElementById('aircraft-sidebar')?.classList.add('hidden'); } catch (e) { }
        try { document.getElementById('users-sidebar')?.classList.add('hidden'); } catch (e) { }
        try {
          if (window.sidebarUpdateInterval) {
            clearInterval(window.sidebarUpdateInterval);
            window.sidebarUpdateInterval = null;
          }
        } catch (e) { }
        selectedAircraftCallsign = null;

        showAirportSidebar(name, name);
        // Ensure any hover popup is closed when user clicks to open sidebar
        try { marker.closePopup(); marker._airportStatusPopup = null; } catch (e) { }
      });

      // Show airport status popup on hover (C, A, T, G)
      marker.on('mouseover', (e) => {
        try {
          // Only show popup for 4-letter ICAO codes
          if (!name || String(name).length !== 4) return;

          // cancel any pending close timer so popup stays open while re-hovering
          if (marker._airportPopupCloseTimer) { clearTimeout(marker._airportPopupCloseTimer); marker._airportPopupCloseTimer = null; }
          // Hide the full airport sidebar while showing the small hover popup
          try { document.getElementById('airport-sidebar')?.classList.add('hidden'); } catch (e) { }
          const st = getAirportStatus(name);

          // Use the unified controller matcher so center/tower/ground buckets are consistent
          const controllersByPos = computeControllersForAirport(name);
          const activeControllers = window.listActiveControllersFormatted ? window.listActiveControllersFormatted() : { centers: [], towers: [], grounds: [] };
          const centerForThis = AIRPORT_TO_CENTER[String(name || '').toUpperCase()] || null;
          const hasCenter = centerForThis && activeControllers.centers.includes(centerForThis);
          const hasTower = Array.isArray(controllersByPos.tower) && controllersByPos.tower.length > 0;
          const hasGround = Array.isArray(controllersByPos.ground) && controllersByPos.ground.length > 0;

          const boxes = [];
          if (hasCenter) boxes.push('<span style="display:inline-block;width:26px;height:26px;line-height:26px;text-align:center;margin-right:8px;background:#2b7cff;color:#fff;border-radius:6px;font-weight:800">C</span>');
          if (st.atis) boxes.push('<span style="display:inline-block;width:26px;height:26px;text-align:center;margin-right:8px;background:#ffbf00;color:#000;border-radius:6px;font-weight:800">A</span>');
          if (hasTower) boxes.push('<span style="display:inline-block;width:26px;height:26px;text-align:center;margin-right:8px;background:#d97706;color:#fff;border-radius:6px;font-weight:800">T</span>');
          if (hasGround) boxes.push('<span style="display:inline-block;width:26px;height:26px;line-height:26px;text-align:center;margin-right:8px;background:#16a34a;color:#fff;border-radius:6px;font-weight:800">G</span>');
          const boxesHtml = boxes.join('');
          // No ATIS lookup: ATIS removed per spec (only base display)

          // Place popup offset relative to the actual marker height so the
          // triangle tip sits on the airport coords. Popup should appear below
          // the marker (CSS triangle points up), so use a positive offset.
          let markerElForOffset = null;
          try { markerElForOffset = marker.getElement ? marker.getElement() : null; } catch (e) { markerElForOffset = null; }
          const markerHeight = (markerElForOffset && markerElForOffset.offsetHeight) ? markerElForOffset.offsetHeight : (typeof size !== 'undefined' ? size : 48);
          // Default popup offset: place popup below the marker, offset by half the marker height plus a small gap
          // nudged further down for better visual alignment
          let popupOffsetY = Math.round(markerHeight / 2) + 22;
          // Use traffic counts from flightPlans/aircraft data
          const counts = countAirportTraffic(name);
          // Build row of squares (C, T, ICAO, G, A) - always show, dim when inactive
          const icaoColorClass = (centerForThis === 'IZCC' || centerForThis === 'ISCC' || centerForThis === 'IBCC' || centerForThis === 'IGCC') ? 'purple' : 'blue';
          const squares = [];
          const centerCount = hasCenter ? 1 : 0;
          const towerCount = Array.isArray(controllersByPos.tower) ? controllersByPos.tower.length : (controllersByPos.tower ? Object.keys(controllersByPos.tower).length : 0);
          const groundCount = Array.isArray(controllersByPos.ground) ? controllersByPos.ground.length : (controllersByPos.ground ? Object.keys(controllersByPos.ground).length : 0);
          const atisCount = st.atis ? 1 : 0;
          const centerActive = hasCenter;
          const towerActive = towerCount > 0;
          const groundActive = groundCount > 0;
          const atisActive = Boolean(atisCount);
          // Left squares: C (center), T (tower) - show letter (C/T/G/A) per user request
          squares.push(`<span class="ap-badge center${centerActive ? '' : ' inactive'}" data-panel="center">C</span>`);
          squares.push(`<span class="ap-badge tower${towerActive ? '' : ' inactive'}" data-panel="tower">T</span>`);
          // Middle: ICAO as plain text
          squares.push(`<span class="ap-icao-text">${name}</span>`);
          // Right squares: G (ground)
          squares.push(`<span class="ap-badge ground${groundActive ? '' : ' inactive'}" data-panel="ground">G</span>`);
          // A (ATIS) square on far right — show letter
          squares.push(`<span class="ap-badge atis${atisActive ? '' : ' inactive'}" data-panel="atis">A</span>`);
          squares.push(createAirportHoverBox());

          // If no controllers detected by strict matching, perform a permissive fallback
          if (!centerActive && !towerActive && !groundActive) {
            try {
              const perm = { center: [], tower: [], ground: [] };
              const listAll = Array.isArray(controllersData) ? controllersData : Object.values(controllersData || {});
              const codeU = String(name || '').toUpperCase();
              for (const ctrl of (listAll || [])) {
                if (!ctrl) continue;
                const facility = String(ctrl.airport || ctrl.facility || ctrl.station || '').toUpperCase();
                const callsign = String(ctrl.callsign || '').toUpperCase();
                const pos = String(ctrl.position || ctrl.pos || '').toUpperCase();
                // permissive: only consider controllers that look "active" (have holder/ident or positive online seconds)
                const hasHolderFlag = (typeof ctrl.holder !== 'undefined' && ctrl.holder !== null && String(ctrl.holder).trim() !== '');
                const hasIdentFlag = Boolean(ctrl.user || ctrl.username || ctrl.discord || ctrl.name || ctrl.callsign || ctrl.position || ctrl.airport || ctrl.facility);
                const onlineSecondsFlag = Number(ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time || 0) > 0;
                const activeCandidate = hasHolderFlag;
                // require activeCandidate to avoid surfacing purely-empty slots as "active"
                if (activeCandidate && (facility === codeU || callsign.startsWith(codeU))) {
                  if (/CTR|CENTER|CC/.test(pos) || /_CTR$|_CC$/.test(callsign) || /_CTR$|_CC$/.test(facility)) perm.center.push(ctrl);
                  if (/TWR|TOWER|_TWR$/.test(pos) || /_TWR$/.test(callsign) || /_TWR$/.test(facility)) perm.tower.push(ctrl);
                  if (/GND|GROUND|_GND$/.test(pos) || /_GND$/.test(callsign) || /_GND$/.test(facility)) perm.ground.push(ctrl);
                }
              }
              if (perm.center.length || perm.tower.length || perm.ground.length) {
                // replace displayed buckets with permissive results
                controllersByPos.center = perm.center;
                controllersByPos.tower = perm.tower;
                controllersByPos.ground = perm.ground;
                // update badge active classes accordingly
                // rebuild squares briefly to reflect letters active/inactive
                const rebuild = [];
                rebuild.push(`<span class="ap-badge center${hasCenter ? '' : ' inactive'}" data-panel="center">C</span>`);
                rebuild.push(`<span class="ap-badge tower${(perm.tower.length > 0) ? '' : ' inactive'}" data-panel="tower">T</span>`);
                rebuild.push(`<span class="ap-icao-text">${name}</span>`);
                rebuild.push(`<span class="ap-badge ground${(perm.ground.length > 0) ? '' : ' inactive'}" data-panel="ground">G</span>`);
                rebuild.push(`<span class="ap-badge atis${atisActive ? '' : ' inactive'}" data-panel="atis">A</span>`);
                rebuild.push(createAirportHoverBox());
                // overwrite squares html variable
                for (let i = 0; i < rebuild.length; i++) squares[i] = rebuild[i];
                console.warn('[controllers] permissive fallback used to surface controllers for', name);
              }
            } catch (e) { }
          }

          // Build traffic column: departures (green triangle + number), on-ground names (white box), arrivals (red triangle + number)
          const onGroundList = getAirportOnGroundList(name, 6);
          const onGroundHtml = onGroundList.length ? `${onGroundList.join(', ')}` : '';

          // Build traffic column using inline SVG triangles for crisp borders and colors
          const upCount = Number(counts.arrivals || 0);
          const midCount = Number(counts.onGround || 0);
          const downCount = Number(counts.departures || 0);

          const pieces = [];
          if (upCount > 0) {
            pieces.push(`
              <div class="ap-traffic-item up">
                <div class="ap-traffic-box">
                          <svg width="28" height="22" viewBox="0 0 28 22" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="arrivals ${upCount}">
                            <polygon points="14,0 28,22 0,22" fill="#00E676" stroke="#000" stroke-width="1.2" />
                            <text x="14" y="14" text-anchor="middle" dominant-baseline="middle" font-weight="800" font-size="12" fill="#000">${upCount}</text>
                          </svg>
                </div>
              </div>
            `);
          }
          if (midCount > 0) {
            pieces.push(`
              <div class="ap-traffic-item mid">
                <div class="ap-traffic-box mid-box-outer">
                  <div class="mid-box-inner">${midCount}</div>
                </div>
              </div>
            `);
          }
          if (downCount > 0) {
            pieces.push(`
              <div class="ap-traffic-item down">
                <div class="ap-traffic-box">
                  <svg width="28" height="22" viewBox="0 0 28 22" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="departures ${downCount}">
                    <polygon points="0,0 28,0 14,22" fill="#FF1744" stroke="#000" stroke-width="1.2" />
                    <text x="14" y="8" text-anchor="middle" dominant-baseline="middle" font-weight="800" font-size="12" fill="#000">${downCount}</text>
                  </svg>
                </div>
              </div>
            `);
          }

          const trafficColumnHtml = pieces.length ? `<div class="ap-traffic-outer">${pieces.join('')}</div>` : '';

          // If traffic exists, move the popup further up to make room for the
          // traffic column while keeping the triangle tip aligned with the marker.
          if (pieces.length) {
            popupOffsetY += 36;
          }

          // Optional debug string (visible when window.__AP_DEBUG is truthy)
          const debugStr = (window.__AP_DEBUG) ?
            `<div class="ap-debug" style="font-size:11px;color:#ddd;margin-top:6px;text-align:left;max-width:320px;white-space:normal">` +
            `<div><strong>Center:</strong> ${controllersByPos.center.map(c => String(c.callsign || c.airport || c.name || '').replace(/</g, '&lt;')).join(', ') || '—'}</div>` +
            `<div><strong>Tower:</strong> ${controllersByPos.tower.map(c => String(c.callsign || c.airport || c.name || '').replace(/</g, '&lt;')).join(', ') || '—'}</div>` +
            `<div><strong>Ground:</strong> ${controllersByPos.ground.map(c => String(c.callsign || c.airport || c.name || '').replace(/</g, '&lt;')).join(', ') || '—'}</div>` +
            `</div>` : '';

          const popupHtml = `
            <div class="ap-popup" role="dialog">
              <div class="ap-main-row">
                <div class="ap-squares-wrap">
                  <div class="ap-pointer"></div>
                  <div class="ap-rowline">
                    ${squares.join('')}
                  </div>
                </div>
                ${trafficColumnHtml}
              </div>
              ${debugStr}
              <div class="ap-fold">
                <div class="ap-panel" data-panel="center"></div>
                <div class="ap-panel" data-panel="tower"></div>
                <div class="ap-panel" data-panel="ground"></div>
              </div>
            </div>
          `;

          try {
            if (marker._airportPopupCloseTimer) { clearTimeout(marker._airportPopupCloseTimer); marker._airportPopupCloseTimer = null; }
            try { marker.unbindPopup(); } catch (e) { }
          } catch (e) { }

          const popupClass = 'airport-status-popup' + (pieces.length ? ' has-traffic' : ' no-traffic');
          marker.bindPopup(popupHtml, { closeButton: false, offset: [0, popupOffsetY], className: popupClass, autoPan: false });

          marker._clearAirportClose = function () { try { if (marker._airportPopupCloseTimer) { clearTimeout(marker._airportPopupCloseTimer); marker._airportPopupCloseTimer = null; } } catch (e) { } };
          marker._scheduleAirportClose = function (delay = 50) { marker._clearAirportClose(); marker._airportPopupCloseTimer = setTimeout(() => { try { marker.closePopup(); } catch (e) { } marker._airportStatusPopup = null; }, delay); };

          try {
            marker.off && marker.off('mouseover');
            marker.off && marker.off('mouseout');
            marker.on('mouseover', function () {
              marker._clearAirportClose();
              this.openPopup();
              try {
                if (typeof fetchControllersSnapshot === 'function') {
                  try { fetchControllersSnapshot(); } catch (e) { }
                }
              } catch (e) { }
            });
            marker.on('mouseout', function () { if (typeof marker._hoverCount === 'undefined') marker._scheduleAirportClose(500); });
          } catch (e) { }

          marker.once('popupclose', () => {
            try { marker._clearAirportClose(); } catch (e) { }
            try { document.getElementById('airport-sidebar')?.classList.add('hidden'); } catch (e) { }
            try { document.getElementById('airport-atis')?.classList.add('hidden'); } catch (e) { }
            try { if (marker._controllersPollInterval) { clearInterval(marker._controllersPollInterval); marker._controllersPollInterval = null; } } catch (e) { }
            try {
              if (marker._popupPointerHandler) {
                document.removeEventListener('pointermove', marker._popupPointerHandler);
                marker._popupPointerHandler = null;
              }
            } catch (e) { }
            try {
              if (marker._hoverBoxTimer) { clearTimeout(marker._hoverBoxTimer); marker._hoverBoxTimer = null; }
              if (marker._hoverBoxEl && marker._hoverBoxEl.parentNode) { marker._hoverBoxEl.parentNode.removeChild(marker._hoverBoxEl); }
              if (marker._insideDebounceTimer) { clearTimeout(marker._insideDebounceTimer); marker._insideDebounceTimer = null; }
            } catch (e) { }
            try {
              if (marker._centerHighlightLayer) {
                map.removeLayer(marker._centerHighlightLayer);
                marker._centerHighlightLayer = null;
              }
            } catch (e) { }
            marker._airportStatusPopup = null;
          });

          try {
            const popup = marker.getPopup();
            const popupEl = popup && popup.getElement ? popup.getElement() : null;
            if (popupEl) {
              const fold = popupEl.querySelector('.ap-fold');
              const panels = popupEl.querySelectorAll('.ap-panel');
              const badgeNodes = popupEl.querySelectorAll('.ap-badge');
              const squaresWrap = popupEl.querySelector('.ap-squares-wrap');

              marker._hoverCount = marker._hoverCount || 0;
              const clearClose = () => { if (marker._airportPopupCloseTimer) { clearTimeout(marker._airportPopupCloseTimer); marker._airportPopupCloseTimer = null; } };
              const scheduleClose = (delay = 0) => {
                clearClose();
                marker._airportPopupCloseTimer = setTimeout(() => {
                  try { marker.closePopup(); marker._airportStatusPopup = null; } catch (e) { }
                }, delay);
              };

              const markHoverEnter = () => {
                marker._hoverCount = (marker._hoverCount || 0) + 1;
                clearClose();
                try { marker.openPopup(); } catch (e) { }
                marker._isInside = true;
                try { if (marker._insideDebounceTimer) { clearTimeout(marker._insideDebounceTimer); marker._insideDebounceTimer = null; } } catch (e) { }
              };
              const markHoverLeave = () => {
                marker._hoverCount = Math.max(0, (marker._hoverCount || 0) - 1);
                if (marker._isInside) {
                  try { if (marker._insideDebounceTimer) clearTimeout(marker._insideDebounceTimer); } catch (e) { }
                  marker._insideDebounceTimer = setTimeout(() => {
                    marker._isInside = false;
                    if ((marker._hoverCount || 0) === 0 && !(marker._hoverBoxEl && marker._hoverBoxEl.classList.contains('show'))) scheduleClose(500);
                    marker._insideDebounceTimer = null;
                  }, 180);
                  return;
                }
                if ((marker._hoverCount || 0) === 0 && !(marker._hoverBoxEl && marker._hoverBoxEl.classList.contains('show'))) scheduleClose(500);
              };

              if (squaresWrap) {
                try {
                  squaresWrap.style.pointerEvents = 'auto';
                  squaresWrap.addEventListener('pointerenter', markHoverEnter);
                  squaresWrap.addEventListener('pointerleave', markHoverLeave);
                  squaresWrap.addEventListener('pointerover', (ev) => {
                    const rt = ev.relatedTarget;
                    if (rt && squaresWrap.contains(rt)) return;
                    markHoverEnter();
                  });
                  squaresWrap.addEventListener('pointerout', (ev) => {
                    const rt = ev.relatedTarget;
                    if (rt && squaresWrap.contains(rt)) return;
                    markHoverLeave();
                  });
                } catch (e) { }

                try {
                  const delegatedHandler = (ev) => {
                    try {
                      const t = ev.target && ev.target.closest ? ev.target.closest('.ap-badge, .ap-icao-text') : null;
                      if (!t) return;
                      const isIcaoText = t.classList.contains('ap-icao-text');
                      let badgeType = isIcaoText ? 'icao' : (t.classList.contains('center') ? 'center' : t.classList.contains('tower') ? 'tower' : t.classList.contains('ground') ? 'ground' : t.classList.contains('atis') ? 'atis' : 'icao');
                      const isActive = (badgeType === 'icao') || (badgeType === 'atis' ? Boolean(st.atis) : (badgeType === 'center' ? Boolean(hasCenter) : (badgeType === 'tower' ? Boolean(hasTower) : (badgeType === 'ground' ? Boolean(hasGround) : false))));
                      if (!isActive) return;
                      // pointerover -> show; pointerout -> hide
                      if (ev.type === 'pointerover' || ev.type === 'pointerenter') {
                        try { markHoverEnter(); } catch (e) { }
                        if (marker._hoverBoxTimer) { clearTimeout(marker._hoverBoxTimer); marker._hoverBoxTimer = null; }
                        try { if (wrapperEl && wrapperEl.classList) wrapperEl.classList.add('hover-expanded'); } catch (e) { }
                        showHoverBox(t, badgeType);
                        if (badgeType === 'center') highlightCenterAirspace(true);
                      } else if (ev.type === 'pointerout' || ev.type === 'pointerleave') {
                        try { markHoverLeave(); } catch (e) { }
                        hideHoverBox(300);
                        if (badgeType === 'center') highlightCenterAirspace(false);
                      }
                    } catch (e) { }
                  };
                  popupEl.addEventListener('pointerover', delegatedHandler);
                  popupEl.addEventListener('pointerout', delegatedHandler);
                } catch (e) { }
              }

              popupEl.addEventListener('mouseenter', markHoverEnter);
              popupEl.addEventListener('mouseleave', markHoverLeave);

              try {
                popupEl.addEventListener('pointerover', (ev) => {
                  if (ev.target && ev.target.closest && ev.target.closest('.ap-pointer')) return;
                  markHoverEnter();
                });
                popupEl.addEventListener('pointerout', (ev) => {
                  const rt = ev.relatedTarget;
                  if (rt && popupEl.contains(rt)) return;
                  try {
                    const mEl = marker.getElement ? marker.getElement() : null;
                    if (rt && mEl && mEl.contains && mEl.contains(rt)) return;
                  } catch (e) { }
                  markHoverLeave();
                });

                const mEl = marker.getElement ? marker.getElement() : null;
                if (mEl) {
                  mEl.addEventListener('pointerover', (ev) => { markHoverEnter(); });
                  mEl.addEventListener('pointerout', (ev) => {
                    const rt = ev.relatedTarget;
                    if (rt && popupEl.contains(rt)) return;
                    markHoverLeave();
                  });
                }

                try {
                  marker._popupPointerHandler = function (ev) {
                    try {
                      const px = (typeof ev.clientX === 'number') ? ev.clientX : (ev.pageX || 0);
                      const py = (typeof ev.clientY === 'number') ? ev.clientY : (ev.pageY || 0);
                      const EXPAND_PX = 1000;

                      let inside = false;
                      try {
                        if (popupEl && popupEl.getBoundingClientRect) {
                          const r = popupEl.getBoundingClientRect();
                          if (px >= (r.left - EXPAND_PX) && px <= (r.right + EXPAND_PX) && py >= (r.top - EXPAND_PX) && py <= (r.bottom + EXPAND_PX)) inside = true;
                        }
                        try {
                          const sq = popupEl.querySelector && popupEl.querySelector('.ap-squares-wrap');
                          if (!inside && sq && sq.getBoundingClientRect) {
                            const sr = sq.getBoundingClientRect();
                            if (px >= (sr.left - 64) && px <= (sr.right + 64) && py >= (sr.top - 64) && py <= (sr.bottom + 64)) inside = true;
                            try {
                              const el = document.elementFromPoint(px, py);
                              if (el && sq.contains && sq.contains(el)) inside = true;
                            } catch (e) { }
                          }
                        } catch (e) { }
                        try {
                          const hbEl = marker._hoverBoxEl;
                          if (!inside && hbEl && hbEl.getBoundingClientRect) {
                            const hr = hbEl.getBoundingClientRect();
                            if (px >= (hr.left - 64) && px <= (hr.right + 64) && py >= (hr.top - 64) && py <= (hr.bottom + 64)) inside = true;
                            try {
                              const el = document.elementFromPoint(px, py);
                              if (el && hbEl.contains && hbEl.contains(el)) inside = true;
                            } catch (e) { }
                          }
                        } catch (e) { }
                      } catch (e) { }
                      try {
                        if (!inside && mEl && mEl.getBoundingClientRect) {
                          const mr = mEl.getBoundingClientRect();
                          if (px >= (mr.left - EXPAND_PX) && px <= (mr.right + EXPAND_PX) && py >= (mr.top - EXPAND_PX) && py <= (mr.bottom + EXPAND_PX)) inside = true;
                        }
                      } catch (e) { }

                      if (inside) markHoverEnter(); else markHoverLeave();
                    } catch (e) { }
                  };
                  document.addEventListener('pointermove', marker._popupPointerHandler);
                } catch (e) { }
              } catch (e) { }

              try {
                if (!marker._hoverBoxEl) {
                  const hb = document.createElement('div');
                  hb.className = 'ap-hover-box';
                  hb.style.display = 'none';
                  popupEl.appendChild(hb);
                  marker._hoverBoxEl = hb;
                }

                const getAirportElevation = (icao) => {
                  try {
                    if (typeof airportList !== 'undefined' && Array.isArray(airportList)) {
                      const ap = airportList.find(a => a && String(a.name || '').toUpperCase() === String(icao || '').toUpperCase());
                      if (ap && ap.runways && ap.runways[0] && typeof ap.runways[0].elevation === 'number') return ap.runways[0].elevation;
                    }
                  } catch (e) { }
                  return null;
                };

                const getAtisForAirport = (icao) => {
                  try {
                    const code = String(icao || '').toUpperCase();
                    if (Array.isArray(atisData)) {
                      return atisData.find(a => String(a.airport || a.icao || a.code || '').toUpperCase() === code) || null;
                    }
                  } catch (e) { }
                  return null;
                };

                const fmtHhMm = (secs) => {
                  const n = Number(secs);
                  if (!isFinite(n) || n <= 0) return '--:--';
                  const mins = Math.floor(n / 60);
                  const h = Math.floor(mins / 60);
                  const m = mins % 60;
                  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
                };

                const buildHoverContent = (badgeType, targetEl) => {
                  const icao = String(name || '').toUpperCase();
                  const centerCode = AIRPORT_TO_CENTER[icao] || (CENTER_CONTROLS && CENTER_CONTROLS[icao] ? icao : (icao + 'CC'));

                  if (badgeType === 'center') {
                    const ctrls = controllersByPos.center || [];
                    const ctrl = (ctrls && ctrls.length) ? ctrls[0] : {};
                    const station = centerCode || icao;
                    const pos = `${centerCode}_CTR`;
                    const freq = (ctrl && (ctrl.frequency || ctrl.freq)) ? (ctrl.frequency || ctrl.freq) : '---.---';
                    const user = (ctrl && (ctrl.holder || ctrl.discord || ctrl.user || ctrl.username || ctrl.name)) ? (ctrl.holder || ctrl.discord || ctrl.user || ctrl.username || ctrl.name) : 'Unknown';
                    const secs = (ctrl && (ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time)) ? (ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time) : 0;
                    const time = fmtHhMm(secs);
                    return `<div class="ap-hb-cols"><span>${station}</span><span>${pos}</span><span>${freq}</span></div><div class="ap-hb-sep"></div><div class="ap-hb-row"><span class="ap-hb-left">${user}</span><span class="ap-hb-right">${time}</span></div>`;
                  }

                  if (badgeType === 'tower') {
                    const ctrls = controllersByPos.tower || [];
                    const ctrl = (ctrls && ctrls.length) ? ctrls[0] : {};
                    const station = icao;
                    const pos = `${icao}_TWR`;
                    const freq = (ctrl && (ctrl.frequency || ctrl.freq)) ? (ctrl.frequency || ctrl.freq) : '---.---';
                    const user = (ctrl && (ctrl.holder || ctrl.discord || ctrl.user || ctrl.username || ctrl.name)) ? (ctrl.holder || ctrl.discord || ctrl.user || ctrl.username || ctrl.name) : 'Unknown';
                    const secs = (ctrl && (ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time)) ? (ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time) : 0;
                    const time = fmtHhMm(secs);
                    return `<div class="ap-hb-cols"><span>${station}</span><span>${pos}</span><span>${freq}</span></div><div class="ap-hb-sep"></div><div class="ap-hb-row"><span class="ap-hb-left">${user}</span><span class="ap-hb-right">${time}</span></div>`;
                  }

                  if (badgeType === 'ground') {
                    const ctrls = controllersByPos.ground || [];
                    const ctrl = (ctrls && ctrls.length) ? ctrls[0] : {};
                    const station = icao;
                    const pos = `${icao}_GND`;
                    const freq = (ctrl && (ctrl.frequency || ctrl.freq)) ? (ctrl.frequency || ctrl.freq) : '---.---';
                    const user = (ctrl && (ctrl.holder || ctrl.discord || ctrl.user || ctrl.username || ctrl.name)) ? (ctrl.holder || ctrl.discord || ctrl.user || ctrl.username || ctrl.name) : 'Unknown';
                    const secs = (ctrl && (ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time)) ? (ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time) : 0;
                    const time = fmtHhMm(secs);
                    return `<div class="ap-hb-cols"><span>${station}</span><span>${pos}</span><span>${freq}</span></div><div class="ap-hb-sep"></div><div class="ap-hb-row"><span class="ap-hb-left">${user}</span><span class="ap-hb-right">${time}</span></div>`;
                  }

                  if (badgeType === 'icao') {
                    const atis = getAtisForAirport(icao);
                    if (atis) {
                      const station = icao;
                      const pos = 'ATIS';
                      const freq = `Info ${atis.letter || atis.ident || 'A'}`;
                      const user = atis.editor || atis.user || atis.pilot || 'Unknown';
                      const secs = atis.elapsed || atis.age || 0;
                      const time = fmtHhMm(secs);
                      return `<div class="ap-hb-cols"><span>${station}</span><span>${pos}</span><span>${freq}</span></div><div class="ap-hb-sep"></div><div class="ap-hb-row"><span class="ap-hb-left">${user}</span><span class="ap-hb-right">${time}</span></div>`;
                    } else {
                      return `<div class="ap-hb-row"><span class="ap-hb-left">${icao}</span></div>`;
                    }
                  }

                  if (badgeType === 'atis') {
                    const atis = getAtisForAirport(icao);
                    if (!atis) return null;
                    const letter = atis.letter || atis.ident || '?';
                    const editor = atis.editor || atis.user || atis.pilot || 'Unknown';
                    let timeStr = '--:--';
                    try {
                      if (atis.lines && atis.lines[0]) {
                        const m = String(atis.lines[0]).match(/(\d{4})Z/);
                        if (m && m[1]) {
                          timeStr = m[1].slice(0, 2) + ':' + m[1].slice(2, 4);
                        }
                      }
                      if (timeStr === '--:--' && atis.timestamp) {
                        const d = new Date(atis.timestamp);
                        timeStr = String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
                      }
                    } catch (e) { }
                    let linesHtml = '';
                    if (atis.lines && Array.isArray(atis.lines)) {
                      linesHtml = '<div class="ap-hb-atis-lines">' + atis.lines.map(l => `<div class="ap-hb-atis-line">${String(l || '').trim()}</div>`).join('') + '</div>';
                    }
                    return `<div class="ap-hb-atis">
                      <div class="ap-hb-atis-header">
                        <span><strong>Info ${letter}</strong></span>
                        <span>${editor}</span>
                        <span>${timeStr}Z</span>
                      </div>
                      ${linesHtml}
                    </div>`;
                  }

                  return null;
                };

                const showHoverBox = (targetEl, badgeType) => {
                  if (!marker._hoverBoxEl) return;
                  const hb = marker._hoverBoxEl;
                  const content = buildHoverContent(badgeType, targetEl);
                  if (!content) { hb.style.display = 'none'; return; }
                  hb.innerHTML = content;
                  hb.classList.add('show');
                  hb.style.display = 'block';
                  try {
                    if (squaresWrap && squaresWrap.classList) {
                      squaresWrap.classList.add('hover-expanded');
                      marker._hoverSquaresWrap = squaresWrap;
                    }
                  } catch (e) { }
                  setTimeout(() => {
                    try {
                      const tRect = targetEl.getBoundingClientRect();
                      const pRect = popupEl.getBoundingClientRect();
                      const hbRect = hb.getBoundingClientRect();
                      let left = (tRect.left - pRect.left) + (tRect.width / 2) - (hbRect.width / 2);
                      left = Math.max(6, left);
                      let top = (tRect.top - pRect.top) + tRect.height + 6;
                      hb.style.left = `${left}px`;
                      hb.style.top = `${top}px`;
                    } catch (e) { }
                  }, 8);
                };

                const hideHoverBox = (delay = 200) => {
                  try { if (marker._hoverBoxTimer) clearTimeout(marker._hoverBoxTimer); } catch (e) { }
                  marker._hoverBoxTimer = setTimeout(() => {
                    try {
                      if ((marker._hoverCount || 0) > 0) { return; }
                      if (marker._hoverBoxEl) { marker._hoverBoxEl.classList.remove('show'); marker._hoverBoxEl.style.display = 'none'; }
                      if (marker._hoverSquaresWrap && marker._hoverSquaresWrap.classList) {
                        marker._hoverSquaresWrap.classList.remove('hover-expanded');
                        marker._hoverSquaresWrap = null;
                      }
                    } catch (e) { }
                  }, delay);
                };

                const highlightCenterAirspace = (show) => {
                  try {
                    const icao = String(name || '').toUpperCase();
                    const centerCode = AIRPORT_TO_CENTER[icao] || (CENTER_CONTROLS && CENTER_CONTROLS[icao] ? icao : null);
                    if (!centerCode) return;

                    const centerAirports = new Set();
                    if (Array.isArray(CENTER_CONTROLS[centerCode])) {
                      CENTER_CONTROLS[centerCode].forEach(a => centerAirports.add(String(a).toUpperCase()));
                    }

                    for (const [ap, c] of Object.entries(AIRPORT_TO_CENTER || {})) {
                      if (String(c).toUpperCase() === String(centerCode).toUpperCase()) centerAirports.add(String(ap).toUpperCase());
                    }

                    const airportPoints = [];
                    try {
                      if (Array.isArray(airportList)) {
                        for (const ap of airportList) {
                          if (!ap || !ap.name) continue;
                          const code = String(ap.name).toUpperCase();
                          if (centerAirports.has(code)) {
                            const latlng = waypointPositionToLatLng(ap.px, ap.py);
                            airportPoints.push(L.latLng(latlng[0], latlng[1]));
                          }
                        }
                      }
                    } catch (e) { }

                    const layerMatchesAnyAirport = (layer) => {
                      try {
                        if (!layer || !airportPoints || !airportPoints.length) return false;
                        const bounds = layer.getBounds ? layer.getBounds() : null;
                        if (!bounds) return false;
                        for (const pt of airportPoints) {
                          if (bounds.contains(pt)) return true;
                        }
                      } catch (e) { }
                      return false;
                    };

                    try {
                      if (typeof airspacePolygonLayers !== 'undefined' && Array.isArray(airspacePolygonLayers)) {
                        airspacePolygonLayers.forEach(({ layer, data }) => {
                          try {
                            if (!layer) return;
                            const matches = layerMatchesAnyAirport(layer);
                            if (matches) {
                              if (show) {
                                layer.setStyle({ color: '#FF9800', fillColor: '#FF9800', fillOpacity: 0.35, weight: 2 });
                              } else {
                                layer.setStyle({ color: data.color || '#000', fillColor: data.color || '#000', fillOpacity: data.opacity || 0.1, weight: 0.5 });
                              }
                            }
                          } catch (e) { }
                        });
                      }
                    } catch (e) { }

                    try {
                      if (typeof sectorLayers !== 'undefined' && sectorLayers instanceof Map) {
                        sectorLayers.forEach((layer, lid) => {
                          try {
                            if (!layer) return;
                            const matches = layerMatchesAnyAirport(layer);
                            if (matches) {
                              if (show) {
                                layer.setStyle({ color: '#FF9800', fillColor: '#FF9800', fillOpacity: 0.35, weight: 2 });
                              } else {
                                const def = sectorDefinitions.get(lid) || {};
                                layer.setStyle({ color: def.color || '#000', fillColor: def.color || '#000', fillOpacity: 0.0, weight: 3.5 });
                              }
                            }
                          } catch (e) { }
                        });
                      }
                    } catch (e) { }

                    if (!marker._centerHighlightLayer && show) {
                      try {
                        const defs = window.SECTOR_DEFS || (typeof SECTOR_DEFS !== 'undefined' ? SECTOR_DEFS : []);
                        const def = defs.find(d => String(d.id || '').toUpperCase() === String(centerCode).toUpperCase());
                        if (def && def.centerline && def.centerline.length) {
                          const latlngs = def.centerline.map(p => waypointPositionToLatLng(p.px, p.py));
                          marker._centerHighlightLayer = L.polygon(latlngs, {
                            color: '#FF9800', fillColor: '#FF9800', fillOpacity: 0.3, weight: 2, interactive: false
                          }).addTo(map);
                        }
                      } catch (e) { }
                    } else if (!show && marker._centerHighlightLayer) {
                      try { map.removeLayer(marker._centerHighlightLayer); } catch (e) { }
                      marker._centerHighlightLayer = null;
                    }
                  } catch (e) { }
                };

                try {
                  const badgeEls = popupEl.querySelectorAll('.ap-badge, .ap-icao-text');
                  const wrapperEl = popupEl.querySelector('.ap-squares-wrap');
                  const isBadgeTypeActive = (type) => {
                    if (!type) return false;
                    if (type === 'icao') return true;
                    if (type === 'atis') return Boolean(st.atis);
                    if (type === 'center') return Boolean(hasCenter);
                    if (type === 'tower') return Boolean(hasTower);
                    if (type === 'ground') return Boolean(hasGround);
                    return false;
                  };

                  badgeEls.forEach(be => {
                    const isIcaoText = be.classList.contains('ap-icao-text');
                    const isBadge = be.classList.contains('ap-badge');
                    if (!isIcaoText && !isBadge) return;
                    let badgeType = null;
                    if (isIcaoText) badgeType = 'icao';
                    else if (be.classList.contains('center')) badgeType = 'center';
                    else if (be.classList.contains('tower')) badgeType = 'tower';
                    else if (be.classList.contains('ground')) badgeType = 'ground';
                    else if (be.classList.contains('atis')) badgeType = 'atis';
                    else if (be.classList.contains('icao')) badgeType = 'icao';

                    if (!isBadgeTypeActive(badgeType)) return;

                    be.addEventListener('pointerenter', (ev) => {
                      try {
                        try { markHoverEnter(); } catch (e) { }
                        if (marker._hoverBoxTimer) { clearTimeout(marker._hoverBoxTimer); marker._hoverBoxTimer = null; }
                        try { if (wrapperEl && wrapperEl.classList) wrapperEl.classList.add('hover-expanded'); } catch (e) { }
                        showHoverBox(be, badgeType);
                        if (badgeType === 'center') highlightCenterAirspace(true);
                      } catch (e) { }
                    });
                    be.addEventListener('pointerleave', (ev) => {
                      try { markHoverLeave(); } catch (e) { }
                      hideHoverBox(300);
                      if (badgeType === 'center') highlightCenterAirspace(false);
                    });
                  });

                  if (wrapperEl) {
                    wrapperEl.addEventListener('pointerenter', () => {
                      try { if (marker._hoverBoxTimer) { clearTimeout(marker._hoverBoxTimer); marker._hoverBoxTimer = null; } if (wrapperEl.classList) wrapperEl.classList.add('hover-expanded'); markHoverEnter(); } catch (e) { }
                    });
                    wrapperEl.addEventListener('pointerleave', () => {
                      try { markHoverLeave(); hideHoverBox(300); if (wrapperEl.classList) wrapperEl.classList.remove('hover-expanded'); } catch (e) { }
                    });
                  }

                  marker._hoverBoxEl && marker._hoverBoxEl.addEventListener('pointerenter', (ev) => { try { if (marker._hoverBoxTimer) { clearTimeout(marker._hoverBoxTimer); marker._hoverBoxTimer = null; } markHoverEnter(); } catch (e) { } });
                  marker._hoverBoxEl && marker._hoverBoxEl.addEventListener('pointerleave', (ev) => { try { markHoverLeave(); } catch (e) { } hideHoverBox(500); });
                } catch (e) { }
              } catch (e) { }

              const renderPanel = (panelEl, data, panelType) => {
                if (!panelEl) return;
                if (!data || !data.length) { panelEl.innerHTML = ''; return; }
                const ctrl = data[0];
                const freq = ctrl.frequency || ctrl.freq || '---';
                const user = ctrl.discord || ctrl.user || ctrl.username || ctrl.name || 'Unknown';
                const duration = formatHhMmFromSeconds(ctrl.secondsOnline || ctrl.timeOnline || ctrl.duration || ctrl.time || 0);
                let callsign = ctrl.callsign || ctrl.airport || name;
                if (panelType === 'tower') callsign = `${name}_TWR`;
                else if (panelType === 'ground') callsign = `${name}_GND`;
                panelEl.innerHTML = `
                  <div class="ap-row"><span class="ap-label">${callsign}</span><span class="ap-value">${freq}</span></div>
                  <div class="ap-row"><span class="ap-label">${user}</span><span class="ap-value">${duration}</span></div>
                `;
              };

              const renderAtisPanel = (panelEl, atis) => {
                if (!panelEl) return;
                if (!atis) { panelEl.innerHTML = ''; return; }
                const info = `Info ${atis.letter || atis.ident || 'A'}`;
                const user = atis.editor || atis.user || atis.pilot || 'Unknown';
                const time = formatHhMmFromSeconds(atis.elapsed || atis.age || 0);
                let linesHtml = '';

                try {
                  const lines = atis.lines || (atis.content ? String(atis.content).split('\\n') : []);
                  if (Array.isArray(lines) && lines.length > 0) {
                    linesHtml = '<div class=\"ap-atis-lines\">' + lines.map(l => `<div class=\"ap-atis-line\">${String(l).trim()}</div>`).join('') + '</div>';
                  }
                } catch (e) { }
                panelEl.innerHTML = `
                  <div class="ap-atis-header">
                    <span class="ap-atis-info">${info}</span>
                    <span class="ap-atis-divider"></span>
                    <span class="ap-atis-user">${user}</span>
                    <span class="ap-atis-divider"></span>
                    <span class="ap-atis-time">${time}</span>
                  </div>
                  ${linesHtml}
                `;
              };

              const setVisiblePanel = (key) => {
                panels.forEach(p => {
                  const isTarget = p.dataset.panel === key;
                  p.classList.toggle('visible', isTarget);
                  if (isTarget) {
                    try {
                      try {
                        const panelKey = p.dataset.panel;
                        if (panelKey === 'center') renderPanel(p, controllersByPos.center || [], 'center');
                        else if (panelKey === 'tower') renderPanel(p, controllersByPos.tower || [], 'tower');
                        else if (panelKey === 'ground') renderPanel(p, controllersByPos.ground || [], 'ground');
                        else if (panelKey === 'atis') renderAtisPanel(p, (typeof getAtisForAirport === 'function') ? getAtisForAirport(name) : null);
                      } catch (e) { }
                      const mapRect3 = map.getContainer().getBoundingClientRect();
                      const markerPt3 = map.latLngToContainerPoint(marker.getLatLng());
                      const absoluteX3 = mapRect3.left + markerPt3.x;
                      const popupRect = popupEl.getBoundingClientRect();
                      const relLeft = Math.round(absoluteX3 - popupRect.left);
                      if (pointer.parentElement !== popupEl) popupEl.appendChild(pointer);
                      pointer.style.position = 'absolute';
                      pointer.style.left = `${relLeft}px`;
                      pointer.style.removeProperty('top');
                      pointer.style.transform = 'translateX(-50%)';
                      pointer.style.pointerEvents = 'none';
                    } catch (e) { /* ignore */ }
                  } else {
                    try { p.innerHTML = ''; } catch (e) { }
                  }
                });
              };

              // Position traffic column absolutely so it doesn't affect the
              // horizontal centering of the main squares wrapper.
              try {
                const trafficEl = popupEl.querySelector('.ap-traffic-outer');
                const wrapper = popupEl.querySelector('.ap-squares-wrap');
                if (trafficEl && wrapper) {
                  try { if (trafficEl.parentElement !== popupEl) popupEl.appendChild(trafficEl); } catch (e) { }
                  trafficEl.style.position = 'absolute';
                  const popupRect = popupEl.getBoundingClientRect();
                  const wrapRect = wrapper.getBoundingClientRect();
                  const left = Math.round(wrapRect.right - popupRect.left + 8);
                  const top = Math.round(wrapRect.top - popupRect.top);
                  trafficEl.style.left = `${left}px`;
                  trafficEl.style.top = `${top}px`;
                  trafficEl.style.transform = 'none';
                  // Allow pointer events so hovering over traffic items keeps the popup open
                  trafficEl.style.pointerEvents = 'auto';
                }
              } catch (e) { /* ignore */ }

              const highlightAirspace = (active) => {
                // Airspace highlighting removed — no-op
                return;
              };

              badgeNodes.forEach(b => {
                const panelKey = b.dataset.panel;
                const isActive = !(b.classList.contains('inactive'));
                b.addEventListener('mouseenter', () => {
                  if (!isActive) return;
                  if (panelKey === 'center') highlightAirspace(true);
                  setVisiblePanel(panelKey);
                  markHoverEnter();
                });
                b.addEventListener('mouseleave', () => {
                  if (!isActive) return;
                  if (panelKey === 'center') highlightAirspace(false);
                  setVisiblePanel(null);
                  markHoverLeave();
                });
                // Click toggles the fold-out panel
                b.addEventListener('click', (ev) => {
                  try {
                    if (!isActive) return;
                    ev.stopPropagation();
                    const currentlyVisible = Array.from(panels || []).some(p => p.dataset.panel === panelKey && p.classList.contains('visible'));
                    if (currentlyVisible) {
                      setVisiblePanel(null);
                      if (panelKey === 'center') highlightAirspace(false);
                    } else {
                      setVisiblePanel(panelKey);
                      if (panelKey === 'center') highlightAirspace(true);
                      markHoverEnter();
                    }
                  } catch (e) { }
                });
              });

              if (fold) {
                fold.addEventListener('mouseenter', markHoverEnter);
                fold.addEventListener('mouseleave', () => { setVisiblePanel(null); highlightAirspace(false); markHoverLeave(); });
              }
            }
          } catch (e) { /* ignore attach errors */ }
        } catch (err) { /* ignore */ }
      });

      // Ensure marker mouseout uses a slightly longer delay to avoid stray closes
      marker.off && marker.off('mouseout');
      marker.on('mouseout', (e) => {
        try {
          if (marker._airportStatusPopup) {
            if (marker._airportPopupCloseTimer) clearTimeout(marker._airportPopupCloseTimer);
            marker._airportPopupCloseTimer = setTimeout(() => { try { marker.closePopup(); } catch (e) { } marker._airportStatusPopup = null; }, 200);
          }
        } catch (err) { }
      });
    }
  });
}

document.addEventListener('DOMContentLoaded', function () {
  const navTab = document.getElementById('nav-tab');
  if (navTab) {
    navTab.addEventListener('click', function () {
      // Try to get route from VNAS or FLPN. If none, open the Nav tool window
      let route = null;
      if (window.vnasManager && window.vnasManager.manualWaypoints && window.vnasManager.manualWaypoints.length > 1) {
        route = (window.vnasManager.route || []).length > 1 ? window.vnasManager.route : null;
      }
      if (!route && typeof window.parseFLPN === 'function') {
        const flpnInput = document.getElementById('flpn-route');
        if (flpnInput && flpnInput.value) route = window.parseFLPN(flpnInput.value);
      }

      // If we have a valid route, open Nav tool with it; otherwise simply open the Nav tool
      if (route && route.length > 1) {
        if (window.navToolManager) window.navToolManager.showRoute(route);
        else showNavTool(route);
      } else {
        // Open or toggle the Nav tool window and let the user paste or load a route there.
        if (window.navToolManager) {
          const wasHidden = window.navToolManager.navWindow ? window.navToolManager.navWindow.classList.contains('hidden') : true;
          if (wasHidden) window.navToolManager.updateNavVisibility(true);
          else window.navToolManager.updateNavVisibility(false);
        } else {
          // Fallback: notify user via in-app status (avoid browser alert/prompt)
          if (typeof window.flightPlanManager === 'object' && typeof window.flightPlanManager.updateStatus === 'function') {
            window.flightPlanManager.updateStatus('Open the Nav tool and paste a route into it.', 'info');
          }
        }
      }
    });
  }
  const groundVizTab = document.getElementById('groundviz-tab');
  if (groundVizTab) {
    groundVizTab.addEventListener('click', function () {
      if (window.groundVizManager) {
        const wasHidden = window.groundVizManager.groundWindow ? window.groundVizManager.groundWindow.classList.contains('hidden') : true;
        if (wasHidden) window.groundVizManager.updateVisibility(true);
        else window.groundVizManager.updateVisibility(false);
      } else {
        if (typeof window.flightPlanManager === 'object' && typeof window.flightPlanManager.updateStatus === 'function') {
          window.flightPlanManager.updateStatus('Open the Ground Visualization tool from the sidebar.', 'info');
        }
      }
    });
  }
});

const toggleWaypointsElement = document.getElementById("toggle-waypoints");
if (toggleWaypointsElement) {
  toggleWaypointsElement.addEventListener("change", (e) => {
    waypointsEnabled = e.target.checked;
    if (waypointsEnabled) {
      renderFixes(Fixes);
    } else {
      hideWaypointMarkers();
    }
  });
}

function getSidStarWaypoints(sidStarName) {
  const sidStar = SIDS_STARS.find(s => s.name === sidStarName);
  if (!sidStar) return [];
  return sidStar.waypoints.map(wp => {
    const base = Waypoints.find(w => w.name === wp.name);
    return base ? { ...base, ...wp } : null;
  }).filter(Boolean);
}

function renderSidStarRoute(sidStarName, options = {}) {
  const waypoints = getSidStarWaypoints(sidStarName);
  if (waypoints.length < 2) return null;
  const latLngs = waypoints.map(wp => waypointPositionToLatLng(wp.px, wp.py));
  const polyline = L.polyline(latLngs, {
    color: options.color || 'orange',
    weight: options.weight || 3,
    dashArray: options.dashArray || '8,8',
    opacity: options.opacity || 0.8
  }).addTo(map);

  for (let i = 0; i < waypoints.length - 1; i++) {
    const wpA = waypoints[i];
    const wpB = waypoints[i + 1];
    const midLat = (waypointPositionToLatLng(wpA.px, wpA.py)[0] + waypointPositionToLatLng(wpB.px, wpB.py)[0]) / 2;
    const midLng = (waypointPositionToLatLng(wpA.px, wpA.py)[1] + waypointPositionToLatLng(wpB.px, wpB.py)[1]) / 2;
    const label = L.popup({
      closeButton: false,
      autoClose: false,
      className: "sidstar-leg-popup"
    })
      .setLatLng([midLat, midLng])
      .setContent(`
  Alt: ${formatConstraint(wpB.altitude, "ft")}<br>
  Spd: ${formatConstraint(wpB.speed, "kt")}<br>
  Hdng: ${wpB.heading ?? "—"}°
`)
      .addTo(map);
  }
  return polyline;
}

let wHeld = false;
let startPoint = null;
let tempLine = null;
let infoLabel = null;

function calculatePixelDistance(p1, p2) {
  const dx = p2.lng - p1.lng;
  const dy = p2.lat - p1.lat;
  return Math.sqrt(dx * dx + dy * dy);
}

function calculateStuds(p1, p2) {
  const dx = p2.lng - p1.lng;
  const dy = p2.lat - p1.lat;
  const pixelDistance = Math.sqrt(dx * dx + dy * dy);
  return pixelDistance * 6.6675;
}

function calculateDistanceNauticalMiles(p1, p2) {
  return calculateStuds(p1, p2) / 3307.14286;
}

function calculateDistanceMeters(p1, p2) {
  return calculateStuds(p1, p2) * 0.56;
}

function calculateAngle(p1, p2) {
  const dx = p2.lng - p1.lng;
  const dy = p2.lat - p1.lat;
  let angleDeg = (Math.atan2(dx, dy) * 180) / Math.PI;
  if (angleDeg < 0) angleDeg += 360;
  return angleDeg.toFixed(1);
}

document.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "w") {
    wHeld = true;
  }
});

document.addEventListener("keyup", (e) => {
  if (e.key.toLowerCase() === "w") {
    wHeld = false;
    if (tempLine) {
      map.removeLayer(tempLine);
      tempLine = null;
    }
    if (infoLabel) {
      map.removeLayer(infoLabel);
      infoLabel = null;
    }
    startPoint = null;
  }
});

map.on("click", (e) => {
  if (!wHeld) return;
  startPoint = e.latlng;
});

map.on("mousemove", (e) => {
  if (!wHeld || !startPoint) return;

  const endPoint = e.latlng;
  const points = [startPoint, endPoint];

  if (tempLine) {
    tempLine.setLatLngs(points);
  } else {
    tempLine = L.polyline(points, {
      color: 'red',
      weight: 2,
      opacity: 0.8,
      dashArray: "53.571428571428576,53.571428571428576"
    }).addTo(map);
  }

  const studs = calculateStuds(startPoint, endPoint).toFixed(2);
  const nmi = calculateDistanceNauticalMiles(startPoint, endPoint).toFixed(2);
  const meters = calculateDistanceMeters(startPoint, endPoint).toFixed(2);
  const angle = calculateAngle(startPoint, endPoint);

  const content = `🧭 ${angle}°<br>🪜 ${studs} studs<br>📏 ${nmi} NMi<br>📐 ${meters} m`;

  if (infoLabel) {
    infoLabel.setLatLng(endPoint);
    infoLabel.setContent(content);
  } else {
    infoLabel = L.popup({
      closeButton: false,
      autoClose: false,
      className: "line-info-popup"
    })
      .setLatLng(endPoint)
      .setContent(content)
      .addTo(map);
  }
});

document.querySelectorAll('.section-toggle').forEach(button => {
  button.addEventListener('click', () => {
    const section = button.parentElement;
    const isOpen = section.classList.contains('active');

    document.querySelectorAll('.section').forEach(s => {
      s.classList.remove('active');
      s.querySelector('.section-toggle').classList.remove('open');
    });

    if (!isOpen) {
      section.classList.add('active');
      button.classList.add('open');
    }
  });
});

/**
 * Manages all functionality for a floating, multi-tab notepad.
 */
class NotepadManager {
  constructor(notifier) {
    this.notifier = notifier;
    this.notepadWindow = document.getElementById("notepad-window");
    this.notepadTab = document.getElementById("notepad-tab");
    this.closeButton = document.getElementById("close-notepad");
    this.popoutButton = document.getElementById("popout-notepad");
    this.notepadHeader = document.getElementById("notepad-header");
    this.notepadContent = document.getElementById("notepad-content");
    this.textbox = document.getElementById("textbox");
    this.resizeHandles = document.querySelectorAll("#notepad-window .resize-handle");

    this.tabBar = null;
    this.timestampLabel = null;

    this.tabs = {};
    this.activeTabId = null;

    this.isDragging = false;
    this.isResizing = false;
    this.initialDragX = 0;
    this.initialDragY = 0;

    this.init();
  }

  init() {
    if (!this.notepadWindow || !this.notepadTab) {
      console.error("Notepad initialization failed: Core elements not found.");
      return;
    }

    this.injectDynamicElements();
    this.setupEventListeners();
    this.setupKeyboardShortcuts();
    this.loadStateFromStorage();
    this.renderAllTabs();
    this.activateTab(this.activeTabId);
    this.updateNotepadVisibility(false);

    window.addEventListener("message", (event) => {
      if (event.data === "notepad-alive") {
        // notepad is active
      }
    });

    // Load and apply window state
    const defaultState = { left: 150, top: 0, width: 400, height: 400 };
    const windowState = loadWindowState('notepad', this.notepadWindow, defaultState);
    applyWindowState(this.notepadWindow, windowState);
  }

  injectDynamicElements() {
    this.tabBar = document.createElement("div");
    this.tabBar.id = "notepad-tab-bar";
    this.notepadWindow.insertBefore(this.tabBar, this.notepadContent);

    this.timestampLabel = document.createElement("div");
    this.timestampLabel.className = "timestamp-label";
    this.notepadWindow.appendChild(this.timestampLabel);
  }

  setupEventListeners() {
    this.notepadTab.addEventListener("click", () => this.updateNotepadVisibility(true));
    this.closeButton.addEventListener("click", () => this.updateNotepadVisibility());
    if (this.popoutButton) {
      this.popoutButton.addEventListener("click", () => this.openNotepadInNewWindow());
    }

    // Formats button and panel
    const formatsBtn = document.getElementById('notepad-formats-btn');
    const formatsPanel = document.getElementById('notepad-formats-panel');
    if (formatsBtn && formatsPanel) {
      formatsBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        // Toggle dropdown visibility
        formatsPanel.classList.toggle('hidden');
      });

      // Close dropdown when clicking outside
      document.addEventListener('click', (e) => {
        const dropdown = document.getElementById('notepad-format-dropdown');
        if (dropdown && !dropdown.contains(e.target)) {
          formatsPanel.classList.add('hidden');
        }
      });

      // Handle clicks inside the panel: choose a per-note format
      formatsPanel.addEventListener('click', (e) => {
        e.stopPropagation();
        const btn = e.target.closest('.notepad-format-item');
        if (!btn) return;
        const fmt = btn.dataset.format;
        if (!fmt) return;
        try {
          // Apply the chosen format to the active tab
          if (!this.activeTabId) return;
          // Normalize incoming format names
          let chosen = fmt;
          if (chosen === 'timestamp' || chosen === 'callsign') chosen = 'Blank';
          // For now: 'Blank' and 'CRAFT' are real formats
          this.applyFormatToTab(this.activeTabId, chosen);
          // Close dropdown after selection
          formatsPanel.classList.add('hidden');
        } catch (err) { console.warn('format selection failed', err); }
      });

      // Close dropdown when clicking outside
      document.addEventListener('click', (ev) => {
        try {
          if (!formatsPanel) return;
          if (formatsPanel.classList.contains('hidden')) return;
          const tgt = ev.target;
          if (tgt && (tgt.closest && (tgt.closest('#notepad-formats-panel') || tgt.closest('#notepad-formats-btn')))) return;
          formatsPanel.classList.add('hidden');
        } catch (e) { }
      });
    }

    // Update formats label helper (exposed to instance)
    this.updateFormatsButtonLabel = () => {
      try {
        const btn = document.getElementById('notepad-formats-btn');
        if (!btn) return;
        // Just keep the arrow - button is compact now
        btn.textContent = '▾';
      } catch (e) { }
    };

    this.setupDragging();
    this.setupResizing();

    // Bring window to front when clicked
    this.notepadWindow.addEventListener("mousedown", () => {
      bringWindowToFront(this.notepadWindow);
    });

    this.textbox.addEventListener("input", () => this.handleTextInput());

    // Prevent users from deleting the protected craft labels
    // Use beforeinput to robustly prevent deletion/paste that would remove labels
    this.textbox.addEventListener('beforeinput', (e) => {
      if (!this.activeTabId) return;
      try {
        const inputType = e.inputType;
        if (!inputType) return;
        // If the operation removes or replaces content, ensure it doesn't touch craft labels
        const destructive = inputType.startsWith('delete') || inputType === 'insertFromPaste' || inputType === 'insertReplacementText' || inputType === 'insertFromDrop' || inputType === 'deleteByCut';
        if (!destructive) return;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        // Clone contents of the selection and search for protected labels
        const frag = range.cloneContents();
        if (!frag) return;
        if (frag.querySelector && frag.querySelector('.craft-label')) {
          e.preventDefault();
          return;
        }
        // Also check if the caret is adjacent to a protected label (deleting backward/forward)
        const startNode = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
        const endNode = range.endContainer.nodeType === 3 ? range.endContainer.parentElement : range.endContainer;
        if ((startNode && startNode.closest && startNode.closest('.craft-label')) || (endNode && endNode.closest && endNode.closest('.craft-label'))) {
          e.preventDefault();
        }
      } catch (err) { }
    });

    // Prevent paste that would overwrite labels
    this.textbox.addEventListener('paste', (e) => {
      try {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        const frag = range.cloneContents();
        if (frag && frag.querySelector && frag.querySelector('.craft-label')) {
          e.preventDefault();
        }
      } catch (err) { }
    });

    // Extra keydown guard: prevent Backspace/Delete from removing adjacent craft-labels
    this.textbox.addEventListener('keydown', (e) => {
      try {
        if (e.key !== 'Backspace' && e.key !== 'Delete') return;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        // If selection is not collapsed, let beforeinput handler handle it
        if (!range.collapsed) return;

        const node = range.startContainer;
        const offset = range.startOffset;

        // Helper to find nearest element node containing caret
        const el = (node.nodeType === 3) ? node.parentElement : node;
        if (!el) return;

        if (e.key === 'Backspace') {
          // If caret at start of this node and previousElementSibling is a craft-label, block
          if (offset === 0) {
            const prev = el.previousElementSibling;
            if (prev && prev.classList && prev.classList.contains('craft-label')) {
              e.preventDefault();
            }
          }
        }

        if (e.key === 'Delete') {
          // If caret at end of this node and nextElementSibling is a craft-label, block
          let atEnd = false;
          if (node.nodeType === 3) atEnd = offset === node.length;
          else atEnd = el.childNodes.length === 0 || offset === el.childNodes.length;
          if (atEnd) {
            const nxt = el.nextElementSibling;
            if (nxt && nxt.classList && nxt.classList.contains('craft-label')) {
              e.preventDefault();
            }
          }
        }
      } catch (err) { }
    });

    // Observe mutations to restore craft labels if someone manages to remove them
    try {
      if (window.MutationObserver && !this._craftObserver) {
        this._craftObserver = new MutationObserver((mutations) => {
          // Only act on active tab
          if (!this.activeTabId) return;
          for (const m of mutations) {
            if (m.type === 'childList' && (m.removedNodes && m.removedNodes.length)) {
              // If any craft-label removed, restore template
              const removedContainsLabel = Array.from(m.removedNodes).some(n => {
                try { return n.querySelector && n.querySelector('.craft-label'); } catch (e) { return false; }
              });
              if (removedContainsLabel) {
                this._ensureCraftLabelsPresent(this.activeTabId);
                break;
              }
            }
          }
        });
        this._craftObserver.observe(this.textbox, { childList: true, subtree: true });
      }
    } catch (e) { }
  }

  setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const metaKey = isMac ? e.metaKey : e.ctrlKey;

      if (metaKey && e.altKey) {
        if (e.key.toLowerCase() === 'n') {
          e.preventDefault();
          this.createNewTab();
          if (this.notepadWindow.classList.contains('hidden')) {
            this.updateNotepadVisibility(true);
          }
        }

        if (e.key.toLowerCase() === 'w') {
          e.preventDefault();
          if (this.activeTabId) {
            this.closeTab(this.activeTabId);
          }
        }
      }
    });
  }

  insertTextAtCursor(text) {
    if (!this.textbox) return;
    const el = this.textbox;
    el.focus();
    try {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) {
        el.appendChild(document.createTextNode(text));
        return;
      }
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const node = document.createTextNode(text);
      range.insertNode(node);
      // Move caret after inserted node
      range.setStartAfter(node);
      range.setEndAfter(node);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {
      // Fallback: append
      el.innerText = (el.innerText || '') + text;
    }
  }

  openNotepadInNewWindow() {
    const newWin = window.open("notepad.html", "_blank", "width=600,height=500");

    if (!newWin) return;

    const currentTabData = {
      [this.activeTabId]: this.tabs[this.activeTabId]
    };

    const syncData = () => {
      try {
        newWin.localStorage.setItem("notepadTabs", JSON.stringify(currentTabData));
        newWin.localStorage.setItem("notepadActiveTab", this.activeTabId);
        newWin.localStorage.setItem("notepadVisible", "true");
      } catch (e) {
        console.warn("Sync failed:", e);
      }
    };

    const interval = setInterval(() => {
      if (newWin.document && newWin.document.readyState === "complete") {
        syncData();
        clearInterval(interval);
      }
    }, 100);

    this.updateNotepadVisibility(false);
  }

  loadStateFromStorage() {
    try {
      const savedTabs = JSON.parse(localStorage.getItem("notepadTabs") || "{}");
      const savedActiveTabId = localStorage.getItem("notepadActiveTab");


      // Force Blank format and empty content for ALL tabs to ensure we always start Blank
      this.tabs = {};
      for (const k of Object.keys(savedTabs || {})) {
        const saved = savedTabs[k] || {};
        this.tabs[k] = {
          content: '',
          timestamp: null,
          format: 'Blank',
          craftValues: null,
          title: saved.title || ''
        };
      }

      this.activeTabId = savedActiveTabId;

      if (Object.keys(this.tabs).length === 0) {
        this.createNewTab();
      }

      if (!this.activeTabId || !this.tabs[this.activeTabId]) {
        this.activeTabId = Object.keys(this.tabs)[0];
      }
    } catch (error) {
      console.warn('Failed to load notepad state from localStorage:', error);
      this.tabs = {};
      this.createNewTab();
    }
  }

  saveTabsToStorage() {
    try {
      localStorage.setItem("notepadTabs", JSON.stringify(this.tabs));
      localStorage.setItem("notepadActiveTab", this.activeTabId);
    } catch (error) {
      console.warn('Failed to save notepad state to localStorage:', error);
    }
  }

  // Apply a named format to a tab (set tab.format and optionally populate template)
  applyFormatToTab(tabId, formatName) {
    if (!tabId || !this.tabs[tabId]) return;
    this.tabs[tabId].format = formatName || 'Blank';

    const tab = this.tabs[tabId];
    // Blank: always clear content
    if (formatName === 'Blank') {
      tab.content = '';
      tab.craftValues = null;
      if (this.activeTabId === tabId && this.textbox) this.textbox.innerHTML = '';
    }

    if (formatName === 'CRAFT') {
      // Build rows: C, R, A, F, T, Remarks — placed directly into the contenteditable textbox
      const rows = [
        ['C', 'learance Limit'],
        ['R', 'oute'],
        ['A', 'ltitude'],
        ['F', 'requency'],
        ['T', 'ransponder (Squawk)'],
        ['Remarks', 'Additional/Remarks']
      ];

      const craftHtml = rows.map(([key, label]) => {
        const initial = key === 'Remarks' ? 'R' : key;
        const rest = key === 'Remarks' ? label : label;
        return `<div class="craft-line"><span class="craft-label" contenteditable="false" data-protected="true"><strong class="craft-initial">${initial}</strong><span class="craft-rest">${rest}:</span></span> <span class="craft-value" contenteditable="true"></span></div>`;
      }).join('');

      tab.content = craftHtml;
      if (this.activeTabId === tabId && this.textbox) {
        this.textbox.style.display = 'block';
        this.textbox.innerHTML = tab.content;
      }
    }

    // Update UI to reflect new format
    this.updateFormatsButtonLabel();
    this.saveTabsToStorage();
  }

  // Escape HTML in values to prevent breaking markup
  escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  _wireCraftInputs(tabId) {
    try {
      const inputs = this.textbox.querySelectorAll('.craft-input');
      inputs.forEach(inp => {
        // ensure input doesn't remove label by stopping propagation of delete/cut events
        inp.addEventListener('input', () => {
          const k = inp.dataset.key || 'Remarks';
          if (!this.tabs[tabId].craftValues) this.tabs[tabId].craftValues = { C: '', R: '', A: '', F: '', T: '', Remarks: '' };
          this.tabs[tabId].craftValues[k] = inp.value;
          this.saveTabsToStorage();
        });
        inp.addEventListener('keydown', (e) => {
          // Prevent key combos that could remove the input element itself
          if ((e.ctrlKey || e.metaKey) && e.key && (e.key.toLowerCase() === 'x')) {
            e.preventDefault();
          }
        });
      });
    } catch (e) { }
  }

  // Render the structured CRAFT form into the dedicated container
  _renderCraftForm(tabId) {
    try {
      const container = document.getElementById('craft-form-container');
      if (!container) return;
      const tab = this.tabs[tabId];
      if (!tab || tab.format !== 'CRAFT') {
        container.classList.add('hidden');
        container.setAttribute('aria-hidden', 'true');
        return;
      }

      container.classList.remove('hidden');
      container.setAttribute('aria-hidden', 'false');
      container.innerHTML = '';

      const rows = [
        ['C', 'Clearence Limit'],
        ['R', 'Route'],
        ['A', 'Altitude'],
        ['F', 'Frequency'],
        ['T', 'Transponder (Squawk)'],
        ['Remarks', 'Additional/Remarks']
      ];

      rows.forEach(([key, label]) => {
        const row = document.createElement('div');
        row.className = 'craft-row';

        const lab = document.createElement('div');
        lab.className = 'craft-label';
        // Use single-letter bold for the primary fields
        if (key.length === 1) {
          lab.innerHTML = `<strong>${key}</strong> ${label}:`;
        } else {
          lab.textContent = `${label}:`;
        }

        const inp = document.createElement('input');
        inp.className = 'craft-input';
        inp.dataset.key = key === 'Remarks' ? 'Remarks' : key;
        inp.value = tab.craftValues && tab.craftValues[inp.dataset.key] ? tab.craftValues[inp.dataset.key] : '';
        inp.type = 'text';

        inp.addEventListener('input', () => {
          if (!this.tabs[tabId].craftValues) this.tabs[tabId].craftValues = { C: '', R: '', A: '', F: '', T: '', Remarks: '' };
          this.tabs[tabId].craftValues[inp.dataset.key] = inp.value;
          this.saveTabsToStorage();
        });

        // Prevent cutting the input element itself
        inp.addEventListener('keydown', (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key && (e.key.toLowerCase() === 'x')) {
            e.preventDefault();
          }
        });

        row.appendChild(lab);
        row.appendChild(inp);
        container.appendChild(row);
      });

      // Hide the editable textbox so users can't accidentally delete labels
      if (this.textbox) this.textbox.style.display = 'none';
    } catch (e) { }
  }

  _hideCraftForm() {
    try {
      const container = document.getElementById('craft-form-container');
      if (!container) return;
      container.classList.add('hidden');
      container.setAttribute('aria-hidden', 'true');
      if (this.textbox) this.textbox.style.display = 'block';
    } catch (e) { }
  }

  // Restore craft template if any protected labels are removed
  _ensureCraftLabelsPresent(tabId) {
    try {
      const tab = this.tabs[tabId];
      if (!tab || tab.format !== 'CRAFT') return;
      const hasLabel = !!this.textbox.querySelector('.craft-label');
      if (!hasLabel) {
        // Rebuild template preserving values
        const values = tab.craftValues || { C: '', R: '', A: '', F: '', T: '', Remarks: '' };
        const rows = [
          ['C', 'learance Limit'],
          ['R', 'oute'],
          ['A', 'ltitude'],
          ['F', 'requency'],
          ['T', 'ransponder (Squawk)'],
          ['Remarks', 'Additional/Remarks']
        ];
        const craftHtml = rows.map(([key, label]) => {
          const initial = key === 'Remarks' ? 'R' : key;
          const rest = key === 'Remarks' ? label : label;
          return `<div class="craft-line"><span class="craft-label" contenteditable="false" data-protected="true"><strong class="craft-initial">${initial}</strong><span class="craft-rest">${rest}:</span></span> <span class="craft-value" contenteditable="true"></span></div>`;
        }).join('');
        tab.content = craftHtml;
        if (this.activeTabId === tabId && this.textbox) {
          this.textbox.innerHTML = tab.content;
          this._wireCraftInputs(tabId);
        }
      }
    } catch (e) { }
  }

  renderAllTabs() {
    this.tabBar.innerHTML = "";

    const tabIds = Object.keys(this.tabs);
    tabIds.forEach((tabId, index) => {
      const tabWrapper = document.createElement("div");
      tabWrapper.className = "tab-button-wrapper";

      const tabButton = document.createElement("button");
      const title = (this.tabs[tabId] && this.tabs[tabId].title) ? this.tabs[tabId].title : `Note ${index + 1}`;
      tabButton.textContent = title;
      tabButton.dataset.tabId = tabId;
      tabButton.className = "tab-button";
      if (tabId === this.activeTabId) {
        tabButton.classList.add("active-tab");
      }
      tabButton.addEventListener("click", () => this.activateTab(tabId));

      // Allow inline renaming on double-click (replace button with input)
      tabButton.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        try {
          const currentName = tabButton.textContent || '';
          const input = document.createElement('input');
          input.type = 'text';
          input.value = currentName;
          input.className = 'tab-rename-input';
          input.style.minWidth = '80px';
          input.style.padding = '4px 8px';
          input.style.fontSize = '13px';
          input.style.borderRadius = '4px';
          input.style.border = '1px solid rgba(0,0,0,0.2)';

          // Replace the button with the input
          tabWrapper.replaceChild(input, tabButton);
          input.focus();
          input.select();

          function commit() {
            const val = (input.value || '').trim() || currentName;
            // Save title to tab data and persist
            if (!this.tabs[tabId]) this.tabs[tabId] = {};
            this.tabs[tabId].title = val;
            this.saveTabsToStorage();
            // Restore button text and re-render tabs
            this.renderAllTabs();
          }

          const self = this;
          const onBlur = function () { commit.call(self); };
          const onKey = function (ev) {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              commit.call(self);
            } else if (ev.key === 'Escape') {
              // cancel and restore
              self.renderAllTabs();
            }
          };

          input.addEventListener('blur', onBlur);
          input.addEventListener('keydown', onKey);
        } catch (err) { /* ignore */ }
      });

      const closeButton = document.createElement("span");
      closeButton.textContent = "×";
      closeButton.className = "close-tab";
      closeButton.title = "Close this note";
      closeButton.addEventListener("click", (e) => {
        e.stopPropagation();
        this.closeTab(tabId);
      });

      tabWrapper.appendChild(tabButton);
      tabWrapper.appendChild(closeButton);
      this.tabBar.appendChild(tabWrapper);
    });

    if (tabIds.length < 10) {
      const newTabButton = document.createElement("button");
      newTabButton.textContent = "+";
      newTabButton.title = "New Note";
      newTabButton.className = "new-tab-button";
      newTabButton.addEventListener("click", () => this.createNewTab());
      this.tabBar.appendChild(newTabButton);
    }

    // Ensure formats button reflects current active tab
    this.updateFormatsButtonLabel();
  }

  activateTab(tabId) {
    if (!tabId || !this.tabs[tabId]) return;

    if (this.activeTabId && this.tabs[this.activeTabId]) {
      this.tabs[this.activeTabId].content = this.textbox ? this.textbox.innerHTML : '';
      this.tabs[this.activeTabId].timestamp = new Date().toISOString();
    }

    this.activeTabId = tabId;

    const tabData = this.tabs[tabId];
    if (this.textbox) this.textbox.innerHTML = tabData.content || "";
    this.updateTimestamp(tabData.timestamp);
    this.renderAllTabs();
    this.saveTabsToStorage();
    // Update formats button label to reflect the active tab's selection
    this.updateFormatsButtonLabel();
  }

  closeTab(tabId) {
    if (!this.tabs[tabId]) return;

    delete this.tabs[tabId];

    if (this.activeTabId === tabId) {
      const remaining = Object.keys(this.tabs);
      this.activeTabId = remaining.length ? remaining[0] : null;
    }

    if (!this.activeTabId) this.createNewTab();

    this.renderAllTabs();
    this.activateTab(this.activeTabId);
    this.saveTabsToStorage();
  }

  createNewTab() {
    if (Object.keys(this.tabs).length >= 10) {
      notifier.show("Maximum of 10 notes allowed.");
      return;
    }

    const newTabId = `note-${Date.now()}`;
    const defaultIndex = Object.keys(this.tabs || {}).length + 1;
    this.tabs[newTabId] = {
      content: "",
      timestamp: null,
      format: "Blank",
      title: `Note ${defaultIndex}`
    };
    this.activeTabId = newTabId;
    this.activateTab(newTabId);
  }

  handleTextInput() {
    const now = new Date().toISOString();
    if (this.tabs[this.activeTabId]) {
      this.tabs[this.activeTabId].content = this.textbox ? this.textbox.innerHTML : '';
      this.tabs[this.activeTabId].timestamp = now;
      this.updateTimestamp(now);
      this.saveTabsToStorage();
    }
  }

  handleInlineReplacements(event) {
    // Inline replacements are not supported for contenteditable editor at the moment.
    return;
  }

  updateNotepadVisibility(toggle = true) {
    let shouldBeVisible = !(this.notepadWindow.classList.contains("hidden"));
    if (toggle) {
      shouldBeVisible = !shouldBeVisible;
    } else {
      shouldBeVisible = localStorage.getItem("notepadVisible") === "true";
    }

    this.notepadWindow.classList.toggle("hidden", !shouldBeVisible);
    this.notepadTab.classList.toggle("tab-active", shouldBeVisible);
    localStorage.setItem("notepadVisible", shouldBeVisible);

    if (shouldBeVisible) {
      this.textbox.style.display = "block";
      this.textbox.focus();
    }
  }

  hideNotepad() {
    this.notepadWindow.classList.add("hidden");
    this.notepadTab.classList.remove("tab-active");
    localStorage.setItem("notepadVisible", "false");
  }

  updateTimestamp(isoTimestamp) {
    if (!this.timestampLabel) return;
    if (!isoTimestamp) {
      // Hide the timestamp label until there is a save timestamp to avoid a dark bar on blank notes
      this.timestampLabel.style.display = 'none';
      return;
    }
    this.timestampLabel.style.display = 'block';
    const savedDate = new Date(isoTimestamp);
    const timeString = savedDate.toLocaleTimeString() + " " + savedDate.toLocaleDateString();
    this.timestampLabel.textContent = `Last saved: ${timeString}`;
  }

  setupDragging() {
    this.notepadHeader.addEventListener("mousedown", (e) => {
      if (e.target.tagName === 'BUTTON') return;
      this.isDragging = true;
      this.initialDragX = e.clientX - this.notepadWindow.offsetLeft;
      this.initialDragY = e.clientY - this.notepadWindow.offsetTop;
      document.body.style.userSelect = "none";
    });

    document.addEventListener("mousemove", (e) => {
      if (this.isDragging) {
        let newLeft = e.clientX - this.initialDragX;
        let newTop = e.clientY - this.initialDragY;

        const sidebarWidth = 150;
        newLeft = Math.max(sidebarWidth, Math.min(newLeft, window.innerWidth - this.notepadWindow.offsetWidth));
        newTop = Math.max(0, Math.min(newTop, window.innerHeight - this.notepadWindow.offsetHeight));

        this.notepadWindow.style.left = `${newLeft}px`;
        this.notepadWindow.style.top = `${newTop}px`;
      }
    });

    document.addEventListener("mouseup", () => {
      if (this.isDragging) {
        saveWindowState('notepad', this.notepadWindow);
      }
      this.isDragging = false;
      document.body.style.userSelect = "auto";
    });
  }

  setupResizing() {
    this.resizeHandles.forEach(handle => {
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.isResizing = true;

        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = this.notepadWindow.offsetWidth;
        const startHeight = this.notepadWindow.offsetHeight;
        const startLeft = this.notepadWindow.offsetLeft;
        const startTop = this.notepadWindow.offsetTop;

        const minWidth = 300;
        const minHeight = 200;
        const sidebarWidth = 150;

        const doResize = (moveEvent) => {
          const dx = moveEvent.clientX - startX;
          const dy = moveEvent.clientY - startY;

          if (handle.classList.contains('right')) {
            this.notepadWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
          } else if (handle.classList.contains('left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.notepadWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.notepadWindow.style.width = `${newWidth}px`;
          } else if (handle.classList.contains('bottom')) {
            this.notepadWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top')) {
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.notepadWindow.style.height = `${newHeight}px`;
            this.notepadWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('bottom-right')) {
            this.notepadWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            this.notepadWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('bottom-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.notepadWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.notepadWindow.style.width = `${newWidth}px`;
            this.notepadWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top-right')) {
            this.notepadWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.notepadWindow.style.height = `${newHeight}px`;
            this.notepadWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('top-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.notepadWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.notepadWindow.style.width = `${newWidth}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.notepadWindow.style.height = `${newHeight}px`;
            this.notepadWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          }
        };

        const stopResize = () => {
          document.removeEventListener('mousemove', doResize);
          document.removeEventListener('mouseup', stopResize);
          this.isResizing = false;
          saveWindowState('notepad', this.notepadWindow);
          try { ensureMapInvalidate(); } catch (e) { }
        };

        document.addEventListener('mousemove', doResize);
        document.addEventListener('mouseup', stopResize);
      });
    });
  }
}

/**
 * Manages all functionality for a floating VNAS window.
 */
class VNASManager {
  constructor(notifier) {
    this.notifier = notifier;
    this.vnasWindow = document.getElementById("vnas-window");
    this.vnasTab = document.getElementById("vnas-tab");
    this.closeButton = document.getElementById("close-vnas");
    this.popoutButton = document.getElementById("popout-vnas");
    this.vnasHeader = document.getElementById("vnas-header");
    this.vnasContent = document.getElementById("vnas-content");
    this.textbox = document.getElementById("vnas-textbox");
    this.resizeHandles = document.querySelectorAll("#vnas-window .resize-handle");

    this.isDragging = false;
    this.isResizing = false;
    this.initialDragX = 0;
    this.initialDragY = 0;

    // VNAS profile settings
    this.maxDistance = 10; // Maximum distance in nautical miles
    this.maxAltitude = 8000; // Maximum altitude in feet at the top
    this.profileData = []; // Array of {distance, altitude} points
    this.manualWaypoints = []; // Array of manually added waypoints
    this.routePolyline = null; // Leaflet polyline for the route on the map

    this.init();
  }

  init() {
    if (!this.vnasWindow || !this.vnasTab) {
      console.error("VNAS initialization failed: Core elements not found.");
      return;
    }

    this.setupEventListeners();
    this.loadStateFromStorage();
    this.initializeDimensions();
  }

  initializeDimensions() {
    // Load and apply window state
    const defaultState = { left: 180, top: 50, width: 450, height: 400 };
    const windowState = loadWindowState('vnas', this.vnasWindow, defaultState);
    applyWindowState(this.vnasWindow, windowState);

    // Create VNAS profile canvas and controls
    this.createVNASProfile();
  }

  createVNASProfile() {
    // Clear existing content and create new structure
    this.vnasContent.style.margin = '0';
    this.vnasContent.style.padding = '0';
    this.vnasContent.style.width = '100%';
    this.vnasContent.style.height = '100%';

    this.vnasContent.innerHTML = `
      <div style="display: flex; height: 100%; width: 100%; margin: 0; padding: 0; box-sizing: border-box;">
        <div class="vnas-profile-container" style="position: relative; flex: 1; background: #1a1a1a; min-width: 0; overflow: hidden;">
          <canvas id="vnas-canvas" style="display: block;"></canvas>
        </div>
        <div class="vnas-controls" style="flex: 0 0 auto; width: 140px; padding: 4px; background: #2a2a2a; border-left: 1px solid #444; display: flex; flex-direction: column; gap: 6px; overflow-y: auto;">
          <div style="color: white; font-size: 10px;">
            <div style="margin-bottom: 4px;">
              <label style="display: block; margin-bottom: 1px; font-size: 10px;">Max Alt:</label>
              <input type="number" id="max-altitude-input" min="1000" max="99999" step="1000" value="8000" style="width: 45px; padding: 2px; background: #1a1a1a; color: white; border: 1px solid #555; border-radius: 1px; font-size: 10px;">
              <span style="font-size: 9px; color: #888;">ft</span>
            </div>
            <div style="margin-bottom: 6px;">
              <label style="display: block; margin-bottom: 1px; font-size: 10px;">Max Dist:</label>
              <input type="number" id="max-distance" min="1" max="500" value="10" style="width: 40px; padding: 2px; background: #1a1a1a; color: white; border: 1px solid #555; border-radius: 1px; font-size: 10px;">
              <span style="font-size: 9px; color: #888;">NM</span>
            </div>
          </div>
          <div style="border-top: 1px solid #444; padding-top: 6px; color: white; font-size: 10px;">
            <div style="margin-bottom: 4px;">
              <label style="display: block; margin-bottom: 2px; font-size: 10px;">FLPN Route:</label>
              <textarea id="flpn-route" placeholder="e.g. IRFD BEANS1R LOGAN EXMOR REAPR1G ITRC" style="width: 100%; height: 50px; padding: 3px; background: #1a1a1a; color: white; border: 1px solid #555; border-radius: 2px; font-size: 9px; resize: vertical; font-family: monospace;"></textarea>
            </div>
            <div style="display: flex; gap: 2px; margin-bottom: 6px;">
              <button id="load-flpn" style="flex: 1; padding: 3px 4px; background: #4a90e2; color: white; border: none; border-radius: 2px; cursor: pointer; font-size: 9px;">Load</button>
            </div>
          </div>
          <div style="border-top: 1px solid #444; padding-top: 6px; color: white; font-size: 10px;">
            <div style="margin-bottom: 3px;">
              <label style="display: block; margin-bottom: 1px; font-size: 10px;">Distance:</label>
              <input type="number" id="manual-distance" placeholder="0" min="0" max="999" style="width: 40px; padding: 2px; background: #1a1a1a; color: white; border: 1px solid #555; border-radius: 1px; font-size: 10px;">
              <span style="font-size: 9px; color: #888;">NM</span>
            </div>
            <div style="margin-bottom: 4px;">
              <label style="display: block; margin-bottom: 1px; font-size: 10px;">Altitude:</label>
              <input type="number" id="manual-altitude" placeholder="0" min="0" max="99999" style="width: 45px; padding: 2px; background: #1a1a1a; color: white; border: 1px solid #555; border-radius: 1px; font-size: 10px;">
              <span style="font-size: 9px; color: #888;">ft</span>
            </div>
            <div style="display: flex; gap: 1px; margin-bottom: 4px;">
              <button id="add-waypoint" style="padding: 2px 4px; background: #4a90e2; color: white; border: none; border-radius: 1px; cursor: pointer; font-size: 8px;">Add</button>
              <button id="clear-waypoints" style="padding: 2px 4px; background: #e24a4a; color: white; border: none; border-radius: 1px; cursor: pointer; font-size: 8px;">Clear</button>
            </div>
            <div id="point-info" style="color: #aaa; font-size: 9px; word-wrap: break-word;"></div>
          </div>
        </div>
      </div>
    `;

    this.canvas = document.getElementById('vnas-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.setupVNASControls();

    // Initial sizing with delay to ensure layout is complete
    setTimeout(() => {
      this.resizeCanvas();
      this.drawProfile();
    }, 10);

    // Add resize observer to handle dynamic resizing
    if (window.ResizeObserver) {
      this.resizeObserver = new ResizeObserver((entries) => {
        // Use requestAnimationFrame for smooth resizing
        requestAnimationFrame(() => {
          this.resizeCanvas();
          this.drawProfile();
        });
      });
      this.resizeObserver.observe(this.vnasContent);
      this.resizeObserver.observe(this.vnasWindow);
      this.resizeObserver.observe(this.canvas.parentElement);
    }

    // Also listen for window resize events as backup
    window.addEventListener('resize', () => {
      if (!this.vnasWindow.classList.contains('hidden')) {
        setTimeout(() => {
          this.resizeCanvas();
          this.drawProfile();
        }, 100);
      }
    });
  }

  setupVNASControls() {
    const maxAltitudeInput = document.getElementById('max-altitude-input');
    const maxDistance = document.getElementById('max-distance');
    const manualDistance = document.getElementById('manual-distance');
    const manualAltitude = document.getElementById('manual-altitude');
    const addWaypointButton = document.getElementById('add-waypoint');
    const clearWaypointsButton = document.getElementById('clear-waypoints');
    const pointInfo = document.getElementById('point-info');
    const flpnRoute = document.getElementById('flpn-route');
    const loadFlpnButton = document.getElementById('load-flpn');

    // parseFLPN: moved from data.js into index.js so routing and map logic live together.
    // Uses global `SIDS_STARS`, `Fixes`, and `airportList` exposed by data.js.
    // Provide a top-level parseFLPN so other modules can call it before VNAS initializes.
    if (typeof window.parseFLPN !== 'function') {
      window.parseFLPN = function parseFLPNGlobal(flpnString) {
        if (!flpnString || typeof flpnString !== 'string') return [];
        const segments = flpnString.trim().toUpperCase().split(/\s+/);
        const route = [];

        let departureAirport = null;
        let arrivalAirport = null;

        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          const airport = (window.airportList || airportList || []).find(a => a.name === seg);
          if (airport) {
            if (i === 0 || !departureAirport) departureAirport = airport;
            arrivalAirport = airport;
          }
        }

        for (const segment of segments) {
          const isSidStar = /\d/.test(segment) && /[A-Z]/.test(segment);
          if (isSidStar) {
            const procedure = (window.SIDS_STARS || SIDS_STARS || []).find(p => p.name === segment);
            if (procedure && procedure.waypoints) {
              procedure.waypoints.forEach(wp => {
                if (wp.name && wp.name.startsWith && wp.name.startsWith('RWY')) {
                  const airport = procedure.type === 'SID' ? departureAirport : arrivalAirport;
                  if (airport) {
                    route.push({ name: wp.name, px: airport.x, py: airport.y, altitude: wp.altitude, speed: wp.speed, heading: wp.heading, type: 'runway' });
                  }
                } else {
                  const fixFromAirport = (window.airportList || airportList || []).find(a => a.name === wp.name);
                  const fixFromFixes = (window.Fixes || Fixes || []).find(f => f.name === wp.name);
                  const fix = fixFromAirport || fixFromFixes;
                  if (fix) {
                    route.push({ name: wp.name, px: fix.px || fix.x, py: fix.py || fix.y, altitude: wp.altitude, speed: wp.speed, heading: wp.heading, type: fix.type || 'waypoint' });
                  }
                }
              });
            }
          } else {
            let fix = null;
            if (/^[A-Z]{4}$/.test(segment)) {
              fix = (window.airportList || airportList || []).find(a => a.name === segment) || (window.Fixes || Fixes || []).find(f => f.name === segment);
            } else {
              fix = (window.Fixes || Fixes || []).find(f => f.name === segment) || (window.airportList || airportList || []).find(a => a.name === segment);
            }
            if (fix) {
              route.push({ name: fix.name, px: fix.px || fix.x, py: fix.py || fix.y, type: fix.type || 'waypoint' });
            }
          }
        }

        // Ensure departure airport is first element when known
        if (departureAirport) {
          const first = route[0];
          if (!first || first.name !== departureAirport.name) {
            route.unshift({ name: departureAirport.name, px: departureAirport.x || departureAirport.px, py: departureAirport.y || departureAirport.py, type: departureAirport.type || 'aprt' });
          }
        }

        // Ensure arrival is an actual airport: if none found, append nearest airport to last waypoint
        if (!arrivalAirport) {
          const last = route.length ? route[route.length - 1] : null;
          if (last && last.px !== undefined && last.py !== undefined) {
            let nearest = null;
            let nearestDist = Infinity;
            (window.airportList || airportList || []).forEach(a => {
              const dx = (a.x || a.px || 0) - last.px;
              const dy = (a.y || a.py || 0) - last.py;
              const d = dx * dx + dy * dy;
              if (d < nearestDist) {
                nearestDist = d;
                nearest = a;
              }
            });
            if (nearest && !route.some(r => r.name === nearest.name)) {
              route.push({ name: nearest.name, px: nearest.x || nearest.px, py: nearest.y || nearest.py, type: nearest.type || 'aprt' });
            }
          }
        }

        return route;
      };
    }

    function parseFLPN(flpnString) {
      if (!flpnString || typeof flpnString !== 'string') return [];

      const segments = flpnString.trim().toUpperCase().split(/\s+/);
      const route = [];

      console.log('Parsing FLPN:', flpnString);
      console.log('Segments:', segments);
      console.log('Available airportList:', window.airportList?.length || 0, 'airports');
      console.log('Available Fixes:', window.Fixes?.length || 0, 'fixes');

      let departureAirport = null;
      let arrivalAirport = null;

      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const airport = (window.airportList || airportList || []).find(a => a.name === seg);
        if (airport) {
          if (i === 0 || !departureAirport) departureAirport = airport;
          arrivalAirport = airport;
        }
      }

      for (const segment of segments) {
        const isSidStar = /\d/.test(segment) && /[A-Z]/.test(segment);
        if (isSidStar) {
          const procedure = (window.SIDS_STARS || SIDS_STARS || []).find(p => p.name === segment);
          if (procedure && procedure.waypoints) {
            console.log(`Found SID/STAR: ${segment}`);
            // Try to locate a chart for this procedure
            let chartName = null;
            try {
              const chartsArr = (window.charts || charts || []);
              const foundChart = chartsArr.find(c => c.category === procedure.type && c.airport === procedure.airport && ((c.name || '').toString().toUpperCase().includes(procedure.name.toUpperCase()) || (c.file || '').toString().toUpperCase().includes(procedure.name.toUpperCase())));
              if (foundChart) chartName = foundChart.name || null;
            } catch (e) { }
            procedure.waypoints.forEach(wp => {
              if (wp.name && wp.name.startsWith && wp.name.startsWith('RWY')) {
                const airport = procedure.type === 'SID' ? departureAirport : arrivalAirport;
                if (airport) {
                  route.push({ name: wp.name, px: airport.x, py: airport.y, altitude: wp.altitude, speed: wp.speed, heading: wp.heading, type: 'runway', chartName });
                }
              } else {
                // Prefer airport matches for named segments that equal an airport ICAO
                const fixFromAirport = (window.airportList || airportList || []).find(a => a.name === wp.name);
                const fixFromFixes = (window.Fixes || Fixes || []).find(f => f.name === wp.name);
                const fix = fixFromAirport || fixFromFixes;
                if (fix) {
                  route.push({ name: wp.name, px: fix.px || fix.x, py: fix.py || fix.y, altitude: wp.altitude, speed: wp.speed, heading: wp.heading, type: fix.type || 'waypoint', chartName });
                } else {
                  console.warn(`Waypoint ${wp.name} not found in procedure ${segment}`);
                }
              }
            });
          } else {
            console.warn(`SID/STAR ${segment} not found`);
          }
        } else {
          // For plain segments prefer airports when segment looks like an ICAO (4 letters)
          let fix = null;
          if (/^[A-Z]{4}$/.test(segment)) {
            fix = (window.airportList || airportList || []).find(a => a.name === segment) || (window.Fixes || Fixes || []).find(f => f.name === segment);
          } else {
            fix = (window.Fixes || Fixes || []).find(f => f.name === segment) || (window.airportList || airportList || []).find(a => a.name === segment);
          }
          if (fix) {
            route.push({ name: fix.name, px: fix.px || fix.x, py: fix.py || fix.y, type: fix.type || 'waypoint' });
            console.log(`Found waypoint: ${fix.name} at (${fix.px || fix.x}, ${fix.py || fix.y})`);
          } else {
            console.warn(`Waypoint ${segment} not found in airportList or Fixes`);
          }
        }
      }

      // Ensure arrival is an actual airport: if none found, append nearest airport to last waypoint
      if (!arrivalAirport) {
        const last = route.length ? route[route.length - 1] : null;
        if (last && last.px !== undefined && last.py !== undefined) {
          let nearest = null;
          let nearestDist = Infinity;
          (window.airportList || airportList || []).forEach(a => {
            const dx = (a.x || a.px || 0) - last.px;
            const dy = (a.y || a.py || 0) - last.py;
            const d = dx * dx + dy * dy;
            if (d < nearestDist) {
              nearestDist = d;
              nearest = a;
            }
          });
          if (nearest) {
            arrivalAirport = nearest;
            // append if not already present
            if (!route.some(r => r.name === nearest.name)) {
              route.push({ name: nearest.name, px: nearest.x || nearest.px, py: nearest.y || nearest.py, type: nearest.type || 'aprt' });
            }
          }
        }
      }

      console.log(`Parsed route: ${route.length} waypoints`, route.map(r => r.name).join(' -> '));
      // Expose on window for compatibility with any other code
      try { window.parseFLPN = parseFLPN; } catch (e) { /* ignore */ }
      return route;
    }

    maxAltitudeInput.addEventListener('input', (e) => {
      this.maxAltitude = parseInt(e.target.value) || 45000;
      this.drawProfile();
    });

    maxDistance.addEventListener('input', (e) => {
      this.maxDistance = parseInt(e.target.value);
      this.drawProfile();
    });

    // FLPN Route loading
    loadFlpnButton.addEventListener('click', () => {
      const routeString = flpnRoute.value.trim();
      if (!routeString) {
        this.notifier.show('Please enter a FLPN route', 'error');
        return;
      }

      try {
        // Parse the FLPN route
        const route = window.parseFLPN(routeString);

        if (route.length === 0) {
          this.notifier.show('No valid waypoints found in route', 'error');
          return;
        }

        // Clear existing waypoints and route polyline
        this.manualWaypoints = [];
        if (this.routePolyline) {
          map.removeLayer(this.routePolyline);
          this.routePolyline = null;
        }

        // Calculate distance between waypoints and add to profile
        let cumulativeDistance = 0;
        const aircraft = window.aircraftManager?.selectedAircraft;
        const aircraftPx = aircraft?.x || 0;
        const aircraftPy = aircraft?.y || 0;

        // Build the polyline path for the map
        const polylinePath = [];

        for (let i = 0; i < route.length; i++) {
          const wp = route[i];
          const prevWp = i === 0 ? { px: aircraftPx, py: aircraftPy } : route[i - 1];

          // Calculate distance in pixels, then convert to nautical miles
          const dx = wp.px - prevWp.px;
          const dy = wp.py - prevWp.py;
          const distancePixels = Math.sqrt(dx * dx + dy * dy);
          const distanceNM = distancePixels / 100; // Approximate conversion

          cumulativeDistance += distanceNM;

          // Determine altitude for the waypoint
          let altitude = 0;
          if (wp.altitude) {
            if (wp.altitude.exact !== undefined) {
              altitude = wp.altitude.exact;
            } else if (wp.altitude.max !== undefined) {
              altitude = wp.altitude.max;
            } else if (wp.altitude.min !== undefined) {
              altitude = wp.altitude.min;
            }
          }

          this.manualWaypoints.push({
            distance: cumulativeDistance,
            altitude: altitude,
            name: wp.name
          });

          // Add waypoint to polyline path (skip runway waypoints for visual clarity)
          if (!wp.name.startsWith('RWY')) {
            const latLng = waypointPositionToLatLng(wp.px, wp.py);
            polylinePath.push(latLng);
          }
        }

        // Draw the route polyline on the map
        if (polylinePath.length > 1) {
          this.routePolyline = L.polyline(polylinePath, {
            color: '#4a90e2',
            weight: 3,
            opacity: 0.8,
            smoothFactor: 1
          }).addTo(map);
        }

        // Update max distance if needed
        if (cumulativeDistance > this.maxDistance) {
          this.maxDistance = Math.ceil(cumulativeDistance * 1.1);
          maxDistance.value = this.maxDistance;
        }

        this.drawProfile();
        pointInfo.textContent = `Loaded ${route.length} waypoints from FLPN`;
        this.notifier.show(`Loaded ${route.length} waypoints from FLPN route`, 'success');
      } catch (error) {
        console.error('Error parsing FLPN:', error);
        this.notifier.show('Error parsing FLPN route', 'error');
      }
    });

    // Manual waypoint input handlers
    const updatePointInfo = () => {
      const dist = parseFloat(manualDistance.value) || 0;
      const alt = parseFloat(manualAltitude.value) || 0;
      pointInfo.textContent = `Point: ${dist}NM @ ${alt}ft`;
    };

    manualDistance.addEventListener('input', updatePointInfo);
    manualAltitude.addEventListener('input', updatePointInfo);

    addWaypointButton.addEventListener('click', () => {
      const distance = parseFloat(manualDistance.value);
      const altitude = parseFloat(manualAltitude.value);

      if (!isNaN(distance) && !isNaN(altitude) && distance >= 0 && altitude >= 0) {
        this.manualWaypoints.push({ distance, altitude });
        this.drawProfile();

        // Clear inputs after adding
        manualDistance.value = '';
        manualAltitude.value = '';
        pointInfo.textContent = `Added: ${distance}NM @ ${altitude}ft (Total: ${this.manualWaypoints.length} points)`;

        this.notifier.show(`Added waypoint at ${distance}NM, ${altitude}ft`, 'success');
      } else {
        this.notifier.show('Please enter valid distance and altitude values', 'error');
      }
    });

    clearWaypointsButton.addEventListener('click', () => {
      this.manualWaypoints = [];
      this.drawProfile();
      pointInfo.textContent = 'All waypoints cleared';
      this.notifier.show('All waypoints cleared', 'info');
    });

    // Allow Enter key to add waypoint
    manualDistance.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') addWaypointButton.click();
    });

    manualAltitude.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') addWaypointButton.click();
    });
  }

  setupEventListeners() {
    this.vnasTab.addEventListener("click", () => this.updateVNASVisibility(true));

    if (this.closeButton) {
      this.closeButton.addEventListener("click", () => this.hideVNAS());
    }

    if (this.popoutButton) {
      this.popoutButton.addEventListener("click", () => this.openVNASInNewWindow());
    }

    this.textbox.addEventListener("input", () => this.saveStateToStorage());
    this.textbox.addEventListener("blur", () => this.saveStateToStorage());

    // Bring window to front when clicked
    this.vnasWindow.addEventListener("mousedown", () => {
      bringWindowToFront(this.vnasWindow);
    });

    this.setupDragAndResize();
  }

  setupDragAndResize() {
    // Dragging functionality
    this.vnasHeader.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.initialDragX = e.clientX - this.vnasWindow.offsetLeft;
      this.initialDragY = e.clientY - this.vnasWindow.offsetTop;
    });

    document.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        let newLeft = e.clientX - this.initialDragX;
        let newTop = e.clientY - this.initialDragY;

        const sidebarWidth = 150;
        newLeft = Math.max(sidebarWidth, Math.min(newLeft, window.innerWidth - this.vnasWindow.offsetWidth));
        newTop = Math.max(0, Math.min(newTop, window.innerHeight - this.vnasWindow.offsetHeight));

        this.vnasWindow.style.left = `${newLeft}px`;
        this.vnasWindow.style.top = `${newTop}px`;
      }
    });

    document.addEventListener('mouseup', () => {
      if (this.isDragging) {
        saveWindowState('vnas', this.vnasWindow);
        try { ensureMapInvalidate(); } catch (e) { }
      }
      this.isDragging = false;
    });

    // Resizing functionality
    this.resizeHandles.forEach(handle => {
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.isResizing = true;
        const rect = this.vnasWindow.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = parseInt(document.defaultView.getComputedStyle(this.vnasWindow).width, 10);
        const startHeight = parseInt(document.defaultView.getComputedStyle(this.vnasWindow).height, 10);
        const startLeft = rect.left;
        const startTop = rect.top;

        const doResize = (e) => {
          if (!this.isResizing) return;

          const deltaX = e.clientX - startX;
          const deltaY = e.clientY - startY;

          let newWidth = startWidth;
          let newHeight = startHeight;
          let newLeft = startLeft;
          let newTop = startTop;

          // Handle corner resizes first (must check before edge resizes)
          if (handle.classList.contains('bottom-right')) {
            newWidth = Math.max(350, startWidth + deltaX);
            newHeight = Math.max(300, startHeight + deltaY);
          } else if (handle.classList.contains('bottom-left')) {
            newWidth = Math.max(350, startWidth - deltaX);
            newHeight = Math.max(300, startHeight + deltaY);
            newLeft = startLeft + (startWidth - newWidth);
          } else if (handle.classList.contains('top-right')) {
            newWidth = Math.max(350, startWidth + deltaX);
            newHeight = Math.max(300, startHeight - deltaY);
            newTop = startTop + (startHeight - newHeight);
          } else if (handle.classList.contains('top-left')) {
            newWidth = Math.max(350, startWidth - deltaX);
            newHeight = Math.max(300, startHeight - deltaY);
            newLeft = startLeft + (startWidth - newWidth);
            newTop = startTop + (startHeight - newHeight);
          } else {
            // Handle edge resizes
            if (handle.classList.contains('right')) {
              newWidth = Math.max(350, startWidth + deltaX);
            } else if (handle.classList.contains('left')) {
              newWidth = Math.max(350, startWidth - deltaX);
              newLeft = startLeft + (startWidth - newWidth);
            }

            // Handle height changes
            if (handle.classList.contains('bottom')) {
              newHeight = Math.max(300, startHeight + deltaY);
            } else if (handle.classList.contains('top')) {
              newHeight = Math.max(300, startHeight - deltaY);
              newTop = startTop + (startHeight - newHeight);
            }
          }

          this.vnasWindow.style.width = newWidth + 'px';
          this.vnasWindow.style.height = newHeight + 'px';
          this.vnasWindow.style.left = newLeft + 'px';
          this.vnasWindow.style.top = newTop + 'px';

          // Resize canvas when window is resized
          if (this.canvas) {
            this.resizeCanvas();
            this.drawProfile();
          }
        };

        const stopResize = () => {
          this.isResizing = false;
          document.removeEventListener('mousemove', doResize);
          document.removeEventListener('mouseup', stopResize);
          saveWindowState('vnas', this.vnasWindow);
          try { ensureMapInvalidate(); } catch (e) { }
        };

        document.addEventListener('mousemove', doResize);
        document.addEventListener('mouseup', stopResize);
      });
    });
  }

  resizeCanvas() {
    if (!this.canvas) return;

    const container = this.canvas.parentElement;

    // Get the available space from the container directly
    const containerRect = container.getBoundingClientRect();
    const canvasWidth = containerRect.width;
    const canvasHeight = containerRect.height;

    // Set canvas internal resolution to match container
    this.canvas.width = canvasWidth;
    this.canvas.height = canvasHeight;

    // Set CSS dimensions to match exactly
    this.canvas.style.width = canvasWidth + 'px';
    this.canvas.style.height = canvasHeight + 'px';
  }

  drawProfile() {
    if (!this.canvas || !this.ctx) return;

    const width = this.canvas.width;
    const height = this.canvas.height;

    // Clear canvas
    this.ctx.fillStyle = '#1a1a1a';
    this.ctx.fillRect(0, 0, width, height);

    // Draw grid and axes
    this.drawGrid(width, height);

    // Draw aircraft position if available
    this.drawAircraftPosition(width, height);

    // Draw flight path if available
    this.drawFlightPath(width, height);

    // Draw manual waypoints
    this.drawManualWaypoints(width, height);
  }

  drawManualWaypoints(width, height) {
    if (this.manualWaypoints.length === 0) return;

    // Draw waypoint markers
    this.ctx.fillStyle = '#ff6b35';
    this.ctx.strokeStyle = '#ff6b35';
    this.ctx.lineWidth = 2;
    this.ctx.font = '10px monospace';

    this.manualWaypoints.forEach((waypoint, index) => {
      if (!this.plotArea) return;

      const displayMaxDistance = this.maxDistance * 1.1;
      const displayMaxAltitude = this.maxAltitude * 1.1;

      const x = this.plotArea.left + (waypoint.distance / displayMaxDistance) * this.plotArea.width;
      const y = this.plotArea.bottom - (Math.max(0, waypoint.altitude) / displayMaxAltitude) * this.plotArea.height;

      if (x >= this.plotArea.left && x <= this.plotArea.right &&
        y >= this.plotArea.top && y <= this.plotArea.bottom &&
        waypoint.altitude <= this.maxAltitude) {
        // Draw waypoint marker (diamond shape)
        this.ctx.save();
        this.ctx.translate(x, y);
        this.ctx.rotate(Math.PI / 4);
        this.ctx.fillRect(-4, -4, 8, 8);
        this.ctx.strokeRect(-4, -4, 8, 8);
        this.ctx.restore();

        // Draw waypoint label
        this.ctx.fillStyle = '#fff';
        this.ctx.fillText(`WP${index + 1}`, x + 6, y - 6);
        this.ctx.fillText(`${waypoint.distance}NM`, x + 6, y + 4);
        this.ctx.fillText(`${waypoint.altitude}ft`, x + 6, y + 14);

        // Draw reference lines
        this.ctx.strokeStyle = '#ff6b3540';
        this.ctx.setLineDash([1, 3]);

        // Vertical line to distance axis
        this.ctx.beginPath();
        this.ctx.moveTo(x, y);
        this.ctx.lineTo(x, this.plotArea.bottom);
        this.ctx.stroke();

        // Horizontal line to altitude axis
        this.ctx.beginPath();
        this.ctx.moveTo(this.plotArea.left, y);
        this.ctx.lineTo(x, y);
        this.ctx.stroke();

        this.ctx.setLineDash([]);
        this.ctx.fillStyle = '#ff6b35';
        this.ctx.strokeStyle = '#ff6b35';
      }
    });

    // Connect waypoints with a path if there are multiple
    if (this.manualWaypoints.length > 1) {
      this.ctx.strokeStyle = '#ff6b35';
      this.ctx.lineWidth = 2;
      this.ctx.setLineDash([3, 3]);

      this.ctx.beginPath();
      let firstPoint = true;

      this.manualWaypoints
        .slice()
        .sort((a, b) => a.distance - b.distance)
        .forEach((waypoint) => {
          const displayMaxDistance = this.maxDistance * 1.1;
          const displayMaxAltitude = this.maxAltitude * 1.1;

          const x = this.plotArea.left + (waypoint.distance / displayMaxDistance) * this.plotArea.width;
          const y = this.plotArea.bottom - (Math.max(0, waypoint.altitude) / displayMaxAltitude) * this.plotArea.height;

          if (x >= this.plotArea.left && x <= this.plotArea.right &&
            y >= this.plotArea.top && y <= this.plotArea.bottom &&
            waypoint.altitude <= this.maxAltitude) {
            if (firstPoint) {
              this.ctx.moveTo(x, y);
              firstPoint = false;
            } else {
              this.ctx.lineTo(x, y);
            }
          }
        });

      this.ctx.stroke();
      this.ctx.setLineDash([]);
    }
  }

  drawGrid(width, height) {
    this.ctx.strokeStyle = '#333';
    this.ctx.lineWidth = 1;
    this.ctx.font = '10px monospace';
    this.ctx.fillStyle = '#888';

    // Add padding for labels - reserve space at edges
    const leftPadding = 50;
    const bottomPadding = 20;
    const topPadding = 15;
    const rightPadding = 30;

    const plotWidth = width - leftPadding - rightPadding;
    const plotHeight = height - bottomPadding - topPadding;

    // Vertical grid lines (distance) - extend slightly beyond max
    const displayMaxDistance = this.maxDistance * 1.1; // 10% extra
    const distanceStep = this.maxDistance / 10;
    for (let i = 0; i <= 11; i++) { // One extra line
      const distance = i * distanceStep;
      const x = leftPadding + (distance / displayMaxDistance) * plotWidth;

      if (x <= width - rightPadding) {
        this.ctx.beginPath();
        this.ctx.moveTo(x, topPadding);
        this.ctx.lineTo(x, height - bottomPadding);
        this.ctx.stroke();

        // Distance labels (only show clean increments)
        if (distance <= this.maxDistance) {
          this.ctx.fillText(distance.toFixed(0) + 'NM', x - 10, height - 5);
        }
      }
    }

    // Horizontal grid lines (altitude) - extend slightly beyond max
    let altitudeStep;
    if (this.maxAltitude <= 5000) {
      altitudeStep = 500;
    } else if (this.maxAltitude <= 15000) {
      altitudeStep = 1000;
    } else {
      altitudeStep = 2000;
    }

    const displayMaxAltitude = this.maxAltitude * 1.1; // 10% extra
    const numLines = Math.ceil(displayMaxAltitude / altitudeStep);

    for (let i = 0; i <= numLines; i++) {
      const altitude = i * altitudeStep;
      const y = height - bottomPadding - (altitude / displayMaxAltitude) * plotHeight;

      if (y >= topPadding && altitude <= displayMaxAltitude) {
        this.ctx.beginPath();
        this.ctx.moveTo(leftPadding, y);
        this.ctx.lineTo(width - rightPadding, y);
        this.ctx.stroke();

        // Altitude labels (only show clean increments, avoid overlap at bottom)
        if (altitude <= this.maxAltitude) {
          if (altitude === 0) {
            // Position 0ft label slightly above the axis to avoid overlap
            this.ctx.fillText('0ft', 5, y - 8);
          } else {
            this.ctx.fillText(altitude.toFixed(0) + 'ft', 5, y - 2);
          }
        }
      }
    }

    // Axes - draw within the padded area
    this.ctx.strokeStyle = '#666';
    this.ctx.lineWidth = 2;

    // X-axis (0 altitude)
    this.ctx.beginPath();
    this.ctx.moveTo(leftPadding, height - bottomPadding);
    this.ctx.lineTo(width - rightPadding, height - bottomPadding);
    this.ctx.stroke();

    // Y-axis (distance 0)
    this.ctx.beginPath();
    this.ctx.moveTo(leftPadding, topPadding);
    this.ctx.lineTo(leftPadding, height - bottomPadding);
    this.ctx.stroke();

    // Store padding values for use in other drawing functions
    this.plotArea = {
      left: leftPadding,
      right: width - rightPadding,
      top: topPadding,
      bottom: height - bottomPadding,
      width: plotWidth,
      height: plotHeight
    };
  }



  drawAircraftPosition(width, height) {
    if (!selectedAircraftCallsign || !window.lastAircraftData || !this.plotArea) return;

    const aircraft = window.lastAircraftData[selectedAircraftCallsign];
    if (!aircraft || !aircraft.altitude || aircraft.altitude < 0) return;

    // For now, place aircraft at a sample distance - this could be calculated from actual position
    const aircraftDistance = this.maxDistance * 0.3; // 30% across the display
    const aircraftAltitude = Math.max(0, aircraft.altitude); // Prevent negative altitude

    const displayMaxDistance = this.maxDistance * 1.1;
    const displayMaxAltitude = this.maxAltitude * 1.1;

    const x = this.plotArea.left + (aircraftDistance / displayMaxDistance) * this.plotArea.width;
    const y = this.plotArea.bottom - (aircraftAltitude / displayMaxAltitude) * this.plotArea.height;

    if (x >= this.plotArea.left && x <= this.plotArea.right &&
      y >= this.plotArea.top && y <= this.plotArea.bottom &&
      aircraftAltitude <= this.maxAltitude) {

      // Draw aircraft symbol
      this.ctx.fillStyle = '#00ff00';
      this.ctx.beginPath();
      this.ctx.arc(x, y, 4, 0, 2 * Math.PI);
      this.ctx.fill();

      // Draw aircraft info
      this.ctx.fillStyle = '#fff';
      this.ctx.font = '11px monospace';
      this.ctx.fillText(`${selectedAircraftCallsign}`, x + 8, y - 5);
      this.ctx.fillText(`${aircraftAltitude}ft`, x + 8, y + 8);

      // Draw altitude line
      this.ctx.strokeStyle = '#00ff0080';
      this.ctx.setLineDash([2, 2]);
      this.ctx.beginPath();
      this.ctx.moveTo(this.plotArea.left, y);
      this.ctx.lineTo(this.plotArea.right, y);
      this.ctx.stroke();
      this.ctx.setLineDash([]);
    }
  }

  drawFlightPath(width, height) {
    // This could be enhanced to show planned flight path from flight plan data
    if (!selectedAircraftCallsign || !window.lastAircraftData) return;

    const aircraft = window.lastAircraftData[selectedAircraftCallsign];
    if (!aircraft) return;

    // Sample flight path - could be derived from flight plan waypoints
    this.ctx.strokeStyle = '#ffaa00';
    this.ctx.lineWidth = 2;
    this.ctx.setLineDash([5, 5]);

    this.ctx.beginPath();
    // Sample planned descent/climb path
    this.ctx.moveTo(0, height * 0.7);
    this.ctx.lineTo(width * 0.3, height * 0.5);
    this.ctx.lineTo(width * 0.7, height * 0.3);
    this.ctx.lineTo(width, height * 0.8);
    this.ctx.stroke();
    this.ctx.setLineDash([]);
  }



  openVNASInNewWindow() {
    const vnasContent = this.textbox.value;
    const newWin = window.open('/24Pilot/vnas', 'VNASWindow', 'width=800,height=600');

    if (newWin) {
      newWin.addEventListener('load', () => {
        newWin.localStorage.setItem("vnasContent", vnasContent);
        if (newWin.document.getElementById('vnas-textbox')) {
          newWin.document.getElementById('vnas-textbox').value = vnasContent;
        }
      });
      this.hideVNAS();
    }
  }

  loadStateFromStorage() {
    try {
      const savedContent = localStorage.getItem("vnasContent") || "";
      const isVisible = localStorage.getItem("vnasVisible") === "true";

      this.textbox.value = savedContent;

      if (isVisible) {
        this.updateVNASVisibility(true);
      }
    } catch (error) {
      console.warn('Failed to load VNAS state from localStorage:', error);
      this.textbox.value = "";
    }
  }

  saveStateToStorage() {
    try {
      localStorage.setItem("vnasContent", this.textbox.value);
    } catch (error) {
      console.warn('Failed to save VNAS content to localStorage:', error);
    }
  }

  updateVNASVisibility(forceVisible = false) {
    let shouldBeVisible = forceVisible || this.vnasWindow.classList.contains("hidden");

    localStorage.setItem("vnasVisible", shouldBeVisible.toString());

    this.vnasWindow.classList.toggle("hidden", !shouldBeVisible);
    this.vnasTab.classList.toggle("tab-active", shouldBeVisible);

    if (shouldBeVisible) {
      // Resize canvas and redraw when becoming visible with multiple attempts
      setTimeout(() => {
        if (this.canvas) {
          this.resizeCanvas();
          this.drawProfile();
        }
      }, 50);

      setTimeout(() => {
        if (this.canvas) {
          this.resizeCanvas();
          this.drawProfile();
        }
      }, 200);
    }
  }

  // Method to update VNAS display when aircraft data changes
  updateAircraftData() {
    if (!this.vnasWindow.classList.contains("hidden") && this.canvas) {
      this.drawProfile();
    }
  }

  hideVNAS() {
    this.vnasWindow.classList.add("hidden");
    this.vnasTab.classList.remove("tab-active");
    localStorage.setItem("vnasVisible", "false");
  }
}

/**
 * Manages all functionality for a floating FlightPlan window.
 */
class FlightPlanManager {
  constructor(notifier) {
    this.notifier = notifier;
    this.flightplanWindow = document.getElementById("flightplan-window");
    this.flightplanTab = document.getElementById("flightplan-tab");
    this.closeButton = document.getElementById("close-flightplan");
    this.popoutButton = document.getElementById("popout-flightplan");
    this.flightplanHeader = document.getElementById("flightplan-header");
    this.flightplanContent = document.getElementById("flightplan-content");
    this.resizeHandles = document.querySelectorAll("#flightplan-window .resize-handle");

    this.isDragging = false;
    this.isResizing = false;
    this.initialDragX = 0;
    this.initialDragY = 0;
    this.lastAircraftDropdownUpdate = 0;
    this.aircraftOptionsBuilt = false;
    this.airportDropdownBuilt = false;
    this.autoDetectedDeparture = false;
    this.settingDepartureProgrammatically = false;

    // Lock state - when locked, fields auto-sync; when unlocked, user can edit freely
    this.isLocked = true;

    this.init();
  }

  init() {
    if (!this.flightplanWindow || !this.flightplanTab) {
      console.error("FlightPlan initialization failed: Core elements not found.");
      return;
    }

    this.setupEventListeners();
    this.loadStateFromStorage();
    this.initializeDimensions();
    this.createFlightPlanInterface();
  }

  initializeDimensions() {
    // Load and apply window state
    const defaultState = { left: 200, top: 100, width: 500, height: 600 };
    const windowState = loadWindowState('flightplan', this.flightplanWindow, defaultState);
    applyWindowState(this.flightplanWindow, windowState);
  }

  createFlightPlanInterface() {
    this.flightplanContent.innerHTML = `
      <div class="flightplan-form">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; background: rgba(10, 122, 217, 0.16); border: 1px solid #0a7ad9; border-radius: 6px; padding: 8px 12px; margin-bottom: 14px; font-size: 13px; color: #e8f3ff;">
          <span>For full navlog, performance, weather, and logbook tracking, use the new OFP.</span>
          <a href="/24Pilot/ofp.html" style="background: #0a7ad9; color: #fff; text-decoration: none; padding: 4px 10px; border-radius: 4px; white-space: nowrap; font-weight: bold;">Open OFP</a>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 20px;">
          <div>
            <label>In-Game Callsign:</label>
            <select id="fp-ingamecallsign">
              <option value="">Loading...</option>
            </select>
          </div>
          <div>
            <label>Callsign:</label>
            <input type="text" id="fp-callsign" placeholder="" autocomplete="off" style="width:100%; box-sizing: border-box;">
          </div>
        </div>
        
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 20px;">
          <div>
            <label>Aircraft:</label>
            <select id="fp-aircraft">
              <option value="">Loading...</option>
            </select>
          </div>
          <div>
            <label>Flight Rules:</label>
            <div style="display: flex; gap: 10px; margin-top: 5px;">
              <button id="fp-flightrules-ifr" class="flight-rule-btn" data-rule="IFR" style="flex: 1; padding: 8px; background: #444; color: #fff; border: 2px solid #666; border-radius: 4px; cursor: pointer; font-weight: bold;">IFR</button>
              <button id="fp-flightrules-vfr" class="flight-rule-btn" data-rule="VFR" style="flex: 1; padding: 8px; background: #444; color: #fff; border: 2px solid #666; border-radius: 4px; cursor: pointer; font-weight: bold;">VFR</button>
            </div>
            <input type="hidden" id="fp-flightrules" value="">
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 20px;">
          <div>
            <label>Departing (ICAO):</label>
            <select id="fp-departing">
              <option value="">Select Departure...</option>
            </select>
          </div>
          <div>
            <label>Arriving (ICAO):</label>
            <select id="fp-arriving">
              <option value="">Select Arrival...</option>
            </select>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 20px;">
          <div>
            <label>Flight Level:</label>
            <div style="position: relative;">
              <input type="text" id="fp-flightlevel" placeholder="Select airports first..." autocomplete="off" style="width:100%; box-sizing: border-box;">
              <div id="fp-flightlevel-dropdown" style="position:absolute; left:0; right:0; top:100%; z-index:1000; background:#111; border:1px solid #444; max-height:220px; overflow:auto; display:none; border-radius:3px; margin-top:4px;"></div>
            </div>
          </div>
          <div>
            <label>In-Game Name:</label>
            <select id="fp-ingamename">
              <option value="">Loading...</option>
            </select>
          </div>
        </div>

        <div style="margin-bottom: 8px;">
          <label>Route (Optional):</label>
          <textarea id="fp-route" rows="3"></textarea>
        </div>
        <div id="fp-route-annotations" style="margin-bottom:14px;color:#ccc;font-size:13px;line-height:1.4;display:none;"></div>

        <div style="display: flex; gap: 10px; justify-content: center; margin-bottom: 15px;">
          <button id="fp-autofill" class="btn">Autofill</button>
          <button id="fp-export">Export Flight Plan</button>
          <button id="fp-clear">Clear Form</button>
          <button id="fp-unlock" style="background: #666;">🔒 Locked</button>
        </div>
        
        <div id="fp-export-output" style="margin-top: 15px; padding: 10px; background: #2a2a2a; border-radius: 4px; font-family: monospace; font-size: 11px; color: #f3f6fa; border: 1px solid #444; display: block; position: relative; text-align: center;">
          <div id="fp-export-text" style="margin-bottom: 8px; word-break: break-all; min-height: 20px;">
            Output
          </div>
          <button id="fp-quick-copy" style="display:none; position: absolute; top: 5px; right: 5px; padding: 4px 8px; background: #4a90e2; color: white; border: none; border-radius: 3px; cursor: pointer; font-size: 10px;">Quick Copy</button>
        </div>
      </div>
    `;

    // Defer heavy dropdown population to avoid blocking UI
    if (window.requestIdleCallback) {
      requestIdleCallback(() => this.populateDropdowns(), { timeout: 100 });
    } else {
      setTimeout(() => this.populateDropdowns(), 50);
    }
    this.setupFlightPlanControls();
  }

  populateDropdowns() {
    this.populateAircraftDropdowns(false);
    this.populateAirportDropdowns();
  }

  populateAircraftDropdowns(forceAircraftList = false) {
    const ingamecallsignSelect = document.getElementById('fp-ingamecallsign');
    const aircraftSelect = document.getElementById('fp-aircraft');
    const ingamenameSelect = document.getElementById('fp-ingamename');
    if (!ingamecallsignSelect || !aircraftSelect || !ingamenameSelect) return;

    // Store current values to preserve them
    const currentIngameCallsign = ingamecallsignSelect.value;
    const currentAircraft = aircraftSelect.value;
    const currentIngameName = ingamenameSelect.value;

    const shouldRebuildAircraftList = forceAircraftList || !this.aircraftOptionsBuilt;
    if (shouldRebuildAircraftList) {
      aircraftSelect.innerHTML = '<option value="">Select Aircraft...</option>';
      if (typeof aircraftNames !== 'undefined') {
        // Create sorted list with Full Name (SHORT) format
        const sortedAircraft = Object.entries(aircraftNames)
          .map(([fullName, icaoCode]) => ({ fullName, icaoCode }))
          .filter((item, index, self) => self.findIndex(i => i.icaoCode === item.icaoCode) === index)
          .sort((a, b) => a.fullName.localeCompare(b.fullName));

        sortedAircraft.forEach(({ fullName, icaoCode }) => {
          const option = document.createElement('option');
          option.value = icaoCode;
          option.textContent = `${fullName} (${icaoCode})`;
          aircraftSelect.appendChild(option);
        });
        this.aircraftOptionsBuilt = true;
      }
    }

    // Always rebuild dynamic live-data dropdowns
    ingamecallsignSelect.innerHTML = '<option value="">Select Aircraft...</option>';
    ingamenameSelect.innerHTML = '<option value="">Select Player...</option>';

    // Populate in-game callsign and player name dropdowns from currently spawned aircraft
    const playerNames = new Set();
    let selectedUserCallsign = null;
    const selectedUsername = localStorage.getItem('selectedUsername');

    // Collect ground and airborne players separately so we can present groups when unlocked
    const groundList = [];
    const airList = [];

    if (window.lastAircraftData) {
      for (const [callsign, aircraft] of Object.entries(window.lastAircraftData)) {
        const isOnGround = this.isAircraftOnGround(aircraft);
        if (!aircraft.playerName) continue; // only list human players

        playerNames.add(aircraft.playerName);
        if (selectedUsername && aircraft.playerName === selectedUsername) selectedUserCallsign = callsign;

        const entry = { callsign, playerName: aircraft.playerName, isOnGround };
        if (isOnGround) groundList.push(entry);
        else airList.push(entry);
      }
    }

    // Append only the ground group — hide airborne section in unlocked state per user request
    if (groundList.length) {
      const og = document.createElement('optgroup'); og.label = 'On Ground';
      groundList.sort((a, b) => a.callsign.localeCompare(b.callsign)).forEach(item => {
        const option = document.createElement('option'); option.value = item.callsign; option.textContent = `${item.callsign} (${item.playerName})`;
        og.appendChild(option);
      });
      ingamecallsignSelect.appendChild(og);
    } else {
      const opt = document.createElement('option'); opt.value = ''; opt.textContent = 'No ground players'; ingamecallsignSelect.appendChild(opt);
    }

    Array.from(playerNames).sort().forEach(playerName => {
      const option = document.createElement('option');
      option.value = playerName;
      option.textContent = playerName;
      ingamenameSelect.appendChild(option);
    });

    // Preserve selections when the user explicitly set them; otherwise keep placeholders
    if (this.userSelectedAircraft) {
      if (currentIngameCallsign && Array.from(ingamecallsignSelect.options).find(opt => opt.value === currentIngameCallsign)) {
        ingamecallsignSelect.value = currentIngameCallsign;
      } else if (selectedUserCallsign) {
        ingamecallsignSelect.value = selectedUserCallsign;
      }

      if (currentAircraft && Array.from(aircraftSelect.options).find(opt => opt.value === currentAircraft)) {
        aircraftSelect.value = currentAircraft;
      }

      if (currentIngameName && Array.from(ingamenameSelect.options).find(opt => opt.value === currentIngameName)) {
        ingamenameSelect.value = currentIngameName;
      }
    } else {
      ingamecallsignSelect.value = '';
      ingamenameSelect.value = '';
      aircraftSelect.value = '';
    }
  }

  populateAirportDropdowns() {
    const departingSelect = document.getElementById('fp-departing');
    const arrivingSelect = document.getElementById('fp-arriving');
    if (!departingSelect || !arrivingSelect) return;

    // Store current selections
    const currentDeparting = departingSelect.value;
    const currentArriving = arrivingSelect.value;

    // Clear dropdowns
    departingSelect.innerHTML = '<option value="">Select Departure...</option>';
    arrivingSelect.innerHTML = '<option value="">Select Arrival...</option>';

    if (typeof airportList === 'undefined' || !Array.isArray(airportList) || airportList.length === 0) {
      console.warn('[FlightPlan] airportList missing or empty');
      return;
    }

    const airportsByIsland = {};
    const allAirports = [];

    const cmdMap = (typeof window !== 'undefined' && window.AIRPORT_TO_CMD) || (typeof AIRPORT_TO_CMD !== 'undefined' ? AIRPORT_TO_CMD : null);
    airportList.forEach(airport => {
      if (!airport || !airport.name) return;
      if (cmdMap && !Object.prototype.hasOwnProperty.call(cmdMap, String(airport.name).toUpperCase())) return;
      const island = airport.island || getAirportIsland(airport.name) || 'Other';
      if (!airportsByIsland[island]) airportsByIsland[island] = [];
      const entry = { icao: airport.name, name: airport.airport || airport.name, island };
      airportsByIsland[island].push(entry);
      allAirports.push(entry);
    });

    Object.keys(airportsByIsland)
      .sort((a, b) => a.localeCompare(b))
      .forEach(island => {
        const airports = airportsByIsland[island];
        if (!airports || airports.length === 0) return;
        const optgroup = document.createElement('optgroup');
        optgroup.label = island;
        airports
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .forEach(airport => {
            const option = document.createElement('option');
            option.value = airport.icao;
            option.textContent = `${airport.icao} — ${airport.name}`;
            optgroup.appendChild(option);
          });
        departingSelect.appendChild(optgroup);
      });

    this.airportsByIsland = airportsByIsland;
    this.allAirports = allAirports;
    this.airportDropdownBuilt = true;

    this.updateArrivingDropdown();

    if (currentDeparting && Array.from(departingSelect.options).find(opt => opt.value === currentDeparting)) {
      departingSelect.value = currentDeparting;
    }
    if (currentArriving && Array.from(arrivingSelect.options).find(opt => opt.value === currentArriving)) {
      arrivingSelect.value = currentArriving;
    }
  }

  updateArrivingDropdown() {
    const arrivingSelect = document.getElementById('fp-arriving');
    const departingSelect = document.getElementById('fp-departing');
    const flightRulesSelect = document.getElementById('fp-flightrules');

    const currentArriving = arrivingSelect.value;
    arrivingSelect.innerHTML = '<option value="">Select Arrival...</option>';

    if (!this.airportsByIsland) return;

    // If VFR and departure is selected, show only same island
    if (flightRulesSelect.value === 'VFR' && departingSelect.value) {
      const departingIsland = this.findAirportIsland(departingSelect.value);
      if (departingIsland && this.airportsByIsland[departingIsland]) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = departingIsland;

        this.airportsByIsland[departingIsland]
          .sort((a, b) => a.name.localeCompare(b.name))
          .forEach(airport => {
            const option = document.createElement('option');
            option.value = airport.icao;
            option.textContent = `${airport.icao} — ${airport.name}`;
            optgroup.appendChild(option);
          });

        arrivingSelect.appendChild(optgroup);
      }
    } else {
      // IFR or no departure selected - show all islands
      Object.entries(this.airportsByIsland).forEach(([island, airports]) => {
        if (airports.length > 0) {
          const optgroup = document.createElement('optgroup');
          optgroup.label = island;

          airports.sort((a, b) => a.name.localeCompare(b.name)).forEach(airport => {
            const option = document.createElement('option');
            option.value = airport.icao;
            option.textContent = `${airport.icao} — ${airport.name}`;
            optgroup.appendChild(option);
          });

          arrivingSelect.appendChild(optgroup);
        }
      });
    }

    // Restore selection if still available in the new dropdown
    if (currentArriving && Array.from(arrivingSelect.options).find(opt => opt.value === currentArriving)) {
      arrivingSelect.value = currentArriving;
    } else if (currentArriving) {
      // If switching modes and previous selection isn't available, log it
      console.log('[FlightPlan] Previous arrival not available in current mode:', currentArriving);
    }
  }

  findAirportIsland(icao) {
    for (const [island, airports] of Object.entries(this.airportsByIsland || {})) {
      if (airports.find(airport => airport.icao === icao)) {
        return island;
      }
    }
    return getAirportIsland(icao);
  }

  generateSuggestedCallsign(ingameCallsign, aircraftType) {
    // If ingame callsign already looks like a proper ICAO/airline+digits or registration, keep it
    // Examples: ABC1234, QTR0187, N12345, G-ABCD
    const icaoPlusDigits = /^[A-Z]{3,4}\d{3,4}$/i;
    const regUS = /^N\d{3,5}$/i;
    const regUK = /^[A-Z]-[A-Z]{4}$/i;
    if (ingameCallsign && (icaoPlusDigits.test(ingameCallsign) || regUS.test(ingameCallsign) || regUK.test(ingameCallsign))) {
      return ingameCallsign.toUpperCase();
    }

    // Prefer callsign-text-first airline lookup regardless of aircraftType.
    // Extract leading text prefix and trailing digits from the ingame callsign.
    const textMatch = ingameCallsign ? ingameCallsign.match(/^([A-Za-z]+)/) : null;
    const digitsMatch = ingameCallsign ? ingameCallsign.match(/(\d{1,})$/) : null;
    const prefix = textMatch ? textMatch[1] : null;
    const trailingDigits = digitsMatch ? digitsMatch[1] : null;

    if (prefix && typeof window.AIRLINE_MAP !== 'undefined') {
      const prefixLower = prefix.toLowerCase();
      for (const [airlineName, airlineData] of Object.entries(window.AIRLINE_MAP)) {
        const ingameVal = (airlineData.ingame || '').toLowerCase();
        if (!ingameVal) continue;
        // Match if prefix equals or is contained in the ingame token, or vice versa
        if (ingameVal === prefixLower || ingameVal.includes(prefixLower) || prefixLower.includes(ingameVal)) {
          const finalDigits = trailingDigits ? trailingDigits.padStart(4, '0') : (Math.floor(Math.random() * 9000) + 1000).toString();
          const callsign = `${airlineData.icao}${finalDigits}`;
          console.log('[FlightPlan] Matched airline by prefix:', airlineName, '->', callsign);
          return callsign;
        }
      }
      console.log('[FlightPlan] No airline match found for prefix:', prefix);
    }

    // If not matched to an airline: if provided callsign looks like a registration, return it
    if (ingameCallsign && (regUS.test(ingameCallsign) || regUK.test(ingameCallsign))) {
      return ingameCallsign.toUpperCase();
    }

    // If aircraftType suggests GA or no airline match, generate a plausible registration
    const isAirlinerByType = this.isAirlineAircraft(aircraftType);
    if (!isAirlinerByType) {
      console.log('[FlightPlan] Generating registration for GA or unknown:', aircraftType);
      const registrations = ['N', 'G-', 'D-', 'F-', 'VH-', 'C-'];
      const regPrefix = registrations[Math.floor(Math.random() * registrations.length)];
      if (regPrefix.includes('-')) {
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        let reg = regPrefix;
        for (let i = 0; i < 4; i++) {
          reg += letters[Math.floor(Math.random() * letters.length)];
        }
        return reg;
      } else {
        const number = Math.floor(Math.random() * 90000) + 10000; // 10000-99999
        return `${regPrefix}${number}`;
      }
    }

    // Fallback: if we have a letter prefix, use it + digits (pad or random)
    if (prefix) {
      const digits = trailingDigits ? trailingDigits.padStart(4, '0') : (Math.floor(Math.random() * 9000) + 1000).toString();
      return `${prefix.toUpperCase()}${digits}`;
    }

    // Final fallback: generic airline code + random number
    const genericAirlines = ['BAW', 'AAL', 'DAL', 'UAL', 'SWA', 'AFR', 'DLH'];
    const randomAirline = genericAirlines[Math.floor(Math.random() * genericAirlines.length)];
    const flightNumber = Math.floor(Math.random() * 9000) + 1000;
    return `${randomAirline}${flightNumber}`;
  }

  isAirlineAircraft(aircraftType) {
    // List of airline aircraft types (airliners, not GA or military)
    const airlineAircraft = [
      'A320', 'A332', 'A333', 'A343', 'A359', 'A388', // Airbus
      'B703', 'B722', 'B737', 'B738', 'B742', 'B744', 'B752', 'B762', 'B763', 'B77L', 'B77W', 'B789', // Boeing
      'BCS1', 'CRJ7', 'DH8D', 'E190', 'MD11', 'MD90', 'AT76', // Regional/Other
      'CONC', 'L101' // Classic airliners
    ];
    return airlineAircraft.includes(aircraftType);
  }

  autoDetectDepartureAirport(position) {
    console.log('[FlightPlan] autoDetectDepartureAirport called with position:', position);

    if (!position) {
      console.log('[FlightPlan] No position provided');
      return null;
    }

    const departingSelect = document.getElementById('fp-departing');
    if (!departingSelect) return null;
    console.log('[FlightPlan] Current departing value:', departingSelect.value);

    if (departingSelect.value && !this.autoDetectedDeparture) {
      console.log('[FlightPlan] Departing set manually; skipping auto-detect');
      return null;
    }

    // Use airportsByIsland from populateAirportDropdowns
    if (!this.airportsByIsland) {
      console.log('[FlightPlan] airportsByIsland not initialized');
      return null;
    }

    // Simpler approach: compute distance to every airport in `airportList` and pick the closest
    if (typeof airportList === 'undefined' || !Array.isArray(airportList) || airportList.length === 0) {
      console.log('[FlightPlan] airportList missing or empty');
      return null;
    }

    // Convert API world coordinates (position.x, position.y) into the map's pixel coords (px, py)
    // The frontend uses a transformation (see apiPositionToLatLng) that maps API coordinates
    // to pixel positions via ptfsCenter and `scale`. We must mirror that here for distance math.
    const apiX = Number(position.x);
    const apiY = Number(position.y);
    if (!Number.isFinite(apiX) || !Number.isFinite(apiY)) {
      console.error('[FlightPlan] Invalid aircraft API position:', position);
      return null;
    }

    const offsetY = 8; // same offset used in apiPositionToLatLng
    const adjustedY = apiY - offsetY;

    const aircraftPx = (imageWidth / 2) + (apiX - ptfsCenter.x) * scale;
    const aircraftPy = (imageHeight / 2) + (adjustedY - ptfsCenter.y) * scale;

    console.log('[FlightPlan] Aircraft API pos:', { x: apiX, y: apiY }, '=> converted (px,py):', aircraftPx.toFixed(2), aircraftPy.toFixed(2));

    let closestAirportEntry = null;
    let closestDistance = Infinity;
    const distanceLog = [];

    const cmdMap = (typeof window !== 'undefined' && window.AIRPORT_TO_CMD) || (typeof AIRPORT_TO_CMD !== 'undefined' ? AIRPORT_TO_CMD : null);
    for (const a of airportList) {
      if (cmdMap && (!a || !a.name || !Object.prototype.hasOwnProperty.call(cmdMap, String(a.name).toUpperCase()))) {
        continue;
      }
      if (typeof a.px !== 'number' || typeof a.py !== 'number') {
        console.warn('[FlightPlan] Airport missing valid px/py:', a.name, a);
        continue;
      }
      // Calculate Euclidean distance: sqrt((px1-px2)^2 + (py1-py2)^2)
      const deltaPx = aircraftPx - a.px;
      const deltaPy = aircraftPy - a.py;
      const distance = Math.sqrt(deltaPx * deltaPx + deltaPy * deltaPy);

      distanceLog.push({
        name: a.name,
        airport: a.airport,
        distance: distance.toFixed(2),
        airportPos: `(px:${a.px}, py:${a.py})`,
        delta: `(Δpx:${deltaPx.toFixed(2)}, Δpy:${deltaPy.toFixed(2)})`
      });

      if (distance < closestDistance) {
        closestDistance = distance;
        closestAirportEntry = a;
      }
    }

    // Log top 5 closest airports
    distanceLog.sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance));
    console.log('[FlightPlan] Top 5 closest airports:', distanceLog.slice(0, 5));

    if (!closestAirportEntry) {
      console.log('[FlightPlan] No closest airport found');
      return null;
    }

    console.log('[FlightPlan] Selected closest airport:', closestAirportEntry.name, closestAirportEntry.airport, 'distance=', closestDistance.toFixed(2));

    // The airportList `name` field already stores the ICAO code (e.g., IRFD)
    let selectedIcaoValue = closestAirportEntry.name;
    const friendlyName = closestAirportEntry.airport || closestAirportEntry.name;

    const optionExists = Array.from(departingSelect.options).some(opt => opt.value === selectedIcaoValue);
    if (!optionExists) {
      const newOpt = document.createElement('option');
      newOpt.value = selectedIcaoValue;
      newOpt.textContent = `${selectedIcaoValue} — ${friendlyName}`;
      departingSelect.appendChild(newOpt);
    }

    this.settingDepartureProgrammatically = true;
    departingSelect.value = selectedIcaoValue;
    this.settingDepartureProgrammatically = false;
    this.autoDetectedDeparture = true;
    console.log('[FlightPlan] Auto-set departing to:', selectedIcaoValue);

    // If locked, prevent manual changes
    if (this.isLocked) departingSelect.disabled = true;

    // Refresh arriving dropdown and heading calculation
    this.updateArrivingDropdown();
    if (document.getElementById('fp-arriving').value) {
      this.calculateAndDisplayHeading();
    }

    return { airport: closestAirportEntry, distance: closestDistance };
  }

  // Calculate heading and direction between two airports
  calculateHeadingAndDirection(departingIcao, arrivingIcao) {
    if (!departingIcao || !arrivingIcao || typeof airportList === 'undefined') return null;

    console.log('[FlightPlan] calculateHeadingAndDirection: departing=', departingIcao, 'arriving=', arrivingIcao);

    // Find departure and arrival airports - the select values are the ICAO codes from airportsByIsland
    const departingAirport = airportList.find(a =>
      a.name === departingIcao ||
      a.airport === departingIcao ||
      a.airport.toLowerCase().includes(departingIcao.toLowerCase()) ||
      departingIcao.toLowerCase().includes(a.airport.toLowerCase())
    );
    const arrivingAirport = airportList.find(a =>
      a.name === arrivingIcao ||
      a.airport === arrivingIcao ||
      a.airport.toLowerCase().includes(arrivingIcao.toLowerCase()) ||
      arrivingIcao.toLowerCase().includes(a.airport.toLowerCase())
    );

    if (departingAirport) console.log('[FlightPlan] Found departing:', departingAirport.airport, '(', departingAirport.name, ')');
    if (arrivingAirport) console.log('[FlightPlan] Found arriving:', arrivingAirport.airport, '(', arrivingAirport.name, ')');

    if (!departingAirport || !arrivingAirport) {
      console.log('[FlightPlan] Could not find airports in airportList');
      return null;
    }

    // Calculate bearing from departure to arrival
    // Using game coordinates: px = x, py = y
    const dx = arrivingAirport.px - departingAirport.px;
    const dy = arrivingAirport.py - departingAirport.py;

    // Calculate TRUE heading in degrees (0-359)
    // atan2(dx, -dy) gives angle where 0 = North, positive = clockwise
    let heading = Math.atan2(dx, -dy) * 180 / Math.PI;
    if (heading < 0) heading += 360;
    heading = Math.round(heading) % 360;


    // Calculate distance
    const distance = Math.sqrt(dx * dx + dy * dy);
    // Convert heading to a human-readable compass direction (16-point)
    const compassPoints = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    const dirIndex = Math.round(heading / 22.5) % 16;
    const direction = compassPoints[dirIndex];

    return {
      heading: heading,
      direction: direction,
      distance: distance
    };
  }

  // ACTION: When aircraft is clicked in Aircraft tab, load that exact aircraft
  populateFromSelectedUser(callsign, username) {
    const ingamecallsignSelect = document.getElementById('fp-ingamecallsign');
    const aircraftSelect = document.getElementById('fp-aircraft');
    const ingamenameSelect = document.getElementById('fp-ingamename');
    const departingSelect = document.getElementById('fp-departing');

    // Set in-game callsign
    ingamecallsignSelect.value = callsign;

    // Set in-game name
    if (username) {
      ingamenameSelect.value = username;
    }

    // Get aircraft data and populate
    if (window.lastAircraftData && window.lastAircraftData[callsign]) {
      const aircraft = window.lastAircraftData[callsign];
      if (!this.canAutoSyncFromAircraft(aircraft)) {
        return;
      }

      // Set aircraft type - convert full name to ICAO code
      // aircraft.aircraftType is the FULL NAME (e.g., "Cessna 172")
      // aircraftNames maps full name -> ICAO code (e.g., "Cessna 172" -> "C172")
      const aircraftType = aircraft.type || aircraft.aircraftType;
      let icaoCode = null;
      const aircraftSelect = document.getElementById('fp-aircraft');
      if (aircraftType) {
        icaoCode = this.getIcaoFromAircraftType(aircraftType);
        if (!this.userSelectedAircraft) {
          if (icaoCode) {
            aircraftSelect.value = icaoCode;
            console.log('[FlightPlan] Set aircraft to:', icaoCode, 'from', aircraftType);
          } else {
            aircraftSelect.value = aircraftType;
            console.log('[FlightPlan] Using direct aircraft type:', aircraftType);
          }
        } else {
          console.log('[FlightPlan] Skipping programmatic aircraft set because user selected aircraft previously');
        }
      }

      // Force IFR for airliner/cargo types: set flight rules and update UI
      try {
        const flightRulesSelect = document.getElementById('fp-flightrules');
        const flightRulesIfrBtn = document.getElementById('fp-flightrules-ifr');
        const flightRulesVfrBtn = document.getElementById('fp-flightrules-vfr');
        const isAirliner = this.isAirlineAircraft(icaoCode || aircraftType);
        if (isAirliner && flightRulesSelect) {
          flightRulesSelect.value = 'IFR';
          if (flightRulesIfrBtn) { flightRulesIfrBtn.style.background = '#4a90e2'; flightRulesIfrBtn.style.borderColor = '#4a90e2'; }
          if (flightRulesVfrBtn) { flightRulesVfrBtn.style.background = '#444'; flightRulesVfrBtn.style.borderColor = '#666'; }
          try { this.updateArrivingDropdown(); } catch (e) { }
          try {
            const dep = document.getElementById('fp-departing')?.value;
            const arr = document.getElementById('fp-arriving')?.value;
            if (dep && arr) {
              const fi = this.calculateHeadingAndDirection(dep, arr);
              if (fi) this.populateFlightLevelDatalist(fi.heading);
            }
          } catch (e) { }
        }
      } catch (e) { }

      // Generate suggested callsign - pass the in-game callsign for airline matching
      const suggestedCallsign = this.generateSuggestedCallsign(callsign, icaoCode || aircraftType);
      console.log('[FlightPlan] Generated callsign:', suggestedCallsign, 'from ingame:', callsign, 'aircraft:', icaoCode || aircraftType);
      document.getElementById('fp-callsign').value = suggestedCallsign;

      // Clear flight level on initialization
      document.getElementById('fp-flightlevel').value = '';

      if (aircraft.position) {
        this.autoDetectDepartureAirport(aircraft.position);
      }
    }

    this.updateStatus(`Loaded aircraft: ${callsign}`, 'info');
    // User has selected this aircraft from the UI - keep selection persistent
    this.userSelectedAircraft = true;
  }

  // ACTION: When both airports are set, calculate and display heading
  calculateAndDisplayHeading() {
    const departingSelect = document.getElementById('fp-departing');
    const arrivingSelect = document.getElementById('fp-arriving');
    const flightRulesSelect = document.getElementById('fp-flightrules');
    const flightLevelInput = document.getElementById('fp-flightlevel');

    if (!departingSelect.value || !arrivingSelect.value) {
      // Reset placeholder when airports not set
      if (flightLevelInput) flightLevelInput.placeholder = 'Select airports first...';
      return;
    }

    const flightInfo = this.calculateHeadingAndDirection(departingSelect.value, arrivingSelect.value);
    if (!flightInfo) return;

    // Update flight level placeholder based on NEODD/SWEVEN
    // NEODD: 0-179 = ODD, SWEVEN: 180-359 = EVEN
    const needsOdd = flightInfo.heading >= 0 && flightInfo.heading <= 179;
    if (flightLevelInput) {
      flightLevelInput.placeholder = needsOdd ? 'Odd (e.g. 190, 210, 350)' : 'Even (e.g. 200, 220, 360)';
    }

    // Display heading and direction
    let statusMsg = `Heading: ${flightInfo.heading.toString().padStart(3, '0')}° | ${flightInfo.direction}`;

    // For IFR flights, suggest altitude set (kept internal) and validate on entry/export.
    if (flightRulesSelect.value === 'IFR') {
      const suggestedAltitude = this.calculateNEODDSWEVEN(flightInfo.heading);
      // Only show the heading and suggested highest-priority FL (no N/S labels per preference)
      if (Array.isArray(suggestedAltitude) && suggestedAltitude.length > 0) {
        statusMsg += ` | Suggested: FL${suggestedAltitude[0]}`;
        // Populate the datalist so user can pick a valid FL (numeric values like 190,200...)
        try { this.populateFlightLevelDatalist(flightInfo.heading); } catch (e) { console.warn('populateFlightLevelDatalist failed', e); }
      }
    }

    this.updateStatus(statusMsg, 'info');
  }

  // Calculate NEODD/SWEVEN altitude suggestions based on heading
  calculateNEODDSWEVEN(heading) {
    // NEODD/SWEVEN parity: headings 000-179 => ODD (by tens), 180-359 => EVEN (by tens)
    const needsOdd = heading >= 0 && heading <= 179;
    const altitudes = [];
    // Generate a comprehensive list from FL020 up to FL400 in steps of 10
    for (let fl = 20; fl <= 400; fl += 10) {
      const tens = Math.floor(fl / 10);
      const isOddTens = (tens % 2) === 1;
      if ((needsOdd && isOddTens) || (!needsOdd && !isOddTens)) {
        altitudes.push(String(fl));
      }
    }
    // Save last allowed list for filtering
    this.lastAllowedFlightLevels = altitudes.slice();
    return altitudes;
  }

  // Validate a flight level against NEODD/SWEVEN given a heading.
  // Accepts flightLevel as string like '190' or 'FL190' and heading as degrees 0-359.
  isFlightLevelValidForHeading(heading, flightLevel) {
    if (flightLevel === undefined || flightLevel === null) return false;
    const flStr = String(flightLevel).toUpperCase().replace(/FL/g, '').trim();
    const flNum = parseInt(flStr, 10);
    if (!Number.isFinite(flNum) || flNum <= 0) return false;

    // Determine parity by the tens digit: e.g., FL190 -> 19 (odd), FL200 -> 20 (even)
    const tens = Math.floor(flNum / 10);
    const isOddTens = (tens % 2) === 1;
    const needsOdd = (heading >= 0 && heading <= 179);
    return needsOdd ? isOddTens : !isOddTens;
  }

  // Populate the flight level datalist with allowed levels based on heading and IFR rules.
  populateFlightLevelDatalist(heading) {
    const input = document.getElementById('fp-flightlevel');
    const dropdown = document.getElementById('fp-flightlevel-dropdown');
    if (!input || !dropdown) return;

    // Clear existing options
    dropdown.innerHTML = '';

    if (!Number.isFinite(heading)) {
      this.lastAllowedFlightLevels = [];
      return;
    }

    const allowed = this.calculateNEODDSWEVEN(heading);
    if (!Array.isArray(allowed) || allowed.length === 0) {
      this.lastAllowedFlightLevels = [];
      return;
    }

    // Normalize allowed levels to numeric strings and save for filtering
    const normalized = allowed.map(fl => parseInt(String(fl).replace(/FL/i, ''), 10)).filter(Number.isFinite);
    this.lastAllowedFlightLevels = normalized.slice();

    // Create dropdown option elements (hidden by default until user focuses/types)
    normalized.forEach(flNum => {
      const item = document.createElement('div');
      item.className = 'fp-fl-option';
      item.style.padding = '6px 8px';
      item.style.cursor = 'pointer';
      item.style.borderBottom = '1px solid rgba(255,255,255,0.03)';
      item.dataset.value = String(flNum);
      item.textContent = `${String(flNum)} — ${flNum * 100} ft`;
      item.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        const padded = String(flNum).padStart(3, '0');
        input.value = padded;
        this.updateStatus('Flight level selected', 'success');
        dropdown.style.display = 'none';
      });
      dropdown.appendChild(item);
    });

    if (!input.value && normalized.length) input.placeholder = `${normalized[0]} (e.g. ${normalized[0]})`;
  }

  isAircraftOnGround(aircraft) {
    if (!aircraft) return false;
    if (typeof aircraft.onGround === 'boolean') return aircraft.onGround;
    const stage = String(aircraft.stage || aircraft.state || aircraft.phase || '').toLowerCase();
    if (stage.includes('ground')) return true;
    if (stage.includes('air')) return false;
    const status = String(aircraft.status || '').toLowerCase();
    if (status.includes('ground')) return true;
    const altitude = Number(aircraft.altitude ?? aircraft.alt ?? aircraft.barometricAltitude ?? aircraft.gpsAltitude ?? 9999);
    const groundspeed = Number(aircraft.groundspeed ?? aircraft.groundSpeed ?? aircraft.gs ?? aircraft.speed ?? 9999);
    const vs = Number(aircraft.verticalSpeed ?? aircraft.vs ?? 0);
    const cleanAlt = Number.isFinite(altitude) ? altitude : 9999;
    const cleanGs = Number.isFinite(groundspeed) ? groundspeed : 9999;
    if (cleanAlt < 80 && cleanGs < 50) return true;
    if (cleanAlt < 40 && Math.abs(vs) < 1) return true;
    return false;
  }

  canAutoSyncFromAircraft(aircraft) {
    if (!this.isLocked) return true;
    if (this.isAircraftOnGround(aircraft)) return true;
    this.updateStatus('Aircraft must be on ground to auto-fill while locked', 'warning');
    return false;
  }

  getAircraftFullName(icaoCode) {
    return aircraftCodes[icaoCode] || icaoCode; // Return full name or ICAO if not found
  }

  // Normalize an aircraft type (from live data) to the ICAO code used in dropdowns.
  // Tries these, in order:
  // 1. Direct lookup in `aircraftNames` (full name -> ICAO)
  // 2. Match against `aircraftCategories` keys to find a shortening, then find an ICAO whose full name matches
  // 3. Fallback: try to match by substring against `aircraftCodes` values
  getIcaoFromAircraftType(aircraftType) {
    if (!aircraftType) return null;
    // 1. Direct mapping
    if (typeof aircraftNames !== 'undefined' && aircraftNames[aircraftType]) {
      return aircraftNames[aircraftType];
    }

    const acTypeLower = aircraftType.toLowerCase();

    // 2. Try aircraftCategories matching
    if (typeof aircraftCategories !== 'undefined') {
      for (const [catName, catData] of Object.entries(aircraftCategories)) {
        if (!catName) continue;
        const catLower = catName.toLowerCase();
        if (acTypeLower.includes(catLower) || catLower.includes(acTypeLower)) {
          // found category; attempt to find an ICAO whose full name matches this category
          const shortening = (catData && catData.shortening) ? catData.shortening.toLowerCase() : null;
          if (shortening && typeof aircraftCodes !== 'undefined') {
            for (const [icao, fullName] of Object.entries(aircraftCodes)) {
              if (!fullName) continue;
              const fullLower = fullName.toLowerCase();
              if (fullLower.includes(shortening) || fullLower.includes(catLower) || icao.toLowerCase() === shortening) {
                return icao;
              }
            }
          }
        }
      }
    }

    // 3. Try substring match against aircraftCodes values
    if (typeof aircraftCodes !== 'undefined') {
      for (const [icao, fullName] of Object.entries(aircraftCodes)) {
        if (!fullName) continue;
        if (fullName.toLowerCase().includes(acTypeLower) || acTypeLower.includes(fullName.toLowerCase())) {
          return icao;
        }
      }
    }

    // 4. As a last attempt, if the aircraftType itself looks like an ICAO code, return it
    if (/^[A-Z0-9]{2,5}$/i.test(aircraftType.trim())) return aircraftType.trim();

    return null;
  }

  setupFlightPlanControls() {
    const exportButton = document.getElementById('fp-export');
    const clearButton = document.getElementById('fp-clear');
    const autofillButton = document.getElementById('fp-autofill');
    const unlockButton = document.getElementById('fp-unlock');
    const ingamecallsignSelect = document.getElementById('fp-ingamecallsign');
    const aircraftSelect = document.getElementById('fp-aircraft');
    const ingamenameSelect = document.getElementById('fp-ingamename');
    const departingSelect = document.getElementById('fp-departing');
    const arrivingSelect = document.getElementById('fp-arriving');
    const flightRulesSelect = document.getElementById('fp-flightrules');
    const flightRulesIfrBtn = document.getElementById('fp-flightrules-ifr');
    const flightRulesVfrBtn = document.getElementById('fp-flightrules-vfr');

    // Callsign input styling (black background)
    const callsignInput = document.getElementById('fp-callsign');
    if (callsignInput) {
      // Match flight level input appearance (full-width, boxed)
      callsignInput.style.width = '100%';
      callsignInput.style.boxSizing = 'border-box';
      callsignInput.style.background = '#111';
      callsignInput.style.color = '#f5f5f5';
      callsignInput.style.border = '1px solid #444';
      callsignInput.style.height = '34px';
      callsignInput.style.padding = '6px 8px';
      callsignInput.style.borderRadius = '3px';
    }

    // Track whether user has explicitly selected an aircraft (prevents overwrites)
    this.userSelectedAircraft = this.userSelectedAircraft || false;

    // Setup unlock button
    const updateLockButton = () => {
      if (this.isLocked) {
        unlockButton.innerHTML = '🔒 Locked';
        unlockButton.style.background = '#666';
        // When locked, prevent user changing departing airport
        if (departingSelect) departingSelect.disabled = true;
      } else {
        unlockButton.innerHTML = '🔓 Unlocked';
        unlockButton.style.background = '#4a90e2';
        if (departingSelect) departingSelect.disabled = false;
      }
    };

    unlockButton.addEventListener('click', (e) => {
      e.preventDefault();
      this.isLocked = !this.isLocked;
      updateLockButton();
      this.populateAircraftDropdowns();
      this.updateStatus(this.isLocked ? 'Fields locked - auto-sync enabled' : 'Fields unlocked - free editing', 'info');
    });

    // Setup flight rules buttons
    const selectFlightRule = (rule) => {
      flightRulesSelect.value = rule;
      // Update button styles
      if (rule === 'IFR') {
        flightRulesIfrBtn.style.background = '#4a90e2';
        flightRulesIfrBtn.style.borderColor = '#4a90e2';
        flightRulesVfrBtn.style.background = '#444';
        flightRulesVfrBtn.style.borderColor = '#666';
      } else {
        flightRulesVfrBtn.style.background = '#4a90e2';
        flightRulesVfrBtn.style.borderColor = '#4a90e2';
        flightRulesIfrBtn.style.background = '#444';
        flightRulesIfrBtn.style.borderColor = '#666';
      }
      this.updateArrivingDropdown();

      // Re-run departure auto-detect any time flight rules change while an aircraft is selected
      if (ingamecallsignSelect.value && window.lastAircraftData) {
        const aircraft = window.lastAircraftData[ingamecallsignSelect.value];
        if (aircraft && aircraft.position && this.canAutoSyncFromAircraft(aircraft)) {
          this.autoDetectDepartureAirport(aircraft.position);
        }
      }
      // If switching to IFR and both airports are selected, populate flight level options
      try {
        if (rule === 'IFR') {
          const dep = document.getElementById('fp-departing')?.value;
          const arr = document.getElementById('fp-arriving')?.value;
          if (dep && arr) {
            const fi = this.calculateHeadingAndDirection(dep, arr);
            if (fi) this.populateFlightLevelDatalist(fi.heading);
          }
        }
      } catch (e) {
        console.warn('Error populating FL datalist on rule change', e);
      }
    };

    flightRulesIfrBtn.addEventListener('click', (e) => {
      e.preventDefault();
      selectFlightRule('IFR');
    });

    flightRulesVfrBtn.addEventListener('click', (e) => {
      e.preventDefault();
      selectFlightRule('VFR');
    });


    // Sync all fields based on a selected callsign
    // ACTION: When in-game callsign changes, load that exact aircraft
    const syncFieldsFromCallsign = (callsign) => {
      if (!this.isLocked || !callsign || !window.lastAircraftData) return;

      const aircraft = window.lastAircraftData[callsign];
      if (!aircraft) return;
      if (!this.canAutoSyncFromAircraft(aircraft)) return;

      // Apply the selected aircraft - convert full name to ICAO code
      const aircraftType = aircraft.type || aircraft.aircraftType;
      if (aircraftType) {
        const icaoCode = this.getIcaoFromAircraftType(aircraftType) || aircraftType;
        if (!this.userSelectedAircraft) {
          aircraftSelect.value = icaoCode;
          console.log('[FlightPlan] Callsign change - set aircraft to:', icaoCode);
        } else {
          console.log('[FlightPlan] Skipping callsign->aircraft sync; user selection locked');
        }
      }

      if (aircraft.playerName) {
        ingamenameSelect.value = aircraft.playerName;
      }

      // Generate suggested callsign
      document.getElementById('fp-callsign').value = this.generateSuggestedCallsign(callsign, aircraftType);

      // Clear flight level on aircraft change
      document.getElementById('fp-flightlevel').value = '';

      if (aircraft.position) {
        this.autoDetectDepartureAirport(aircraft.position);
      }
    };

    // ACTION: When aircraft type dropdown changes, apply it directly
    // Do NOT search for other aircraft - user selected this type intentionally
    const syncFieldsFromAircraft = (aircraftType) => {
      if (!this.isLocked || !aircraftType) return;

      // Clear flight level when aircraft changes
      document.getElementById('fp-flightlevel').value = '';

      // If there's a current callsign selected, keep it but update the type
      // Do NOT search for matching aircraft - the user chose this type
    };

    // ACTION: When player name changes, find their aircraft and load it
    const syncFieldsFromPlayerName = (playerName) => {
      if (!this.isLocked || !playerName || !window.lastAircraftData) return;

      // Find the aircraft for this player
      for (const [callsign, aircraft] of Object.entries(window.lastAircraftData)) {
        if (aircraft.playerName === playerName) {
          // Load this exact aircraft
          ingamecallsignSelect.value = callsign;
          if (!this.canAutoSyncFromAircraft(aircraft)) {
            ingamecallsignSelect.value = '';
            return;
          }

          const aircraftType = aircraft.type || aircraft.aircraftType;
          if (aircraftType && typeof aircraftNames !== 'undefined') {
            const icaoCode = this.getIcaoFromAircraftType(aircraftType) || aircraftType;
            if (!this.userSelectedAircraft) {
              aircraftSelect.value = icaoCode;
              console.log('[FlightPlan] Player change - set aircraft to:', icaoCode);
            } else {
              console.log('[FlightPlan] Skipping player->aircraft sync; user selection locked');
            }
          }

          document.getElementById('fp-callsign').value = this.generateSuggestedCallsign(callsign, aircraftType);

          // Clear flight level
          document.getElementById('fp-flightlevel').value = '';

          if (aircraft.position) {
            this.autoDetectDepartureAirport(aircraft.position);
          }
          break;
        }
      }
    };

    // Handle in-game callsign selection
    // ACTION: User selected a callsign - load that exact aircraft
    ingamecallsignSelect.addEventListener('change', (e) => {
      const selectedCallsign = e.target.value;
      // If user cleared the selection (back to "Select Aircraft..."), clear form and unlock
      if (!selectedCallsign) {
        try { this.clearForm(false); } catch (err) { console.warn('FlightPlan clear on empty selection failed', err); }
        try { stopFollowingAircraft(); } catch (err) { }
        return;
      }

      if (!window.lastAircraftData) return;
      const aircraft = window.lastAircraftData[selectedCallsign];
      if (!aircraft) return;
      if (!this.canAutoSyncFromAircraft(aircraft)) {
        if (this.isLocked) {
          e.target.value = '';
        }
        return;
      }

      // Mark that user explicitly selected an aircraft so we don't auto-overwrite later
      this.userSelectedAircraft = true;

      // Load the selected aircraft - convert full name to ICAO code
      const aircraftType = aircraft.type || aircraft.aircraftType;
      if (aircraftType && typeof aircraftNames !== 'undefined') {
        const icaoCode = aircraftNames[aircraftType] || aircraftType;
        aircraftSelect.value = icaoCode;
        console.log('[FlightPlan] Callsign select - set aircraft to:', icaoCode);
      }
      if (aircraft.playerName) {
        ingamenameSelect.value = aircraft.playerName;
      }

      // Generate callsign using airline ICAO + flight number from the in-game callsign
      const aircraftTypeValue = aircraft.type || aircraft.aircraftType;
      document.getElementById('fp-callsign').value = this.generateSuggestedCallsign(selectedCallsign, aircraftTypeValue);

      // Clear flight level on new aircraft selection
      document.getElementById('fp-flightlevel').value = '';

      // Do NOT auto-center or follow the aircraft here — follow only after export
      if (aircraft.position) {
        this.autoDetectDepartureAirport(aircraft.position);
      }
    });

    // Handle aircraft type change
    // ACTION: User changed aircraft type - apply it, clear flight level, select matching online aircraft
    aircraftSelect.addEventListener('change', (e) => {
      this.userSelectedAircraft = true;
      document.getElementById('fp-flightlevel').value = '';
      if (this.isLocked && e.target.value && window.lastAircraftData) {
        const selectedIcao = e.target.value;
        for (const [callsign, aircraft] of Object.entries(window.lastAircraftData)) {
          const aircraftType = aircraft.type || aircraft.aircraftType;
          const icaoCode = this.getIcaoFromAircraftType(aircraftType) || aircraftType;
          if (icaoCode === selectedIcao) {
            ingamecallsignSelect.value = callsign;
            if (aircraft.playerName) {
              ingamenameSelect.value = aircraft.playerName;
            }
            console.log('[FlightPlan] Selected online aircraft:', callsign, 'for type:', selectedIcao);
            break;
          }
        }
      }
    });

    // Handle in-game name change
    // ACTION: User selected a player - find their aircraft and load it
    ingamenameSelect.addEventListener('change', (e) => {
      syncFieldsFromPlayerName(e.target.value);
    });

    // Handle departure change
    // When both airports are set, calculate heading
    departingSelect.addEventListener('change', () => {
      if (!this.settingDepartureProgrammatically) {
        this.autoDetectedDeparture = false;
      }
      this.updateArrivingDropdown();
      // Only calculate heading when BOTH airports are set
      if (departingSelect.value && arrivingSelect.value) {
        this.calculateAndDisplayHeading();
      }
    });

    // Handle arrival change
    // When both airports are set, calculate heading
    arrivingSelect.addEventListener('change', () => {
      // Only calculate heading when BOTH airports are set
      if (departingSelect.value && arrivingSelect.value) {
        this.calculateAndDisplayHeading();
      }
    });

    // Validate flight level live for IFR rules and power the typed dropdown combobox
    const flightLevelInput = document.getElementById('fp-flightlevel');
    const flightLevelDropdown = document.getElementById('fp-flightlevel-dropdown');
    if (flightLevelInput && flightLevelDropdown) {
      let highlightedIndex = -1;

      const updateHighlight = (index) => {
        const items = Array.from(flightLevelDropdown.querySelectorAll('.fp-fl-option'));
        items.forEach((it, i) => {
          it.style.background = i === index ? 'rgba(74,144,226,0.15)' : 'transparent';
        });
        highlightedIndex = index;
      };

      const filterAndShow = (q) => {
        const allowed = Array.isArray(this.lastAllowedFlightLevels) ? this.lastAllowedFlightLevels : [];
        const lowered = String(q || '').toLowerCase();
        const items = Array.from(flightLevelDropdown.querySelectorAll('.fp-fl-option'));
        let any = false;
        items.forEach(it => {
          const v = String(it.dataset.value || '');
          const label = (it.textContent || '').toLowerCase();
          const show = lowered === '' || v.startsWith(lowered) || label.includes(lowered) || v.includes(lowered);
          it.style.display = show ? 'block' : 'none';
          if (show) any = true;
        });
        flightLevelDropdown.style.display = any ? 'block' : 'none';
        updateHighlight(-1);
      };

      flightLevelInput.addEventListener('input', (e) => {
        const departing = document.getElementById('fp-departing')?.value;
        const arriving = document.getElementById('fp-arriving')?.value;
        // Only validate when we have both airports to compute heading
        if (departing && arriving) {
          const flightInfo = this.calculateHeadingAndDirection(departing, arriving);
          if (flightInfo) {
            const flVal = flightLevelInput.value;
            if (flVal) {
              const ok = this.isFlightLevelValidForHeading(flightInfo.heading, flVal);
              if (!ok) this.updateStatus('Selected flight level does not follow NEODD/SWEVEN for this route', 'warning');
              else this.updateStatus('Flight level OK for NEODD/SWEVEN', 'success');
            }
            // Update placeholder to show ODD/EVEN based on heading
            const headingDegrees = flightInfo.heading % 360;
            const isEvenHeading = headingDegrees >= 0 && headingDegrees < 180;
            const oddEvenHint = isEvenHeading ? 'ODD' : 'EVEN';
            flightLevelInput.placeholder = `${oddEvenHint} (e.g. 200)`;
            // If we don't yet have allowed list, populate from heading
            if (!Array.isArray(this.lastAllowedFlightLevels) || this.lastAllowedFlightLevels.length === 0) {
              try { this.populateFlightLevelDatalist(flightInfo.heading); } catch (_) { }
            }
          }
        } else {
          flightLevelInput.placeholder = 'e.g. 200';
        }

        try {
          const q = String(e.target.value || '').trim();
          filterAndShow(q);
        } catch (err) { console.warn('FL combobox filter failed', err); }
      });

      flightLevelInput.addEventListener('keydown', (e) => {
        const visible = Array.from(flightLevelDropdown.querySelectorAll('.fp-fl-option')).filter(it => it.style.display !== 'none');
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (visible.length === 0) return;
          const next = (highlightedIndex + 1) % visible.length;
          const globalIndex = Array.from(flightLevelDropdown.querySelectorAll('.fp-fl-option')).indexOf(visible[next]);
          updateHighlight(globalIndex);
          visible[next].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (visible.length === 0) return;
          const prevIdx = highlightedIndex === -1 ? visible.length - 1 : (Array.from(flightLevelDropdown.querySelectorAll('.fp-fl-option')).indexOf(visible[0]) <= highlightedIndex ? highlightedIndex - 1 : highlightedIndex - 1);
          // fallback simpler approach
          const cur = highlightedIndex;
          const curVisibleIndex = visible.indexOf(Array.from(flightLevelDropdown.querySelectorAll('.fp-fl-option'))[cur]);
          const next = curVisibleIndex > 0 ? curVisibleIndex - 1 : visible.length - 1;
          const globalIndex = Array.from(flightLevelDropdown.querySelectorAll('.fp-fl-option')).indexOf(visible[next]);
          updateHighlight(globalIndex);
          visible[next].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
          if (highlightedIndex >= 0) {
            const item = Array.from(flightLevelDropdown.querySelectorAll('.fp-fl-option'))[highlightedIndex];
            if (item) {
              e.preventDefault();
              flightLevelInput.value = item.dataset.value || item.textContent || '';
              flightLevelDropdown.style.display = 'none';
            }
          }
        } else if (e.key === 'Escape') {
          flightLevelDropdown.style.display = 'none';
        }
      });

      flightLevelInput.addEventListener('focus', () => {
        // show dropdown if there are visible items
        const anyVisible = Array.from(flightLevelDropdown.querySelectorAll('.fp-fl-option')).some(it => it.style.display !== 'none');
        if (anyVisible) flightLevelDropdown.style.display = 'block';
      });

      flightLevelInput.addEventListener('blur', () => {
        // hide shortly after to allow click handlers on items
        setTimeout(() => { flightLevelDropdown.style.display = 'none'; updateHighlight(-1); }, 150);
      });
      // Also ensure flight level is displayed as 3 digits on blur (e.g. 020)
      flightLevelInput.addEventListener('blur', (e) => {
        let v = String(e.target.value || '').toUpperCase().replace(/^FL/, '').trim();
        if (v === '') return;
        const n = parseInt(v, 10);
        if (Number.isFinite(n)) v = String(n).padStart(3, '0');
        else v = v.padStart(3, '0');
        e.target.value = v;
      });
    }

    exportButton.addEventListener('click', () => {
      this.exportFlightPlan();
    });

    if (autofillButton) {
      autofillButton.addEventListener('click', (e) => {
        e.preventDefault();
        // Determine target username/callsign: prefer selected player, then stored selectedUsername, then prompt
        const ingamenameVal = document.getElementById('fp-ingamename')?.value;
        let target = ingamenameVal && ingamenameVal.trim() ? ingamenameVal.trim() : (localStorage.getItem('selectedUsername') || '');
        if (!target) {
          // Avoid browser prompt. Ask user to select an in-game name or enter it into the Callsign/In-Game field.
          this.updateStatus('Select an In-Game name or enter a Discord/name in the In-Game Callsign field to autofill.', 'info');
          const ingameField = document.getElementById('fp-ingamename') || document.getElementById('fp-ingamecallsign');
          if (ingameField) ingameField.focus();
          return;
        }

        // Search lastAircraftData for matching playerName, discord, or callsign
        let found = null;
        if (window.lastAircraftData) {
          for (const [callsign, aircraft] of Object.entries(window.lastAircraftData)) {
            const pname = (aircraft.playerName || '').toString().toLowerCase();
            const discord = (aircraft.discord || '').toString().toLowerCase();
            if (pname === target.toLowerCase() || discord === target.toLowerCase() || callsign.toLowerCase() === target.toLowerCase()) {
              found = { callsign, playerName: aircraft.playerName || target };
              break;
            }
          }
        }

        // Fallback: search users list DOM for matching username/callsign (works when not in-game)
        if (!found) {
          const targetLower = target.toLowerCase();
          const userItems = Array.from(document.querySelectorAll('.user-item'));
          for (const item of userItems) {
            const uname = (item.dataset.username || '').toString().toLowerCase();
            const ucallsign = (item.dataset.callsign || '').toString().toLowerCase();
            const text = (item.textContent || '').toString().toLowerCase();
            if (uname === targetLower || ucallsign === targetLower || text.includes(targetLower)) {
              found = { callsign: item.dataset.callsign || ucallsign, playerName: item.dataset.username || target };
              break;
            }
          }
        }

        if (found) {
          try {
            this.populateFromSelectedUser(found.callsign, found.playerName || target);
            this.updateStatus('Autofill: populated from ' + found.callsign, 'success');
          } catch (err) {
            console.error('Autofill error', err);
            this.updateStatus('Autofill failed', 'error');
          }
        } else {
          this.updateStatus('No matching aircraft found for ' + target, 'error');
        }
      });
    }

    clearButton.addEventListener('click', () => {
      this.clearForm();
    });

    // Handle quick-copy button
    const setupQuickCopyButton = () => {
      const quickCopyButton = document.getElementById('fp-quick-copy');
      if (quickCopyButton) {
        quickCopyButton.addEventListener('click', () => {
          const exportText = document.getElementById('fp-export-text');
          if (exportText && exportText.textContent) {
            navigator.clipboard.writeText(exportText.textContent).then(() => {
              quickCopyButton.textContent = 'Copied!';
              quickCopyButton.style.background = '#50c878';
              setTimeout(() => {
                quickCopyButton.textContent = 'Quick Copy';
                quickCopyButton.style.background = '#4a90e2';
              }, 1500);
            }).catch(() => {
              this.updateStatus('Failed to copy to clipboard', 'error');
            });
          }
        });
      }
    };

    // Setup quick copy button initially and after each export
    setupQuickCopyButton();
    this.setupQuickCopyButton = setupQuickCopyButton;

    // Wire route textarea to update chart annotations
    const fpRouteEl = document.getElementById('fp-route');
    if (fpRouteEl) {
      fpRouteEl.addEventListener('input', (e) => {
        if (this.routeAnnotationTimer) clearTimeout(this.routeAnnotationTimer);
        this.routeAnnotationTimer = setTimeout(() => { try { this.updateRouteAnnotations(); } catch (_) { } }, 250);
      });
      fpRouteEl.addEventListener('blur', () => { try { this.updateRouteAnnotations(); } catch (_) { } });
    }

    // No auto-save functionality - only save when export is clicked
  }

  exportFlightPlan() {
    const formData = this.getFormData();
    const exportText = document.getElementById('fp-export-text');

    // Validate required fields (route is now optional)
    const required = ['ingamecallsign', 'callsign', 'aircraft', 'flightrules', 'departing', 'arriving', 'flightlevel', 'ingamename'];
    const missing = required.filter(field => !formData[field]);

    if (missing.length > 0) {
      const fieldLabels = {
        ingamecallsign: 'In-Game Callsign',
        callsign: 'Callsign',
        aircraft: 'Aircraft',
        flightrules: 'Flight Rules',
        departing: 'Departure',
        arriving: 'Arrival',
        flightlevel: 'Flight Level',
        ingamename: 'In-Game Name'
      };
      const missingLabels = missing.map(f => fieldLabels[f] || f).join(', ');
      const errorMsg = `❌ Not complete. Missing: ${missingLabels}`;
      this.updateStatus(errorMsg, 'error');
      if (exportText) { exportText.textContent = errorMsg; exportText.style.color = '#e24a4a'; }
      return;
    }

    // Validate NEODD/SWEVEN for IFR before exporting
    if (formData.flightrules === 'IFR') {
      const departing = formData.departing;
      const arriving = formData.arriving;
      if (departing && arriving) {
        const flightInfo = this.calculateHeadingAndDirection(departing, arriving);
        if (flightInfo) {
          if (!this.isFlightLevelValidForHeading(flightInfo.heading, formData.flightlevel)) {
            const errorMsg = '❌ FL does not comply with NEODD/SWEVEN for this route';
            this.updateStatus(errorMsg, 'error');
            if (exportText) { exportText.textContent = errorMsg; exportText.style.color = '#e24a4a'; }
            return;
          }
        }
      }
    }

    // Default route to "GPS DCT" if blank
    const route = formData.route && formData.route.trim() ? formData.route.trim() : 'GPS DCT';

    // Convert ICAO codes to airport names for departing/arriving using AIRPORT_TO_CMD
    const getDepartingName = (icao) => {
      if (!icao) return '';
      const code = String(icao).trim().toUpperCase();
      const cmdMap = (typeof window !== 'undefined' && window.AIRPORT_TO_CMD) || (typeof AIRPORT_TO_CMD !== 'undefined' ? AIRPORT_TO_CMD : {});
      if (cmdMap && cmdMap[code]) return cmdMap[code];
      const airport = (window.airportList || []).find(a => a.name === icao);
      if (airport && airport.airport) {
        return airport.airport
          .replace(/\s+(International|Airport|Airfield|Air Base|Seabase|Coast Guard|Roadbase).*$/i, '')
          .trim();
      }
      return icao;
    };

    const departingName = getDepartingName(formData.departing);
    const arrivingName = getDepartingName(formData.arriving);

    const command = `/createflightplan ingamecallsign:${formData.ingamecallsign} callsign:${formData.callsign} aircraft:${formData.aircraft} flightrules:${formData.flightrules} departing:${departingName} arriving:${arrivingName} flightlevel:${formData.flightlevel} ingamename:${formData.ingamename} route:${route}`;

    // Display export command
    const exportOutput = document.getElementById('fp-export-output');
    exportText.textContent = command;
    exportText.style.color = '#f3f6fa'; // Reset color on success
    exportOutput.style.display = 'block';
    // Reveal quick copy button once an export has been generated
    try {
      const quickCopy = document.getElementById('fp-quick-copy');
      if (quickCopy) quickCopy.style.display = 'inline-block';
    } catch (e) { }

    // Setup quick copy button for this export
    if (this.setupQuickCopyButton) {
      this.setupQuickCopyButton();
    }

    // Copy to clipboard automatically
    navigator.clipboard.writeText(command).then(() => {
      this.updateStatus('Flight plan command copied to clipboard!', 'success');
    }).catch(() => {
      this.updateStatus('Flight plan command generated (copy manually)', 'info');
    });

    // ONLY save to local storage when export is clicked
    this.saveToLocalStorage();

    // Load route into VNAS and draw on map
    this.loadRouteToVNASAndMap(formData);

    // After successful export, lock the flightplan and follow the selected aircraft
    try {
      this.isLocked = true;
      const unlockButton = document.getElementById('fp-unlock');
      if (unlockButton) {
        unlockButton.innerHTML = '🔒 Locked';
        unlockButton.style.background = '#666';
      }
      const departingSelect = document.getElementById('fp-departing');
      if (departingSelect) departingSelect.disabled = true;
      if (formData.ingamecallsign) {
        try { startFollowingAircraft(formData.ingamecallsign); } catch (e) { }
      }
    } catch (e) { }
  }

  loadRouteToVNASAndMap(formData) {
    if (!formData || !formData.route || !formData.route.trim()) {
      console.log('No route to load into VNAS');
      this.updateStatus('No route to load', 'warning');
      return;
    }

    try {
      // Build a full route string and populate the VNAS FLPN box, then trigger the existing VNAS loader
      const routeString = `${formData.departing || ''} ${formData.route} ${formData.arriving || ''}`.trim();
      const flpnRouteTextarea = document.getElementById('flpn-route');
      if (flpnRouteTextarea) flpnRouteTextarea.value = routeString;

      // If there is an actual loader button, click it so the VNAS code path runs (parsing, drawing, profile)
      const loaderBtn = document.getElementById('load-flpn');
      if (loaderBtn) {
        // Optionally set max altitude before loading
        if (formData.flightlevel) {
          const maxAltInput = document.getElementById('max-altitude-input');
          if (maxAltInput) {
            const altitude = parseInt(String(formData.flightlevel).replace('FL', '')) * 100;
            if (Number.isFinite(altitude)) {
              maxAltInput.value = altitude;
              if (window.vnasManager) window.vnasManager.maxAltitude = altitude;
            }
          }
        }
        loaderBtn.click();
        this.updateStatus('Route loaded to VNAS and drawn on map', 'success');
        return;
      }

      // Fallback: parse route and proceed if no loader button
      const parsedRoute = window.parseFLPN ? window.parseFLPN(routeString) : [];
      if (parsedRoute.length === 0) {
        console.warn('No valid waypoints found in route');
        this.updateStatus('No valid waypoints in route', 'error');
        return;
      }

      // Resolve VNAS manager instance (may be exposed on window or local var)
      const vnasInstance = (window && window.vnasManager) ? window.vnasManager : (typeof vnasManager !== 'undefined' ? vnasManager : null);
      if (!vnasInstance) {
        console.warn('VNAS Manager not available');
        this.updateStatus('VNAS Manager not available', 'error');
        return;
      }

      // Reset manual waypoints and previous polyline before loading
      try { vnasInstance.manualWaypoints = []; } catch (e) { vnasInstance.manualWaypoints = vnasInstance.manualWaypoints || []; }
      if (vnasInstance.routePolyline && map.hasLayer(vnasInstance.routePolyline)) {
        try { map.removeLayer(vnasInstance.routePolyline); } catch (e) { }
        vnasInstance.routePolyline = null;
      }

      let cumulativeDistance = 0;
      const polylinePath = [];

      for (let i = 0; i < parsedRoute.length; i++) {
        const wp = parsedRoute[i];
        const prevWp = i === 0 ? parsedRoute[0] : parsedRoute[i - 1];

        // Calculate distance
        const dx = (wp.px || 0) - (prevWp.px || 0);
        const dy = (wp.py || 0) - (prevWp.py || 0);
        const distancePixels = Math.sqrt(dx * dx + dy * dy);
        const distanceNM = distancePixels / 100;

        if (i > 0) cumulativeDistance += distanceNM;

        // Get altitude from waypoint or use flight level
        let altitude = 0;
        if (wp.altitude) {
          if (wp.altitude.exact !== undefined) altitude = wp.altitude.exact;
          else if (wp.altitude.max !== undefined) altitude = wp.altitude.max;
          else if (wp.altitude.min !== undefined) altitude = wp.altitude.min;
        }
        if (altitude === 0 && formData.flightlevel) {
          altitude = parseInt(String(formData.flightlevel).replace('FL', '')) * 100;
        }

        // Add to VNAS
        vnasInstance.manualWaypoints.push({
          distance: cumulativeDistance,
          altitude: altitude,
          // Include chartName when available so UI/profile can display it
          name: wp.name + (wp.chartName ? ' — ' + wp.chartName : ''),
          chartName: wp.chartName || null
        });

        // Add to polyline path (skip runway waypoints)
        try {
          if (wp.name && !wp.name.startsWith('RWY') && typeof wp.px === 'number' && typeof wp.py === 'number') {
            const latLng = waypointPositionToLatLng(wp.px, wp.py);
            polylinePath.push(latLng);
          }
        } catch (e) {
          // ignore malformed waypoint coords
        }
      }

      // Draw route polyline on map
      if (polylinePath.length > 1) {
        vnasInstance.routePolyline = L.polyline(polylinePath, {
          color: '#4a90e2',
          weight: 3,
          opacity: 0.8,
          smoothFactor: 1
        }).addTo(map);
        console.log(`Drew route polyline with ${polylinePath.length} points`);
      }

      // Update VNAS display
      if (cumulativeDistance > (vnasInstance.maxDistance || 0)) {
        vnasInstance.maxDistance = Math.ceil(cumulativeDistance * 1.1);
        const maxDistanceInput = document.getElementById('max-distance');
        if (maxDistanceInput) maxDistanceInput.value = vnasInstance.maxDistance;
      }

      if (typeof vnasInstance.drawProfile === 'function') vnasInstance.drawProfile();
      console.log(`Loaded ${parsedRoute.length} waypoints to VNAS and map`);
      this.updateStatus(`Route loaded: ${parsedRoute.length} waypoints`, 'success');

      if (notifier) notifier.show(`Route loaded to VNAS (${parsedRoute.length} waypoints)`, 'success');
    } catch (error) {
      console.error('Error loading route to VNAS:', error);
      this.updateStatus(`Error loading route: ${error.message}`, 'error');
    }
  }

  clearForm(keepLocked = true) {
    const inputs = this.flightplanContent.querySelectorAll('input, textarea, select');
    inputs.forEach(input => {
      if (input.tagName === 'SELECT') {
        input.selectedIndex = 0;
      } else {
        input.value = '';
      }
    });

    // Reset user selection flag so future auto-sync can occur if needed
    this.userSelectedAircraft = false;
    this.autoDetectedDeparture = false;
    this.settingDepartureProgrammatically = false;
    this.autoDetectedDeparture = false;
    this.settingDepartureProgrammatically = false;

    // Reset flight rules buttons
    const flightRulesIfrBtn = document.getElementById('fp-flightrules-ifr');
    const flightRulesVfrBtn = document.getElementById('fp-flightrules-vfr');
    if (flightRulesIfrBtn && flightRulesVfrBtn) {
      flightRulesIfrBtn.style.background = '#444';
      flightRulesIfrBtn.style.borderColor = '#666';
      flightRulesVfrBtn.style.background = '#444';
      flightRulesVfrBtn.style.borderColor = '#666';
    }

    // Reset lock state: allow caller to choose locked vs unlocked
    this.isLocked = Boolean(keepLocked);
    const unlockButton = document.getElementById('fp-unlock');
    if (unlockButton) {
      if (this.isLocked) {
        unlockButton.innerHTML = '🔒 Locked';
        unlockButton.style.background = '#666';
      } else {
        unlockButton.innerHTML = '🔓 Unlocked';
        unlockButton.style.background = '#4a90e2';
      }
    }
    // Ensure departing select is disabled when cleared
    const departingSelect = document.getElementById('fp-departing');
    if (departingSelect) departingSelect.disabled = true;

    // Keep export output visible per user preference
    try { const exportOutput = document.getElementById('fp-export-output'); if (exportOutput) exportOutput.style.display = 'block'; } catch (e) { }

    this.updateStatus('Form cleared', 'info');
    // stop following when flightplan form is cleared
    try { stopFollowingAircraft(); } catch (e) { }
  }

  getFormData() {
    const rawFL = String(document.getElementById('fp-flightlevel').value || '').trim();
    // Ensure flight level is three digits in the form (e.g. 020) and exported as FL020
    let flDigits = rawFL.toUpperCase().replace(/^FL/, '').trim();
    if (flDigits === '') flDigits = '';
    else {
      // If number, pad to 3 digits
      const num = parseInt(flDigits, 10);
      if (Number.isFinite(num)) flDigits = String(num).padStart(3, '0');
      else flDigits = flDigits.padStart(3, '0');
    }

    return {
      ingamecallsign: document.getElementById('fp-ingamecallsign').value,
      callsign: document.getElementById('fp-callsign').value,
      aircraft: document.getElementById('fp-aircraft').value,
      flightrules: document.getElementById('fp-flightrules').value,
      departing: document.getElementById('fp-departing').value,
      arriving: document.getElementById('fp-arriving').value,
      // Export flightlevel as just the number (no FL prefix)
      flightlevel: flDigits || '',
      ingamename: document.getElementById('fp-ingamename').value,
      route: document.getElementById('fp-route').value
    };
  }

  updateStatus(message, type = 'info') {
    const statusDiv = document.getElementById('fp-status');
    if (!statusDiv) return; // Guard against null element
    const colors = {
      success: '#50c878',
      error: '#e24a4a',
      warning: '#ffa500',
      info: '#4a90e2'
    };

    statusDiv.textContent = message;
    statusDiv.style.color = colors[type] || colors.info;

    setTimeout(() => {
      statusDiv.textContent = 'Ready to create flight plan...';
      statusDiv.style.color = '#aaa';
    }, 3000);
  }

  setupEventListeners() {
    this.flightplanTab.addEventListener("click", () => this.updateFlightPlanVisibility(true));

    if (this.closeButton) {
      this.closeButton.addEventListener("click", () => this.hideFlightPlan());
    }

    if (this.popoutButton) {
      this.popoutButton.addEventListener("click", () => this.openFlightPlanInNewWindow());
    }

    // Bring window to front when clicked
    this.flightplanWindow.addEventListener("mousedown", () => {
      bringWindowToFront(this.flightplanWindow);
    });

    this.setupDragAndResize();
  }

  setupDragAndResize() {
    // Dragging functionality
    this.flightplanHeader.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.initialDragX = e.clientX - this.flightplanWindow.offsetLeft;
      this.initialDragY = e.clientY - this.flightplanWindow.offsetTop;
    });

    document.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        let newLeft = e.clientX - this.initialDragX;
        let newTop = e.clientY - this.initialDragY;

        const sidebarWidth = 150;
        newLeft = Math.max(sidebarWidth, Math.min(newLeft, window.innerWidth - this.flightplanWindow.offsetWidth));
        newTop = Math.max(0, Math.min(newTop, window.innerHeight - this.flightplanWindow.offsetHeight));

        this.flightplanWindow.style.left = `${newLeft}px`;
        this.flightplanWindow.style.top = `${newTop}px`;
      }
    });

    document.addEventListener('mouseup', () => {
      if (this.isDragging) {
        saveWindowState('flightplan', this.flightplanWindow);
        try { ensureMapInvalidate(); } catch (e) { }
      }
      this.isDragging = false;
    });

    // Resizing functionality with proper handle-based logic
    this.resizeHandles.forEach(handle => {
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.isResizing = true;
        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = parseInt(document.defaultView.getComputedStyle(this.flightplanWindow).width, 10);
        const startHeight = parseInt(document.defaultView.getComputedStyle(this.flightplanWindow).height, 10);
        const rect = this.flightplanWindow.getBoundingClientRect();
        const startLeft = rect.left;
        const startTop = rect.top;
        const minWidth = 400;
        const minHeight = 500;

        const doResize = (e) => {
          if (!this.isResizing) return;
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;

          if (handle.classList.contains('right')) {
            this.flightplanWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
          } else if (handle.classList.contains('left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.flightplanWindow.style.left = `${potentialLeft}px`;
            this.flightplanWindow.style.width = `${newWidth}px`;
          } else if (handle.classList.contains('bottom')) {
            this.flightplanWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top')) {
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.flightplanWindow.style.height = `${newHeight}px`;
            this.flightplanWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('bottom-right')) {
            this.flightplanWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            this.flightplanWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('bottom-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.flightplanWindow.style.left = `${potentialLeft}px`;
            this.flightplanWindow.style.width = `${newWidth}px`;
            this.flightplanWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top-right')) {
            this.flightplanWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.flightplanWindow.style.height = `${newHeight}px`;
            this.flightplanWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('top-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.flightplanWindow.style.left = `${potentialLeft}px`;
            this.flightplanWindow.style.width = `${newWidth}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.flightplanWindow.style.height = `${newHeight}px`;
            this.flightplanWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          }
        };

        const stopResize = () => {
          this.isResizing = false;
          saveWindowState('flightplan', this.flightplanWindow);
          try { ensureMapInvalidate(); } catch (e) { }
        };

        document.addEventListener('mousemove', doResize);
        const onMouseUp = () => {
          document.removeEventListener('mousemove', doResize);
          document.removeEventListener('mouseup', onMouseUp);
          stopResize();
        };
        document.addEventListener('mouseup', onMouseUp);
      });
    });
  }

  openFlightPlanInNewWindow() {
    const flightPlanData = JSON.stringify(this.getFormData());
    const newWin = window.open('/24Pilot/flightplan', 'FlightPlanWindow', 'width=600,height=700');

    if (newWin) {
      newWin.addEventListener('load', () => {
        newWin.localStorage.setItem("flightPlanData", flightPlanData);
      });
      this.hideFlightPlan();
    }
  }

  loadStateFromStorage() {
    // Always clear flight plan data on page load for fresh inputs
    try { localStorage.removeItem("flightPlanData"); } catch (e) { }
    const isVisible = localStorage.getItem("flightPlanVisible") === "true";

    if (isVisible) {
      this.updateFlightPlanVisibility(true);
    }
  }

  populateForm(data) {
    if (data.ingamecallsign) document.getElementById('fp-ingamecallsign').value = data.ingamecallsign;
    if (data.callsign) document.getElementById('fp-callsign').value = data.callsign;
    if (data.aircraft) document.getElementById('fp-aircraft').value = data.aircraft;
    if (data.flightrules) document.getElementById('fp-flightrules').value = data.flightrules;
    if (data.departing) document.getElementById('fp-departing').value = data.departing;
    if (data.arriving) document.getElementById('fp-arriving').value = data.arriving;
    if (data.flightlevel) {
      // Ensure input shows numeric 3-digit value (without FL prefix)
      let v = String(data.flightlevel || '').toUpperCase().replace(/^FL/, '').trim();
      const n = parseInt(v, 10);
      if (Number.isFinite(n)) v = String(n).padStart(3, '0');
      else v = v.padStart(3, '0');
      document.getElementById('fp-flightlevel').value = v;
    }
    if (data.ingamename) document.getElementById('fp-ingamename').value = data.ingamename;
    if (data.route) document.getElementById('fp-route').value = data.route;
    // Update route annotations (chart grouping)
    try { setTimeout(() => { if (this.updateRouteAnnotations) this.updateRouteAnnotations(); }, 20); } catch (e) { }
  }

  updateRouteAnnotations() {
    // Route annotations disabled per user request.
    return;
  }

  saveToLocalStorage() {
    const data = this.getFormData();
    localStorage.setItem("flightPlanData", JSON.stringify(data));
  }

  updateFlightPlanVisibility(forceVisible = false) {
    let shouldBeVisible = forceVisible || this.flightplanWindow.classList.contains("hidden");

    localStorage.setItem("flightPlanVisible", shouldBeVisible.toString());

    this.flightplanWindow.classList.toggle("hidden", !shouldBeVisible);
    this.flightplanTab.classList.toggle("tab-active", shouldBeVisible);
  }

  hideFlightPlan() {
    this.flightplanWindow.classList.add("hidden");
    this.flightplanTab.classList.remove("tab-active");
    localStorage.setItem("flightPlanVisible", "false");
  }

  // Method to refresh aircraft data when new data comes in
  updateAircraftData(force = false) {
    if (!this.flightplanContent || this.flightplanWindow.classList.contains("hidden")) return;

    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (!force && this.lastAircraftDropdownUpdate && (now - this.lastAircraftDropdownUpdate) < 1000) {
      return; // throttle heavy DOM work to once per second
    }
    this.lastAircraftDropdownUpdate = now;

    this.populateAircraftDropdowns();
    if (!this.airportDropdownBuilt) {
      this.populateAirportDropdowns();
    }
  }
}

/**
 * Manages all functionality for a floating ILS/LOC window.
 */
/**
 * Minimal Nav window manager — copied structure from FlightPlanManager
 * but intentionally leaves the content empty. Does not add tabs.
 */
class NavManager {
  constructor(notifier) {
    this.notifier = notifier;
    this.navWindow = document.getElementById('nav-window');
    this.navTab = document.getElementById('nav-tab');
    this.closeButton = document.getElementById('close-nav');
    this.popoutButton = document.getElementById('popout-nav');
    this.navHeader = document.getElementById('nav-header');
    this.navContent = document.getElementById('nav-content');
    this.resizeHandles = document.querySelectorAll('#nav-window .resize-handle');

    this.isDragging = false;
    this.isResizing = false;
    this.initialDragX = 0;
    this.initialDragY = 0;

    this.init();
  }

  init() {
    if (!this.navWindow) {
      console.info('NavManager initialization skipped: no nav-window in DOM');
      return;
    }

    this.setupEventListeners();
    this.loadStateFromStorage();
    this.initializeDimensions();
    this.createNavInterface();
  }

  initializeDimensions() {
    const defaultState = { left: 220, top: 120, width: 500, height: 400 };
    const windowState = loadWindowState('nav', this.navWindow, defaultState);
    applyWindowState(this.navWindow, windowState);
  }

  createNavInterface() {
    if (!this.navContent) return;
    this.navContent.style.margin = '0';
    this.navContent.style.padding = '0';
    this.navContent.style.width = '100%';
    this.navContent.style.height = '100%';
    // Two simple tabs: Chart Viewer and Route Viewer
    this.navContent.innerHTML = `
      <div style="display:flex;flex-direction:column;height:100%;background:#0a0a0a;color:#ddd;font-family:Arial,Helvetica,sans-serif;">
        <div style="display:flex;gap:8px;padding:8px;border-bottom:1px solid #222;background:#0f0f0f;">
          <button id="nav-tab-chart" style="flex:1;padding:8px;border:0;background:#111;color:#ddd;cursor:pointer;">Chart Viewer</button>
          <button id="nav-tab-route" style="flex:1;padding:8px;border:0;background:transparent;color:#888;cursor:pointer;">Route Viewer</button>
        </div>
        <div id="nav-tool-contents" style="flex:1;overflow:auto;padding:10px;">
          <div id="nav-chart-panel">Chart Viewer content placeholder</div>
          <div id="nav-route-panel" style="display:none;">Route Viewer content placeholder</div>
        </div>
      </div>`;

    // Attach simple tab switching
    try {
      const chartBtn = document.getElementById('nav-tab-chart');
      const routeBtn = document.getElementById('nav-tab-route');
      const chartPanel = document.getElementById('nav-chart-panel');
      const routePanel = document.getElementById('nav-route-panel');
      if (chartBtn && routeBtn && chartPanel && routePanel) {
        chartBtn.addEventListener('click', () => {
          chartBtn.style.background = '#111'; chartBtn.style.color = '#fff';
          routeBtn.style.background = 'transparent'; routeBtn.style.color = '#888';
          chartPanel.style.display = '';
          routePanel.style.display = 'none';
        });
        routeBtn.addEventListener('click', () => {
          routeBtn.style.background = '#111'; routeBtn.style.color = '#fff';
          chartBtn.style.background = 'transparent'; chartBtn.style.color = '#888';
          routePanel.style.display = '';
          chartPanel.style.display = 'none';
        });
      }
    } catch (e) { /* ignore */ }
  }

  setupEventListeners() {
    if (this.closeButton) {
      this.closeButton.addEventListener('click', () => this.hideNav());
    }
    if (this.popoutButton) {
      this.popoutButton.addEventListener('click', () => this.openNavInNewWindow());
    }
    if (this.navTab) {
      this.navTab.addEventListener('click', () => {
        if (!this.navWindow) return this.updateNavVisibility(true);
        const wasHidden = this.navWindow.classList.contains('hidden');
        this.updateNavVisibility(wasHidden);
      });
    }
    if (this.navWindow) {
      this.navWindow.addEventListener('mousedown', () => bringWindowToFront(this.navWindow));
    }
    this.setupDragAndResize();
  }

  setupDragAndResize() {
    if (!this.navHeader) return;
    this.navHeader.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.initialDragX = e.clientX - this.navWindow.offsetLeft;
      this.initialDragY = e.clientY - this.navWindow.offsetTop;
    });

    document.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        let newLeft = e.clientX - this.initialDragX;
        let newTop = e.clientY - this.initialDragY;
        const sidebarWidth = 150;
        newLeft = Math.max(sidebarWidth, Math.min(newLeft, window.innerWidth - this.navWindow.offsetWidth));
        newTop = Math.max(0, Math.min(newTop, window.innerHeight - this.navWindow.offsetHeight));
        this.navWindow.style.left = `${newLeft}px`;
        this.navWindow.style.top = `${newTop}px`;
      }
    });

    document.addEventListener('mouseup', () => {
      if (this.isDragging) { saveWindowState('nav', this.navWindow); try { ensureMapInvalidate(); } catch (e) { } }
      this.isDragging = false;
    });

    this.resizeHandles.forEach(handle => {
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.isResizing = true;
        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = parseInt(document.defaultView.getComputedStyle(this.navWindow).width, 10);
        const startHeight = parseInt(document.defaultView.getComputedStyle(this.navWindow).height, 10);

        const rect = this.navWindow.getBoundingClientRect();
        const startLeft = rect.left;
        const startTop = rect.top;
        const minWidth = 300;
        const minHeight = 200;
        const sidebarWidth = 150;

        const doResize = (ev) => {
          if (!this.isResizing) return;
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;

          if (handle.classList.contains('right')) {
            this.navWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
          } else if (handle.classList.contains('left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.navWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.navWindow.style.width = `${newWidth}px`;
          } else if (handle.classList.contains('bottom')) {
            this.navWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top')) {
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.navWindow.style.height = `${newHeight}px`;
            this.navWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('bottom-right')) {
            this.navWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            this.navWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('bottom-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.navWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.navWindow.style.width = `${newWidth}px`;
            this.navWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top-right')) {
            this.navWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.navWindow.style.height = `${newHeight}px`;
            this.navWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('top-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.navWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.navWindow.style.width = `${newWidth}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.navWindow.style.height = `${newHeight}px`;
            this.navWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          }
        };

        const stopResize = () => {
          this.isResizing = false;
          saveWindowState('nav', this.navWindow);
          try { ensureMapInvalidate(); } catch (e) { }
        };

        document.addEventListener('mousemove', doResize);
        document.addEventListener('mouseup', stopResize, { once: true });
      });
    });
  }

  openNavInNewWindow() {
    const newWin = window.open('/24Pilot/nav', 'NavWindow', 'width=600,height=400');
    if (newWin) {
      newWin.addEventListener('load', () => {
        // intentionally not passing data
      });
      this.hideNav();
    }
  }

  loadStateFromStorage() {
    const isVisible = localStorage.getItem('navVisible') === 'true';
    if (isVisible) this.updateNavVisibility(true);
  }

  updateNavVisibility(isVisible) {
    const shouldBeVisible = Boolean(isVisible);
    if (shouldBeVisible) {
      this.navWindow.classList.remove('hidden');
      bringWindowToFront(this.navWindow);
      if (this.navTab) this.navTab.classList.add('tab-active');
      localStorage.setItem('navVisible', 'true');
    } else {
      this.navWindow.classList.add('hidden');
      if (this.navTab) this.navTab.classList.remove('tab-active');
      localStorage.setItem('navVisible', 'false');
    }
  }

  hideNav() {
    if (this.navWindow) this.navWindow.classList.add('hidden');
    if (this.navTab) this.navTab.classList.remove('tab-active');
    localStorage.setItem('navVisible', 'false');
    try { ensureMapInvalidate(); } catch (e) { }
  }
}

class ILSVisualizationSystem {
  constructor() {
    this.STUDS_PER_NM = 3307.14286;
    this.STUDS_PER_FT = 1.8372;
    this.LOCALIZER_DOTS_PER_DEGREE = 1 / 2.5;
    this.GLIDESLOPE_DOTS_PER_DEGREE = 1 / 0.7;
    this.MAX_DOTS = 2.5;
    this.locMinDist = -2;
    this.locMaxDist = 8;
    this.gsMinDist = 0;
    this.gsMaxDist = 8;
    this.aircraft = null;
    this.runway = null;
  }

  calculateDeviations(aircraft, runway) {
    const acX_nm = aircraft.position.x / this.STUDS_PER_NM;
    const acY_nm = aircraft.position.y / this.STUDS_PER_NM;
    const rwX_nm = runway.position.x / this.STUDS_PER_NM;
    const rwY_nm = runway.position.y / this.STUDS_PER_NM;
    const acAlt_ft = aircraft.altitude / this.STUDS_PER_FT;
    const rwElev_ft = runway.elevation / this.STUDS_PER_FT;
    const runwayHeadingRad = (runway.heading * Math.PI) / 180;
    const dx = acX_nm - rwX_nm;
    const dy = acY_nm - rwY_nm;
    const alongTrack = dx * Math.cos(runwayHeadingRad) + dy * Math.sin(runwayHeadingRad);
    const crossTrack = -dx * Math.sin(runwayHeadingRad) + dy * Math.cos(runwayHeadingRad);
    const distance = Math.sqrt(dx * dx + dy * dy);
    const localizerAngleDeg = Math.atan2(crossTrack, Math.max(alongTrack, 0.01)) * (180 / Math.PI);
    let localizerDots = localizerAngleDeg * this.LOCALIZER_DOTS_PER_DEGREE;
    localizerDots = Math.max(-this.MAX_DOTS, Math.min(this.MAX_DOTS, localizerDots));
    const glideslopeAngle = runway.glideslopeAngle || 3.0;
    const glideslopeAngleRad = (glideslopeAngle * Math.PI) / 180;
    const idealAltitude_ft = rwElev_ft + alongTrack * 6076.12 * Math.tan(glideslopeAngleRad);
    const altitudeError_ft = acAlt_ft - idealAltitude_ft;
    const glideslopeAngleDeg = Math.atan2(altitudeError_ft, Math.max(alongTrack * 6076.12, 100)) * (180 / Math.PI);
    let glideslopeDots = glideslopeAngleDeg * this.GLIDESLOPE_DOTS_PER_DEGREE;
    glideslopeDots = Math.max(-this.MAX_DOTS, Math.min(this.MAX_DOTS, glideslopeDots));
    return { localizerDots, glideslopeDots, distance, alongTrack, crossTrack, altitudeError: altitudeError_ft, idealAltitude: idealAltitude_ft, aircraftAltitude: acAlt_ft, runwayElevation: rwElev_ft };
  }

  drawILSInstrument(svg, deviations, course, heading, dme, crsText = '', hdgText = '', dmeText = '') {
    const width = svg.clientWidth || 300;
    const height = svg.clientHeight || 300;
    const centerX = width / 2;
    const centerY = height / 2;
    const radius = Math.min(width, height) * 0.38;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.innerHTML = '';
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', width);
    bg.setAttribute('height', height);
    bg.setAttribute('fill', '#0a0a0a');
    svg.appendChild(bg);
    const outerCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    outerCircle.setAttribute('cx', centerX);
    outerCircle.setAttribute('cy', centerY);
    outerCircle.setAttribute('r', radius);
    outerCircle.setAttribute('fill', '#1a1a1a');
    outerCircle.setAttribute('stroke', '#888');
    outerCircle.setAttribute('stroke-width', '2');
    svg.appendChild(outerCircle);
    // Perpendicular lines - full length and more visible
    const localizerY = centerY;
    const horizLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    horizLine.setAttribute('x1', centerX - radius);
    horizLine.setAttribute('y1', localizerY);
    horizLine.setAttribute('x2', centerX + radius);
    horizLine.setAttribute('y2', localizerY);
    horizLine.setAttribute('stroke', '#888');
    horizLine.setAttribute('stroke-width', '2');
    svg.appendChild(horizLine);
    const glideslopeX = centerX;
    const vertLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    vertLine.setAttribute('x1', glideslopeX);
    vertLine.setAttribute('y1', centerY - radius);
    vertLine.setAttribute('x2', glideslopeX);
    vertLine.setAttribute('y2', centerY + radius);
    vertLine.setAttribute('stroke', '#888');
    vertLine.setAttribute('stroke-width', '2');
    svg.appendChild(vertLine);
    // Dots
    const dotSpacingX = radius / 3;
    for (let i = -2; i <= 2; i++) { if (i === 0) continue; const dotX = centerX + i * dotSpacingX; const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); dot.setAttribute('cx', dotX); dot.setAttribute('cy', localizerY); dot.setAttribute('r', '4'); const isActive = Math.abs(deviations.localizerDots) >= Math.abs(i); dot.setAttribute('fill', isActive ? '#ff8800' : '#333'); svg.appendChild(dot); }
    const dotSpacingY = radius / 3;
    for (let i = -2; i <= 2; i++) { if (i === 0) continue; const dotY = centerY - i * dotSpacingY; const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); dot.setAttribute('cx', glideslopeX); dot.setAttribute('cy', dotY); dot.setAttribute('r', '4'); const isActive = Math.abs(deviations.glideslopeDots) >= Math.abs(i); dot.setAttribute('fill', isActive ? '#ff8800' : '#333'); svg.appendChild(dot); }
    // Needles
    const needleOffsetX = deviations.localizerDots * dotSpacingX; const locNeedle = document.createElementNS('http://www.w3.org/2000/svg', 'line'); locNeedle.setAttribute('x1', centerX + needleOffsetX); locNeedle.setAttribute('y1', centerY - radius * 0.85); locNeedle.setAttribute('x2', centerX + needleOffsetX); locNeedle.setAttribute('y2', centerY + radius * 0.85); locNeedle.setAttribute('stroke', '#ff8800'); locNeedle.setAttribute('stroke-width', '3'); svg.appendChild(locNeedle);
    const needleOffsetY = -deviations.glideslopeDots * dotSpacingY; const gsNeedle = document.createElementNS('http://www.w3.org/2000/svg', 'line'); gsNeedle.setAttribute('x1', centerX - radius * 0.85); gsNeedle.setAttribute('y1', centerY + needleOffsetY); gsNeedle.setAttribute('x2', centerX + radius * 0.85); gsNeedle.setAttribute('y2', centerY + needleOffsetY); gsNeedle.setAttribute('stroke', '#ff8800'); gsNeedle.setAttribute('stroke-width', '3'); svg.appendChild(gsNeedle);
    // Aircraft icon
    const aircraftPath = document.createElementNS('http://www.w3.org/2000/svg', 'path'); const acSize = 12; aircraftPath.setAttribute('d', `M${centerX},${centerY - acSize} L${centerX - acSize},${centerY + acSize / 2} L${centerX},${centerY} L${centerX + acSize},${centerY + acSize / 2} Z`); aircraftPath.setAttribute('fill', '#00ff88'); aircraftPath.setAttribute('stroke', '#00ff88'); aircraftPath.setAttribute('stroke-width', '1.5'); svg.appendChild(aircraftPath);
    // OBS control completely outside circle at top left
    const obsX = centerX - radius * 1.2;
    const obsY = centerY - radius * 1.2;
    const obsLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    obsLabel.setAttribute('x', obsX);
    obsLabel.setAttribute('y', obsY - 28);
    obsLabel.setAttribute('text-anchor', 'middle');
    obsLabel.setAttribute('fill', '#fff');
    obsLabel.setAttribute('font-size', '14');
    obsLabel.setAttribute('font-weight', 'bold');
    obsLabel.textContent = 'OBS';
    svg.appendChild(obsLabel);
    const obsKnob = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    obsKnob.setAttribute('cx', obsX);
    obsKnob.setAttribute('cy', obsY);
    obsKnob.setAttribute('r', '20');
    obsKnob.setAttribute('fill', '#3a3a3a');
    obsKnob.setAttribute('stroke', '#ddd');
    obsKnob.setAttribute('stroke-width', '4');
    svg.appendChild(obsKnob);
    const obsIndicator = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    obsIndicator.setAttribute('x1', obsX);
    obsIndicator.setAttribute('y1', obsY);
    obsIndicator.setAttribute('x2', obsX);
    obsIndicator.setAttribute('y2', obsY + 16);
    obsIndicator.setAttribute('stroke', '#ff8800');
    obsIndicator.setAttribute('stroke-width', '4');
    svg.appendChild(obsIndicator);
    // Bottom text labels - more compact
    const textY = height - 8;
    const textSize = 12;
    const crsLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    crsLabel.setAttribute('x', '15');
    crsLabel.setAttribute('y', textY);
    crsLabel.setAttribute('fill', '#ddd');
    crsLabel.setAttribute('font-size', textSize);
    crsLabel.setAttribute('font-weight', 'bold');
    crsLabel.textContent = crsText ? `CRS ${crsText}°` : 'CRS ---°';
    svg.appendChild(crsLabel);
    const hdgLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    hdgLabel.setAttribute('x', centerX);
    hdgLabel.setAttribute('y', textY);
    hdgLabel.setAttribute('text-anchor', 'middle');
    hdgLabel.setAttribute('fill', '#ddd');
    hdgLabel.setAttribute('font-size', textSize);
    hdgLabel.setAttribute('font-weight', 'bold');
    hdgLabel.textContent = hdgText ? `HDG ${hdgText}°` : 'HDG ---°';
    svg.appendChild(hdgLabel);
    const dmeLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    dmeLabel.setAttribute('x', width - 15);
    dmeLabel.setAttribute('y', textY);
    dmeLabel.setAttribute('text-anchor', 'end');
    dmeLabel.setAttribute('fill', '#ddd');
    dmeLabel.setAttribute('font-size', textSize);
    dmeLabel.setAttribute('font-weight', 'bold');
    dmeLabel.textContent = dmeText ? `DME ${dmeText}` : 'DME --.-';
    svg.appendChild(dmeLabel);
  }

  drawLocalizerMap(svg, deviations, course) {
    const width = svg.clientWidth || 600; const height = svg.clientHeight || 300; svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.innerHTML = '';
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); bg.setAttribute('width', width); bg.setAttribute('height', height); bg.setAttribute('fill', '#0a0a0a'); svg.appendChild(bg);
    const margin = { left: 40, right: 70, top: 40, bottom: 60 }; const chartWidth = width - margin.left - margin.right; const chartHeight = height - margin.top - margin.bottom;
    // Allow negative distances (behind threshold) - runway at minDist, extends to maxDist
    const minDist = this.locMinDist; const maxDist = this.locMaxDist; const maxLateral = 1.5;
    const scaleX = (dist) => margin.left + ((dist - minDist) / (maxDist - minDist)) * chartWidth;
    const scaleY = (lateral) => margin.top + chartHeight / 2 - (lateral / maxLateral) * (chartHeight / 2);
    const centerLineY = scaleY(0);
    // Threshold line removed - aircraft SVG will be added later to track position
    // Background layer for runway/obstacles (can be customized later)
    const bgGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    bgGroup.setAttribute('id', 'loc-background-layer');
    // Add runway representation (light gray rectangle at threshold)
    const runway = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    runway.setAttribute('x', scaleX(0) - 2); runway.setAttribute('y', margin.top);
    runway.setAttribute('width', '4'); runway.setAttribute('height', chartHeight);
    runway.setAttribute('fill', '#444'); runway.setAttribute('opacity', '0.3');
    bgGroup.appendChild(runway);
    svg.appendChild(bgGroup);
    const xAxis = document.createElementNS('http://www.w3.org/2000/svg', 'line'); xAxis.setAttribute('x1', margin.left); xAxis.setAttribute('y1', centerLineY); xAxis.setAttribute('x2', width - margin.right); xAxis.setAttribute('y2', centerLineY); xAxis.setAttribute('stroke', '#888'); xAxis.setAttribute('stroke-width', '2'); svg.appendChild(xAxis);
    const yAxis = document.createElementNS('http://www.w3.org/2000/svg', 'line'); yAxis.setAttribute('x1', width - margin.right); yAxis.setAttribute('y1', margin.top); yAxis.setAttribute('x2', width - margin.right); yAxis.setAttribute('y2', height - margin.bottom); yAxis.setAttribute('stroke', '#888'); yAxis.setAttribute('stroke-width', '2'); svg.appendChild(yAxis);
    // Draw threshold line at 0
    const thresholdLine = document.createElementNS('http://www.w3.org/2000/svg', 'line'); thresholdLine.setAttribute('x1', scaleX(0)); thresholdLine.setAttribute('y1', margin.top); thresholdLine.setAttribute('x2', scaleX(0)); thresholdLine.setAttribute('y2', height - margin.bottom); thresholdLine.setAttribute('stroke', '#888'); thresholdLine.setAttribute('stroke-width', '2'); thresholdLine.setAttribute('stroke-dasharray', '5,3'); svg.appendChild(thresholdLine);
    // X-axis ticks every 0.5 NM
    const xTicks = []; for (let d = Math.ceil(minDist * 2) / 2; d <= Math.floor(maxDist * 2) / 2; d += 0.5) { xTicks.push(d); }
    xTicks.forEach(dist => { const x = scaleX(dist); const tick = document.createElementNS('http://www.w3.org/2000/svg', 'line'); tick.setAttribute('x1', x); tick.setAttribute('y1', centerLineY - 6); tick.setAttribute('x2', x); tick.setAttribute('y2', centerLineY + 6); tick.setAttribute('stroke', '#888'); tick.setAttribute('stroke-width', '2'); svg.appendChild(tick); const label = document.createElementNS('http://www.w3.org/2000/svg', 'text'); label.setAttribute('x', x); label.setAttribute('y', centerLineY + 24); label.setAttribute('text-anchor', 'middle'); label.setAttribute('fill', '#ccc'); label.setAttribute('font-size', '14'); label.setAttribute('font-weight', 'bold'); label.textContent = dist; svg.appendChild(label); });
    [-1.5, -1, -0.5, 0, 0.5, 1, 1.5].forEach(lateral => { const y = scaleY(lateral); const tick = document.createElementNS('http://www.w3.org/2000/svg', 'line'); tick.setAttribute('x1', width - margin.right - 6); tick.setAttribute('y1', y); tick.setAttribute('x2', width - margin.right + 6); tick.setAttribute('y2', y); tick.setAttribute('stroke', '#888'); tick.setAttribute('stroke-width', '2'); svg.appendChild(tick); const label = document.createElementNS('http://www.w3.org/2000/svg', 'text'); label.setAttribute('x', width - margin.right + 12); label.setAttribute('y', y + 5); label.setAttribute('text-anchor', 'start'); label.setAttribute('fill', '#ccc'); label.setAttribute('font-size', '13'); label.setAttribute('font-weight', 'bold'); label.textContent = lateral.toFixed(1); svg.appendChild(label); });
    const xLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text'); xLabel.setAttribute('x', width / 2); xLabel.setAttribute('y', height - 15); xLabel.setAttribute('text-anchor', 'middle'); xLabel.setAttribute('fill', '#ddd'); xLabel.setAttribute('font-size', '14'); xLabel.setAttribute('font-weight', 'bold'); xLabel.textContent = 'Distance from Threshold (NM)'; svg.appendChild(xLabel);
    const yLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text'); yLabel.setAttribute('x', width - 18); yLabel.setAttribute('y', height / 2); yLabel.setAttribute('text-anchor', 'middle'); yLabel.setAttribute('fill', '#ddd'); yLabel.setAttribute('font-size', '14'); yLabel.setAttribute('font-weight', 'bold'); yLabel.setAttribute('transform', `rotate(90, ${width - 18}, ${height / 2})`); yLabel.textContent = 'Lateral (NM)'; svg.appendChild(yLabel);
    // Draw a single center beam line (simplified from previous multi-beam depiction)
    const beamDist = Math.max(maxDist, 8);
    const centerBeam = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    centerBeam.setAttribute('x1', scaleX(0));
    centerBeam.setAttribute('y1', centerLineY);
    centerBeam.setAttribute('x2', scaleX(beamDist));
    centerBeam.setAttribute('y2', centerLineY);
    centerBeam.setAttribute('stroke', '#ff8800');
    centerBeam.setAttribute('stroke-width', '3');
    centerBeam.setAttribute('opacity', '0.9');
    svg.appendChild(centerBeam);

    // If `currentNodes` are provided (array of {dist, alt}), draw a simple polyline
    try {
      const nodes = this.currentNodes || null;
      if (nodes && Array.isArray(nodes) && nodes.length > 0) {
        // normalize altitudes for plotting in the localizer chart area
        const altVals = nodes.map(n => Number(n.alt || n.altitude || 0));
        const altMin = Math.min(...altVals);
        const altMax = Math.max(...altVals);
        const altRange = Math.max(1, altMax - altMin);
        const scaleAlt = (a) => margin.top + (1 - ((a - altMin) / altRange)) * chartHeight;
        const points = nodes.map(n => `${scaleX(Number(n.dist || n.distance || 0))},${scaleAlt(Number(n.alt || n.altitude || 0))}`);
        const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        poly.setAttribute('points', points.join(' '));
        poly.setAttribute('fill', 'none');
        poly.setAttribute('stroke', '#66b2ff');
        poly.setAttribute('stroke-width', '2');
        poly.setAttribute('opacity', '0.95');
        svg.appendChild(poly);
        // draw node markers
        nodes.forEach(n => {
          const x = scaleX(Number(n.dist || n.distance || 0));
          const y = scaleAlt(Number(n.alt || n.altitude || 0));
          const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          circle.setAttribute('cx', x);
          circle.setAttribute('cy', y);
          circle.setAttribute('r', '4');
          circle.setAttribute('fill', '#66b2ff');
          svg.appendChild(circle);
        });
      }
    } catch (e) { /* ignore nodes drawing errors */ }
    const acDist = deviations.alongTrack; const acLateral = deviations.crossTrack;
    // Draw green centerline marker at lateral 0
    const centerMarker = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    centerMarker.setAttribute('x1', margin.left);
    centerMarker.setAttribute('y1', centerLineY);
    centerMarker.setAttribute('x2', width - margin.right);
    centerMarker.setAttribute('y2', centerLineY);
    centerMarker.setAttribute('stroke', '#00ff88');
    centerMarker.setAttribute('stroke-width', '3');
    centerMarker.setAttribute('opacity', '0.4');
    svg.appendChild(centerMarker);
    if (acDist >= minDist && acDist <= maxDist && Math.abs(acLateral) <= maxLateral) { const acXLine = document.createElementNS('http://www.w3.org/2000/svg', 'line'); acXLine.setAttribute('x1', scaleX(acDist)); acXLine.setAttribute('y1', scaleY(acLateral)); acXLine.setAttribute('x2', scaleX(acDist)); acXLine.setAttribute('y2', centerLineY); acXLine.setAttribute('stroke', '#00ff88'); acXLine.setAttribute('stroke-width', '2'); acXLine.setAttribute('stroke-dasharray', '3,3'); acXLine.setAttribute('opacity', '0.6'); svg.appendChild(acXLine); const acYLine = document.createElementNS('http://www.w3.org/2000/svg', 'line'); acYLine.setAttribute('x1', scaleX(acDist)); acYLine.setAttribute('y1', scaleY(acLateral)); acYLine.setAttribute('x2', width - margin.right); acYLine.setAttribute('y2', scaleY(acLateral)); acYLine.setAttribute('stroke', '#00ff88'); acYLine.setAttribute('stroke-width', '2'); acYLine.setAttribute('stroke-dasharray', '3,3'); acYLine.setAttribute('opacity', '0.6'); svg.appendChild(acYLine); }
  }

  drawGlideslopeMap(svg, deviations, glideslopeAngle, runwayElevation) {
    const width = svg.clientWidth || 600; const height = svg.clientHeight || 300; svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.innerHTML = '';
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); bg.setAttribute('width', width); bg.setAttribute('height', height); bg.setAttribute('fill', '#0a0a0a'); svg.appendChild(bg);
    const margin = { left: 40, right: 70, top: 40, bottom: 60 }; const chartWidth = width - margin.left - margin.right; const chartHeight = height - margin.top - margin.bottom;
    // Flipped: runway at bottom (higher Y = lower altitude), top = higher altitude, Y axis on RIGHT
    const maxDist = this.gsMaxDist; const minDist = this.gsMinDist; const maxAlt = runwayElevation + 3000; const minAlt = runwayElevation;
    const scaleX = (dist) => margin.left + ((dist - minDist) / (maxDist - minDist)) * chartWidth;
    const scaleY = (alt) => height - margin.bottom - ((alt - minAlt) / (maxAlt - minAlt)) * chartHeight; // Flipped
    const runwayY = scaleY(runwayElevation);
    // Threshold line removed - aircraft SVG will be added later to track position
    const xAxis = document.createElementNS('http://www.w3.org/2000/svg', 'line'); xAxis.setAttribute('x1', margin.left); xAxis.setAttribute('y1', runwayY); xAxis.setAttribute('x2', width - margin.right); xAxis.setAttribute('y2', runwayY); xAxis.setAttribute('stroke', '#888'); xAxis.setAttribute('stroke-width', '2'); svg.appendChild(xAxis);
    const yAxis = document.createElementNS('http://www.w3.org/2000/svg', 'line'); yAxis.setAttribute('x1', width - margin.right); yAxis.setAttribute('y1', margin.top); yAxis.setAttribute('x2', width - margin.right); yAxis.setAttribute('y2', height - margin.bottom); yAxis.setAttribute('stroke', '#888'); yAxis.setAttribute('stroke-width', '2'); svg.appendChild(yAxis);
    // X-axis ticks every 0.5 NM
    const xTicks = []; for (let d = Math.ceil(minDist * 2) / 2; d <= Math.floor(maxDist * 2) / 2; d += 0.5) { xTicks.push(d); }
    xTicks.forEach(dist => { const x = scaleX(dist); const tick = document.createElementNS('http://www.w3.org/2000/svg', 'line'); tick.setAttribute('x1', x); tick.setAttribute('y1', runwayY - 6); tick.setAttribute('x2', x); tick.setAttribute('y2', runwayY + 6); tick.setAttribute('stroke', '#888'); tick.setAttribute('stroke-width', '2'); svg.appendChild(tick); const label = document.createElementNS('http://www.w3.org/2000/svg', 'text'); label.setAttribute('x', x); label.setAttribute('y', runwayY + 24); label.setAttribute('text-anchor', 'middle'); label.setAttribute('fill', '#ccc'); label.setAttribute('font-size', '14'); label.setAttribute('font-weight', 'bold'); label.textContent = dist; svg.appendChild(label); });
    for (let alt = minAlt; alt <= maxAlt; alt += 500) { const y = scaleY(alt); const tick = document.createElementNS('http://www.w3.org/2000/svg', 'line'); tick.setAttribute('x1', width - margin.right - 6); tick.setAttribute('y1', y); tick.setAttribute('x2', width - margin.right + 6); tick.setAttribute('y2', y); tick.setAttribute('stroke', '#888'); tick.setAttribute('stroke-width', '2'); svg.appendChild(tick); const label = document.createElementNS('http://www.w3.org/2000/svg', 'text'); label.setAttribute('x', width - margin.right + 12); label.setAttribute('y', y + 5); label.setAttribute('text-anchor', 'start'); label.setAttribute('fill', '#ccc'); label.setAttribute('font-size', '13'); label.setAttribute('font-weight', 'bold'); label.textContent = Math.round(alt); svg.appendChild(label); }
    const xLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text'); xLabel.setAttribute('x', width / 2); xLabel.setAttribute('y', height - 15); xLabel.setAttribute('text-anchor', 'middle'); xLabel.setAttribute('fill', '#ddd'); xLabel.setAttribute('font-size', '14'); xLabel.setAttribute('font-weight', 'bold'); xLabel.textContent = 'Distance from Threshold (NM)'; svg.appendChild(xLabel);
    const yLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text'); yLabel.setAttribute('x', width - 22); yLabel.setAttribute('y', height / 2); yLabel.setAttribute('text-anchor', 'middle'); yLabel.setAttribute('fill', '#ddd'); yLabel.setAttribute('font-size', '14'); yLabel.setAttribute('font-weight', 'bold'); yLabel.setAttribute('transform', `rotate(90, ${width - 22}, ${height / 2})`); yLabel.textContent = 'Altitude (ft)'; svg.appendChild(yLabel);
    // Draw glideslope deviation zones with fills and specific line patterns
    // The perfect glideslope is at the user's selected angle
    // We draw 5 lines: perfect, ±0.2°, and ±0.5° from perfect
    const endDist = maxDist;
    const calcGsAlt = (dist, angle) => runwayElevation + dist * 6076.12 * Math.tan(angle * Math.PI / 180);

    // Calculate the 5 glideslope lines based on user's selected angle
    const perfectAngle = glideslopeAngle || 3.0;
    const angle1 = perfectAngle - 0.7;  // Zone 1: Low (solid red)
    const angle2 = perfectAngle - 0.3;  // Zone 2: Slightly low (3r1w dash)
    const angle3 = perfectAngle;        // Zone 3: Perfect (equal red/white)
    const angle4 = perfectAngle + 0.3;  // Zone 4: Slightly high (3w1r dash)
    const angle5 = perfectAngle + 0.7;  // Zone 5: High (solid white)

    // Helper to clamp altitude between runway and maxAlt
    const clampAlt = (alt) => Math.max(Math.min(alt, maxAlt), runwayElevation);

    // Zone 5: High (solid white) with white fill above - WHITE LINE STARTS AT 0
    const gs5 = clampAlt(calcGsAlt(endDist, angle5));
    const gs5At0 = clampAlt(calcGsAlt(0, angle5));
    const fillAbove = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    fillAbove.setAttribute('points', `${scaleX(0)},${scaleY(gs5At0)} ${scaleX(endDist)},${scaleY(gs5)} ${scaleX(endDist)},${margin.top} ${scaleX(0)},${margin.top}`);
    fillAbove.setAttribute('fill', 'rgba(255,255,255,0.25)');
    svg.appendChild(fillAbove);
    const line5 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line5.setAttribute('x1', scaleX(0)); line5.setAttribute('y1', scaleY(gs5At0));
    line5.setAttribute('x2', scaleX(endDist)); line5.setAttribute('y2', scaleY(gs5));
    line5.setAttribute('stroke', '#ffffff'); line5.setAttribute('stroke-width', '2'); line5.setAttribute('opacity', '0.95');
    svg.appendChild(line5);

    // Zone 4: Slightly high (3 White 1 Red dash) with reddish-white fill - STARTS AT 0, not minDist
    const gs4 = clampAlt(calcGsAlt(endDist, angle4));
    const gs4At0 = clampAlt(calcGsAlt(0, angle4));
    const fill4 = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    fill4.setAttribute('points', `${scaleX(0)},${scaleY(gs4At0)} ${scaleX(endDist)},${scaleY(gs4)} ${scaleX(endDist)},${scaleY(gs5)} ${scaleX(0)},${scaleY(gs5At0)}`);
    fill4.setAttribute('fill', 'rgba(255,200,200,0.3)');
    svg.appendChild(fill4);
    const line4 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line4.setAttribute('x1', scaleX(0)); line4.setAttribute('y1', scaleY(gs4At0));
    line4.setAttribute('x2', scaleX(endDist)); line4.setAttribute('y2', scaleY(gs4));
    line4.setAttribute('stroke', 'url(#dash3w1r)'); line4.setAttribute('stroke-width', '2'); line4.setAttribute('opacity', '0.95');
    svg.appendChild(line4);

    // Zone 3: Perfect (Equal red/white dash) - STARTS AT 0
    const gs3 = clampAlt(calcGsAlt(endDist, angle3));
    const gs3At0 = clampAlt(calcGsAlt(0, angle3));
    const fill3 = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    fill3.setAttribute('points', `${scaleX(0)},${scaleY(gs3At0)} ${scaleX(endDist)},${scaleY(gs3)} ${scaleX(endDist)},${scaleY(gs4)} ${scaleX(0)},${scaleY(gs4At0)}`);
    fill3.setAttribute('fill', 'rgba(255,20,147,0)');
    svg.appendChild(fill3);
    const line3 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line3.setAttribute('x1', scaleX(0)); line3.setAttribute('y1', scaleY(gs3At0));
    line3.setAttribute('x2', scaleX(endDist)); line3.setAttribute('y2', scaleY(gs3));
    line3.setAttribute('stroke', 'url(#dashEqual)'); line3.setAttribute('stroke-width', '2'); line3.setAttribute('opacity', '0.95');
    svg.appendChild(line3);

    // Zone 2: Slightly low (3 Red 1 White dash) - STARTS AT 0
    const gs2 = clampAlt(calcGsAlt(endDist, angle2));
    const gs2At0 = clampAlt(calcGsAlt(0, angle2));
    const fill2 = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    fill2.setAttribute('points', `${scaleX(0)},${scaleY(gs2At0)} ${scaleX(endDist)},${scaleY(gs2)} ${scaleX(endDist)},${scaleY(gs3)} ${scaleX(0)},${scaleY(gs3At0)}`);
    fill2.setAttribute('fill', 'rgba(255,20,147,0)');
    svg.appendChild(fill2);
    const line2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line2.setAttribute('x1', scaleX(0)); line2.setAttribute('y1', scaleY(gs2At0));
    line2.setAttribute('x2', scaleX(endDist)); line2.setAttribute('y2', scaleY(gs2));
    line2.setAttribute('stroke', 'url(#dash3r1w)'); line2.setAttribute('stroke-width', '2'); line2.setAttribute('opacity', '0.95');
    svg.appendChild(line2);

    // Zone 1: Low (Solid red) - STARTS AT 0, clamped to never go below ground
    const gs1 = clampAlt(calcGsAlt(endDist, angle1));
    const gs1At0 = clampAlt(calcGsAlt(0, angle1));
    const fill1 = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    fill1.setAttribute('points', `${scaleX(0)},${scaleY(gs1At0)} ${scaleX(endDist)},${scaleY(gs1)} ${scaleX(endDist)},${scaleY(gs2)} ${scaleX(0)},${scaleY(gs2At0)}`);
    fill1.setAttribute('fill', 'rgba(255,100,100,0.4)');
    svg.appendChild(fill1);
    const line1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line1.setAttribute('x1', scaleX(0)); line1.setAttribute('y1', scaleY(gs1At0));
    line1.setAttribute('x2', scaleX(endDist)); line1.setAttribute('y2', scaleY(gs1));
    line1.setAttribute('stroke', '#ff0000'); line1.setAttribute('stroke-width', '2'); line1.setAttribute('opacity', '0.95');
    svg.appendChild(line1);
    // SOLID RED FILL BELOW ZONE 1 (between red line and runway) - STARTS AT 0
    if (gs1 > runwayElevation || gs1At0 > runwayElevation) {
      const fillBelowRed = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      fillBelowRed.setAttribute('points', `${scaleX(0)},${scaleY(gs1At0)} ${scaleX(endDist)},${scaleY(gs1)} ${scaleX(endDist)},${scaleY(runwayElevation)} ${scaleX(0)},${scaleY(runwayElevation)}`);
      fillBelowRed.setAttribute('fill', 'rgba(255,0,0,0.6)');
      svg.appendChild(fillBelowRed);
    }
    // Define gradient patterns for dashed lines (add to defs)
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    // 3 Red 1 White pattern
    const pattern3r1w = document.createElementNS('http://www.w3.org/2000/svg', 'pattern');
    pattern3r1w.setAttribute('id', 'dash3r1w'); pattern3r1w.setAttribute('patternUnits', 'userSpaceOnUse');
    pattern3r1w.setAttribute('width', '40'); pattern3r1w.setAttribute('height', '1');
    const rect3r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect3r.setAttribute('x', '0'); rect3r.setAttribute('y', '0'); rect3r.setAttribute('width', '30'); rect3r.setAttribute('height', '1'); rect3r.setAttribute('fill', '#ff0000');
    pattern3r1w.appendChild(rect3r);
    const rect1w = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect1w.setAttribute('x', '30'); rect1w.setAttribute('y', '0'); rect1w.setAttribute('width', '10'); rect1w.setAttribute('height', '1'); rect1w.setAttribute('fill', '#ffffff');
    pattern3r1w.appendChild(rect1w);
    defs.appendChild(pattern3r1w);
    // Equal red/white pattern
    const patternEqual = document.createElementNS('http://www.w3.org/2000/svg', 'pattern');
    patternEqual.setAttribute('id', 'dashEqual'); patternEqual.setAttribute('patternUnits', 'userSpaceOnUse');
    patternEqual.setAttribute('width', '20'); patternEqual.setAttribute('height', '1');
    const rectEqR = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rectEqR.setAttribute('x', '0'); rectEqR.setAttribute('y', '0'); rectEqR.setAttribute('width', '10'); rectEqR.setAttribute('height', '1'); rectEqR.setAttribute('fill', '#ff0000');
    patternEqual.appendChild(rectEqR);
    const rectEqW = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rectEqW.setAttribute('x', '10'); rectEqW.setAttribute('y', '0'); rectEqW.setAttribute('width', '10'); rectEqW.setAttribute('height', '1'); rectEqW.setAttribute('fill', '#ffffff');
    patternEqual.appendChild(rectEqW);
    defs.appendChild(patternEqual);
    // 3 White 1 Red pattern
    const pattern3w1r = document.createElementNS('http://www.w3.org/2000/svg', 'pattern');
    pattern3w1r.setAttribute('id', 'dash3w1r'); pattern3w1r.setAttribute('patternUnits', 'userSpaceOnUse');
    pattern3w1r.setAttribute('width', '40'); pattern3w1r.setAttribute('height', '1');
    const rect3w = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect3w.setAttribute('x', '0'); rect3w.setAttribute('y', '0'); rect3w.setAttribute('width', '30'); rect3w.setAttribute('height', '1'); rect3w.setAttribute('fill', '#ffffff');
    pattern3w1r.appendChild(rect3w);
    const rect1r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect1r.setAttribute('x', '30'); rect1r.setAttribute('y', '0'); rect1r.setAttribute('width', '10'); rect1r.setAttribute('height', '1'); rect1r.setAttribute('fill', '#ff0000');
    pattern3w1r.appendChild(rect1r);
    defs.appendChild(pattern3w1r);
    svg.insertBefore(defs, svg.firstChild);
    // No cyan line - the equal red/white dash pattern IS the perfect glideslope
    // Aircraft position - crosshair only, no dot
    const acDist = deviations.alongTrack; const acAlt = deviations.aircraftAltitude; if (acDist >= 0 && acDist <= maxDist && acAlt >= minAlt && acAlt <= maxAlt) { const acXLine = document.createElementNS('http://www.w3.org/2000/svg', 'line'); acXLine.setAttribute('x1', scaleX(acDist)); acXLine.setAttribute('y1', scaleY(acAlt)); acXLine.setAttribute('x2', scaleX(acDist)); acXLine.setAttribute('y2', runwayY); acXLine.setAttribute('stroke', '#888'); acXLine.setAttribute('stroke-width', '2'); acXLine.setAttribute('stroke-dasharray', '3,3'); acXLine.setAttribute('opacity', '0.8'); svg.appendChild(acXLine); const acYLine = document.createElementNS('http://www.w3.org/2000/svg', 'line'); acYLine.setAttribute('x1', scaleX(acDist)); acYLine.setAttribute('y1', scaleY(acAlt)); acYLine.setAttribute('x2', width - margin.right); acYLine.setAttribute('y2', scaleY(acAlt)); acYLine.setAttribute('stroke', '#888'); acYLine.setAttribute('stroke-width', '2'); acYLine.setAttribute('stroke-dasharray', '3,3'); acYLine.setAttribute('opacity', '0.8'); svg.appendChild(acYLine); const xPosLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text'); xPosLabel.setAttribute('x', scaleX(acDist)); xPosLabel.setAttribute('y', runwayY + 42); xPosLabel.setAttribute('text-anchor', 'middle'); xPosLabel.setAttribute('fill', '#ccc'); xPosLabel.setAttribute('font-size', '13'); xPosLabel.setAttribute('font-weight', 'bold'); xPosLabel.textContent = acDist.toFixed(2); svg.appendChild(xPosLabel); const yPosLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text'); yPosLabel.setAttribute('x', width - margin.right + 30); yPosLabel.setAttribute('y', scaleY(acAlt) + 5); yPosLabel.setAttribute('text-anchor', 'start'); yPosLabel.setAttribute('fill', '#ccc'); yPosLabel.setAttribute('font-size', '13'); yPosLabel.setAttribute('font-weight', 'bold'); yPosLabel.textContent = Math.round(acAlt); svg.appendChild(yPosLabel); }
  }
}

class LegacyILSManager {
  constructor() {
    this.win = document.getElementById('ils-legacy-window');
    this.tab = document.getElementById('ils-legacy-tab');
    this.closeBtn = document.getElementById('close-ils-legacy');
    this.popoutBtn = document.getElementById('popout-ils-legacy');
    if (!this.win || !this.tab) return;
    this.setup();
  }

  setup() {
    this.tab.addEventListener('click', () => {
      if (!this.win) return;
      if (this.win.classList.contains('hidden')) this.show(); else this.hide();
    });
    if (this.closeBtn) this.closeBtn.addEventListener('click', () => this.hide());
    if (this.popoutBtn) this.popoutBtn.addEventListener('click', () => {
      const w = window.open('/24Pilot/ils-legacy', '_blank', 'width=600,height=500');
      if (w) w.addEventListener('load', () => w.localStorage.setItem('ilsLegacyOpen', 'true'));
      this.hide();
    });
    this.win.addEventListener('mousedown', () => bringWindowToFront(this.win));
    if (!this.win.querySelector('.ils-legacy-content')) {
      this.win.querySelector('.window-body')?.insertAdjacentHTML('afterbegin', `
        <div class="ils-legacy-content" style="padding:8px;color:#ccc">
          <svg viewBox="0 0 600 600" style="width:100%;height:300px;background:#050505">
            <line x1="225" y1="345" x2="525" y2="345" stroke="#666"/>
            <circle cx="225" cy="345" r="4" fill="#333"/><circle cx="300" cy="345" r="4" fill="#333"/>
            <circle cx="450" cy="345" r="4" fill="#333"/><circle cx="525" cy="345" r="4" fill="#333"/>
            <line id="legacy-localizer" x1="465" y1="189" x2="465" y2="411" stroke="#ff8c00" stroke-width="6"/>
            <line id="legacy-glideslope" x1="189" y1="345" x2="741" y2="345" stroke="#ff8c00" stroke-width="6"/>
          </svg>
          <div style="margin-top:8px;color:#aaa">Legacy ILS tool (original UI). Use 24Pilot ILS for full guidance.</div>
        </div>
      `);
    }

  }

  show() { this.win.classList.remove('hidden'); this.tab.classList.add('tab-active'); bringWindowToFront(this.win); }
  hide() { this.win.classList.add('hidden'); this.tab.classList.remove('tab-active'); }
}

// Ground Visualization tool: copied/derived from NavManager to provide a lightweight ground view window
class GroundVisualizationManager {
  constructor(notifier) {
    this.notifier = notifier;
    this.groundWindow = document.getElementById('groundviz-window');
    this.groundTab = document.getElementById('groundviz-tab');
    this.closeButton = document.getElementById('close-groundviz');
    this.popoutButton = document.getElementById('popout-groundviz');
    this.groundHeader = document.getElementById('groundviz-header');
    this.groundContent = document.getElementById('groundviz-content');
    this.resizeHandles = document.querySelectorAll('#groundviz-window .resize-handle');

    this.isDragging = false;
    this.isResizing = false;
    this.initialDragX = 0;
    this.initialDragY = 0;

    this.init();
  }

  init() {
    if (!this.groundWindow) {
      console.info('GroundVisualization initialization skipped: no groundviz-window in DOM');
      return;
    }

    this.setupEventListeners();
    this.loadStateFromStorage();
    this.initializeDimensions();
    this.createInterface();
  }

  initializeDimensions() {
    const defaultState = { left: 220, top: 120, width: 500, height: 400 };
    const windowState = loadWindowState('groundviz', this.groundWindow, defaultState);
    applyWindowState(this.groundWindow, windowState);
  }

  createInterface() {
    if (!this.groundContent) return;
    this.groundContent.style.margin = '0';
    this.groundContent.style.padding = '0';
    this.groundContent.style.width = '100%';
    this.groundContent.style.height = '100%';
    this.groundContent.innerHTML = `<div style="padding:12px;color:#ccc;font-size:13px;">Ground Visualization tool</div>`;
  }

  setupEventListeners() {
    if (this.closeButton) this.closeButton.addEventListener('click', () => this.hide());
    if (this.popoutButton) this.popoutButton.addEventListener('click', () => this.openInNewWindow());
    if (this.groundTab) {
      this.groundTab.addEventListener('click', () => {
        if (!this.groundWindow) return this.updateVisibility(true);
        const wasHidden = this.groundWindow.classList.contains('hidden');
        this.updateVisibility(wasHidden);
      });
    }
    if (this.groundWindow) this.groundWindow.addEventListener('mousedown', () => bringWindowToFront(this.groundWindow));
    this.setupDragAndResize();
  }

  setupDragAndResize() {
    if (!this.groundHeader) return;
    this.groundHeader.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.initialDragX = e.clientX - this.groundWindow.offsetLeft;
      this.initialDragY = e.clientY - this.groundWindow.offsetTop;
    });

    document.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        let newLeft = e.clientX - this.initialDragX;
        let newTop = e.clientY - this.initialDragY;
        const sidebarWidth = 150;
        newLeft = Math.max(sidebarWidth, Math.min(newLeft, window.innerWidth - this.groundWindow.offsetWidth));
        newTop = Math.max(0, Math.min(newTop, window.innerHeight - this.groundWindow.offsetHeight));
        this.groundWindow.style.left = `${newLeft}px`;
        this.groundWindow.style.top = `${newTop}px`;
      }
    });

    document.addEventListener('mouseup', () => {
      if (this.isDragging) { saveWindowState('groundviz', this.groundWindow); try { ensureMapInvalidate(); } catch (e) { } }
      this.isDragging = false;
    });

    this.resizeHandles.forEach(handle => {
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.isResizing = true;
        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = parseInt(document.defaultView.getComputedStyle(this.groundWindow).width, 10);
        const startHeight = parseInt(document.defaultView.getComputedStyle(this.groundWindow).height, 10);

        const rect = this.groundWindow.getBoundingClientRect();
        const startLeft = rect.left;
        const startTop = rect.top;
        const minWidth = 300;
        const minHeight = 200;
        const sidebarWidth = 150;

        const doResize = (ev) => {
          if (!this.isResizing) return;
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;

          if (handle.classList.contains('right')) {
            this.groundWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
          } else if (handle.classList.contains('left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.groundWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.groundWindow.style.width = `${newWidth}px`;
          } else if (handle.classList.contains('bottom')) {
            this.groundWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top')) {
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.groundWindow.style.height = `${newHeight}px`;
            this.groundWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('bottom-right')) {
            this.groundWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            this.groundWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('bottom-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.groundWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.groundWindow.style.width = `${newWidth}px`;
            this.groundWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top-right')) {
            this.groundWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.groundWindow.style.height = `${newHeight}px`;
            this.groundWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('top-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.groundWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.groundWindow.style.width = `${newWidth}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.groundWindow.style.height = `${newHeight}px`;
            this.groundWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          }
        };

        const stopResize = () => {
          this.isResizing = false;
          saveWindowState('groundviz', this.groundWindow);
          try { ensureMapInvalidate(); } catch (e) { }
        };

        document.addEventListener('mousemove', doResize);
        document.addEventListener('mouseup', stopResize, { once: true });
      });
    });
  }

  openInNewWindow() {
    const newWin = window.open('/24Pilot/groundviz', 'GroundVizWindow', 'width=600,height=400');
    if (newWin) {
      newWin.addEventListener('load', () => { });
      this.hide();
    }
  }

  loadStateFromStorage() {
    const isVisible = localStorage.getItem('groundvizVisible') === 'true';
    if (isVisible) this.updateVisibility(true);
  }

  updateVisibility(isVisible) {
    const shouldBeVisible = Boolean(isVisible);
    if (shouldBeVisible) {
      this.groundWindow.classList.remove('hidden');
      bringWindowToFront(this.groundWindow);
      if (this.groundTab) this.groundTab.classList.add('tab-active');
      localStorage.setItem('groundvizVisible', 'true');
    } else {
      this.groundWindow.classList.add('hidden');
      if (this.groundTab) this.groundTab.classList.remove('tab-active');
      localStorage.setItem('groundvizVisible', 'false');
      try { ensureMapInvalidate(); } catch (e) { }
    }
  }

  hide() {
    if (this.groundWindow) this.groundWindow.classList.add('hidden');
    localStorage.setItem('groundvizVisible', 'false');
  }
}

// Warnings tool scaffold: lightweight manager for proximity/TCAS-style warnings
class WarningsManager {
  constructor(notifier) {
    this.notifier = notifier;
    this.warningsWindow = document.getElementById('warnings-window');
    this.warningsTab = document.getElementById('warnings-tab');
    this.closeButton = document.getElementById('close-warnings');
    this.popoutButton = document.getElementById('popout-warnings');
    this.warningsHeader = document.getElementById('warnings-header');
    this.warningsContent = document.getElementById('warnings-content');
    this.resizeHandles = document.querySelectorAll('#warnings-window .resize-handle');

    this.isDragging = false;
    this.isResizing = false;

    this.settings = {
      enabled: true,
      rangeNm: 6.0,
      verticalFt: 1000,
      groundRangeNm: 0.3
    };

    this.init();
  }

  init() {
    if (!this.warningsWindow) {
      console.info('WarningsManager init skipped: no warnings-window in DOM');
      return;
    }
    this.setupEventListeners();
    this.loadStateFromStorage();
    this.initializeDimensions();
    this.createInterface();
  }

  initializeDimensions() {
    const defaultState = { left: 200, top: 140, width: 520, height: 420 };
    const windowState = loadWindowState('warnings', this.warningsWindow, defaultState);
    applyWindowState(this.warningsWindow, windowState);
  }

  createInterface() {
    if (!this.warningsContent) return;
    this.warningsContent.style.padding = '8px';
    this.warningsContent.style.color = '#ccc';
    this.warningsContent.innerHTML = `
        <div style="font-weight:bold;margin-bottom:8px;color:#ddd">Warnings</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
          <label style="font-size:12px;color:#aaa">Enabled</label>
          <div><input id="warnings-enabled" type="checkbox" ${this.settings.enabled ? 'checked' : ''}></div>
          <label style="font-size:12px;color:#aaa">Range (NM)</label>
          <div><input id="warnings-range" type="number" step="0.1" min="0" value="${this.settings.rangeNm}" style="width:100%"></div>
          <label style="font-size:12px;color:#aaa">Vertical Buffer (ft)</label>
          <div><input id="warnings-vertical" type="number" step="100" min="0" value="${this.settings.verticalFt}" style="width:100%"></div>
          <label style="font-size:12px;color:#aaa">Ground Range (NM)</label>
          <div><input id="warnings-ground-range" type="number" step="0.01" min="0" value="${this.settings.groundRangeNm}" style="width:100%"></div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-bottom:8px;">
          <button id="warnings-scan" class="btn">Scan Now</button>
        </div>
        <div id="warnings-list" style="max-height:260px;overflow:auto;border-top:1px solid #333;padding-top:8px;color:#eee;font-size:13px;">No warnings yet.</div>
      `;

    // Wire simple controls
    const enabledEl = document.getElementById('warnings-enabled');
    const rangeEl = document.getElementById('warnings-range');
    const vertEl = document.getElementById('warnings-vertical');
    const groundEl = document.getElementById('warnings-ground-range');
    const scanBtn = document.getElementById('warnings-scan');

    if (enabledEl) enabledEl.addEventListener('change', (e) => { this.settings.enabled = Boolean(e.target.checked); this.saveState(); });
    if (rangeEl) rangeEl.addEventListener('change', (e) => { this.settings.rangeNm = parseFloat(e.target.value) || 0; this.saveState(); });
    if (vertEl) vertEl.addEventListener('change', (e) => { this.settings.verticalFt = parseInt(e.target.value, 10) || 0; this.saveState(); });
    if (groundEl) groundEl.addEventListener('change', (e) => { this.settings.groundRangeNm = parseFloat(e.target.value) || 0; this.saveState(); });
    if (scanBtn) scanBtn.addEventListener('click', () => this.runScan());
  }

  setupEventListeners() {
    if (this.closeButton) this.closeButton.addEventListener('click', () => this.hide());
    if (this.popoutButton) this.popoutButton.addEventListener('click', () => this.openInNewWindow());
    if (this.warningsTab) {
      this.warningsTab.addEventListener('click', () => {
        if (!this.warningsWindow) return this.updateVisibility(true);
        const wasHidden = this.warningsWindow.classList.contains('hidden');
        this.updateVisibility(wasHidden);
      });
    }
    if (this.warningsWindow) this.warningsWindow.addEventListener('mousedown', () => bringWindowToFront(this.warningsWindow));
    this.setupDragAndResize();
  }

  setupDragAndResize() {
    if (!this.warningsHeader) return;
    this.warningsHeader.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.initialDragX = e.clientX - this.warningsWindow.offsetLeft;
      this.initialDragY = e.clientY - this.warningsWindow.offsetTop;
    });

    document.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        let newLeft = e.clientX - this.initialDragX;
        let newTop = e.clientY - this.initialDragY;
        const sidebarWidth = 150;
        newLeft = Math.max(sidebarWidth, Math.min(newLeft, window.innerWidth - this.warningsWindow.offsetWidth));
        newTop = Math.max(0, Math.min(newTop, window.innerHeight - this.warningsWindow.offsetHeight));
        this.warningsWindow.style.left = `${newLeft}px`;
        this.warningsWindow.style.top = `${newTop}px`;
      }
    });

    document.addEventListener('mouseup', () => {
      if (this.isDragging) { saveWindowState('warnings', this.warningsWindow); try { ensureMapInvalidate(); } catch (e) { } }
      this.isDragging = false;
    });

    this.resizeHandles.forEach(handle => {
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.isResizing = true;
        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = parseInt(document.defaultView.getComputedStyle(this.warningsWindow).width, 10);
        const startHeight = parseInt(document.defaultView.getComputedStyle(this.warningsWindow).height, 10);

        const rect = this.warningsWindow.getBoundingClientRect();
        const startLeft = rect.left;
        const startTop = rect.top;
        const minWidth = 300;
        const minHeight = 200;
        const sidebarWidth = 150;

        const doResize = (ev) => {
          if (!this.isResizing) return;
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;

          if (handle.classList.contains('right')) {
            this.warningsWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
          } else if (handle.classList.contains('left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.warningsWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.warningsWindow.style.width = `${newWidth}px`;
          } else if (handle.classList.contains('bottom')) {
            this.warningsWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top')) {
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.warningsWindow.style.height = `${newHeight}px`;
            this.warningsWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('bottom-right')) {
            this.warningsWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            this.warningsWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('bottom-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.warningsWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.warningsWindow.style.width = `${newWidth}px`;
            this.warningsWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top-right')) {
            this.warningsWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.warningsWindow.style.height = `${newHeight}px`;
            this.warningsWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('top-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.warningsWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.warningsWindow.style.width = `${newWidth}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.warningsWindow.style.height = `${newHeight}px`;
            this.warningsWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          }
        };

        const stopResize = () => {
          this.isResizing = false;
          saveWindowState('warnings', this.warningsWindow);
          try { ensureMapInvalidate(); } catch (e) { }
        };

        document.addEventListener('mousemove', doResize);
        const onCommsMouseUp = () => {
          document.removeEventListener('mousemove', doResize);
          document.removeEventListener('mouseup', onCommsMouseUp);
          stopResize();
        };
        document.addEventListener('mouseup', onCommsMouseUp);
      });
    });
  }

  openInNewWindow() {
    const newWin = window.open('/24Pilot/warnings', 'WarningsWindow', 'width=520,height=420');
    if (newWin) { if (newWin) newWin.addEventListener('load', () => { }); this.hide(); }
  }

  loadStateFromStorage() {
    const isVisible = localStorage.getItem('warningsVisible') === 'true';
    if (isVisible) this.updateVisibility(true);
    try { const s = localStorage.getItem('warningsSettings'); if (s) this.settings = Object.assign(this.settings, JSON.parse(s)); } catch (e) { }
  }

  saveState() { try { localStorage.setItem('warningsSettings', JSON.stringify(this.settings)); } catch (e) { } }

  updateVisibility(isVisible) {
    const shouldBeVisible = Boolean(isVisible);
    if (shouldBeVisible) {
      this.warningsWindow.classList.remove('hidden');
      bringWindowToFront(this.warningsWindow);
      if (this.warningsTab) this.warningsTab.classList.add('tab-active');
      localStorage.setItem('warningsVisible', 'true');
    } else {
      this.warningsWindow.classList.add('hidden');
      if (this.warningsTab) this.warningsTab.classList.remove('tab-active');
      localStorage.setItem('warningsVisible', 'false');
      try { ensureMapInvalidate(); } catch (e) { }
    }
  }

  hide() {
    if (this.warningsWindow) this.warningsWindow.classList.add('hidden');
    localStorage.setItem('warningsVisible', 'false');
  }

  // Placeholder scan - scaffolding only. Scans lastAircraftData if present and lists simple proximity messages.
  runScan() {
    const list = document.getElementById('warnings-list');
    if (!list) return;
    list.innerHTML = '';
    if (!this.settings.enabled) { list.textContent = 'Warnings disabled.'; return; }
    const acData = window.lastAircraftData || {};
    const keys = Object.keys(acData);
    if (!keys.length) { list.textContent = 'No aircraft data available.'; return; }

    // Simple placeholder: list aircraft and show 'scanned' rows. Real TCAS logic will be implemented later.
    keys.slice(0, 40).forEach(k => {
      const a = acData[k];
      const row = document.createElement('div');
      row.style.padding = '6px';
      row.style.borderBottom = '1px solid #222';
      row.style.fontSize = '13px';
      row.textContent = `${a.callsign || k} — scanned (placeholder)`;
      list.appendChild(row);
    });
  }
}

// Comms tool: blank window similar to Nav
class CommsManager {
  constructor() {
    this.commsWindow = document.getElementById('comms-window');
    this.commsTab = document.getElementById('comms-tab');
    this.closeButton = document.getElementById('close-comms');
    this.popoutButton = document.getElementById('popout-comms');
    this.commsHeader = document.getElementById('comms-header');
    this.commsContent = document.getElementById('comms-content');
    this.resizeHandles = document.querySelectorAll('#comms-window .resize-handle');

    this.isDragging = false;
    this.isResizing = false;
    this.init();
  }

  init() {
    if (!this.commsWindow) { console.info('CommsManager init skipped: no comms-window in DOM'); return; }
    this.setupEventListeners();
    this.loadStateFromStorage();
    this.initializeDimensions();
    this.createInterface();
  }

  initializeDimensions() {
    const defaultState = { left: 240, top: 160, width: 500, height: 400 };
    const windowState = loadWindowState('comms', this.commsWindow, defaultState);
    applyWindowState(this.commsWindow, windowState);
  }

  createInterface() {
    if (!this.commsContent) return;
    this.commsContent.style.margin = '0';
    this.commsContent.style.padding = '0';
    this.commsContent.style.width = '100%';
    this.commsContent.style.height = '100%';
    this.commsContent.innerHTML = `<div style="padding:12px;color:#ccc;font-size:13px;">Comms tool window</div>`;
  }

  setupEventListeners() {
    if (this.closeButton) this.closeButton.addEventListener('click', () => this.hide());
    if (this.popoutButton) this.popoutButton.addEventListener('click', () => this.openInNewWindow());
    if (this.commsTab) {
      this.commsTab.addEventListener('click', () => {
        if (!this.commsWindow) return this.updateVisibility(true);
        const wasHidden = this.commsWindow.classList.contains('hidden');
        this.updateVisibility(wasHidden);
        bringWindowToFront(this.commsWindow);
      });
    }
    if (this.commsWindow) this.commsWindow.addEventListener('mousedown', () => bringWindowToFront(this.commsWindow));
    this.setupDragAndResize();
  }

  setupDragAndResize() {
    if (!this.commsHeader) return;
    this.commsHeader.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.initialDragX = e.clientX - this.commsWindow.offsetLeft;
      this.initialDragY = e.clientY - this.commsWindow.offsetTop;
    });

    document.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        let newLeft = e.clientX - this.initialDragX;
        let newTop = e.clientY - this.initialDragY;
        const sidebarWidth = 150;
        newLeft = Math.max(sidebarWidth, Math.min(newLeft, window.innerWidth - this.commsWindow.offsetWidth));
        newTop = Math.max(0, Math.min(newTop, window.innerHeight - this.commsWindow.offsetHeight));
        this.commsWindow.style.left = `${newLeft}px`;
        this.commsWindow.style.top = `${newTop}px`;
      }
    });

    document.addEventListener('mouseup', () => {
      if (this.isDragging) { saveWindowState('comms', this.commsWindow); try { ensureMapInvalidate(); } catch (e) { } }
      this.isDragging = false;
    });

    this.resizeHandles.forEach(handle => {
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.isResizing = true;
        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = parseInt(document.defaultView.getComputedStyle(this.commsWindow).width, 10);
        const startHeight = parseInt(document.defaultView.getComputedStyle(this.commsWindow).height, 10);
        const rect = this.commsWindow.getBoundingClientRect();
        const startLeft = rect.left;
        const startTop = rect.top;
        const minWidth = 300;
        const minHeight = 200;
        const sidebarWidth = 150;

        const doResize = (ev) => {
          if (!this.isResizing) return;
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;

          if (handle.classList.contains('right')) {
            this.commsWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
          } else if (handle.classList.contains('left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.commsWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.commsWindow.style.width = `${newWidth}px`;
          } else if (handle.classList.contains('bottom')) {
            this.commsWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top')) {
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.commsWindow.style.height = `${newHeight}px`;
            this.commsWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('bottom-right')) {
            this.commsWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            this.commsWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('bottom-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.commsWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.commsWindow.style.width = `${newWidth}px`;
            this.commsWindow.style.height = `${Math.max(minHeight, startHeight + dy)}px`;
          } else if (handle.classList.contains('top-right')) {
            this.commsWindow.style.width = `${Math.max(minWidth, startWidth + dx)}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.commsWindow.style.height = `${newHeight}px`;
            this.commsWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          } else if (handle.classList.contains('top-left')) {
            const newWidth = Math.max(minWidth, startWidth - dx);
            const potentialLeft = startLeft + (startWidth - newWidth);
            this.commsWindow.style.left = `${Math.max(sidebarWidth, potentialLeft)}px`;
            this.commsWindow.style.width = `${newWidth}px`;
            const newHeight = Math.max(minHeight, startHeight - dy);
            this.commsWindow.style.height = `${newHeight}px`;
            this.commsWindow.style.top = `${startTop + (startHeight - newHeight)}px`;
          }
        };

        const stopResize = () => {
          this.isResizing = false;
          saveWindowState('comms', this.commsWindow);
          try { ensureMapInvalidate(); } catch (e) { }
        };

        document.addEventListener('mousemove', doResize);
        const onMouseUp = () => {
          document.removeEventListener('mousemove', doResize);
          document.removeEventListener('mouseup', onMouseUp);
          stopResize();
        };
        document.addEventListener('mouseup', onMouseUp);
      });
    });
  }

  openInNewWindow() {
    const newWin = window.open('/24Pilot/comms', 'CommsWindow', 'width=500,height=400');
    if (newWin) { newWin.addEventListener('load', () => { }); this.hide(); }
  }

  loadStateFromStorage() {
    const isVisible = localStorage.getItem('commsVisible') === 'true';
    if (isVisible) this.updateVisibility(true);
  }

  updateVisibility(isVisible) {
    const shouldBeVisible = Boolean(isVisible);
    if (shouldBeVisible) {
      this.commsWindow.classList.remove('hidden');
      bringWindowToFront(this.commsWindow);
      if (this.commsTab) this.commsTab.classList.add('tab-active');
      localStorage.setItem('commsVisible', 'true');
    } else {
      this.commsWindow.classList.add('hidden');
      if (this.commsTab) this.commsTab.classList.remove('tab-active');
      localStorage.setItem('commsVisible', 'false');
      try { ensureMapInvalidate(); } catch (e) { }
    }
  }

  hide() {
    if (this.commsWindow) this.commsWindow.classList.add('hidden');
    if (this.commsTab) this.commsTab.classList.remove('tab-active');
    localStorage.setItem('commsVisible', 'false');
    try { ensureMapInvalidate(); } catch (e) { }
  }
}

class ILSLOCManager {
  constructor(notifier) {
    this.notifier = notifier;
    this.ilslocWindow = document.getElementById("ilsloc-window");
    this.ilslocTab = document.getElementById("ilsloc-tab");
    this.closeButton = document.getElementById("close-ilsloc");
    this.popoutButton = document.getElementById("popout-ilsloc");
    this.ilslocHeader = document.getElementById("ilsloc-header");
    this.ilslocContent = document.getElementById("ilsloc-content");
    this.resizeHandles = document.querySelectorAll("#ilsloc-window .resize-handle");

    this.isDragging = false;
    this.isResizing = false;
    this.initialDragX = 0;
    this.initialDragY = 0;

    // Initialize ILS visualization system
    this.ilsSystem = new ILSVisualizationSystem();

    // Selected runway data
    this.selectedAircraft = null;
    this.selectedRunway = {
      position: { x: 0, y: 0 },
      heading: 90,
      elevation: 0,
      glideslopeAngle: 3.0
    };

    this.init();
  }

  init() {
    if (!this.ilslocWindow || !this.ilslocTab) {
      console.error("ILS/LOC initialization failed: Core elements not found.");
      return;
    }

    this.setupEventListeners();
    this.loadStateFromStorage();
    this.initializeDimensions();
    this.createILSLOCInterface();
  }

  initializeDimensions() {
    // Load and apply window state
    const defaultState = { left: 250, top: 150, width: 900, height: 700 };
    const windowState = loadWindowState('ilsloc', this.ilslocWindow, defaultState);
    applyWindowState(this.ilslocWindow, windowState);
  }

  createILSLOCInterface() {
    // Clear existing content
    this.ilslocContent.style.margin = '0';
    this.ilslocContent.style.padding = '0';
    this.ilslocContent.style.width = '100%';
    this.ilslocContent.style.height = '100%';

    this.ilslocContent.innerHTML = `
      <div style="display: flex; height: 100%; width: 100%; flex-direction: column; background: #0a0a0a;">
        <!-- Top Row: VOR Indicator and ILS Info -->
        <div style="display: flex; flex: 0 0 auto; min-height: 250px; border-bottom: 2px solid #333; background: #1a1a1a;">
          <!-- VOR Indicator - EVEN BIGGER -->
          <div style="flex: 0 0 350px; padding: 10px; display: flex; flex-direction: column; align-items: center; border-right: 2px solid #333;">
            <div style="color: #ccc; font-size: 13px; margin-bottom: 6px; font-weight: bold;">VOR</div>
            <svg id="ils-instrument-svg" style="width: 100%; height: 220px;"></svg>
          </div>
          
          <!-- ILS Info -->
          <div style="flex: 1; padding: 8px; display: flex; flex-direction: column;">
            <div style="color: #ccc; font-size: 13px; margin-bottom: 4px; font-weight: bold;">INFO</div>
            <div id="ils-output-box" style="background: #0a0a0a; border: 1px solid #555; padding: 6px; margin-bottom: 6px; color: #0f0; font-family: monospace; font-size: 11px; min-height: 40px; max-height: 80px; overflow-y: auto;">Output: Ready</div>
            <div style="display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 8px; color: white; font-size: 10px;">
              <div>
                <label style="display: block; margin-bottom: 1px; color: #aaa; font-size: 9px;">RWY:</label>
                <select id="ils-runway-name" style="width: 100%; padding: 2px 3px; background: #0a0a0a; color: white; border: 1px solid #555; border-radius: 1px; font-size: 10px;">
                  <option value="">Select...</option>
                </select>
              </div>
              
              <div>
                <label style="display: block; margin-bottom: 1px; color: #aaa; font-size: 9px;">DA:</label>
                <input type="number" id="ils-decision-alt" value="" placeholder="200" style="width: 100%; padding: 2px 3px; background: #0a0a0a; color: white; border: 1px solid #555; border-radius: 1px; font-size: 10px;">
              </div>
              
              <div>
                <label style="display: block; margin-bottom: 1px; color: #aaa; font-size: 9px;">CRS:</label>
                <input type="number" id="ils-course" min="0" max="359" value="" placeholder="270" style="width: 100%; padding: 2px 3px; background: #0a0a0a; color: white; border: 1px solid #555; border-radius: 1px; font-size: 10px;">
              </div>
              
              <div>
                <label style="display: block; margin-bottom: 1px; color: #aaa; font-size: 9px;">GS:</label>
                <input type="number" id="ils-gs-angle" min="1" max="10" step="0.1" value="3.0" placeholder="3.0" style="width: 100%; padding: 2px 3px; background: #0a0a0a; color: white; border: 1px solid #555; border-radius: 1px; font-size: 10px;">
              </div>
            </div>
          </div>
        </div>
        
        <!-- Bottom Row: LOC and GS Charts - MAXIMIZED -->
        <div style="display: flex; flex: 1; min-height: 0;">
          <!-- LOC -->
          <div style="flex: 1; border-right: 1px solid #333; padding: 5px; display: flex; flex-direction: column;">
            <div style="color: #ccc; font-size: 13px; margin-bottom: 4px; font-weight: bold; text-align: center;">LOC</div>
            <svg id="ils-localizer-svg" style="flex: 1; width: 100%;"></svg>
          </div>
          
          <!-- GS -->
          <div style="flex: 1; padding: 5px; display: flex; flex-direction: column;">
            <div style="color: #ccc; font-size: 13px; margin-bottom: 4px; font-weight: bold; text-align: center;">GS</div>
            <svg id="ils-glideslope-svg" style="flex: 1; width: 100%;"></svg>
          </div>
        </div>
      </div>
    `;

    // Get SVG elements
    this.instrumentSvg = document.getElementById('ils-instrument-svg');
    this.localizerSvg = document.getElementById('ils-localizer-svg');
    this.glideslopeSvg = document.getElementById('ils-glideslope-svg');

    this.setupZoomAndPan();

    // Setup controls
    this.setupILSControls();

    // Initial draw
    setTimeout(() => this.updateAllDisplays(), 100);
  }

  setupILSControls() {
    const runwayNameInput = document.getElementById('ils-runway-name');
    const decisionAltInput = document.getElementById('ils-decision-alt');
    const courseInput = document.getElementById('ils-course');
    const gsAngleInput = document.getElementById('ils-gs-angle');

    this.decisionAltitude = 200;
    this.locFrequency = '';
    this.runwayName = '';

    // Try to auto-populate from selected aircraft in sidebar
    if (window.selectedAircraftCallsign && window.lastAircraftData && window.lastAircraftData[window.selectedAircraftCallsign]) {
      this.selectedAircraft = window.selectedAircraftCallsign;
      this.autoPopulateRunwayData();
    }

    // Populate runway dropdown from arriving airport
    this.populateRunwayDropdown();

    // Event listeners for inputs
    runwayNameInput?.addEventListener('change', (e) => {
      this.runwayName = e.target.value;
      this.onRunwaySelected(e.target.value);
      this.updateAllDisplays();
    });

    decisionAltInput?.addEventListener('input', (e) => {
      this.decisionAltitude = parseFloat(e.target.value) || 200;
      this.updateAllDisplays();
    });

    courseInput?.addEventListener('input', (e) => {
      this.selectedRunway.heading = parseFloat(e.target.value) || 90;
      this.updateAllDisplays();
    });

    gsAngleInput?.addEventListener('input', (e) => {
      this.selectedRunway.glideslopeAngle = parseFloat(e.target.value) || 3.0;
      this.updateAllDisplays();
    });

    // Initial display update
    this.updateAllDisplays();
  }

  populateRunwayDropdown() {
    const runwaySelect = document.getElementById('ils-runway-name');
    if (!runwaySelect || !window.airportList) return;

    // Get arriving airport from flight plan
    let arrivingAirport = null;
    if (this.selectedAircraft && window.lastAircraftData && window.lastAircraftData[this.selectedAircraft]) {
      const aircraft = window.lastAircraftData[this.selectedAircraft];
      const flightPlan = aircraft.flightplan || aircraft.flightPlan;
      if (flightPlan && flightPlan.arrival) {
        arrivingAirport = window.airportList.find(a => a.icao === flightPlan.arrival || a.name === flightPlan.arrival);
      }
    }

    // Clear and populate dropdown
    runwaySelect.innerHTML = '<option value="">Select...</option>';
    if (arrivingAirport && arrivingAirport.runways) {
      arrivingAirport.runways.forEach(rwy => {
        const option = document.createElement('option');
        option.value = rwy.name;
        option.textContent = rwy.name;
        option.dataset.heading = rwy.heading || 0;
        option.dataset.gsAngle = rwy.glideslopeAngle || 3.0;
        if (rwy.ils && rwy.ils.locFreq) {
          option.dataset.locFreq = rwy.ils.locFreq;
        }
        runwaySelect.appendChild(option);
      });
    }
  }

  onRunwaySelected(runwayName) {
    const runwaySelect = document.getElementById('ils-runway-name');
    const freqSelect = document.getElementById('ils-loc-freq');
    const courseInput = document.getElementById('ils-course');
    const gsAngleInput = document.getElementById('ils-gs-angle');

    if (!runwaySelect || !runwayName) return;

    const selectedOption = Array.from(runwaySelect.options).find(opt => opt.value === runwayName);
    if (selectedOption) {
      // Set course from runway heading
      const heading = parseFloat(selectedOption.dataset.heading) || 0;
      if (courseInput) courseInput.value = heading;
      this.selectedRunway.heading = heading;

      // Set glideslope angle from runway (default 3.0)
      const gsAngle = parseFloat(selectedOption.dataset.gsAngle) || 3.0;
      if (gsAngleInput) gsAngleInput.value = gsAngle;
      this.selectedRunway.glideslopeAngle = gsAngle;

      // Get LOC frequency from runway ILS data
      const locFreq = selectedOption.dataset.locFreq;
      if (locFreq) {
        this.locFrequency = locFreq;
      }
      // Attempt to locate locNodes on the selected runway (if provided in data)
      try {
        let foundNodes = null;
        if (window.airportList && Array.isArray(window.airportList)) {
          for (const ap of window.airportList) {
            if (!ap || !ap.runways) continue;
            for (const rwy of ap.runways) {
              if (!rwy) continue;
              if (rwy.name === runwayName || (rwy.aliases && rwy.aliases.includes(runwayName))) {
                // support runway-level locNodes or ils.sides[].nodes
                if (Array.isArray(rwy.locNodes)) { foundNodes = rwy.locNodes; break; }
                if (rwy.ils && rwy.ils.sides) {
                  // try to match a side alias (e.g., '25L')
                  const sides = rwy.ils.sides || {};
                  for (const sideKey of Object.keys(sides)) {
                    const s = sides[sideKey];
                    if (s && Array.isArray(s.nodes)) { foundNodes = s.nodes; break; }
                  }
                }
              }
            }
            if (foundNodes) break;
          }
        }
        this.selectedRunway.nodes = Array.isArray(foundNodes) ? foundNodes : [];
      } catch (e) { this.selectedRunway.nodes = []; }
    }
  }

  autoPopulateRunwayData() {
    if (!this.selectedAircraft || !window.lastAircraftData || !window.airportList) return;

    const aircraft = window.lastAircraftData[this.selectedAircraft];
    if (!aircraft) return;

    // Find closest airport with runways
    let closestAirport = null;
    let minDist = Infinity;
    for (const airport of window.airportList) {
      if (airport.runways && airport.runways.length > 0) {
        const dx = aircraft.position.x - airport.px;
        const dy = aircraft.position.y - airport.py;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < minDist) {
          minDist = dist;
          closestAirport = airport;
        }
      }
    }

    if (closestAirport && closestAirport.runways) {
      // Find runway closest to aircraft heading
      let bestRunway = null;
      let minHeadingDiff = Infinity;
      for (const runway of closestAirport.runways) {
        if (runway.heading !== undefined) {
          const headingDiff = Math.abs(aircraft.heading - runway.heading);
          if (headingDiff < minHeadingDiff) {
            minHeadingDiff = headingDiff;
            bestRunway = runway;
          }
        }
      }

      if (bestRunway) {
        // Populate form fields
        const courseInput = document.getElementById('ils-course');
        const runwayNameInput = document.getElementById('ils-runway-name');

        if (courseInput) courseInput.value = bestRunway.heading || 90;
        if (runwayNameInput && bestRunway.name) runwayNameInput.value = bestRunway.name;

        this.selectedRunway = {
          position: {
            x: bestRunway.position?.x || bestRunway.ilsPos?.x || closestAirport.px,
            y: bestRunway.position?.y || bestRunway.ilsPos?.y || closestAirport.py
          },
          heading: bestRunway.heading || 90,
          elevation: bestRunway.elevation || 0,
          glideslopeAngle: 3.0
        };
      }
    }
  }

  updateAllDisplays() {
    const status = document.getElementById('ils-status');

    // Try to get selected aircraft from sidebar
    if (window.selectedAircraftCallsign && window.lastAircraftData && window.lastAircraftData[window.selectedAircraftCallsign]) {
      this.selectedAircraft = window.selectedAircraftCallsign;
    }

    if (!this.selectedAircraft || !window.lastAircraftData || !window.lastAircraftData[this.selectedAircraft]) {
      // Show basic info without aircraft
      if (status) {
        status.innerHTML = `
          <div style="margin-bottom: 8px;"><strong>Aircraft:</strong> None selected</div>
          <div style="margin-bottom: 8px;"><strong>Elevation:</strong> ${Math.round(this.selectedRunway.elevation / this.ilsSystem.STUDS_PER_FT)} ft | <strong>Glideslope:</strong> ${this.selectedRunway.glideslopeAngle}°</div>
          <div style="color: #888; margin-top: 8px;">Select an aircraft in the sidebar to see ILS guidance</div>
        `;
      }

      // Draw empty VOR/ILS displays
      if (this.instrumentSvg) {
        this.ilsSystem.drawILSInstrument(this.instrumentSvg,
          { localizerDots: 0, glideslopeDots: 0, distance: 0 },
          this.selectedRunway.heading, 0, 0, '', '', ''
        );
      }
      if (this.localizerSvg) {
        this.ilsSystem.drawLocalizerMap(this.localizerSvg,
          { localizerDots: 0, alongTrack: 0, crossTrack: 0 },
          this.selectedRunway.heading
        );
      }
      if (this.glideslopeSvg) {
        this.ilsSystem.drawGlideslopeMap(this.glideslopeSvg,
          { glideslopeDots: 0, alongTrack: 0, aircraftAltitude: 0, idealAltitude: 0 },
          this.selectedRunway.glideslopeAngle,
          this.selectedRunway.elevation / this.ilsSystem.STUDS_PER_FT
        );
      }
      return;
    }

    const aircraft = window.lastAircraftData[this.selectedAircraft];

    // Calculate deviations
    const deviations = this.ilsSystem.calculateDeviations(aircraft, this.selectedRunway);

    // Update status with outputs
    if (status) {
      status.innerHTML = `
        <div style="margin-bottom: 8px;"><strong>Aircraft:</strong> ${this.selectedAircraft} (${aircraft.playerName || 'Unknown'})</div>
        <div style="margin-bottom: 8px;"><strong>Elevation:</strong> ${Math.round(this.selectedRunway.elevation / this.ilsSystem.STUDS_PER_FT)} ft | <strong>Glideslope:</strong> ${this.selectedRunway.glideslopeAngle}°</div>
        <div style="margin-bottom: 4px;"><strong>Localizer:</strong> ${deviations.localizerDots.toFixed(2)} dots | <strong>Glideslope:</strong> ${deviations.glideslopeDots.toFixed(2)} dots</div>
        <div style="margin-bottom: 4px;"><strong>Distance:</strong> ${deviations.distance.toFixed(2)} NM | <strong>Along Track:</strong> ${deviations.alongTrack.toFixed(2)} NM</div>
        <div style="margin-bottom: 4px;"><strong>Cross Track:</strong> ${(deviations.crossTrack * 6076.12).toFixed(0)} ft | <strong>Altitude:</strong> ${deviations.aircraftAltitude.toFixed(0)} ft</div>
        <div><strong>Altitude Error:</strong> ${deviations.altitudeError.toFixed(0)} ft (${deviations.altitudeError > 0 ? 'HIGH' : 'LOW'})</div>
      `;
    }

    // Draw all displays
    if (this.instrumentSvg) {
      this.ilsSystem.drawILSInstrument(
        this.instrumentSvg,
        deviations,
        this.selectedRunway.heading,
        aircraft.heading || 0,
        deviations.distance,
        this.selectedRunway.heading.toFixed(0),
        aircraft.heading ? aircraft.heading.toFixed(0) : '',
        deviations.distance ? deviations.distance.toFixed(1) : ''
      );
    }

    if (this.localizerSvg) {
      // expose any runway loc nodes to the visualization system
      try { this.ilsSystem.currentNodes = Array.isArray(this.selectedRunway.nodes) ? this.selectedRunway.nodes : null; } catch (e) { this.ilsSystem.currentNodes = null; }
      this.ilsSystem.drawLocalizerMap(
        this.localizerSvg,
        deviations,
        this.selectedRunway.heading
      );
    }

    if (this.glideslopeSvg) {
      this.ilsSystem.drawGlideslopeMap(
        this.glideslopeSvg,
        deviations,
        this.selectedRunway.glideslopeAngle,
        this.selectedRunway.elevation / this.ilsSystem.STUDS_PER_FT
      );
    }
  }

  setupZoomAndPan() {
    // Localizer Zoom/Pan
    if (this.localizerSvg) {
      let isDragging = false;
      let lastX = 0;

      this.localizerSvg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const zoomFactor = e.deltaY > 0 ? 1.1 : 0.9;
        const range = this.ilsSystem.locMaxDist - this.ilsSystem.locMinDist;
        const newRange = range * zoomFactor;
        const center = (this.ilsSystem.locMaxDist + this.ilsSystem.locMinDist) / 2;

        this.ilsSystem.locMinDist = center - newRange / 2;
        this.ilsSystem.locMaxDist = center + newRange / 2;
        this.updateAllDisplays();
      });

      this.localizerSvg.addEventListener('mousedown', (e) => {
        isDragging = true;
        lastX = e.clientX;
      });

      window.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        const deltaX = e.clientX - lastX;
        lastX = e.clientX;

        const width = this.localizerSvg.clientWidth;
        const range = this.ilsSystem.locMaxDist - this.ilsSystem.locMinDist;
        const shift = (deltaX / width) * range;

        this.ilsSystem.locMinDist -= shift;
        this.ilsSystem.locMaxDist -= shift;
        this.updateAllDisplays();
      });

      window.addEventListener('mouseup', () => {
        isDragging = false;
      });
    }

    // Glideslope Zoom/Pan
    if (this.glideslopeSvg) {
      let isDragging = false;
      let lastX = 0;

      this.glideslopeSvg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const zoomFactor = e.deltaY > 0 ? 1.1 : 0.9;
        const range = this.ilsSystem.gsMaxDist - this.ilsSystem.gsMinDist;
        const newRange = range * zoomFactor;

        // Get mouse position relative to SVG
        const rect = this.glideslopeSvg.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const svgWidth = rect.width;

        // Calculate distance at mouse position (accounting for margins)
        const margin = 40; // left margin
        const rightMargin = 70;
        const chartWidth = svgWidth - margin - rightMargin;
        const mouseRatio = Math.max(0, Math.min(1, (mouseX - margin) / chartWidth));
        const mouseDistance = this.ilsSystem.gsMinDist + mouseRatio * range;

        // Zoom around mouse position
        const leftPortion = mouseDistance - this.ilsSystem.gsMinDist;
        const rightPortion = this.ilsSystem.gsMaxDist - mouseDistance;

        this.ilsSystem.gsMinDist = mouseDistance - (leftPortion * zoomFactor);
        this.ilsSystem.gsMaxDist = mouseDistance + (rightPortion * zoomFactor);

        this.updateAllDisplays();
      });

      this.glideslopeSvg.addEventListener('mousedown', (e) => {
        isDragging = true;
        lastX = e.clientX;
      });

      window.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        const deltaX = e.clientX - lastX;
        lastX = e.clientX;

        const width = this.glideslopeSvg.clientWidth;
        const range = this.ilsSystem.gsMaxDist - this.ilsSystem.gsMinDist;
        const shift = (deltaX / width) * range;

        this.ilsSystem.gsMinDist -= shift;
        this.ilsSystem.gsMaxDist -= shift;
        this.updateAllDisplays();
      });

      window.addEventListener('mouseup', () => {
        isDragging = false;
      });
    }
  }

  setupEventListeners() {
    if (this.closeButton) {
      this.closeButton.addEventListener("click", () => this.hideILSLOC());
    }

    if (this.popoutButton) {
      this.popoutButton.addEventListener("click", () => this.openILSLOCInNewWindow());
    }

    if (this.ilslocTab) {
      this.ilslocTab.addEventListener("click", () => {
        if (this.ilslocWindow.classList.contains("hidden")) {
          this.showILSLOC();
        } else {
          this.hideILSLOC();
        }
        bringWindowToFront(this.ilslocWindow);
      });
    }

    // Bring window to front when clicked anywhere on it
    if (this.ilslocWindow) {
      this.ilslocWindow.addEventListener('mousedown', () => {
        bringWindowToFront(this.ilslocWindow);
      });
    }

    this.setupDragAndResize();
  }

  setupDragAndResize() {
    // Dragging functionality
    this.ilslocHeader.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.initialDragX = e.clientX - this.ilslocWindow.offsetLeft;
      this.initialDragY = e.clientY - this.ilslocWindow.offsetTop;
    });

    document.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        let newLeft = e.clientX - this.initialDragX;
        let newTop = e.clientY - this.initialDragY;

        const sidebarWidth = 150;
        newLeft = Math.max(sidebarWidth, Math.min(newLeft, window.innerWidth - this.ilslocWindow.offsetWidth));
        newTop = Math.max(0, Math.min(newTop, window.innerHeight - this.ilslocWindow.offsetHeight));

        this.ilslocWindow.style.left = `${newLeft}px`;
        this.ilslocWindow.style.top = `${newTop}px`;
      }
    });

    document.addEventListener('mouseup', () => {
      if (this.isDragging) {
        saveWindowState('ilsloc', this.ilslocWindow);
      }
      this.isDragging = false;
    });

    // Resizing functionality
    this.resizeHandles.forEach(handle => {
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.isResizing = true;
        const rect = this.ilslocWindow.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = rect.width;
        const startHeight = rect.height;
        const startLeft = rect.left;
        const startTop = rect.top;
        const handleClass = handle.className.replace('resize-handle ', '');

        const doResize = (e) => {
          if (!this.isResizing) return;

          const deltaX = e.clientX - startX;
          const deltaY = e.clientY - startY;

          let newWidth = startWidth;
          let newHeight = startHeight;
          let newLeft = startLeft;
          let newTop = startTop;

          // Handle width changes
          if (handleClass.includes('right')) {
            newWidth = Math.max(600, startWidth + deltaX);
          } else if (handleClass.includes('left')) {
            newWidth = Math.max(600, startWidth - deltaX);
            newLeft = startLeft + deltaX;
          }

          // Handle height changes
          if (handleClass.includes('bottom')) {
            newHeight = Math.max(400, startHeight + deltaY);
          } else if (handleClass.includes('top')) {
            newHeight = Math.max(400, startHeight - deltaY);
            newTop = startTop + deltaY;
          }

          this.ilslocWindow.style.width = newWidth + 'px';
          this.ilslocWindow.style.height = newHeight + 'px';
          this.ilslocWindow.style.left = newLeft + 'px';
          this.ilslocWindow.style.top = newTop + 'px';

          // Refresh displays on resize
          this.updateAllDisplays();
        };

        const stopResize = () => {
          this.isResizing = false;
          saveWindowState('ilsloc', this.ilslocWindow);
          try { ensureMapInvalidate(); } catch (e) { }
          document.removeEventListener('mousemove', doResize);
          document.removeEventListener('mouseup', stopResize);
        };

        document.addEventListener('mousemove', doResize);
        document.addEventListener('mouseup', stopResize);
      });
    });
  }

  openILSLOCInNewWindow() {
    const ilslocData = JSON.stringify({
      airport: this.selectedAirport,
      runway: this.selectedRunway,
      chart: this.selectedChart
    });
    const newWin = window.open('/24Pilot/ilsloc', 'ILSLOCWindow', 'width=600,height=700');

    if (newWin) {
      newWin.addEventListener('load', () => {
        newWin.localStorage.setItem("ilslocData", ilslocData);
      });
      this.hideILSLOC();
    }
  }

  loadStateFromStorage() {
    const savedData = localStorage.getItem("ilslocData");
    const isVisible = localStorage.getItem("ilslocVisible") === "true";

    if (savedData) {
      try {
        const data = JSON.parse(savedData);
        this.selectedAirport = data.airport;
        this.selectedRunway = data.runway;
        this.selectedChart = data.chart;
        this.savedApproachData = {
          glideslopeAngle: data.glideslopeAngle,
          decisionAltitude: data.decisionAltitude,
          ilsFrequency: data.ilsFrequency,
          course: data.course
        };

        // Will populate form after interface is created
        setTimeout(() => this.populateFormFromSaved(), 100);
      } catch (e) {
        console.warn("Failed to load ILS/LOC data:", e);
      }
    }

    if (isVisible) {
      this.updateILSLOCVisibility(true);
    }
  }

  populateFormFromSaved() {
    if (this.selectedAirport) {
      const airportSelect = document.getElementById('ilsloc-airport');
      if (airportSelect) {
        airportSelect.value = this.selectedAirport;
        this.populateRunways();

        if (this.selectedRunway) {
          setTimeout(() => {
            const runwaySelect = document.getElementById('ilsloc-runway');
            if (runwaySelect) {
              runwaySelect.value = this.selectedRunway;
              this.populateCharts();
              this.updateRunwayInfo();

              if (this.selectedChart) {
                setTimeout(() => {
                  const chartSelect = document.getElementById('ilsloc-chart');
                  if (chartSelect) {
                    chartSelect.value = this.selectedChart;
                  }

                  // Restore approach parameters
                  if (this.savedApproachData) {
                    const glideslopeInput = document.getElementById('glideslope-angle');
                    const decisionAltInput = document.getElementById('decision-altitude');
                    const ilsFreqInput = document.getElementById('ils-frequency');
                    const courseInput = document.getElementById('approach-course');

                    if (glideslopeInput && this.savedApproachData.glideslopeAngle) {
                      glideslopeInput.value = this.savedApproachData.glideslopeAngle;
                    }
                    if (decisionAltInput && this.savedApproachData.decisionAltitude) {
                      decisionAltInput.value = this.savedApproachData.decisionAltitude;
                    }
                    if (ilsFreqInput && this.savedApproachData.ilsFrequency) {
                      ilsFreqInput.value = this.savedApproachData.ilsFrequency;
                    }
                    if (courseInput && this.savedApproachData.course) {
                      courseInput.value = this.savedApproachData.course;
                    }
                  }

                  this.drawDisplays();
                }, 50);
              } else {
                this.drawDisplays();
              }
            }
          }, 50);
        }
      }
    }
  }

  saveStateToStorage() {
    const glideslopeAngle = document.getElementById('glideslope-angle')?.value;
    const decisionAlt = document.getElementById('decision-altitude')?.value;
    const ilsFreq = document.getElementById('ils-frequency')?.value;
    const course = document.getElementById('approach-course')?.value;

    const data = {
      airport: this.selectedAirport,
      runway: this.selectedRunway,
      chart: this.selectedChart,
      glideslopeAngle: glideslopeAngle,
      decisionAltitude: decisionAlt,
      ilsFrequency: ilsFreq,
      course: course
    };
    localStorage.setItem("ilslocData", JSON.stringify(data));
  }

  showILSLOC() {
    this.updateILSLOCVisibility(true);
  }

  updateILSLOCVisibility(isVisible) {
    if (isVisible) {
      this.ilslocWindow.classList.remove("hidden");
      this.ilslocTab.classList.add("tab-active");
      bringWindowToFront(this.ilslocWindow);
      localStorage.setItem("ilslocVisible", "true");
    } else {
      this.ilslocWindow.classList.add("hidden");
      this.ilslocTab.classList.remove("tab-active");
      localStorage.setItem("ilslocVisible", "false");
    }
  }

  hideILSLOC() {
    this.ilslocWindow.classList.add("hidden");
    this.ilslocTab.classList.remove("tab-active");
    localStorage.setItem("ilslocVisible", "false");
  }

  // Method to refresh aircraft data when new data comes in
  updateAircraftData() {
    if (this.ilslocContent && !this.ilslocWindow.classList.contains("hidden")) {
      if (this.selectedAircraft) {
        this.updateAllDisplays();
      }
    }
  }
}

let vnasManager;
let flightPlanManager;
let ilslocManager;
let navManager;

map.scrollWheelZoom.enable();
map.dragging.enable();

function formatConstraint(value, unit = "") {
  if (value == null) return "—";
  if (typeof value === "number") return `${value} ${unit}`;
  if (typeof value !== "object") return "—";

  const hasMin = value.min !== undefined;
  const hasMax = value.max !== undefined;
  const hasExact = value.exact !== undefined;

  if (hasExact) return `${value.exact} ${unit}`;
  if (hasMin && hasMax) return `${value.min}–${value.max} ${unit}`;
  if (hasMin) return `≥ ${value.min} ${unit}`;
  if (hasMax) return `≤ ${value.max} ${unit}`;

  return "—";
}

// Aircraft sidebar management
class AircraftSidebarManager {
  constructor() {
    this.sidebar = document.getElementById('aircraft-sidebar');
    this.aircraftList = document.getElementById('aircraft-list');
    this.aircraftCount = document.getElementById('aircraft-count');
    this.aircraft = new Map();
    this.selectedAircraft = null;

    // Add close button event listener
    /*const closeButton = document.getElementById('close-aircraft-sidebar');
    if (closeButton) {
      closeButton.addEventListener('click', () => {
        this.hide();
        // Remove active state from aircraft tab
        const aircraftTab = document.getElementById('aircraft-tab');
        if (aircraftTab) {
          aircraftTab.classList.remove('tab-active');
        }
      });
    }*/
  }

  show() {
    this.sidebar.classList.remove('hidden');
  }

  hide() {
    this.sidebar.classList.add('hidden');
  }

  toggle() {
    this.sidebar.classList.toggle('hidden');
  }

  updateAircraftData(aircraftData) {
    // Store currently selected aircraft before clearing
    const previouslySelected = localStorage.getItem('selectedAircraft');

    // Clear existing aircraft
    this.aircraft.clear();

    // Clear section containers
    const groundContainer = document.getElementById('ground-aircraft');
    const airContainer = document.getElementById('air-aircraft');
    if (groundContainer) groundContainer.innerHTML = '';
    if (airContainer) airContainer.innerHTML = '';

    // Categorize aircraft by ground/air status
    const groundAircraft = [];
    const airAircraft = [];

    Object.entries(aircraftData).forEach(([callsign, data]) => {
      this.aircraft.set(callsign, data);
      const isOnGround = this.isAircraftOnGround(data);

      if (isOnGround) {
        groundAircraft.push([callsign, data]);
      } else {
        airAircraft.push([callsign, data]);
      }
    });

    // Add aircraft to their respective sections
    groundAircraft.forEach(([callsign, data]) => {
      this.createAircraftItem(callsign, data, 'ground-aircraft');
    });

    airAircraft.forEach(([callsign, data]) => {
      this.createAircraftItem(callsign, data, 'air-aircraft');
    });

    this.updateAircraftCount(groundAircraft.length, airAircraft.length);

    // Restore selection if the previously selected aircraft still exists
    if (previouslySelected && aircraftData[previouslySelected]) {
      this.restoreSelection(previouslySelected);
    }
  }

  isAircraftOnGround(aircraft) {
    if (!aircraft) return false;
    if (typeof aircraft.onGround === 'boolean') return aircraft.onGround;
    const stage = String(aircraft.stage || aircraft.state || aircraft.phase || '').toLowerCase();
    if (stage.includes('ground')) return true;
    if (stage.includes('air')) return false;
    const status = String(aircraft.status || '').toLowerCase();
    if (status.includes('ground')) return true;
    const altitude = Number(aircraft.altitude ?? aircraft.alt ?? aircraft.barometricAltitude ?? aircraft.gpsAltitude ?? 9999);
    const groundspeed = Number(aircraft.groundspeed ?? aircraft.groundSpeed ?? aircraft.gs ?? aircraft.speed ?? 9999);
    const vs = Number(aircraft.verticalSpeed ?? aircraft.vs ?? 0);
    const cleanAlt = Number.isFinite(altitude) ? altitude : 9999;
    const cleanGs = Number.isFinite(groundspeed) ? groundspeed : 9999;
    if (cleanAlt < 80 && cleanGs < 50) return true;
    if (cleanAlt < 40 && Math.abs(vs) < 1) return true;
    return false;
  }

  createAircraftItem(callsign, aircraftData, containerId = 'aircraft-list') {
    const item = document.createElement('div');
    item.className = 'aircraft-item flight-card-wrapper';
    item.setAttribute('data-callsign', callsign);

    // Basic derived fields and safe fallbacks
    const shortType = aircraftNames[aircraftData.type || aircraftData.aircraftType] || aircraftData.type || aircraftData.aircraftType || '';
    const variant = aircraftData.airline || aircraftData.operator || aircraftData.variant || '';
    const pilot = aircraftData.playerName || aircraftData.pilot || '';
    const imageSrc = aircraftData.image || aircraftData.photo || aircraftData.thumb || aircraftData.thumbnail || '/unified/images/placeholder-aircraft.png';
    const progress = Number(aircraftData.progress || aircraftData.flightProgress || 0) || 0; // 0-100
    const depIcao = (aircraftData.departure || aircraftData.dep || '').toUpperCase() || '---';
    const arrIcao = (aircraftData.arrival || aircraftData.arr || aircraftData.dest || '').toUpperCase() || '---';
    const gate = aircraftData.gate || aircraftData.depGate || '-';
    const depTime = aircraftData.depTime || aircraftData.departureTime || '--:--';
    const eta = aircraftData.eta || aircraftData.arrivalTime || '--:--';
    const nmRemaining = aircraftData.nmRemaining || aircraftData.distanceRemaining || '--';
    const timeRemaining = aircraftData.timeRemaining || aircraftData.remainingTime || '--:--';
    const phase = aircraftData.phase || aircraftData.stage || aircraftData.state || '';

    // Ensure percent clamp
    const pct = Math.max(0, Math.min(100, Math.round(progress)));

    // Preserve small ground indicator
    const isOnGround = aircraftData.isOnGround || aircraftData.onGround || false;
    const groundIndicator = isOnGround ? '<div class="ground-indicator small">GND</div>' : '';

    item.innerHTML = `
      ${groundIndicator}
      <div class="flight-card">
        <div class="flight-card-header">
          <div class="hdr-col hdr-callsign">CALLSIGN<div class="hdr-val">${callsign}</div></div>
          <div class="hdr-col hdr-aircraft">AIRCRAFT<div class="hdr-val">${shortType}</div></div>
          <div class="hdr-col hdr-variant">VARIANT<div class="hdr-val">${variant}</div></div>
        </div>

        <div class="flight-card-image">
          <img src="${imageSrc}" alt="${shortType}" />
        </div>

        <div class="flight-card-progress">
          <div class="progress-track">
            <div class="progress-fill" style="width: ${pct}%;"></div>
            <div class="progress-plane" style="left: calc(${pct}% - 12px);">✈️</div>
          </div>
        </div>

        <div class="flight-card-footer">
          <div class="footer-block footer-left">
            <div class="footer-label">${depIcao}</div>
            <div class="footer-sub">GATE ${gate}, ${depTime} UTC</div>
          </div>
          <div class="footer-block footer-center">
            <div class="footer-label big">${pct}%</div>
            <div class="footer-sub">${nmRemaining} nm · ${timeRemaining}</div>
            <div class="footer-sub">${phase}</div>
          </div>
          <div class="footer-block footer-right">
            <div class="footer-label">${arrIcao}</div>
            <div class="footer-sub">ETA ${eta} UTC</div>
          </div>
        </div>
      </div>
    `;

    // Click handler
    item.addEventListener('click', () => {
      this.selectAircraft(callsign, aircraftData);
    });

    // Append to the specified container
    const container = document.getElementById(containerId);
    if (container) {
      container.appendChild(item);
    } else {
      // Fallback to the old aircraftList if container not found
      this.aircraftList.appendChild(item);
    }
  }

  selectAircraft(callsign, aircraftData) {
    // If clicking the same aircraft that's already selected, deselect it
    if (this.selectedAircraft === callsign) {
      this.clearSelection();
      return;
    }

    // Remove previous selection
    document.querySelectorAll('.aircraft-item.selected').forEach(item => {
      item.classList.remove('selected');
    });

    // Add selection to clicked aircraft
    const element = document.querySelector(`[data-callsign="${callsign}"]`);
    if (element) {
      element.classList.add('selected');
      this.selectedAircraft = callsign;

      // Store the selected aircraft in localStorage for persistence
      localStorage.setItem('selectedAircraft', callsign);

      // Store the selected aircraft data for reference
      window.selectedAircraftFromSidebar = {
        callsign: callsign,
        data: aircraftData
      };

      // Populate flightplan if it exists
      if (window.flightPlanManager) {
        // Clear ALL fields for new aircraft
        const fpRoute = document.getElementById('fp-route');
        const fpArriving = document.getElementById('fp-arriving');
        const fpDeparting = document.getElementById('fp-departing');
        const fpFlightLevel = document.getElementById('fp-flightlevel');
        const fpCallsign = document.getElementById('fp-callsign');

        if (fpRoute) {
          fpRoute.value = '';
          console.log('Cleared route field');
        }
        if (fpArriving) {
          fpArriving.value = '';
          console.log('Cleared arriving field');
        }
        if (fpDeparting) {
          fpDeparting.value = '';
          console.log('Cleared departing field');
        }
        if (fpFlightLevel) {
          fpFlightLevel.value = '';
          console.log('Cleared flight level field');
        }
        if (fpCallsign) {
          fpCallsign.value = '';
          console.log('Cleared callsign field');
        }

        // Store reference to last aircraft data globally for dropdown population
        if (!window.lastAircraftData) {
          window.lastAircraftData = {};
        }
        window.lastAircraftData[callsign] = aircraftData;

        // Rebuild the dropdowns to ensure the aircraft is in the list
        window.flightPlanManager.populateAircraftDropdowns(true);

        const fpAircraftSelect = document.getElementById('fp-aircraft');
        const fpIngameCallsignSelect = document.getElementById('fp-ingamecallsign');
        const fpIngameNameSelect = document.getElementById('fp-ingamename');

        console.log('Populating flight plan with aircraft data:', {
          callsign,
          type: aircraftData.type || aircraftData.aircraftType,
          playerName: aircraftData.playerName || aircraftData.pilot
        });

        // Set ingame callsign first
        if (fpIngameCallsignSelect && callsign) {
          fpIngameCallsignSelect.value = callsign;
          console.log('Set ingame callsign:', callsign);
        }

        // Set aircraft type - need to find the ICAO code from aircraftNames
        if (fpAircraftSelect) {
          const aircraftType = aircraftData.type || aircraftData.aircraftType;
          if (aircraftType) {
            // aircraftType might be the full name or the ICAO code
            // First try to find if it's already an ICAO code in the options
            let matchingOption = Array.from(fpAircraftSelect.options).find(opt =>
              opt.value === aircraftType
            );

            // If not found, try to find by matching the full name
            if (!matchingOption && window.aircraftNames) {
              const icaoCode = window.aircraftNames[aircraftType] || aircraftType;
              matchingOption = Array.from(fpAircraftSelect.options).find(opt =>
                opt.value === icaoCode
              );
            }

            if (matchingOption) {
              fpAircraftSelect.value = matchingOption.value;
              console.log('Set aircraft type:', matchingOption.value);
            } else {
              console.warn('Could not find aircraft type in dropdown:', aircraftType);
            }
          }
        }

        // Set player name
        const playerName = aircraftData.playerName || aircraftData.pilot;
        if (fpIngameNameSelect && playerName) {
          fpIngameNameSelect.value = playerName;
          console.log('Set player name:', playerName);
        }

        // Mark that user selected aircraft so it doesn't get overwritten
        window.flightPlanManager.userSelectedAircraft = true;

        // Apply persistent highlight when selection originates from the sidebar
        setAircraftHighlight(callsign, true);
      }

      // Don't trigger flight sidebar or marker click - just keep selection state
      console.log(`Aircraft ${callsign} selected from sidebar and populated in flightplan`);
    }
  }

  updateAircraftCount(groundCount = 0, airCount = 0) {
    const totalCount = groundCount + airCount;
    this.aircraftCount.textContent = `${totalCount} aircraft${totalCount !== 1 ? 's' : ''}`;

    // Update section counts
    const groundCountElement = document.getElementById('ground-count');
    const airCountElement = document.getElementById('air-count');

    if (groundCountElement) {
      groundCountElement.textContent = groundCount;
    }
    if (airCountElement) {
      airCountElement.textContent = airCount;
    }
  }

  getSelectedAircraft() {
    return this.selectedAircraft;
  }

  restoreSelection(callsign) {
    const element = document.querySelector(`[data-callsign="${callsign}"]`);
    if (element) {
      element.classList.add('selected');
      this.selectedAircraft = callsign;
      console.log(`Restored selection for aircraft ${callsign}`);
    }
  }

  clearSelection() {
    document.querySelectorAll('.aircraft-item.selected').forEach(item => {
      item.classList.remove('selected');
    });
    this.selectedAircraft = null;
    window.selectedAircraftFromSidebar = null;
    localStorage.removeItem('selectedAircraft');
    try { stopFollowingAircraft(); } catch (e) { }
  }
}

// Initialize aircraft sidebar manager
const aircraftSidebarManager = new AircraftSidebarManager();

// Function to render aircraft in sidebar
function renderAircraftSidebar(aircraftData) {
  aircraftSidebarManager.updateAircraftData(aircraftData);
}

// Users sidebar management
class UsersSidebarManager {
  constructor() {
    this.sidebar = document.getElementById('users-sidebar');
    this.usersList = document.getElementById('users-list');
    this.usersCount = document.getElementById('users-count');
    this.groundPilotsList = document.getElementById('ground-pilots-list');
    this.airbornePilotsList = document.getElementById('airborne-pilots-list');
    this.groundPilotsCount = document.getElementById('ground-pilots-count');
    this.airbornePilotsCount = document.getElementById('airborne-pilots-count');
    this.selectedUser = null;

    // Add close button event listener
    const closeButton = document.getElementById('close-users-sidebar');
    if (closeButton) {
      closeButton.addEventListener('click', () => {
        this.hide();
        // Remove tab-active from all tabs when closing
        document.querySelectorAll('.tab.tab-active').forEach(tab => {
          tab.classList.remove('tab-active');
        });
      });
    }

    // Load previously selected user from localStorage
    const savedUser = localStorage.getItem('selectedUser');
    if (savedUser) {
      this.selectedUser = savedUser;
    }
  }

  show() {
    this.sidebar.classList.remove('hidden');
  }

  hide() {
    this.sidebar.classList.add('hidden');
  }

  toggle() {
    this.sidebar.classList.toggle('hidden');
  }

  updateUsersData(aircraftData, controllersData) {
    const controllers = [];
    const pilots = [];

    // Process controllers - handle both array and object formats
    let controllersArray = [];
    if (Array.isArray(controllersData)) {
      controllersArray = controllersData;
    } else if (controllersData && typeof controllersData === 'object') {
      // Convert object to array with username as property
      controllersArray = Object.entries(controllersData).map(([username, data]) => ({
        ...data,
        username: username,
        callsign: data.callsign || data.position || username
      }));
    }

    controllersArray.forEach(controller => {
      // Only include active/online controllers
      if (controller && (controller.callsign || controller.position) && (controller.active || controller.online)) {
        controllers.push({
          callsign: controller.callsign || controller.position,
          username: controller.username || controller.playerName || 'Unknown',
          type: 'controller',
          frequency: controller.frequency || 'N/A',
          position: controller.position || controller.callsign
        });
      }
    });

    // Process pilots from aircraft data
    // Aircraft data can be either an array or an object keyed by callsign
    let aircraftArray = [];
    if (Array.isArray(aircraftData)) {
      aircraftArray = aircraftData;
    } else if (aircraftData && typeof aircraftData === 'object') {
      // Convert object to array with callsign as property
      aircraftArray = Object.entries(aircraftData).map(([callsign, data]) => ({
        ...data,
        callsign: callsign
      }));
    }

    aircraftArray.forEach(aircraft => {
      if (aircraft && aircraft.callsign) {
        // Use isOnGround property from data
        const isOnGround = aircraft.isOnGround || aircraft.onGround || false;
        pilots.push({
          callsign: aircraft.callsign,
          username: aircraft.playerName || aircraft.pilot || 'Unknown',
          type: 'pilot',
          altitude: Math.round(aircraft.altitude || 0),
          verticalSpeed: Math.round(aircraft.verticalSpeed || 0),
          groundspeed: Math.round(aircraft.groundspeed || 0),
          isOnGround: isOnGround,
          pilot: aircraft.playerName || aircraft.pilot || 'Unknown'
        });
      }
    });

    // Sort alphabetically
    controllers.sort((a, b) => a.callsign.localeCompare(b.callsign));
    pilots.sort((a, b) => a.callsign.localeCompare(b.callsign));

    // Update UI
    this.renderPilots(pilots);
    this.updateCounts(pilots.length);
  }

  renderControllers(controllers) {
    // Skip if controllers list element doesn't exist (removed from UI)
    if (!this.controllersList) return;

    this.controllersList.innerHTML = '';
    controllers.forEach(controller => {
      const userItem = this.createControllerElement(controller);
      this.controllersList.appendChild(userItem);
    });
  }

  renderPilots(pilots) {
    if (!this.groundPilotsList || !this.airbornePilotsList) return;

    this.groundPilotsList.innerHTML = '';
    this.airbornePilotsList.innerHTML = '';

    const groundPilots = [];
    const airbornePilots = [];

    pilots.forEach(pilot => {
      if (pilot.isOnGround) {
        groundPilots.push(pilot);
      } else {
        airbornePilots.push(pilot);
      }
    });

    groundPilots.forEach(pilot => {
      const userItem = this.createPilotElement(pilot);
      this.groundPilotsList.appendChild(userItem);
    });

    airbornePilots.forEach(pilot => {
      const userItem = this.createPilotElement(pilot);
      this.airbornePilotsList.appendChild(userItem);
    });

    // Update section counts
    if (this.groundPilotsCount) {
      this.groundPilotsCount.textContent = groundPilots.length;
    }
    if (this.airbornePilotsCount) {
      this.airbornePilotsCount.textContent = airbornePilots.length;
    }
  }

  createControllerElement(controller) {
    const div = document.createElement('div');
    div.className = 'user-item';
    div.dataset.callsign = controller.callsign;
    div.dataset.username = controller.username;
    div.dataset.type = 'controller';

    if (this.selectedUser === controller.callsign) {
      div.classList.add('selected');
    }

    div.innerHTML = `
      <div class="user-callsign">
        ${controller.callsign}
      </div>
      <div class="user-details">
        <div class="user-detail-row">
          <div class="user-detail-item">
            <span class="user-detail-label">User:</span>
            <span class="user-detail-value">${controller.username}</span>
          </div>
        </div>
        <div class="user-detail-row">
          <div class="user-detail-item">
            <span class="user-detail-label">Position:</span>
            <span class="user-detail-value">${controller.position}</span>
          </div>
        </div>
        <div class="user-detail-row">
          <div class="user-detail-item">
            <span class="user-detail-label">Freq:</span>
            <span class="user-detail-value">${controller.frequency}</span>
          </div>
        </div>
      </div>
    `;

    div.addEventListener('click', () => {
      this.selectUser(controller.callsign, controller.username);
    });

    return div;
  }

  createPilotElement(pilot) {
    const div = document.createElement('div');
    div.className = 'user-item';
    div.dataset.callsign = pilot.callsign;
    div.dataset.username = pilot.username;
    div.dataset.type = 'pilot';

    if (this.selectedUser === pilot.callsign) {
      div.classList.add('selected');
    }

    const groundClass = pilot.isOnGround ? 'ground-indicator' : 'ground-indicator airborne';
    const groundText = pilot.isOnGround ? 'On Ground' : 'Airborne';
    const vsSymbol = pilot.verticalSpeed > 0 ? '↑' : pilot.verticalSpeed < 0 ? '↓' : '→';

    div.innerHTML = `
      <div class="user-callsign">
        <span class="${groundClass}" title="${groundText}"></span>
        ${pilot.callsign}
      </div>
      <div class="user-details">
        <div class="user-detail-row">
          <div class="user-detail-item">
            <span class="user-detail-label">Alt:</span>
            <span class="user-detail-value">${pilot.altitude} ft</span>
          </div>
          <div class="user-detail-item">
            <span class="user-detail-label">VS:</span>
            <span class="user-detail-value">${vsSymbol} ${Math.abs(pilot.verticalSpeed)} fpm</span>
          </div>
        </div>
        <div class="user-detail-row">
          <div class="user-detail-item">
            <span class="user-detail-label">GS:</span>
            <span class="user-detail-value">${pilot.groundspeed} kt</span>
          </div>
        </div>
      </div>
    `;

    div.addEventListener('click', () => {
      this.selectUser(pilot.callsign, pilot.username);
    });

    return div;
  }

  updateCounts(pilotsCount) {
    this.usersCount.textContent = `${pilotsCount} aircraft`;
  }

  selectUser(callsign, username) {
    // If clicking the same user that's already selected, deselect and stop following
    if (this.selectedUser === callsign) {
      this.clearSelection();
      return;
    }

    // Remove previous selection
    document.querySelectorAll('.user-item.selected').forEach(item => {
      item.classList.remove('selected');
    });

    // Add selection to clicked item
    const selectedItem = document.querySelector(`.user-item[data-callsign="${callsign}"]`);
    if (selectedItem) {
      selectedItem.classList.add('selected');
    }

    this.selectedUser = callsign;
    localStorage.setItem('selectedUser', callsign);
    if (username) {
      localStorage.setItem('selectedUsername', username);
    }

    // Center map and highlight marker if this is a pilot (aircraft)
    if (window.lastAircraftData && window.lastAircraftData[callsign]) {
      const ac = window.lastAircraftData[callsign];
      if (ac.position) {
        const [lat, lng] = apiPositionToLatLng(ac.position.x, ac.position.y);
        // Center the map on the selected aircraft and start following
        map.setView([lat, lng], map.getZoom(), { animate: true });
        // Start following: center continuously as updates arrive
        startFollowingAircraft(callsign);
        // Highlight the marker (sidebar selection) via central helper
        setAircraftHighlight(callsign, true);
      }
    }

    // Trigger flight plan form population if FlightPlanManager exists
    if (typeof flightPlanManager !== 'undefined' && flightPlanManager.populateFromSelectedUser) {
      flightPlanManager.populateFromSelectedUser(callsign, username);
    }
  }

  clearSelection() {
    document.querySelectorAll('.user-item.selected').forEach(item => {
      item.classList.remove('selected');
    });
    this.selectedUser = null;
    localStorage.removeItem('selectedUser');
    localStorage.removeItem('selectedUsername');
    // stop following when user clears selection
    try { stopFollowingAircraft(); } catch (e) { }
  }
}

// Initialize users sidebar manager
const usersSidebarManager = new UsersSidebarManager();

// Universal function to close all sidebars and remove active states
function closeAllSidebars() {
  // Close all sidebars
  const sidebars = [
    document.getElementById('users-sidebar'),
    document.getElementById('flight-sidebar'),
    document.getElementById('airport-sidebar'),
    document.getElementById('aircraft-sidebar')
  ];

  sidebars.forEach(sidebar => {
    if (sidebar && !sidebar.classList.contains('hidden')) {
      sidebar.classList.add('hidden');
    }
  });

  // Remove all tab-active classes
  document.querySelectorAll('.tab.tab-active').forEach(tab => {
    tab.classList.remove('tab-active');
  });
}

// Add users tab click handler
document.addEventListener('DOMContentLoaded', function () {
  const usersTab = document.getElementById('users-list-tab');
  if (usersTab) {
    usersTab.addEventListener('click', () => {
      // Close all other sidebars first
      const wasHidden = document.getElementById('users-sidebar').classList.contains('hidden');
      closeAllSidebars();

      // Toggle this sidebar
      if (wasHidden) {
        usersSidebarManager.show();
        usersTab.classList.add('tab-active');
      }
    });
  }
});

// Initialize sidebar manager - now handled by universal sidebar manager
// const sidebarManager = new SidebarManager();

// Tab switching functionality for Documents and OFP pages
document.addEventListener('DOMContentLoaded', function () {
  const tabButtons = document.querySelectorAll('.tab-button');
  const tabPanels = document.querySelectorAll('.tab-panel');

  tabButtons.forEach(button => {
    button.addEventListener('click', function () {
      const targetTab = this.getAttribute('data-tab');

      // Remove active class from all buttons and panels
      tabButtons.forEach(btn => btn.classList.remove('active'));
      tabPanels.forEach(panel => panel.classList.remove('active'));

      // Add active class to clicked button and corresponding panel
      this.classList.add('active');
      const targetPanel = document.getElementById(targetTab);
      if (targetPanel) {
        targetPanel.classList.add('active');
      }
    });
  });
});

async function loadChangelog() {
  const res = await fetch("/api/changelog");
  const data = await res.json();

  // Check last seen version
  const lastSeen = localStorage.getItem("changelogVersion");
  if (lastSeen === data.version) return; // Already seen, don't show again

  // Save new version as seen
  localStorage.setItem("changelogVersion", data.version);

  // Fill modal content
  document.getElementById("version").textContent = "Changelog " + data.version;
  document.getElementById("discordLink").href = data.support.discord;
  document.getElementById("donateLink").href = data.support.donate;
  document.getElementById("notes").innerHTML =
    data.notes.map(n => `<li>${n}</li>`).join("");

  // Show modal
  document.getElementById("changelogModal").style.display = "flex";
}

window.addEventListener("DOMContentLoaded", () => {
  document.getElementById("closeChangelog").onclick = () => {
    document.getElementById("changelogModal").style.display = "none";
  };
});

// Run on page load
window.addEventListener("DOMContentLoaded", loadChangelog);


document.addEventListener('DOMContentLoaded', function () {
  const collapsibleHeaders = document.querySelectorAll('.sidebar-section-header.collapsible');

  collapsibleHeaders.forEach(header => {
    header.addEventListener('click', function () {
      const sectionName = this.getAttribute('data-section');
      const content = document.getElementById(`${sectionName}-content`);

      this.classList.toggle('collapsed');

      content.classList.toggle('collapsed');

      const isCollapsed = content.classList.contains('collapsed');
      localStorage.setItem(`sidebar-${sectionName}`, isCollapsed ? 'collapsed' : 'expanded');
    });
  });

  ['universal', 'pilot', 'controller', 'ground'].forEach(section => {
    const savedState = localStorage.getItem(`sidebar-${section}`);

    if (savedState === 'collapsed') {
      const content = document.getElementById(`${section}-content`);
      const header = document.querySelector(`[data-section="${section}"]`);

      if (content && header) {
        content.classList.add('collapsed');
        header.classList.add('collapsed');
      }
    }
  });
});

/**
 * Airspace Polygon Management System
 * Allows defining airspace boundaries as polygons with hover interactions
 */

/**
 * Add an airspace polygon to the map
 * @param {Object} airspace - Airspace definition
 * @param {string} airspace.name - Name of the airspace
 * @param {Array} airspace.coordinates - Array of [px, py] pixel coordinates
 * @param {string} airspace.color - Fill color (optional, default #4a90e2)
 * @param {number} airspace.opacity - Fill opacity (optional, default 0.1)
 */
function addAirspacePolygon(airspace) {
  if (!airspace || !airspace.coordinates || airspace.coordinates.length < 3) {
    console.warn('Invalid airspace polygon:', airspace);
    return null;
  }

  // Convert pixel coordinates to lat/lng
  const latLngs = airspace.coordinates.map(([px, py]) => {
    return waypointPositionToLatLng(px, py);
  });

  // Create polygon with touching border styling (0.5px weight)
  const polygon = L.polygon(latLngs, {
    color: airspace.borderColor || '#ffffff',
    weight: 0.5, // Half-width so touching polygons appear as full 1px border
    fillColor: airspace.color || '#4a90e2',
    fillOpacity: airspace.opacity || 0.1,
    opacity: 0.8
  });

  // Hover callback without darkening/restyling the airspace boundary zone
  polygon.on('mouseover', function (e) {
    if (airspace.onHover) {
      airspace.onHover(e, airspace);
    }
  });

  polygon.addTo(map);

  // Store reference
  airspacePolygonLayers.push({
    layer: polygon,
    data: airspace
  });

  return polygon;
}

/**
 * Clear all airspace polygons from the map
 */
function clearAirspacePolygons() {
  airspacePolygonLayers.forEach(({ layer }) => {
    map.removeLayer(layer);
  });
  airspacePolygonLayers = [];
}

/**
 * Load airspace polygons from input
 * Expected format: Array of airspace objects or JSON string
 * Example:
 * [
 *   {
 *     "name": "TERMINAL_AREA_1",
 *     "coordinates": [[1000, 2000], [1500, 2000], [1500, 2500], [1000, 2500]],
 *     "color": "#ff0000",
 *     "opacity": 0.15
 *   }
 * ]
 */
function loadAirspacePolygons(input) {
  try {
    const airspaces = typeof input === 'string' ? JSON.parse(input) : input;

    if (!Array.isArray(airspaces)) {
      console.error('Airspace input must be an array');
      return;
    }

    clearAirspacePolygons();

    airspaces.forEach(airspace => {
      addAirspacePolygon(airspace);
    });

    console.log(`Loaded ${airspaces.length} airspace polygon(s)`);
  } catch (error) {
    console.error('Error loading airspace polygons:', error);
  }
}

/**
 * Calculate the distance between two points (waypoints) in studs
 * @param {Object} pointA - Point with coordinates {x, y}
 * @param {Object} pointB - Point with coordinates {x, y}
 * @returns {number} Distance in studs
 */
function calculateSegmentDistance(pointA, pointB) {
  if (!pointA || !pointB || typeof pointA.x === 'undefined' || typeof pointA.y === 'undefined' ||
    typeof pointB.x === 'undefined' || typeof pointB.y === 'undefined') {
    console.warn('Invalid points provided to calculateSegmentDistance', pointA, pointB);
    return 0;
  }
  const dx = pointB.x - pointA.x;
  const dy = pointB.y - pointA.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Convert studs to nautical miles
 * @param {number} studs - Distance in studs
 * @returns {number} Distance in nautical miles
 */
function studsToNauticalMiles(studs) {
  // 3307.14286 studs = 1 Nautical Mile (from header comments)
  return studs / 3307.14286;
}

/**
 * Convert studs to meters
 * @param {number} studs - Distance in studs
 * @returns {number} Distance in meters
 */
function studsToMeters(studs) {
  // 1 stud = 0.56 metres (from header comments)
  return studs * 0.56;
}

/**
 * Convert nautical miles to studs
 * @param {number} nm - Distance in nautical miles
 * @returns {number} Distance in studs
 */
function nauticalMilesToStuds(nm) {
  return nm * 3307.14286;
}

/**
 * Convert meters to studs
 * @param {number} meters - Distance in meters
 * @returns {number} Distance in studs
 */
function metersToStuds(meters) {
  return meters / 0.56;
}

/**
 * Calculate total distance for a route with segments
 * @param {Array} routeSegments - Array of route segments, each with:
 *   - waypoints: Array of {x, y} waypoints
 *   OR
 *   - length: Predefined length in meters or NM
 *   - lengthUnit: 'meters' or 'NM' (default: studs)
 * @returns {Object} Object with totalDistanceStuds, totalDistanceNM, totalDistanceMeters
 */
function calculateRouteDistance(routeSegments) {
  if (!Array.isArray(routeSegments)) {
    console.warn('Invalid routeSegments provided to calculateRouteDistance');
    return { totalDistanceStuds: 0, totalDistanceNM: 0, totalDistanceMeters: 0 };
  }

  let totalDistanceStuds = 0;

  for (const segment of routeSegments) {
    if (!segment) continue;

    // If segment has predefined length
    if (typeof segment.length !== 'undefined') {
      const unit = segment.lengthUnit || 'studs';
      let segmentStuds = segment.length;

      if (unit === 'meters') {
        segmentStuds = metersToStuds(segment.length);
      } else if (unit === 'NM' || unit === 'nm') {
        segmentStuds = nauticalMilesToStuds(segment.length);
      }

      totalDistanceStuds += segmentStuds;
    }
    // If segment has waypoints array, calculate from waypoints
    else if (Array.isArray(segment.waypoints) && segment.waypoints.length >= 2) {
      for (let i = 0; i < segment.waypoints.length - 1; i++) {
        const distance = calculateSegmentDistance(segment.waypoints[i], segment.waypoints[i + 1]);
        totalDistanceStuds += distance;
      }
    }
    // If segment has start and end points
    else if (segment.start && segment.end) {
      totalDistanceStuds += calculateSegmentDistance(segment.start, segment.end);
    }
  }

  return {
    totalDistanceStuds: totalDistanceStuds,
    totalDistanceNM: studsToNauticalMiles(totalDistanceStuds),
    totalDistanceMeters: studsToMeters(totalDistanceStuds)
  };
}

/**
 * Calculate remaining distance from current position to destination
 * @param {Object} currentPosition - Current position {x, y}
 * @param {Array} routeSegments - Array of route segments (same format as calculateRouteDistance)
 * @param {number} currentSegmentIndex - Index of the current segment in the route
 * @returns {Object} Object with remainingDistanceStuds, remainingDistanceNM, remainingDistanceMeters
 */
function calculateRemainingDistance(currentPosition, routeSegments, currentSegmentIndex = 0) {
  if (!currentPosition || !Array.isArray(routeSegments)) {
    console.warn('Invalid parameters provided to calculateRemainingDistance');
    return { remainingDistanceStuds: 0, remainingDistanceNM: 0, remainingDistanceMeters: 0 };
  }

  let remainingDistanceStuds = 0;

  // Add distance from current position to the next waypoint in current segment
  if (currentSegmentIndex < routeSegments.length) {
    const currentSegment = routeSegments[currentSegmentIndex];

    if (currentSegment) {
      // Find next waypoint in current segment
      let nextWaypoint = null;

      if (Array.isArray(currentSegment.waypoints) && currentSegment.waypoints.length > 0) {
        // Find closest waypoint ahead
        nextWaypoint = currentSegment.waypoints[currentSegment.waypoints.length - 1]; // Default to last waypoint

        // Add remaining distance in current segment from current position
        remainingDistanceStuds += calculateSegmentDistance(currentPosition, nextWaypoint);

        // Add remaining waypoints in current segment
        for (let i = currentSegment.waypoints.indexOf(nextWaypoint);
          i < currentSegment.waypoints.length - 1; i++) {
          remainingDistanceStuds += calculateSegmentDistance(
            currentSegment.waypoints[i],
            currentSegment.waypoints[i + 1]
          );
        }
      } else if (currentSegment.end) {
        nextWaypoint = currentSegment.end;
        remainingDistanceStuds += calculateSegmentDistance(currentPosition, nextWaypoint);
      }
    }
  }

  // Add all remaining segments after current segment
  for (let i = currentSegmentIndex + 1; i < routeSegments.length; i++) {
    const segment = routeSegments[i];
    if (!segment) continue;

    if (typeof segment.length !== 'undefined') {
      const unit = segment.lengthUnit || 'studs';
      let segmentStuds = segment.length;

      if (unit === 'meters') {
        segmentStuds = metersToStuds(segment.length);
      } else if (unit === 'NM' || unit === 'nm') {
        segmentStuds = nauticalMilesToStuds(segment.length);
      }

      remainingDistanceStuds += segmentStuds;
    } else if (Array.isArray(segment.waypoints)) {
      for (let j = 0; j < segment.waypoints.length - 1; j++) {
        remainingDistanceStuds += calculateSegmentDistance(
          segment.waypoints[j],
          segment.waypoints[j + 1]
        );
      }
    } else if (segment.start && segment.end) {
      remainingDistanceStuds += calculateSegmentDistance(segment.start, segment.end);
    }
  }

  return {
    remainingDistanceStuds: remainingDistanceStuds,
    remainingDistanceNM: studsToNauticalMiles(remainingDistanceStuds),
    remainingDistanceMeters: studsToMeters(remainingDistanceStuds)
  };
}

/**
 * Calculate time for a segment given length and speed
 * @param {number} length - Segment length in studs
 * @param {number|Function} speedFunction - Speed in knots (constant) or function(distance) returning knots
 * @param {number} numSteps - Number of integration steps for variable speed (default: 10)
 * @returns {number} Time in seconds
 */
function calculateSegmentTime(length, speedFunction, numSteps = 10) {
  if (length <= 0) return 0;

  // Convert knots to studs per second: 1 knot = 0.5442765 studs/sec
  const knotsToStudsPerSec = 0.5442765;

  // If speedFunction is a constant number
  if (typeof speedFunction === 'number') {
    const speedStudsPerSec = speedFunction * knotsToStudsPerSec;
    return length / speedStudsPerSec;
  }

  // If speedFunction is a function, use trapezoidal integration
  if (typeof speedFunction === 'function') {
    const dx = length / numSteps;
    let totalTime = 0;

    for (let i = 0; i < numSteps; i++) {
      const x1 = i * dx;
      const x2 = (i + 1) * dx;

      const speed1Knots = speedFunction(x1);
      const speed2Knots = speedFunction(x2);

      const speed1StudsPerSec = speed1Knots * knotsToStudsPerSec;
      const speed2StudsPerSec = speed2Knots * knotsToStudsPerSec;

      // Trapezoidal rule: time = integral of (1/v) dx
      // Approximation: dt = dx / avg_speed
      const avgSpeed = (speed1StudsPerSec + speed2StudsPerSec) / 2;
      const dt = dx / avgSpeed;

      totalTime += dt;
    }

    return totalTime;
  }

  console.warn('Invalid speedFunction provided to calculateSegmentTime');
  return 0;
}

/**
 * Calculate total flight time for a route
 * @param {Array} routeSegments - Array of route segments, each with:
 *   - length: Length in studs (or use waypoints to calculate)
 *   - waypoints: Array of waypoints {x, y}
 *   - speed: Speed in knots (constant) or function(distance) returning knots
 *   - speedProfile: Object with phase-based speeds { climb, cruise, descent, taxi }
 *   - phase: Flight phase ('climb', 'cruise', 'descent', 'taxi')
 * @returns {Object} Object with totalTimeSeconds, totalTimeMinutes, totalTimeHours
 */
function calculateRouteTime(routeSegments) {
  if (!Array.isArray(routeSegments)) {
    console.warn('Invalid routeSegments provided to calculateRouteTime');
    return { totalTimeSeconds: 0, totalTimeMinutes: 0, totalTimeHours: 0 };
  }

  let totalTimeSeconds = 0;

  for (const segment of routeSegments) {
    if (!segment) continue;

    // Calculate segment length
    let segmentLength = 0;
    if (typeof segment.length !== 'undefined') {
      const unit = segment.lengthUnit || 'studs';
      segmentLength = segment.length;

      if (unit === 'meters') {
        segmentLength = metersToStuds(segment.length);
      } else if (unit === 'NM' || unit === 'nm') {
        segmentLength = nauticalMilesToStuds(segment.length);
      }
    } else if (Array.isArray(segment.waypoints)) {
      for (let i = 0; i < segment.waypoints.length - 1; i++) {
        segmentLength += calculateSegmentDistance(segment.waypoints[i], segment.waypoints[i + 1]);
      }
    } else if (segment.start && segment.end) {
      segmentLength = calculateSegmentDistance(segment.start, segment.end);
    }

    // Determine speed for this segment
    let speed = segment.speed || 250; // Default speed 250 knots

    if (segment.speedProfile && segment.phase) {
      speed = segment.speedProfile[segment.phase] || speed;
    }

    // Calculate time for this segment
    const segmentTime = calculateSegmentTime(segmentLength, speed);
    totalTimeSeconds += segmentTime;
  }

  return {
    totalTimeSeconds: totalTimeSeconds,
    totalTimeMinutes: totalTimeSeconds / 60,
    totalTimeHours: totalTimeSeconds / 3600
  };
}

/**
 * Calculate remaining flight time from current position
 * @param {Object} currentPosition - Current position {x, y}
 * @param {Array} routeSegments - Array of route segments (same format as calculateRouteTime)
 * @param {number} currentSegmentIndex - Index of the current segment in the route
 * @returns {Object} Object with remainingTimeSeconds, remainingTimeMinutes, remainingTimeHours
 */
function calculateRemainingTime(currentPosition, routeSegments, currentSegmentIndex = 0) {
  if (!currentPosition || !Array.isArray(routeSegments)) {
    console.warn('Invalid parameters provided to calculateRemainingTime');
    return { remainingTimeSeconds: 0, remainingTimeMinutes: 0, remainingTimeHours: 0 };
  }

  let remainingTimeSeconds = 0;

  // Calculate time for remaining portion of current segment
  if (currentSegmentIndex < routeSegments.length) {
    const currentSegment = routeSegments[currentSegmentIndex];

    if (currentSegment) {
      let remainingSegmentLength = 0;
      let nextWaypoint = null;

      if (Array.isArray(currentSegment.waypoints) && currentSegment.waypoints.length > 0) {
        nextWaypoint = currentSegment.waypoints[currentSegment.waypoints.length - 1];
        remainingSegmentLength = calculateSegmentDistance(currentPosition, nextWaypoint);

        for (let i = currentSegment.waypoints.indexOf(nextWaypoint);
          i < currentSegment.waypoints.length - 1; i++) {
          remainingSegmentLength += calculateSegmentDistance(
            currentSegment.waypoints[i],
            currentSegment.waypoints[i + 1]
          );
        }
      } else if (currentSegment.end) {
        remainingSegmentLength = calculateSegmentDistance(currentPosition, currentSegment.end);
      }

      // Get speed for current segment
      let speed = currentSegment.speed || 250;
      if (currentSegment.speedProfile && currentSegment.phase) {
        speed = currentSegment.speedProfile[currentSegment.phase] || speed;
      }

      remainingTimeSeconds += calculateSegmentTime(remainingSegmentLength, speed);
    }
  }

  // Add time for all remaining segments
  for (let i = currentSegmentIndex + 1; i < routeSegments.length; i++) {
    const segment = routeSegments[i];
    if (!segment) continue;

    let segmentLength = 0;
    if (typeof segment.length !== 'undefined') {
      const unit = segment.lengthUnit || 'studs';
      segmentLength = segment.length;

      if (unit === 'meters') {
        segmentLength = metersToStuds(segment.length);
      } else if (unit === 'NM' || unit === 'nm') {
        segmentLength = nauticalMilesToStuds(segment.length);
      }
    } else if (Array.isArray(segment.waypoints)) {
      for (let j = 0; j < segment.waypoints.length - 1; j++) {
        segmentLength += calculateSegmentDistance(segment.waypoints[j], segment.waypoints[j + 1]);
      }
    } else if (segment.start && segment.end) {
      segmentLength = calculateSegmentDistance(segment.start, segment.end);
    }

    let speed = segment.speed || 250;
    if (segment.speedProfile && segment.phase) {
      speed = segment.speedProfile[segment.phase] || speed;
    }

    remainingTimeSeconds += calculateSegmentTime(segmentLength, speed);
  }

  return {
    remainingTimeSeconds: remainingTimeSeconds,
    remainingTimeMinutes: remainingTimeSeconds / 60,
    remainingTimeHours: remainingTimeSeconds / 3600
  };
}

/**
 * Calculate fuel burn for a segment
 * @param {number} segmentTime - Segment time in seconds
 * @param {number} fuelFlowRate - Fuel flow rate in kg/hour or lbs/hour
 * @returns {number} Fuel burned in same units as fuelFlowRate
 */
function calculateSegmentFuel(segmentTime, fuelFlowRate) {
  if (segmentTime <= 0 || fuelFlowRate <= 0) return 0;

  // Convert seconds to hours
  const timeHours = segmentTime / 3600;

  // Fuel = fuelFlowRate * time
  return fuelFlowRate * timeHours;
}

/**
 * Calculate total fuel required for a route
 * @param {Array} routeSegments - Array of route segments with:
 *   - length or waypoints (to calculate distance)
 *   - speed or speedProfile
 *   - phase: Flight phase ('climb', 'cruise', 'descent', 'taxi')
 * @param {Object} fuelFlowRates - Object with phase-based fuel flow rates:
 *   - climb: kg/hour or lbs/hour
 *   - cruise: kg/hour or lbs/hour
 *   - descent: kg/hour or lbs/hour
 *   - taxi: kg/hour or lbs/hour
 * @returns {Object} Object with totalFuel, fuelByPhase
 */
function calculateRouteFuel(routeSegments, fuelFlowRates) {
  if (!Array.isArray(routeSegments) || !fuelFlowRates) {
    console.warn('Invalid parameters provided to calculateRouteFuel');
    return { totalFuel: 0, fuelByPhase: {} };
  }

  let totalFuel = 0;
  const fuelByPhase = {
    climb: 0,
    cruise: 0,
    descent: 0,
    taxi: 0
  };

  for (const segment of routeSegments) {
    if (!segment) continue;

    // Calculate segment length
    let segmentLength = 0;
    if (typeof segment.length !== 'undefined') {
      const unit = segment.lengthUnit || 'studs';
      segmentLength = segment.length;

      if (unit === 'meters') {
        segmentLength = metersToStuds(segment.length);
      } else if (unit === 'NM' || unit === 'nm') {
        segmentLength = nauticalMilesToStuds(segment.length);
      }
    } else if (Array.isArray(segment.waypoints)) {
      for (let i = 0; i < segment.waypoints.length - 1; i++) {
        segmentLength += calculateSegmentDistance(segment.waypoints[i], segment.waypoints[i + 1]);
      }
    } else if (segment.start && segment.end) {
      segmentLength = calculateSegmentDistance(segment.start, segment.end);
    }

    // Get speed for this segment
    let speed = segment.speed || 250;
    if (segment.speedProfile && segment.phase) {
      speed = segment.speedProfile[segment.phase] || speed;
    }

    // Calculate time for this segment
    const segmentTime = calculateSegmentTime(segmentLength, speed);

    // Get fuel flow rate for this phase
    const phase = segment.phase || 'cruise';
    const flowRate = fuelFlowRates[phase] || fuelFlowRates.cruise || 2000;

    // Calculate fuel for this segment
    const segmentFuel = calculateSegmentFuel(segmentTime, flowRate);

    totalFuel += segmentFuel;
    if (fuelByPhase[phase] !== undefined) {
      fuelByPhase[phase] += segmentFuel;
    }
  }

  return {
    totalFuel: totalFuel,
    fuelByPhase: fuelByPhase
  };
}

/**
 * Update aircraft fuel state
 * @param {Object} aircraft - Aircraft object with:
 *   - fuelCapacity: Maximum fuel capacity
 *   - fuelUsed: Current fuel used
 *   - currentFuel: Current fuel remaining (optional, will be calculated)
 * @param {number} fuelBurned - Amount of fuel to add to fuelUsed
 * @returns {Object} Updated aircraft object with new fuel state
 */
function updateAircraftFuel(aircraft, fuelBurned) {
  if (!aircraft || typeof aircraft.fuelCapacity === 'undefined') {
    console.warn('Invalid aircraft object provided to updateAircraftFuel');
    return aircraft;
  }

  // Initialize fuelUsed if not present
  if (typeof aircraft.fuelUsed === 'undefined') {
    aircraft.fuelUsed = 0;
  }

  // Update fuel used
  aircraft.fuelUsed += fuelBurned;

  // Calculate remaining fuel
  aircraft.currentFuel = aircraft.fuelCapacity - aircraft.fuelUsed;

  // Calculate fuel percentage
  aircraft.fuelPercentage = (aircraft.currentFuel / aircraft.fuelCapacity) * 100;

  // Check for low fuel warning
  aircraft.lowFuelWarning = aircraft.fuelPercentage < 20;
  aircraft.criticalFuelWarning = aircraft.fuelPercentage < 10;

  return aircraft;
}

/**
 * Create an aircraft fuel object template
 * @param {string} aircraftType - Type of aircraft (e.g., 'B738', 'A320', 'CRJ2')
 * @returns {Object} Aircraft fuel configuration object
 */
function createAircraftFuelConfig(aircraftType) {
  // Default fuel configurations for common aircraft types (in kg)
  const fuelConfigs = {
    // Boeing
    'B738': {
      fuelCapacity: 26020,
      fuelFlowRates: {}
    },
    'B737': {
      fuelCapacity: 26020,
      fuelFlowRates: {}
    },
    'B77W': {
      fuelCapacity: 181280,
      fuelFlowRates: {}
    },
    'B772': {
      fuelCapacity: 181280,
      fuelFlowRates: {}
    },
    'B789': {
      fuelCapacity: 126370,
      fuelFlowRates: {}
    },
    // Airbus
    'A320': {
      fuelCapacity: 27200,
      fuelFlowRates: {}
    },
    'A321': {
      fuelCapacity: 32940,
      fuelFlowRates: {}
    },
    'A359': {
      fuelCapacity: 138000,
      fuelFlowRates: {}
    },
    // Regional
    'CRJ2': {
      fuelCapacity: 5050,
      fuelFlowRates: {}
    },
    'E170': {
      fuelCapacity: 9300,
      fuelFlowRates: {}
    },
    'E190': {
      fuelCapacity: 13340,
      fuelFlowRates: {}
    },
    // Default
    'DEFAULT': {
      fuelCapacity: 20000,
      fuelFlowRates: {}
    }
  };

  const config = fuelConfigs[aircraftType] || fuelConfigs['DEFAULT'];

  return {
    fuelCapacity: config.fuelCapacity,
    fuelFlowRates: config.fuelFlowRates,
    fuelUsed: 0,
    currentFuel: config.fuelCapacity,
    fuelPercentage: 100,
    lowFuelWarning: false,
    criticalFuelWarning: false
  };
}

// Expose route calculation functions globally
window.calculateSegmentDistance = calculateSegmentDistance;
window.studsToNauticalMiles = studsToNauticalMiles;
window.studsToMeters = studsToMeters;
window.nauticalMilesToStuds = nauticalMilesToStuds;
window.metersToStuds = metersToStuds;
window.calculateRouteDistance = calculateRouteDistance;
window.calculateRemainingDistance = calculateRemainingDistance;

// Expose flight time calculation functions
window.calculateSegmentTime = calculateSegmentTime;
window.calculateRouteTime = calculateRouteTime;
window.calculateRemainingTime = calculateRemainingTime;

// Expose fuel calculation functions
window.calculateSegmentFuel = calculateSegmentFuel;
window.calculateRouteFuel = calculateRouteFuel;
window.updateAircraftFuel = updateAircraftFuel;
window.createAircraftFuelConfig = createAircraftFuelConfig;

// Expose airspace functions globally
window.addAirspacePolygon = addAirspacePolygon;
window.clearAirspacePolygons = clearAirspacePolygons;
window.loadAirspacePolygons = loadAirspacePolygons;

// --- FLIGHT SIDEBAR: collapsible sections and visibility ---
document.addEventListener('DOMContentLoaded', () => {
  // Initialize collapsible sections
  initFlightSidebarCollapsibles();

  // Close button if present
  const closeBtn = document.getElementById('close-flight-sidebar');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      try { hideFlightSidebar(); } catch (e) { document.getElementById('flight-sidebar')?.classList.add('hidden'); }
    });
  }
});

// Show sidebar when aircraft is clicked
function showFlightSidebar() {
  const sidebar = document.getElementById('flight-sidebar');
  if (!sidebar) return;
  // Positioning is handled via CSS now
  sidebar.style.display = 'block';
  sidebar.style.zIndex = '1200';
  sidebar.classList.remove('hidden');
  sidebar.setAttribute('aria-hidden', 'false');
}

// Flag to prevent immediate close after opening
let sidebarJustOpened = false;

window.openAircraftSidebar = async function openAircraftSidebar(callsign) {
  const aircraftData = window.lastAircraftData?.[callsign];
  const sidebar = document.getElementById('flight-sidebar');
  if (!aircraftData || !sidebar) return;

  selectedAircraftCallsign = callsign;
  ensureSidebarVisible(callsign);
  hideAirportSidebar();
  document.getElementById('aircraft-sidebar')?.classList.add('hidden');
  document.getElementById('users-sidebar')?.classList.add('hidden');

  const flightPlan = findFlightPlanForAircraft(callsign, aircraftData);
  await updateSidebarData(callsign, aircraftData, flightPlan);

  if (selectedAircraftCallsign !== callsign) return;

  if (window.sidebarUpdateInterval) clearInterval(window.sidebarUpdateInterval);
  window.sidebarUpdateInterval = setInterval(() => {
    const latestAircraft = window.lastAircraftData?.[callsign];
    if (!latestAircraft) return;
    const latestFlightPlan = findFlightPlanForAircraft(callsign, latestAircraft);
    updateSidebarData(callsign, latestAircraft, latestFlightPlan);
  }, 1500);
};

// Close flight sidebar when clicking outside of it (but ignore clicks on map markers/popups)
document.addEventListener('click', (e) => {
  try {
    // Skip if sidebar was just opened or if this click was part of a drag/pan
    if (sidebarJustOpened || (typeof mapIsDragging !== 'undefined' && mapIsDragging)) {
      return;
    }

    const sidebar = document.getElementById('flight-sidebar');
    if (!sidebar) return;
    if (sidebar.classList.contains('hidden')) return;

    const target = e.target;
    // Ignore clicks that occur inside the sidebar
    if (sidebar.contains(target)) return;

  // Ignore clicks inside sidebar, aircraft markers/popups, 2D/3D toggle, or 3D UI chrome
    if (target.closest && target.closest(
      '.aircraft-icon, .aircraft-popup, .leaflet-marker-icon, .leaflet-popup, ' +
      '#map-mode-control, .map-mode-control, #map-2d-follow-btn, #three-camera-modes, #three-right-pill, ' +
      '#three-layers-panel, #three-compass, #three-hud-bar, #three-flight-search, ' +
      '#three-replay-panel, #sidebar-notch, #three-map-container'
    )) return;

    // Otherwise, close the sidebar and clear selection/intervals
    const prev = selectedAircraftCallsign;
    try { hideFlightSidebar(); } catch (err) {
      sidebar.classList.add('hidden');
      sidebar.setAttribute('aria-hidden', 'true');
      sidebar.style.display = 'none';
      sidebar.style.visibility = 'hidden';
      sidebar.style.opacity = '0';
      sidebar.style.zIndex = '';
    }
    selectedAircraftCallsign = null;

    if (window.sidebarUpdateInterval) {
      clearInterval(window.sidebarUpdateInterval);
      window.sidebarUpdateInterval = null;
    }

    try {
      if (prev) {
        const polyline = aircraftTrailLayers.get(prev);
        if (polyline && typeof map !== 'undefined' && map.hasLayer && map.hasLayer(polyline)) {
          map.removeLayer(polyline);
        }
        aircraftTrailVisible.set(prev, false);
      }
    } catch (err) {
      console.warn('cleanup after sidebar close failed', err);
    }

    try { if (window.followingAircraft) stopFollowingAircraft(); } catch (e) { }
    try { setAircraftHighlight(prev, false); } catch (e) { }
  } catch (err) {
    console.warn('flight-sidebar close handler error', err);
  }
});

// Track dragging so we can distinguish drags from clicks
try {
  map.on('dragstart', () => { mapIsDragging = true; });
  map.on('dragend', () => { setTimeout(() => { mapIsDragging = false; }, 50); });
} catch (e) { }

// Refresh any open airport status popups by re-triggering the marker mouseover handler
function refreshOpenAirportPopups() {
  try {
    if (typeof map === 'undefined' || !map || !map.eachLayer) return;
    map.eachLayer(function (layer) {
      try {
        // Only consider L.Marker instances with bound popups
        if (!layer || typeof layer.getPopup !== 'function') return;
        const popup = layer.getPopup && layer.getPopup();
        if (!popup || !popup.options || popup.options.className !== 'airport-status-popup') return;
        // If popup currently open on the map, re-fire mouseover to rebuild content
        if (map.hasLayer(popup)) {
          try {
            layer.fire && layer.fire('mouseover');
          } catch (e) { }
        }
      } catch (e) { }
    });
  } catch (e) { }
}

// Perform an initial fetch and keep a global refresh with failure backoff
try {
  try { fetchControllersSnapshot(); } catch (e) { }
  if (typeof window.__GLOBAL_CONTROLLERS_REFRESH_CTRL === 'undefined') {
    window.__GLOBAL_CONTROLLERS_REFRESH_CTRL = { interval: 1000, failureCount: 0, timer: null };

    const scheduleNext = () => {
      const ctrl = window.__GLOBAL_CONTROLLERS_REFRESH_CTRL;
      if (!ctrl) return;
      ctrl.timer = setTimeout(async () => {
        try {
          // If websocket is open and we've already received a controllers
          // message from the server, avoid polling the backend and rely
          // on server push. This prevents aggressive request floods.
          let ok = false;
          if (ws && ws.readyState === WebSocket.OPEN && window.__controllersMsgReceived) {
            // mark success without issuing a fetch; slightly lengthen interval
            ok = true;
            ctrl.interval = Math.max(5000, ctrl.interval);
          } else {
            ok = await fetchControllersSnapshot();
          }
          if (ok) {
            ctrl.failureCount = 0;
            // base interval back to 1s
            ctrl.interval = 1000;
          } else {
            ctrl.failureCount = (ctrl.failureCount || 0) + 1;
            // increase pause after repeated failures
            if (ctrl.failureCount >= 3) ctrl.interval = Math.min(10000, ctrl.interval * 2);
          }
        } catch (e) {
          try { window.__GLOBAL_CONTROLLERS_REFRESH_CTRL.failureCount++; } catch (ee) { }
        }
        // schedule the next run
        try { scheduleNext(); } catch (e) { }
      }, window.__GLOBAL_CONTROLLERS_REFRESH_CTRL.interval);
    };

    scheduleNext();
  }
} catch (e) { }

// --- Hover box component (moved from hoverBox.js) ---
(function (window) {
  function createHoverBox() {
    const box = document.createElement('div');
    box.className = 'hover-box hidden';
    box.innerHTML = `
      <div class="columns">
        <div class="col left"></div>
        <div class="col center"></div>
        <div class="col right"></div>
      </div>
    `;

    document.body.appendChild(box);

    function setColumnsContent(_content) {
      const content = _content || {};
      box.querySelector('.col.left').innerHTML = content.left || '';
      box.querySelector('.col.center').innerHTML = content.center || '';
      box.querySelector('.col.right').innerHTML = content.right || '';
    }

    function showBelow(target, offset = 6) {
      if (!target || !target.getBoundingClientRect) return;
      const rect = target.getBoundingClientRect();
      box.style.left = (rect.left + window.scrollX) + 'px';
      box.style.top = (rect.bottom + window.scrollY + offset) + 'px';
      box.classList.remove('hidden');
      box.classList.add('hover-box--below');
    }

    function hide() {
      box.classList.add('hidden');
      box.classList.remove('hover-box--below');
    }

    function attachTo(selectorOrElements) {
      let els = [];
      if (typeof selectorOrElements === 'string') els = document.querySelectorAll(selectorOrElements);
      else if (selectorOrElements instanceof NodeList || Array.isArray(selectorOrElements)) els = selectorOrElements;
      else if (selectorOrElements instanceof Element) els = [selectorOrElements];
      else return;

      els.forEach(el => {
        el.addEventListener('mouseenter', () => showBelow(el));
        el.addEventListener('mouseleave', () => hide());
      });
    }

    return {
      el: box,
      showBelow,
      hide,
      setColumnsContent,
      attachTo,
    };
  }

  window.createHoverBox = createHoverBox;
})(window);

document.addEventListener('DOMContentLoaded', function () {
  try { window.navToolManager = window.navToolManager || new NavManager(); } catch (e) { console.warn('NavTool init failed', e); }
  try { window.groundVizManager = window.groundVizManager || new GroundVisualizationManager(); } catch (e) { console.warn('GroundViz init failed', e); }
  try { window.warningsManager = window.warningsManager || new WarningsManager(); } catch (e) { console.warn('Warnings init failed', e); }
  try { window.commsManager = window.commsManager || new CommsManager(); } catch (e) { console.warn('Comms init failed', e); }
  try {
    if (document.getElementById('ils-legacy-window') && document.getElementById('ils-legacy-tab')) {
      window.ilsLegacyManager = new LegacyILSManager();
    }
  } catch (e) { console.warn('Legacy ILS init failed', e); }
});

document.addEventListener('DOMContentLoaded', function () {
  const warningsTab = document.getElementById('warnings-tab');
  if (warningsTab) {
    warningsTab.addEventListener('click', function () {
      if (window.warningsManager) {
        const wasHidden = window.warningsManager.warningsWindow ? window.warningsManager.warningsWindow.classList.contains('hidden') : true;
        window.warningsManager.updateVisibility(wasHidden);
      } else {
        if (typeof window.flightPlanManager === 'object' && typeof window.flightPlanManager.updateStatus === 'function') {
          window.flightPlanManager.updateStatus('Open the Warnings tool from the sidebar.', 'info');
        }
      }
    });
  }

  const commsTab = document.getElementById('comms-tab');
  if (commsTab) {
    commsTab.addEventListener('click', function () {
      if (window.commsManager) {
        const wasHidden = window.commsManager.commsWindow ? window.commsManager.commsWindow.classList.contains('hidden') : true;
        window.commsManager.updateVisibility(!wasHidden);
        bringWindowToFront(window.commsManager.commsWindow);
      }
    });
  }
});

document.addEventListener('DOMContentLoaded', function () {
  fetch('/auth/@me', { credentials: 'include' })
    .then(function (resp) {
      if (!resp.ok) return;
      return resp.json();
    })
    .then(function (data) {
      if (data && data.user) {
        window.__user = data.user;
      }
    })
    .catch(function () {
      // Not logged in or endpoint unavailable — __user stays undefined
    });
});

window.getSelectedAircraftCallsign = function () {
  return selectedAircraftCallsign || null;
};

window.sync2DSelectedAircraft = async function sync2DSelectedAircraft(callsign, options = {}) {
  const nextCallsign = callsign || null;
  const shouldPan = options.pan !== false;

  // Clear trails & highlights for all other aircraft
  try {
    if (typeof aircraftTrailLayers !== 'undefined') {
      for (const [otherCallsign, poly] of aircraftTrailLayers.entries()) {
        if (otherCallsign !== nextCallsign) {
          if (poly && typeof map !== 'undefined' && map.hasLayer && map.hasLayer(poly)) {
            map.removeLayer(poly);
          }
          if (typeof aircraftTrailVisible !== 'undefined') {
            aircraftTrailVisible.set(otherCallsign, false);
          }
        }
      }
    }
    if (typeof aircraftMarkers !== 'undefined') {
      for (const [otherCallsign, marker] of aircraftMarkers.entries()) {
        if (otherCallsign !== nextCallsign) {
          const img = marker.getElement()?.querySelector('img');
          if (img) img.style.filter = '';
        }
      }
    }
  } catch (e) {
    console.warn('sync2DSelectedAircraft cleanup failed', e);
  }

  if (!nextCallsign) {
    selectedAircraftCallsign = null;
    try { if (window.followingAircraft) stopFollowingAircraft(); } catch (e) { }
    return;
  }

  selectedAircraftCallsign = nextCallsign;
  try { setAircraftHighlight(nextCallsign, true); } catch (e) { }

  // Show/load 2D trail for the selected aircraft
  try {
    let path = null;
    if (typeof getOrInitAircraftPath === 'function') {
      path = await getOrInitAircraftPath(nextCallsign);
    } else if (typeof fetchAircraftPath === 'function') {
      path = await fetchAircraftPath(nextCallsign);
    }
    if (typeof aircraftTrailLayers !== 'undefined' && typeof map !== 'undefined' && typeof L !== 'undefined') {
      let poly = aircraftTrailLayers.get(nextCallsign);
      if (path && path.length > 0) {
        if (poly) {
          poly.setLatLngs(path);
          if (!map.hasLayer(poly)) poly.addTo(map);
        } else {
          poly = L.polyline(path, {
            color: 'yellow',
            weight: 3,
            opacity: 0.7,
            smoothFactor: 1
          }).addTo(map);
          aircraftTrailLayers.set(nextCallsign, poly);
        }
        if (typeof aircraftTrailVisible !== 'undefined') {
          aircraftTrailVisible.set(nextCallsign, true);
        }
      } else if (poly && !map.hasLayer(poly)) {
        poly.addTo(map);
      }
    }
  } catch (e) {
    console.warn('sync2DSelectedAircraft trail load failed', e);
  }

  // Center 2D map on the selected aircraft when requested
  if (shouldPan && typeof map !== 'undefined' && typeof apiPositionToLatLng === 'function') {
    const ac = window.lastAircraftData?.[nextCallsign];
    if (ac && ac.position) {
      const [lat, lng] = apiPositionToLatLng(ac.position.x, ac.position.y);
      map.setView([lat, lng], Math.max(map.getZoom(), 3), { animate: true });
    }
  }
};

window.addEventListener('aircraftselectionchange', (e) => {
  const { callsign, source } = e.detail || {};
  if (typeof window.sync2DSelectedAircraft === 'function') {
    const shouldPan = source === 'mode-switch';
    window.sync2DSelectedAircraft(callsign || null, { pan: shouldPan });
  }
});

function initSidebarTools() {
  window.notepadManager = new NotepadManager(notifier);
  window.vnasManager = new VNASManager(notifier);
  window.flightPlanManager = new FlightPlanManager(notifier);
  window.ilslocManager = new ILSLOCManager(notifier);
  // Add any other managers that look for *-tab elements here
}

if (window.sidebarReady) {
  initSidebarTools();
} else {
  document.addEventListener('sidebar:ready', initSidebarTools, { once: true });
}

(function setupSidebarAnd3DBridge() {
  // 1. Initialize sidebar-dependent tools once components/sidebar.js finishes injecting tabs
  function initSidebarDependentTools() {
    if (typeof NotepadManager === 'function' && !window.notepadManager && typeof notifier !== 'undefined') {
      window.notepadManager = new NotepadManager(notifier);
    }
    if (typeof VNASManager === 'function' && !window.vnasManager && typeof notifier !== 'undefined') {
      window.vnasManager = new VNASManager(notifier);
    }
    if (typeof FlightPlanManager === 'function' && !window.flightPlanManager && typeof notifier !== 'undefined') {
      window.flightPlanManager = new FlightPlanManager(notifier);
    }
    if (typeof ILSLOCManager === 'function' && !window.ilslocManager && typeof notifier !== 'undefined') {
      window.ilslocManager = new ILSLOCManager(notifier);
    }
  }

  if (window.sidebarReady) {
    initSidebarDependentTools();
  } else {
    document.addEventListener('sidebar:ready', initSidebarDependentTools, { once: true });
  }

  // 2. Expose aircraft sidebar handlers globally so three-map.js can hook into them
  if (typeof openAircraftSidebar === 'function') {
    window.openAircraftSidebar = openAircraftSidebar;
  }
  if (typeof closeAircraftSidebar === 'function') {
    window.closeAircraftSidebar = closeAircraftSidebar;
  } else if (typeof hideFlightSidebar === 'function') {
    window.closeAircraftSidebar = hideFlightSidebar;
  }
  if (typeof fetchAircraftPathPoints === 'function') {
    window.fetchAircraftPathPoints = fetchAircraftPathPoints;
  }
  if (typeof map !== 'undefined') {
    window.leafletMap = map;
  }
  if (typeof apiPositionToLatLng === 'function') {
    window.apiPositionToLatLng = apiPositionToLatLng;
  }

  window.set2dLiveAircraftHidden = function (hidden) {
    const isHidden = Boolean(hidden);
    if (typeof aircraftMarkers !== 'undefined') {
      for (const marker of aircraftMarkers.values()) {
        const el = marker.getElement?.();
        if (el) el.style.display = isHidden ? 'none' : '';
        const tooltipEl = marker.getTooltip?.()?.getElement?.();
        if (tooltipEl) tooltipEl.style.display = isHidden ? 'none' : '';
      }
    }
    if (typeof aircraftTrailLayers !== 'undefined') {
      for (const layer of aircraftTrailLayers.values()) {
        if (layer && typeof layer.eachLayer === 'function') {
          layer.eachLayer(sub => {
            const subEl = sub.getElement?.();
            if (subEl) subEl.style.display = isHidden ? 'none' : '';
          });
        } else {
          const el = layer?.getElement?.();
          if (el) el.style.display = isHidden ? 'none' : '';
        }
      }
    }
  };

  // Keep window.lastAircraftData synced if index.js stores it in a local variable
  if (typeof lastAircraftData !== 'undefined' && !window.lastAircraftData) {
    window.lastAircraftData = lastAircraftData;
  }

  // Tell three-map.js to attach its hooks now that globals are exposed
  if (typeof window.syncThreeMapSidebarHooks === 'function') {
    window.syncThreeMapSidebarHooks();
  }

  // 3. When an aircraft is clicked inside #aircraft-sidebar or #users-sidebar, notify 3D map
  document.addEventListener('click', (e) => {
    const item = e.target.closest('#aircraft-list [data-callsign], #users-list [data-callsign], .aircraft-item, .user-item');
    if (!item) return;

    const callsign =
      item.dataset.callsign ||
      item.querySelector('.callsign, .aircraft-callsign, .pilot-callsign')?.textContent?.trim();

    if (callsign && typeof window.setSelectedAircraft === 'function') {
      window.setSelectedAircraft(callsign, 'sidebar');
    }
  });
})();