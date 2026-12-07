# Intelligent Drone Flight Path Planning for 3D Reconstruction

A web-based application for planning drone flight paths to support 3D photogrammetry workflows using interactive 3D terrain, building selection, and customizable flight/no-flight zones.

## Prerequisites

- **Bun** (v1.1+ recommended)
- **Git**

## Quickstart Guide

```bash
git clone [https://github.com/2026-2027-Capstone-Projects/Intelligent-Drone-Flight-Path-Planning-for-3D-Reconstruction.git](https://github.com/2026-2027-Capstone-Projects/Intelligent-Drone-Flight-Path-Planning-for-3D-Reconstruction.git)
cd Intelligent-Drone-Flight-Path-Planning-for-3D-Reconstruction
bun install
bun run dev -- --host
(SSH Tunnel: ssh -L 5173:localhost:5173 your_onid@flip1.engr.oregonstate.edu)

Verification Checks
Bash
bun run check      # Biome linting
bun run typecheck  # TypeScript
bun run build      # Production build
```
