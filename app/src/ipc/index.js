import { spawn, spawnSync } from 'child_process';
import path from 'path';
import os from 'os';
import process from 'process';
import fs from 'fs';
import net from 'net';
import { app } from 'electron';
import win from '../server.js';

let autopilotProcess = null;
let javaWorkerProcess = null;
let javaWorkerReady = false;
let javaWorkerBackend = null;
const javaCommandQueue = [];
let javaReadyResolve = null;
let javaReadyPromise = null;

let latestAutopilotStatus = 'UNKNOWN';
let autopilotEngaged = false;
let currentYokePercentage = 0.0;
let activeKey = null;
let steeringPulseState = {
    isPressed: false,
    lastSwitchAt: 0
};

let currentAircraftState = null;
let currentWaypoints = [];
let lastJavaError = null;

// ---------------------------------------------------------------------------
// Java / InputWorker discovery
// ---------------------------------------------------------------------------
function candidateJavaHomes() {
    const homes = [];
    const push = (p) => { if (p && !homes.includes(p)) homes.push(p); };

    if (process.platform === 'win32') {
        push('C:\\Program Files\\Java');
        push('C:\\Program Files (x86)\\Java');
        push('C:\\Program Files\\Eclipse Adoptium');
        push('C:\\Program Files\\Microsoft');
        push('C:\\Program Files\\Amazon Corretto');
    } else if (process.platform === 'darwin') {
        push('/Library/Java/JavaVirtualMachines');
        push(path.join(os.homedir(), 'Library', 'Java', 'JavaVirtualMachines'));
        push('/opt/homebrew/opt/openjdk/libexec');
        push('/usr/local/opt/openjdk/libexec');
    } else {
        push('/usr/lib/jvm');
        push('/usr/local/lib/jvm');
        push(path.join(os.homedir(), '.sdkman', 'candidates', 'java'));
    }
    return homes;
}

function listSubdirs(dir) {
    try {
        return fs.readdirSync(dir, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => path.join(dir, d.name));
    } catch {
        return [];
    }
}

function javaExeInHome(home) {
    const binName = process.platform === 'win32' ? 'java.exe' : 'java';
    const direct = path.join(home, 'bin', binName);
    if (fs.existsSync(direct)) return direct;
    // macOS JDK layout: <home>/<name>.jdk/Contents/Home/bin/java
    for (const sub of listSubdirs(home)) {
        const macPath = path.join(sub, 'Contents', 'Home', 'bin', binName);
        if (fs.existsSync(macPath)) return macPath;
    }
    return null;
}

function findJavaExecutable() {
    // 1) Explicit override.
    const envJava = process.env.JAVA_HOME || process.env.JRE_HOME;
    if (envJava) {
        const exe = javaExeInHome(envJava) || path.join(envJava, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
        if (fs.existsSync(exe)) return exe;
    }
    // 2) Common install locations.
    for (const home of candidateJavaHomes()) {
        const exe = javaExeInHome(home);
        if (exe) return exe;
    }
    // 3) PATH lookup.
    const probe = process.platform === 'win32' ? 'where' : 'which';
    try {
        const out = spawnSync(probe, ['java'], { encoding: 'utf8' }).stdout?.trim().split(/\r?\n/)[0];
        if (out && fs.existsSync(out.trim())) return out.trim();
    } catch { /* ignore */ }
    // 4) macOS /usr/libexec/java_home (JDKs registered with LaunchServices).
    if (process.platform === 'darwin') {
        try {
            const out = spawnSync('/usr/libexec/java_home', [], { encoding: 'utf8' }).stdout?.trim();
            if (out) {
                const exe = path.join(out, 'bin', 'java');
                if (fs.existsSync(exe)) return exe;
            }
        } catch { /* ignore */ }
    }
    // 5) Last resort: bare `java` (spawn will fail cleanly if it truly is absent).
    return 'java';
}

function resolveAutopilotBinaryPath() {
    const binaryName = process.platform === 'win32' ? 'autopilot.exe' : 'autopilot';
    return app.isPackaged
        ? path.join(process.resourcesPath, 'autopilot', binaryName)
        : path.join(process.cwd(), 'autopilot', binaryName);
}

// ---------------------------------------------------------------------------
// Linux keyboard input (ydotool) — bundled binaries + managed daemon
//
// The app must not require the user to hand-install ydotool, add themselves
// to the "input" group, write udev rules, or start ydotoold from a terminal.
// Strategy, in order:
//   1. The ydotool client and ydotoold daemon ship inside the app package
//      (apinputworker/linux/, see package.json extraResources) and are also
//      declared as a distro package dependency for system installs.
//   2. The main process spawns and owns a per-user ydotoold daemon when the
//      autopilot first needs it (socket under $XDG_RUNTIME_DIR).
//   3. A one-click privileged setup (polkit prompt via pkexec) adds the user
//      to the "input" group, installs the udev rule for /dev/uinput, reloads
//      udev and grants an immediate ACL so it works without a re-login.
// ---------------------------------------------------------------------------
let ydotoolDaemonProcess = null;
let ydotoolDaemonEnsured = false;

function bundledLinuxInputDir() {
    const candidates = app.isPackaged
        ? [
            path.join(process.resourcesPath, 'apinputworker', 'linux'),
            path.join(process.resourcesPath, 'app', 'apinputworker', 'linux'),
        ]
        : [
            path.join(process.cwd(), 'apinputworker', 'linux'),
            path.join(process.cwd(), 'app', 'apinputworker', 'linux'),
        ];
    return candidates.find((dir) => {
        try { return fs.existsSync(path.join(dir, 'ydotool')); } catch { return false; }
    }) || null;
}

function bundledLinuxTool(name) {
    const dir = bundledLinuxInputDir();
    if (!dir) return null;
    const candidate = path.join(dir, name);
    if (!fs.existsSync(candidate)) return null;
    try { fs.chmodSync(candidate, 0o755); } catch { /* best effort */ }
    return candidate;
}

function toolOnPathSync(name) {
    const probe = process.platform === 'win32' ? 'where' : 'which';
    try {
        const out = spawnSync(probe, [name], { encoding: 'utf8' }).stdout?.trim().split(/\r?\n/)[0];
        return out && fs.existsSync(out.trim()) ? out.trim() : null;
    } catch {
        return null;
    }
}

// System ydotool/ydotoold first (distro-maintained), bundled copy as fallback.
function resolveYdotoolBinary() {
    return toolOnPathSync('ydotool') || bundledLinuxTool('ydotool');
}

function resolveYdotooldBinary() {
    return toolOnPathSync('ydotoold') || bundledLinuxTool('ydotoold');
}

function ydotoolSocketPath() {
    if (process.env.YDOTOOL_SOCKET) return process.env.YDOTOOL_SOCKET;
    const runtimeDir = process.env.XDG_RUNTIME_DIR || path.join(os.tmpdir(), `user-${process.getuid?.() ?? 0}`);
    return path.join(runtimeDir, '.ydotool_socket');
}

// True when something is accepting connections on the ydotool socket.
function ydotoolDaemonReachable() {
    return new Promise((resolve) => {
        const socketPath = ydotoolSocketPath();
        let settled = false;
        const done = (value) => { if (!settled) { settled = true; resolve(value); } };
        try {
            const socket = net.createConnection(socketPath);
            const timer = setTimeout(() => { socket.destroy(); done(false); }, 600);
            socket.once('connect', () => { socket.end(); done(true); });
            socket.once('error', () => done(false));
        } catch {
            done(false);
        }
    });
}

function stopManagedYdotool() {
    if (ydotoolDaemonProcess && !ydotoolDaemonProcess.killed) {
        try { ydotoolDaemonProcess.kill(); } catch { /* already gone */ }
    }
    ydotoolDaemonProcess = null;
    ydotoolDaemonEnsured = false;
}

// Start ydotoold as a child of the app if no daemon is answering yet.
// Safe to call repeatedly; returns whether the daemon ended up reachable.
async function ensureYdotoolDaemon() {
    if (process.platform !== 'linux') return false;
    if (await ydotoolDaemonReachable()) return true;
    const daemonBin = resolveYdotooldBinary();
    if (!daemonBin) return false;
    if (!ydotoolDaemonProcess || ydotoolDaemonProcess.killed) {
        try {
            ydotoolDaemonProcess = spawn(daemonBin, [], { stdio: 'ignore', detached: false });
            ydotoolDaemonProcess.on('error', (err) => {
                console.error('[ydotool] managed daemon failed to start:', err.message);
            });
            ydotoolDaemonProcess.on('close', () => { ydotoolDaemonProcess = null; });
            console.log(`[ydotool] started managed ydotoold (${daemonBin}, pid ${ydotoolDaemonProcess.pid})`);
        } catch (err) {
            console.error('[ydotool] could not spawn ydotoold:', err.message);
            return false;
        }
    }
    // Give the daemon a moment to create its socket.
    for (let attempt = 0; attempt < 12; attempt += 1) {
        if (await ydotoolDaemonReachable()) { ydotoolDaemonEnsured = true; return true; }
        await new Promise((r) => setTimeout(r, 250));
    }
    return false;
}

// Does this user currently have everything ydotoold needs?
function inputPermissionStatus() {
    let inInputGroup = false;
    let uinputWritable = false;
    try {
        const groups = spawnSync('id', ['-Gn'], { encoding: 'utf8' }).stdout || '';
        inInputGroup = groups.split(/\s+/).includes('input');
    } catch { /* ignore */ }
    try { fs.accessSync('/dev/uinput', fs.constants.W_OK); uinputWritable = true; } catch { /* no access */ }
    return { inInputGroup, uinputWritable, socketPath: ydotoolSocketPath() };
}

/**
 * One-click privileged setup: asks for the administrator password via the
 * desktop polkit prompt (pkexec), then adds the user to the "input" group,
 * installs the /dev/uinput udev rule, reloads udev and applies an ACL so the
 * fix works immediately (group membership normally needs a re-login).
 */
export const setupInputPermissions = async () => {
    if (process.platform !== 'linux') {
        return { ok: false, message: 'Automatic input setup is only available on Linux.' };
    }
    const username = os.userInfo().username;
    const script = [
        '#!/bin/sh',
        'set -e',
        `TARGET_USER="${username}"`,
        'command -v usermod >/dev/null 2>&1 && usermod -aG input "$TARGET_USER" || adduser "$TARGET_USER" input || true',
        "printf '%s\\n' 'KERNEL==\"uinput\", GROUP=\"input\", MODE=\"0660\", OPTIONS+=\"static_node=uinput\"' > /etc/udev/rules.d/80-uinput-24flight.rules",
        'udevadm control --reload-rules 2>/dev/null || true',
        'udevadm trigger --subsystem-match=misc 2>/dev/null || true',
        'command -v setfacl >/dev/null 2>&1 && setfacl -m "u:$TARGET_USER:rw" /dev/uinput 2>/dev/null || true',
        'exit 0',
        '',
    ].join('\n');
    const scriptPath = path.join(os.tmpdir(), `24flight-input-setup-${process.pid}.sh`);
    try { fs.writeFileSync(scriptPath, script, { mode: 0o755 }); }
    catch (err) { return { ok: false, message: `Could not prepare the setup script: ${err.message}` }; }

    const pkexec = toolOnPathSync('pkexec');
    if (!pkexec) {
        try { fs.unlinkSync(scriptPath); } catch { /* ignore */ }
        return {
            ok: false,
            message: 'No graphical permission prompt (pkexec/polkit) was found. Install polkit, or run manually: sudo usermod -aG input ' + username + ' and add the uinput udev rule.',
        };
    }

    const result = await new Promise((resolve) => {
        let child;
        try {
            child = spawn(pkexec, ['/bin/sh', scriptPath], { stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (err) {
            resolve({ code: -1, stderr: err.message });
            return;
        }
        let stderr = '';
        child.stderr.on('data', (d) => { stderr += d; });
        child.on('error', (err) => resolve({ code: -1, stderr: err.message }));
        child.on('close', (code) => resolve({ code, stderr }));
    });
    try { fs.unlinkSync(scriptPath); } catch { /* ignore */ }

    if (result.code !== 0) {
        const cancelled = /dismissed|cancel|not authorized|polkit/i.test(result.stderr || '');
        return {
            ok: false,
            cancelled,
            message: cancelled
                ? 'Permission prompt was cancelled — the autopilot still cannot send keys.'
                : `Setup failed (exit ${result.code}): ${(result.stderr || 'unknown error').trim()}`,
        };
    }

    // (Re)start the managed daemon now that permissions should be in place.
    stopManagedYdotool();
    const daemonOk = await ensureYdotoolDaemon();
    const perms = inputPermissionStatus();
    return {
        ok: true,
        daemonReachable: daemonOk,
        ...perms,
        message: 'Input permissions fixed.'
            + (daemonOk ? ' The ydotool daemon is running.' : ' Start the autopilot check again to start the daemon.')
            + (!perms.inInputGroup ? ' Note: group membership applies fully after your next login; an ACL grants access right away.' : ''),
    };
}

// Own the daemon's lifetime: kill it when the app quits (not when the
// autopilot merely disengages, so the next start is instant).
try {
    app.on('before-quit', stopManagedYdotool);
} catch { /* app may be unavailable in unit contexts */ }

function resolveJarPath() {
    const candidates = app.isPackaged
        ? [
            path.join(process.resourcesPath, 'apinputworker', 'InputWorker.jar'),
            path.join(process.resourcesPath, 'app', 'apinputworker', 'InputWorker.jar'),
        ]
        : [
            path.join(process.cwd(), 'apinputworker', 'InputWorker.jar'),
            path.join(process.cwd(), 'app', 'apinputworker', 'InputWorker.jar'),
        ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return candidate;
    }
    return candidates[0];
}

function ensureJavaReadyPromise() {
    if (!javaReadyPromise) {
        javaReadyPromise = new Promise((resolve) => { javaReadyResolve = resolve; });
        // Never let a dangling promise reject unhandled if the worker dies.
        javaReadyPromise.catch(() => {});
    }
}

function flushJavaCommandQueue() {
    while (javaCommandQueue.length > 0) {
        const { command } = javaCommandQueue.shift();
        writeJavaLine(command);
    }
}

function resolveJavaReady(ok) {
    if (javaReadyResolve) {
        const resolve = javaReadyResolve;
        javaReadyResolve = null;
        resolve(ok);
    }
    javaReadyPromise = null;
}

function writeJavaLine(command) {
    if (!javaWorkerProcess || javaWorkerProcess.stdin.destroyed) return false;
    try {
        javaWorkerProcess.stdin.write(`${command}\n`, 'utf8', (err) => {
            if (err) console.error('[IPC Pipe Flush Error]:', err.message);
        });
        return true;
    } catch (err) {
        console.error('[IPC Pipe Error] Stream write failed:', err.message);
        return false;
    }
}

export const initJavaWorker = async () => {
    if (javaWorkerProcess && !javaWorkerProcess.killed) return javaReadyPromise || Promise.resolve(true);

    // The Wayland backend is useless without its daemon — start ours first.
    if (process.platform === 'linux') {
        await ensureYdotoolDaemon().catch(() => false);
    }
    ensureJavaReadyPromise();

    const jarPath = resolveJarPath();
    const javaExe = findJavaExecutable();
    javaWorkerReady = false;
    javaWorkerBackend = null;
    lastJavaError = null;

    if (!fs.existsSync(jarPath)) {
        lastJavaError = `InputWorker.jar not found at ${jarPath} — build it with: npm run build:apinputworker`;
        console.error(`[Electron] ${lastJavaError}`);
        resolveJavaReady(false);
        return javaReadyPromise;
    }

    console.log(`[Electron] Spawning Java input worker: ${javaExe} -jar ${jarPath}`);

    // On Linux Wayland the worker drives keys through ydotool: make sure the
    // daemon is up and put the bundled client first on PATH so findTool()
    // resolves it even when no system ydotool is installed.
    const spawnEnv = { ...process.env };
    if (process.platform === 'linux') {
        const bundledDir = bundledLinuxInputDir();
        if (bundledDir) {
            spawnEnv.PATH = `${bundledDir}${path.delimiter}${spawnEnv.PATH || ''}`;
        }
    }

    try {
        javaWorkerProcess = spawn(javaExe, ['-jar', jarPath], { stdio: ['pipe', 'pipe', 'pipe'], env: spawnEnv });
    } catch (err) {
        lastJavaError = `failed to launch Java worker: ${err.message}`;
        console.error(`[Electron] ${lastJavaError}`);
        resolveJavaReady(false);
        return javaReadyPromise;
    }

    javaWorkerProcess.stdout.on('data', (data) => {
        for (const line of data.toString().split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            console.log(`[Java STDOUT] ${trimmed}`);
            if (trimmed.startsWith('BACKEND:')) {
                javaWorkerBackend = trimmed.slice('BACKEND:'.length).trim();
            } else if (trimmed === 'WORKER_READY') {
                javaWorkerReady = true;
                flushJavaCommandQueue();
                resolveJavaReady(true);
            } else if (trimmed.startsWith('ERROR:')) {
                lastJavaError = trimmed.slice('ERROR:'.length).trim();
                console.error(`[Java Worker] ${lastJavaError}`);
                broadcastJavaStatus();
            }
        }
    });

    javaWorkerProcess.stderr.on('data', (data) => {
        const text = data.toString().trim();
        if (text) console.error(`[Java STDERR] ${text}`);
        if (text.startsWith('JAVA_ERROR:')) {
            lastJavaError = text.slice('JAVA_ERROR:'.length).trim();
            broadcastJavaStatus();
        }
    });

    javaWorkerProcess.on('error', (err) => {
        lastJavaError = `failed to launch Java worker (${err.code || err.message})`;
        console.error(`[Electron] ${lastJavaError}`);
        javaWorkerProcess = null;
        javaWorkerReady = false;
        resolveJavaReady(false);
        broadcastJavaStatus();
    });

    javaWorkerProcess.on('close', (code) => {
        console.log(`[Java Worker] Pipeline disconnected with exit code: ${code}`);
        const wasReady = javaWorkerReady;
        javaWorkerProcess = null;
        javaWorkerReady = false;
        javaCommandQueue.length = 0;
        if (!wasReady) resolveJavaReady(false);
        else resolveJavaReady(true);
        broadcastJavaStatus();
    });

    return javaReadyPromise;
};

function broadcastJavaStatus() {
    try {
        win?.webContents?.send?.('autopilot-java-status', getJavaWorkerStatus());
    } catch { /* window may not exist yet */ }
}

function broadcastAutopilotState() {
    try {
        win?.webContents?.send?.('autopilot-state', getAutopilotState());
    } catch { /* window may not exist yet */ }
}

export const getJavaWorkerStatus = () => ({
    ready: javaWorkerReady,
    backend: javaWorkerBackend,
    error: lastJavaError,
    platform: process.platform,
});

function sendJavaCommand(command) {
    if (!javaWorkerProcess || javaWorkerProcess.killed || javaWorkerProcess.stdin.destroyed) {
        initJavaWorker();
    }
    if (!javaWorkerProcess) return;
    if (command === 'EXIT' && !javaWorkerReady) {
        // Nothing to tell a not-yet-ready worker; it will be killed below.
        return;
    }
    if (!javaWorkerReady && command !== 'EXIT') {
        javaCommandQueue.push({ command });
        return;
    }
    writeJavaLine(command);
}

function pressKey(key) {
    if (activeKey === key) {
        steeringPulseState.isPressed = true;
        return;
    }

    if (activeKey) {
        releaseAllKeys();
    }

    activeKey = key;
    steeringPulseState.isPressed = true;
    steeringPulseState.lastSwitchAt = Date.now();

    console.log(`[Electron Loop] Sending command -> PRESS_${key.toUpperCase()}`);
    sendJavaCommand(`PRESS_${key.toUpperCase()}`);
}

function releaseAllKeys() {
    if (!activeKey) {
        steeringPulseState.isPressed = false;
        return;
    }

    const keyToRelease = activeKey;
    activeKey = null;
    steeringPulseState.isPressed = false;

    console.log(`[Electron Loop] Sending command -> RELEASE_${keyToRelease.toUpperCase()}`);
    sendJavaCommand(`RELEASE_${keyToRelease.toUpperCase()}`);
}

function updateSteeringInput() {
    if (!autopilotEngaged) {
        if (activeKey) {
            releaseAllKeys();
        }
        return;
    }

    const absMagnitude = Math.abs(currentYokePercentage);
    let desiredKey = null;

    if (absMagnitude > 0.5) {
        desiredKey = currentYokePercentage > 0 ? 'd' : 'a';
    }

    if (!desiredKey) {
        if (activeKey) {
            releaseAllKeys();
        }
        steeringPulseState.lastSwitchAt = Date.now();
        return;
    }

    if (activeKey && activeKey !== desiredKey) {
        releaseAllKeys();
        steeringPulseState.lastSwitchAt = Date.now();
    }

    const now = Date.now();
    const normalized = Math.min(100, Math.max(0, absMagnitude)) / 100;
    const holdMs = 40 + normalized * 180;
    const restMs = 80 + (1 - normalized) * 220;

    if (!steeringPulseState.isPressed) {
        if (now - steeringPulseState.lastSwitchAt >= restMs) {
            pressKey(desiredKey);
        }
    } else if (now - steeringPulseState.lastSwitchAt >= holdMs) {
        releaseAllKeys();
    }
}

export const initAutopilot = async () => {
    if (autopilotProcess && !autopilotProcess.killed) {
        console.log('[Autopilot] Math engine already running');
        return true;
    }

    const binaryPath = resolveAutopilotBinaryPath();

    try {
        if (!fs.existsSync(binaryPath)) {
            throw new Error(`Autopilot binary not found at: ${binaryPath}`);
        }

        // Start the Java worker first and wait for it to report ready, so
        // early key commands aren't lost while the JVM warms up.
        await initJavaWorker();

        autopilotProcess = spawn(binaryPath);
        setupProcessListeners();
        return true;

    } catch (error) {
        console.error('[Autopilot] Init failed:', error.message);
        return false;
    }
};

function setupProcessListeners() {
    if (!autopilotProcess) return;

    const parseTelemetryData = (rawBuffer) => {
        const rawChunk = rawBuffer.toString();
        const lines = rawChunk.split(/\r?\n/);

        for (const line of lines) {
            const cleanLine = line.trim();
            if (!cleanLine) continue;

            console.log(`[C++ Stream Intercept] ${cleanLine}`);

            if (cleanLine.includes('Yoke Cmd:')) {
                const parts = cleanLine.split('Yoke Cmd:');
                if (parts.length > 1) {
                    const valueStr = parts[1].replace('%', '').trim();
                    const parsedValue = parseFloat(valueStr);

                    if (!isNaN(parsedValue)) {
                        currentYokePercentage = parsedValue;
                        win?.webContents?.send?.('autopilot-update', currentYokePercentage);
                    }
                }
            }

            if (cleanLine.includes('STATUS:')) {
                const match = cleanLine.match(/STATUS:(.*?)\s*(?:\(.*?\))?/);
                if (match) {
                    latestAutopilotStatus = match[1].toUpperCase().trim();
                    if (latestAutopilotStatus === 'MISSION COMPLETE' || latestAutopilotStatus === 'DISENGAGED') {
                        stopAutopilotPayload();
                    }
                }
            }

            if (cleanLine.includes('DOWN')) {
                const match = cleanLine.match(/(\w+) DOWN/);
                if (match) {
                    console.log(`[Key Press Detected] ${match[1]} pressed from JAVA stream`);
                }
            } else if (cleanLine.includes('UP')) {
                const match = cleanLine.match(/(\w+) UP/);
                if (match) {
                    console.log(`[Key Release Detected] ${match[1]} released from JAVA stream`);
                }
            }
        }
    };

    autopilotProcess.stdout.on('data', parseTelemetryData);

    autopilotProcess.stderr.on('data', parseTelemetryData);
}

export const startAutopilotPayload = async (waypoints, aircraftCallsign) => {
    if (!autopilotProcess) {
        await initAutopilot();
    }

    const cleanWaypoints = waypoints.map(wp => [wp.x, wp.y]);

    const payload = JSON.stringify({
        type: 'start',
        payload: {
            waypoints: cleanWaypoints,
            aircraft: aircraftCallsign
        }
    });

    autopilotProcess.stdin.write(payload + '\n');

    autopilotEngaged = true;
    broadcastAutopilotState();
    currentYokePercentage = 0.0;

    await new Promise((resolve) => setTimeout(resolve, 100));
    return 0;
};

export const updateAutopilotPayload = async () => {
    if (!autopilotProcess || autopilotProcess.stdin.destroyed) {
        return 0;
    }

    const currentAircraft = getCurrentAircraftState();
    if (!currentAircraft) return 0;

    const cleanWaypoints = getCurrentWaypoints();
    if (!cleanWaypoints || cleanWaypoints.length === 0) return 0;

    const payload = JSON.stringify({
        x: currentAircraft.x,
        y: currentAircraft.y,
        heading: currentAircraft.heading,
        altitude: currentAircraft.altitude,
        waypoints: cleanWaypoints
    });

    autopilotProcess.stdin.write(payload + '\n');
    return 0;
};

export const setInitialAircraftState = (state) => { currentAircraftState = state; };
export const setCurrentAircraftState = (state) => { currentAircraftState = state; };
export const getCurrentAircraftState = () => { return currentAircraftState || null; };

export const setCurrentWaypoints = (waypoints) => { currentWaypoints = waypoints; };
export const getCurrentWaypoints = () => { return currentWaypoints || []; };

export const getAutopilotStatus = async () => {
    if (!autopilotProcess || autopilotProcess.stdin.destroyed) {
        return { status: 'DISENGAGED', message: 'Autopilot not started' };
    }

    let statusText = latestAutopilotStatus;
    if (latestAutopilotStatus === 'MISSION COMPLETE') {
        statusText = 'ROUTE COMPLETE';
    }

    return {
        status: statusText,
        message: `Current state: ${latestAutopilotStatus}`
    };
};

export const stopAutopilotPayload = async () => {
    if (!autopilotEngaged && !autopilotProcess && !javaWorkerProcess) return false;

    console.log('[AUTOPILOT] SHUTTING DOWN ENGINE AND DRIVERS SAFELY.');
    autopilotEngaged = false;
    broadcastAutopilotState();
    currentYokePercentage = 0.0;
    steeringPulseState.isPressed = false;
    steeringPulseState.lastSwitchAt = 0;
    activeKey = null;
    javaCommandQueue.length = 0;

    if (javaWorkerProcess) {
        sendJavaCommand('RELEASE_ALL');
        sendJavaCommand('EXIT');
        javaWorkerProcess.kill();
        javaWorkerProcess = null;
        javaWorkerReady = false;
        javaWorkerBackend = null;
    }

    if (autopilotProcess) {
        autopilotProcess.kill();
        autopilotProcess = null;
        latestAutopilotStatus = 'DISENGAGED';
        currentYokePercentage = 0.0;
        broadcastJavaStatus();
        return true;
    }
    broadcastJavaStatus();
    return false;
};

export const getAutopilotState = () => {
    return {
        isRunning: !!autopilotProcess && !autopilotProcess.killed,
        engaged: autopilotEngaged,
        pid: autopilotProcess?.pid
    };
};

function toolOnPath(name) {
    const probe = process.platform === 'win32' ? 'where' : 'which';
    try {
        const out = spawnSync(probe, [name], { encoding: 'utf8' }).stdout?.trim().split(/\r?\n/)[0];
        return !!(out && fs.existsSync(out.trim()));
    } catch {
        return false;
    }
}

// Tell the user exactly how to fix a missing keyboard-input backend.
function inputBackendFix(workerError) {
    if (process.platform === 'darwin') {
        return 'Grant Accessibility permission to this app in System Settings → Privacy & Security → Accessibility (or run: brew install cliclick).';
    }
    if (process.platform === 'linux') {
        const wayland = Boolean(process.env.WAYLAND_DISPLAY) || process.env.XDG_SESSION_TYPE === 'wayland';
        if (wayland) {
            // ydotool ships inside the app now — the only remaining blocker is
            // /dev/uinput permission, which the in-app one-click fix handles.
            if (!resolveYdotoolBinary() && workerError && /ydotool/i.test(workerError)) {
                return 'The bundled ydotool is missing — reinstall 24Flight Desktop. (System fallback: sudo apt install ydotool.)';
            }
            return 'Use “Fix it for me” below — 24Flight adds your account to the input group and sets up /dev/uinput so ydotool can send keys.';
        }
        return 'Install xdotool (sudo apt install xdotool).';
    }
    return 'Reinstall 24Flight Desktop, or check the Java worker error above.';
}

// Can the one-click privileged setup plausibly fix the input problem?
function inputProblemCanAutoFix(workerError) {
    if (process.platform !== 'linux') return false;
    const wayland = Boolean(process.env.WAYLAND_DISPLAY) || process.env.XDG_SESSION_TYPE === 'wayland';
    if (!wayland) return false;
    if (/ydotool/i.test(workerError || '')) return true;
    const perms = inputPermissionStatus();
    return !perms.inInputGroup || !perms.uinputWritable;
}

/**
 * Pre-flight check run before the autopilot is allowed to engage.
 * Every problem comes back with plain-language fix instructions so the
 * page can tell the user what to do instead of failing silently.
 * The Java worker is started (if needed) so the backend is proven, not
 * just guessed — a ready worker with a real backend is required.
 */
export const checkAutopilotReadiness = async () => {
    const problems = [];

    const binaryPath = resolveAutopilotBinaryPath();
    if (!fs.existsSync(binaryPath)) {
        problems.push({
            id: 'binary',
            title: 'Autopilot engine is missing',
            detail: `No autopilot binary was found at ${binaryPath}.`,
            fix: 'Reinstall 24Flight Desktop. If you are running from source, build it first with: npm run build:autopilot',
        });
    }

    const jarPath = resolveJarPath();
    if (!fs.existsSync(jarPath)) {
        problems.push({
            id: 'jar',
            title: 'Keyboard input worker is missing',
            detail: `InputWorker.jar was not found at ${jarPath}.`,
            fix: 'Reinstall 24Flight Desktop. If you are running from source, build it first with: npm run build:apinputworker',
        });
    }

    const javaExe = findJavaExecutable();
    let javaOk = false;
    try {
        const probe = spawnSync(javaExe, ['-version'], { encoding: 'utf8', timeout: 8000 });
        javaOk = probe.status === 0;
    } catch { /* probe failed below */ }
    if (!javaOk) {
        problems.push({
            id: 'java',
            title: 'Java was not found',
            detail: `Could not run “${javaExe} -version”. The autopilot sends its steering keys through a small Java worker.`,
            fix: process.platform === 'darwin'
                ? 'Install a JDK (brew install --cask temurin), then restart 24Flight.'
                : process.platform === 'win32'
                    ? 'Install a Java runtime (Temurin/Adoptium JDK 17+), then restart 24Flight.'
                    : 'Install a Java runtime (sudo apt install default-jre-headless), then restart 24Flight.',
        });
    }

    // Prove the input worker can actually send keys: start it (if needed)
    // and require a reported backend + WORKER_READY.
    if (javaOk && fs.existsSync(jarPath)) {
        // On Linux/Wayland the app now starts its own ydotoold, so a missing
        // daemon is never the user's problem — only /dev/uinput permission is.
        if (process.platform === 'linux') {
            await ensureYdotoolDaemon().catch(() => false);
        }
        const ready = await initJavaWorker().catch(() => false);
        if (!ready || !javaWorkerReady) {
            const workerError = lastJavaError || 'the worker did not report ready';
            problems.push({
                id: 'input',
                title: 'Keyboard input is not available',
                detail: `The input worker could not start: ${workerError}`,
                fix: inputBackendFix(workerError),
                canAutoFix: inputProblemCanAutoFix(workerError),
            });
        } else if (!javaWorkerBackend || javaWorkerBackend === 'none') {
            problems.push({
                id: 'input',
                title: 'Keyboard input is not available',
                detail: 'The input worker started but no input backend was reported.',
                fix: inputBackendFix(lastJavaError),
                canAutoFix: inputProblemCanAutoFix(lastJavaError),
            });
        }
    }

    return {
        ok: problems.length === 0,
        problems,
        backend: javaWorkerBackend,
        platform: process.platform,
        engaged: autopilotEngaged,
        running: !!autopilotProcess && !autopilotProcess.killed,
    };
};

setInterval(() => {
    updateSteeringInput();
}, 80);

setInterval(() => {
    // Only log while engaged — the idle tick was spamming the console
    // twice a second even with the autopilot off.
    if (!autopilotEngaged) return;
    console.log(`[Loop Tick] Engaged: ${autopilotEngaged} | Yoke Cmd: ${currentYokePercentage}% | Active Key: ${activeKey}`);

    if (currentYokePercentage < -2.0) {
        pressKey('a');
    } else if (currentYokePercentage > 2.0) {
        pressKey('d');
    } else {
        releaseAllKeys();
    }
}, 500);


export default {
    initJavaWorker,
    initAutopilot,
    startAutopilotPayload,
    updateAutopilotPayload,
    getAutopilotStatus,
    getJavaWorkerStatus,
    checkAutopilotReadiness,
    setupInputPermissions,
    stopAutopilotPayload,
    getAutopilotState,
    setCurrentAircraftState,
    setCurrentWaypoints
};
