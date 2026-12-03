export default defineNuxtPlugin(() => {
    const { settings } = useSettings();

    const requestAF = window.requestAnimationFrame.bind(window);
    const cancel = window.cancelAnimationFrame.bind(window);

    let queue: Array<{ id: number; callBack: FrameRequestCallback }> = [];
    let nextId = 1;
    let loopId = 0;
    let last = 0;

    watch(
        () => settings.value.fpsLimit,
        () => {
            last = 0;
        },
    );

    const tick = (now: number) => {
        loopId = 0;
        const fpsLimit = Number(settings.value.fpsLimit ?? 0);
        const interval = fpsLimit > 0 ? 1000 / fpsLimit : 0;

        try {
            if (!interval || now - last >= interval - 1.5) {
                last =
                    !interval || !last || now - last > interval * 2
                        ? now
                        : last + interval;

                const batch = queue;
                queue = [];
                for (const item of batch) item.callBack(now);
            }
        } finally {
            if (queue.length && !loopId) loopId = requestAF(tick);
        }
    };

    window.requestAnimationFrame = (callBack) => {
        const id = nextId++;
        queue.push({ id, callBack });
        if (!loopId) loopId = requestAF(tick);
        return id;
    };

    window.cancelAnimationFrame = (id) => {
        queue = queue.filter((item) => item.id !== id);
        if (!queue.length && loopId) {
            cancel(loopId);
            loopId = 0;
        }
    };
});
