import { useEffect } from "react";
import { PointPrimitiveCollection, Color } from "cesium";
import { useCesium } from "resium";
import type { Cartesian3 } from "cesium";

type BuildingSamplePointsProps = {
    allPositions: Cartesian3[];
    visiblePositions: Cartesian3[];
};

export default function BuildingSamplePoints({
    allPositions,
    visiblePositions,
}: BuildingSamplePointsProps) {
    const { scene } = useCesium();

    useEffect(() => {
        if (!scene || allPositions.length === 0) return;

        const collection = new PointPrimitiveCollection();

        allPositions.forEach((position) => {
            collection.add({
                position,
                color: visiblePositions.includes(position)
                    ? Color.LIME
                    : Color.RED,
                pixelSize: 7,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
            });
        });

        scene.primitives.add(collection);

        return () => {
            scene.primitives.remove(collection);
        };
    }, [scene, allPositions, visiblePositions]);

    return null;
}
