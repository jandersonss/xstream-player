/**
 * Geometry cache for TV directional navigation.
 *
 * Every key press used to read getBoundingClientRect() from every focusable on
 * the page. Here each position is measured once and then replayed: the dashboard
 * content scrolls vertically inside <main> and a carousel scrolls horizontally
 * inside its `.row-scroller`, so a cached position only needs the scroll delta
 * of those two containers to be current again — plain arithmetic, no layout read.
 *
 * The cache is dropped whenever something could have moved an element without
 * going through those two scrollers: DOM changes, resizes, images settling, or
 * any other scroll container moving. Worst case it measures everything again,
 * which is exactly what the old code did on every key press.
 */

export const FOCUSABLE_SELECTOR = '[data-focusable="true"]';

// Rows and grids resolve most key presses among their own items.
export const FOCUS_SCOPE_SELECTOR = '.row-scroller, [data-focus-scope="true"]';

export interface FocusCandidate {
    el: HTMLElement;
    scope: Element | null;
    left: number;
    top: number;
    right: number;
    bottom: number;
}

interface Measured {
    el: HTMLElement;
    scope: Element | null;
    /** Container whose vertical scroll moves this element, or null when it is not in <main>. */
    main: HTMLElement | null;
    mainScrollTop: number;
    row: HTMLElement | null;
    rowScrollLeft: number;
    left: number;
    top: number;
    width: number;
    height: number;
}

let attached = false;
let list: HTMLElement[] | null = null;
let measured = new Map<HTMLElement, Measured>();
// A fixed overlay (modal, player screen) does not scroll with <main>, so the
// scroll arithmetic would move its controls by mistake; measure those live.
let liveOnly = false;

function invalidateAll(): void {
    list = null;
    measured = new Map();
}

function measure(el: HTMLElement): Measured {
    const rect = el.getBoundingClientRect();
    const main = el.closest<HTMLElement>('main');
    const row = el.closest<HTMLElement>('.row-scroller');

    return {
        el,
        scope: el.closest(FOCUS_SCOPE_SELECTOR),
        main,
        mainScrollTop: main ? main.scrollTop : 0,
        row,
        rowScrollLeft: row ? row.scrollLeft : 0,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
    };
}

function project(entry: Measured): FocusCandidate {
    let left = entry.left;
    let top = entry.top;

    if (entry.main) top -= entry.main.scrollTop - entry.mainScrollTop;
    if (entry.row) left -= entry.row.scrollLeft - entry.rowScrollLeft;

    return {
        el: entry.el,
        scope: entry.scope,
        left,
        top,
        right: left + entry.width,
        bottom: top + entry.height,
    };
}

/** Current position of every focusable, measured live only for what the cache does not know. */
export function getFocusCandidates(): FocusCandidate[] {
    if (!attached || liveOnly) {
        return Array.prototype.slice
            .call(document.querySelectorAll(FOCUSABLE_SELECTOR))
            .map((el: HTMLElement) => project(measure(el)));
    }

    if (!list) {
        list = Array.prototype.slice.call(document.querySelectorAll(FOCUSABLE_SELECTOR));
        liveOnly = document.querySelector('main .fixed, [role="dialog"]') !== null;
        if (liveOnly) {
            list = null;
            return getFocusCandidates();
        }
    }

    return (list as HTMLElement[]).map((el) => {
        let entry = measured.get(el);
        if (!entry) {
            entry = measure(el);
            measured.set(el, entry);
        }
        return project(entry);
    });
}

/**
 * Starts watching for anything that can invalidate the cache. Returns the
 * detach function. Idempotent per mount: useTvNavigation owns the lifetime.
 */
export function attachFocusGeometry(): () => void {
    attached = true;
    liveOnly = false;
    invalidateAll();

    const observer = new MutationObserver(() => {
        liveOnly = false;
        invalidateAll();
    });
    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'data-focusable'],
    });

    // A focused element is scaled by CSS, so its own box (and the one it just
    // left) is no longer what was measured.
    const forget = (event: FocusEvent) => {
        if (event.target instanceof HTMLElement) measured.delete(event.target);
    };

    // Scroll events do not bubble; capture sees every container. <main> and the
    // carousels are handled by the arithmetic, anything else invalidates.
    const handleScroll = (event: Event) => {
        const target = event.target;
        if (target instanceof HTMLElement && (target.tagName === 'MAIN' || target.classList.contains('row-scroller'))) {
            return;
        }
        invalidateAll();
    };

    const handleLayoutChange = () => invalidateAll();

    window.addEventListener('focusin', forget);
    window.addEventListener('focusout', forget);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleLayoutChange);
    // Images settling can resize a card; `load` does not bubble, so capture it.
    window.addEventListener('load', handleLayoutChange, true);

    return () => {
        attached = false;
        observer.disconnect();
        window.removeEventListener('focusin', forget);
        window.removeEventListener('focusout', forget);
        window.removeEventListener('scroll', handleScroll, true);
        window.removeEventListener('resize', handleLayoutChange);
        window.removeEventListener('load', handleLayoutChange, true);
        invalidateAll();
    };
}
