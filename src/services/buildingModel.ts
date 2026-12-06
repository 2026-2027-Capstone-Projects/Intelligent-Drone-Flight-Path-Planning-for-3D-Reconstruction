// Convert the building vertices into a model so we can place the sample points on it
import { Cartesian3 } from "cesium";
import type { BuildingGeometry } from "./buildingGeometry";

export type BuildingModel = {
    footprint: Cartesian3[];
    roof: Cartesian3[];
    walls: {
        bottomStart: Cartesian3;
        bottomEnd: Cartesian3;
        topStart: Cartesian3;
        topEnd: Cartesian3;
    }[];
};

export function createBuildingModel(
    geometry: BuildingGeometry,
): BuildingModel {
    // Convert the geographic footprint into Cesium Cartesian coordinates
    const footprint = geometry.footprint.map((point) =>
        Cartesian3.fromDegrees(
            point.longitude,
            point.latitude,
            geometry.baseHeight,
        ),
    );

    // Generate the roof by elevating each footprint point
    const roof = geometry.footprint.map((point) =>
        Cartesian3.fromDegrees(
            point.longitude,
            point.latitude,
            geometry.baseHeight + geometry.height,
        ),
    );

    // Generate the walls by connecting corresponding bottom and top points
    const walls = footprint.map((bottomStart, index) => {
        const nextIndex = (index + 1) % footprint.length;

        return {
        bottomStart,
        bottomEnd: footprint[nextIndex],
        topStart: roof[index],
        topEnd: roof[nextIndex],
        };
    });

    return {
        footprint,
        roof,
        walls,
    };
}