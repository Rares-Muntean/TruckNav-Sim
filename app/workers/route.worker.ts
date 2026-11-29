import RBush from "rbush";
import {
    executeMultiRoute,
    finalizeAndSendRouteResult,
    findBestStartConfiguration,
    getClosestNodes,
    isCoordNearYard,
} from "~/assets/utils/routing/routeExecution";
import type { WorkerCityArea } from "~/assets/utils/routing/routeStats";
import { TypedNodeCoordsMap } from "~/assets/utils/routing/TypedNodeCoordsMap";
import type { MapScaleConfig } from "~/composables/CityData";
import type {
    CalcMultiRoutePayload,
    NodeIndexItem,
    RoadEdge,
    YardPolygonItem,
} from "~/types";

let cityNodes: WorkerCityArea[] | null = null;
let geometryF32: Float32Array | null = null;
let workerScaleConfig: MapScaleConfig = {
    ruralScale: 19,
    urbanScale: 3,
    hasUkRule: true,
};

let adjacency: Map<number, RoadEdge[]> | null = null;
let nodeCoordsF64: Float64Array | null = null;
let nodeCoordsMapInstance: TypedNodeCoordsMap | null = null;
const nodeTree = new RBush<NodeIndexItem>();
const yardTree = new RBush<YardPolygonItem>();

self.onmessage = async (e: MessageEvent) => {
    const { type, requestId, payload } = e.data;

    if (type === "INIT_GRAPH") {
        try {
            const {
                nodesCoordsBuffer,
                graphBuffer,
                geometryBuffer,
                cities,
                scaleConfig,
            } = payload;

            geometryF32 = new Float32Array(geometryBuffer);
            const graphF32 = new Float32Array(graphBuffer);

            nodeCoordsF64 = new Float64Array(nodesCoordsBuffer);
            nodeCoordsMapInstance = new TypedNodeCoordsMap(nodeCoordsF64);

            adjacency = new Map();

            if (cities) cityNodes = cities;
            if (scaleConfig) workerScaleConfig = scaleConfig;

            const uniqueNodes = new Map<
                number,
                { id: number; lng: number; lat: number }
            >();

            const isV2 = graphF32[0] === -2; // Checks if it's V2 (The version with the road tier property)
            const startOffset = isV2 ? 4 : 0;
            const stride = isV2 ? graphF32[2]! : 12;

            for (let i = startOffset; i < graphF32.length; i += stride) {
                const u = graphF32[i]!;
                const v = graphF32[i + 1]!;
                const w = graphF32[i + 2]!;
                const hIn = graphF32[i + 3]!;
                const hOut = graphF32[i + 4]!;
                const isFerry = graphF32[i + 5] === 1;
                const requiredDlc = graphF32[i + 6];
                const vPrefabId = graphF32[i + 7];
                const startIndex = graphF32[i + 8]!;
                const pointCount = graphF32[i + 9]!;
                const maneuverType = graphF32[i + 10]!;
                const exitNumber = graphF32[i + 11]!;
                const roadTier = isV2 ? graphF32[i + 12] ?? 0 : 0;

                if (!adjacency.has(u)) adjacency.set(u, []);
                adjacency.get(u)!.push({
                    to: v,
                    weight: w,
                    hIn,
                    hOut,
                    isFerry,
                    requiredDlc,
                    vPrefabId,
                    startIndex,
                    pointCount,
                    maneuverType,
                    exitNumber,
                    roadTier,
                });

                if (!uniqueNodes.has(u)) {
                    const lng = geometryF32[startIndex]!;
                    const lat = geometryF32[startIndex + 1]!;
                    uniqueNodes.set(u, { id: u, lng, lat });
                }

                if (!uniqueNodes.has(v)) {
                    const lastIdx = startIndex + (pointCount - 1) * 2;
                    const lng = geometryF32[lastIdx]!;
                    const lat = geometryF32[lastIdx + 1]!;
                    uniqueNodes.set(v, { id: v, lng, lat });
                }
            }

            const items: NodeIndexItem[] = [];
            for (const node of uniqueNodes.values()) {
                items.push({
                    minX: node.lng,
                    minY: node.lat,
                    maxX: node.lng,
                    maxY: node.lat,
                    id: node.id,
                    coord: [node.lng, node.lat],
                });
            }

            const yardItems: YardPolygonItem[] = [];
            for (const ring of payload.yards) {
                if (ring.length < 3) continue;
                let minX = Infinity,
                    minY = Infinity,
                    maxX = -Infinity,
                    maxY = -Infinity;
                for (const [lng, lat] of ring) {
                    if (lng < minX) minX = lng;
                    if (lng > maxX) maxX = lng;
                    if (lat < minY) minY = lat;
                    if (lat > maxY) maxY = lat;
                }
                yardItems.push({ minX, minY, maxX, maxY, ring });
            }

            nodeTree.load(items);

            yardTree.clear();
            yardTree.load(yardItems);

            self.postMessage({ type: "READY" });
        } catch (err) {
            console.error("Error during INIT_GRAPH inside worker:", err);
        }
    }

    if (type === "CALC_MULTI_ROUTE") {
        try {
            if (!adjacency || !nodeCoordsMapInstance || !geometryF32) {
                self.postMessage({ type: "RESULT", requestId, payload: null });
                return;
            }

            const multiResult = executeMultiRoute(
                payload as CalcMultiRoutePayload,
                adjacency,
                nodeCoordsMapInstance,
                geometryF32,
                yardTree,
            );

            if (!multiResult) {
                self.postMessage({ type: "RESULT", requestId, payload: null });
                return;
            }

            const { selectedGame, sdkScale, avgSpeed, routeMode } =
                payload as CalcMultiRoutePayload;

            finalizeAndSendRouteResult({
                rawCoordinates: multiResult.combinedPathCoords,
                nodeSequence: multiResult.combinedNodeSequence,
                snappedNodeIds: multiResult.snappedNodeIds,
                cityNodes,
                selectedGame,
                sdkScale,
                avgSpeed,
                routeMode,
                scaleConfig: workerScaleConfig,
                adjacency,
                nodeCoordsMap: nodeCoordsMapInstance,
                requestId: requestId,
            });
        } catch (error) {
            console.error("Multi-routing worker error:", error);
            self.postMessage({ type: "RESULT", requestId, payload: null });
        }
    }

    if (type === "FIND_START_CONFIG") {
        if (!adjacency || !nodeCoordsMapInstance) {
            self.postMessage({
                type: "START_CONFIG_RESULT",
                requestId,
                payload: null,
            });
            return;
        }

        const { truckCoords, truckHeading, searchLimit } = payload;

        const startConfig = findBestStartConfiguration(
            adjacency,
            nodeCoordsMapInstance,
            nodeTree,
            yardTree,

            truckCoords,
            truckHeading,
            searchLimit,
        );

        if (!startConfig) {
            self.postMessage({
                type: "START_CONFIG_RESULT",
                requestId,
                payload: null,
            });
            return;
        }

        self.postMessage({
            type: "START_CONFIG_RESULT",
            requestId,
            payload: startConfig ?? null,
        });
    }

    if (type === "GET_CLOSEST_NODES") {
        const { target, searchLimit, radiusDeg } = payload;

        const nearYard = isCoordNearYard(target, yardTree);
        const candidates = getClosestNodes(
            target,
            nearYard ? Math.max(searchLimit, 15) : searchLimit,
            nearYard ? Math.max(radiusDeg, 0.004) : radiusDeg,
            nodeTree,
        );

        if (!candidates) {
            self.postMessage({
                type: "CLOSEST_NODES_RESULT",
                requestId,
                payload: null,
            });
            return;
        }

        self.postMessage({
            type: "CLOSEST_NODES_RESULT",
            requestId,
            payload: candidates ?? null,
        });
    }
};
