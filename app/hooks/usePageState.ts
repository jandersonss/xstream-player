'use client';

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { usePathname } from 'next/navigation';
import { getPageState, isBackNavigationPending, setPageState } from '@/app/lib/navigationState';

/**
 * `useState` que sobrevive à navegação: o valor é guardado por rota e só é
 * restaurado quando o usuário VOLTA para a página (botão Voltar do controle,
 * history.back). Uma visita nova começa sempre do valor inicial.
 *
 * Use para estado de tela que o usuário espera reencontrar (texto da busca,
 * aba selecionada, quantos carrosséis já foram revelados).
 */
export function usePageState<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
    const pathname = usePathname();

    const [value, setValue] = useState<T>(() => {
        if (!isBackNavigationPending()) return initial;
        return getPageState<T>(pathname, name) ?? initial;
    });

    useEffect(() => {
        setPageState(pathname, name, value);
    }, [pathname, name, value]);

    return [value, setValue];
}
