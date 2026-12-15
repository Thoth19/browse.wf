// Per-user card layout for the live page: drag cards to reorder them or move them to another column, and hide the
// ones you don't use. Saved in this browser's localStorage, so it only changes the page for you.
//
// A card is identified by its collapse key (data-collapse-toggle); a column by the key of the card that's first in
// it by default. Cards the saved layout doesn't mention (e.g. ones added after it was saved) stay in their default
// column, after the ones it places.
//
// A site can ship a starting layout as window.liveDefaultLayout (same shape as "Copy layout" gives); a browser's own
// saved layout takes precedence, and "Reset layout" goes back to it.
const LAYOUT_KEY = "live.layout";
const LAYOUT_HIDDEN_KEY = "live.layout.hidden";
function layoutFindCards() {
    const cards = [];
    document.querySelectorAll(".container-fluid .card").forEach(card => {
        const toggle = card.querySelector(":scope > .card-header [data-collapse-toggle], :scope > h5.card-header [data-collapse-toggle]");
        if (toggle && !card.closest(".modal") && card.id != "alert-matches-card") {
            cards.push({ key: toggle.getAttribute("data-collapse-toggle"), card });
        }
    });
    return cards;
}
// Columns and their default content, read before any saved layout is applied.
const layoutCards = layoutFindCards();
const layoutColumns = new Map();
for (const { key, card } of layoutCards) {
    card.dataset.layoutKey = key;
    card.classList.add("mb-3");
    const column = card.parentElement;
    if (!column.dataset.layoutColumn) {
        column.dataset.layoutColumn = key;
        column.classList.add("layout-column");
        layoutColumns.set(key, column);
    }
}
function layoutLoad(key, fallback) {
    try {
        return JSON.parse(localStorage.getItem(key)) ?? fallback;
    }
    catch (e) {
        return fallback;
    }
}
function layoutDefault() {
    return window.liveDefaultLayout ?? {};
}
function layoutSavedOrder() {
    return layoutLoad(LAYOUT_KEY, undefined) ?? layoutDefault().layout ?? {};
}
function layoutHidden() {
    return layoutLoad(LAYOUT_HIDDEN_KEY, undefined) ?? layoutDefault().hidden ?? [];
}
function layoutCard(key) {
    return layoutCards.find(x => x.key == key)?.card;
}
function layoutApply() {
    const saved = layoutSavedOrder();
    const placed = new Set(Object.values(saved).flat());
    for (const [columnKey, column] of layoutColumns) {
        const keys = saved[columnKey];
        if (!keys) {
            continue;
        }
        // The cards go where the column's cards start, so other content in it (e.g. rows of smaller columns) stays put.
        const unplaced = [...column.children].filter((x) => x.dataset.layoutKey && !placed.has(x.dataset.layoutKey));
        const marker = document.createComment("layout");
        column.insertBefore(marker, [...column.children].find((x) => x.dataset.layoutKey) ?? null);
        for (const card of [...keys.map(layoutCard).filter(x => x), ...unplaced]) {
            column.insertBefore(card, marker);
        }
        marker.remove();
    }
    const hidden = layoutHidden();
    for (const { key, card } of layoutCards) {
        card.classList.toggle("layout-hidden", hidden.includes(key));
    }
}
function layoutSave() {
    const saved = {};
    for (const [columnKey, column] of layoutColumns) {
        saved[columnKey] = [...column.children].map((x) => x.dataset.layoutKey).filter(x => x);
    }
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(saved));
}
// Before the edit controls are made, so the hide toggles start out showing the right state.
layoutApply();
// ---- Edit mode ----
// Dragging uses pointer events rather than the browser's drag & drop: during a native drag the page can't scroll with
// the wheel (the OS owns the mouse until it's released), and it doesn't work with touch. A card is dragged by its
// header.
let layoutDragged;
let layoutPointer = { x: 0, y: 0 };
function layoutSetEditing(editing) {
    document.body.classList.toggle("layout-editing", editing);
    document.getElementById("layout-edit-button").textContent = editing ? "Done" : "Edit layout";
    document.getElementById("layout-reset-button").classList.toggle("d-none", !editing);
    document.getElementById("layout-copy-button").classList.toggle("d-none", !editing);
}
// Put the dragged card where the pointer is: before or after the card under it, or at the end of an empty column.
function layoutMoveToPointer() {
    for (const el of document.elementsFromPoint(layoutPointer.x, layoutPointer.y)) {
        if (el == layoutDragged || layoutDragged.contains(el)) {
            continue;
        }
        const target = el.closest("[data-layout-key]");
        if (target && target != layoutDragged && !layoutDragged.contains(target)) {
            const rect = target.getBoundingClientRect();
            const before = layoutPointer.y < rect.top + rect.height / 2;
            if (before ? target.previousElementSibling != layoutDragged : target.nextElementSibling != layoutDragged) {
                target.parentElement.insertBefore(layoutDragged, before ? target : target.nextSibling);
            }
            return;
        }
        if (el.dataset.layoutColumn) {
            if (el.lastElementChild != layoutDragged) {
                el.appendChild(layoutDragged);
            }
            return;
        }
    }
}
function layoutEndDrag() {
    if (layoutDragged) {
        layoutDragged.classList.remove("layout-dragging");
        layoutDragged = undefined;
        layoutSave();
    }
}
for (const { key, card } of layoutCards) {
    const hide = document.createElement("a");
    hide.className = "layout-hide-toggle ms-2";
    hide.title = "Show or hide this card";
    const refresh = () => { hide.textContent = card.classList.contains("layout-hidden") ? "🙈" : "👁"; };
    hide.onclick = () => {
        const hidden = layoutHidden().filter(x => x != key);
        if (!card.classList.contains("layout-hidden")) {
            hidden.push(key);
        }
        localStorage.setItem(LAYOUT_HIDDEN_KEY, JSON.stringify(hidden));
        card.classList.toggle("layout-hidden");
        refresh();
    };
    const header = card.querySelector(":scope > .card-header");
    header.querySelector("[data-collapse-toggle]").parentElement.appendChild(hide);
    header.classList.add("layout-handle");
    header.addEventListener("pointerdown", e => {
        if (!document.body.classList.contains("layout-editing") || e.button != 0 || e.target.closest("a, button, input, [data-collapse-toggle]")) {
            return;
        }
        e.preventDefault();
        header.setPointerCapture?.(e.pointerId);
        layoutDragged = card;
        layoutPointer = { x: e.clientX, y: e.clientY };
        card.classList.add("layout-dragging");
        layoutStartAutoScroll();
    });
    header.addEventListener("pointermove", e => {
        if (layoutDragged == card) {
            layoutPointer = { x: e.clientX, y: e.clientY };
            layoutMoveToPointer();
        }
    });
    header.addEventListener("pointerup", layoutEndDrag);
    header.addEventListener("pointercancel", layoutEndDrag);
    refresh();
}
// Scrolling (wheel or auto-scroll) moves the page under a pointer that's standing still, so re-place the card.
window.addEventListener("scroll", () => {
    if (layoutDragged) {
        layoutMoveToPointer();
    }
});
// While dragging, holding the card near the top or bottom of the window also scrolls the page, faster the closer it
// is to the edge.
const LAYOUT_SCROLL_EDGE = 100;
function layoutStartAutoScroll() {
    const step = () => {
        if (!layoutDragged) {
            return;
        }
        const y = layoutPointer.y;
        const speed = y < LAYOUT_SCROLL_EDGE ? -(LAYOUT_SCROLL_EDGE - y) / 4
            : y > window.innerHeight - LAYOUT_SCROLL_EDGE ? (y - (window.innerHeight - LAYOUT_SCROLL_EDGE)) / 4
                : 0;
        if (speed) {
            window.scrollBy(0, speed);
        }
        requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}
{
    const bar = document.createElement("div");
    bar.className = "position-fixed bottom-0 end-0 m-3 d-flex gap-2";
    bar.style.zIndex = "1030";
    const reset = document.createElement("button");
    reset.id = "layout-reset-button";
    reset.className = "btn btn-sm btn-outline-danger d-none";
    reset.textContent = "Reset layout";
    reset.onclick = () => {
        if (confirm("Undo your layout changes in this browser? Cards go back to the default layout.")) {
            localStorage.removeItem(LAYOUT_KEY);
            localStorage.removeItem(LAYOUT_HIDDEN_KEY);
            location.reload();
        }
    };
    const edit = document.createElement("button");
    edit.id = "layout-edit-button";
    edit.className = "btn btn-sm btn-secondary";
    edit.textContent = "Edit layout";
    edit.onclick = () => layoutSetEditing(!document.body.classList.contains("layout-editing"));
    const copy = document.createElement("button");
    copy.id = "layout-copy-button";
    copy.className = "btn btn-sm btn-outline-secondary d-none";
    copy.textContent = "Copy layout";
    copy.title = "Copy this layout as text, e.g. to make it the default for the site";
    copy.onclick = () => {
        const text = JSON.stringify({ layout: layoutSavedOrder(), hidden: layoutHidden() });
        navigator.clipboard.writeText(text).then(() => {
            copy.textContent = "Copied!";
            setTimeout(() => copy.textContent = "Copy layout", 2000);
        }).catch(() => prompt("Copy this layout:", text));
    };
    bar.append(reset, copy, edit);
    document.body.appendChild(bar);
}
//# sourceMappingURL=live-layout.js.map