import { 
    Cartesian3, 
    Math as CesiumMath,
    Matrix4,
    Transforms, 
    IntersectionTests,
    Ray,
} from "cesium";

import type { BuildingModel } from "./buildingModel";

export const CAMERA_FOV = 70; // degrees (DJI Mavic 4 Pro FOV is measured diagonally)
export const CAMERA_ASPECT_RATIO = 4 / 3; // 4:3, 16:9, change when needed
const diagonalFovRad = CesiumMath.toRadians(CAMERA_FOV);

// FOV CALCULATIONS
export const HORIZONTAL_FOV = CesiumMath.toDegrees(
  2 * Math.atan(Math.tan(diagonalFovRad / 2) *
    (CAMERA_ASPECT_RATIO / Math.sqrt(CAMERA_ASPECT_RATIO ** 2 + 1)))
);

export const VERTICAL_FOV = CesiumMath.toDegrees(
  2 * Math.atan(Math.tan(diagonalFovRad / 2) *
    (1 / Math.sqrt(CAMERA_ASPECT_RATIO ** 2 + 1)))
);

// Converts heading and pitch into direction vector
export function getCameraDirection(
  heading: number,
  pitch: number,
): Cartesian3 {
  const headingRad = CesiumMath.toRadians(heading);
  const pitchRad = CesiumMath.toRadians(pitch);

  return new Cartesian3(
    Math.sin(headingRad) * Math.cos(pitchRad),
    Math.cos(headingRad) * Math.cos(pitchRad),
    Math.sin(pitchRad),
  );
}

export function getDirectionToSamplePoint(
  dronePosition: Cartesian3,
  samplePoint: Cartesian3,
): Cartesian3 {
  const worldDirection = Cartesian3.subtract(
    samplePoint,
    dronePosition,
    new Cartesian3(),
  );

  Cartesian3.normalize(worldDirection, worldDirection);

  const enuToWorld = Transforms.eastNorthUpToFixedFrame(dronePosition);
  const worldToEnu = Matrix4.inverseTransformation(
    enuToWorld,
    new Matrix4(),
  );

  const localDirection = Matrix4.multiplyByPointAsVector(
    worldToEnu,
    worldDirection,
    new Cartesian3(),
  );

  return Cartesian3.normalize(localDirection, localDirection);
}

export function isPointInFOV(
  dronePosition: Cartesian3,
  samplePoint: Cartesian3,
  heading: number,
  pitch: number,
): boolean{
  const cameraDirection = getCameraDirection(heading, pitch);

  const sampleDirection = getDirectionToSamplePoint(
    dronePosition,
    samplePoint,
  );

  const dotProduct = Cartesian3.dot(
    cameraDirection,
    sampleDirection,
  );

  return dotProduct >= Math.cos(
    CesiumMath.toRadians(CAMERA_FOV / 2)
  );
}

export function isPointOccluded(
  dronePosition: Cartesian3,
  samplePoint: Cartesian3,
  buildingModel: BuildingModel,
): boolean {
  // Direction from the drone toward the sample point
  const direction = Cartesian3.normalize(
      Cartesian3.subtract(
          samplePoint,
          dronePosition,
          new Cartesian3(),
      ),
      new Cartesian3(),
  );

  const ray = new Ray(dronePosition, direction);

  // Distance to the target point
  const targetDistance = Cartesian3.distance(
      dronePosition,
      samplePoint,
  );

  // Check every building wall
  for (const wall of buildingModel.walls) {
    // Split the wall quadrilateral into two triangles
    const firstHit = IntersectionTests.rayTriangle(
        ray,
        wall.bottomStart,
        wall.bottomEnd,
        wall.topStart,
        false,
    );

    const secondHit = IntersectionTests.rayTriangle(
        ray,
        wall.bottomEnd,
        wall.topEnd,
        wall.topStart,
        false,
    );

    // Ignore intersections very close to the target itself
    const epsilon = 0.1;
      if (
          (firstHit &&
              Cartesian3.distance(dronePosition, firstHit) < targetDistance - epsilon) ||
          (secondHit &&
              Cartesian3.distance(dronePosition, secondHit) < targetDistance - epsilon)
      ) {
          return true;
      }
  }

  return false;
}

