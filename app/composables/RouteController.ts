import maplibregl from "maplibre-gl";
import { generateDestinationIcon } from "~/assets/utils/map/markers";
import {
    getBearing,
    getSqDistToSegment,
    DEVIATION_THRESHOLD_SQ,
    getSquaredDist,
} from "~/assets/utils/map/maths";
import {
    deleteMapLibreData,
    setMapLibreData,
} from "~/assets/utils/map/helpers";
import {
    generateDirectionsList,
    type DirectionStep,
} from "~/assets/utils/routing/directions";

import RouteWorker from "~/workers/route.worker?worker&inline";
import { clearTurnArrows, drawTurnArrows } from "~/assets/utils/map/turnArrows";
import type { RoadEdge } from "~/types";
import type { LocationData } from "./CityData";
import type { RouteMode } from "./Settings";
import type { FinalPayload } from "~/assets/utils/routing/routeExecution";
import { darkenColor } from "~/assets/utils/shared/colors";

const REAL_TIME_DELAY_FACTOR = 0.25;
const MAX_REAL_TIME_DELAY_MINUTES = 10;

export interface RouteOption {
    mode: RouteMode;
    km: number;
    gameHours: number;
    realHours: number;
    etaHours: string;
    etaMinutes: string;
    payload: FinalPayload;
}

export const useRouteController = (
    map: Ref<maplibregl.Map | null>,
    nodeCoords: Map<number, [number, number]>,
    stopNavigationMode: () => void,
    isNavigating: Ref<boolean>,
) => {
    const { getGameLocationName, getWorkerCityData, mapScaleConfig } =
        useCityData();
    const { settings, activeSettings, updateGlobal, updateProfile } =
        useSettings();

    const {
        initialDeliveryMinutes,
        remainingTime,
        destinationCity,
        destinationCompany,
        hasActiveJob,
    } = useEtsTelemetry();

    const currentRoutePath = shallowRef<[number, number][] | null>(null);
    const routeStatsCache = shallowRef<Float32Array | null>(null);

    const destinationName = ref<LocationData>();
    const stopsTimeline = ref<LocationData[]>([]);

    const routeDistance = ref<number>(0);
    const routeEtaHours = ref<string>("");
    const routeEtaMinutes = ref<string>("");

    const isRouteActive = ref(false);
    const isYardStart = ref(false);

    const isTruckInYard = ref(false);

    const startNodeId = ref<number | null>(null);
    const endNodeId = ref<number | null>(null);
    const lastMathPos = ref<[number, number] | null>(null);

    const isCalculating = ref(false);
    const routeFound = ref<boolean | null>(null);

    const currentRouteIndex = ref(0);
    const isWorkerReady = ref(false);

    const fullRouteDirections = ref<DirectionStep[]>([]);
    const nextTurnDistance = ref<number>(0);

    const waypointList = ref<[number, number][]>([]);
    const snappedWaypointNodeIds = ref<number[]>([]);

    const routeOptions = shallowRef<RouteOption[]>([]);
    const selectedRouteMode = ref<RouteMode>(activeSettings.value.routeMode);

    let nextRequestId = 0;
    let routeId = 0;

    function computeEtaParts(gameHours: number, realHours: number) {
        const usesRealTime = settings.value.routeTimeMode === "real";
        const realTimeDelay = Math.min(
            realHours * REAL_TIME_DELAY_FACTOR,
            MAX_REAL_TIME_DELAY_MINUTES / 60,
        );
        const remainingHours = usesRealTime
            ? realHours + realTimeDelay
            : gameHours;

        if (remainingHours > 0) {
            const totalMinutes = Math.round(remainingHours * 60);
            const h = `${Math.floor(totalMinutes / 60)}`;
            const m = `${totalMinutes % 60}`;

            return { hours: h, minutes: m };
        }

        return { hours: "0", minutes: "0" };
    }

    function updateRouteEta(gameHours: number, realHours: number) {
        const { hours, minutes } = computeEtaParts(gameHours, realHours);
        routeEtaHours.value = hours;
        routeEtaMinutes.value = minutes;
    }

    function refreshTurnArrows() {
        if (!map.value) return;

        if (
            isRouteActive.value &&
            currentRoutePath.value &&
            activeSettings.value.hasTurnNavigation &&
            activeSettings.value.drawTurnNavigation
        ) {
            drawTurnArrows(
                map.value,
                fullRouteDirections.value,
                currentRoutePath.value,
            );
        } else {
            clearTurnArrows(map.value);
        }
    }

    function saveCurrentJobRoute() {
        let initialMinutes = 0;

        const jobKey =
            hasActiveJob.value && destinationCity.value
                ? `${destinationCity.value}|${destinationCompany.value}`
                : "";

        const prevJob = activeSettings.value.lastJob;

        if (jobKey !== prevJob?.key) {
            initialMinutes = initialDeliveryMinutes.value;
        } else {
            initialMinutes = prevJob.initialMinutes || 0;
        }

        updateProfile("lastJob", {
            key: jobKey,
            initialMinutes,
            lastRoute: [...waypointList.value],
        });
    }

    watch(
        () => settings.value.routeTimeMode,
        () => {
            const cache = routeStatsCache.value;
            const path = currentRoutePath.value;
            if (!cache || !path) return;

            const lastIdx = (path.length - 1) * 3;
            const currentIdx = currentRouteIndex.value * 3;

            updateRouteEta(
                cache[lastIdx + 1]! - cache[currentIdx + 1]!,
                cache[lastIdx + 2]! - cache[currentIdx + 2]!,
            );
        },
    );

    watch(
        () => activeSettings.value.themeColor,
        async (newColor) => {
            if (map.value && map.value.hasImage("destination-icon")) {
                const newPinImg = await generateDestinationIcon(newColor);
                map.value.updateImage("destination-icon", newPinImg);
            }
        },
    );

    watch(
        () => activeSettings.value.routeColor,
        (newColor) => {
            if (map.value && map.value.getLayer("route-line")) {
                map.value.setPaintProperty(
                    "route-line",
                    "line-color",
                    newColor,
                );
            }

            if (map.value && map.value.getLayer("alt-routes-line")) {
                map.value.setPaintProperty(
                    "alt-routes-line",
                    "line-color",
                    darkenColor(newColor, 0.3),
                );
            }
        },
    );

    watch(
        [
            () => activeSettings.value.hasTurnNavigation,
            () => activeSettings.value.drawTurnNavigation,
        ],
        () => {
            refreshTurnArrows();
        },
    );

    watch(
        () => activeSettings.value.routeMode,
        (mode) => {
            if (mode !== selectedRouteMode.value) selectRouteMode(mode);
        },
    );

    let worker: Worker | null = null;
    if (import.meta.client) {
        worker = new RouteWorker();

        worker.onmessage = (e) => {
            if (e.data.type === "READY") console.log("Web Worker Ready.");
        };
    }

    function destroyWorker() {
        if (worker) {
            worker.terminate();
            worker = null;
        }
        isWorkerReady.value = false;
    }

    function initWorkerData(
        nodesCoordsBuffer: ArrayBuffer,
        graphBuffer: ArrayBuffer,
        geometryBuffer: ArrayBuffer,
        yards: [number, number][][] = [],
    ) {
        if (!worker) return;
        const cityPayload = getWorkerCityData();

        const transferables: Transferable[] = [
            nodesCoordsBuffer,
            graphBuffer,
            geometryBuffer,
        ];

        worker.postMessage(
            {
                type: "INIT_GRAPH",
                payload: {
                    nodesCoordsBuffer: nodesCoordsBuffer,
                    graphBuffer: graphBuffer,
                    geometryBuffer: geometryBuffer,
                    cities: cityPayload,
                    scaleConfig: toRaw(mapScaleConfig.value),
                    yards: toRaw(yards),
                },
            },
            transferables,
        );

        isWorkerReady.value = true;
    }

    /**
     * Manages the full multi-stop route calculation:
     * - Snaps the truck and waypoints to the closest valid graph nodes.
     * - Sends the required data to the background Web Worker.
     * - Updated reactive route statistics (ETA, distance, turn directions)
     * - Renders the route line, markers and visual turn arrows on MapLibre.
     * @param truckCoords - In-game truck coordinates used to find the best starting road edge.
     * @param truckHeading - Current truck heading to ensure navigation starts in the driving direction.
     * @param sdkScale - Game world scale (e.g. 1:19 or 1:15 UK) for accurate real-time/distance conversion.
     * @param avgSpeed - Average driving speed used to calculate realistic travel ETA.
     * @param tempWaypointLocations - Temporary waypoints target to check if the route is reachable.
     */
    async function handleMultiRouteCalculation(
        truckCoords: [number, number],
        truckHeading: number,
        sdkScale: number,
        avgSpeed: number,
        showAlternatives: boolean = true,
        tempWaypointLocations: [number, number][] = waypointList.value,
    ) {
        if (
            tempWaypointLocations.length === 0 ||
            isCalculating.value ||
            !isWorkerReady.value
        ) {
            return;
        }

        const currentId = ++routeId;
        isCalculating.value = true;
        routeFound.value = null;

        try {
            const startConfig = await findBestStartConfigurationInWorker(
                truckCoords,
                truckHeading,
                50,
            );
            if (currentId !== routeId) return;

            if (!startConfig) {
                isCalculating.value = false;
                routeFound.value = false;
                return;
            }

            isYardStart.value = startConfig.type === "yard";
            startNodeId.value = startConfig.fromId;

            const waypointsNodeGroups: number[][] = [];
            for (const waypoint of tempWaypointLocations) {
                let candidates = await getClosestNodesInWorker(
                    waypoint,
                    5,
                    0.001,
                );

                if (candidates.length === 0) {
                    candidates = await getClosestNodesInWorker(
                        waypoint,
                        5,
                        0.003,
                    );
                }
                if (candidates.length === 0) {
                    candidates = await getClosestNodesInWorker(
                        waypoint,
                        5,
                        0.015,
                    );
                }
                if (candidates.length === 0) {
                    candidates = await getClosestNodesInWorker(
                        waypoint,
                        5,
                        0.05,
                    );
                }
                if (candidates.length === 0) {
                    candidates = await getClosestNodesInWorker(
                        waypoint,
                        5,
                        0.1,
                    );
                }

                waypointsNodeGroups.push(candidates);
            }

            const userDlcs = toRaw(activeSettings.value.ownedDlcs);
            const prefferedMode = activeSettings.value.routeMode;

            const modesToRun: RouteMode[] = showAlternatives
                ? ["best", "shortest", "scenic"]
                : [prefferedMode];

            const rawResult: FinalPayload[] = await Promise.all(
                modesToRun.map((mode) => {
                    return calculateMultiRouteInWorker(
                        startNodeId.value!,
                        tempWaypointLocations,
                        waypointsNodeGroups,
                        truckHeading,
                        startConfig.type as "road" | "yard",
                        userDlcs,
                        sdkScale,
                        avgSpeed,
                        mode,
                    );
                }),
            );
            if (currentId !== routeId) return;

            const seenKeys = new Set<string>();
            const builtRouteOptions: RouteOption[] = [];

            for (let i = 0; i < modesToRun.length; i++) {
                const mode = modesToRun[i]!;
                const res = rawResult[i];
                if (!res || !res.displayPath || res.displayPath.length === 0)
                    continue;

                const lastIdx = (res.displayPath.length - 1) * 3;
                const totalKm = res.stats[lastIdx] ?? 0;
                const totalGameHours = res.stats[lastIdx + 1] ?? 0;
                const totalRealHours = res.stats[lastIdx + 2] ?? 0;

                const midNode =
                    res.nodeSequence[Math.floor(res.nodeSequence.length / 2)] ??
                    0;

                const fingerPrint = `${res.nodeSequence.length}_${Math.round(
                    totalKm,
                )}_${midNode}`;

                if (seenKeys.has(fingerPrint)) continue;
                seenKeys.add(fingerPrint);

                const eta = computeEtaParts(totalGameHours, totalRealHours);
                builtRouteOptions.push({
                    mode,
                    km: totalKm,
                    gameHours: totalGameHours,
                    realHours: totalRealHours,
                    etaHours: eta.hours,
                    etaMinutes: eta.minutes,
                    payload: res,
                });
            }

            if (builtRouteOptions.length === 0) {
                routeFound.value = false;
                return;
            }

            routeOptions.value = showAlternatives ? builtRouteOptions : [];

            const chosen =
                builtRouteOptions.find((o) => o.mode === prefferedMode) ??
                builtRouteOptions[0]!;

            applyRouteOption(
                chosen,
                !isNavigating.value,
                tempWaypointLocations,
            );

            const lastStop = waypointList.value[waypointList.value.length - 1]!;

            stopsTimeline.value = [
                getGameLocationName(
                    startConfig.projectedCoords[0],
                    startConfig.projectedCoords[1],
                ),
                ...waypointList.value.map((coord) =>
                    getGameLocationName(coord[0], coord[1]),
                ),
            ];

            destinationName.value = getGameLocationName(
                lastStop[0],
                lastStop[1],
            );

            routeFound.value = true;
        } catch (e) {
            console.error(`Route calculation failed: ${e}`);
            isRouteActive.value = false;
        } finally {
            isCalculating.value = false;
        }
    }

    function applyRouteOption(
        option: RouteOption,
        shouldDrawAltRoutes: boolean,
        baseWaypoints?: [number, number][],
    ) {
        const res = option.payload;

        selectedRouteMode.value = option.mode;
        isRouteActive.value = true;
        currentRouteIndex.value = 0;
        lastMathPos.value = null;
        endNodeId.value = res.endId ?? null;
        snappedWaypointNodeIds.value = res.snappedNodeIds || [];

        if (baseWaypoints) {
            waypointList.value = [...baseWaypoints];
        }

        const frozenRawPath = Object.freeze(res.displayPath);
        currentRoutePath.value = frozenRawPath as any;
        routeStatsCache.value = res.stats;

        drawRouteOnMap(res.displayPath);
        if (shouldDrawAltRoutes) drawAlternativeRoutes(option.mode);
        drawDestinationMarkers();

        routeDistance.value = Math.round(option.km);
        updateRouteEta(option.gameHours, option.realHours);

        fullRouteDirections.value = generateDirectionsList(
            res.nodeSequence,
            res.nodeKms,
            res.sequenceManeuvers,
            res.sequenceExits,
            nodeCoords,
        );

        if (fullRouteDirections.value.length > 1) {
            const upcomingTurn = fullRouteDirections.value[1];
            if (upcomingTurn && upcomingTurn.cumulativeKm !== undefined) {
                nextTurnDistance.value = Math.max(
                    0,
                    +upcomingTurn.cumulativeKm.toFixed(1),
                );
            }
        } else {
            nextTurnDistance.value = 0;
        }

        refreshTurnArrows();
        saveCurrentJobRoute();
    }

    function selectRouteMode(mode: RouteMode) {
        const opt = routeOptions.value.find((o) => o.mode === mode);
        if (!opt) return;
        if (mode !== activeSettings.value.routeMode) {
            updateProfile("routeMode", mode);
        }
        applyRouteOption(opt, true);
    }

    function drawAlternativeRoutes(activeMode: RouteMode) {
        if (!map.value) return;

        const source = map.value.getSource(
            "alt-routes",
        ) as maplibregl.GeoJSONSource;
        if (!source) return;

        const features = routeOptions.value
            .filter((opt) => opt.mode !== activeMode)
            .map((opt) => ({
                type: "Feature",
                properties: { mode: opt.mode },
                geometry: {
                    type: "LineString",
                    coordinates: toRaw(opt.payload.displayPath),
                },
            }));

        source.setData({
            type: "FeatureCollection",
            features: features as any,
        });
    }

    function clearAlternativeRoutes() {
        if (!map.value) return;
        deleteMapLibreData(map.value, "alt-routes");
    }

    function findBestStartConfigurationInWorker(
        truckCoords: [number, number],
        truckHeading: number,
        searchLimit: number = 50,
    ): Promise<any> {
        return new Promise((resolve) => {
            if (!worker) {
                resolve(null);
                return;
            }

            const requestId = ++nextRequestId;

            const handler = (e: MessageEvent) => {
                if (
                    e.data.type === "START_CONFIG_RESULT" &&
                    e.data.requestId === requestId
                ) {
                    worker!.removeEventListener("message", handler);
                    resolve(e.data.payload);
                }
            };

            worker.addEventListener("message", handler);

            worker.postMessage({
                type: "FIND_START_CONFIG",
                requestId,
                payload: {
                    truckCoords: [truckCoords[0], truckCoords[1]],
                    truckHeading,
                    searchLimit,
                },
            });
        });
    }

    function getClosestNodesInWorker(
        truckCoords: [number, number],
        searchLimit = 50,
        radiusDeg = 0.02,
    ): Promise<any> {
        return new Promise((resolve) => {
            if (!worker) {
                resolve(null);
                return;
            }

            const requestId = ++nextRequestId;

            const handler = (e: MessageEvent) => {
                if (
                    e.data.type === "CLOSEST_NODES_RESULT" &&
                    e.data.requestId === requestId
                ) {
                    worker!.removeEventListener("message", handler);
                    resolve(e.data.payload);
                }
            };

            worker.addEventListener("message", handler);

            worker.postMessage({
                type: "GET_CLOSEST_NODES",
                requestId,
                payload: {
                    target: [truckCoords[0], truckCoords[1]],
                    searchLimit,
                    radiusDeg,
                },
            });
        });
    }

    function calculateMultiRouteInWorker(
        startId: number,
        waypointsCoords: [number, number][],
        waypointsNodeGroups: number[][],
        heading: number,
        startType: string,
        ownedDlcs: number[],
        sdkScale: number,
        avgSpeed: number,
        routeMode: RouteMode,
    ): Promise<any> {
        return new Promise((resolve) => {
            const requestId = ++nextRequestId;

            if (!worker) {
                resolve(null);
                return;
            }

            const handler = (e: MessageEvent) => {
                if (
                    e.data.type === "RESULT" &&
                    e.data.requestId === requestId
                ) {
                    worker!.removeEventListener("message", handler);
                    resolve(e.data.payload);
                }
            };

            worker.addEventListener("message", handler);

            const cleanCoords = waypointsCoords.map((coord) => [
                Number(coord[0]),
                Number(coord[1]),
            ]);
            const cleanNodeGroups = waypointsNodeGroups.map((group) =>
                group.map((node) => Number(node)),
            );
            const cleanDlcs = ownedDlcs.map((dlc) => Number(dlc));

            worker.postMessage({
                type: "CALC_MULTI_ROUTE",
                requestId,
                payload: {
                    startId: Number(startId),
                    waypointsCoords: cleanCoords,
                    waypointsNodeGroups: cleanNodeGroups,
                    heading: heading !== null ? Number(heading) : null,
                    startType,
                    ownedDlcs: cleanDlcs,
                    selectedGame: settings.value.selectedGame,
                    sdkScale: Number(sdkScale),
                    avgSpeed: Number(avgSpeed),
                    routeMode,
                },
            });
        });
    }

    /**
     * Determines the optimal insertion index in `waypointList` for a newly clicked stop.
     *
     * @param clickCoords - Geographic [lng, lat] coordinates of the user's map click.
     * @returns The zero-based index where the stop should be inserted in the list.
     */
    function findBestWaypointInsertionIndex(
        clickCoords: [number, number],
    ): number {
        if (
            !isRouteActive.value ||
            !currentRoutePath.value ||
            currentRoutePath.value.length < 2 ||
            waypointList.value.length == 0
        ) {
            return waypointList.value.length;
        }

        const routePoints = currentRoutePath.value;

        const markedPositionsOnRoute: number[] = [];
        let searchStart = 0;

        for (const markedCoords of waypointList.value) {
            let closestPointIndex = searchStart;
            let shortestDistSq = Infinity;

            for (let i = searchStart; i < routePoints.length; i++) {
                const distSq = getSquaredDist(markedCoords, routePoints[i]!);
                if (distSq < shortestDistSq) {
                    shortestDistSq = distSq;
                    closestPointIndex = i;
                }
            }

            markedPositionsOnRoute.push(closestPointIndex);
            searchStart = closestPointIndex;
        }

        let clickedRoadPieceIndex = 0;
        let shortestClickDistSq = Infinity;

        for (let i = 0; i < routePoints.length - 1; i++) {
            const distSq = getSqDistToSegment(
                clickCoords,
                routePoints[i]!,
                routePoints[i + 1]!,
            );

            if (distSq < shortestClickDistSq) {
                shortestClickDistSq = distSq;
                clickedRoadPieceIndex = i;
            }
        }

        for (
            let markedIdx = 0;
            markedIdx < markedPositionsOnRoute.length;
            markedIdx++
        ) {
            const markedPosition = markedPositionsOnRoute[markedIdx]!;
            if (clickedRoadPieceIndex < markedPosition) {
                return markedIdx;
            }
        }

        return waypointList.value.length;
    }

    async function handleRouteClick(
        coords: [number, number] | [number, number][],
        truckCoords: [number, number],
        truckHeading: number,
        sdkScale: number,
        avgSpeed: number,
        isInsertMode: boolean = false,
        isResetJobMode: boolean = false,
    ) {
        let tempWaypointLocations: [number, number][] = [];

        if (isResetJobMode) {
            tempWaypointLocations = Array.isArray(coords[0])
                ? (coords as [number, number][])
                : [coords as [number, number]];
        } else if (Array.isArray(coords[0])) {
            tempWaypointLocations = coords as [number, number][];
        } else {
            const singleCoord = coords as [number, number];

            if (!isRouteActive.value) {
                tempWaypointLocations = [singleCoord];
            } else if (isInsertMode) {
                const idx = findBestWaypointInsertionIndex(singleCoord);
                tempWaypointLocations = [...waypointList.value];
                tempWaypointLocations.splice(idx, 0, singleCoord);
            } else {
                tempWaypointLocations = [...waypointList.value, singleCoord];
            }
        }

        await handleMultiRouteCalculation(
            truckCoords,
            truckHeading,
            sdkScale,
            avgSpeed,
            true,
            tempWaypointLocations,
        );
    }

    async function removeWaypointAtIndex(
        index: number,
        truckCoords: [number, number],
        truckHeading: number,
        sdkScale: number,
        avgSpeed: number,
    ) {
        waypointList.value.splice(index, 1);
        snappedWaypointNodeIds.value.splice(index, 1);

        if (waypointList.value.length === 0) {
            clearRouteState();
        } else {
            drawDestinationMarkers();

            await handleMultiRouteCalculation(
                truckCoords,
                truckHeading,
                sdkScale,
                avgSpeed,
                true,
            );
        }
    }

    function drawDestinationMarkers() {
        if (!map.value) return;

        const source = map.value.getSource(
            "destination-source",
        ) as maplibregl.GeoJSONSource;
        if (!source) return;

        const features = waypointList.value.map((coords, idx) => {
            let markerCoords = coords;

            const targetNodeId = snappedWaypointNodeIds.value[idx];
            if (targetNodeId !== undefined) {
                const snappedCoords = nodeCoords.get(targetNodeId);
                if (snappedCoords) {
                    markerCoords = snappedCoords;
                }
            }

            return {
                type: "Feature",
                geometry: {
                    type: "Point",
                    coordinates: markerCoords,
                },
                properties: {
                    index: idx,
                },
            };
        });

        source.setData({
            type: "FeatureCollection",
            features: features as any,
        });
    }

    function drawRouteOnMap(coords: [number, number][]) {
        if (!map.value) return;

        const rawMap = toRaw(map.value);
        setMapLibreData(rawMap, "route-line", "LineString", toRaw(coords));
    }

    async function setupRouteLayer() {
        if (!map.value) return;
        if (map.value.getSource("route-line")) return;

        if (!map.value.hasImage("destination-icon")) {
            const pinImg = await generateDestinationIcon(
                activeSettings.value.themeColor,
            );
            map.value.addImage("destination-icon", pinImg, { pixelRatio: 2.5 });
        }

        if (!map.value.hasImage("preview-pin-icon")) {
            const previewImg = await generateDestinationIcon("#94a3b8");
            map.value.addImage("preview-pin-icon", previewImg, {
                pixelRatio: 2.5,
            });
        }

        map.value.addSource("alt-routes", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
        });

        map.value.addLayer(
            {
                id: "alt-routes-line",
                type: "line",
                source: "alt-routes",
                layout: { "line-join": "round", "line-cap": "round" },
                paint: {
                    "line-color": darkenColor(
                        activeSettings.value.routeColor,
                        0.3,
                    ),
                    "line-opacity": 0.65,
                    "line-width": [
                        "interpolate",
                        ["linear"],
                        ["zoom"],
                        10,
                        7,
                        10.2,
                        7,
                        10.5,
                        4,
                        11.5,
                        9,
                    ],
                },
            },
            "all-sprites",
        );

        map.value.on("click", "alt-routes-line", (e) => {
            const clickedMode = e.features?.[0]?.properties?.mode as
                | RouteMode
                | undefined;

            if (clickedMode) selectRouteMode(clickedMode);
        });

        map.value.addSource("route-line", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
        });

        map.value.addLayer(
            {
                id: "route-line",
                type: "line",
                source: "route-line",
                layout: { "line-join": "round", "line-cap": "round" },
                paint: {
                    "line-color": activeSettings.value.routeColor,
                    "line-width": [
                        "interpolate",
                        ["linear"],
                        ["zoom"],
                        10,
                        7,
                        10.2,
                        7,
                        10.5,
                        4,
                        11.5,
                        9,
                    ],
                },
            },
            "all-sprites",
        );

        if (!map.value.getSource("destination-source")) {
            map.value.addSource("destination-source", {
                type: "geojson",
                data: { type: "FeatureCollection", features: [] },
            });

            map.value.addLayer({
                id: "destination-layer",
                type: "symbol",
                source: "destination-source",
                layout: {
                    "icon-image": "destination-icon",
                    "icon-anchor": "bottom",
                    "icon-allow-overlap": true,
                    "icon-ignore-placement": true,
                },
            });

            map.value.on("click", "destination-layer", async (e) => {
                const { truckCoords, truckHeading, averageSpeed, scale } =
                    useEtsTelemetry();
                if (!truckCoords.value) return;

                const features = map.value!.queryRenderedFeatures(e.point, {
                    layers: ["destination-layer"],
                });

                if (features.length > 0) {
                    const index = features[0]!.properties?.index;

                    if (index !== undefined) {
                        const targetIdx = parseInt(index, 10);

                        const currentScale =
                            scale.value > 0
                                ? scale.value
                                : mapScaleConfig.value.ruralScale;

                        await removeWaypointAtIndex(
                            targetIdx,
                            truckCoords.value,
                            truckHeading.value,
                            currentScale,
                            averageSpeed.value,
                        );
                    }
                }
            });
            map.value.on("mouseenter", "destination-layer", () => {
                map.value!.getCanvas().style.cursor = "pointer";
            });
            map.value.on("mouseleave", "destination-layer", () => {
                map.value!.getCanvas().style.cursor = "";
            });
        }

        if (!map.value.getSource("preview-pin-source")) {
            map.value.addSource("preview-pin-source", {
                type: "geojson",
                data: { type: "FeatureCollection", features: [] },
            });

            map.value.addLayer({
                id: "preview-pin-layer",
                type: "symbol",
                source: "preview-pin-source",
                layout: {
                    "icon-image": "preview-pin-icon",
                    "icon-anchor": "bottom",
                    "icon-size": 0.7,
                    "icon-allow-overlap": true,
                    "icon-ignore-placement": true,
                },
                paint: {
                    "icon-opacity": 0.75,
                },
            });
        }

        if (!map.value.hasImage("turn-arrow-icon")) {
            const arrowImg = new Image();
            arrowImg.onload = () =>
                map.value!.addImage("turn-arrow-icon", arrowImg);

            arrowImg.src =
                "data:image/svg+xml;charset=utf-8," +
                encodeURIComponent(
                    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 2L2 20L12 16L22 20L12 2Z" fill="white" stroke="#1c1c1c" stroke-width="2" stroke-linejoin="round"/></svg>',
                );
        }

        if (!map.value.getSource("turn-arrows-line-source")) {
            map.value.addSource("turn-arrows-line-source", {
                type: "geojson",
                data: { type: "FeatureCollection", features: [] },
            });

            map.value.addLayer({
                id: "turn-arrows-line-border",
                type: "line",
                source: "turn-arrows-line-source",
                layout: { "line-join": "round", "line-cap": "round" },
                paint: {
                    "line-color": "#1c1c1c",
                    "line-width": [
                        "interpolate",
                        ["linear"],
                        ["zoom"],
                        10,
                        9,
                        15,
                        15,
                    ],
                },
            });

            map.value.addLayer({
                id: "turn-arrows-line-inner",
                type: "line",
                source: "turn-arrows-line-source",
                layout: { "line-join": "round", "line-cap": "round" },
                paint: {
                    "line-color": "#ffffff",
                    "line-width": [
                        "interpolate",
                        ["linear"],
                        ["zoom"],
                        10,
                        5.5,
                        15,
                        9.5,
                    ],
                },
            });
        }

        if (!map.value.getSource("turn-arrows-head-source")) {
            map.value.addSource("turn-arrows-head-source", {
                type: "geojson",
                data: { type: "FeatureCollection", features: [] },
            });

            map.value.addLayer({
                id: "turn-arrows-head-layer",
                type: "symbol",
                source: "turn-arrows-head-source",
                layout: {
                    "icon-image": "turn-arrow-icon",
                    "icon-size": [
                        "interpolate",
                        ["linear"],
                        ["zoom"],
                        10,
                        0.83,
                        15,
                        1.33,
                    ],
                    "icon-rotation-alignment": "map",
                    "icon-rotate": ["get", "bearing"],
                    "icon-anchor": "center",
                    "icon-allow-overlap": true,
                    "icon-ignore-placement": true,
                },
            });
        }
    }

    function setPreviewPin(coords: [number, number]) {
        if (!map.value) return;

        const source = map.value.getSource(
            "preview-pin-source",
        ) as maplibregl.GeoJSONSource;
        if (!source) return;

        source.setData({
            type: "FeatureCollection",
            features: [
                {
                    type: "Feature",
                    geometry: { type: "Point", coordinates: coords },
                    properties: {},
                },
            ],
        });
    }

    function clearPreviewPin() {
        if (!map.value) return;
        deleteMapLibreData(map.value, "preview-pin-source");
    }

    async function findCandidateNodes(coord: [number, number]) {
        for (const radius of [0.001, 0.003, 0.05, 0.1]) {
            const candidates = await getClosestNodesInWorker(coord, 5, radius);
            if (candidates && candidates.length > 0) return candidates;
        }

        return [];
    }

    async function calculatePreviewDistance(
        targetCoords: [number, number],
        truckCoords: [number, number],
        truckHeading: number,
        sdkScale: number,
        avgSpeed: number,
    ): Promise<number | null> {
        if (!isWorkerReady.value) return null;

        const startConfig = await findBestStartConfigurationInWorker(
            truckCoords,
            truckHeading,
            50,
        );
        if (!startConfig) return null;

        const candidates = await findCandidateNodes(targetCoords);
        if (candidates.length === 0) return null;

        const res: FinalPayload | null = await calculateMultiRouteInWorker(
            startConfig.fromId,
            [targetCoords],
            [candidates],
            truckHeading,
            startConfig.type as "road" | "yard",
            toRaw(activeSettings.value.ownedDlcs),
            sdkScale,
            avgSpeed,
            activeSettings.value.routeMode,
        );

        if (!res || !res.displayPath || res.displayPath.length === 0)
            return null;

        const lastIdx = (res.displayPath.length - 1) * 3;
        return Math.round(res.stats[lastIdx] ?? 0);
    }

    /**
     * Calculates the truck's live map position on the route, updates navigation stats
     * (remaining distance, ETA, next turn countdown), and triggers route recalculation if
     * the truck goes off the route.
     *
     * @param truckCoords - Geographic [lng, lat] coordinates of the truck.
     * @param truckHeading - Current truck heading forwarded to recalculation if off-route.
     * @param sdkScale - Game scale (1:19 in Europe, 1:15 in UK) forwarded to recalculation if off-route.
     * @param avgSpeed - Current average speed of the truck forwarded to recalculation if off-route.
     * @returns Void if data is invalid to prevent crashes.
     */
    const lastRecalcTime = ref(0);
    const updateRouteProgress = (
        truckCoords: [number, number],
        truckHeading: number,
        sdkScale: number,
        avgSpeed: number,
    ) => {
        if (!currentRoutePath.value || currentRoutePath.value.length < 2)
            return;
        const cache = routeStatsCache.value;
        if (!cache) return;

        if (lastMathPos.value) {
            const sqDist = getSquaredDist(lastMathPos.value, truckCoords);
            if (sqDist < 0.000000001) return;
        }
        lastMathPos.value = truckCoords;

        const path = currentRoutePath.value;
        let bestIndex = Math.min(currentRouteIndex.value, path.length - 2);
        let minSqDist = Infinity;

        const searchLimit = Math.min(path.length - 1, bestIndex + 500);
        const startSearch = Math.max(0, bestIndex - 5);

        for (let i = startSearch; i < searchLimit; i++) {
            const distSq = getSqDistToSegment(
                truckCoords,
                path[i]!,
                path[i + 1]!,
            );

            if (distSq < minSqDist) {
                minSqDist = distSq;
                bestIndex = i;
            }
        }

        currentRouteIndex.value = bestIndex;

        let activeThreshold = DEVIATION_THRESHOLD_SQ;

        const distToEndSq = getSquaredDist(truckCoords, path[path.length - 1]!);
        if (distToEndSq < 0.00005) {
            clearRouteState();
            return;
        }

        const lastIdx = (path.length - 1) * 3;
        const currentIdx = bestIndex * 3;

        const totalKm = cache[lastIdx] ?? 0;
        const totalGameHours = cache[lastIdx + 1] ?? 0;
        const totalRealHours = cache[lastIdx + 2] ?? 0;

        const segA = path[bestIndex]!;
        const segB = path[bestIndex + 1]!;
        const segLenSq = getSquaredDist(segA, segB);
        let segT = 0;
        if (segLenSq > 0) {
            segT =
                ((truckCoords[0] - segA[0]) * (segB[0] - segA[0]) +
                    (truckCoords[1] - segA[1]) * (segB[1] - segA[1])) /
                segLenSq;
            segT = Math.max(0, Math.min(1, segT));
        }

        const nextIdx = (bestIndex + 1) * 3;
        const currentKm =
            (cache[currentIdx] ?? 0) +
            ((cache[nextIdx] ?? 0) - (cache[currentIdx] ?? 0)) * segT;

        const currentGameHours = cache[currentIdx + 1] ?? 0;
        const currentRealHours = cache[currentIdx + 2] ?? 0;

        const remKm = totalKm - currentKm;
        const remGameHours = totalGameHours - currentGameHours;
        const remRealHours = totalRealHours - currentRealHours;

        routeDistance.value = isNaN(remKm) ? 0 : Math.round(remKm);

        updateRouteEta(remGameHours, remRealHours);

        if (fullRouteDirections.value.length > 1) {
            const upcomingTurn = fullRouteDirections.value[1];

            if (upcomingTurn && upcomingTurn.cumulativeKm !== undefined) {
                const distKm = upcomingTurn.cumulativeKm - currentKm;
                const distRounded = +distKm.toFixed(1);

                nextTurnDistance.value = isNaN(distRounded)
                    ? 0
                    : Math.max(0, distRounded);

                const targetExitKm =
                    upcomingTurn.exitCumulativeKm !== undefined
                        ? upcomingTurn.exitCumulativeKm
                        : upcomingTurn.cumulativeKm;

                const distToExit = targetExitKm - currentKm;
                const threshold =
                    upcomingTurn.type === "destination" ? 0.02 : 0.05;

                if (distToExit < threshold) {
                    fullRouteDirections.value.shift();

                    if (fullRouteDirections.value.length > 1) {
                        const newTurn = fullRouteDirections.value[1];
                        if (newTurn && newTurn.cumulativeKm !== undefined) {
                            nextTurnDistance.value = Math.max(
                                0,
                                +(newTurn.cumulativeKm - currentKm).toFixed(1),
                            );
                        }
                    } else {
                        nextTurnDistance.value = 0;
                    }

                    if (
                        currentRoutePath.value &&
                        activeSettings.value.hasTurnNavigation &&
                        activeSettings.value.drawTurnNavigation
                    ) {
                        drawTurnArrows(
                            map.value,
                            fullRouteDirections.value,
                            currentRoutePath.value,
                        );
                    }
                }
            }
        } else {
            nextTurnDistance.value = 0;
        }

        if (isTruckInYard.value) {
            activeThreshold = 0.05;
        } else if (isYardStart.value) {
            if (bestIndex > 0) {
                isYardStart.value = false;
            } else {
                activeThreshold = 0.005;
            }
        }

        if (minSqDist > activeThreshold) {
            if (
                isCalculating.value ||
                Date.now() - lastRecalcTime.value < 5000
            ) {
                lastMathPos.value = null;
                return;
            }

            if (waypointList.value.length > 0) {
                lastRecalcTime.value = Date.now();
                console.log("Deviation detected! Recalculating...");
                handleMultiRouteCalculation(
                    truckCoords,
                    truckHeading,
                    sdkScale,
                    avgSpeed,
                    true,
                    waypointList.value,
                );
                return;
            }
        }
    };

    function clearRouteState() {
        if (!map.value) return;
        routeId++;

        deleteMapLibreData(map.value, "route-line");
        deleteMapLibreData(map.value, "destination-source");
        deleteMapLibreData(map.value, "turn-arrows-line-source");
        deleteMapLibreData(map.value, "turn-arrows-head-source");

        stopsTimeline.value = [];
        isRouteActive.value = false;
        endNodeId.value = null;
        currentRoutePath.value = null;

        routeDistance.value = 0;
        routeEtaHours.value = "0";
        routeEtaMinutes.value = "0";

        waypointList.value = [];
        snappedWaypointNodeIds.value = [];
        isYardStart.value = false;
        fullRouteDirections.value = [];
        routeOptions.value = [];

        stopNavigationMode();
        clearAlternativeRoutes();

        nextTurnDistance.value = 0;
        lastMathPos.value = null;
    }

    return {
        worker,
        destinationName,
        stopsNames: stopsTimeline,
        routeDistance,
        routeEtaHours,
        routeEtaMinutes,
        isCalculating,
        routeFound,
        currentRoutePath,
        isWorkerReady,
        isRouteActive,
        fullRouteDirections,
        nextTurnDistance,
        routeOptions,
        selectedRouteMode,
        waypointList,
        selectRouteMode,
        initWorkerData,
        destroyWorker,
        removeWaypointAtIndex,
        setupRouteLayer,
        handleMultiRouteCalculation,
        findBestWaypointInsertionIndex,
        handleRouteClick,
        updateRouteProgress,
        clearRouteState,
        clearAlternativeRoutes,
        setPreviewPin,
        clearPreviewPin,
        calculatePreviewDistance,
    };
};
