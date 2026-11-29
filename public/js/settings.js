(() => {
    const pinSize = document.getElementById("pin-size");
    const pinSizeKey = "pinlite-next.pin-size";
    const sizes = ["default", "compact", "large"];

    try {
        const saved = localStorage.getItem(pinSizeKey);
        if (sizes.includes(saved)) pinSize.value = saved;
    } catch {}

    function applyPinSize() {
        document.documentElement.dataset.pinSize = pinSize.value;
        document.dispatchEvent(new Event("pin-size-change"));
    }

    applyPinSize();

    pinSize.addEventListener("change", () => {
        applyPinSize();

        try {
            localStorage.setItem(pinSizeKey, pinSize.value);
        } catch {}
    });

    document.getElementById("settings").addEventListener("click", () => {
        document.getElementById("settings-dialog").showModal();
    });

    const animateFeeds = document.getElementById("animate-feeds");
    const animationKey = "pinlite-next.animate-feeds";

    try {
        animateFeeds.checked = localStorage.getItem(animationKey) === "true";
    } catch {}

    function applyFeedAnimation() {
        document.documentElement.dataset.animateFeeds = String(animateFeeds.checked);
        document.dispatchEvent(new Event("feed-animation-change"));
    }

    applyFeedAnimation();

    animateFeeds.addEventListener("change", () => {
        applyFeedAnimation();

        try {
            localStorage.setItem(animationKey, String(animateFeeds.checked));
        } catch {}
    });

    const infiniteScroll = document.getElementById("infinite-scroll");
    const infiniteScrollKey = "pinlite-next.infinite-scroll";

    try {
        infiniteScroll.checked =
            localStorage.getItem(infiniteScrollKey) !== "false";
    } catch {}

    function applyInfiniteScroll() {
        document.documentElement.dataset.infiniteScroll =
            String(infiniteScroll.checked);
        document.dispatchEvent(new Event("infinite-scroll-change"));
    }

    applyInfiniteScroll();

    infiniteScroll.addEventListener("change", () => {
        applyInfiniteScroll();

        try {
            localStorage.setItem(
                infiniteScrollKey,
                String(infiniteScroll.checked),
            );
        } catch {}
    });
})();