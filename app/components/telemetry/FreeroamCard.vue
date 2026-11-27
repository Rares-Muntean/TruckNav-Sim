<script lang="ts" setup>
const { t } = useTranslations();
</script>

<template>
    <div class="card delivery-info">
        <div class="card-title-wrapper">
            <p class="card-title">{{ t("common.freeRoam") }}</p>
            <Icon name="lucide:route" class="card-icon" />
        </div>

        <MiddleEmptyState
            :icon-size="70"
            :title="t('documentation.openRoad')"
            :description="t('documentation.openRoadDescription')"
        />
    </div>
</template>

<style
    lang="scss"
    scoped
    src="~/assets/scss/scoped/telemetry/telemetryTripCards.scss"
></style>
