import { Math as CesiumMath } from "cesium";
import { type BoundingBox, FALLBACK_BUILDING_HEIGHT_M } from "./boundingBox.ts";

export type FlightPatternType =
  | "helix"
  | "sphere"
  | "box_perimeter"
  | "orbit"
  | "grid"
  | "facade_scan";

export type Waypoint = {
  index: number;
  longitude: number; // degrees
  latitude: number; // degrees
  altitude: number; // meters AGL
  heading: number; // degrees (pointing at building)
  pitch: number; // degrees (pointing at building center)
};

export type ObstacleBuilding = {
  elementId: number;
  name?: string;
  longitude: number; // degrees
  latitude: number; // degrees
  height?: number; // meters
  radiusMeters?: number; // estimated horizontal radius in meters
};

export type FlightPathOptions = {
  turns?: number;
  pointsPerTurn?: number;
  obstacles?: ObstacleBuilding[];
  clearanceMeters?: number;
  allowClimbAvoidance?: boolean;
};

export type FlightPatternMeta = {
  id: FlightPatternType;
  label: string;
  description: string;
};

export const FLIGHT_PATTERNS: FlightPatternMeta[] = [
  {
    id: "helix",
    label: "Helix Spiral",
    description: "Corkscrew ascent around building with active POI gimbal tracking.",
  },
  {
    id: "sphere",
    label: "Spherical Dome",
    description: "Hemispherical arc scan over structure.",
  },
  {
    id: "box_perimeter",
    label: "Bounding Box Perimeter",
    description: "Multi-tier rectangular loop along outer safety boundary.",
  },
  {
    id: "orbit",
    label: "Circular Orbit (POI)",
    description: "Constant-altitude 360° orbit looking at building center.",
  },
  {
    id: "grid",
    label: "Roof Grid (Lawnmower)",
    description: "Parallel sweep lines looking down at roof.",
  },
  {
    id: "facade_scan",
    label: "Vertical Facade Zig-Zag",
    description: "Vertical wall scans looking directly at facades.",
  },
];

type RawPoint = {
  longitude: number;
  latitude: number;
  altitude: number;
};

function clampToBox(
  lon: number,
  lat: number,
  alt: number,
  box: BoundingBox,
): RawPoint {
  const eps = 1e-6;
  return {
    longitude: Math.min(box.east - eps, Math.max(box.west + eps, lon)),
    latitude: Math.min(box.north - eps, Math.max(box.south + eps, lat)),
    altitude: Math.min(box.maxAltitude, Math.max(box.minAltitude, alt)),
  };
}

function getObstacleRadiusMeters(obs: ObstacleBuilding): number {
  if (obs.radiusMeters !== undefined && Number.isFinite(obs.radiusMeters)) {
    return Math.max(8, obs.radiusMeters);
  }
  const h = obs.height ?? FALLBACK_BUILDING_HEIGHT_M;
  return Math.max(12, Math.min(40, h * 0.65));
}

function toLocalMeters(
  pt: { longitude: number; latitude: number },
  origin: { longitude: number; latitude: number },
): { east: number; north: number } {
  const latRad = CesiumMath.toRadians(origin.latitude);
  const cosLat = Math.max(1e-6, Math.cos(latRad));
  return {
    east: (pt.longitude - origin.longitude) * 111_320 * cosLat,
    north: (pt.latitude - origin.latitude) * 110_540,
  };
}

function fromLocalMeters(
  east: number,
  north: number,
  origin: { longitude: number; latitude: number },
): { longitude: number; latitude: number } {
  const latRad = CesiumMath.toRadians(origin.latitude);
  const cosLat = Math.max(1e-6, Math.cos(latRad));
  return {
    longitude: origin.longitude + east / (111_320 * cosLat),
    latitude: origin.latitude + north / 110_540,
  };
}

function avoidBuildingObstacle(
  wp: RawPoint,
  building: { longitude: number; latitude: number },
  minRadiusMeters: number,
): RawPoint {
  const { east, north } = toLocalMeters(wp, building);
  const dist = Math.hypot(east, north);

  if (dist < minRadiusMeters) {
    if (dist > 1e-4) {
      const scale = minRadiusMeters / dist;
      const moved = fromLocalMeters(east * scale, north * scale, building);
      return { ...moved, altitude: wp.altitude };
    }
    const moved = fromLocalMeters(minRadiusMeters, 0, building);
    return { ...moved, altitude: wp.altitude };
  }

  return wp;
}

function avoidSurroundingObstacles(
  wp: RawPoint,
  obstacles: ObstacleBuilding[],
  box: BoundingBox,
  clearanceMeters: number,
  allowClimbAvoidance: boolean,
): RawPoint {
  let current = { ...wp };

  // Multiple passes help resolve overlapping safety envelopes between nearby buildings
  for (let pass = 0; pass < 3; pass++) {
    for (const obs of obstacles) {
      const obsHeight = obs.height ?? FALLBACK_BUILDING_HEIGHT_M;
      const safeRadius = getObstacleRadiusMeters(obs) + clearanceMeters;
      const safeCeiling = obsHeight + clearanceMeters;

      const { east, north } = toLocalMeters(current, obs);
      const dist = Math.hypot(east, north);

      if (dist >= safeRadius) continue;

      // Climb over the obstacle when permitted and within box ceiling
      if (
        allowClimbAvoidance &&
        current.altitude < safeCeiling &&
        safeCeiling <= box.maxAltitude
      ) {
        current = { ...current, altitude: safeCeiling };
        continue;
      }

      // Otherwise push laterally outside the obstacle's safe radius
      if (dist > 1e-4) {
        const scale = safeRadius / dist;
        const moved = fromLocalMeters(east * scale, north * scale, obs);
        current = { ...current, ...moved };
      } else {
        const moved = fromLocalMeters(safeRadius, 0, obs);
        current = { ...current, ...moved };
      }
    }
  }

  return current;
}

function routeSegmentAroundObstacles(
  start: RawPoint,
  end: RawPoint,
  obstacles: ObstacleBuilding[],
  box: BoundingBox,
  clearanceMeters: number,
  allowClimbAvoidance: boolean,
): RawPoint[] {
  const startLocal = toLocalMeters(start, start);
  const endLocal = toLocalMeters(end, start);
  const horizDist = Math.hypot(endLocal.east - startLocal.east, endLocal.north - startLocal.north);
  const vertDist = Math.abs(end.altitude - start.altitude);
  const totalDist = Math.hypot(horizDist, vertDist);

  const stepMeters = 6;
  const steps = Math.max(1, Math.ceil(totalDist / stepMeters));
  const routed: RawPoint[] = [];

  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const sample: RawPoint = {
      longitude: start.longitude + (end.longitude - start.longitude) * t,
      latitude: start.latitude + (end.latitude - start.latitude) * t,
      altitude: start.altitude + (end.altitude - start.altitude) * t,
    };

    const avoided = avoidSurroundingObstacles(
      sample,
      obstacles,
      box,
      clearanceMeters,
      allowClimbAvoidance,
    );
    routed.push(avoided);
  }

  return routed;
}

function computeGimbalAngles(
  wp: RawPoint,
  target: RawPoint,
): { heading: number; pitch: number } {
  const { east: dx, north: dy } = toLocalMeters(target, wp);
  const dz = target.altitude - wp.altitude;

  const heading = CesiumMath.toDegrees(Math.atan2(dx, dy));
  const horizontalDist = Math.hypot(dx, dy);
  const pitch = CesiumMath.toDegrees(Math.atan2(dz, Math.max(1e-3, horizontalDist)));

  return {
    heading: (heading + 360) % 360,
    pitch: Math.max(-85, Math.min(85, pitch)),
  };
}

export function generateFlightPath(
  pattern: FlightPatternType,
  building: { longitude: number; latitude: number; height?: number },
  box: BoundingBox,
  options: FlightPathOptions = {},
): Waypoint[] {
  const bHeight = building.height ?? FALLBACK_BUILDING_HEIGHT_M;
  const turns = options.turns ?? 3;
  const pointsPerTurn = options.pointsPerTurn ?? 16;
  const obstacles = options.obstacles ?? [];
  const clearanceMeters = options.clearanceMeters ?? 8;
  const allowClimbAvoidance = options.allowClimbAvoidance ?? true;

  const latRad = CesiumMath.toRadians(building.latitude);
  const cosLat = Math.max(1e-6, Math.cos(latRad));
  const halfWidthM = ((box.east - box.west) / 2) * 111_320 * cosLat;
  const halfDepthM = ((box.north - box.south) / 2) * 110_540;

  const boxSpan = Math.min(halfWidthM, halfDepthM);
  const exclusionRadius = Math.max(15, boxSpan * 0.4);
  const operationalRadius = Math.max(exclusionRadius + 5, boxSpan * 0.8);

  const minAlt = Math.max(box.minAltitude + 3, 5);
  const maxAlt = Math.max(minAlt + 5, box.maxAltitude - 2);

  const targetPoint: RawPoint = {
    longitude: building.longitude,
    latitude: building.latitude,
    altitude: Math.min(bHeight * 0.5, maxAlt * 0.8),
  };

  const rawPoints: RawPoint[] = [];

  switch (pattern) {
    case "helix": {
      const totalSteps = turns * pointsPerTurn;
      for (let i = 0; i <= totalSteps; i++) {
        const t = i / totalSteps;
        const angle = t * turns * Math.PI * 2;
        const east = Math.cos(angle) * operationalRadius;
        const north = Math.sin(angle) * operationalRadius;
        const alt = minAlt + t * (maxAlt - minAlt);

        const pos = fromLocalMeters(east, north, building);
        rawPoints.push({ ...pos, altitude: alt });
      }
      break;
    }

    case "sphere": {
      const rings = Math.max(3, turns + 1);
      const minElev = CesiumMath.toRadians(15);
      const maxElev = CesiumMath.toRadians(82);
      const sphereRadius = Math.min(operationalRadius, maxAlt - minAlt);

      for (let r = 0; r < rings; r++) {
        const elev = minElev + (r / (rings - 1)) * (maxElev - minElev);
        const ringRadius = Math.max(exclusionRadius, Math.cos(elev) * sphereRadius);
        const alt = minAlt + Math.sin(elev) * (maxAlt - minAlt);

        for (let p = 0; p < pointsPerTurn; p++) {
          const az = (p / pointsPerTurn) * Math.PI * 2;
          const east = Math.cos(az) * ringRadius;
          const north = Math.sin(az) * ringRadius;
          const pos = fromLocalMeters(east, north, building);
          rawPoints.push({ ...pos, altitude: alt });
        }
      }
      break;
    }

    case "box_perimeter": {
      const tiers = Math.max(2, turns);
      const insetLon = (box.east - box.west) * 0.1;
      const insetLat = (box.north - box.south) * 0.1;
      const corners = [
        [box.west + insetLon, box.south + insetLat],
        [box.east - insetLon, box.south + insetLat],
        [box.east - insetLon, box.north - insetLat],
        [box.west + insetLon, box.north - insetLat],
      ];

      for (let tier = 0; tier < tiers; tier++) {
        const alt = minAlt + (tier / Math.max(1, tiers - 1)) * (maxAlt - minAlt);
        for (let c = 0; c <= corners.length; c++) {
          const [lon, lat] = corners[c % corners.length];
          rawPoints.push({ longitude: lon, latitude: lat, altitude: alt });
        }
      }
      break;
    }

    case "orbit": {
      const orbitAlt = Math.min(maxAlt, Math.max(minAlt, bHeight * 0.85));
      const steps = pointsPerTurn * 2;
      for (let i = 0; i <= steps; i++) {
        const angle = (i / steps) * Math.PI * 2;
        const east = Math.cos(angle) * operationalRadius;
        const north = Math.sin(angle) * operationalRadius;
        const pos = fromLocalMeters(east, north, building);
        rawPoints.push({ ...pos, altitude: orbitAlt });
      }
      break;
    }

    case "grid": {
      const passes = Math.max(4, turns * 2);
      const gridAlt = maxAlt;
      const spanE = halfWidthM * 0.75;
      const spanN = halfDepthM * 0.75;

      for (let i = 0; i < passes; i++) {
        const frac = passes === 1 ? 0 : -1 + (2 * i) / (passes - 1);
        const east = frac * spanE;
        const northStart = i % 2 === 0 ? -spanN : spanN;
        const northEnd = i % 2 === 0 ? spanN : -spanN;

        const startPos = fromLocalMeters(east, northStart, building);
        const endPos = fromLocalMeters(east, northEnd, building);
        rawPoints.push({ ...startPos, altitude: gridAlt });
        rawPoints.push({ ...endPos, altitude: gridAlt });
      }
      break;
    }

    case "facade_scan": {
      const scanRadius = Math.max(exclusionRadius, operationalRadius * 0.75);
      const faces: [number, number, number, number][] = [
        [-scanRadius, -scanRadius, scanRadius, -scanRadius],
        [scanRadius, -scanRadius, scanRadius, scanRadius],
        [scanRadius, scanRadius, -scanRadius, scanRadius],
        [-scanRadius, scanRadius, -scanRadius, -scanRadius],
      ];
      const verticalCols = 3;
      for (const [e1, n1, e2, n2] of faces) {
        for (let c = 0; c < verticalCols; c++) {
          const frac = c / (verticalCols - 1);
          const east = e1 + (e2 - e1) * frac;
          const north = n1 + (n2 - n1) * frac;
          const goingUp = c % 2 === 0;

          const pos = fromLocalMeters(east, north, building);
          rawPoints.push({ ...pos, altitude: goingUp ? minAlt : maxAlt });
          rawPoints.push({ ...pos, altitude: goingUp ? maxAlt : minAlt });
        }
      }
      break;
    }
  }

  if (rawPoints.length === 0) return [];

  // 1. Keep clear of the primary target building and clamp to operating box
  const primaryCleared = rawPoints.map((pt) => {
    const awayFromTarget = avoidBuildingObstacle(pt, building, exclusionRadius);
    return clampToBox(awayFromTarget.longitude, awayFromTarget.latitude, awayFromTarget.altitude, box);
  });

  // 2. Route along segments so surrounding buildings are avoided smoothly
  const obstacleRouted: RawPoint[] = [
    avoidSurroundingObstacles(
      primaryCleared[0],
      obstacles,
      box,
      clearanceMeters,
      allowClimbAvoidance,
    ),
  ];

  for (let i = 1; i < primaryCleared.length; i++) {
    const segmentPoints = routeSegmentAroundObstacles(
      primaryCleared[i - 1],
      primaryCleared[i],
      obstacles,
      box,
      clearanceMeters,
      allowClimbAvoidance,
    );
    obstacleRouted.push(...segmentPoints);
  }

  // 3. Add takeoff and landing points at box.minAltitude
  const firstPt = obstacleRouted[0];
  const lastPt = obstacleRouted[obstacleRouted.length - 1];

  const takeoffPoint = avoidSurroundingObstacles(
    {
      longitude: firstPt.longitude,
      latitude: firstPt.latitude,
      altitude: box.minAltitude,
    },
    obstacles,
    box,
    clearanceMeters,
    false,
  );

  const landingPoint = avoidSurroundingObstacles(
    {
      longitude: lastPt.longitude,
      latitude: lastPt.latitude,
      altitude: box.minAltitude,
    },
    obstacles,
    box,
    clearanceMeters,
    false,
  );

  const fullMission = [
    { ...takeoffPoint, altitude: box.minAltitude },
    ...obstacleRouted,
    { ...landingPoint, altitude: box.minAltitude },
  ];

  // 4. Clamp bounds first, then re-apply obstacle avoidance on airborne points
  // so clamping does not pull waypoints back into an obstacle's clearance envelope
  return fullMission.map((pt, index) => {
    const clamped = clampToBox(pt.longitude, pt.latitude, pt.altitude, box);
    const isGroundEndpoint = index === 0 || index === fullMission.length - 1;
    const postClampAvoided = isGroundEndpoint
      ? { ...clamped, altitude: box.minAltitude }
      : avoidSurroundingObstacles(
          clamped,
          obstacles,
          box,
          clearanceMeters,
          allowClimbAvoidance,
        );
    const finalPt: RawPoint = {
      longitude: postClampAvoided.longitude,
      latitude: postClampAvoided.latitude,
      altitude: Math.min(box.maxAltitude, Math.max(box.minAltitude, postClampAvoided.altitude)),
    };
    const { heading, pitch } = computeGimbalAngles(finalPt, targetPoint);
    return {
      index,
      ...finalPt,
      heading,
      pitch,
    };
  });
}

