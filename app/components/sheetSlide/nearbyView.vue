<script lang="ts" setup>
const { t } = useTranslations();
const { findClosestByCategory } = useSearch();
const previewLocation = inject<(item: SearchItem) => void>("previewLocation");

const quickRouteCards = computed(() => [
    {
        label: "Gas Station",
        value: "gas",
        icon: "lucide:fuel",
        color: "#008037",
    },
    {
        label: "Parking Rest",
        value: "parking",
        icon: "lucide:square-parking",
        color: "#246db5",
    },
    {
        label: "Service Area",
        value: "service",
        icon: "lucide:wrench",
        color: "#8c1414",
    },
]);

function handleQuickRouteClick(category: string) {
    const item = findClosestByCategory(category);
    if (item) {
        previewLocation?.(item);
    }
}
</script>

<template>
    <div class="category-wrapper content-routes">
        <p class="category-title small">
            {{ t("sheetSlide.quickRoute") }}
        </p>

        <AnimTransitionGroup
            type="turnCard"
            ref="stopsTimelineRef"
            class="routes-wrapper"
            @pointerdown.stop
        >
            <div
                v-for="route in quickRouteCards"
                :key="route.value"
                class="route-card"
                v-press
                @click="handleQuickRouteClick(route.value)"
            >
                <div
                    class="icon-wrapper"
                    :style="{ backgroundColor: `${route.color}d2` }"
                >
                    <Icon :name="route.icon" size="20" />
                </div>

                <div class="route-info">
                    <p class="label">{{ route.label }}</p>
                </div>

                <div class="chevron">
                    <Icon name="lucide:chevron-right" size="18" />
                </div>
            </div>
        </AnimTransitionGroup>
    </div>
</template>

<style
    lang="scss"
    scoped
    src="~/assets/scss/scoped/sheetSlide/nearbyView.scss"
></style>
