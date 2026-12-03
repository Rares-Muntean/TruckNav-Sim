<script lang="ts" setup>
import { ets2Expansions } from "~/data/ets2/ets2Expansions";
import { atsExpansions } from "~/data/ats/atsExpansions";
import { anim } from "~/assets/utils/animations/anim";

const { settings, activeSettings, updateProfile, resetSettings, updateGlobal } =
    useSettings();
const { locale, setLocale, t } = useTranslations();

const { isElectron } = usePlatform();

const {
    settings: desktopSettings,
    initDesktopSettings,
    updateDesktopSetting,
} = useDesktopSettings();

const isDlcPanelOpened = ref(false);
const isLanguagePanelOpened = ref(false);

const activeTab = inject<Ref<"drive" | "trip" | "settings">>("activeTab");

if (activeTab) {
    watch(activeTab, (newV) => {
        if (newV !== "settings") {
            isDlcPanelOpened.value = false;
            isLanguagePanelOpened.value = false;
        }
    });
}

const metricImperialOptions = computed(() => [
    { label: t("settings.metric"), value: "metric" },
    { label: t("settings.imperial"), value: "imperial" },
]);

const rpcEnabled = computed(() => desktopSettings.value.rpcEnabled);
const autoStartEnabled = computed(() => settings.value.autoStartNav);

const selectedExpansion = computed(() => {
    return settings.value.selectedGame === "ets2"
        ? ets2Expansions
        : atsExpansions;
});

const languageItems = computed(() => [
    {
        label: "English",
        value: "en" as LocaleCode,
        icon: "flag:us-4x3",
    },
    {
        label: "German",
        value: "de" as LocaleCode,
        icon: "flag:de-4x3",
    },
    {
        label: "Dutch",
        value: "nl" as LocaleCode,
        icon: "flag:nl-4x3",
    },
    {
        label: "Czech",
        value: "cs" as LocaleCode,
        icon: "flag:cz-4x3",
    },
    {
        label: "Slovak",
        value: "sk" as LocaleCode,
        icon: "flag:sk-4x3",
    },
    {
        label: "Romanian",
        value: "ro" as LocaleCode,
        icon: "flag:ro-4x3",
    },
    {
        label: "Korean",
        value: "ko" as LocaleCode,
        icon: "flag:kr-4x3",
    },
    {
        label: "French",
        value: "fr" as LocaleCode,
        icon: "flag:fr-4x3",
    },
    {
        label: "Russian",
        value: "ru" as LocaleCode,
        icon: "flag:ru-4x3",
    },
    {
        label: "Chinese",
        value: "zh" as LocaleCode,
        icon: "flag:cn-4x3",
    },
]);

const fpsOptions = computed(() => [
    { label: "30", value: 30 },
    { label: "60", value: 60 },
    { label: "Native", value: 0 },
]);

const currentLanguageLabel = computed(() => {
    const foundLanguage = languageItems.value.find((item) => {
        return item.value === locale.value;
    });

    return foundLanguage ? foundLanguage.label : t("languages.english");
});

function cycleUnits() {
    const options = metricImperialOptions.value;
    const currentIndex = options.findIndex(
        (o) => o.value === activeSettings.value.units,
    );

    const nextOption = options[(currentIndex + 1) % options.length]!;
    updateProfile("units", nextOption.value as UnitSystem);
}

function toggleDlcPanel() {
    isDlcPanelOpened.value = !isDlcPanelOpened.value;
}

function toggleLanguagePanel() {
    isLanguagePanelOpened.value = !isLanguagePanelOpened.value;
}

function toggleAutoStartNav() {
    updateGlobal("autoStartNav", !settings.value.autoStartNav);
}

function handlePanelEnter(el: Element, done: () => void, query: string) {
    anim.panelEnter(el, done);

    const list = el.querySelector(`.${query}`) as HTMLElement;
    if (list) {
        anim.staggerListX(list, 0.04);
    }
}

onMounted(async () => {
    if ((window as any).electronAPI) {
        await initDesktopSettings();
    }
});
</script>

<template>
    <div>
        <div class="menu-list">
            <div class="category-wrapper">
                <p class="category-title small">
                    {{ t("settings.regionalGame") }}
                </p>

                <div class="items-wrapper-stacked">
                    <div
                        v-if="activeSettings.activeMod === 'none'"
                        v-press
                        class="option setting stacked"
                        @click.prevent="toggleDlcPanel"
                    >
                        <div class="option-title">
                            <div class="icon-wrapper">
                                <Icon name="lucide:map-plus" class="icon" />
                            </div>

                            <p>{{ t("settings.ownedDlcs") }}</p>
                        </div>

                        <div class="option-action">
                            <div class="owned-dlcs">
                                <span class="setting-button-text">
                                    {{ activeSettings.ownedDlcs.length }} /
                                    {{ Object.keys(selectedExpansion).length }}
                                </span>
                            </div>

                            <Icon
                                name="lucide:chevron-right"
                                class="chevron translate-y"
                            />
                        </div>
                    </div>

                    <div class="small-separator"></div>

                    <div class="option setting stacked" @click="cycleUnits">
                        <div class="option-title">
                            <div class="icon-wrapper">
                                <Icon name="lucide:ruler" class="icon" />
                            </div>

                            <p>{{ t("settings.units") }}</p>
                        </div>

                        <SegmentedControl
                            :options="metricImperialOptions"
                            :model-value="activeSettings.units"
                            @update:model-value="
                                updateProfile('units', $event as UnitSystem)
                            "
                            size="normal"
                        />
                    </div>

                    <div class="small-separator"></div>

                    <div
                        v-press
                        @click.self="toggleLanguagePanel"
                        class="option setting stacked"
                    >
                        <div
                            @click.stop="toggleLanguagePanel"
                            class="option-title"
                        >
                            <div class="icon-wrapper">
                                <Icon name="lucide:languages" class="icon" />
                            </div>

                            <p>{{ t("settings.language") }}</p>
                        </div>

                        <div
                            @click.stop="toggleLanguagePanel"
                            class="option-action"
                        >
                            <div class="owned-dlcs">
                                <span class="setting-button-text">
                                    {{ currentLanguageLabel }}
                                </span>
                            </div>

                            <Icon
                                name="lucide:chevron-right"
                                class="chevron translate-y"
                            />
                        </div>
                    </div>
                </div>
            </div>

            <div class="category-wrapper">
                <p class="category-title small">{{ t("settings.system") }}</p>

                <div class="items-wrapper-stacked">
                    <div
                        class="option setting stacked"
                        @click="updateDesktopSetting('rpcEnabled', !rpcEnabled)"
                    >
                        <div class="option-title">
                            <div class="icon-wrapper">
                                <Icon name="ic:round-discord" class="icon" />
                            </div>

                            <p>{{ t("desktop.discordRpc") }}</p>
                        </div>

                        <Switch :is-active="rpcEnabled" />
                    </div>

                    <div class="small-separator"></div>

                    <div class="option setting stacked vertical">
                        <div class="option-title">
                            <div class="icon-wrapper">
                                <Icon
                                    name="lucide:route-arrow-right"
                                    class="icon"
                                />
                            </div>

                            <p>{{ t("settings.routeMode") }}</p>
                        </div>

                        <SegmentedControl
                            size="normal"
                            :options="fpsOptions"
                            :model-value="settings.fpsLimit"
                            @update:model-value="
                                updateGlobal('fpsLimit', $event as 0 | 30 | 60)
                            "
                        />
                    </div>

                    <div class="small-separator"></div>

                    <div
                        v-if="!isElectron"
                        class="option setting stacked"
                        @click="toggleAutoStartNav"
                    >
                        <div class="option-title">
                            <div class="icon-wrapper">
                                <Icon name="lucide:zap" class="icon" />
                            </div>

                            <div class="option-text-wrapper">
                                <span>{{ t("settings.autoStartNav") }}</span>

                                <p class="option-description">
                                    {{ t("settings.autoStartNavDescription") }}
                                </p>
                            </div>
                        </div>

                        <Switch :is-active="autoStartEnabled" />
                    </div>

                    <div class="small-separator"></div>

                    <div class="option setting stacked">
                        <div class="option-title">
                            <div class="icon-wrapper">
                                <Icon name="lucide:rotate-ccw" class="icon" />
                            </div>

                            <p>{{ t("settings.resetToDefaults") }}</p>
                        </div>

                        <button
                            v-press
                            @click.prevent="resetSettings"
                            class="nav-btn dark settings-btn"
                        >
                            {{ t("common.reset") }}
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <Transition
            mode="out-in"
            @enter="(el, done) => handlePanelEnter(el, done, 'languages')"
            @leave="anim.panelLeave"
        >
            <Teleport to=".ui-safe-container">
                <PopupPanel
                    v-if="isLanguagePanelOpened"
                    @close="toggleLanguagePanel"
                >
                    <template #category-title>{{
                        t("settings.language")
                    }}</template>
                    <template #category-description>{{
                        t("settings.languageDescription")
                    }}</template>

                    <div class="languages">
                        <div
                            v-for="language in languageItems"
                            class="language"
                            :class="{
                                active: language.label === currentLanguageLabel,
                            }"
                            @click="setLocale(language.value)"
                        >
                            <div class="flag">
                                <Icon
                                    :name="language.icon"
                                    class="flag-icon"
                                    :class="{
                                        active:
                                            language.label ===
                                            currentLanguageLabel,
                                    }"
                                    size="30"
                                />
                            </div>

                            <p>{{ language.label }}</p>
                        </div>
                    </div>
                </PopupPanel>
            </Teleport>
        </Transition>

        <Transition
            mode="out-in"
            @enter="
                (el, done) => handlePanelEnter(el, done, 'manage-dlcs-window')
            "
            @leave="anim.panelLeave"
        >
            <Teleport to=".ui-safe-container">
                <PopupPanel v-if="isDlcPanelOpened" @close="toggleDlcPanel">
                    <template #category-title>{{
                        t("settings.mapExpansions")
                    }}</template>
                    <template #category-description>{{
                        t("settings.mapExpansionsDescription")
                    }}</template>

                    <ManageDlcsWindow />
                </PopupPanel>
            </Teleport>
        </Transition>
    </div>
</template>
