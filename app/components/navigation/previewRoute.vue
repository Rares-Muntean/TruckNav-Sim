<script lang="ts" setup>
import type { SearchItem } from "./searchBar.vue";

const { t } = useTranslations();

const props = defineProps<{
    item: SearchItem;
    routeActive: boolean;
    gameConnected: boolean;
    distance: string | null;
}>();

const emit = defineEmits<{
    (e: "click:closePreview"): void;
    (e: "click:zoomIn", isZoomedIn: boolean): void;
    (e: "click:routeTo", type: "addStop" | "extend"): void;
}>();

const isZoomedIn = ref(false);

watch(
    () => props.item,
    () => {
        isZoomedIn.value = false;
    },
);

const toggleZoom = () => {
    emit("click:zoomIn", isZoomedIn.value);
    isZoomedIn.value = !isZoomedIn.value;
};
</script>

<template>
    <div class="preview-route">
        <div class="top">
            <div class="name-dist">
                <span class="name"
                    >{{ item.name }}<span v-if="distance">, </span></span
                >

                <AnimTransition type="ticker">
                    <span v-if="distance" class="dist">{{ distance }}</span>
                </AnimTransition>
            </div>

            <button
                @click="emit('click:closePreview')"
                class="nav-btn dark icon-close"
            >
                <Icon name="lucide:x" />
            </button>
        </div>

        <div class="bottom">
            <button
                @click="toggleZoom()"
                class="nav-btn dark icon-close"
                v-press
            >
                <Icon v-if="!isZoomedIn" name="lucide:zoom-in" class="icon" />
                <Icon v-if="isZoomedIn" name="lucide:zoom-out" class="icon" />
            </button>

            <button
                v-if="!routeActive && gameConnected"
                @click="emit('click:routeTo', 'extend')"
                class="nav-btn"
            >
                Route
            </button>

            <template v-if="routeActive && gameConnected">
                <button
                    @click="emit('click:routeTo', 'addStop')"
                    class="nav-btn"
                    v-press
                >
                    <Icon name="lucide:map-pin-plus-inside" class="icon" />
                    <span>{{ t("map.addStop") }}</span>
                </button>

                <button
                    @click="emit('click:routeTo', 'extend')"
                    class="nav-btn"
                    v-press
                >
                    <Icon name="lucide:flag-triangle-right" class="icon" />
                    <span>Extend</span>
                </button>
            </template>
        </div>
    </div>
</template>

<style
    lang="scss"
    scoped
    src="~/assets/scss/scoped/navigation/previewRoute.scss"
></style>
