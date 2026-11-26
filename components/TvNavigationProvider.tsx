'use client';

import { useEffect } from 'react';
import { getDeviceProfile } from '../app/lib/deviceProfile';
import { useTvNavigation } from '../app/hooks/useTvNavigation';
import { NavigationProvider } from '../app/context/NavigationContext';

// Inner component that uses the navigation hook
function TvNavigationConsumer({ children }: { children: React.ReactNode }) {
    useTvNavigation();

    // Exposes the device tier to CSS so weak TVs can drop the costly focus
    // effects (see "data-perf" in globals.css).
    useEffect(() => {
        document.documentElement.setAttribute('data-perf', getDeviceProfile().tier);
    }, []);

    return <>{children}</>;
}

// Outer provider that wraps everything
export default function TvNavigationProvider({ children }: { children: React.ReactNode }) {
    return (
        <NavigationProvider>
            <TvNavigationConsumer>
                {children}
            </TvNavigationConsumer>
        </NavigationProvider>
    );
}
