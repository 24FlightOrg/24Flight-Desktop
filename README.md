# 24Flight Desktop
### Internal name: 24FlightSystem
Downloadable things for 24Flight. Includes autopilot and other things.

## Requirements
- Git LFS(install via ```git lfs install```)
- NodeJS 24.15.0
- CMake 3.10 or newer
- A C++17 compiler
- JDK 26 (both `javac` and `jar` must be on `PATH`)

## Linux build
On Debian or Ubuntu, install the build tools with:

```bash
sudo apt update
sudo apt install build-essential cmake openjdk-26-jdk
```

Then build the Linux packages from the repository root:

```bash
npm ci
npm run build:linux
```

The generated AppImage, deb, and pacman packages are written to `dist/`.

On Arch-based distributions, install the package with:

```bash
sudo pacman -U dist/24flight-*.pacman
```

### Production requirements
The packaged application includes the C++ autopilot and Java worker. End users do not need Node.js, CMake, a C++ compiler, or a JDK. The deb, rpm, and pacman packages request the required Java runtime automatically. AppImage users need a Java runtime installed separately.

## Autopilot keyboard input (Windows / macOS / Linux)

The Java input worker (`apinputworker/InputWorker.jar`) sends the A/D key
presses the autopilot steers with. It picks the right backend for your
operating system at start-up and reports it as `BACKEND:<name>`; the
Autopilot page shows the active backend (or the reason none is available).
You can force a backend with the `INPUTWORKER_BACKEND` environment variable
(`robot`, `xdotool`, `ydotool`, `wtype`, `cliclick`, `osascript`).

| Platform | Backend | What you need |
|---|---|---|
| Windows | `robot` (java.awt.Robot) | Nothing extra — works out of the box. |
| Linux (X11) | `robot`, falling back to `xdotool` | `xdotool` only if Robot is unavailable: `sudo apt install xdotool` |
| Linux (Wayland) | `ydotool`, else `wtype` | Robot/X11 synthetic events are ignored by Wayland compositors, so an external tool is required: `sudo apt install ydotool` (or `wtype` on wlroots compositors such as sway/Hyprland), then run the daemon `ydotoold`. ydotool also needs write access to `/dev/uinput` — running it via `sudo ydotool` or adding yourself to the `input` group works. |
| macOS | `cliclick`, else `osascript`, else `robot` | Grant the **Accessibility** permission to your terminal (or to the 24Flight app) in System Settings → Privacy & Security → Accessibility. Optional but recommended: `brew install cliclick`. |

If no backend is usable the worker prints `ERROR:<reason>` and the
Autopilot page shows it — the autopilot will not steer until a backend is
available, but the rest of the app keeps working.

### Windows:
Visual Studio 2026(not Visual Studio Code, Visual Studio)(you will need to have desktop development with c++ enabled for everything)
MSYS64 with g++ and etc installed
VScode(preferably newest version)
Cmake
### MacOS(intel, not M series):
Cmake
VScode(preferably newest version)
g++ installed with brew
### Linux:
g++ installed
cmake installed
JDK 26 installed