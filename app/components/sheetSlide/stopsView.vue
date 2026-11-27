<script lang="ts" setup>
const props = defineProps<{
    stopsNames: LocationData[];
}>();

const { t } = useTranslations();
</script>

<template>
    <div class="category-wrapper content-timeline">
        <p class="category-title small">
            {{ t("common.stopsTimeline") }}
        </p>

        <AnimTransition type="view">
            <AnimTransitionGroup
                type="turnCard"
                v-if="stopsNames.length > 0"
                ref="stopsTimelineRef"
                class="stops-timeline"
                @pointerdown.stop
            >
                <div
                    v-for="(data, index) in stopsNames"
                    :key="data.city + '-' + data.country + '-' + index"
                    class="timeline-stop-item"
                >
                    <div class="location-data">
                        <div class="icon-city-wrapper">
                            <div class="icon-wrapper">
                                <AnimTransition type="ticker">
                                    <Icon
                                        v-if="index === 0"
                                        name="lucide:warehouse"
                                        class="icon"
                                    />
                                    <Icon
                                        v-else-if="
                                            index === stopsNames.length - 1
                                        "
                                        name="lucide:flag-triangle-right"
                                        class="icon"
                                    />
                                    <Icon
                                        v-else
                                        name="lucide:circle-small"
                                        class="icon"
                                    />
                                </AnimTransition>
                            </div>

                            <div class="city-country">
                                <span>{{ data.city }}</span>
                                <div class="data-pill">
                                    <span>{{ data.country }}</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div
                        v-if="index < stopsNames.length - 1"
                        class="separator-wrapper"
                    >
                        <div class="timeline-separator" />
                    </div>
                </div>
            </AnimTransitionGroup>

            <MiddleEmptyState
                v-else
                :title="t('documentation.openRoad')"
                :description="t('documentation.openRoadDescription')"
            />
        </AnimTransition>
    </div>
</template>

<style
    lang="scss"
    scoped
    src="~/assets/scss/scoped/sheetSlide/stopsView.scss"
></style>
