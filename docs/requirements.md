# Functional & System Requirements

- **Project:** Intelligent Drone Flight Path Planning for 3D Reconstruction
- **Term:** Fall 2026 – Repo Checkpoint 2

## 1. Overview & Problem Statement

Planning drone flight paths for 3D photogrammetry by hand is tedious and error-prone. Inconsistent image overlap, missing angles, and inaccurate camera pitch frequently lead to incomplete or distorted 3D surface models. Our goal is to build an automated web application that takes target building geometry, spatial flight constraints, and camera acquisition parameters to generate optimized 3D flight trajectories, waypoint sequences, and camera gimbal angles tailored for high-quality 3D reconstruction.

## 2. Functional Requirements

- **FR1 (Interactive 3D Globe & Building Selection):** The system shall render an interactive 3D map interface using CesiumJS with OSM Buildings, enabling users to inspect terrain and select target buildings to generate an operating bounding box (`src/boundingBox.ts`).
- **FR2 (Operating Bounding Box Configuration):** Upon building selection, the system shall generate an editable 3D bounding volume with configurable horizontal and vertical buffers (in meters) capped at the FAA Part 107 altitude ceiling (`MAX_ALTITUDE_AGL_M = 120 m`).
- **FR3 (Flight & No-Flight Zone Management):** Users shall be able to add, position (via east/north offsets), and resize multiple 3D flight zones and no-flight exclusion zones anchored to a selected target building, and view the resulting workable ground area in square meters.
- **FR4 (Client-Side Input Validation & Visual Feedback):** The frontend shall validate all buffer and zone parameters before rendering (`validateBuffer`, `validateBoundingBox`, `zoneFromSpec`), retaining the last valid geometry and displaying inline validation errors or overlap warnings rather than crashing the Cesium viewer.

## 3. Non-Functional Requirements

- **NFR1 (Response Latency):** Bounding box recalculations and zone updates must render interactively in under 100 ms; trajectory calculations for standard orbital paths must finish in under 500 ms.
- **NFR2 (Coordinate & Area Precision):** Local ENU offsets and WGS84 coordinate transformations must use Cesium's built-in ellipsoid math with ground area accuracy within 0.1% at site scale.
- **NFR3 (Regulatory Altitude Compliance):** All generated flight volumes and waypoints must enforce a hard maximum ceiling of 120 m above ground level (AGL).

## 4. Acceptance Criteria

- **AC1 (Zone & Bounds Validation):** Entering negative buffers, horizontal buffers above 200 m, or out-of-range zone offsets displays an inline error message and preserves the previous valid 3D volume.
- **AC2 (CI Build & Type Safety):** Every pull request passes automated Biome linting (`bun run check`), TypeScript type-checking (`bun run typecheck`), and production bundle compilation (`bun run build`) in GitHub Actions.
