import type { Map as MapLibreGl, StyleSpecification } from "maplibre-gl";
import {
    blendWithBg,
    darkenColor,
    lightenColor,
} from "~/assets/utils/shared/colors";
import { BlobSource } from "~/assets/utils/shared/BlobSource";
import { getMapFileUrl } from "~/assets/utils/shared/fileManager";
import { getActiveMapFolder } from "~/assets/utils/map/helpers";

export async function initializeMap(
    container: HTMLElement,
): Promise<MapLibreGl> {
    const { settings, activeSettings } = useSettings();
    const { isMobile, isElectron, isWeb } = usePlatform();

    const baseUrl = window.location.origin;

    const maplibregl = (await import("maplibre-gl")).default;
    const { Protocol, PMTiles } = await import("pmtiles");

    const protocol = new Protocol({
        metadata: true,
    });
    maplibregl.addProtocol("pmtiles", protocol.tile);

    async function loadPmtiles(fileName: string, key: string) {
        const folder = getActiveMapFolder(settings.value);
        let pmtilesInstance: InstanceType<typeof PMTiles>;

        const rangeUrl = isMobile.value
            ? `http://localhost:8765/maps/${folder}/map-data/tiles/${fileName}.mp3`
            : isElectron.value || isWeb.value
            ? await getMapFileUrl(folder, `map-data/tiles/${fileName}.mp3`)
            : null;

        if (rangeUrl) {
            try {
                const testCheck = await fetch(rangeUrl, {
                    headers: { Range: "bytes=0-10" },
                });

                if (
                    !testCheck.ok ||
                    (!isMobile.value && testCheck.status !== 206)
                ) {
                    await testCheck.body?.cancel();
                    throw new Error(
                        `Range server failed (${testCheck.status})`,
                    );
                }
                await testCheck.body?.cancel();

                pmtilesInstance = new PMTiles(rangeUrl);
                pmtilesInstance.source.getKey = () => key;
                protocol.add(pmtilesInstance);

                const meta: any = await pmtilesInstance
                    .getMetadata()
                    .catch(() => null);

                const layers = meta?.vector_layers;

                if (Array.isArray(layers) && layers.length > 0) {
                    return new Set(layers.map((layer: any) => layer.id));
                } else {
                    return null;
                }
            } catch {
                console.warn("[PMTiles] Local server failed. Fallback to blob");
            }
        }

        const url = await getMapFileUrl(
            folder,
            `map-data/tiles/${fileName}.mp3`,
        );
        const response = await fetch(url);
        const blob = await response.blob();
        pmtilesInstance = new PMTiles(new BlobSource(blob, key));
        protocol.add(pmtilesInstance);
        console.log(`[PMTiles] Running on Blob fallback: ${fileName}`);

        const meta: any = await pmtilesInstance.getMetadata().catch(() => null);

        const layers = meta?.vector_layers;

        if (Array.isArray(layers) && layers.length > 0) {
            return new Set(layers.map((layer: any) => layer.id));
        } else {
            return null;
        }
    }

    const tileLayers = await Promise.all([
        loadPmtiles("roads", "roads"),
        loadPmtiles("map-data-combined", "all-data"),
    ]);
    const allDataLayers = tileLayers[1];

    const hasAllDataLayer = (layerId: string) =>
        allDataLayers === null || allDataLayers.has(layerId);

    const style: StyleSpecification = {
        version: 8,

        name: "PMTiles (local)",
        sources: {
            [`${settings.value.selectedGame}`]: {
                type: "vector",
                url: `pmtiles://roads`,
            },
        },

        sprite: `${baseUrl}/sprites/${
            activeSettings.value.activeMod !== "none"
                ? activeSettings.value.activeMod
                : settings.value.selectedGame
        }/sprites`,
        glyphs: `${baseUrl}/glyphs/{fontstack}/{range}.pbf`,

        layers: [
            {
                id: "background",
                type: "background",
                paint: {
                    "background-color":
                        activeSettings.value.backgroundColor ?? "#24467b",
                },
            },
        ],
    };

    const isMods = activeSettings.value.activeMod !== "none";

    const modsEtsBounds: [number[], number[]] = [
        [-40, -30], // [[west, south]
        [75, 88], // [east, north]]
    ];

    const baseEtsBounds: [number[], number[]] = [
        [-30, -23],
        [23, 25],
    ];

    const grandUtopiaBounds: [number[], number[]] = [
        [-56, -15],
        [-22, 24],
    ];

    const baseAtsBounds: [number[], number[]] = [
        [-30, -23],
        [23, 25],
    ];

    const modsAtsBounds: [number[], number[]] = [
        [-30, -30],
        [23, 25],
    ];

    const atsNaMegaComboBounds: [number[], number[]] = [
        [-30, -23],
        [40, 40],
    ];

    const getEtsBounds = () => {
        if (activeSettings.value.activeMod === "grand-utopia")
            return grandUtopiaBounds;

        if (isMods) return modsEtsBounds;

        return baseEtsBounds;
    };

    const getAtsBounds = () => {
        if (activeSettings.value.activeMod === "ats-na-mega-combo")
            return atsNaMegaComboBounds;

        if (isMods) return modsAtsBounds;

        return baseAtsBounds;
    };

    const baseEtsCenter = [0, 0];
    const grandUtopiaCenter = [-40, 10];

    const getEtsCenter = () => {
        if (activeSettings.value.activeMod === "grand-utopia")
            return grandUtopiaCenter;

        return baseEtsCenter;
    };

    const pixelRatio = isElectron.value
        ? Math.min(window.devicePixelRatio, 1.25)
        : Math.min(window.devicePixelRatio, 1.6);

    const maxTileCacheSize = isElectron.value ? null : 200;

    const gameMap = {
        ets: {
            container,
            style,
            center: getEtsCenter(),
            zoom: 7,
            minZoom: 5.5,
            maxZoom: 13,
            maxPitch: 60,
            fadeDuration: 250,
            attributionControl: false,
            collectResourceTiming: false,
            maxBounds: getEtsBounds(),

            pixelRatio: pixelRatio,

            maxTileCacheSize: maxTileCacheSize,
            renderWorldCopies: false,
            refreshExpiredTiles: false,
        },

        ats: {
            container,
            style,
            center: [0, 0],
            zoom: 7,
            minZoom: 5.5,
            maxZoom: 13,
            maxPitch: 60,
            fadeDuration: 250,
            attributionControl: false,
            collectResourceTiming: false,
            maxBounds: getAtsBounds(),

            pixelRatio: pixelRatio,

            maxTileCacheSize: maxTileCacheSize,
            renderWorldCopies: false,
            refreshExpiredTiles: false,
        },
    };

    const selectedMap =
        settings.value.selectedGame === "ets2" ? gameMap.ets : gameMap.ats;
    const map = new maplibregl.Map(selectedMap as maplibregl.MapOptions);

    map.on("error", (e) => {
        console.error(">>> MAP ERROR EVENT:", e);
        if (e.error) {
            console.error("   Message:", e.error.message);
            console.error("   Stack:", e.error.stack);
        }
        // @ts-ignore
        if (e.sourceId) console.error("  Failing Source:", e.sourceId);
        // @ts-ignore
        if (e.tile) console.error("  Failing Tile:", e.tile);
    });

    map.on("load", async () => {
        const fontOffset = settings.value.mapElFontScale;

        map.addSource("all-data", {
            type: "vector",
            url: "pmtiles://all-data",
        });

        // WATER
        map.addLayer({
            id: "water",
            type: "fill",
            source: "all-data",
            "source-layer": "water",
            paint: {
                "fill-color": activeSettings.value?.landColor ?? "#272d39",
            },
        });

        // DISPLAYING COUNTRY DELIMITATIONS
        if (hasAllDataLayer("countries")) {
            map.addLayer({
                id: "country-borders",
                type: "fill",
                source: "all-data",
                "source-layer": "countries",
                paint: {
                    "fill-color": activeSettings.value?.landColor
                        ? darkenColor(activeSettings.value.landColor, 0.4)
                        : "#3d546e",
                    "fill-opacity": 0.4,
                },
            });
        }

        // THICK ROADS
        map.addLayer({
            id: "roads",
            type: "line",
            source: `${settings.value.selectedGame}`,
            "source-layer": `${settings.value.selectedGame}`,
            layout: {
                "line-join": ["step", ["zoom"], "miter", 8, "round"],
                "line-cap": ["step", ["zoom"], "butt", 8, "round"],
            },
            paint: {
                "line-color": activeSettings.value?.roadColor
                    ? activeSettings.value.roadColor
                    : "#4a5f7a",
                "line-width": [
                    "interpolate",
                    ["linear"],
                    ["zoom"],
                    5,
                    0.5,
                    9,
                    2,
                    10,
                    9,
                    11,
                    16,
                    13,
                    24,
                ],
                "line-opacity": 1,
            },
        });

        // POLYGONS FOR PARKING ETC
        if (hasAllDataLayer("mapareas")) {
            map.addLayer({
                id: "maparea-zones",
                type: "fill",
                source: "all-data",
                "source-layer": "mapareas",
                paint: {
                    "fill-color": [
                        "match",
                        ["get", "color"],
                        0,
                        "#3d546e",
                        1,
                        "#4a5f7a",
                        2,
                        "#556b7f",
                        3,
                        "#6b7f93",
                        4,
                        "#7d93a7",
                        "#3d546e",
                    ],
                    "fill-opacity": 0.5,
                },
            });
        }

        // PREFABS FOR SERVICE AREAS     ETC
        if (hasAllDataLayer("prefabs")) {
            const color0 = blendWithBg(
                lightenColor(activeSettings.value.themeColor, 0.3),
                0.6,
            );
            const color1 = blendWithBg(
                lightenColor(activeSettings.value.themeColor, 0),
                0.6,
            );
            map.addLayer({
                id: "prefab-zones",
                type: "fill",
                source: "all-data",
                "source-layer": "prefabs",
                paint: {
                    "fill-color": [
                        "match",
                        ["get", "color"],
                        0,
                        color0,
                        1,
                        color0,
                        2,
                        color1,
                        3,
                        color0,
                        "#3d546e",
                    ],
                },
                minzoom: 8,
            });
        }

        // DISPLAYING VILLAGE NAMES
        if (hasAllDataLayer("ets2villages")) {
            map.addLayer({
                id: "village-labels",
                type: "symbol",
                source: "all-data",
                "source-layer": "ets2villages",
                layout: {
                    "text-field": ["get", "name"],
                    "text-font": [activeSettings.value.fontFamily || "Jakarta"],
                    "text-size": 13 + fontOffset,
                    "text-anchor": "center",
                    "text-offset": [0, 0],
                    "text-allow-overlap": false,
                    "text-ignore-placement": false,
                },
                paint: {
                    "text-color": "#ffffff",
                },
                minzoom: 9,
            });
        }

        // DISPLAYING STATE DELIMITATIONS
        if (hasAllDataLayer("states")) {
            map.addLayer({
                id: "state-borders",
                type: "line",
                source: "all-data",
                "source-layer": "states",
                paint: {
                    "line-color": "#3d546e",
                    "line-width": 2,
                    "line-opacity": 0.4,
                },
            });
        }

        // ALL SPRITE SHEETS
        map.addLayer({
            id: "all-sprites",
            type: "symbol",
            source: "all-data",
            "source-layer": "spritelocations",
            filter: ["!=", ["get", "poiType"], "road"],
            minzoom: 8,
            layout: {
                "icon-image": ["get", "sprite"],
                "icon-size": [
                    "interpolate",
                    ["linear"],
                    ["zoom"],
                    7,
                    1,
                    10,
                    1.5,
                    12,
                    2,
                ],
                "icon-allow-overlap": false,
                "symbol-sort-key": [
                    "match",
                    ["get", "sprite"],
                    "gas_ico",
                    1,
                    "service_ico",
                    2,
                    10,
                ],
                "symbol-placement": "point",
            },
        });

        // 3D BUILDING FOOTPRINTS
        if (hasAllDataLayer("footprints")) {
            const landCol = activeSettings.value?.landColor;
            const buildingColor = lightenColor(landCol, 0.08);

            map.addLayer(
                {
                    id: "footprints-3d",
                    type: "fill-extrusion",
                    source: "all-data",
                    "source-layer": "footprints",
                    minzoom: 11,
                    layout: {
                        visibility: settings.value.showBuildings
                            ? "visible"
                            : "none",
                    },
                    paint: {
                        "fill-extrusion-color": buildingColor,
                        "fill-extrusion-height": [
                            "*",
                            18,
                            ["coalesce", ["get", "height"], 6],
                        ],
                        "fill-extrusion-base": 0,
                        "fill-extrusion-vertical-gradient": true,
                        "fill-extrusion-opacity": [
                            "interpolate",
                            ["linear"],
                            ["zoom"],
                            11,
                            0,
                            11.5,
                            0.65,
                        ],
                    },
                },
                "all-sprites",
            );
        }

        // 3D PREFAB COMPANY BUILDINGS
        if (hasAllDataLayer("prefabs")) {
            const prefabBuildingColor = blendWithBg(
                lightenColor(activeSettings.value.themeColor, 0),
                0.6,
            );

            map.addLayer(
                {
                    id: "prefab-buildings-3d",
                    type: "fill-extrusion",
                    source: "all-data",
                    "source-layer": "prefabs",
                    filter: ["==", ["get", "color"], 2],
                    minzoom: 10,
                    layout: {
                        visibility: settings.value.showBuildings
                            ? "visible"
                            : "none",
                    },
                    paint: {
                        "fill-extrusion-color": prefabBuildingColor,
                        "fill-extrusion-height": 160,
                        "fill-extrusion-base": 0,
                        "fill-extrusion-vertical-gradient": true,
                        "fill-extrusion-opacity": [
                            "interpolate",
                            ["linear"],
                            ["zoom"],
                            10,
                            0,
                            11,
                            0.85,
                        ],
                    },
                },
                map.getLayer("village-labels")
                    ? "village-labels"
                    : "all-sprites",
            );
        }

        // ROAD POI TYPE
        map.addLayer({
            id: "road-sprites",
            type: "symbol",
            source: "all-data",
            "source-layer": "spritelocations",
            filter: ["==", ["get", "poiType"], "road"],
            minzoom: 10.2,
            layout: {
                "icon-image": ["get", "sprite"],
                "icon-size": [
                    "interpolate",
                    ["linear"],
                    ["zoom"],
                    7,
                    0.6,
                    10,
                    0.9,
                ],
                "icon-allow-overlap": true,
                "symbol-placement": "point",
            },
        });

        // DISPLAYING CITY NAMES
        map.addLayer({
            id: "city-labels",
            type: "symbol",
            source: "all-data",
            "source-layer": "cities",
            filter: ["!=", ["get", "capital"], 2],
            layout: {
                "text-field": ["get", "name"],
                "text-font": [activeSettings.value.fontFamily || "Jakarta"],
                "text-size": 15 + fontOffset,
                "text-anchor": "bottom",
                "text-offset": [0, -0.3],
                "text-allow-overlap": false,
                "text-ignore-placement": false,
            },
            paint: {
                "text-color": "#ffffff",

                "text-halo-color": "#ffffff",
                "text-halo-width": 0.3,
            },
            minzoom: 6,
            maxzoom: 12,
        });

        // DISPLAYING CAPITAL NAMES
        map.addLayer({
            id: "capital-major-labels",
            type: "symbol",
            filter: ["==", ["get", "capital"], 2],
            source: "all-data",
            "source-layer": "cities",
            layout: {
                "text-field": ["get", "name"],
                "text-size": 18 + fontOffset,
                "text-font": [activeSettings.value.fontFamily || "Jakarta"],
                "text-anchor": "bottom",
                "text-offset": [0, -0.3],
                "text-allow-overlap": false,
                "text-ignore-placement": false,
            },
            paint: {
                "text-color": "#ffffff",
                "text-halo-color": "#ffffff",
            },

            minzoom: 6,
            maxzoom: 8,
        });

        // DISPLAYING COUNTRY NAMES
        map.addLayer({
            id: "country-labels",
            type: "symbol",
            source: "all-data",
            "source-layer": "countrynames",
            layout: {
                "text-field": ["get", "name"],
                "text-size": 20 + fontOffset,
                "text-font": [activeSettings.value.fontFamily || "Jakarta"],
                "text-anchor": "bottom",
                "text-offset": [0, -0.3],
                "text-allow-overlap": false,
                "text-ignore-placement": false,
            },
            paint: {
                "text-color": "#ffffff",
                "text-halo-color": "#ffffff",
                "text-halo-width": 0.5,
            },
            minzoom: 5,
            maxzoom: 6,
        });
    });

    return map;
}
