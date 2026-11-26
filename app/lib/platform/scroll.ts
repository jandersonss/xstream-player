/**
 * `scrollIntoView` only accepts an options object from Chromium 61 onward; on
 * webOS 4 (Chromium 53) calling it with an object throws and the focused item
 * never centers. Try the modern signature first, fall back to the legacy
 * boolean one so every target browser gets at least "scroll to visible".
 */
import { getDeviceProfile } from '@/app/lib/deviceProfile';

/**
 * Smooth scrolling re-targets on every focus change, so holding a direction
 * key on a weak TV queues animation after animation and the row lags behind
 * the cursor. Jump instantly there; keep the animation where it is cheap.
 */
function preferredScrollBehavior(): ScrollBehavior {
    const tier = getDeviceProfile().tier;
    return tier === 'low' || tier === 'medium' ? 'auto' : 'smooth';
}

export function scrollIntoViewSafe(
    el: Element,
    inline: ScrollLogicalPosition = 'center',
): void {
    try {
        el.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'nearest', inline });
    } catch {
        el.scrollIntoView(false);
    }
}
