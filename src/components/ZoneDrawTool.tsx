import {
  CallbackProperty,
  Cartesian2,
  Cartesian3,
  Cartographic,
  Math as CesiumMath,
  type Viewer as CesiumViewerInstance,
  PolygonHierarchy,
  SceneMode,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
} from "cesium";
import { useEffect, useMemo, useRef, useState } from "react";
import { Entity, useCesium } from "resium";
import { dragCorners, type GroundPoint, type ZoneKind } from "../boundingBox.ts";
import { zoneColors } from "./BoundingBoxEntity.tsx";

type Props = {
  // The kind of zone being drawn, or null when draw mode is off.
  kind: ZoneKind | null;
  // Called when a drag ends with both corners on the ground. The corners can be in any order.
  // `heading` is the camera heading in degrees clockwise from north when the drag started; the
  // zone's sides run along and across it so the box lines up with the drag on screen.
  onComplete: (kind: ZoneKind, start: GroundPoint, end: GroundPoint, heading: number) => void;
  // Called when drawing stops without a zone (Escape, or a drag off the globe), with an optional
  // message for the user.
  onCancel: (message?: string) => void;
};

// How long the camera takes to move to the top-down view, and back, in seconds.
const CAMERA_FLIGHT_S = 1;
// The top-down view starts at least this far above the ground, in meters, so it's above the
// buildings and shows a useful area.
const MIN_TOP_DOWN_RANGE_M = 300;
// When the ground at the screen center is more than this many times the camera's height away, the
// user is looking near the horizon, and centering on that point would take them too far.
const MAX_CENTER_DISTANCE_RATIO = 10;

/**
 * Returns the point on the terrain under a screen position, in Cesium's world coordinates, or
 * `undefined` when the position is off the globe (for example on the sky). Picks the globe only,
 * so buildings and the translucent zone volumes don't get in the way.
 */
function pickTerrain(viewer: CesiumViewerInstance, position: Cartesian2): Cartesian3 | undefined {
  const ray = viewer.camera.getPickRay(position);
  return ray && viewer.scene.globe.pick(ray, viewer.scene);
}

/** Like `pickTerrain`, but returns the longitude and latitude in degrees. */
function pickGround(viewer: CesiumViewerInstance, position: Cartesian2): GroundPoint | undefined {
  const cartesian = pickTerrain(viewer, position);
  const cartographic = cartesian && Cartographic.fromCartesian(cartesian);
  if (!cartographic) return undefined;
  return {
    longitude: CesiumMath.toDegrees(cartographic.longitude),
    latitude: CesiumMath.toDegrees(cartographic.latitude),
  };
}

/**
 * Returns where to put the camera to look straight down at the area the user is viewing: above the
 * ground at the screen center, at the camera's current distance from it so the scale stays
 * similar. When the screen center is on the sky or near the horizon, it's above the ground below
 * the camera instead. Only for the 3D scene mode.
 */
function topDownDestination(viewer: CesiumViewerInstance): Cartesian3 {
  const { camera, scene } = viewer;
  const { clientWidth, clientHeight } = scene.canvas;
  const below = camera.positionCartographic;
  const groundBelow = scene.globe.getHeight(below) ?? 0;
  const heightAboveGround = below.height - groundBelow;

  const center = pickTerrain(viewer, new Cartesian2(clientWidth / 2, clientHeight / 2));
  const centerDistance = center && Cartesian3.distance(camera.positionWC, center);
  const centerCartographic = center && Cartographic.fromCartesian(center);
  if (
    centerDistance !== undefined &&
    centerCartographic &&
    centerDistance <= heightAboveGround * MAX_CENTER_DISTANCE_RATIO
  ) {
    return Cartesian3.fromRadians(
      centerCartographic.longitude,
      centerCartographic.latitude,
      centerCartographic.height + Math.max(centerDistance, MIN_TOP_DOWN_RANGE_M),
    );
  }
  return Cartesian3.fromRadians(
    below.longitude,
    below.latitude,
    groundBelow + Math.max(heightAboveGround, MIN_TOP_DOWN_RANGE_M),
  );
}

/**
 * Lets the user draw a zone's footprint on the terrain: press at one corner, drag to the opposite
 * corner, and release. Must be rendered inside the Resium `Viewer`.
 *
 * In 3D, the camera first flies to a top-down, north-up view, and drags are ignored until it
 * arrives. When drawing ends or is cancelled, it flies back to the view the user had before.
 *
 * The rectangle's sides run along and across the camera's heading, so its near and far edges run
 * left to right on screen, like the drag. Looking straight down, it matches the dragged screen
 * rectangle exactly.
 *
 * While `kind` is set, left-drag draws instead of rotating or panning the camera. Zooming and
 * tilting still work, and a tilt drag can also turn the view away from north. Camera controls and
 * the cursor are restored when drawing ends, is cancelled, or the component unmounts.
 */
export default function ZoneDrawTool({ kind, onComplete, onCancel }: Props) {
  const { viewer } = useCesium();

  // The latest callbacks, so a parent re-render doesn't restart drawing in the middle of a drag.
  const onCompleteRef = useRef(onComplete);
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCompleteRef.current = onComplete;
    onCancelRef.current = onCancel;
  }, [onComplete, onCancel]);

  // The preview outline is read by Cesium every frame through a CallbackProperty, so moving the
  // mouse doesn't re-render React. Only showing or hiding the preview does.
  const previewRef = useRef<PolygonHierarchy | null>(null);
  const [previewVisible, setPreviewVisible] = useState(false);
  const previewHierarchy = useMemo(
    () => new CallbackProperty(() => previewRef.current ?? undefined, false),
    [],
  );

  useEffect(() => {
    if (!viewer || !kind) return;
    const { scene, camera } = viewer;
    const controller = scene.screenSpaceCameraController;
    const savedControls = {
      enableRotate: controller.enableRotate,
      enableTranslate: controller.enableTranslate,
    };
    // In 3D, left-drag rotates the globe; in 2D and Columbus view it pans. Turn off both.
    controller.enableRotate = false;
    controller.enableTranslate = false;
    const savedCursor = scene.canvas.style.cursor;

    // False until the camera reaches the top-down view.
    let ready = false;
    const allowDrawing = () => {
      ready = true;
      scene.canvas.style.cursor = "crosshair";
    };
    let savedView:
      | {
          destination: Cartesian3;
          orientation: { heading: number; pitch: number; roll: number };
        }
      | undefined;
    if (scene.mode === SceneMode.SCENE3D) {
      // Finish the startup flight or the flight back from the last drawing, so the saved view is
      // where that flight was going and not a point along the way.
      camera.completeFlight();
      savedView = {
        destination: Cartesian3.clone(camera.positionWC),
        orientation: { heading: camera.heading, pitch: camera.pitch, roll: camera.roll },
      };
      camera.flyTo({
        destination: topDownDestination(viewer),
        orientation: { heading: 0, pitch: -CesiumMath.PI_OVER_TWO, roll: 0 },
        duration: CAMERA_FLIGHT_S,
        complete: allowDrawing,
        // Something else took over the camera (for example the home button).
        cancel: allowDrawing,
      });
    } else {
      allowDrawing();
    }

    let pressed = false;
    let start: GroundPoint | undefined;
    let heading = 0;
    const clearPreview = () => {
      previewRef.current = null;
      setPreviewVisible(false);
    };

    const handler = new ScreenSpaceEventHandler(scene.canvas);
    handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent) => {
      if (!ready) return;
      pressed = true;
      start = pickGround(viewer, event.position);
      // Rotation is off while drawing, so the heading can't change during the drag.
      heading = CesiumMath.toDegrees(camera.heading);
      clearPreview();
    }, ScreenSpaceEventType.LEFT_DOWN);

    handler.setInputAction((event: ScreenSpaceEventHandler.MotionEvent) => {
      if (!pressed || !start) return;
      const current = pickGround(viewer, event.endPosition);
      // Off the globe, keep showing the last rectangle that was on the ground.
      if (!current) return;
      previewRef.current = new PolygonHierarchy(
        dragCorners(start, current, heading).map((corner) =>
          Cartesian3.fromDegrees(corner.longitude, corner.latitude),
        ),
      );
      setPreviewVisible(true);
    }, ScreenSpaceEventType.MOUSE_MOVE);

    handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent) => {
      // Ignore a release whose press happened before draw mode started.
      if (!pressed) return;
      pressed = false;
      const end = pickGround(viewer, event.position);
      clearPreview();
      if (!start || !end) {
        onCancelRef.current("Start and end the drag on the ground, not the sky.");
        return;
      }
      onCompleteRef.current(kind, start, end, heading);
    }, ScreenSpaceEventType.LEFT_UP);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancelRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      // Before restoring the cursor, because cancelling the flight down calls `allowDrawing`.
      if (savedView && !viewer.isDestroyed() && scene.mode === SceneMode.SCENE3D) {
        camera.flyTo({ ...savedView, duration: CAMERA_FLIGHT_S });
      }
      handler.destroy();
      window.removeEventListener("keydown", handleKeyDown);
      controller.enableRotate = savedControls.enableRotate;
      controller.enableTranslate = savedControls.enableTranslate;
      scene.canvas.style.cursor = savedCursor;
      clearPreview();
    };
  }, [viewer, kind]);

  if (!kind || !previewVisible) return null;
  // No height, so Cesium clamps the preview to the terrain.
  return (
    <Entity
      name="Zone being drawn"
      polygon={{ hierarchy: previewHierarchy, material: zoneColors[kind].fill }}
    />
  );
}
