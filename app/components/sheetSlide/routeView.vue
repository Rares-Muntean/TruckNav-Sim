<script lang="ts" setup>
const { t } = useTranslations();
const { activeSettings, updateProfile } = useSettings();
const { kmToUserUnits, distanceUnit } = useUnitConversion();

const props = defineProps<{
    routeOptions: RouteOption[];
    isRouteActive: boolean;
}>();

function getEtaString(mode: RouteMode) {
    const fallbackOption = props.routeOptions.find((ro) => ro.mode === "best");
    const currentOption = props.routeOptions.find((ro) => ro.mode === mode);

    const hours = currentOption?.etaHours ?? fallbackOption?.etaHours;
    const minutes = currentOption?.etaMinutes ?? fallbackOption?.etaMinutes;

    return `${hours}h ${minutes}m`;
}

function getDistance(mode: RouteMode) {
    const fallbackOption = props.routeOptions.find((ro) => ro.mode === "best");
    const currentOption = props.routeOptions.find((ro) => ro.mode === mode);

    const distance = kmToUserUnits(currentOption?.km ?? fallbackOption?.km);

    return `${Math.round(distance)} ${distanceUnit.value}`;
}

const routeModeCards = computed(() => [
    {
        label: "Best",
        value: "best",
        description: "Fastest highway route",
        icon: "lucide:zap",

        eta: getEtaString("best"),
        distance: getDistance("best"),
    },
    {
        label: "Shortest",
        value: "shortest",
        description: "Least total distance",
        icon: "lucide:ruler",

        eta: getEtaString("shortest"),
        distance: getDistance("shortest"),
    },
    {
        label: "Scenic",
        value: "scenic",
        description: "Scenic backroads & small towns",
        icon: "lucide:mountain-snow",

        eta: getEtaString("scenic"),
        distance: getDistance("scenic"),
    },
]);

function changeRouteMode(mode: RouteMode) {
    updateProfile("routeMode", mode);
}
</script>

<template>
    <div class="category-wrapper content-routes">
        <p class="category-title small">
            {{ t("sheetSlide.routeModes") }}
        </p>

        <AnimTransitionGroup
            type="turnCard"
            v-if="isRouteActive"
            ref="stopsTimelineRef"
            class="routes-wrapper"
            @pointerdown.stop
        >
            <div
                v-for="route in routeModeCards"
                :key="route.value"
                class="route-card"
                :class="{ active: activeSettings.routeMode === route.value }"
                @click="changeRouteMode(route.value as RouteMode)"
            >
                <div class="icon-wrapper">
                    <Icon :name="route.icon" size="20" />
                </div>

                <div class="route-info">
                    <div class="text-values">
                        <p class="label">{{ route.label }}</p>
                        <p class="eta">{{ route.eta }}</p>
                    </div>

                    <div class="text-values">
                        <p class="description">{{ route.description }}</p>
                        <p class="distance">{{ route.distance }}</p>
                    </div>
                </div>
            </div>
        </AnimTransitionGroup>

        <MiddleEmptyState
            v-else
            :title="t('documentation.openRoad')"
            :description="t('documentation.openRoadDescription')"
        />
    </div>
</template>

<style
    lang="scss"
    scoped
    src="~/assets/scss/scoped/sheetSlide/routeView.scss"
></style>
