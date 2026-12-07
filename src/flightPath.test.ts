import { describe, expect, it } from "vitest";
import { type BoundingBox, FALLBACK_BUILDING_HEIGHT_M } from "./boundingBox.ts";
import {
  generateFlightPath,
  type ObstacleBuilding,
} from "./flightPath.ts";

// Around Corvallis, OR (~44.564° N, -123.272° W)
const selectedBuilding = {
  elementId: 1001,
  name: "Target Hall",
  latitude: 44.564,
  longitude: -123.272,
  height: 24,
};

// Generous box so lateral detours aren't immediately clamped back
const wideBox: BoundingBox = {
  west: -123.274,
  south: 44.5625,
  east: -123.27,
  north: 44.5655,
  minAltitude: 0,
  maxAltitude: 100,
};

function horizontalDistanceMeters(
  a: { longitude: number; latitude: number },
  b: { longitude: number; latitude: number },
): number {
  const cosLat = Math.cos((b.latitude * Math.PI) / 180);
  const dx = (a.longitude - b.longitude) * 111_320 * cosLat;
  const dy = (a.latitude - b.latitude) * 110_540;
  return Math.hypot(dx, dy);
}

describe("generateFlightPath obstacle avoidance", () => {
  it("routes laterally around a surrounding obstacle when it intersects the path", () => {
    const clearance = 8;
    // ~128m east of selectedBuilding (-123.272), right along the orbit radius
    const obstacle: ObstacleBuilding = {
      elementId: 2002,
      name: "East Neighbor",
      longitude: -123.2704,
      latitude: 44.564,
      height: 80, // Too tall to climb over within 100m box
      radiusMeters: 15,
    };

    const withoutObstacles = generateFlightPath("orbit", selectedBuilding, wideBox, {
      turns: 1,
      pointsPerTurn: 16,
      obstacles: [],
      clearanceMeters: clearance,
      allowClimbAvoidance: true,
    });

    const withObstacles = generateFlightPath("orbit", selectedBuilding, wideBox, {
      turns: 1,
      pointsPerTurn: 16,
      obstacles: [obstacle],
      clearanceMeters: clearance,
      allowClimbAvoidance: true,
    });

    expect(withObstacles.length).toBe(withoutObstacles.length);

    // Exclude ground takeoff/landing endpoints (first and last)
    const airbornePoints = withObstacles.slice(1, -1);
    const minSafeRadius = (obstacle.radiusMeters ?? 15) + clearance;

    const minActualDist = Math.min(
      ...airbornePoints.map((wp) => horizontalDistanceMeters(wp, obstacle)),
    );
    expect(minActualDist).toBeGreaterThanOrEqual(minSafeRadius - 0.5);

    for (const wp of airbornePoints) {
      const dist = horizontalDistanceMeters(wp, obstacle);
      expect(dist).toBeGreaterThanOrEqual(minSafeRadius - 0.5);
    }
  });

  it("climbs over a short obstacle when climb avoidance is allowed and within box ceiling", () => {
    const clearance = 8;
    const shortObstacle: ObstacleBuilding = {
      elementId: 2003,
      name: "Short Shed",
      longitude: -123.2704,
      latitude: 44.564,
      height: 12, // safeCeiling = 20m, well under wideBox.maxAltitude (100m)
      radiusMeters: 15,
    };

    const path = generateFlightPath("orbit", selectedBuilding, wideBox, {
      turns: 1,
      pointsPerTurn: 16,
      obstacles: [shortObstacle],
      clearanceMeters: clearance,
      allowClimbAvoidance: true,
    });

    const airbornePoints = path.slice(1, -1);
    const maxAlt = Math.max(...airbornePoints.map((wp) => wp.altitude));
    expect(maxAlt).toBeGreaterThanOrEqual(shortObstacle.height! + clearance);
  });

  it("uses FALLBACK_BUILDING_HEIGHT_M when a building has no height property", () => {
    const heightlessBuilding = {
      elementId: 1002,
      latitude: 44.564,
      longitude: -123.272,
      height: undefined,
    };

    const path = generateFlightPath("helix", heightlessBuilding, wideBox, {
      turns: 2,
      pointsPerTurn: 12,
      obstacles: [],
    });

    expect(path.length).toBeGreaterThan(2);
    expect(FALLBACK_BUILDING_HEIGHT_M).toBe(10);
    for (const wp of path) {
      expect(Number.isFinite(wp.heading)).toBe(true);
      expect(Number.isFinite(wp.pitch)).toBe(true);
      expect(wp.pitch).toBeGreaterThanOrEqual(-85);
      expect(wp.pitch).toBeLessThanOrEqual(85);
    }
  });

  it("exposes clamping conflict when an obstacle sits right on the bounding box edge", () => {
    // Tight box where eastern edge is only ~30m east of target
    const tightBox: BoundingBox = {
      west: -123.2724,
      south: 44.5637,
      east: -123.27162,
      north: 44.5643,
      minAltitude: 0,
      maxAltitude: 40,
    };

    const edgeObstacle: ObstacleBuilding = {
      elementId: 2004,
      longitude: -123.27172,
      latitude: 44.564,
      height: 60,
      radiusMeters: 15,
    };

    const path = generateFlightPath("orbit", selectedBuilding, tightBox, {
      obstacles: [edgeObstacle],
      clearanceMeters: 10,
      allowClimbAvoidance: true,
    });

    // Final clampToBox enforces tightBox.east even if safeRadius wants to push further east
    for (const wp of path) {
      expect(wp.longitude).toBeLessThanOrEqual(tightBox.east);
      expect(wp.longitude).toBeGreaterThanOrEqual(tightBox.west);
      expect(wp.latitude).toBeLessThanOrEqual(tightBox.north);
      expect(wp.latitude).toBeGreaterThanOrEqual(tightBox.south);
      expect(wp.altitude).toBeLessThanOrEqual(tightBox.maxAltitude);
    }
  });

  it("handles overlapping obstacles without producing NaN coordinates", () => {
    const overlapping: ObstacleBuilding[] = [
      { elementId: 3001, longitude: -123.27045, latitude: 44.56402, height: 30, radiusMeters: 18 },
      { elementId: 3002, longitude: -123.27038, latitude: 44.56396, height: 35, radiusMeters: 18 },
    ];

    const path = generateFlightPath("grid", selectedBuilding, wideBox, {
      turns: 2,
      pointsPerTurn: 10,
      obstacles: overlapping,
      clearanceMeters: 8,
    });

    expect(path.length).toBeGreaterThan(0);
    for (const wp of path) {
      expect(Number.isFinite(wp.longitude)).toBe(true);
      expect(Number.isFinite(wp.latitude)).toBe(true);
      expect(Number.isFinite(wp.altitude)).toBe(true);
      expect(Number.isFinite(wp.heading)).toBe(true);
      expect(Number.isFinite(wp.pitch)).toBe(true);
    }
  });
});
