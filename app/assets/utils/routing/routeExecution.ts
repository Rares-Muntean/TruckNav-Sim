import type {
    CalcMultiRoutePayload,
    NodeIndexItem,
    RoadEdge,
    TripSegment,
    YardPolygonItem,
} from "~/types";
import {
    getBearing,
    getRadianAngleDiff,
    getSqDistToSegment,
    getSquaredDist,
    radianToCompassDegrees,
} from "../map/maths";
import type { TypedNodeCoordsMap } from "./TypedNodeCoordsMap";
import { calculateRoute } from "./algorithm";
import {
    buildRouteStatsCache,
    simplifyPath,
    smoothPath,
    type WorkerCityArea,
} from "./routeStats";
import type { RouteMode } from "~/composables/Settings";
import type RBush from "rbush";

const MAX_ALLOWED_TURN_ANGLE_RAD = 2.4;

export function getRoadBetweenNodes(
    adjacency: Map<number, RoadEdge[]>,
    fromNodeId: number,
    toNodeId: number,
): RoadEdge | undefined {
    const upcomingRoads = adjacency.get(fromNodeId);
    return upcomingRoads?.find((r) => r.to === toNodeId);
}

/**
 * Checks for illegal U-turns by calculating the angle difference between the
 * current road edge and the upcoming edges along the path.
 *
 * @param adjacency - Road network graph mapping node IDs to their outgoing edges.
 * @param incomingHeadingRad - Initial heading angle in radians entering this segment.
 * @param nodeSequence - Ordered list of node IDs that forms the route segment.
 * @returns True if any turn exeeds the maximum turn thershold, false otherwise
 */
export function routeHasIllegalUTurn(
    adjacency: Map<number, RoadEdge[]>,
    incomingHeadingRad: number | undefined,
    nodeSequence: number[],
): boolean {
    let currentHeading = incomingHeadingRad;

    for (let i = 0; i < nodeSequence.length - 1; i++) {
        const fromNode = nodeSequence[i]!;
        const toNode = nodeSequence[i + 1]!;
        const road = getRoadBetweenNodes(adjacency, fromNode, toNode);

        if (!road) continue;

        if (
            currentHeading !== undefined &&
            road.hOut !== undefined &&
            getRadianAngleDiff(currentHeading, road.hOut) >
                MAX_ALLOWED_TURN_ANGLE_RAD
        ) {
            return true;
        }

        currentHeading = road.hIn;
    }

    return false;
}

function isPointInRing(
    pt: [number, number],
    ring: [number, number][],
): boolean {
    let inside = false;
    const [x, y] = pt;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]!;
        const [xj, yj] = ring[j]!;
        const intersect =
            yi > y !== yj > y &&
            x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

export function isCoordInYard(
    coord: [number, number],
    yardTree: RBush<YardPolygonItem> | null,
): boolean {
    if (!yardTree) return false;
    const hits = yardTree.search({
        minX: coord[0],
        minY: coord[1],
        maxX: coord[0],
        maxY: coord[1],
    });
    return hits.some((item) => isPointInRing(coord, item.ring));
}

export function buildDisplayCoordinatesForNodes(
    adjacency: Map<number, RoadEdge[]>,
    geometryF32: Float32Array | null,
    nodeSequence: number[],
    fallbackPath: [number, number][],
): [number, number][] {
    if (!geometryF32) return fallbackPath;

    const visualCoordinates: [number, number][] = [];

    for (let i = 0; i < nodeSequence.length - 1; i++) {
        const fromNode = nodeSequence[i]!;
        const toNode = nodeSequence[i + 1]!;
        const road = getRoadBetweenNodes(adjacency, fromNode, toNode);

        if (road && road.startIndex !== undefined) {
            for (let p = 0; p < road.pointCount; p++) {
                const lng = geometryF32[road.startIndex + p * 2]!;
                const lat = geometryF32[road.startIndex + p * 2 + 1]!;

                const lastPoint =
                    visualCoordinates[visualCoordinates.length - 1];
                if (lastPoint && lastPoint[0] === lng && lastPoint[1] === lat) {
                    continue;
                }

                visualCoordinates.push([lng, lat]);
            }
        } else if (fallbackPath[i]) {
            visualCoordinates.push(fallbackPath[i]!);
        }
    }

    return visualCoordinates;
}

/**
 * Calculates a single segment of a multi-stop trip between two waypoints,
 * resolving both the node path and the visual road coordinates.
 *
 * @param adjacency - Road network graph mapping node IDs to their outgoing edges.
 * @param nodeCoordsMapInstance - Fast lookup wrapper for node [lng, lat] coordinates along the path.
 * @param geometryF32 - Raw binary buffer holding curved road geometry points for visuals.
 * @param fromNodeId - Graph node ID where this segment starts.
 * @param fromHeading - Starting heading angle of the truck.
 * @param fromType  - Starting position ("road" or "yard").
 * @param candidateEndNodes - List of potential graph node IDs near the target waypoint.
 * @param targetCoords - Geographic [lng, lat] coordinates of the target waypoint.
 * @param ownedDlcs - Array of owned DLC IDs allowed for routing.
 * @returns A `TripSegment` object with path data and arrival headings, or `null` if unreachable
 */
export function calculateSingleTripSegment(
    adjacency: Map<number, RoadEdge[]>,
    nodeCoordsMapInstance: TypedNodeCoordsMap,
    geometryF32: Float32Array | null,
    fromNodeId: number,
    fromHeading: number,
    fromType: "road" | "yard",
    candidateEndNodes: number[],
    targetCoords: [number, number],
    ownedDlcs: number[],
    routeMode?: RouteMode,
): TripSegment | null {
    const result = calculateRoute(
        fromNodeId,
        new Set<number>(candidateEndNodes),
        fromHeading,
        adjacency,
        nodeCoordsMapInstance as any,
        fromType,
        ownedDlcs,
        targetCoords,
        routeMode,
    );

    if (!result) return null;

    const totalNodes = result.nodeSequence.length;
    const lastRoad =
        totalNodes >= 2
            ? getRoadBetweenNodes(
                  adjacency,
                  result.nodeSequence[totalNodes - 2]!,
                  result.nodeSequence[totalNodes - 1]!,
              )
            : undefined;

    return {
        startNodeId: fromNodeId,
        startHeading: fromHeading,
        startType: fromType,
        nodeSequence: result.nodeSequence,
        displayCoordinates: buildDisplayCoordinatesForNodes(
            adjacency,
            geometryF32,
            result.nodeSequence,
            result.path as [number, number][],
        ),
        endNodeId: result.endId,
        arrivalHeadingRad: lastRoad?.hIn,
        arrivalCompassDegrees: lastRoad
            ? radianToCompassDegrees(lastRoad.hIn)
            : 0,
    };
}

function projectPointToSegment(
    p: [number, number],
    v: [number, number],
    w: [number, number],
): [number, number] {
    const l2 = getSquaredDist(v, w);
    if (l2 === 0) return [v[0], v[1]];
    let t =
        ((p[0] - v[0]) * (w[0] - v[0]) + (p[1] - v[1]) * (w[1] - v[1])) / l2;
    t = Math.max(0, Math.min(1, t));
    return [v[0] + t * (w[0] - v[0]), v[1] + t * (w[1] - v[1])];
}

export function getClosestNodes(
    target: [number, number],
    limit = 5,
    radiusDeg = 0.02,
    nodeTree: RBush<NodeIndexItem>,
): number[] {
    const candidates = nodeTree.search({
        minX: target[0] - radiusDeg,
        minY: target[1] - radiusDeg,
        maxX: target[0] + radiusDeg,
        maxY: target[1] + radiusDeg,
    });

    if (candidates.length === 0) return [];

    return candidates
        .map((item) => ({
            id: item.id,
            dist: getSquaredDist(target, item.coord),
        }))
        .sort((a, b) => a.dist - b.dist)
        .slice(0, limit)
        .map((c) => c.id);
}

/**
 * Snaps the truck onto the most suitable road edge based on position and heading direction.
 *
 * @param truckCoords - Geographic [lng, lat] coordinates of the truck.
 * @param truckHeading - Compass heading (0 - 360) to match the road's one way direction.
 * @param searchLimit - Maximum number of nearby nodes to look for (default: 50).
 * @returns The matched road segment or yard configuration, or null if off-road.
 */
export function findBestStartConfiguration(
    adjacency: Map<number, RoadEdge[]>,
    nodeCoords: TypedNodeCoordsMap,
    nodeTree: RBush<NodeIndexItem>,
    yardTree: RBush<YardPolygonItem> | null = null,

    truckCoords: [number, number],
    truckHeading: number,
    searchLimit: number = 50,
) {
    if (adjacency.size === 0 || nodeCoords.size === 0) {
        console.error("CRITICAL: Graph data is empty!");
        return null;
    }

    const nearbyNodes = getClosestNodes(
        truckCoords,
        searchLimit,
        0.1,
        nodeTree,
    );
    if (nearbyNodes.length === 0) return null;

    const yardCandidates = getClosestNodes(truckCoords, 10, 0.3, nodeTree);

    let bestEdge = null;
    let minScore = Infinity;
    let bestEdgeRoadTier = 0;

    for (const fromNodeId of nearbyNodes) {
        const neighbors = adjacency.get(fromNodeId);
        const fromPos = nodeCoords.get(fromNodeId);
        if (!neighbors || !fromPos) continue;

        for (const edge of neighbors) {
            const toPos = nodeCoords.get(edge.to);
            if (!toPos) continue;

            let roadBearing = getBearing(fromPos, toPos);

            let diff = Math.abs(truckHeading - roadBearing);
            if (diff > 180) diff = 360 - diff;

            const isOpposite = diff > 90;
            const trueDiff = isOpposite ? 180 - diff : diff;
            if (trueDiff > 45) continue;

            const visualRoadBearing = isOpposite
                ? (roadBearing + 180) % 360
                : roadBearing;

            const projected = projectPointToSegment(
                truckCoords,
                fromPos,
                toPos,
            );
            const distSq = getSquaredDist(truckCoords, projected);
            const distKm = Math.sqrt(distSq) * 111;

            const headingPenalty = Math.pow(trueDiff / 90, 2) * 0.1;
            const directionPenalty = isOpposite ? 0.5 : 0;

            const score = distKm + headingPenalty + directionPenalty;

            if (score < minScore) {
                minScore = score;
                bestEdgeRoadTier = edge.roadTier;
                bestEdge = {
                    type: "road",
                    fromId: fromNodeId,
                    toId: edge.to,
                    projectedCoords: projected,
                    bearing: visualRoadBearing,
                };
            }
        }
    }

    const isYard = isCoordInYard(truckCoords, yardTree);

    if (
        bestEdge &&
        (!isYard || bestEdgeRoadTier === 1 || bestEdgeRoadTier === 3)
    )
        return bestEdge;

    let closestNodeId: number | null = null;
    let minNodeDist = Infinity;

    for (const nodeId of yardCandidates) {
        const nodePos = nodeCoords.get(nodeId);
        if (!nodePos) continue;

        const distSq = getSquaredDist(truckCoords, nodePos);
        if (distSq < minNodeDist) {
            minNodeDist = distSq;
            closestNodeId = nodeId;
        }
    }

    if (closestNodeId !== null) {
        const nodePos = nodeCoords.get(closestNodeId);
        if (!nodePos) return;

        return {
            type: "yard",
            fromId: closestNodeId,
            toId: closestNodeId,
            projectedCoords: nodePos,
        };
    }

    return null;
}

export function isCoordNearYard(
    coord: [number, number],
    yardTree: RBush<YardPolygonItem> | null,
    padDeg = 0.0003,
): boolean {
    if (!yardTree) return false;
    const hits = yardTree.search({
        minX: coord[0] - padDeg,
        minY: coord[1] - padDeg,
        maxX: coord[0] + padDeg,
        maxY: coord[1] + padDeg,
    });
    const padSq = padDeg * padDeg;
    return hits.some((item) => {
        if (isPointInRing(coord, item.ring)) return true;
        for (let i = 0; i < item.ring.length - 1; i++) {
            if (
                getSqDistToSegment(coord, item.ring[i]!, item.ring[i + 1]!) <=
                padSq
            ) {
                return true;
            }
        }
        return false;
    });
}

function isYardTurnaroundNode(
    nodeId: number,
    arrivedFromNodeId: number | undefined,
    adjacency: Map<number, RoadEdge[]>,
): boolean {
    const edges = adjacency.get(nodeId);
    if (!edges || edges.length === 0) return false;
    if (edges.some((e) => e.roadTier === 1 || e.roadTier === 3)) return false;

    if (edges.every((e) => e.roadTier === 0)) return true;

    const uniqueTargets = new Set(edges.map((e) => e.to));
    if (arrivedFromNodeId !== undefined) {
        return [...uniqueTargets].every((t) => t === arrivedFromNodeId);
    }
    return uniqueTargets.size <= 1;
}

/**
 * Executes a multi-stop route across all waypoints, stitching individual
 * segments
 *
 * @param payload - Multi-route parameters containing start position, waypoints, and game settings.
 * @param adjacency - Road network graph mapping node IDs to their outgoing edges.
 * @param nodeCoordsMapInstance - Fast lookup wrapper for node [lng, lat] coordinates along the path.
 * @param geometryF32 - Raw binary buffer holding curved road geometry points for visuals.
 * @returns Combined node sequence, complete visual path coordinates, snapped target coords,
 */
export function executeMultiRoute(
    payload: CalcMultiRoutePayload,
    adjacency: Map<number, RoadEdge[]>,
    nodeCoordsMapInstance: TypedNodeCoordsMap,
    geometryF32: Float32Array | null,
    yardTree: RBush<YardPolygonItem> | null = null,
): {
    combinedNodeSequence: number[];
    combinedPathCoords: [number, number][];
    snappedNodeIds: number[];
} | null {
    const {
        startId,
        waypointsCoords,
        waypointsNodeGroups,
        heading,
        startType,
        ownedDlcs,
        routeMode,
    } = payload;

    const finishedSegments: TripSegment[] = [];
    const waypointIndicesForSegments: number[] = [];

    let currentStartId = startId;
    let currentStartHeading = heading;
    let currentStartType = startType;

    for (let i = 0; i < waypointsNodeGroups.length; i++) {
        let currentSegment = calculateSingleTripSegment(
            adjacency,
            nodeCoordsMapInstance,
            geometryF32,
            currentStartId,
            currentStartHeading,
            currentStartType,
            waypointsNodeGroups[i]!,
            waypointsCoords[i]!,
            ownedDlcs,
            routeMode,
        );

        if (!currentSegment) return null;

        finishedSegments.push(currentSegment);
        waypointIndicesForSegments.push(i);

        const seq = currentSegment.nodeSequence;
        const arrivedFromNodeId =
            seq.length >= 2 ? seq[seq.length - 2] : undefined;

        const endPos = nodeCoordsMapInstance.get(currentSegment.endNodeId);
        const nearYard =
            isCoordNearYard(waypointsCoords[i]!, yardTree) ||
            (endPos ? isCoordNearYard(endPos, yardTree) : false);

        const currentStopInYard =
            nearYard &&
            isYardTurnaroundNode(
                currentSegment.endNodeId,
                arrivedFromNodeId,
                adjacency,
            );

        const endEdges = adjacency.get(currentSegment.endNodeId) || [];

        currentStartId = currentSegment.endNodeId;
        currentStartHeading = currentSegment.arrivalCompassDegrees;
        currentStartType = currentStopInYard ? "yard" : "road";
    }

    const combinedNodeSequence: number[] = [];
    const combinedPathCoords: [number, number][] = [];
    const snappedNodeIds: number[] = [];

    for (const segment of finishedSegments) {
        snappedNodeIds.push(segment.endNodeId);

        if (combinedNodeSequence.length > 0) {
            combinedNodeSequence.pop();
        }

        combinedNodeSequence.push(...segment.nodeSequence);
        combinedPathCoords.push(...segment.displayCoordinates);
    }

    return {
        combinedNodeSequence,
        combinedPathCoords,
        snappedNodeIds,
    };
}

export interface FinalizeRouteParams {
    rawCoordinates: [number, number][];
    nodeSequence: number[];
    snappedNodeIds?: number[];
    cityNodes: WorkerCityArea[] | null;
    selectedGame: "ets2" | "ats";
    sdkScale: number;
    avgSpeed: number;
    routeMode?: RouteMode;
    scaleConfig: MapScaleConfig;
    adjacency: Map<number, RoadEdge[]>;
    nodeCoordsMap: TypedNodeCoordsMap;
    requestId?: number;
}

export interface FinalPayload {
    nodeSequence: number[];
    displayPath: [number, number][];
    stats: Float32Array<ArrayBuffer>;
    nodeKms: Float32Array<ArrayBuffer>;
    sequenceManeuvers: Int8Array<ArrayBuffer>;
    sequenceExits: Int8Array<ArrayBuffer>;
    snappedNodeIds: number[];
    endId: number | undefined;
}

/**
 * Processes the raw route geometry (simplification, smoothing, distance/ETA caching,
 * turn maneuver extraction) and transfers the final binary result to the main thread.
 *
 * @param params - Route parameters containing raw coordinates, node sequence, scale settings,
 * and graph lookup references required for processing.
 */
export function finalizeAndSendRouteResult(params: FinalizeRouteParams) {
    const {
        rawCoordinates,
        nodeSequence,
        snappedNodeIds,
        cityNodes,
        selectedGame,
        sdkScale,
        avgSpeed,
        routeMode,
        scaleConfig,
        adjacency,
        nodeCoordsMap,
        requestId,
    } = params;

    const simplified = simplifyPath(rawCoordinates, 0.000001);
    const finalSmoothedPath = smoothPath(simplified, 2);

    const statsCache = buildRouteStatsCache(
        finalSmoothedPath,
        cityNodes,
        selectedGame,
        avgSpeed,
        scaleConfig,
        nodeSequence,
        adjacency,
        routeMode,
    );

    const nodeKms = new Float32Array(nodeSequence.length);
    for (let i = 0; i < nodeSequence.length; i++) {
        const nodePosition = nodeCoordsMap.get(nodeSequence[i]!);
        if (!nodePosition) continue;

        let minDistSq = Infinity;
        let bestIdx = 0;
        for (let j = 0; j < finalSmoothedPath.length; j++) {
            const point = finalSmoothedPath[j]!;
            const distSq =
                Math.pow(point[0] - nodePosition[0], 2) +
                Math.pow(point[1] - nodePosition[1], 2);

            if (distSq < minDistSq) {
                minDistSq = distSq;
                bestIdx = j;
            }
        }
        nodeKms[i] = statsCache[bestIdx * 3]!;
    }

    const sequenceManeuvers = new Int8Array(nodeSequence.length);
    const sequenceExits = new Int8Array(nodeSequence.length);

    for (let i = 0; i < nodeSequence.length - 1; i++) {
        const u = nodeSequence[i]!;
        const v = nodeSequence[i + 1]!;
        const road = adjacency.get(u)?.find((edge) => edge.to === v);

        let maneuverType = road ? road.maneuverType || 0 : 0;
        let exitNum = road ? road.exitNumber || 0 : 0;

        if (maneuverType === 3 && exitNum === -3) exitNum = 1;

        sequenceManeuvers[i] = maneuverType;
        sequenceExits[i] = exitNum;
    }

    self.postMessage(
        {
            type: "RESULT",
            requestId,
            payload: {
                nodeSequence,
                displayPath: finalSmoothedPath,
                stats: statsCache,
                nodeKms,
                sequenceManeuvers,
                sequenceExits,
                snappedNodeIds: snappedNodeIds || [],
                endId: nodeSequence[nodeSequence.length - 1],
            },
        },
        [
            statsCache.buffer,
            nodeKms.buffer,
            sequenceManeuvers.buffer,
            sequenceExits.buffer,
        ],
    );
}
