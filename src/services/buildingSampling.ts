import { Cartesian3 } from "cesium";
import type { BuildingGeometry } from "./buildingGeometry";

// Check whether a geographic point falls inside the building footprint
function isPointInsideFootprint(
    longitude: number,
    latitude: number,
    footprint: BuildingGeometry["footprint"],
): boolean {
    let inside = false;

    for (
        let i = 0, j = footprint.length - 1;
        i < footprint.length;
        j = i++
    ) {
        const current = footprint[i];
        const previous = footprint[j];

        const intersects =
            current.latitude > latitude !==
                previous.latitude > latitude &&
            longitude <
                ((previous.longitude - current.longitude) *
                    (latitude - current.latitude)) /
                    (previous.latitude - current.latitude) +
                    current.longitude;

        if (intersects) {
            inside = !inside;
        }
    }

    return inside;
}

export function generateRoofSamplePoints(
    geometry: BuildingGeometry,
    spacing: number,
): Cartesian3[] {
    if (spacing <= 0 || !Number.isFinite(spacing)) {
        throw new Error("Sample spacing must be a positive number");
    }

    const footprint = geometry.footprint;

    if (footprint.length < 3) {
        throw new Error("Building footprint needs at least 3 points");
    }

    // Find the geographic bounds of the building
    const longitudes = footprint.map((point) => point.longitude);
    const latitudes = footprint.map((point) => point.latitude);

    const minLongitude = Math.min(...longitudes);
    const maxLongitude = Math.max(...longitudes);
    const minLatitude = Math.min(...latitudes);
    const maxLatitude = Math.max(...latitudes);

    // Convert the requested metre spacing into approximate degree spacing
    const averageLatitude =
        (minLatitude + maxLatitude) / 2;

    const latitudeStep = spacing / 111320;

    const longitudeStep =
        spacing /
        (111320 * Math.cos((averageLatitude * Math.PI) / 180));

    // Generate points across the roof
    const samplePoints: Cartesian3[] = [];

    for (
        let latitude = minLatitude;
        latitude <= maxLatitude;
        latitude += latitudeStep
    ) {
        for (
            let longitude = minLongitude;
            longitude <= maxLongitude;
            longitude += longitudeStep
        ) {
            // Ignore grid points outside the actual building footprint
            if (
                !isPointInsideFootprint(
                    longitude,
                    latitude,
                    footprint,
                )
            ) {
                continue;
            }

            // Convert the geographic point into a Cesium position
            const point = Cartesian3.fromDegrees(
                longitude,
                latitude,
                geometry.baseHeight + geometry.height,
            );

            samplePoints.push(point);
        }
    }

    return samplePoints;
}


export function generateWallSamplePoints(
    geometry: BuildingGeometry,
    spacing: number,
): Cartesian3[] {
    if (spacing <= 0 || !Number.isFinite(spacing)) {
        throw new Error("Sample spacing must be a positive number");
    }

    const footprint = geometry.footprint;
    const wallPoints: Cartesian3[] = [];

    if (footprint.length < 3) {
        throw new Error("Building footprint needs at least 3 points");
    }

    const baseHeight = geometry.baseHeight;
    const roofHeight = baseHeight + geometry.height;

    // Process each edge of the building footprint
    for (let i = 0; i < footprint.length; i++) {
        const nextIndex = (i + 1) % footprint.length;

        const start = footprint[i];
        const end = footprint[nextIndex];

        // Generate the bottom and top corners of this wall
        const bottomStart = Cartesian3.fromDegrees(
            start.longitude,
            start.latitude,
            baseHeight,
        );

        const bottomEnd = Cartesian3.fromDegrees(
            end.longitude,
            end.latitude,
            baseHeight,
        );

        const topStart = Cartesian3.fromDegrees(
            start.longitude,
            start.latitude,
            roofHeight,
        );

        const topEnd = Cartesian3.fromDegrees(
            end.longitude,
            end.latitude,
            roofHeight,
        );

        // Determine how many samples fit across the width and height
        const wallWidth = Cartesian3.distance(
            bottomStart,
            bottomEnd,
        );

        const wallHeight = geometry.height;

        const horizontalSteps = Math.max(
            1,
            Math.ceil(wallWidth / spacing),
        );

        const verticalSteps = Math.max(
            1,
            Math.ceil(wallHeight / spacing),
        );

        // Distribute points across the entire wall surface
        for (let x = 0; x <= horizontalSteps; x++) {
            const horizontalFraction = x / horizontalSteps;

            const bottomPoint = Cartesian3.lerp(
                bottomStart,
                bottomEnd,
                horizontalFraction,
                new Cartesian3(),
            );

            const topPoint = Cartesian3.lerp(
                topStart,
                topEnd,
                horizontalFraction,
                new Cartesian3(),
            );

            for (let y = 0; y <= verticalSteps; y++) {
                const verticalFraction = y / verticalSteps;

                const samplePoint = Cartesian3.lerp(
                    bottomPoint,
                    topPoint,
                    verticalFraction,
                    new Cartesian3(),
                );

                wallPoints.push(samplePoint);
            }
        }
    }

    return wallPoints;
}
