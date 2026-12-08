<script lang="ts" setup>
import {
    convertGeoToAts,
    convertGeoToEts2,
} from "~/assets/utils/map/converters";
import { getBearing } from "~/assets/utils/map/maths";
import { cleanText } from "~/assets/utils/telemetry/helpers";

const props = defineProps<{
    easeToPoint: (coord: [number, number]) => void;
}>();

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

const categoryIcons: Record<
    string,
    { icon: string; color: string; fontColor: string }
> = {
    city: { icon: "lucide:map-pin", color: "#94a3b8", fontColor: "#ededed" },
    gas: { icon: "lucide:fuel", color: "#008037", fontColor: "#ededed" },
    parking: {
        icon: "lucide:square-parking",
        color: "#246db5",
        fontColor: "#ededed",
    },
    service: { icon: "lucide:wrench", color: "#8c1414", fontColor: "#ededed" },
    bus_stop: { icon: "lucide:bus", color: "#2e3f8e", fontColor: "#ededed" },
    ferry: { icon: "lucide:ship", color: "#0a8aa0", fontColor: "#ededed" },
    train: {
        icon: "lucide:train-front",
        color: "#686868",
        fontColor: "#ededed",
    },
    dealer: { icon: "lucide:truck", color: "#7b278f", fontColor: "#ededed" },
    garage: {
        icon: "lucide:warehouse",
        color: "#7b3e10",
        fontColor: "#ededed",
    },
    recruitment_agency: {
        icon: "lucide:users",
        color: "#8f8b00",
        fontColor: "#ededed",
    },
    viewpoint: { icon: "lucide:video", color: "#7b278f", fontColor: "#ededed" },
    landmark: { icon: "lucide:camera", color: "#535353", fontColor: "#ffb200" },
    company: {
        icon: "lucide:building-2",
        color: "#64748b",
        fontColor: "#ededed",
    },
};

const { searchData } = useCityData();
const { truckCoords, truckHeading } = useEtsTelemetry();
const { settings } = useSettings();
const { mapScaleConfig } = useCityData();
const { kmToUserUnits, distanceUnit } = useUnitConversion();

const searchQuery = ref("");
const isResultsOpen = ref(false);
const results = shallowRef<SearchItem[]>([]);

let searchTimer: ReturnType<typeof setTimeout> | null = null;

watch(searchQuery, (newV) => {
    if (searchTimer) {
        clearTimeout(searchTimer);
        searchTimer = null;
    }

    const query = newV.trim();
    if (!query) {
        results.value = [];
        isResultsOpen.value = false;
        return;
    }

    searchTimer = setTimeout(() => {
        runSearch(query);
    }, 180);
});

onUnmounted(() => {
    if (searchTimer) {
        clearTimeout(searchTimer);
        searchTimer = null;
    }
});

function handleSearchItemClick(lng: number, lat: number) {
    isResultsOpen.value = false;
    props.easeToPoint([lng, lat]);
}

function getMatchRank(item: SearchItem, fullQuery: string): number {
    const name = cleanText(item.name).toLowerCase();
    const isCity = item.category === "city";

    if (name === fullQuery) return isCity ? 0 : 1;
    if (name.startsWith(fullQuery)) return isCity ? 2 : 3;
    if (name.includes(fullQuery)) return 4;
    return 5;
}

function getApproximateDistString(x: number, y: number): string | null {
    if (!truckCoords.value) return null;

    const truckPos = truckCoords.value;
    const isAts = settings.value.selectedGame === "ats";
    const [tx, tz] = isAts
        ? convertGeoToAts(truckPos[0], truckPos[1])
        : convertGeoToEts2(truckPos[0], truckPos[1]);

    const [dx, dz] = isAts ? convertGeoToAts(x, y) : convertGeoToEts2(x, y);
    const rawMeters = Math.hypot(dx - tx, dz - tz);
    const km = Math.round((rawMeters * mapScaleConfig.value.ruralScale) / 1000);

    return `${kmToUserUnits(km)} ${distanceUnit.value}`;
}

function runSearch(query: string) {
    const terms = cleanText(query).toLowerCase().split(" ");
    if (terms.length === 0) {
        results.value = [];
        return;
    }

    const fullQuery = terms.join(" ");
    const truckPos = truckCoords.value;
    const heading = truckHeading.value;
    const isAts = settings.value.selectedGame === "ats";
    const [tx, tz] = truckPos
        ? isAts
            ? convertGeoToAts(truckPos[0], truckPos[1])
            : convertGeoToEts2(truckPos[0], truckPos[1])
        : [0, 0];

    const matches: { item: SearchItem; rank: number; dist: number }[] = [];

    for (const item of searchData.value) {
        if (!terms.every((t) => item.searchText.includes(t))) continue;

        const rank = getMatchRank(item, fullQuery);
        let dist = 0;

        if (truckPos) {
            const [dx, dz] = isAts
                ? convertGeoToAts(item.lng, item.lat)
                : convertGeoToEts2(item.lng, item.lat);
            dist =
                (Math.hypot(dx - tx, dz - tz) *
                    mapScaleConfig.value.ruralScale) /
                1000;

            if (heading !== null && heading !== undefined) {
                const bearing = getBearing(truckPos, [item.lng, item.lat]);
                let diff = Math.abs(heading - bearing);
                if (diff > 180) diff = 360 - diff;

                if (diff > 95) dist += 60;
            }
        }

        matches.push({ item, rank, dist });
    }

    matches.sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.dist - b.dist;
    });

    results.value = matches.slice(0, 25).map((m) => m.item);
    isResultsOpen.value = results.value.length > 0;
}
</script>

<template>
    <div class="search-bar">
        <form class="form" action="" @submit.prevent>
            <label class="label" for="search">
                <Icon name="lucide:search" class="search-icon" />
            </label>

            <input
                v-model="searchQuery"
                id="search"
                name="search"
                enterkeyhint="search"
                autocomplete="off"
                type="text"
                class="input"
                placeholder="Search..."
                @focus="isResultsOpen = true"
                @click="isResultsOpen = true"
            />

            <AnimTransition type="fade">
                <button
                    v-if="searchQuery"
                    type="button"
                    class="clear-btn"
                    @click="searchQuery = ''"
                >
                    <Icon name="lucide:x" class="clear-icon" />
                </button>
            </AnimTransition>
        </form>

        <AnimTransition type="ticker">
            <div
                v-if="isResultsOpen && results.length > 0"
                class="search-results"
            >
                <div
                    v-for="(item, index) in results"
                    class="search-item"
                    @click="handleSearchItemClick(item.lng, item.lat)"
                >
                    <div class="search-content">
                        <div
                            class="icon-box"
                            :style="{
                                color: `${
                                    categoryIcons[item.category]?.fontColor
                                }`,
                                backgroundColor: `${
                                    categoryIcons[item.category]?.color
                                }f0`,
                            }"
                        >
                            <Icon
                                :name="categoryIcons[item.category]?.icon!"
                                class="result-icon"
                            />
                        </div>

                        <div class="location-info">
                            <div class="name-dist">
                                <span class="name">{{ item.name }}</span>
                                <span class="dist" v-if="truckCoords">{{
                                    getApproximateDistString(item.lng, item.lat)
                                }}</span>
                            </div>

                            <div class="city-country">
                                <span v-if="item.city" class="city"
                                    >{{ item.city }},</span
                                >
                                <span v-if="item.country" class="country">{{
                                    item.country
                                }}</span>
                            </div>
                        </div>
                    </div>

                    <div
                        v-if="index !== results.length - 1"
                        class="small-separator"
                    ></div>
                </div>
            </div>
        </AnimTransition>
    </div>
</template>

<style
    scoped
    lang="scss"
    src="~/assets/scss/scoped/navigation/searchBar.scss"
></style>
