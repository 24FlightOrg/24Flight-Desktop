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