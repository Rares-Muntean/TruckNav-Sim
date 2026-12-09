import {
    convertGeoToAts,
    convertGeoToEts2,
} from "~/assets/utils/map/converters";
import { getBearing } from "~/assets/utils/map/maths";
import { cleanText } from "~/assets/utils/telemetry/helpers";

export interface SearchItem {
    category: string;
    city?: string;
    name: string;
    token: string;
    country: string;
    lng: number;
    lat: number;
    sprite?: string;
    searchText: string;
}

export const useSearch = () => {
    const { searchData, mapScaleConfig } = useCityData();
    const { truckCoords, truckHeading } = useEtsTelemetry();
    const { settings } = useSettings();

    function getItemDistanceKm(
        item: SearchItem,
        withHeadingPenalty = false,
    ): number | null {
        const truckPos = truckCoords.value;
        if (!truckPos) return null;

        const isAts = settings.value.selectedGame === "ats";

        const [tx, tz] = isAts
            ? convertGeoToAts(truckPos[0], truckPos[1])
            : convertGeoToEts2(truckPos[0], truckPos[1]);

        const [dx, dz] = isAts
            ? convertGeoToAts(item.lng, item.lat)
            : convertGeoToEts2(item.lng, item.lat);

        let dist =
            (Math.hypot(dx - tx, dz - tz) * mapScaleConfig.value.ruralScale) /
            1000;

        if (
            withHeadingPenalty &&
            truckHeading.value !== null &&
            truckHeading.value !== undefined
        ) {
            const bearing = getBearing(truckPos, [item.lng, item.lat]);
            let diff = Math.abs(truckHeading.value - bearing);
            if (diff > 180) diff = 360 - diff;

            if (diff > 95) dist += 60;
        }

        return dist;
    }

    function findClosestByCategory(category: string): SearchItem | null {
        if (!truckCoords.value) return null;

        let bestItem: SearchItem | null = null;
        let bestDist = Infinity;

        for (const item of searchData.value) {
            if (item.category !== category) continue;

            const dist = getItemDistanceKm(item, true);
            if (dist !== null && dist < bestDist) {
                bestDist = dist;
                bestItem = item;
            }
        }

        return bestItem;
    }

    function getMatchRank(item: SearchItem, fullQuery: string): number {
        const name = cleanText(item.name).toLowerCase();
        const isCity = item.category === "city";

        if (name === fullQuery) return isCity ? 0 : 1;
        if (name.startsWith(fullQuery)) return isCity ? 2 : 3;
        if (name.includes(fullQuery)) return 4;
        return 5;
    }

    function searchItems(query: string, limit = 25): SearchItem[] {
        const terms = cleanText(query).toLowerCase().split(" ").filter(Boolean);
        if (terms.length === 0) return [];

        const fullQuery = terms.join(" ");
        const matches: { item: SearchItem; rank: number; dist: number }[] = [];

        for (const item of searchData.value) {
            if (!terms.every((t) => item.searchText.includes(t))) continue;

            const rank = getMatchRank(item, fullQuery);
            const dist = getItemDistanceKm(item, true) ?? 0;

            matches.push({ item, rank, dist });
        }

        matches.sort((a, b) => {
            if (a.rank !== b.rank) return a.rank - b.rank;
            return a.dist - b.dist;
        });

        return matches.slice(0, limit).map((m) => m.item);
    }

    return {
        getItemDistanceKm,
        findClosestByCategory,
        searchItems,
    };
};
