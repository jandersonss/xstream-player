/**
 * In-memory store that lets a dashboard page come back the way the user left it
 * (scroll position, focused item, search text, how far the list was paged).
 *
 * It lives in module scope on purpose: the dashboard layout stays mounted while
 * pages come and go, so the snapshots survive navigation without touching
 * storage, and a full reload starts clean. Nothing here is user data.
 */

export interface PageSnapshot {
    scrollTop: number;
    focusKey: string | null;
    state: Record<string, unknown>;
}

// A "back" is only trusted briefly: popstate fires before the previous page
// mounts, so the flag has to outlive a slow route transition, but not so long
// that an unrelated later push navigation is mistaken for a return.
const BACK_WINDOW_MS = 5000;

const snapshots = new Map<string, PageSnapshot>();
let backMarkedAt = 0;

function ensureSnapshot(pathname: string): PageSnapshot {
    let snapshot = snapshots.get(pathname);
    if (!snapshot) {
        snapshot = { scrollTop: 0, focusKey: null, state: {} };
        snapshots.set(pathname, snapshot);
    }
    return snapshot;
}

/** Call right before a programmatic navigation that means "go back" (router.push to the parent). */
export function markBackNavigation(): void {
    backMarkedAt = Date.now();
}

export function isBackNavigationPending(): boolean {
    return backMarkedAt > 0 && Date.now() - backMarkedAt < BACK_WINDOW_MS;
}

/** Reads and clears the back flag, so one return restores exactly one page. */
export function consumeBackNavigation(): boolean {
    const pending = isBackNavigationPending();
    backMarkedAt = 0;
    return pending;
}

export function getSnapshot(pathname: string): PageSnapshot | undefined {
    return snapshots.get(pathname);
}

export function saveViewport(pathname: string, scrollTop: number, focusKey: string | null): void {
    const snapshot = ensureSnapshot(pathname);
    snapshot.scrollTop = scrollTop;
    snapshot.focusKey = focusKey;
}

export function getPageState<T>(pathname: string, name: string): T | undefined {
    return snapshots.get(pathname)?.state[name] as T | undefined;
}

export function setPageState(pathname: string, name: string, value: unknown): void {
    ensureSnapshot(pathname).state[name] = value;
}

const FOCUSABLE_SELECTOR = '[data-focusable="true"]';

function signatureOf(el: HTMLElement): string {
    const explicit = el.getAttribute('data-focus-key') ?? el.getAttribute('href');
    if (explicit) return explicit;

    const label =
        el.getAttribute('aria-label') ??
        el.getAttribute('placeholder') ??
        (el.textContent ?? '').trim().slice(0, 40);
    return el.tagName + '|' + label;
}

/**
 * Identifies a focusable across renders without needing ids on every element:
 * its link target (or label) plus its position among elements sharing that
 * signature, since the same title can legitimately appear in several rows.
 */
export function getFocusKey(el: HTMLElement, root: ParentNode): string {
    const signature = signatureOf(el);
    const sameSignature = Array.prototype.slice
        .call(root.querySelectorAll(FOCUSABLE_SELECTOR))
        .filter((candidate: HTMLElement) => signatureOf(candidate) === signature);
    return signature + '#' + sameSignature.indexOf(el);
}

export function findByFocusKey(key: string, root: ParentNode): HTMLElement | null {
    const split = key.lastIndexOf('#');
    if (split === -1) return null;

    const signature = key.slice(0, split);
    const occurrence = parseInt(key.slice(split + 1), 10);
    if (!Number.isFinite(occurrence)) return null;

    const sameSignature = Array.prototype.slice
        .call(root.querySelectorAll(FOCUSABLE_SELECTOR))
        .filter((candidate: HTMLElement) => signatureOf(candidate) === signature);
    return sameSignature[occurrence] ?? null;
}
