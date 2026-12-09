import type { GameType } from "~/types";

export type UnitSystem = "metric" | "imperial";
export type TextTheme = "light" | "dark";
export type RouteTimeMode = "game" | "real";
export type UiComponent = "speed" | "speedLimit" | "details-cards";
export type RouteMode = "best" | "shortest" | "scenic";
export type ActiveComponents = UiComponent[];
export type LocaleCode =
    | "en"
    | "de"
    | "nl"
    | "cs"
    | "sk"
    | "ko"
    | "ro"
    | "fr"
    | "ru"
    | "zh";

export interface SavedJob {
    key: string;
    initialMinutes: number;
    lastRoute: [number, number][] | null;
}

export interface GameProfile {
    themeColor: string;
    textColor: TextTheme;
    routeColor: string;
    backgroundColor: string;
    landColor: string;
    roadColor: string;
    arrowColor: string;
    discColor: string;
    discEnabled: boolean;
    rimColor: string;
    glowColor: string;
    glowEnabled: boolean;
    outerRimEnabled: boolean;
    units: UnitSystem;
    ownedDlcs: number[];
    lastJob: SavedJob;
    hasTurnNavigation: boolean;
    hasVoiceNavigation: boolean;
    drawTurnNavigation: boolean;
    fontFamily: string;
    activeMod: string | "none";
    routeMode: RouteMode;
}

export interface AppSettingsState {
    selectedGame: GameType;
    savedIP: string | null;
    profiles: {
        ets2: GameProfile;
        ats: GameProfile;
    };
    hudBtnSize: number;
    truckMarkerSize: number;
    compactTripFontSize: number;
    activeUiComponents: ActiveComponents;
    locale: LocaleCode;
    routeTimeMode: RouteTimeMode;
    uiScale: number;
    mapElFontScale: number;
    showBuildings: boolean;
    autoStartNav: boolean;
    fpsLimit: 0 | 30 | 60;
    installedMapHashes: Record<string, string>;
}

const DEFAULT_PROFILE: GameProfile = {
    themeColor: "#0ea674",
    textColor: "dark",
    routeColor: "#0ea674",
    roadColor: "#515151",
    backgroundColor: "#1A1A1A",
    landColor: "#232323",
    arrowColor: "#0ea674",
    discColor: "#1f1f1f",
    discEnabled: true,
    rimColor: "#ffffff",
    glowColor: "#0ea674",
    glowEnabled: false,
    outerRimEnabled: true,
    units: "metric",
    ownedDlcs: Array.from({ length: 11 }, (_, i) => i + 1),
    lastJob: { initialMinutes: 0, key: "", lastRoute: [] },
    hasTurnNavigation: true,
    hasVoiceNavigation: false,
    drawTurnNavigation: false,
    fontFamily: "Jakarta",
    activeMod: "none",
    routeMode: "best",
};

const DEFAULT_SETTINGS: AppSettingsState = {
    selectedGame: null,
    savedIP: null,
    profiles: {
        ets2: {
            ...DEFAULT_PROFILE,
            units: "metric",
        },
        ats: {
            ...DEFAULT_PROFILE,
            ownedDlcs: Array.from({ length: 18 }, (_, i) => i + 1),
            units: "imperial",
        },
    },
    hudBtnSize: 31,
    truckMarkerSize: 40,
    compactTripFontSize: 2,
    activeUiComponents: ["speedLimit", "speed", "details-cards"],
    locale: "en",
    routeTimeMode: "game",
    uiScale: 100,
    autoStartNav: false,
    mapElFontScale: 0,
    showBuildings: true,
    fpsLimit: 60,
    installedMapHashes: {},
};

const STORAGE_KEY = "truck-nav-settings";

export const useSettings = () => {
    const settings = useState<AppSettingsState>("app-settings", () => ({
        ...DEFAULT_SETTINGS,
    }));

    const activeSettings = computed(() => {
        const game = settings.value.selectedGame || "ets2";
        return settings.value.profiles[game];
    });

    const applySideEffects = () => {
        const scaleMultiplier = (settings.value.uiScale || 100) / 100;
        document.documentElement.style.setProperty(
            "--ui-scale",
            scaleMultiplier.toString(),
        );

        document.documentElement.style.setProperty(
            "--theme-color",
            activeSettings.value.themeColor,
        );

        document.documentElement.style.setProperty(
            "--route-color",
            activeSettings.value.routeColor,
        );

        document.documentElement.style.setProperty(
            "--button-font-weight",
            activeSettings.value.textColor === "dark" ? "700" : "500",
        );

        const isLight = activeSettings.value.textColor === "light";
        document.documentElement.style.setProperty(
            "--main-text-color",
            isLight ? "#f2f2f2" : "#2d2d2d",
        );

        document.documentElement.style.setProperty(
            "--app-font",
            activeSettings.value.fontFamily,
        );

        document.documentElement.style.setProperty(
            "--hud-btn-size",
            `${settings.value.hudBtnSize}px`,
        );

        document.documentElement.style.setProperty(
            "--compact-trip-size",
            `${settings.value.compactTripFontSize}rem`,
        );

        document.documentElement.style.setProperty(
            "--marker-rim-color",
            activeSettings.value.rimColor,
        );

        document.documentElement.style.setProperty(
            "--marker-rim-opacity",
            activeSettings.value.outerRimEnabled ? "1" : "0",
        );

        document.documentElement.style.setProperty(
            "--marker-glow-color",
            activeSettings.value.glowColor,
        );

        document.documentElement.style.setProperty(
            "--marker-glow-opacity",
            activeSettings.value.glowEnabled ? "15px" : "0",
        );

        document.documentElement.style.setProperty(
            "--marker-disc-shadow",
            activeSettings.value.discEnabled
                ? "0px 1px 8px rgba(0, 0, 0, 0.15)"
                : "0 0 transparent",
        );
    };

    const saveSettings = () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings.value));
        applySideEffects();
    };

    const updateGlobal = <K extends keyof Omit<AppSettingsState, "profiles">>(
        key: K,
        value: AppSettingsState[K],
    ) => {
        settings.value[key] = value;
        saveSettings();
    };

    const updateProfile = <K extends keyof GameProfile>(
        key: K,
        value: GameProfile[K],
    ) => {
        const game = settings.value.selectedGame || "ets2";
        settings.value.profiles[game][key] = value;
        saveSettings();
    };

    const initSettings = () => {
        const savedString = localStorage.getItem(STORAGE_KEY);

        if (savedString) {
            try {
                const parsed = JSON.parse(savedString);
                settings.value = { ...DEFAULT_SETTINGS, ...parsed };

                settings.value.profiles = {
                    ets2: {
                        ...DEFAULT_SETTINGS.profiles.ets2,
                        ...(parsed.profiles?.ets2 || {}),
                        fontFamily:
                            parsed.profiles?.ets2?.fontFamily ||
                            DEFAULT_SETTINGS.profiles.ets2.fontFamily,
                    },
                    ats: {
                        ...DEFAULT_SETTINGS.profiles.ats,
                        ...(parsed.profiles?.ats || {}),
                        fontFamily:
                            parsed.profiles?.ats?.fontFamily ||
                            DEFAULT_SETTINGS.profiles.ats.fontFamily,
                    },
                };
            } catch (e) {
                console.error("Corrupt settings found, resetting to defaults.");
                settings.value = { ...DEFAULT_SETTINGS };
            }
        } else {
            settings.value = { ...DEFAULT_SETTINGS };
        }

        applySideEffects();
    };

    const resetGlobalSetting = <
        K extends keyof Omit<AppSettingsState, "profiles">,
    >(
        key: K,
    ) => {
        settings.value[key] = DEFAULT_SETTINGS[key];
        saveSettings();
    };

    const resetProfileSetting = <K extends keyof GameProfile>(key: K) => {
        const game = settings.value.selectedGame || "ets2";
        const defaultValue = DEFAULT_SETTINGS.profiles[game][key];

        settings.value.profiles[game][key] = defaultValue;
        saveSettings();
    };

    const resetSettings = () => {
        const game = settings.value.selectedGame || "ets2";

        const currentJob = settings.value.profiles[game].lastJob;

        const freshProfile = JSON.parse(
            JSON.stringify(DEFAULT_SETTINGS.profiles[game]),
        );
        freshProfile.lastJob = currentJob;

        settings.value.hudBtnSize = DEFAULT_SETTINGS.hudBtnSize;
        settings.value.mapElFontScale = DEFAULT_SETTINGS.mapElFontScale;
        settings.value.showBuildings = DEFAULT_SETTINGS.showBuildings;
        settings.value.truckMarkerSize = DEFAULT_SETTINGS.truckMarkerSize;
        settings.value.compactTripFontSize =
            DEFAULT_SETTINGS.compactTripFontSize;
        settings.value.routeTimeMode = DEFAULT_SETTINGS.routeTimeMode;
        settings.value.uiScale = DEFAULT_SETTINGS.uiScale;
        settings.value.autoStartNav = DEFAULT_SETTINGS.autoStartNav;
        settings.value.fpsLimit = DEFAULT_SETTINGS.fpsLimit;

        settings.value.activeUiComponents = [
            ...DEFAULT_SETTINGS.activeUiComponents,
        ];

        settings.value.profiles[game] = freshProfile;

        saveSettings();
    };

    return {
        settings,
        activeSettings,
        DEFAULT_SETTINGS,
        updateGlobal,
        updateProfile,
        resetGlobalSetting,
        resetProfileSetting,
        initSettings,
        resetSettings,
    };
};
