// Retrieves the building vertices
export type BuildingGeometry = {
    footprint: {
        latitude: number;
        longitude: number;
    }[];
    height: number;
    baseHeight: number;
};

export async function fetchBuildingGeometry(
    osmId: number,
    height: number,
): Promise<BuildingGeometry> {
    // Retrieve the OSM way and its nodes
    const response = await fetch(
        `https://api.openstreetmap.org/api/0.6/way/${osmId}/full`,
    );

    if (!response.ok) {
        throw new Error(
        `Failed to fetch building geometry: ${response.status}`,
        );
    }

    const xml = await response.text();

    // Parse the XML response
    const parser = new DOMParser();
    const document = parser.parseFromString(xml, "application/xml");

    if (document.querySelector("parsererror")) {
        throw new Error("Failed to parse OSM XML response");
    }

    // Build a lookup table of node IDs and coordinates
    const nodes = new Map<
        string,
        { latitude: number; longitude: number }
    >();

    document.querySelectorAll("node").forEach((node) => {
        const id = node.getAttribute("id");
        const latitude = Number(node.getAttribute("lat"));
        const longitude = Number(node.getAttribute("lon"));

        if (id && Number.isFinite(latitude) && Number.isFinite(longitude)) {
        nodes.set(id, { latitude, longitude });
        }
    });

    // Find the requested building way
    const way = document.querySelector(`way[id="${osmId}"]`);

    if (!way) {
        throw new Error(`OSM building way ${osmId} was not found`);
    }

    // Reconstruct the footprint in its original node order
    const footprint = Array.from(way.querySelectorAll("nd"))
        .map((nd) => {
        const ref = nd.getAttribute("ref");
        return ref ? nodes.get(ref) : undefined;
        })
        .filter(
        (point): point is { latitude: number; longitude: number } =>
            point !== undefined,
        );

    if (footprint.length < 3) {
        throw new Error("Building footprint has fewer than 3 valid points");
    }

    // Remove the duplicate closing point, if present
    const first = footprint[0];
    const last = footprint[footprint.length - 1];

    if (
        first.latitude === last.latitude &&
        first.longitude === last.longitude
    ) {
        footprint.pop();
    }

    // Return the geometry
    return {
        footprint,
        height,
        baseHeight: 0,
    };
}
