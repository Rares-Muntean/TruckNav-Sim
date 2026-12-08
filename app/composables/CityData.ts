import {
    convertAtsToGeo,
    convertEts2ToGeo,
} from "~/assets/utils/map/converters";
import { getActiveMapFolder } from "~/assets/utils/map/helpers";
import type { WorkerCityArea } from "~/assets/utils/routing/routeStats";
import { getMapFileUrl } from "~/assets/utils/shared/fileManager";
import countryList from "country-list";
import states from "us-state-converter";
import type { SearchItem } from "~/components/navigation/searchBar.vue";
import { cleanText } from "~/assets/utils/telemetry/helpers";

// --- Types ---
export interface ScsCityArea {
    uid: string;
    type: number;
    x: number;
    y: number;
    width: number;
    height: number;
    hidden: boolean;
}

export interface ScsCity {
    token: string;
    name: string;
    countryToken: string;
    population: number;
    x: number;
    y: number;
    areas: ScsCityArea[];
}

export interface MapScaleConfig {
    ruralScale: number;
    urbanScale: number;
    hasUkRule: boolean;
}

export interface LocationData {
    city: string;
    country: string;
    coords: [number, number];
}

interface RawSearchItem {
    ca: string;
    c?: string;
    n: string;
    t: string;
    co: string;
    x: number;
    y: number;
    s?: string;
}

interface GeoJsonProperties {
    name: string;
    poiName: string;
    poiType: string;
    countryToken?: string;
    scaleRank?: number;
    state?: string;
    [key: string]: any;
}

interface GeoJsonFeature {
    type: "Feature";
    geometry: {
        type: "Point";
        coordinates: [number, number];
    };
    properties: GeoJsonProperties;
}

interface GeoJsonCollection {
    type: "FeatureCollection";
    features: GeoJsonFeature[];
}

interface RealCompanyModFallback {
    [companyId: string]: {
        name: string;
        sort_name: string;
        trailer_look: string;
    };
}

interface YardGeojson {
    features: { geometry: { coordinates: [number, number][][] } }[];
}

const scsCitiesData = shallowRef<ScsCity[] | null>(null);
const villageData = shallowRef<GeoJsonCollection | null>(null);
const companiesData = shallowRef<GeoJsonCollection | null>(null);
const busStationsData = shallowRef<GeoJsonCollection | null>(null);
const realCompanyModData = shallowRef<RealCompanyModFallback | null>(null);
const yardsData = shallowRef<[number, number][][]>([]);
const searchData = shallowRef<SearchItem[]>([]);
const mapScaleConfig = shallowRef<MapScaleConfig>({
    ruralScale: 19,
    urbanScale: 3,
    hasUkRule: true,
});

const optimizedCityNodes = shallowRef<WorkerCityArea[]>([]);

const loadedMapSource = ref<string | null>(null);
const isLoaded = ref(false);

export function useCityData() {
    const { settings } = useSettings();
    const { activeJobType, destinationCity, destinationCompany, busStages } =
        useEtsTelemetry();

    async function fetchSafe<T>(url: string): Promise<T | null> {
        try {
            const res = await fetch(url);
            if (!res.ok) return null;
            const text = await res.text();

            return JSON.parse(text) as T;
        } catch {
            return null;
        }
    }

    async function loadLocationData() {
        const folder = getActiveMapFolder(settings.value);
        if (loadedMapSource.value === folder) return;

        isLoaded.value = false;
        scsCitiesData.value = null;
        villageData.value = null;
        companiesData.value = null;
        yardsData.value = [];
        searchData.value = [];
        busStationsData.value = null;
        realCompanyModData.value = null;

        optimizedCityNodes.value = [];

        try {
            const citiesUrl = await getMapFileUrl(
                folder,
                "map-data/cities.json",
            );
            const companiesUrl = await getMapFileUrl(
                folder,
                "map-data/companies.geojson",
            );
            const busStationsUrl = await getMapFileUrl(
                folder,
                "map-data/bus-stops.geojson",
            );
            const realCompanyModUrl = await getMapFileUrl(
                folder,
                "map-data/RealCompaniesModVanillaMapping.json",
            );
            const scaleUrl = await getMapFileUrl(folder, "map-data/scale.json");
            const villagesUrl = await getMapFileUrl(
                folder,
                "map-data/villages.geojson",
            );
            const yardsUrl = await getMapFileUrl(
                folder,
                "map-data/yards.geojson",
            );
            const searchUrl = await getMapFileUrl(
                folder,
                "map-data/search.json",
            );

            const [
                citiesData,
                companiesDataRes,
                busStationsDataRes,
                scaleData,
                yardsRes,
                searchRes,
            ] = await Promise.all([
                fetchSafe<ScsCity[]>(citiesUrl),
                fetchSafe<GeoJsonCollection>(companiesUrl),
                fetchSafe<GeoJsonCollection>(busStationsUrl),
                fetchSafe<MapScaleConfig>(scaleUrl),
                fetchSafe<YardGeojson>(yardsUrl),
                fetchSafe<RawSearchItem[]>(searchUrl),
            ]);

            if (citiesData) scsCitiesData.value = citiesData;
            if (companiesDataRes) companiesData.value = companiesDataRes;
            if (busStationsDataRes) busStationsData.value = busStationsDataRes;
            if (yardsRes) {
                yardsData.value = yardsRes.features
                    .map((f) => f.geometry?.coordinates?.[0])
                    .filter(
                        (ring): ring is [number, number][] =>
                            Array.isArray(ring) && ring.length >= 3,
                    );
            }
            if (searchRes) {
                searchData.value = searchRes.map((item) => {
                    const countryCode = formatCountryToken(item.co);

                    return {
                        category: item.ca,
                        city: item.c,
                        name: item.n,
                        token: item.t,
                        country: countryCode,
                        lng: item.x,
                        lat: item.y,
                        sprite: item.s,
                        searchText: cleanText(
                            `${item.n} ${item.c ?? ""} ${
                                item.t
                            } ${countryCode} ${item.co} ${item.ca.replace(
                                /_/g,
                                " ",
                            )}`,
                        ).toLowerCase(),
                    };
                });
            }

            if (scaleData) {
                mapScaleConfig.value = scaleData;
            } else {
                mapScaleConfig.value = {
                    ruralScale: settings.value.selectedGame === "ats" ? 20 : 19,
                    urbanScale: 3,
                    hasUkRule: settings.value.selectedGame === "ets2",
                };
            }

            const [realCompData, vData] = await Promise.all([
                fetchSafe<RealCompanyModFallback>(realCompanyModUrl),
                settings.value.selectedGame === "ets2"
                    ? fetchSafe<GeoJsonCollection>(villagesUrl)
                    : Promise.resolve(null),
            ]);

            if (realCompData) realCompanyModData.value = realCompData;
            if (vData) villageData.value = vData;

            optimizedCityNodes.value = getWorkerCityData() || [];
            isLoaded.value = true;
            loadedMapSource.value = folder;
        } catch (e) {
            console.error("Failed to load map data:", e);
            loadedMapSource.value = null;
        }
    }

    function findRouteWaypoints(): [number, number][] {
        if (
            activeJobType.value === "Car" ||
            activeJobType.value === "Freight"
        ) {
            return findJobWaypoints();
        } else if (activeJobType.value === "Bus") {
            return findBusJobWaypoints();
        }

        return [];
    }

    function findJobWaypoints(): [number, number][] {
        if (!isLoaded.value) return [];

        let cityCoords = getCityGeoCoordinates(destinationCity.value);
        if (!cityCoords) {
            console.warn(
                `City Token not found in data: ${destinationCompany.value}`,
            );
            return [];
        }

        if (!companiesData.value) return [];

        const safeCompanyName = destinationCompany.value.toLowerCase().trim();
        let vanillaId: string | undefined = undefined;

        if (realCompanyModData.value) {
            vanillaId = Object.keys(realCompanyModData.value).find((key) => {
                const entry = realCompanyModData.value![key];
                return (
                    entry?.sort_name &&
                    safeCompanyName.includes(
                        entry.sort_name.toLowerCase().trim(),
                    )
                );
            });
        }

        const companyCandidates = companiesData.value.features.filter((f) => {
            const p = f.properties;

            return (
                p.poiType === "company" &&
                p.sprite &&
                (p.sprite.toLowerCase().trim() === safeCompanyName ||
                    (vanillaId && p["sprite"].includes(vanillaId)))
            );
        });

        if (companyCandidates.length === 0) {
            console.warn(
                `Company not found in data ${destinationCompany.value}`,
            );

            return [[cityCoords[0], cityCoords[1]]];
        }

        let bestCandidate: GeoJsonFeature | null = null;
        let minDistance = Infinity;

        const [cityLng, cityLat] = cityCoords;

        for (const candidate of companyCandidates) {
            const [companyLng, companyLat] = candidate.geometry.coordinates;

            const differenceX = companyLng - cityLng;
            const differenceY = companyLat - cityLat;
            const distance =
                differenceX * differenceX + differenceY * differenceY;

            if (distance < minDistance) {
                minDistance = distance;
                bestCandidate = candidate;
            }
        }

        if (bestCandidate) {
            const [finalLng, finalLat] = bestCandidate.geometry.coordinates;

            return [[finalLng, finalLat]];
        }

        return [];
    }

    function findBusJobWaypoints(): [number, number][] {
        if (!isLoaded.value) return [];

        const stages = busStages.value ?? [];
        if (stages.length > 0) {
            return stages
                .map((s) => findBusStopCoorrds(s.destinationStopId))
                .filter((coords) => coords !== null);
        }

        return [];
    }

    function getCityNameFromToken(tokenId: string): string | null {
        if (!tokenId || !scsCitiesData.value) return null;

        const safeToken = tokenId.toLowerCase().trim();
        const city = scsCitiesData.value.find((c) => {
            return c.token.toLowerCase().trim() === safeToken;
        });

        return city?.name ?? null;
    }

    function findBusStopCoorrds(stopId: string): [number, number] | null {
        const cityStopName = getCityNameFromToken(stopId);

        const busStop = busStationsData.value?.features.find((f) => {
            const poiName = f.properties.poiName;
            return poiName === cityStopName;
        });
        if (!busStop) return null;

        const [lng, lat] = busStop.geometry.coordinates;
        return [lng, lat];
    }

    function getCityGeoCoordinates(tokenId: string): [number, number] | null {
        if (!scsCitiesData.value) return null;
        const searchToken = tokenId.toLowerCase().trim();

        const city = scsCitiesData.value.find(
            (c) => c.token.toLowerCase() === searchToken,
        );

        if (city) {
            if (settings.value.selectedGame === "ets2") {
                return convertEts2ToGeo(city.x, city.y);
            } else {
                return convertAtsToGeo(city.x, city.y);
            }
        }

        return null;
    }

    function getWorkerCityData(): WorkerCityArea[] {
        const areasOut: WorkerCityArea[] = [];
        if (!scsCitiesData.value) return areasOut;

        for (const city of scsCitiesData.value) {
            if (city.areas && city.areas.length > 0) {
                for (const area of city.areas) {
                    areasOut.push({
                        minX: area.x - area.width / 2,
                        maxX: area.x + area.width / 2,
                        minZ: area.y - area.height / 2,
                        maxZ: area.y + area.height / 2,
                    });
                }
            }
        }
        return areasOut;
    }

    function getLocationDataFromCoords(
        targetLng: number,
        targetLat: number,
    ): LocationData {
        if (!isLoaded.value)
            return { city: "Loading data...", country: "", coords: [0, 0] };

        let bestName = "";
        let bestCountry = "";
        let minDistance = Infinity;

        if (scsCitiesData.value) {
            for (const city of scsCitiesData.value) {
                const [lng, lat] =
                    settings.value.selectedGame === "ets2"
                        ? convertEts2ToGeo(city.x, city.y)
                        : convertAtsToGeo(city.x, city.y);

                const dx = lng - targetLng;
                const dy = lat - targetLat;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < minDistance) {
                    minDistance = dist;
                    bestName = city.name;
                    bestCountry = formatCountryToken(city.countryToken);
                }
            }
        }

        if (villageData.value && villageData.value.features) {
            for (const feature of villageData.value.features) {
                const [lng, lat] = feature.geometry.coordinates;

                const dx = lng - targetLng;
                const dy = lat - targetLat;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < minDistance) {
                    minDistance = dist;
                    bestName = feature.properties.name;

                    bestCountry = formatCountryToken(feature.properties.state);
                }
            }
        }

        if (bestName) {
            const locationData: LocationData = {
                city: bestName,
                country: bestCountry,
                coords: [targetLng, targetLat],
            };

            return locationData;
        }

        return { city: "Open Road", country: "", coords: [0, 0] };
    }

    const COUNTRY_OVERRIDES: Record<string, string> = {
        netherlands: "NL",
        russia: "RU",
        turkey: "TR",
        czech: "CZ",
        uk: "GB",
        bosnia: "BA",
        moldova: "MD",
        macedonia: "MK",
        kosovo: "XK",
    };

    function formatCountryToken(token?: string): string {
        if (!token) return "";
        const clean = token.replace(/_/g, " ").trim();
        if (clean.length === 2) return clean.toUpperCase();

        const override = COUNTRY_OVERRIDES[clean.toLowerCase()];
        if (override) return override;

        if (settings.value.selectedGame === "ats") {
            const state = states(clean) as any;
            if (state?.usps) return state.usps;
        }

        const countryCode = countryList.getCode(clean);
        if (countryCode) return countryCode;

        return clean.toUpperCase();
    }

    return {
        scsCitiesData,
        mapScaleConfig,
        yardsData,
        searchData,
        loadLocationData,
        getGameLocationName: getLocationDataFromCoords,
        getWorkerCityData,
        findDestinationCoords: findRouteWaypoints,
    };
}
