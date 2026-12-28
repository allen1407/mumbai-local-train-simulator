<div align="center">

[![Mumbai Local 3D, a free Mumbai local train simulator](docs/cover.jpg)](https://mumbai-local-3d.amplify.app)

# 🚆 Mumbai Local 3D: Mumbai Local Train Simulator

**The whole Mumbai local, in 3D, in your browser. Pick a station. Squeeze in. Hold on.**

A free **Mumbai local train simulator game** you play online, with no download. It has every Western, Central, Harbour, Trans-Harbour and Uran line train, plus the metro and monorail, running on a real **3D map of Mumbai**.

## [▶️ Play it now, free](https://mumbai-local-3d.amplify.app)

<sub>Nothing to install. Works on laptops and phones.</sub>

[![License: MIT](https://img.shields.io/badge/license-MIT-FFD21C.svg)](LICENSE)
![Three.js](https://img.shields.io/badge/three.js-3D-4B2A86.svg)
![Runs in the browser](https://img.shields.io/badge/runs%20in-your%20browser-1A7F48.svg)
[![Map data: OpenStreetMap](https://img.shields.io/badge/map-OpenStreetMap-2D5D78.svg)](https://www.openstreetmap.org/copyright)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-E0402F.svg)](#-help-build-it)

![A ride through the simulator: flying over the city, boarding a crowded local, the driver's view, changing at Kurla, and Mumbai at night](docs/ride.webp)

### [Get on board](https://mumbai-local-3d.amplify.app) · [Local train map and station list](https://mumbai-local-3d.amplify.app/mumbai-local-train-map.html) · [Take a challenge](#-train-spotter-challenges) · [See how it works](#-how-it-works)

</div>

---

## 🎟️ Your trip, stop by stop

<table>
<tr>
<td width="50%"><img src="docs/plan.jpg" alt="The trip planner showing Dadar to Nerul with a change at Kurla"><br><b>1. Pick where you're going</b><br>Choose two stations. It finds the trains and tells you where to change.</td>
<td width="50%"><img src="docs/platform.jpg" alt="Waiting on the platform at Dadar with the train indicator board"><br><b>2. Wait on the platform</b><br>Read the indicator. Slow or fast? Here comes one now!</td>
</tr>
<tr>
<td><img src="docs/arrive.jpg" alt="A purple and white local train standing at Dadar"><br><b>3. Squeeze in</b><br>It's crowded, just like the real thing. Press <b>Board the train</b>.</td>
<td><img src="docs/ride.jpg" alt="The view from the door inside a crowded local"><br><b>4. Ride at the door</b><br>Look around, listen to the announcements, then get off at any stop.</td>
</tr>
<tr>
<td><img src="docs/change.jpg" alt="The change screen at Kurla, from the Central Line to the Harbour Line"><br><b>5. Change lines</b><br>Follow the dotted path across to your next train.</td>
<td><img src="docs/driver.jpg" alt="The view from the driver's seat"><br><b>6. Sit up front</b><br>Switch to <b>Driver</b> and watch the tracks rush by.</td>
</tr>
</table>

## 🏙️ One city, three moods

| By metro | By night | From the sky |
|:---:|:---:|:---:|
| ![Metro Line 1 on its viaduct](docs/metro.jpg) | ![A local train at night with lit windows](docs/night.jpg) | ![South Mumbai from above](docs/city.jpg) |
| Glide above the traffic | Windows and trains light up | Spin, zoom and explore |

## 🏆 Train spotter challenges

How many can you finish?

- [ ] 🟡 **Easy:** ride from Churchgate to Marine Lines and get off
- [ ] 🟡 **Easy:** turn the city to night and find a train with its lights on
- [ ] 🟠 **Medium:** change trains at Dadar without missing your next one
- [ ] 🟠 **Medium:** fly along Metro Line 1 from the driver's seat
- [ ] 🔴 **Hard:** get from Virar to Panvel, with two changes on the way
- [ ] 🔴 **Hard:** turn on **Ride the full stretch** and don't skip a single second
- [ ] 🟣 **Explorer:** find a line that isn't built yet

Finished them all? Give the repo a ⭐ and [tell us your favourite station](https://github.com/allen1407/mumbai-local-train-simulator/issues).

## 🔢 Big numbers

| 🚆 | 🛤️ | 🚉 | 🏢 |
|:---:|:---:|:---:|:---:|
| **5,339** | **34** | **135** | **749,000** |
| train trips in one simulated day | lines and branches, built and planned | suburban stations | buildings in the 3D city |

## 🎫 Get on board

**Easiest way:** open **[mumbai-local-3d.amplify.app](https://mumbai-local-3d.amplify.app)**. The first visit downloads about 16 MB of city, so give it a moment on mobile data.

**To run your own copy,** you need [Node.js](https://nodejs.org) and [Git](https://git-scm.com). Run:

```bash
git clone https://github.com/allen1407/mumbai-local-train-simulator.git
cd mumbai-local-train-simulator
npm install
npm run build
npm start
```

Open **http://localhost:5190** and you're at the station. 

| To do this | Do that |
|---|---|
| Move the map | Drag |
| Zoom | Scroll or pinch |
| Turn and tilt | Right-drag, or twist with two fingers |
| Look around on a train | Drag |
| Follow a whole line | Open any line and press **Fly along** |

## ⚙️ How it works

The trains aren't a looping animation. Each one follows a timetable, stops at the right stations, and waits if there's a train on the track ahead.

| Part | What it does |
|---|---|
| [`src/sim.js`](src/sim.js) | Timetable, track sharing, crowds and the trip planner |
| [`src/map3d.js`](src/map3d.js) | The 3D map, labels and camera |
| [`src/city.js`](src/city.js) | Buildings, roads, traffic and trees |
| [`src/rail3d.js`](src/rail3d.js) | Coaches, platforms, bridges and people |
| [`src/travel.js`](src/travel.js) | Waiting, boarding, riding and getting off |
| [`src/change.js`](src/change.js) | The change-of-line screen |
| [`src/tour.js`](src/tour.js) | Fly along |
| [`src/gfx.js`](src/gfx.js) | Day, noon and night |

Built with **three.js** and **esbuild**. There's no framework, no server and no account.

<details>
<summary><b>Changing the lines or the city</b></summary>
<br>

Lines, stations and opening years are in `tools/network_def.py`, and Marathi names are in `tools/names_mr.py`. After editing them, run `tools/geometry.py <osm folder> data/network.json`, which snaps each line to OpenStreetMap track. `tools/city.py <raw folder> data` rebuilds the city.

These scripts and `tools/basemap.py` need Python with shapely, numpy and pillow, plus raw map downloads that aren't stored here.

</details>

## 🔍 What's real and what's pretend

| Real | Pretend |
|---|---|
| Where the tracks, stations and streets are | The timetable: realistic, but not live |
| About a third of the buildings | The other buildings, which fill in the gaps |
| Satellite ground and hills | Most building heights, which are estimates |
| Which lines were open, checked on 28 December 2026 | People, traffic and how crowded each train is |

> [!IMPORTANT]
> This is for fun and learning. Please don't use it to catch a real train! It isn't connected to Indian Railways or any metro operator.

## 🙌 Help build it

Know your local line by heart? You can help without writing any code. [Open an issue](https://github.com/allen1407/mumbai-local-train-simulator/issues) if a station, stop or name looks wrong, or if there's something you'd love to see. Pull requests are welcome too.

## 📜 Licence and credits

The code is [MIT](LICENSE). Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), and the satellite ground is [Sentinel-2 cloudless 2016](https://s2maps.eu) by EOX. See [all data credits and terms](DATA-LICENSES.md).

<div align="center">
<br>

**पुढील स्टेशन: तुमचं!** <sub>(Next station: yours!)</sub>

</div>
