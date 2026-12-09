<script lang="ts" setup>
import {
    convertGeoToAts,
    convertGeoToEts2,
} from "~/assets/utils/map/converters";
import { getBearing } from "~/assets/utils/map/maths";
import { cleanText } from "~/assets/utils/telemetry/helpers";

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

const { truckCoords } = useEtsTelemetry();
const { getItemDistanceKm, searchItems } = useSearch();
const { kmToUserUnits, distanceUnit } = useUnitConversion();

const searchQuery = ref("");
const isResultsOpen = ref(false);
const results = shallowRef<SearchItem[]>([]);

const previewLocation = inject<(item: SearchItem) => void>("previewLocation");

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
        results.value = searchItems(query);
        isResultsOpen.value = results.value.length > 0;
    }, 180);
});

onUnmounted(() => {
    if (searchTimer) {
        clearTimeout(searchTimer);
        searchTimer = null;
    }
});

function handleSearchItemClick(item: SearchItem) {
    isResultsOpen.value = false;
    previewLocation?.(item);
}

function getApproximateDistString(item: SearchItem): string | null {
    const km = getItemDistanceKm(item, false);
    if (km === null) return null;

    return `${kmToUserUnits(Math.round(km))} ${distanceUnit.value}`;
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
                    @click="handleSearchItemClick(item)"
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
                                    getApproximateDistString(item)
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
