const $ = (id) => document.getElementById(id);

const grid = document.getElementById("grid");
const status = document.getElementById("status");
const loadMore = document.getElementById("load-more");
const browserExtension = document.getElementById("browser-extension");

const cards = new Map();

let cursor = null;

let feedPath = null;
let feedController = null;
let feedFailed = false;
let relatedFailed = false;

function resetFeed() {
    feedObserver.disconnect();
    feedController?.abort();
    feedController = null;
    feedPath = null;
    cursor = null;
    feedFailed = false;
    cards.clear();
    grid.replaceChildren();
    $("heading").textContent = "";
    status.textContent = "";
    loadMore.hidden = true;
    document.dispatchEvent(new CustomEvent("collection-feed", { detail: null }));
    clearPinSelection();
}

function renderPin(pin) {
    cards.set(pin.id, pin);
    const button = document.createElement('a');
    button.className = 'pin';

    const pinUrl = new URL("/", location.origin);
    pinUrl.searchParams.set("pin", pin.id);

    const params = new URLSearchParams(location.search);
    const collectionId = params.get("collection")
    if (collectionId !== null) {
        pinUrl.searchParams.set("collection", collectionId);
    } else if (params.get("view") === "my-pins") {
        pinUrl.searchParams.set("view", "my-pins");
    } else {
        for (const key of ["q", "tag"]) {
            if (params.get(key)) {
                pinUrl.searchParams.set(key, params.get(key));
            }
        }
    }

    button.href = pinUrl.pathname + pinUrl.search;

    button.dataset.pinId = pin.id;
    button.setAttribute('aria-label', `Open pin: ${pin.title}`);
    const image = document.createElement('img');
    image.alt = pin.title;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.dataset.staticThumbnail = pin.thumbnail || pin.image;
    if (pin.animated_thumbnail) {
        image.dataset.animatedThumbnail = pin.animated_thumbnail;
    }
    applyCardAnimation(image);
    image.addEventListener('error', () => { image.classList.add('failed'); image.alt = 'Image unavailable'; });
    const title = document.createElement('p');
    title.textContent = pin.title;
    button.append(image, title);
    button.addEventListener('click', event => {
        if (
            event.defaultPrevented
            || event.button !== 0
            || event.ctrlKey
            || event.metaKey
            || event.shiftKey
            || event.altKey
        ) return;

        event.preventDefault();
        history.pushState(null, "", button.href);
        showRoute();
    });
    return button;
}

async function loadPins() {
    if (feedController || !feedPath) return;

    feedFailed = false;
    feedObserver.disconnect();
    loadMore.hidden = true;
    const controller = new AbortController();
    feedController = controller;
    loadMore.disabled = true;
    status.textContent = "Loading...";

    try {
        const url = new URL(feedPath, location.origin);

        if (cursor) {
            url.searchParams.set("before", cursor);
        }

        const response = await fetch(url, {
            signal: controller.signal,
        });
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Cant load pins");
        }

        if (controller.signal.aborted) return;
        if (data.collection) {
            $("heading").textContent = data.collection.name;
        }
        if (data.children) {
            document.dispatchEvent(new CustomEvent("collection-feed", { detail: data }));
        }

        grid.append(...data.pins.map(renderPin));
        if (selectingPins) updateBulkControls();
        cursor = data.next_cursor;

        status.textContent = grid.childElementCount ? "" : "No pins yet";
    } catch (error) {
        if (!controller.signal.aborted) {
            feedFailed = true;
            status.textContent = error.message;
            loadMore.hidden = false;
        }
    } finally {
        if (feedController === controller) {
            feedController = null;
            loadMore.disabled = false;
            updateFeedPagination();
        }
    }
}

let detailController = null;
let feedScroll = 0;

async function showRoute() {
    detailController?.abort();

    document.dispatchEvent(new CustomEvent("pin-change", {
        detail: null,
    }));


    const params = new URLSearchParams(location.search);
    const pinId = params.get("pin");
    const collectionId = params.get("collection");
    const myPins = collectionId === null
        && params.get("view") === "my-pins"

    const search = collectionId === null && !myPins
        ? (params.get("q") || "").trim()
        : "";
    $("query").value = search;

    const tag = collectionId === null && !myPins
        ? (params.get("tag") || "").trim()
        : "";

    const showingDetail = pinId !== null;
    const showingCollections = !showingDetail
        && params.get("view") === "collections";
    const showingFeed = !showingDetail && !showingCollections;
    const canSelectPins = showingFeed && myPins && !$("account-actions").hidden;
    $("bulk-pin-controls").hidden = !canSelectPins;

    if (!canSelectPins) clearPinSelection();

    if (!grid.hidden && !showingFeed) {
        feedScroll = window.scrollY;
    }

    $("detail").hidden = !showingDetail;
    $("collections-panel").hidden = !showingCollections;
    $("feed-heading").hidden = !showingFeed || (collectionId === null && !myPins && !search && !tag);
    grid.hidden = !showingFeed;
    $("sentinel").hidden = !showingFeed;

    if (showingFeed) {
        const url = new URL(
            collectionId !== null
                ? `/api/collections/${encodeURIComponent(collectionId)}/pins`
                : myPins
                    ? "/api/me/pins"
                    : "/api/pins",
            location.origin
        );

        if (collectionId === null && !myPins) {
            if (search) url.searchParams.set("q", search);
            if (tag) url.searchParams.set("tag", tag);
        }

        const path = url.pathname + url.search;

        if (feedPath !== path) {
            resetFeed();
            feedPath = path;
            feedScroll = 0;
            loadPins();
        }

        if (collectionId === null) {
            $("heading").textContent = myPins
                ? "My pins"
                : [
                    search ? `Search: ${search}` : "",
                    tag ? `Tag: ${tag}` : "",
                ].filter(Boolean).join(" | ");
        }

        requestAnimationFrame(() => window.scrollTo(0, feedScroll));
        return;
    }

    if (!showingDetail) {
        window.scrollTo(0, 0);
        return;
    }

    window.scrollTo(0, 0);
    $("detail-title").textContent = "";
    $("detail-description").textContent = "";
    $("detail-image").hidden = true;
    $("detail-image").removeAttribute("src");
    $("source-link").hidden = true;
    $("detail-status").textContent = "Loading…";

    detailController = new AbortController();
    const controller = detailController;

    try {
        const response = await fetch(
            `/api/pins/${encodeURIComponent(pinId)}`,
            { signal: controller.signal }
        );

        if (!response.ok) {
            throw new Error(
                response.status === 404 ? "Pin not found" : "Could not load pin."
            );
        }

        const pin = await response.json();
        if (controller.signal.aborted) return;

        document.dispatchEvent(new CustomEvent("pin-change", {
            detail: pin.id,
        }));

        document.dispatchEvent(new CustomEvent("pin-detail", {
            detail: pin,
        }));


        $("detail-title").textContent = pin.title;
        $("detail-description").textContent = pin.description;
        $("detail-image").src = pin.image;
        $("detail-image").alt = pin.title;
        $("detail-image").hidden = false;
        $("detail-status").textContent = "";

        if (pin.source_url) {
            const source = new URL(pin.source_url);

            if (["http:", "https:"].includes(source.protocol)) {
                $("source-link").href = source.href;
                $("source-link").hidden = false;
            }
        }
    } catch (error) {
        if (error.name !== "AbortError") {
            $("detail-status").textContent = error.message;
        }
    }
}

loadMore.addEventListener("click", loadPins);

$("back").addEventListener("click", () => {
    const params = new URLSearchParams(location.search);
    params.delete("pin");

    const query = params.toString();
    history.pushState(null, "", query ? `/?${query}` : "/");
    showRoute();
});

$("search").addEventListener("submit", event => {
    event.preventDefault();
    const search = $("query").value.trim();
    const url = new URL("/", location.origin);
    const params = new URLSearchParams(location.search);

    if (!params.has("collection") && !params.has("view") && params.get("tag")) {
        url.searchParams.set("tag", params.get("tag"));
    }

    if (search) {
        url.searchParams.set("q", search);
    }

    history.pushState(null, "", url.pathname + url.search);
    showRoute();
});

document.addEventListener("account-change", () => {
    const params = new URLSearchParams(location.search);

    if (params.has("collection") || params.has("pin") || params.get("view") === "my-pins") {
        resetFeed();
        showRoute();
    }
});

document.addEventListener("collection-updated", event => {
    const params = new URLSearchParams(location.search);

    if (params.get("collection") === event.detail) {
        resetFeed();

        if (!params.has("pin")) {
            showRoute();
        }
    }
});

document.addEventListener("pin-updated", resetFeed);

window.addEventListener("popstate", showRoute);

const relatedSection = $("related-pins");
const relatedGrid = $("related-grid");
const relatedMore = $("related-more");
const relatedStatus = $("related-status");

let relatedController = null;
let relatedCursor = null;

function resetRelated() {
    relatedObserver.disconnect();
    relatedController?.abort();
    relatedController = null;
    relatedCursor = null;
    relatedFailed = false;
    relatedGrid.replaceChildren();
    relatedSection.hidden = true;
    relatedMore.hidden = true;
    relatedMore.disabled = true;
    relatedStatus.textContent = "";
}

async function loadRelated(pinId) {
    if (relatedController) return;

    relatedFailed = false;
    relatedObserver.disconnect();
    relatedMore.hidden = true;
    const controller = new AbortController();
    relatedController = controller;
    relatedMore.disabled = true;
    relatedStatus.textContent = "";

    try {
        const url = new URL(
            `/api/pins/${encodeURIComponent(pinId)}/related`,
            location.origin
        );

        if (relatedCursor) url.searchParams.set("before", relatedCursor);
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("Can't load related pins");

        const result = await response.json();
        if (controller.signal.aborted) return;

        relatedGrid.append(...result.pins.map(renderPin));
        relatedCursor = result.next_cursor;
        relatedSection.hidden =
            !relatedGrid.childElementCount && !relatedCursor;
    } catch {
        if (!controller.signal.aborted) {
            
            relatedFailed = true;
            relatedSection.hidden = false;
            relatedStatus.textContent = "Can't load related pins";
            relatedMore.hidden = false;
        }
    } finally {
        if (relatedController === controller) {
            relatedController = null;
            relatedMore.disabled = false;
            updateRelatedPagination();
        }
    }
}

document.addEventListener("pin-change", resetRelated);

document.addEventListener("pin-detail", event => {
    loadRelated(event.detail.id);
});

relatedMore.addEventListener("click", () => {
    const pinId = new URLSearchParams(location.search).get("pin");
    if (pinId) loadRelated(pinId);
});

const selectedPins = new Set();
const bulkLimit = 100;
let selectingPins = false;
let deletingPins = false;

function updateBulkControls() {
    const count = selectedPins.size;
    const toggle = $("bulk-pin-toggle");
    const remove = $("bulk-pin-delete");

    toggle.textContent = selectingPins ? "Cancel selection" : "Select pins";
    toggle.setAttribute("aria-pressed", String(selectingPins));
    toggle.disabled = deletingPins;
    $("bulk-pin-actions").hidden = !selectingPins;
    $("bulk-pin-all").disabled = deletingPins || count >= bulkLimit;
    remove.disabled = deletingPins || !count;
    remove.textContent = count ? `Delete ${count} ${count === 1 ? "pin" : "pins"}` : "Delete pins";

    for (const card of grid.querySelectorAll("a.pin")) {
        const selected = selectingPins && selectedPins.has(card.dataset.pinId);
        card.classList.toggle("pin-selected", selected);

        if (selectingPins) {
            card.setAttribute("role", "button");
            card.setAttribute("aria-pressed", String(selected));
        } else {
            card.removeAttribute("role");
            card.removeAttribute("aria-pressed");
        }
    }
}

function clearPinSelection() {
    selectingPins = false;
    selectedPins.clear();
    $("bulk-pin-status").textContent = "";
    updateBulkControls();
}

$("bulk-pin-toggle").addEventListener("click", () => {
    if (selectingPins) {
        clearPinSelection();
    } else {
        selectingPins = true;
        updateBulkControls();
    }
});

grid.addEventListener("click", event => {
    const card = event.target.closest("a.pin");
    if (!selectingPins || !card || !grid.contains(card)) return;

    event.preventDefault();
    event.stopPropagation();
    if (deletingPins) return;

    const id = card.dataset.pinId;

    if (selectedPins.has(id)) {
        selectedPins.delete(id);
    } else if (selectedPins.size < bulkLimit) {
        selectedPins.add(id);
    } else {
        $("bulk-pin-status").textContent = "You can delete maximum 100 pins at a time";
        return;
    }

    $("bulk-pin-status").textContent = "";
    updateBulkControls();
}, true);

grid.addEventListener("keydown", event => {
    if (selectingPins && event.key === " " && event.target.matches("a.pin")) {
        event.preventDefault();
        event.target.click();
    }
});

$("bulk-pin-all").addEventListener("click", () => {
    for (const card of grid.querySelectorAll("a.pin")) {
        if (selectedPins.size >= bulkLimit) break;
        selectedPins.add(card.dataset.pinId);
    }

    $("bulk-pin-status").textContent = `${selectedPins.size} pins selected.`;
    updateBulkControls();
});

$("bulk-pin-delete").addEventListener("click", async () => {
    if (deletingPins || !selectedPins.size) return;

    const ids = [...selectedPins];
    if (!confirm(
        `Delete ${ids.length} ${ids.length === 1 ? "pin" : "pins"}? `
        + "They'll also be removed from every collection they're in."
    )) return;

    deletingPins = true;
    $("bulk-pin-status").textContent = "Deleting...";
    updateBulkControls();

    try {
        const response = await fetch("/api/me/pins/bulk-delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pin_ids: ids }),
        });
        const result = await response.json();

        if (!response.ok) throw new Error(result.error || "Could not delete pins.");
        if (!selectingPins) return;

        resetFeed();
        showRoute();
        $("bulk-pin-status").textContent = `Deleted ${result.deleted} ${result.deleted === 1 ? "pin" : "pins"}.`;
    } catch (error) {
        if (selectingPins) $("bulk-pin-status").textContent = error.message;
    } finally {
        deletingPins = false;
        updateBulkControls();
    }
});

browserExtension.addEventListener("click", () => {
  if (navigator.userAgentData?.brands) {
    const isChromium = navigator.userAgentData.brands.some(
      (brand) => brand.brand === 'Chromium'
    );
    if (isChromium)
        window.open(
        'https://chromewebstore.google.com/detail/save-to-pinlite/mllkemdjhdbedgohekmnglmpnpmladei',
        '_blank', 'noopener,noreferrer');;
  }

  const ua = navigator.userAgent;

  if (/Chrome|Chromium|Edg|OPR|CriOS/i.test(ua) && !/Firefox|FxiOS/i.test(ua)) 
    window.open(
        'https://chromewebstore.google.com/detail/save-to-pinlite/mllkemdjhdbedgohekmnglmpnpmladei',
        '_blank', 'noopener,noreferrer');
  

  if (/Firefox|FxiOS/i.test(ua) || typeof InstallTrigger !== 'undefined')
    window.open(
        'https://addons.mozilla.org/en-US/firefox/addon/save-to-pinlite/',
        '_blank', 'noopener,noreferrer');

});

setupMasonry(relatedGrid);
setupMasonry(grid);
const feedObserver = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
        if (infiniteScrollEnabled() && !feedFailed && cursor && !grid.hidden && !feedController) {
            feedObserver.disconnect();
            loadPins();
        }
    }
}, { rootMargin: "0px 0px 600px 0px" });

const relatedObserver = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
        const pinId = new URLSearchParams(location.search).get("pin");

        if (infiniteScrollEnabled() && !relatedFailed && pinId && relatedCursor && !relatedSection.hidden && !relatedController) {
            relatedObserver.disconnect();
            loadRelated(pinId);
        }
    }
}, { rootMargin: "0px 0px 600px 0px" });

function applyCardAnimation(image) {
    const animate = document.documentElement.dataset.animateFeeds === "true";

    image.src = animate && image.dataset.animatedThumbnail
        ? image.dataset.animatedThumbnail
        : image.dataset.staticThumbnail;
}

document.addEventListener("feed-animation-change", () => {
    document.querySelectorAll(
        "#grid img[data-static-thumbnail], " +
        "#related-grid img[data-static-thumbnail]"
    ).forEach(applyCardAnimation);
});

function infiniteScrollEnabled() {
    return document.documentElement.dataset.infiniteScroll !== "false";
}

function updateFeedPagination() {
    feedObserver.disconnect();
    loadMore.hidden = true;
    loadMore.textContent = feedFailed ? "Retry" : "Load more";

    if (grid.hidden || !feedPath || feedController) return;

    if (feedFailed) {
        loadMore.hidden = false;
    } else if (cursor) {
        if (infiniteScrollEnabled()) {
            feedObserver.observe($("sentinel"));
        } else {
            loadMore.hidden = false;
        }
    }
}

function updateRelatedPagination() {
    relatedObserver.disconnect();
    relatedMore.hidden = true;
    relatedMore.textContent = relatedFailed ? "Retry" : "Load more";

    if (relatedSection.hidden || relatedController) return;

    if (relatedFailed) {
        relatedMore.hidden = false;
    } else if (relatedCursor) {
        if (infiniteScrollEnabled()) {
            relatedObserver.observe($("related-sentinel"));
        } else {
            relatedMore.hidden = false;
        }
    }
}

document.addEventListener("infinite-scroll-change", () => {
    updateFeedPagination();
    updateRelatedPagination();
});

showRoute();