# Technical Design & System Architecture

**Project:** Intelligent Drone Flight Path Planning for 3D Reconstruction  
**Term:** Fall 2026 – Repo Checkpoint 2

## 1. System Context & Architecture

We use a decoupled architecture to keep heavy geometric computations separate from user interface rendering:
- **Frontend:** Built with React, TypeScript, Vite, and CesiumJS (`vite-plugin-static-copy`). Handles 3D globe visualization, building selection, zones, and waypoint overlays.
- **Backend (Planned):** Python and FastAPI for array transformations and path planning routines using NumPy/SciPy.

## 2. Operating Bounding Box & Zones

Managed client-side in `src/boundingBox.ts`, handling building centroid estimation (30 m square default footprint), horizontal/vertical buffer validations, 120 m AGL FAA altitude ceiling enforcement, and workable ground area grid calculations.

## 3. Deployment Plan & Production Target

Hosted on the **OSU FLIP environment** (`flip1.engr.oregonstate.edu`) via Vite (`bun run dev -- --host`) with SSH tunneling (`-L 5173:localhost:5173`).
- **Rollback Path:** Revert offending merge commit (`git revert -m 1 <merge_commit_sha>`), merge via expedited PR, and restart Vite on FLIP.
