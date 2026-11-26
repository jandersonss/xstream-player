'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { getPageState, isBackNavigationPending, setPageState } from '@/app/lib/navigationState';

interface UseInfiniteScrollOptions {
    initialBatchSize?: number;
    loadBatchSize?: number;
    threshold?: number;
    /**
     * Remembers how far the list was revealed, per route. When the user comes
     * back to the page, the same number of items is revealed again so the item
     * they left focused is already on screen.
     */
    stateKey?: string;
}

export function useInfiniteScroll<T>(
    items: T[],
    {
        initialBatchSize = 40,
        loadBatchSize = 20,
        threshold = 0.1,
        stateKey
    }: UseInfiniteScrollOptions = {}
) {
    const pathname = usePathname();
    const [visibleCount, setVisibleCount] = useState(initialBatchSize);
    // Applied once, to the first non-empty list: the items usually arrive after
    // mount (fetch), so the count cannot simply seed the initial state.
    const [pendingRestore, setPendingRestore] = useState<number | null>(() => {
        if (!stateKey || !isBackNavigationPending()) return null;
        return getPageState<number>(pathname, stateKey) ?? null;
    });
    const sentinelRef = useRef<HTMLDivElement | null>(null);

    const [prevItems, setPrevItems] = useState(items);

    // Reset visible count when items change (e.g. after search or sort). Done during
    // render so the first paint of the new list already uses the reset count.
    if (items !== prevItems) {
        setPrevItems(items);
        const restored = items.length > 0 ? pendingRestore : null;
        if (restored !== null) setPendingRestore(null);
        setVisibleCount(Math.max(initialBatchSize, restored ?? 0));
    }

    useEffect(() => {
        if (stateKey) setPageState(pathname, stateKey, visibleCount);
    }, [pathname, stateKey, visibleCount]);

    const loadMore = useCallback(() => {
        setVisibleCount((prev) => Math.min(prev + loadBatchSize, items.length));
    }, [loadBatchSize, items.length]);

    // Re-observing after each batch makes the observer fire again when the sentinel is
    // still on screen (tall viewports/TVs), since it only reports intersection transitions.
    useEffect(() => {
        const currentSentinel = sentinelRef.current;
        if (!currentSentinel) return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0].isIntersecting) {
                    loadMore();
                }
            },
            { threshold }
        );
        observer.observe(currentSentinel);

        return () => observer.disconnect();
    }, [loadMore, threshold, visibleCount]);

    const visibleItems = items.slice(0, visibleCount);
    const hasMore = visibleCount < items.length;

    return {
        visibleItems,
        hasMore,
        sentinelRef
    };
}
