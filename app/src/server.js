import { app, BrowserWindow, Menu, ipcMain, net, safeStorage, globalShortcut, session, shell, WebContentsView } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import crypto from 'crypto';
import { exec } from 'child_process';
import { promisify } from 'util';
const execAsync = promisify(exec);
import express from "express";
import { initWS, sendWS, getWSStatus, latestWorldState, setOverlayWindow, reconnectWS } from './ws/24data.js';

import { OverlayController, OVERLAY_WINDOW_OPTS } from 'electron-overlay-window'

import discordrpcimport from './ipc/discord.cjs'
const { setupRPC, getStartTimestamp, setStartTimestamp } = discordrpcimport;
import { initAutopilot, startAutopilotPayload, updateAutopilotPayload, getAutopilotStatus, stopAutopilotPayload, setCurrentWaypoints, setCurrentAircraftState, getJavaWorkerStatus, initJavaWorker, checkAutopilotReadiness, getAutopilotState, setupInputPermissions } from './ipc/index.js'
import updaterimport from 'electron-updater';
const { autoUpdater } = updaterimport;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let win = null;
let authView = null;
let authSessionConfigured = false;
let finishPendingLogin = null;
let pendingLoginPromise = null;
let user_session_token;
let isLoggedIn = false;
const aircraftWindows = new Map();
let rpc = setupRPC();

export default win;

const server = express();
const SERVER_PORT = 24000;

server.use(express.static(path.join(__dirname, "../frontend")));

server.listen(SERVER_PORT, () => {
  console.log("Local Express server running on http://localhost:" + SERVER_PORT);
});

// ---- Internet connectivity -------------------------------------------------
// The reachable check is the ground truth (net.isOnline() can lag and misses
// some cases); the 'online'/'offline' app events just prompt a recheck.
const NETWORK_RECHECK_MS = 5000;
let networkOnline = null;
let networkRecheckTimer = null;
let networkFlipResolve = null;
let networkFlipPromise = null;

function getNetStatus() {
  return networkOnline === null ? 'unknown' : networkOnline ? 'online' : 'offline';
}

async function probeInternet() {
  // Quick, cache-busting request to the same host the app depends on. Any
  // HTTP response at all (even an error status) means the network path works.
  try {
    const res = await net.fetch(`${WEB_BASE_URL}/`, { method: 'GET', redirect: 'manual' });
    if (res) return true;
  } catch { /* fall through */ }
  return net.isOnline();
}

let networkProbeInFlight = null;

function refreshNetworkStatus() {
  if (networkProbeInFlight) return networkProbeInFlight;
  networkProbeInFlight = (async () => {
    const was = networkOnline;
    const now = await probeInternet();
    networkOnline = now;
    if (was !== now) {
      console.log(`[network] ${now ? 'online' : 'offline'}`);
      broadcastNetStatus();
      if (now) onNetworkBack();
    }
    if (networkFlipResolve) {
      const resolve = networkFlipResolve;
      networkFlipResolve = null;
      networkFlipPromise = null;
      resolve(now);
    }
    return now;
  })().finally(() => { networkProbeInFlight = null; });
  return networkProbeInFlight;
}

function waitForNetwork() {
  if (networkOnline) return Promise.resolve(true);
  if (!networkFlipPromise) {
    networkFlipPromise = new Promise((resolve) => { networkFlipResolve = resolve; });
  }
  return networkFlipPromise;
}

function broadcastNetStatus() {
  const payload = { status: getNetStatus(), ws: getWSStatus() };
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) {
      try { w.webContents.send('net-update', payload); } catch { /* ignore */ }
    }
  }
}

function onNetworkBack() {
  // The very first network probe runs before the main window exists (it
  // only establishes the initial online/offline state, which whenReady()
  // then acts on itself). Starting sign-in here with no window would
  // poison the single-flight login promise — see startClerkLogin().
  if (!win || win.isDestroyed()) return;
  // Reconnect the live data socket right away instead of waiting for the
  // next retry tick, resume a paused sign-in, and re-check a saved token
  // that could not be validated while offline.
  reconnectWS();
  if (win && !win.isDestroyed()) initWS(win);
  if (pendingLoginPromise && finishPendingLogin) {
    // A login attempt that died offline: retry it once we're back.
    const finish = finishPendingLogin;
    finish(new Error('offline:retry'));
    pendingLoginPromise = null;
    finishPendingLogin = null;
    startClerkLogin().catch((err) => {
      if (!String(err?.message || '').includes('offline')) {
        console.error('Reconnect Clerk login failed:', err?.message || err);
      }
    });
  } else if (!isLoggedIn && user_session_token) {
    validateToken(user_session_token).then((ok) => {
      if (ok) {
        isLoggedIn = true;
        win?.loadURL(`http://localhost:${SERVER_PORT}/index.html`);
      }
    }).catch(() => {});
  } else if (!isLoggedIn) {
    // Offline launch with no saved login: continue into sign-in now that
    // the network is back.
    startClerkLogin().catch((err) => {
      if (!String(err?.message || '').includes('offline')) {
        console.error('Post-offline Clerk login failed:', err?.message || err);
      }
    });
  }
}

const TOKEN_FILE = path.join(app.getPath('userData'), 'auth-token.json');
const WEB_BASE_URL = (process.env.FLIGHT_BASE_URL || 'https://24flight.org').replace(/\/+$/, '');

function getDesktopSessionPartition() {
  return 'persist:24flight-desktop-auth';
}

// Discord/Cloudflare return {"code":40333} ("internal network error") when an
// Electron User-Agent (`... Chrome/x Electron/y ...`) hits discord.com.
// Presenting a plain Chrome UA (matched to the bundled Chromium) avoids it.
function getChromeLikeUserAgent() {
  const chromeVersion = (process.versions.chrome || '140.0.7339.41').split('.');
  const reduced = [chromeVersion[0] || '140', '0', '0', '0'].join('.');
  const platform =
    process.platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : process.platform === 'linux'
        ? 'X11; Linux x86_64'
        : 'Windows NT 10.0; Win64; x64';
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${reduced} Safari/537.36`;
}

function configureDesktopAuthSession() {
  if (authSessionConfigured) return;
  authSessionConfigured = true;
  try {
    const ses = session.fromPartition(getDesktopSessionPartition());
    const chromeUserAgent = getChromeLikeUserAgent();
    ses.setUserAgent(chromeUserAgent);
    const chromeMajor = (process.versions.chrome || '140').split('.')[0];
    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      details.requestHeaders['User-Agent'] = chromeUserAgent;
      details.requestHeaders['sec-ch-ua'] = `"Chromium";v="${chromeMajor}", "Google Chrome";v="${chromeMajor}", "Not.A/Brand";v="99"`;
      details.requestHeaders['sec-ch-ua-mobile'] = '?0';
      details.requestHeaders['sec-ch-ua-platform'] = process.platform === 'darwin' ? '"macOS"' : process.platform === 'linux' ? '"Linux"' : '"Windows"';
      callback({ requestHeaders: details.requestHeaders });
    });
  } catch (err) {
    console.warn('Failed to configure desktop auth session user-agent:', err);
  }
}

// Height of the app titlebar (.top-bar in frontend/topbar/topbar.css,
// --titlebar-h). The Clerk view sits below it so the title, drag region, and
// minimize/maximize/close buttons stay visible and clickable during sign-in.
const TOP_BAR_HEIGHT = 40;

function layoutAuthView() {
  if (!win || win.isDestroyed() || !authView) return;
  const { width, height } = win.getContentBounds();
  authView.webContents.setZoomFactor(1);
  authView.setBounds({
    x: 0,
    y: TOP_BAR_HEIGHT,
    width,
    height: Math.max(0, height - TOP_BAR_HEIGHT),
  });
}

function destroyAuthView() {
  if (!authView) return;
  try {
    if (win && !win.isDestroyed()) {
      win.contentView.removeChildView(authView);
    }
  } catch {
    // ignore
  }
  try {
    authView.webContents.close();
  } catch {
    // ignore
  }
  authView = null;
}

function loadLocalLoginPage() {
  if (!win || win.isDestroyed()) return;
  win.loadURL(`http://localhost:${SERVER_PORT}/login.html`);
}

function normalizeLoginError(err) {
  const message = err?.message ? String(err.message) : String(err || 'Sign-in failed. Please try again.');
  if (message.startsWith('offline')) {
    return new Error('offline: no internet connection');
  }
  if (message.includes('closed by user') || message.includes('cancel')) {
    return new Error('Sign-in cancelled.');
  }
  return err instanceof Error ? err : new Error(message);
}

async function validateToken(token) {
  if (networkOnline === false) return null; // unknown — never treat offline as "invalid"
  try {
    const response = await fetch(`${WEB_BASE_URL}/oauth/@me`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        signal: AbortSignal.timeout(8000),
      }
    });
    return response.ok;
  } catch (err) {
    console.error('error validating token:', err);
    return null; // network error — unknown, distinct from a definite rejection
  }
}

async function fetchDesktopUser(pathname) {
  if (!user_session_token) return null;
  try {
    const response = await fetch(`${WEB_BASE_URL}/oauth/@me`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${user_session_token}`,
        signal: AbortSignal.timeout(8000),
      }
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (pathname === '/username') return data.username || null;
    if (pathname === '/globalname') return data.global_name || data.username || null;
    return data;
  } catch (err) {
    console.error(`Error fetching ${pathname}:`, err);
    return null;
  }
}

function saveToken(token) {
  try {
    const encrypted = safeStorage.encryptString(token);
    fs.writeFileSync(TOKEN_FILE, JSON.stringify({ token: encrypted.toString('latin1') }));
    console.log('token saved');
  } catch (err) {
    console.error('error saving token:', err);
  }
}

function getStoredToken() {
  try {
    if (!fs.existsSync(TOKEN_FILE)) {
      console.log('tokenfile doesnt exist');
      return null;
    }
    const data = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf-8'));
    const encrypted = Buffer.from(data.token, 'latin1');
    const decrypted = safeStorage.decryptString(encrypted);
    console.log('token fetched');
    return decrypted;
  } catch (err) {
    console.error('error retrieving token:', err);
    return null;
  }
}

function deleteStoredToken() {
  try {
    if (fs.existsSync(TOKEN_FILE)) {
      fs.unlinkSync(TOKEN_FILE);
    }
    user_session_token = null;
    console.log('token deleted');
  } catch (err) {
    console.error('error deleting token:', err);
  }
}

// Auto-update feed: the update manifests live in the repo root of
// 24Flight-Desktop (latest.yml / latest-mac.yml / latest-linux.yml), NOT as
// release assets. The generic provider fetches, per platform:
//   Windows -> latest.yml        (NSIS installer)
//   macOS   -> latest-mac.yml    (zip target)
//   Linux   -> latest-linux.yml  (AppImage; deb/pacman update via the
//                                 distro package manager instead)
// from the raw file on the default branch, while the installer files
// themselves still download from the Latest GitHub Release. To ship an
// update: bump the version, rebuild, upload the installers to the release,
// commit the new latest*.yml files to main, push — clients pick it up.
// Keep in sync: "build.publish" in package.json only controls what
// electron-builder bakes into app-update.yml; runtime uses this feed
// instead, with the release-base below for file downloads.
const UPDATE_MANIFEST_BASE = 'https://raw.githubusercontent.com/24FlightOrg/24Flight-Desktop/main';
const UPDATE_RELEASE_BASE = 'https://github.com/24FlightOrg/24Flight-Desktop/releases/latest/download';
function setupAutoUpdater() {
  autoUpdater.setFeedURL({
    provider: "generic",
    url: UPDATE_MANIFEST_BASE,
  });

  // The manifests name bare files ("24Flight.Setup.0.2.0-beta.exe"); the
  // generic provider would resolve them against the raw-file base, which is
  // wrong — installers live on the GitHub Release. Rewrite each resolved
  // file URL to the release download base. Absolute URLs in the manifests
  // are already handled by resolveFiles/newUrlFromBase.
  const rawManifestHost = new URL(UPDATE_MANIFEST_BASE).host;
  const patchFileUrls = (info) => {
    try {
      const files = info && (info.files || (info.path ? [{ url: info.path }] : null));
      if (!Array.isArray(files)) return info;
      for (const file of files) {
        if (!file || !file.url) continue;
        try {
          const u = new URL(file.url);
          if (u.host === rawManifestHost) {
            const name = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
            file.url = `${UPDATE_RELEASE_BASE}/${encodeURIComponent(name)}`;
          }
        } catch { /* relative or already-absolute release URL: leave it */ }
      }
      if (info.path) {
        try {
          const u = new URL(info.path);
          if (u.host === rawManifestHost) {
            const name = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
            info.path = `${UPDATE_RELEASE_BASE}/${encodeURIComponent(name)}`;
          }
        } catch { /* leave */ }
      }
    } catch { /* never break update checks over URL rewriting */ }
    return info;
  };
  autoUpdater.on('update-available', patchFileUrls);
  autoUpdater.on('update-downloaded', patchFileUrls);

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  if (!app.isPackaged) {
    autoUpdater.forceDevUpdateConfig = true;
  }

  autoUpdater.on('checking-for-update', () => {
    console.log('Checking for updates...');
  });

  autoUpdater.on('update-available', (info) => {
    console.log(`Update found! Version ${info.version} is downloading automatically...`);
  });

  autoUpdater.on('update-not-available', () => {
    console.log('Application is up to date.');
  });

  autoUpdater.on('error', (err) => {
    console.error('Error running the auto-updater: ', err);
  });

  autoUpdater.on('update-downloaded', (info) => {
    const target = win && !win.isDestroyed() ? win : undefined;
    dialog.showMessageBox(target, {
      type: 'info',
      buttons: ['Restart and Update Now', 'Later'],
      defaultId: 0,
      title: 'Update Ready!',
      message: `A new version (${info.version}) of 24Flight Desktop is ready to install.`,
      detail: 'The app will close down briefly to complete the update configuration.'
    }).then((result) => {
      if (result.response === 0) {
        autoUpdater.quitAndInstall();
      }
    });
  });

  autoUpdater.checkForUpdatesAndNotify().catch(() => {});

  setInterval(() => {
    if (networkOnline === false) return;
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }, 7200000);
}

// Hardware acceleration stays ON: the upstream 24Pilot 3D map (WebGL) is
// unusably choppy on software rendering ("GPU stall due to ReadPixels").
// The overlay window relies on transparency, not on disabled HW accel, so
// this doesn't affect it; if a future GPU driver misbehaves, opt out with
// FLIGHT_DISABLE_HW_ACCEL=1.
if (process.env.FLIGHT_DISABLE_HW_ACCEL === '1') app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  isLoggedIn = false;

  // Rewrite the app-wide UA fallback before any BrowserWindow is created so
  // Discord/Clerk requests never send the `Electron/x.y.z` token.
  app.userAgentFallback = getChromeLikeUserAgent();

  // Establish internet state before deciding anything. A quick probe (not a
  // full validation) keeps an offline launch instant.
  await refreshNetworkStatus();
  setupAutoUpdater();
  networkRecheckTimer = setInterval(() => { refreshNetworkStatus(); }, NETWORK_RECHECK_MS);
  app.on('online', () => { refreshNetworkStatus(); });
  app.on('offline', () => { refreshNetworkStatus(); });

  const storedToken = getStoredToken();

  if (storedToken) {
    console.log('found token, validating...');
    const isValid = await validateToken(storedToken);
    if (isValid) {
      user_session_token = storedToken;
      isLoggedIn = true;
      console.log('token found and checked to be valid');
    } else if (networkOnline === false) {
      // Offline: keep the saved token. The app shows the "no internet" page
      // and onNetworkBack() re-validates automatically once we're back.
      user_session_token = storedToken;
      isLoggedIn = false;
      console.log('offline — keeping saved token for later validation');
    } else {
      console.log('token invalidated, deleting');
      deleteStoredToken();
      isLoggedIn = false;
    }
  } else {
    console.log('no stored token found');
    isLoggedIn = false;
  }

  globalShortcut.register('CommandOrControl+Shift+Alt+K', () => {
    stopAutopilotPayload();
  });

  globalShortcut.register('CommandOrControl+J', () => {
    toggleOverlayInteractivity();
  });

  let windowHeight = 680;
  let windowWidth = 960;
  let filePath;

  if (networkOnline === false) {
    // No internet at launch: show the dedicated offline page instead of a
    // sign-in screen that can only fail. It auto-continues when the network
    // returns (see onNetworkBack / finishClerkLogin navigation below).
    filePath = `http://localhost:${SERVER_PORT}/offline.html`
    windowHeight = 680;
    windowWidth = 960;
  } else if (isLoggedIn) {
    filePath = `http://localhost:${SERVER_PORT}/index.html`
    windowHeight = 820;
    windowWidth = 1280;
  } else {
    filePath = `http://localhost:${SERVER_PORT}/login.html`
    windowHeight = 680;
    windowWidth = 960;
  }

  win = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    minWidth: 760,
    minHeight: 520,
    icon: path.join(process.cwd(), 'build/icons/png/1024x1024.png'),
    frame: false,
    backgroundColor: '#101114',
    webPreferences: {
      devTools: false,
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  // Keep the in-app Clerk view below the top bar and sized to the window.
  win.on('resize', () => layoutAuthView());
  win.on('restore', () => layoutAuthView());

  win.setTitle('');
  win.on('closed', () => {
    app.quit();
  });

  initWS(win);

  win.loadURL(filePath);
  Menu.setApplicationMenu(null);

  // Not signed in: go straight to Clerk inside the app (no local
  // "Continue with Discord" gate page). The local login page only
  // reappears if sign-in is cancelled or fails, as a retry screen.
  // Offline starts skip this — the offline page waits, then continues.
  if (!isLoggedIn && networkOnline !== false) {
    startClerkLogin().catch((err) => {
      console.error('Initial Clerk login failed:', err?.message || err);
    });
  }
});

ipcMain.handle('window-minimize', (event) => {
  try {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    if (senderWin && !senderWin.isDestroyed()) senderWin.minimize();
  } catch (e) {
    console.error('window-minimize error:', e);
  }
});

ipcMain.handle('window-maximize', (event) => {
  try {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    if (!senderWin || senderWin.isDestroyed()) return;
    if (senderWin.isMaximized()) {
      senderWin.unmaximize();
    } else {
      senderWin.maximize();
    }
  } catch (e) {
    console.error('window-maximize error:', e);
  }
});

ipcMain.handle('window-close', (event) => {
  try {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    if (!senderWin || senderWin.isDestroyed()) return;
    senderWin.close();
  } catch (e) {
    console.error('window-close error:', e);
  }
});

function showOfflinePage() {
  if (!win || win.isDestroyed()) return;
  win.loadURL(`http://localhost:${SERVER_PORT}/offline.html`);
}

function startClerkLogin() {
  // Never open a remote sign-in view we know cannot load.
  if (networkOnline === false) {
    return Promise.reject(new Error('offline: no internet connection'));
  }
  // No window yet (e.g. a network recheck fired during startup, before
  // whenReady() created it): reject WITHOUT caching the attempt in
  // pendingLoginPromise. Caching a dead promise here made every later
  // sign-in click replay "Main window not available" forever.
  if (!win || win.isDestroyed()) {
    return Promise.reject(new Error('Main window not available'));
  }
  // Single-flight: if a Clerk sign-in is already in progress (e.g. the
  // startup auto-login raced the fallback page's auto-retry), hand back the
  // same promise instead of cancelling the in-flight attempt — cancelling
  // reloads login.html, which retriggers the retry and loops forever.
  if (pendingLoginPromise) return pendingLoginPromise;

  pendingLoginPromise = new Promise((resolve, reject) => {
    if (!win || win.isDestroyed()) return reject(new Error('Main window not available'));

    configureDesktopAuthSession();

    authView = new WebContentsView({
      webPreferences: {
        partition: getDesktopSessionPartition(),
        nodeIntegration: false,
        contextIsolation: true,
        devTools: false,
      },
    });
    try {
      authView.webContents.setUserAgent(getChromeLikeUserAgent());
    } catch {
      // ignore
    }

    win.contentView.addChildView(authView);
    layoutAuthView();

    // One-time nonce: only accept a callback token that matches this login attempt.
    const expectedState = crypto.randomBytes(16).toString('hex');
    const loginUrl = `${WEB_BASE_URL}/oauth/login?state=${encodeURIComponent(expectedState)}`;
    authView.webContents.loadURL(loginUrl).catch(() => {
      // The remote sign-in page couldn't load (almost always: no internet).
      // Show the dedicated offline page instead of a blank error view; the
      // retry loop in onNetworkBack resumes sign-in once we're back.
      if (!finished) finishWithError(new Error('offline: no internet connection'));
    });

    let finished = false;
    let timeout = null;

    const onResize = () => layoutAuthView();
    win.on('resize', onResize);
    win.on('restore', onResize);

    const cleanup = (loadLoginPage) => {
      win.off('resize', onResize);
      win.off('restore', onResize);
      if (timeout) clearTimeout(timeout);
      timeout = null;
      finishPendingLogin = null;
      pendingLoginPromise = null;
      destroyAuthView();
      if (win && !win.isDestroyed()) {
        if (loadLoginPage) loadLocalLoginPage();
      }
    };

    const finishWithError = (err) => {
      if (finished) return;
      finished = true;
      const normalized = normalizeLoginError(err);
      if (String(normalized.message).startsWith('offline')) {
        cleanup(false);
        showOfflinePage();
      } else {
        cleanup(true);
      }
      reject(normalized);
    };

    finishPendingLogin = finishWithError;
    win.once('closed', () => finishWithError(new Error('OAuth window closed by user')));

    const handleToken = (event, url) => {
      try {
        const parsed = new URL(url);
        if (parsed.pathname == '/oauth/desktop/callback') {
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
          const returnedState = parsed.searchParams.get('state');
          // Clerk drops our custom ?state= through the Discord round-trip
          // (it rewrites redirect_url to its own callback), so withState()
          // on the server falls back to the state cookie. If the callback
          // still arrives stateless, accept a token-bearing callback from
          // the tracked view rather than stranding the user on login.html
          // with "OAuth state mismatch". Foreign/garbled states still fail.
          if (expectedState && returnedState && returnedState !== expectedState) {
            finishWithError(new Error('OAuth state mismatch'));
            return;
          }

          const token = parsed.searchParams.get('token');
          if (token && !finished) {
            finished = true;
            if (timeout) clearTimeout(timeout);
            timeout = null;
            finishPendingLogin = null;
            pendingLoginPromise = null;
            user_session_token = token;
            isLoggedIn = true;
            saveToken(token);

            win.webContents.send('auth-token', token);

            cleanup(false);
            const indexPath = `http://localhost:${SERVER_PORT}/index.html`
            win.loadURL(indexPath);

            resolve(token);
            return;
          }

          if (!token) {
            const errorCode = parsed.searchParams.get('error') || 'missing_token';
            const messages = {
              banned: 'This account is banned.',
              resolve_failed: 'Unable to resolve your account. Please try again.',
              issue_failed: 'Sign-in failed. Please try again.',
              missing_token: 'Sign-in failed: no token returned. Please try again.',
            };
            finishWithError(new Error(messages[errorCode] || messages.missing_token));
          }
        }
      } catch (err) {
        console.error('Error parsing OAuth URL:', err);
      }
    };

    // Clerk OAuth must complete in this same view/session. Opening Discord in
    // the system browser splits the sign-in across two browsers: Clerk creates
    // the attempt here, Discord finishes there, and the callback back into
    // Electron fails with 403 authorization_invalid. The session already sends
    // a Chrome-like UA (see configureDesktopAuthSession), which is what stops
    // Discord's Cloudflare 40333, so let Discord load in-app too.
    authView.webContents.on('will-redirect', (event, url) => {
      handleToken(event, url);
    });
    authView.webContents.on('did-navigate', (event, url) => handleToken(event, url));
    authView.webContents.on('did-redirect-navigation', (event, url) => handleToken(event, url));

    // Clerk/Discord popups ("open in new window" / OAuth desktop flows) load
    // in a separate, untracked window. If the callback token URL opens there,
    // load it into this tracked view instead of letting the popup strand the
    // user on login.html. Page navigations stay in-app (see note above).
    authView.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const parsed = new URL(url);
        if (parsed.pathname === '/oauth/desktop/callback') {
          authView.webContents.loadURL(url);
        } else {
          authView.webContents.loadURL(url);
        }
      } catch {
        authView.webContents.loadURL(url);
      }
      return { action: 'deny' };
    });

    timeout = setTimeout(() => {
      finishWithError(new Error('OAuth login timed out'));
    }, 5 * 60 * 1000);
  });

  // Prevent unhandled-rejection noise when the startup auto-login is cancelled;
  // callers awaiting the promise still observe the rejection.
  pendingLoginPromise.catch(() => {});
  return pendingLoginPromise;
}

ipcMain.handle('open-login', async (event) => {
  // The Clerk view is added to the window the request came from. If the
  // module-level `win` reference is stale/missing, recover it from the
  // sender instead of failing with "Main window not available".
  if (!win || win.isDestroyed()) {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    if (senderWin && !senderWin.isDestroyed()) win = senderWin;
  }
  return startClerkLogin();
});

ipcMain.handle('cancel-login', async () => {
  if (finishPendingLogin) {
    finishPendingLogin(new Error('OAuth window closed by user'));
    return true;
  }
  return false;
});
ipcMain.on('close-app', () => {
  app.quit();
});

ipcMain.handle('get-token', async () => {
  return user_session_token || null;
});

ipcMain.handle('get-username', async () => {
  console.log('get-username invoked. Token exists:', !!user_session_token);
  if (!user_session_token) return null;
  const username = await fetchDesktopUser('/username');
  console.log('get-username result:', username);
  return username;
});

ipcMain.handle('get-globalname', async () => {
  console.log('get-globalname invoked. Token exists:', !!user_session_token);
  if (!user_session_token) return null;
  const globalName = await fetchDesktopUser('/globalname');
  console.log('get-globalname result:', globalName);
  return globalName;
});

ipcMain.handle('get-app-version', () => {
  try {
    return app.getVersion();
  } catch (err) {
    console.error('Error getting app version:', err);
    return 'Unknown';
  }
});

ipcMain.handle('logout', async () => {
  const tokenToRevoke = user_session_token;
  if (tokenToRevoke) {
    try {
      await fetch(`${WEB_BASE_URL}/oauth/revoke`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${tokenToRevoke}`
        }
      });
    } catch (err) {
      console.error('Error revoking desktop token on server:', err);
    }
  }
  user_session_token = null;
  isLoggedIn = false;
  deleteStoredToken();
  try {
    const ses = session.fromPartition(getDesktopSessionPartition());
    await ses.clearStorageData();
  } catch (err) {
    console.warn('Failed to clear desktop auth session storage:', err);
  }
  try {
    if (win && !win.isDestroyed()) {
      win.webContents.send('24flight-logged-out');
    }
  } catch (err) {
    // ignore
  }
  /* Land straight on the Clerk sign-in view — the user just signed out, so
     there is no point showing the local "retry" card and making them click
     through to the same screen. */
  if (win && !win.isDestroyed()) {
    startClerkLogin().catch((err) => {
      console.error('Logout Clerk sign-in failed:', err?.message || err);
    });
  }
  return true;
});

ipcMain.handle('get-login', () => {
  return isLoggedIn;
});

ipcMain.handle('get-net-status', () => {
  return { status: getNetStatus(), ws: getWSStatus() };
});

ipcMain.handle('net-retry', async () => {
  const online = await refreshNetworkStatus();
  return { status: online ? 'online' : 'offline', ws: getWSStatus() };
});

let telemetryInterval = null;

export let autopilotCallsign = null;

async function firstStateSet(callsign) {
  const acft = latestWorldState.d;

  const targetAircraft = acft[callsign];

  if (targetAircraft) {
    setCurrentAircraftState({
      x: targetAircraft.position.x || 0,
      y: targetAircraft.position.y || 0,
      altitude: targetAircraft.altitude || 0,
      heading: targetAircraft.heading || 0,
      speed: targetAircraft.speed || 0,
    });

    autopilotCallsign = callsign;
    return true;
  }

  console.log(`[State Set] Could not find aircraft with callsign: ${callsign}`);
  return false;
}

ipcMain.on('autopilot-stop', async (event) => {
  try {
    if (telemetryInterval) {
      clearInterval(telemetryInterval);
      telemetryInterval = null;
    }


  } catch (err) {
    console.error('Error stopping autopilot:', err);
  }
});

ipcMain.on('autopilot-route', async (event, route) => {
  try {
    console.log('Autopilot route received from renderer:', route);

    if (route && route.action === 'engage') {
      console.log('autopilot engaged');

      if (route.route) {
        console.log('Route details:', route.route);
        const callsign = route.route.callsign || route.route.aircraft || '';
        const waypoints = Array.isArray(route.route.waypoints) ? route.route.waypoints.map((wp) => {
          if (typeof wp === 'object' && wp !== null) {
            return {
              x: Number(wp.x) || 0,
              y: Number(wp.y) || 0,
              altitude: Number(wp.altitude) || 0
            };
          }
          return wp;
        }) : [];

        try {
          setCurrentWaypoints(waypoints);

          await firstStateSet(callsign);

          const result = await startAutopilotPayload(waypoints, callsign);

          if (telemetryInterval) clearInterval(telemetryInterval);

          telemetryInterval = setInterval(async () => {
            await updateAutopilotPayload();
          }, 500);

          event.sender.send('autopilot-ack', { status: 'started', action: 'engage', result, timestamp: Date.now() });
          return;
        } catch (startError) {
          console.error('Autopilot start failed:', startError);
          event.sender.send('autopilot-ack', { status: 'error', action: 'engage', error: String(startError), timestamp: Date.now() });
          return;
        }
      }
    } else if (route && route.action === 'disengage') {
      console.log('autopilot disengaged');

      if (telemetryInterval) {
        clearInterval(telemetryInterval);
        telemetryInterval = null;
      }

      await stopAutopilotPayload();

    } else {
      console.log('autopilot action unknown:', route && route.action);
    }

    event.sender.send('autopilot-ack', { status: 'received', action: route && route.action, timestamp: Date.now() });
  } catch (err) {
    console.error('Error handling autopilot-route:', err);
    event.sender.send('autopilot-ack', { status: 'error', error: String(err), timestamp: Date.now() });
  }
});

ipcMain.handle('open-aircraft-window', (event, callsign) => {
  try {
    if (!callsign) return false;
    if (aircraftWindows.has(callsign)) {
      const w = aircraftWindows.get(callsign);
      if (w && !w.isDestroyed()) {
        w.focus();
        return true;
      }
    }

    const aircraftWindow = new BrowserWindow({
      width: 480,
      height: 560,
      minWidth: 380,
      minHeight: 440,
      frame: false,
      backgroundColor: '#101114',
      resizable: true,
      webPreferences: {
        devTools: false,
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'preload.js')
      }
    });

    aircraftWindow.setTitle('');
    const url = `http://localhost:${SERVER_PORT}/areas/aircraft.html?callsign=${encodeURIComponent(callsign)}`;
    aircraftWindow.loadURL(url);
    aircraftWindows.set(callsign, aircraftWindow);

    aircraftWindow.on('closed', () => {
      aircraftWindows.delete(callsign);
    });

    return true;
  } catch (err) {
    console.error('Error opening aircraft window:', err);
    return false;
  }
});

ipcMain.on('aircraft-data', (event, data) => {
  try {
    for (const [callsign, w] of aircraftWindows.entries()) {
      if (w && !w.isDestroyed()) {
        w.webContents.send('aircraft-data', data);
      }
    }
  } catch (e) {
    console.error('Error forwarding aircraft-data:', e);
  }
});

ipcMain.on('flightplans-data', (event, plans) => {
  try {
    for (const [callsign, w] of aircraftWindows.entries()) {
      if (w && !w.isDestroyed()) {
        w.webContents.send('flightplans-data', plans);
      }
    }
  } catch (e) {
    console.error('Error forwarding flightplans-data:', e);
  }
});

ipcMain.on('ws-send', (event, data) => {
  sendWS(data);
});

ipcMain.handle('get-ws-status', () => {
  return getWSStatus();
});

ipcMain.handle('update-discord-activity', (event, state) => {
  updateActivity(state);
});

ipcMain.handle('autopilot-stop', () => {
  stopAutopilotPayload();
});

ipcMain.handle('get-java-worker-status', () => {
  return getJavaWorkerStatus();
});

ipcMain.handle('autopilot-check', async () => {
  try {
    return await checkAutopilotReadiness();
  } catch (err) {
    console.error('Autopilot readiness check failed:', err);
    return {
      ok: false,
      problems: [{
        id: 'check',
        title: 'Autopilot check failed',
        detail: String(err && err.message ? err.message : err),
        fix: 'Restart 24Flight Desktop and try again. If it keeps failing, reinstall the app.',
      }],
      backend: null,
      platform: process.platform,
      engaged: false,
      running: false,
    };
  }
});

ipcMain.handle('get-autopilot-state', () => {
  return getAutopilotState();
});

ipcMain.handle('autopilot-setup-input', async () => {
  try {
    return await setupInputPermissions();
  } catch (err) {
    console.error('Autopilot input setup failed:', err);
    return { ok: false, message: String(err && err.message ? err.message : err) };
  }
});

ipcMain.handle('init-java-worker', async () => {
  await initJavaWorker();
  return getJavaWorkerStatus();
});

let overlayWin = null;
let isOverlayActive = false;
let isOverlayInteractable = false;
let overlaySessionLocked = false;

function toggleOverlayInteractivity() {
  if (!overlayWin || overlayWin.isDestroyed() || !overlayWin.isVisible()) return;
  if (isOverlayInteractable) {
    isOverlayInteractable = false;
    OverlayController.focusTarget();
    try { overlayWin.webContents.send('focus-change', false); } catch (e) { }
  } else {
    isOverlayInteractable = true;
    OverlayController.activateOverlay();
    try { overlayWin.webContents.send('focus-change', true); } catch (e) { }
  }
}

ipcMain.handle('overlay-start', async (event, options = {}) => {
  if (overlaySessionLocked) {
    return {
      success: false,
      locked: true,
      error: 'Overlay was already stopped once this session. Restart the app to use it again.'
    };
  }

  try {
    let title = (typeof options === 'string' ? options : options?.title) || 'GeoFS';
    title = title.trim();

    try {
      if (process.platform === 'win32') {
        const { stdout } = await execAsync('powershell -NoProfile -Command "Get-Process | Where-Object {$_.MainWindowTitle -ne \'\'} | Select-Object -ExpandProperty MainWindowTitle"');
        const titles = stdout.split(/\r?\n/).map(t => t.trim()).filter(t => t.length > 0);
        const matched = titles.find(t => t.toLowerCase().includes(title.toLowerCase()));
        if (matched) {
          title = matched;
        }
      }
    } catch (err) { }

    const callsign = typeof options === 'object' ? options?.callsign : '';
    const url = `http://localhost:${SERVER_PORT}/overlay/overlay.html${callsign ? '?callsign=' + encodeURIComponent(callsign) : ''}`;

    if (!overlayWin || overlayWin.isDestroyed()) {
      overlayWin = new BrowserWindow({
        width: 1200,
        height: 800,
        ...OVERLAY_WINDOW_OPTS,
        transparent: true,
        frame: false,
        show: false,
        webPreferences: {
          devTools: false,
          nodeIntegration: false,
          contextIsolation: true,
          preload: path.join(__dirname, 'preload.js')
        }
      });

      try {
        overlayWin.webContents.openDevTools({ mode: 'detach', activate: false });
      } catch (e) { }

      overlayWin.on('blur', () => {
        try {
          isOverlayInteractable = false;
          OverlayController.focusTarget();
          if (overlayWin && !overlayWin.isDestroyed()) {
            overlayWin.webContents.send('focus-change', false);
          }
        } catch (e) { }
      });

      overlayWin.on('show', () => {
        if (overlaySessionLocked && overlayWin && !overlayWin.isDestroyed()) {
          try { overlayWin.hide(); } catch (e) { }
        }
      });

      overlayWin.on('closed', () => {
        overlayWin = null;
        isOverlayActive = false;
        isOverlayInteractable = false;
        overlaySessionLocked = true;
        setOverlayWindow(null);
      });
    }

    overlayWin.loadURL(url);
    overlayWin.show();
    OverlayController.attachByTitle(overlayWin, title, { hasTitleBarOnMac: true });
    isOverlayActive = true;
    isOverlayInteractable = false;
    setOverlayWindow(overlayWin);

    const toggleKey = 'CmdOrCtrl+Shift+O';
    globalShortcut.unregister(toggleKey);
    globalShortcut.register(toggleKey, () => {
      toggleOverlayInteractivity();
    });

    return { success: true, title };
  } catch (e) {
    console.error('Error starting overlay:', e);
    return { success: false, error: e.message };
  }
});

ipcMain.handle('overlay-stop', () => {
  try {
    globalShortcut.unregister('CmdOrCtrl+Shift+O');
    setOverlayWindow(null);
    if (overlayWin && !overlayWin.isDestroyed()) {
      try {
        OverlayController.focusTarget();
      } catch (e) { }
      try { overlayWin.setIgnoreMouseEvents(true, { forward: true }); } catch (e) { }
      overlayWin.hide();
    }
    isOverlayActive = false;
    isOverlayInteractable = false;
    overlaySessionLocked = true;
    return { success: true, locked: true };
  } catch (e) {
    console.error('Error stopping overlay:', e);
    return { success: false, error: e.message };
  }
});

ipcMain.handle('get-overlay-status', () => {
  return {
    active: isOverlayActive && !!(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible()),
    locked: overlaySessionLocked
  };
});

ipcMain.handle('overlay-focus-target', () => {
  try {
    isOverlayInteractable = false;
    OverlayController.focusTarget();
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.webContents.send('focus-change', false);
    }
    return true;
  } catch (e) {
    return false;
  }
});

ipcMain.handle('overlay-activate', () => {
  try {
    isOverlayInteractable = true;
    OverlayController.activateOverlay();
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.webContents.send('focus-change', true);
    }
    return true;
  } catch (e) {
    return false;
  }
});

ipcMain.handle('overlay-toggle-interactive', () => {
  toggleOverlayInteractivity();
  return isOverlayInteractable;
});

ipcMain.handle('overlay-set-ignore-mouse-events', (event, ignore, options) => {
  try {
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.setIgnoreMouseEvents(ignore, options || {});
    }
    return true;
  } catch (e) {
    console.error('overlay-set-ignore-mouse-events error:', e);
    return false;
  }
});

ipcMain.handle('get-window-titles', async () => {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execAsync('powershell -NoProfile -Command "Get-Process | Where-Object {$_.MainWindowTitle -ne \'\'} | Select-Object -ExpandProperty MainWindowTitle"');
      const titles = stdout
        .split(/\r?\n/)
        .map(t => t.trim())
        .filter(t => t.length > 0 && !t.includes('24Flight') && !t.includes('Task Manager'));
      return Array.from(new Set(titles));
    }
  } catch (err) {
    console.error('Error fetching window titles:', err);
  }
  return ['GeoFS', 'Roblox', 'Flight Simulator'];
});