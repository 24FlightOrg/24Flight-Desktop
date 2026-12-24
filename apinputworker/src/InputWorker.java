package Main;

import java.awt.GraphicsEnvironment;
import java.awt.Robot;
import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.List;

/**
 * Cross-platform keyboard injector for the 24Flight autopilot.
 *
 * Protocol (unchanged): stdin lines PRESS_A / RELEASE_A / PRESS_D /
 * RELEASE_D / RELEASE_ALL / EXIT; stdout lines "A DOWN", "A UP", ...,
 * "ALL RELEASED", "WORKER_READY".
 *
 * Windows and X11 desktops are served natively by java.awt.Robot. Robot
 * cannot inject into other applications on Wayland (compositors do not
 * accept synthetic X11 events) and on macOS it needs the Accessibility
 * permission, so Linux/macOS fall back to the operating system's own
 * injection tools:
 *
 *   Linux + Wayland : ydotool (needs the ydotoold daemon + /dev/uinput
 *                     access, or root) or wtype (wlroots compositors only)
 *   Linux + X11     : xdotool (Robot already works, kept as a fallback)
 *   macOS           : cliclick, or osascript/System Events (both need the
 *                     Accessibility permission for the terminal/Java)
 *
 * The worker probes the environment at start-up, prints exactly one
 * "BACKEND:<name>" line, and if the chosen backend turns out to be blocked
 * at run time it reports "ERROR:<reason>" instead of failing silently.
 * Electron (app/src/ipc/index.js) surfaces that error to the user.
 */
public class InputWorker {

    private static String osName() {
        return System.getProperty("os.name", "").toLowerCase();
    }

    private static boolean isWindows() {
        return osName().contains("win");
    }

    private static boolean isMac() {
        return osName().contains("mac") || osName().contains("darwin");
    }

    private static boolean isLinux() {
        return osName().contains("linux");
    }

    private static String env(String name) {
        String v = System.getenv(name);
        return v == null ? "" : v.trim();
    }

    private static boolean isWayland() {
        if (!env("WAYLAND_DISPLAY").isEmpty()) return true;
        return "wayland".equalsIgnoreCase(env("XDG_SESSION_TYPE"));
    }

    /** Locate an executable on PATH, in common install spots, or via pkg-config. */
    private static String findTool(String name, String... extraPaths) {
        String pathVar = env("PATH");
        if (!pathVar.isEmpty()) {
            for (String dir : pathVar.split(File.pathSeparator)) {
                if (dir.isEmpty()) continue;
                File f = new File(dir, name);
                if (f.canExecute()) return f.getAbsolutePath();
            }
        }
        for (String p : extraPaths) {
            File f = new File(p);
            if (f.canExecute()) return f.getAbsolutePath();
        }
        return null;
    }

    private static int runQuiet(String... cmd) {
        try {
            Process p = new ProcessBuilder(cmd)
                    .redirectErrorStream(true)
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .start();
            return p.waitFor();
        } catch (Exception e) {
            return -1;
        }
    }

    /** Minimal backend interface: press/release a single-character key. */
    private interface Backend {
        String name();
        void press(char key) throws Exception;
        void release(char key) throws Exception;
        void releaseAll() throws Exception;
    }

    // ------------------------------------------------------------------ Robot
    private static final class RobotBackend implements Backend {
        private Robot robot;

        RobotBackend() throws Exception {
            if (GraphicsEnvironment.isHeadless()) {
                throw new IllegalStateException("headless environment: no display");
            }
            robot = new Robot();
            robot.setAutoDelay(0);
        }

        public String name() { return "robot"; }

        public void press(char key) throws Exception { robot.keyPress(keyCode(key)); }
        public void release(char key) throws Exception { robot.keyRelease(keyCode(key)); }
        public void releaseAll() throws Exception {
            robot.keyRelease(65); // A
            robot.keyRelease(68); // D
        }

        private static int keyCode(char key) {
            return (int) Character.toUpperCase(key);
        }
    }

    // --------------------------------------------------------------- xdotool
    private static final class XdotoolBackend implements Backend {
        private final String bin;

        XdotoolBackend(String bin) { this.bin = bin; }

        public String name() { return "xdotool"; }

        public void press(char key) throws Exception { run("keydown", String.valueOf(key)); }
        public void release(char key) throws Exception { run("keyup", String.valueOf(key)); }
        public void releaseAll() throws Exception {
            run("keyup", "a");
            run("keyup", "d");
        }

        private void run(String... args) throws Exception {
            List<String> cmd = new ArrayList<>();
            cmd.add(bin);
            for (String a : args) cmd.add(a);
            int code = runQuiet(cmd.toArray(new String[0]));
            if (code != 0) throw new IllegalStateException("xdotool exited with " + code);
        }
    }

    // ---------------------------------------------------------------- ydotool
    private static final class YdotoolBackend implements Backend {
        private final String bin;

        YdotoolBackend(String bin) { this.bin = bin; }

        public String name() { return "ydotool"; }

        public void press(char key) throws Exception { run("keydown", key); }
        public void release(char key) throws Exception { run("keyup", key); }
        public void releaseAll() throws Exception {
            run("keyup", 'a');
            run("keyup", 'd');
        }

        private void run(String action, char key) throws Exception {
            // ydotool key <keycode>:<0|1> — keycodes are evdev; a/d are 30/32.
            int codeNum = (Character.toLowerCase(key) == 'a') ? 30 : 32;
            int down = "keydown".equals(action) ? 1 : 0;
            String spec = codeNum + ":" + down;
            int code = runQuiet(bin, "key", spec);
            if (code != 0) {
                throw new IllegalStateException(
                        "ydotool failed (is ydotoold running and do you have /dev/uinput access?)");
            }
        }
    }

    // ------------------------------------------------------------------ wtype
    private static final class WtypeBackend implements Backend {
        private final String bin;

        WtypeBackend(String bin) { this.bin = bin; }

        public String name() { return "wtype"; }

        public void press(char key) throws Exception { run("-P", String.valueOf(key)); }
        public void release(char key) throws Exception { run("-R", String.valueOf(key)); }
        public void releaseAll() throws Exception {
            run("-R", "a");
            run("-R", "d");
        }

        private void run(String... args) throws Exception {
            List<String> cmd = new ArrayList<>();
            cmd.add(bin);
            for (String a : args) cmd.add(a);
            int code = runQuiet(cmd.toArray(new String[0]));
            if (code != 0) {
                throw new IllegalStateException("wtype failed (wlroots compositor required)");
            }
        }
    }

    // ---------------------------------------------------------------- cliclick
    private static final class CliclickBackend implements Backend {
        private final String bin;

        CliclickBackend(String bin) { this.bin = bin; }

        public String name() { return "cliclick"; }

        public void press(char key) throws Exception { run("kd:" + Character.toLowerCase(key)); }
        public void release(char key) throws Exception { run("ku:" + Character.toLowerCase(key)); }
        public void releaseAll() throws Exception {
            run("ku:a");
            run("ku:d");
        }

        private void run(String arg) throws Exception {
            int code = runQuiet(bin, arg);
            if (code != 0) {
                throw new IllegalStateException(
                        "cliclick failed (grant Accessibility permission to the terminal/Java process)");
            }
        }
    }

    // --------------------------------------------------------------- osascript
    private static final class OsascriptBackend implements Backend {
        private final String bin;

        OsascriptBackend(String bin) { this.bin = bin; }

        public String name() { return "osascript"; }

        public void press(char key) throws Exception { run("keystroke \"" + key + "\""); }
        public void release(char key) throws Exception { /* AppleScript has no key-up; keystroke is instantaneous. */ }
        public void releaseAll() throws Exception { /* nothing held */ }

        private void run(String script) throws Exception {
            int code = runQuiet(bin, "-e",
                    "tell application \"System Events\" to " + script);
            if (code != 0) {
                throw new IllegalStateException(
                        "osascript failed (grant Accessibility permission to the terminal/Java process)");
            }
        }
    }

    // ------------------------------------------------------------- selection
    private static String lastError;

    private static Backend tryRobot() {
        try {
            return new RobotBackend();
        } catch (Throwable t) {
            lastError = "robot unavailable: " + t.getMessage();
            return null;
        }
    }

    private static Backend selectBackend() {
        // Explicit override: INPUTWORKER_BACKEND=robot|xdotool|ydotool|wtype|cliclick|osascript
        String forced = env("INPUTWORKER_BACKEND").toLowerCase();
        if (!forced.isEmpty()) {
            Backend b = buildForced(forced);
            if (b != null) return b;
            // fall through to auto-detection
        }

        if (isWindows()) {
            Backend b = tryRobot();
            if (b != null) return b;
            lastError = "Robot is the only Windows backend and it failed to initialise";
            return null;
        }

        if (isMac()) {
            // Robot works on macOS once the Accessibility permission is granted;
            // cliclick/osascript are the reliable fallbacks. Try Robot first,
            // then the external tools.
            Backend b = tryRobot();
            if (b != null) return b;
            String cliclick = findTool("cliclick", "/opt/homebrew/bin/cliclick", "/usr/local/bin/cliclick");
            if (cliclick != null) return new CliclickBackend(cliclick);
            String osascript = findTool("osascript", "/usr/bin/osascript");
            if (osascript != null) return new OsascriptBackend(osascript);
            lastError = "no usable macOS input backend (install cliclick or grant Accessibility permission)";
            return null;
        }

        if (isLinux()) {
            if (isWayland()) {
                // Robot/X11 synthetic events are ignored by Wayland compositors.
                String ydotool = findTool("ydotool", "/usr/bin/ydotool", "/usr/local/bin/ydotool");
                if (ydotool != null) return new YdotoolBackend(ydotool);
                String wtype = findTool("wtype", "/usr/bin/wtype", "/usr/local/bin/wtype");
                if (wtype != null) return new WtypeBackend(wtype);
                lastError = "Wayland detected but neither ydotool nor wtype is installed "
                        + "(sudo apt install ydotool, then run: ydotoold)";
                return null;
            }
            // X11 (or unknown session): Robot, then xdotool.
            Backend b = tryRobot();
            if (b != null) return b;
            String xdotool = findTool("xdotool", "/usr/bin/xdotool", "/usr/local/bin/xdotool");
            if (xdotool != null) return new XdotoolBackend(xdotool);
            lastError = "no usable X11 input backend (install xdotool)";
            return null;
        }

        Backend b = tryRobot();
        if (b != null) return b;
        lastError = "unsupported operating system: " + System.getProperty("os.name");
        return null;
    }

    private static Backend buildForced(String forced) {
        switch (forced) {
            case "robot":
                return tryRobot();
            case "xdotool": {
                String t = findTool("xdotool", "/usr/bin/xdotool", "/usr/local/bin/xdotool");
                return t != null ? new XdotoolBackend(t) : null;
            }
            case "ydotool": {
                String t = findTool("ydotool", "/usr/bin/ydotool", "/usr/local/bin/ydotool");
                return t != null ? new YdotoolBackend(t) : null;
            }
            case "wtype": {
                String t = findTool("wtype", "/usr/bin/wtype", "/usr/local/bin/wtype");
                return t != null ? new WtypeBackend(t) : null;
            }
            case "cliclick": {
                String t = findTool("cliclick", "/opt/homebrew/bin/cliclick", "/usr/local/bin/cliclick");
                return t != null ? new CliclickBackend(t) : null;
            }
            case "osascript": {
                String t = findTool("osascript", "/usr/bin/osascript");
                return t != null ? new OsascriptBackend(t) : null;
            }
            default:
                return null;
        }
    }

    public static void main(String[] args) {
        Backend backend = selectBackend();
        if (backend == null) {
            System.out.println("BACKEND:none");
            System.out.println("ERROR:" + (lastError != null ? lastError : "no input backend available"));
            System.out.flush();
            return;
        }

        System.out.println("BACKEND:" + backend.name());
        System.out.println("WORKER_READY");
        System.out.flush();

        try {
            BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
            String line;
            while ((line = reader.readLine()) != null) {
                line = line.trim().toUpperCase();
                if (line.isEmpty()) continue;

                if (line.equals("EXIT")) break;

                try {
                    switch (line) {
                        case "PRESS_A":
                            backend.press('A');
                            System.out.println("A DOWN");
                            break;
                        case "RELEASE_A":
                            backend.release('A');
                            System.out.println("A UP");
                            break;
                        case "PRESS_D":
                            backend.press('D');
                            System.out.println("D DOWN");
                            break;
                        case "RELEASE_D":
                            backend.release('D');
                            System.out.println("D UP");
                            break;
                        case "RELEASE_ALL":
                            backend.releaseAll();
                            System.out.println("ALL RELEASED");
                            break;
                        default:
                            break;
                    }
                } catch (Exception e) {
                    System.out.println("ERROR:" + e.getMessage());
                }
                System.out.flush();
            }
        } catch (Exception e) {
            System.err.println("JAVA_ERROR: " + e.getMessage());
        } finally {
            try { backend.releaseAll(); } catch (Exception ignored) { /* nothing held */ }
        }
    }
}
