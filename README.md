# 🚗 Car Circle – Roundabout Traffic Timing Game

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Three.js](https://img.shields.io/badge/Three.js-v0.149-black.svg)](https://threejs.org/)
[![WebGL](https://img.shields.io/badge/Graphics-WebGL-red.svg)](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API)
[![Web Audio API](https://img.shields.io/badge/Web%20Audio-Procedural-green.svg)](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)
[![Zero Build Setup](https://img.shields.io/badge/Setup-Zero%20Build-brightgreen.svg)]()

> Time your launches, find clean gaps in circling traffic, and merge your queue safely into multi-arm 3D roundabouts before the clock runs out in **Car Circle** — built with Three.js, procedural 3D vehicles and biomes, multi-point collision physics, and synthesized Web Audio soundscapes.

---

## 🌟 Key Features

### 🚦 Roundabout Timing & Traffic Simulation
- **One-Tap Merging**: Launch cars from your entry queue along cubic Bézier paths into a continuously flowing roundabout ring.
- **2-Substep Physics & Smart NPC Traffic**: AI vehicles check angular gap safety (`isSafe`), follow leading vehicles smoothly around the ring and exit lanes, and signal right-turn exits with blinking indicators.
- **Progressive Level Scaling**: Each level increases queue size (5 up to 14 cars), roundabout speed, ring traffic density, and unlocks **buses** from Level 3 onward.
- **Countdown & Star Ratings**: The timer begins on your first tap, pulses red during the final 5 seconds, and awards **1 to 3 stars** based on remaining time (`> 45%` for 3 stars, `> 20%` for 2 stars).
- **Responsive Tap Buffer**: Includes a `0.22s` grace buffer when tapping just as the next queued car pulls up to the line.

### 🌍 4 Dynamic 3D Biomes
Biomes rotate every 7 levels, changing arm count, sky/PMREM environment lighting, procedural ground/road textures, and animated centerpieces:
- 🌱 **Greenwood Park** *(4 arms)* — Center fountain with animated water droplets, flowerbeds, hedges, leafy trees, and pastel buildings.
- 🏜️ **Canyon Pass** *(3 arms)* — Warm sunset lighting, stepped sandstone dais, glowing rune obelisk, rocks, and cacti.
- ❄️ **Frost Peak** *(5 arms)* — Clocktower centerpiece, snow-capped pine trees, snow mounds, and falling 3D snow particles.
- 🌃 **Neon Metropolis** *(4 arms)* — Dark cyberpunk skyline with glowing neon curbs, neon-signed towers, and a spinning cyber beacon spire.

### 🚙 Procedural 3D Vehicles & Crash FX
- **6 Vehicle Types**: Beveled extruded 3D **Sedans**, **Hatchbacks**, **Vans**, **Sports Cars**, **Taxis**, and **Buses** with spinning wheels, body roll/pitch suspension, brake lights, and exit blinkers.
- **Multi-Point Collision & Crash Camera**: Checks multi-offset hitboxes along each vehicle's length. Collisions trigger slow-motion camera focus, screen shake, 3D spark/debris/smoke bursts, screen flash, and haptics.
- **Celebration Confetti**: Multi-emitter 2D overlay canvas (`#fx`) celebrates level completions.

### 🎵 Procedural Web Audio Engine
- **Zero Audio Asset Files**: Synthesizes all audio in real time through a dynamics-compressed Web Audio graph.
- **Biome-Adaptive Ambience & SFX**: Includes biome-filtered ambient soundscapes, pentatonic merge pops, wide-gap sparkles, close-call whooshes, crash & horn effects, countdown ticks, star chimes, and win/fail fanfares.

---

## ⌨️ Controls

| Input | Action |
| :--- | :--- |
| **Mouse Click / Touch Tap** (on canvas) | Launch the front car into the roundabout |
| <kbd>Space</kbd> / <kbd>Enter</kbd> / <kbd>Up Arrow</kbd> | Launch car (<kbd>Space</kbd> / <kbd>Enter</kbd> also starts from Menu) |
| <kbd>P</kbd> / <kbd>Esc</kbd> | Pause / Resume game (auto-pauses on tab switch) |

---

## 🛠️ Technologies Used

- **Three.js (`v0.149.0`)**: WebGL 3D scene, instanced scenery/particles, `PCFSoftShadowMap`, `ACESFilmicToneMapping`, and `PMREMGenerator` environment lighting.
- **HTML5 Canvas 2D**: Procedural texture generation (asphalt, grass/terrain, sidewalks, windows) and celebration confetti overlay.
- **Vanilla JavaScript, HTML5 & CSS3**: Responsive mobile/desktop viewport scaling, SVG HUD icons, and `localStorage` persistence (`cc_data`) for level progress and sound preference.
- **Web Audio API**: Procedural sound effects and biome ambient audio.

---

## 📁 Project Structure

```text
car-circle/
├── index.html        # Game UI screens, HUD, SVG icons, and Three.js CDN script
├── style.css         # Responsive arcade UI styling, animations, and mobile media queries
├── script.js         # 3D roundabout simulation, biome builder, vehicle meshes, audio & loop
├── README.md         # Project documentation
├── LICENSE           # MIT License
└── .gitignore        # Git ignore rules
```

---

## 🚀 Setup & Running Locally

**Car Circle** uses CDN-hosted Three.js (`unpkg.com`) and requires no build step or package manager.

### 1. Clone the repository
```bash
git clone https://github.com/jigarsonani1012/car-circle.git
cd car-circle
```

### 2. Run locally
- **Option A**: Open `index.html` directly in any modern WebGL-capable browser.
- **Option B**: Serve via a local HTTP server:
  ```bash
  # Using Python
  python -m http.server 8000

  # Using Node.js
  npx serve .
  ```
- Open `http://localhost:8000` in your browser.

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for details.
