<script lang="ts" setup>
const { t } = useTranslations();
const { activeSettings, updateProfile } = useSettings();

defineProps<{
    isRouteActive: boolean;
}>();

const routeModeCards = computed(() => [
    {
        label: "Best",
        value: "best",
        description: "Fastest highway route",
        icon: "lucide:zap",

        eta: "6h 40m",
        distance: "248 mi",
    },
    {
        label: "Shortest",
        value: "shortest",
        description: "Least total distance",
        icon: "lucide:ruler",

        eta: "7h 20m",
        distance: "230 mi",
    },
    {
        label: "Scenic",
        value: "scenic",
        description: "Scenic backroads & small towns",
        icon: "lucide:mountain-snow",

        eta: "7h 55m",
        distance: "268 mi",
    },
]);

function changeRouteMode(mode: RouteMode) {
    updateProfile("routeMode", mode);
}
</script>

<template>
    <div class="category-wrapper content-routes">
        <p class="category-title small">
            {{ t("sheetSlide.routes") }}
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
