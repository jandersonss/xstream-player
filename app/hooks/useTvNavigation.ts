import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useNavigationContext } from '@/app/context/NavigationContext';
import { isBackKey } from '@/app/lib/platform/keys';
import {
    attachFocusGeometry,
    FOCUS_SCOPE_SELECTOR,
    getFocusCandidates,
    type FocusCandidate,
} from '@/app/lib/platform/focusGeometry';

export const useTvNavigation = () => {
    const router = useRouter();
    const { getActiveBackHandler } = useNavigationContext();

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const activeElement = document.activeElement;
            const isFormControl = activeElement instanceof HTMLInputElement ||
                activeElement instanceof HTMLTextAreaElement ||
                activeElement instanceof HTMLSelectElement;

            // Backspace inside a text field erases text — even once the field is empty,
            // so holding it down never navigates away. The remote's Back key arrives
            // with its own codes (see isBackKey) and still leaves the field.
            if (e.key === 'Backspace' && isTextEntry(activeElement)) return;

            const isBack = isBackKey(e);

            // Only handle navigation keys
            if (!isBack && !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key)) {
                return;
            }

            // A focused field keeps only the keys that still do something inside
            // it. The vertical arrows never belong to it: a remote has no Tab key
            // and no pointer, so a field that swallows them is a dead end. The
            // horizontal arrows belong to a text field only while the caret has
            // somewhere left to go; at the edge they pass to the navigation,
            // which is what lets a remote cross a row of fields such as the
            // pairing form's code, name, profile and confirm button.
            // Back is never the field's: it must leave even a range or a select.
            if (isFormControl && !isBack && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
                // Enter belongs to the field: it submits, or opens a select.
                if (e.key === 'Enter') return;
                // A range is adjusted with the horizontal arrows and is never a
                // trap, since the vertical ones still move focus out of it.
                if (activeElement instanceof HTMLInputElement && activeElement.type === 'range') return;
                if (isTextEntry(activeElement) && !isCaretAtEdge(activeElement, e.key)) return;
            }

            // Back Navigation
            if (isBack) {
                e.preventDefault();
                if (document.fullscreenElement) {
                    return;
                }

                // Check if there's a custom back handler registered
                const customHandler = getActiveBackHandler();
                if (customHandler) {
                    console.log('TVNavigation::Using custom back handler');
                    customHandler();
                } else {
                    console.log('TVNavigation::Using default router.back()');
                    router.back();
                }
                return;
            }

            // Directional Navigation
            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
                // If the focused element is a carousel, let ArrowLeft/ArrowRight be
                // handled by the component itself (it will preventDefault internally)
                const isCarousel = activeElement?.getAttribute('data-carousel') === 'true';
                if (isCarousel && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                    return;
                }
                e.preventDefault();
                handleDirectionalNav(e.key, e.repeat);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        const detachGeometry = attachFocusGeometry();
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            detachGeometry();
        };
    }, [router, getActiveBackHandler]);
};

const TEXT_ENTRY_INPUT_TYPES = ['text', 'search', 'password', 'email', 'url', 'tel', 'number'];

/** A field where the horizontal arrows drive a caret, unlike a range or a select. */
function isTextEntry(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
    if (el instanceof HTMLTextAreaElement) return true;
    return el instanceof HTMLInputElement && TEXT_ENTRY_INPUT_TYPES.indexOf(el.type) !== -1;
}

/**
 * True when the caret has nowhere left to go, so the key press belongs to the
 * navigation. Types that expose no selection (number, email) report null or
 * throw; treating those as "at the edge" keeps the field crossable instead of
 * trapping the cursor inside it.
 */
function isCaretAtEdge(el: HTMLInputElement | HTMLTextAreaElement, key: string): boolean {
    let start: number | null;
    let end: number | null;
    try {
        start = el.selectionStart;
        end = el.selectionEnd;
    } catch {
        return true;
    }

    if (start === null || end === null) return true;
    // A range selection still has somewhere to collapse to.
    if (start !== end) return false;

    return key === 'ArrowLeft' ? start === 0 : start === el.value.length;
}

// Holding a directional key on a TV remote fires a burst of auto-repeat
// keydown events, and each one triggers a full querySelectorAll +
// getBoundingClientRect scan over every focusable element (160+ on the home
// screen), which stutters on weak TV CPUs. Auto-repeat is rate limited to one
// scan per NAV_REPEAT_MIN_INTERVAL_MS; deliberate presses always run, since
// dropping one of those would lose input the user meant to give us.
const NAV_REPEAT_MIN_INTERVAL_MS = 100;
let navLastExecTime = 0;

function handleDirectionalNav(direction: string, isAutoRepeat: boolean) {
    const now = performance.now();

    if (isAutoRepeat && now - navLastExecTime < NAV_REPEAT_MIN_INTERVAL_MS) {
        return;
    }

    navLastExecTime = now;
    runDirectionalNav(direction);
}

// Rows and grids resolve almost every key press among their own items, so they
// are searched first; the whole page is only scanned when the scope has no
// candidate in that direction (leaving the row, reaching the menu, ...).

// Candidates further than this many viewports along the key's axis are skipped
// on the first pass. Rows and sections are never that far apart, so the window
// only trims work; if it finds nothing the search repeats without it.
const NAV_WINDOW_VIEWPORTS = 3;

const NAV_TIMING_STORAGE_KEY = 'xstream:navTiming';

function isNavTimingEnabled(): boolean {
    try {
        return localStorage.getItem(NAV_TIMING_STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}

function runDirectionalNav(direction: string) {
    const timingEnabled = isNavTimingEnabled();
    const startedAt = timingEnabled ? performance.now() : 0;
    let scanned = 0;
    let usedScope = false;

    const activeElement = document.activeElement as HTMLElement | null;

    // The origin only has to be *somewhere on screen*, not a registered target.
    // A field that never got `data-focusable` is still a real position to move
    // away from, and jumping to the first element of the page instead would
    // throw the cursor across the screen when the user simply pressed up.
    const hasOrigin = activeElement instanceof HTMLElement && activeElement !== document.body;

    if (!hasOrigin) {
        // Nothing focused yet — start at the first focusable element.
        const first = document.querySelector<HTMLElement>('[data-focusable="true"]');
        if (first) first.focus();
        return;
    }

    const candidates = getFocusCandidates();
    scanned = candidates.length;
    const currentRect = activeElement.getBoundingClientRect();
    let target: HTMLElement | null = null;

    const scope = activeElement.closest(FOCUS_SCOPE_SELECTOR);
    if (scope) {
        // Only an aligned hit is trusted: a loose one inside the scope may lose
        // to something outside it (e.g. the next row), which needs the full scan.
        const scoped = candidates.filter((candidate) => candidate.scope === scope);
        target = findBestTarget(scoped, activeElement, currentRect, direction, Infinity).aligned;
        usedScope = target !== null;
    }

    if (!target) {
        const isVertical = direction === 'ArrowUp' || direction === 'ArrowDown';
        const windowSize = (isVertical ? window.innerHeight : window.innerWidth) * NAV_WINDOW_VIEWPORTS;

        let best = findBestTarget(candidates, activeElement, currentRect, direction, windowSize);
        if (!best.aligned && !best.loose) {
            best = findBestTarget(candidates, activeElement, currentRect, direction, Infinity);
        }
        target = best.aligned ?? best.loose;
    }

    if (target) {
        target.focus();
    }

    if (timingEnabled) {
        console.log(
            `[TVNavigation] ${direction} ${(performance.now() - startedAt).toFixed(1)}ms, ` +
            `${scanned} candidates, ${usedScope ? 'scope' : 'full scan'}`,
        );
    }
}

function findBestTarget(
    candidates: FocusCandidate[],
    activeElement: HTMLElement,
    currentRect: DOMRect,
    direction: string,
    maxPrimaryDistance: number,
): { aligned: HTMLElement | null; loose: HTMLElement | null } {
    const isVertical = direction === 'ArrowUp' || direction === 'ArrowDown';

    // Candidates that share the current element's span on the cross axis are in
    // the same column (going up/down) or the same row (going left/right), and
    // always win over one that merely happens to be close. Weighted distance
    // alone is not enough: from a button in the settings column, a nav rail item
    // slightly below but far to the left could beat the next setting further
    // down the same column, so the cursor jumped back into the menu.
    let bestAligned: HTMLElement | null = null;
    let bestAlignedDistance = Infinity;
    let bestLoose: HTMLElement | null = null;
    let bestLooseDistance = Infinity;

    candidates.forEach((candidate) => {
        const el = candidate.el;
        if (el === activeElement) return;

        const rect = candidate;

        // A hidden element reports a zero rect at the origin, which would make it
        // the nearest thing above and to the left of everything.
        if (rect.right === rect.left && rect.bottom === rect.top) return;

        const threshold = 5; // 5px threshold for overlap/alignment

        // Filter based on direction relative to current element
        let isValid = false;
        switch (direction) {
            case 'ArrowUp':
                isValid = rect.bottom <= currentRect.top + threshold;
                break;
            case 'ArrowDown':
                isValid = rect.top >= currentRect.bottom - threshold;
                break;
            case 'ArrowLeft':
                isValid = rect.right <= currentRect.left + threshold;
                break;
            case 'ArrowRight':
                isValid = rect.left >= currentRect.right - threshold;
                break;
        }

        if (!isValid) return;

        const currentCenter = { x: currentRect.left + currentRect.width / 2, y: currentRect.top + currentRect.height / 2 };
        const candidateCenter = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };

        const dx = Math.abs(candidateCenter.x - currentCenter.x);
        const dy = Math.abs(candidateCenter.y - currentCenter.y);

        if ((isVertical ? dy : dx) > maxPrimaryDistance) return;

        // Primary axis first, cross-axis deviation as a penalty.
        const distance = isVertical ? dy + (dx * 2) : dx + (dy * 2);

        const isAligned = isVertical
            ? rect.left < currentRect.right && rect.right > currentRect.left
            : rect.top < currentRect.bottom && rect.bottom > currentRect.top;

        if (isAligned) {
            if (distance < bestAlignedDistance) {
                bestAlignedDistance = distance;
                bestAligned = el;
            }
        } else if (distance < bestLooseDistance) {
            bestLooseDistance = distance;
            bestLoose = el;
        }
    });

    // The cast mirrors the original code: TypeScript narrows both to `never`
    // because it cannot see the assignments made inside the forEach closure.
    return { aligned: bestAligned as HTMLElement | null, loose: bestLoose as HTMLElement | null };
}
