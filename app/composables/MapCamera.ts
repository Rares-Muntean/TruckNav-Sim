import { ref, onUnmounted } from "vue";
import type { Ref } from "vue";
import { Padding, type Map } from "maplibre-gl";

export const useMapCamera = (map: Ref<Map | null>) => {
    const isCameraLocked = ref(false);
    const isNavigating = ref(false);

    const isHeadingActive = ref(false);
    const isNorthActive = ref(false);

    let targetCoords: [number, number] | null = null;
    let targetHeading: number = 0;

    let lastFrameTime = 0;

    let currentTruckCoords: [number, number] | null = null;
    let currentTruckHeading: number = 0;

    let animationFrameId: number | null = null;
    let easeTimeout: ReturnType<typeof setTimeout> | null = null;

    let easingUntil = 0;
    let autoLockTimer: ReturnType<typeof setTimeout> | null = null;

    let markerEl: HTMLDivElement | null = null;

    let wasMoving = false;

    const initMarker = (imgSrc: string, size: number) => {
        if (!map.value) return;
        if (!markerEl) {
            markerEl = document.createElement("div");
            markerEl.style.position = "absolute";
            markerEl.className = "truck-nav-marker";
            markerEl.style.top = "0";
            markerEl.style.left = "0";
            markerEl.style.borderRadius = "50%";

            markerEl.style.width = `${size}px`;
            markerEl.style.height = `${size}px`;

            markerEl.style.backgroundImage = `url("${imgSrc}")`;
            markerEl.style.backgroundSize = "contain";
            markerEl.style.backgroundRepeat = "no-repeat";
            markerEl.style.backgroundPosition = "center";
            markerEl.style.pointerEvents = "none";
            markerEl.style.zIndex = "10";
            markerEl.style.willChange = "transform";

            markerEl.style.display = "none";

            map.value.getContainer().appendChild(markerEl);
        }
    };

    const updateMarkerSize = (size: number) => {
        if (markerEl) {
            markerEl.style.width = `${size}px`;
            markerEl.style.height = `${size}px`;
        }
    };

    const updateMarkerImage = (imgSrc: string) => {
        if (markerEl) {
            markerEl.style.backgroundImage = `url("${imgSrc}")`;
        }
    };

    let cachedPadding = { top: 0, bottom: 0, left: 0, right: 0 };
    const updateCachedPadding = () => {
        if (!map.value) return;
        const container = map.value.getContainer();
        const height = container.clientHeight;
        const width = container.clientWidth;
        const isLandscape = width > height;
        const topRatio = isLandscape ? 0.3 : 0.4;

        cachedPadding = {
            top: Math.round(height * topRatio),
            bottom: 0,
            left: 0,
            right: 0,
        };
    };

    const getPadding = () => {
        if (!isNavigating.value) {
            return { top: 0, bottom: 0, left: 0, right: 0 };
        }
        return cachedPadding;
    };

    const updateMarkerTransform = () => {
        if (!markerEl || !currentTruckCoords || !map.value) return;

        const isTargetAtOrigin =
            targetCoords && targetCoords[0] === 0 && targetCoords[1] === 0;

        if (isTargetAtOrigin) {
            if (markerEl.style.display !== "none")
                markerEl.style.display = "none";
            return;
        }

        if (markerEl.style.display !== "block") {
            markerEl.style.display = "block";
        }

        const pos = map.value.project(currentTruckCoords);
        const pitch = map.value.getPitch();
        const bearing = map.value.getBearing();

        const screenRot = currentTruckHeading - bearing;
        const effectivePitch = pitch * 0.83;

        markerEl.style.transform = `translate(-50%, -50%) translate(${pos.x}px, ${pos.y}px) rotateX(${effectivePitch}deg) rotateZ(${screenRot}deg)`;
    };

    let lastJumpLng = NaN;
    let lastJumpLat = NaN;
    let lastJumpBearing = NaN;
    let lastJumpNavigating = false;

    const renderLoop = () => {
        const now = performance.now();
        const dt = lastFrameTime ? (now - lastFrameTime) / 1000 : 0.016;
        lastFrameTime = now;

        if (map.value && targetCoords && currentTruckCoords) {
            const dLng = targetCoords[0] - currentTruckCoords[0];
            const dLat = targetCoords[1] - currentTruckCoords[1];
            const dHeading = targetHeading - currentTruckHeading;
            const moved = dLng !== 0 || dLat !== 0 || dHeading !== 0;

            const isClose =
                Math.abs(dLng) < 1e-7 &&
                Math.abs(dLat) < 1e-7 &&
                Math.abs(dHeading) < 0.05;

            if (dt > 0.25 || isClose) {
                currentTruckCoords[0] = targetCoords[0];
                currentTruckCoords[1] = targetCoords[1];
                currentTruckHeading = targetHeading;
            } else {
                const progress = 1 - Math.exp(-15 * Math.max(dt, 0.001));
                currentTruckCoords[0] += dLng * progress;
                currentTruckCoords[1] += dLat * progress;
                currentTruckHeading += dHeading * progress;
            }

            const isTargetAtOrigin =
                targetCoords[0] === 0 && targetCoords[1] === 0;
            const isCurrentlyEasing = now < easingUntil;

            if (
                isCameraLocked.value &&
                !isCurrentlyEasing &&
                !isTargetAtOrigin
            ) {
                const nextBearing = isHeadingActive.value
                    ? currentTruckHeading
                    : 0;
                const changed =
                    currentTruckCoords[0] !== lastJumpLng ||
                    currentTruckCoords[1] !== lastJumpLat ||
                    nextBearing !== lastJumpBearing ||
                    isNavigating.value !== lastJumpNavigating;

                if (changed) {
                    lastJumpLng = currentTruckCoords[0];
                    lastJumpLat = currentTruckCoords[1];
                    lastJumpBearing = nextBearing;
                    lastJumpNavigating = isNavigating.value;

                    map.value.jumpTo({
                        center: [currentTruckCoords[0], currentTruckCoords[1]],
                        bearing: nextBearing,
                        padding: getPadding(),
                    });
                }
            }

            if (moved && (!isCameraLocked.value || isTargetAtOrigin)) {
                updateMarkerTransform();
            }
        }

        animationFrameId = requestAnimationFrame(renderLoop);
    };

    const startRenderLoop = () => {
        lastFrameTime = 0;

        if (!animationFrameId) {
            animationFrameId = requestAnimationFrame(renderLoop);
        }
    };

    const stopRenderLoop = () => {
        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
        }
    };

    const resetTruck = () => {
        targetCoords = null;
        lastFrameTime = 0;
        currentTruckCoords = null;
        wasMoving = false;
        lastJumpLng = NaN;
        if (markerEl) {
            markerEl.style.display = "none";
        }
    };

    const initCameraListeners = () => {
        if (!map.value) return;
        startRenderLoop();
        updateCachedPadding();

        map.value.on("resize", updateCachedPadding);

        map.value.on("render", updateMarkerTransform);

        const onUserInteractionStart = (e: any) => {
            if (!e.originalEvent) return;

            isCameraLocked.value = false;
            lastJumpLng = NaN;
            easingUntil = 0;

            if (autoLockTimer) {
                clearTimeout(autoLockTimer);
                autoLockTimer = null;
            }
        };

        const onUserInteractionEnd = () => {
            if (autoLockTimer) clearTimeout(autoLockTimer);

            if (isHeadingActive.value || isNorthActive.value) {
                autoLockTimer = setTimeout(() => {
                    autoLockTimer = null;
                    resumeCameraLock();
                }, 2300);
            }
        };

        map.value.on("mousedown", onUserInteractionStart);
        map.value.on("touchstart", onUserInteractionStart);
        map.value.on("dragstart", onUserInteractionStart);
        map.value.on("wheel", (e) => {
            onUserInteractionStart(e);
            onUserInteractionEnd();
        });

        map.value.on("mouseup", onUserInteractionEnd);
        map.value.on("touchend", onUserInteractionEnd);
        map.value.on("dragend", onUserInteractionEnd);
    };

    const flyCameraTo = (options: any) => {
        if (!map.value) return;

        let duration = options.duration ?? 800;

        if (options.duration === undefined && options.center) {
            const currentCenter = map.value.getCenter();
            const dist = Math.hypot(
                options.center[0] - currentCenter.lng,
                options.center[1] - currentCenter.lat,
            );
            duration = Math.min(
                2200,
                Math.max(700, Math.round(700 + dist * 70)),
            );
        }

        easingUntil = performance.now() + duration;
        lastJumpLng = NaN;

        map.value.flyTo({
            curve: 0.8,
            ...options,
            duration,
            essential: true,
        });
    };

    const toggleNorthFollow = () => {
        if (!map.value) return;
        const centerPos = currentTruckCoords || targetCoords;

        if (autoLockTimer) clearTimeout(autoLockTimer);

        if (!isNorthActive.value) {
            isNorthActive.value = true;
            isHeadingActive.value = false;
            isCameraLocked.value = true;

            flyCameraTo({
                center: centerPos,
                bearing: 0,
                pitch: map.value.getPitch(),
                zoom: map.value.getZoom(),
                padding: getPadding(),
            });
        } else {
            isNorthActive.value = false;
            isCameraLocked.value = false;
        }
    };

    const toggleHeadingFollow = () => {
        if (!map.value) return;
        const centerPos = currentTruckCoords || targetCoords;

        if (autoLockTimer) clearTimeout(autoLockTimer);

        if (!isHeadingActive.value) {
            isHeadingActive.value = true;
            isNorthActive.value = false;
            isCameraLocked.value = true;

            flyCameraTo({
                center: centerPos,
                bearing: currentTruckHeading,
                pitch: map.value.getPitch(),
                zoom: map.value.getZoom(),
                duration: 700,
                padding: getPadding(),
            });
        } else {
            isHeadingActive.value = false;
            isCameraLocked.value = false;
        }
    };

    const restoreCameraMode = (
        mode: "north" | "heading",
        pitch?: number,
        zoom?: number,
    ) => {
        if (!map.value) return;
        const centerPos = currentTruckCoords || targetCoords;
        if (!centerPos) return;

        if (autoLockTimer) clearTimeout(autoLockTimer);

        isNorthActive.value = mode === "north";
        isHeadingActive.value = mode === "heading";
        isCameraLocked.value = true;

        flyCameraTo({
            center: centerPos,
            bearing: mode === "heading" ? currentTruckHeading : 0,
            pitch: pitch ?? map.value.getPitch(),
            zoom: zoom ?? map.value.getZoom(),
            duration: 2200,
            padding: getPadding(),
        });
    };

    const resumeCameraLock = (isFollowButtonEnabled?: boolean) => {
        if (!map.value || !currentTruckCoords) return;
        const centerPos = currentTruckCoords || targetCoords;
        if (!centerPos) return;

        if (!isHeadingActive.value && !isNorthActive.value) {
            isHeadingActive.value = true;
        }

        const currentPitch = map.value.getPitch();
        const currentZoom = map.value.getZoom();
        isCameraLocked.value = true;

        if (isHeadingActive.value) {
            flyCameraTo({
                center: centerPos,
                bearing: currentTruckHeading,
                pitch: currentPitch,
                zoom: currentZoom,
                duration: 700,
                padding: getPadding(),
            });
        } else if (isNorthActive.value) {
            flyCameraTo({
                center: centerPos,
                bearing: 0,
                pitch: currentPitch,
                zoom: currentZoom,
                duration: 700,
                padding: getPadding(),
            });
        }
    };

    const easeToPoint = (coords: [number, number], zoom?: number) => {
        if (!map.value) return;

        if (autoLockTimer) {
            clearTimeout(autoLockTimer);
            autoLockTimer = null;
        }

        isCameraLocked.value = false;
        isHeadingActive.value = false;
        isNorthActive.value = false;
        lastJumpLng = NaN;

        flyCameraTo({
            center: coords,
            bearing: 0,
            pitch: 0,
            zoom: zoom ?? 9,
            padding: { top: 0, bottom: 0, left: 0, right: 0 },
        });
    };

    const focusTruckInitial = (coords: [number, number], heading: number) => {
        if (!map.value) return;

        if (!currentTruckCoords) {
            currentTruckCoords = [...coords] as [number, number];
            currentTruckHeading = heading;
            targetCoords = [...coords] as [number, number];
            targetHeading = heading;
        }

        isHeadingActive.value = true;
        isNorthActive.value = false;
        isCameraLocked.value = true;

        flyCameraTo({
            center: coords,
            bearing: heading,
            zoom: 9,
            pitch: 30,
            duration: 1200,
            padding: getPadding(),
        });
    };

    const followTruck = (
        coords: [number, number],
        heading: number,
        speed: number = 1,
    ) => {
        if (!map.value) return;

        if (!currentTruckCoords) {
            currentTruckCoords = [...coords] as [number, number];
            currentTruckHeading = heading;
        }

        let hDiff = (heading - currentTruckHeading) % 360;
        if (hDiff < -180) hDiff += 360;
        if (hDiff > 180) hDiff -= 360;

        if (speed > 0) {
            wasMoving = true;
        } else if (wasMoving) {
            wasMoving = false;
        } else if (targetCoords) {
            const dLng = Math.abs(coords[0] - targetCoords[0]);
            const dLat = Math.abs(coords[1] - targetCoords[1]);
            if (dLng < 2e-5 && dLat < 2e-5 && Math.abs(hDiff) < 0.25) {
                return;
            }
        }

        targetCoords = [...coords] as [number, number];
        targetHeading = currentTruckHeading + hDiff;
    };

    const lockCamera = () => {
        if (!map.value) return;
        isCameraLocked.value = true;
        lastJumpLng = NaN;
    };

    const startNavigationMode = (coords: [number, number], heading: number) => {
        if (!map.value) return;
        isNavigating.value = true;
        isCameraLocked.value = true;
        isHeadingActive.value = true;
        isNorthActive.value = false;

        targetCoords = [...coords] as [number, number];
        targetHeading = heading;

        flyCameraTo({
            center: coords,
            bearing: heading,
            zoom: 11,
            pitch: 50,
            padding: getPadding(),
        });
    };

    const stopNavigationMode = () => {
        if (!map.value || !currentTruckCoords) return;
        const centerPos = currentTruckCoords || targetCoords;
        if (!isNavigating.value) return;

        isNavigating.value = false;
        isNorthActive.value = true;
        isHeadingActive.value = false;
        isCameraLocked.value = true;

        flyCameraTo({
            center: centerPos,
            pitch: 0,
            bearing: 0,
            padding: { top: 0, bottom: 0, left: 0, right: 0 },
        });
    };

    onUnmounted(() => {
        stopRenderLoop();
        if (easeTimeout) clearTimeout(easeTimeout);
        if (autoLockTimer) clearTimeout(autoLockTimer);

        if (map.value) {
            map.value.off("resize", updateCachedPadding);
            map.value.off("render", updateMarkerTransform);
        }

        if (markerEl) {
            markerEl.remove();
            markerEl = null;
        }
    });

    return {
        isCameraLocked,
        isNavigating,
        isHeadingActive,
        isNorthActive,
        toggleHeadingFollow,
        toggleNorthFollow,
        initMarker,
        updateMarkerSize,
        updateMarkerImage,
        initCameraListeners,
        followTruck,
        stopNavigationMode,
        resumeCameraLock,
        lockCamera,
        startNavigationMode,
        resetTruck,
        focusTruckInitial,
        easeToPoint,
        restoreCameraMode,
    };
};
