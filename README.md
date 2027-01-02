<div align="center">

<img width="100%" alt="Make3D" src="./Logo.png" />

<br/>
<br/>

<strong>Transform any SVG into a stunning 3D model. Customize, animate, preview, and export in seconds.</strong>

<br/>
<br/>

[![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![Three.js](https://img.shields.io/badge/Three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-000000?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-000000?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-000000?style=flat-square)](./LICENSE)

</div>

<br/>

https://github.com/user-attachments/assets/eaa35f10-2635-4595-8841-2f094c7cbcbe

Make3D is an open-source browser editor that turns SVG files into 3D models with PBR materials, a fully controllable light, stylized effects, a keyframe timeline, and export to images, video, 3D files, or a standalone HTML snippet. There are no accounts and no server uploads: the model is built, rendered, animated, and encoded on your machine.

Make3D builds on a line of three projects: Vecto3D by Lakshay Bhushan, Make3D by amaancoderx, and the current version forked from it by Sergey Ivanov (thesol.ru). See [Credits](#credits) and [License](#license).

---

## Features

### Model

| Category         | What you can do                                                                                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Geometry**     | Extrusion depth, bevel toggle, bevel thickness, size, and smoothness                                                                                                             |
| **Material**     | 8 presets (Matte Metal, Brushed Metal, Polished Metal, Glossy Plastic, Matte Plastic, Clear Glass, Frosted Glass, Custom) plus roughness, metalness, clearcoat, and transmission |
| **Custom Color** | Override all SVG colors with a single color                                                                                                                                      |
| **Rotation**     | Static X / Y / Z angles                                                                                                                                                          |
| **Position**     | X / Y / Z offsets with a one-click reset                                                                                                                                         |

### Lighting and environment

| Category        | What you can do                                                                                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Light**       | A single point light on a sphere around the model: color, intensity, distance, X / Y offsets, diffusion, shadow softness (PCSS soft shadows), and a shadow toggle |
| **Environment** | 9 HDRI presets (Apartment, City, Dawn, Forest, Lobby, Park, Studio, Sunset, Warehouse) or a custom HDRI, with environment intensity                               |
| **Plate**       | A reflective plate under the model: distance, its own material preset, roughness, metalness, clearcoat, and custom color                                          |
| **Scene**       | Background color and a toggleable grid floor                                                                                                                      |
| **Display**     | Bloom and bloom intensity                                                                                                                                         |

### Effects and look

| Category            | What you can do                                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Effects - ASCII** | Renders the scene as a dot/shape grid in 8 shapes (Mixed, Blocks, Circles, Lines, Diagonal, Cross, Diamond, Hash) with Original or Duotone color, adjustable size, brightness, and spacing, plus Reset and Randomize buttons |
| **Post-Processing** | Bloom (strength), Chromatic Aberration (offset), and Film Grain (intensity), each toggleable                                                                                                                                 |
| **Adjustments**     | Exposure, Contrast, and Saturation                                                                                                                                                                                           |
| **Camera**          | Target X / Y, distance, azimuth, polar angle, FOV, and Reset Camera                                                                                                                                                          |
| **Compare**         | Draggable before/after slider between the flat SVG and the 3D render                                                                                                                                                         |

### Keyframe timeline

An After Effects-style timeline animates numeric parameters of the scene.

- 25 animatable parameters in six groups: **Transform** (rotation X/Y/Z, position X/Y/Z), **Camera** (azimuth, polar, distance, FOV), **Light** (intensity, distance, offsets), **Material** (roughness, metalness, clearcoat, transmission, env intensity), **Adjustments** (exposure, contrast, saturation), and **Effects** (bloom, post-processing bloom, chromatic offset, film intensity)
- Keyframes interpolate linearly; playback, scrubbing, and video export all sample the timeline through the same code path
- Duration from 5 to 300 seconds (10 by default); the playhead snaps to 0.1 s steps
- Keyframes can be dragged, edited, or removed; removing the last keyframe removes the track

| Shortcut                | Action                       |
| ----------------------- | ---------------------------- |
| `K`                     | Add a keyframe               |
| `Space`                 | Play / pause                 |
| `←` / `→`               | Step the playhead by 0.1 s   |
| `Backspace` / `Delete`  | Delete the selected keyframe |
| Double-click a keyframe | Delete it                    |
| `T`                     | Show / hide the timeline     |
| `W`                     | Show / hide the render panel |

The `W` and `T` shortcuts also work on a Cyrillic keyboard layout (`Ц` / `Е`).

### Projects

- **Save / Open**: the whole scene (SVG, every setting, the timeline) is stored as a compact binary `.kch` project file
- **Autosave**: changes are written to the Origin Private File System 2 seconds after the last edit and restored on the next visit
- **Reset**: returns every setting to its default and clears the timeline

---

## Export

| Format          | Details                                                                                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PNG**         | Rendered at 3x resolution with all post-processing; the ASCII overlay is composited on top so the file matches the preview                                                                                                         |
| **Crop PNG**    | Frame the shot in a dedicated viewer, choose an aspect ratio (1:1, 3:4, 4:3, 16:9, 9:16) and output width                                                                                                                          |
| **WEBM 30 FPS** | Offline render of the keyframe timeline. Each frame is rendered at its exact time and encoded with WebCodecs (VP9, falling back to VP8), with a MediaRecorder fallback if WebCodecs is unavailable. Requires at least one keyframe |
| **STL**         | Binary mesh for 3D printing and CAD                                                                                                                                                                                                |
| **GLB / GLTF**  | glTF with PBR materials (transmission, clearcoat, IOR, sheen); textures are embedded when enabled                                                                                                                                  |
| **Get Embed**   | Copies a standalone Three.js HTML snippet of the current scene to the clipboard                                                                                                                                                    |
| **Get HTML**    | Downloads the same standalone HTML as a file                                                                                                                                                                                       |

The standalone HTML loads Three.js from a CDN through an import map, so it needs no build step and no npm. It reproduces the material, light (including PCSS shadow softness), camera FOV, grid, position offsets, ASCII overlay, bloom, chromatic aberration, film grain, exposure, contrast, and saturation. It uses a built-in studio environment instead of the selected HDRI preset and does not include the timeline or the plate.

STL, GLB, and GLTF contain geometry and materials only. Screen-space effects such as ASCII, bloom, and color grading cannot be encoded into a 3D file.

---

## Quick Start

Requirements: Node.js 26.3.1 (see `.nvmrc`; enforced by `.npmrc`) or Bun 1.4.5 or newer.

```bash
# Clone the repo
git clone https://github.com/BronyDust/make3d.git
cd make3d

# Install dependencies
npm install
# or
bun install

# Start the dev server
npm run dev

# Production build (formats the code with Prettier first unless NODE_ENV=production)
npm run build
npm run start

# Lint and format
npm run lint
npm run format
```

Open [http://localhost:3000](http://localhost:3000) in a browser. Safari shows a warning because of its limited WebGL support; you can continue anyway, but Chrome, Edge, or Firefox are recommended.

### Environment variables

| Variable               | Required | Purpose                                            |
| ---------------------- | -------- | -------------------------------------------------- |
| `NEXT_PUBLIC_BLOB_URL` | No       | Base URL for texture maps; defaults to `/textures` |

The layout also loads Umami Analytics and Vercel Analytics. Remove or replace them in `app/layout.tsx` when self-hosting.

---

## How to Use

1. Drop an SVG onto the canvas, click to upload, or paste SVG code from the clipboard. Uploaded files are sanitized with DOMPurify before parsing.
2. Adjust the settings in the render panel: Geometry, Material, Light, Environment, Effects, Post-Processing, Adjustments, Camera, Scene, Plate, Rotation, Position, Display.
3. Press `T` to open the timeline, move the playhead, and press `K` to add keyframes for any parameter you change.
4. Press `Space` to preview the animation, or scrub through it with the arrow keys.
5. Use the **Compare** button to check the result against the source SVG.
6. Export from the **File** menu: Save, Open, Export Image (PNG, Crop), Export Video (WEBM 30FPS), Export Model (STL, GLB, GLTF), Get Embed, Get HTML.

### Menus

| Menu      | Items                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------- |
| **File**  | Save, Open, Export Image (PNG, Crop), Export Video (WEBM 30FPS), Export Model (STL, GLB, GLTF), Get Embed, Get HTML |
| **SVG**   | Change (load a different SVG)                                                                                       |
| **View**  | Keyframes (`T`), Render (`W`)                                                                                       |
| **About** | Source, License, Credits                                                                                            |

On mobile screens the render panel opens from the **EDIT** button in the header.

---

## Panels at a Glance

```
GEOMETRY          depth, bevel (enabled, thickness, size, smoothness)
MATERIAL          preset, roughness, metalness, clearcoat, custom color
LIGHT             color, intensity, distance, X/Y offset, diffusion, shadow softness, render shadows
ENVIRONMENT       enabled, HDRI preset, intensity
EFFECTS           none | ASCII (size, brightness, spacing, shape, color, reset, randomize)
POST-PROCESSING   bloom (strength), chromatic aberration (offset), film grain (intensity)
ADJUSTMENTS       exposure, contrast, saturation
CAMERA            target X/Y, distance, azimuth, polar, FOV, reset camera
SCENE             grid
PLATE             enabled, distance, material preset, roughness, metalness, clearcoat, custom color
ROTATION          X angle, Y angle, Z angle
POSITION          X/Y/Z offset, reset position
DISPLAY           bloom, intensity
```

---

## Project Structure

```
make3d/
├── app/
│   ├── page.tsx              # Editor: canvas, header menus, upload screen, modals
│   ├── edit/page.tsx         # Redirects to /
│   ├── layout.tsx            # Fonts, theme provider, metadata, analytics
│   └── api/geo/route.ts      # Visitor country lookup (@vercel/functions)
├── components/
│   ├── edit/                 # Render panel, timeline, ASCII overlay, viewport, mobile tab bar
│   ├── previews/             # Model preview, SVG extrusion, environment and material presets
│   ├── controls/             # Material, environment, texture, and background controls
│   ├── forms/                # SVG upload, drag-and-drop, and paste
│   ├── modals/               # Crop export, Get Embed, video result, About dialogs
│   ├── layouts/              # Nav, footer, theme provider
│   └── ui/                   # Shared UI primitives (Radix, shadcn-style)
├── hooks/                    # Mobile detection, texture preloader, debounce
├── lib/
│   ├── store.ts              # Zustand editor state
│   ├── keyframes.ts          # Keyframe tracks and linear interpolation
│   ├── animatable-params.ts  # Registry of animatable parameters
│   ├── project-file.ts       # .kch project serialization (kiwi-schema)
│   ├── autosave.ts           # Debounced OPFS autosave with localStorage stash
│   ├── exporters.ts          # PNG, STL, GLB, GLTF exporters
│   ├── webm-exporter.ts      # Offline WebM render (WebCodecs / MediaRecorder)
│   ├── export-compositor.ts  # Composites the ASCII overlay into image exports
│   ├── scene-html.ts         # Standalone Three.js HTML generator
│   ├── shadow-pcss.ts        # PCSS soft-shadow shader patch
│   ├── light-diffusion.ts    # Light diffusion shader helper
│   ├── svg-sanitizer.ts      # DOMPurify-based SVG sanitizing
│   ├── texture-cache.ts      # Texture cache
│   ├── memory-manager.ts     # Three.js resource tracking
│   ├── constants.ts          # Material, bevel, environment, texture, resolution presets
│   └── types.ts              # Shared types
├── public/                   # Logo, fonts, texture maps, social images
└── styles/                   # Global CSS
```

---

## Tech Stack

| Layer           | Library                                                  |
| --------------- | -------------------------------------------------------- |
| Framework       | Next.js 16 (App Router, Turbopack), React 19, TypeScript |
| 3D Rendering    | Three.js, React Three Fiber, Drei                        |
| Post-Processing | @react-three/postprocessing, postprocessing              |
| State           | Zustand                                                  |
| UI              | Tailwind CSS v4, Radix UI, lucide-react, sonner          |
| Animation       | Motion (Framer Motion)                                   |
| Video           | WebCodecs VideoEncoder, webm-muxer, MediaRecorder        |
| Project files   | kiwi-schema                                              |
| SVG safety      | DOMPurify                                                |
| HDRI            | @pmndrs/assets                                           |

---

## Credits

| Step | Project                  | Author                                                                                                                         |
| ---- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| 1    | Vecto3D                  | [Lakshay Bhushan](https://github.com/lakshaybhushan) created the original software                                             |
| 2    | Make3D                   | [amaancoderx](https://github.com/amaancoderx) built Make3D on top of Vecto3D                                                   |
| 3    | Make3D (this repository) | [Sergey Ivanov](https://github.com/BronyDust) ([thesol.ru](https://thesol.ru)) forked that Make3D and made the current version |

The current version adds the keyframe timeline, WebM export, project files with autosave, the light and plate controls, PCSS soft shadows, and other improvements over previous versions.

---

## License

Released under the [MIT License](./LICENSE) with additional attribution conditions:

1. The copyright notice and permission notice must be included in all copies or substantial portions of the software.
2. Any distribution or public use of the software, in source or compiled form, must retain visible attribution to both the original author, Lakshay Bhushan, and the modifier, Sergey Ivanov (thesol.ru), for example in the application's About/Credits section or its public repository description.
3. Modified files must carry prominent notices stating that they were changed.

The full text is available in the application under **About → License**.

---

## Contributing

Pull requests are welcome. For major changes, open an issue first to discuss the direction. Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before submitting.

---

<div align="center">

If you find Make3D useful, give it a star and share it with others.

</div>
