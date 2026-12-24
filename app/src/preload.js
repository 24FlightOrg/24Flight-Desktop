const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAuth', {
  openLogin: () => ipcRenderer.invoke('open-login'),
  cancelLogin: () => ipcRenderer.invoke('cancel-login'),
  onAuth: (cb) => ipcRenderer.on('auth-token', (_, token) => cb(token)),
});

contextBridge.exposeInMainWorld('userData', {
  username: () => ipcRenderer.invoke('get-username'),
  globalname: () => ipcRenderer.invoke('get-globalname'),
  getloginstatus: () => ipcRenderer.invoke('get-login'),
  appVersion: () => ipcRenderer.invoke('get-app-version')
});

contextBridge.exposeInMainWorld('userControl', {
  logout: () => ipcRenderer.invoke('logout'),
});

contextBridge.exposeInMainWorld('windowControl', {
  minimize: () => ipcRenderer.invoke('window-minimize'),
  maximize: () => ipcRenderer.invoke('window-maximize'),
  close: () => ipcRenderer.invoke('window-close'),
  openAircraft: (callsign) => ipcRenderer.invoke('open-aircraft-window', callsign),
});

contextBridge.exposeInMainWorld('autopilot', {
  sendRoute: (route) => ipcRenderer.send('autopilot-route', route),
  onAck: (cb) => ipcRenderer.on('autopilot-ack', (_, data) => cb(data)),
  onYokeUpdate: (cb) => ipcRenderer.on('autopilot-yoke-update', (_, data) => cb(data)),
  onJavaStatus: (cb) => ipcRenderer.on('autopilot-java-status', (_, data) => cb(data)),
  getJavaStatus: () => ipcRenderer.invoke('get-java-worker-status'),
  initJavaWorker: () => ipcRenderer.invoke('init-java-worker'),
  check: () => ipcRenderer.invoke('autopilot-check'),
  setupInput: () => ipcRenderer.invoke('autopilot-setup-input'),
  getState: () => ipcRenderer.invoke('get-autopilot-state'),
  onState: (cb) => ipcRenderer.on('autopilot-state', (_, data) => cb(data)),
  stop: () => ipcRenderer.invoke('autopilot-stop'),
});

contextBridge.exposeInMainWorld('mapBridge', {
  sendAircraftData: (data) => ipcRenderer.send('aircraft-data', data),
  sendFlightPlans: (plans) => ipcRenderer.send('flightplans-data', plans),
  onAircraftData: (cb) => ipcRenderer.on('aircraft-data', (_, data) => cb(data)),
  onFlightPlans: (cb) => ipcRenderer.on('flightplans-data', (_, data) => cb(data)),
});

contextBridge.exposeInMainWorld('netStatus', {
  getStatus: () => ipcRenderer.invoke('get-net-status'),
  retry: () => ipcRenderer.invoke('net-retry'),
  onUpdate: (cb) => ipcRenderer.on('net-update', (_, data) => cb(data)),
});

contextBridge.exposeInMainWorld('24data', {
  onUpdate: (cb) => ipcRenderer.on('main-ws-update', (_, data) => cb(data)),
  onMessage: (cb) => ipcRenderer.on('main-ws-message', (_, data) => cb(data)),
  send: (data) => ipcRenderer.send('ws-send', data),
  getStatus: () => ipcRenderer.invoke('get-ws-status')
});

contextBridge.exposeInMainWorld('discordRPC', {
  updateActivity: (state) => ipcRenderer.invoke('update-discord-activity', state),
});

contextBridge.exposeInMainWorld('notificationService', {
  notify: (title, body) => ipcRenderer.invoke('show-notification', { title, body }),
});

contextBridge.exposeInMainWorld('overlay', {
  start: (options) => ipcRenderer.invoke('overlay-start', options),
  stop: () => ipcRenderer.invoke('overlay-stop'),
  getStatus: () => ipcRenderer.invoke('get-overlay-status'),
  focusTarget: () => ipcRenderer.invoke('overlay-focus-target'),
  activateOverlay: () => ipcRenderer.invoke('overlay-activate'),
  onFocusChange: (cb) => ipcRenderer.on('focus-change', (_, state) => cb(state)),
  getWindowTitles: () => ipcRenderer.invoke('get-window-titles'),
  setIgnoreMouseEvents: (ignore, options) => ipcRenderer.invoke('overlay-set-ignore-mouse-events', ignore, options)
});