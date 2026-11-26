'use client';

import { RefObject, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import {
    consumeBackNavigation,
    findByFocusKey,
    getFocusKey,
    getSnapshot,
    markBackNavigation,
    saveViewport,
} from '@/app/lib/navigationState';

// How long a returning page may take to render the item the user left focused
// (async carousels, search results) before we give up and focus the first one.
const RESTORE_DEADLINE_MS = 3000;

/**
 * Ao trocar de rota, se o foco atual não estiver dentro do conteúdo (por
 * exemplo, o usuário clicou/selecionou um item do menu lateral ou da barra
 * inferior), move o foco para o primeiro item focável do conteúdo. Sem isso,
 * o cursor do controle remoto fica preso no menu até que o usuário pressione
 * a seta direita manualmente.
 *
 * Não interfere quando a própria página já colocou o foco em algo dentro do
 * conteúdo (ex.: um input com `autoFocus`).
 *
 * Uma página pode indicar sua ação principal marcando o elemento com
 * `data-autofocus="true"` (ex.: o botão "Assistir" na página de um filme);
 * ele tem prioridade sobre o primeiro focável em ordem DOM.
 *
 * Telas que preferem não ter foco inicial (o player de vídeo, onde OK com
 * nada focado alterna play/pause) se marcam com `data-no-autofocus="true"`.
 *
 * O "primeiro item" pode mudar enquanto a página carrega — por exemplo, o
 * Hero da Home busca seus dados de forma assíncrona e só monta seus botões
 * depois de outros blocos que já estavam no DOM (HomeShortcuts). Enquanto o
 * usuário ainda não tomou o controle (nenhuma tecla/clique desde a troca de
 * rota), o hook continua preferindo o item que hoje é o primeiro em ordem
 * DOM, mesmo que isso signifique mover o foco de novo quando algo anterior
 * termina de montar.
 *
 * Ao VOLTAR para uma página (Voltar do controle, history.back), o hook
 * restaura a rolagem e o foco de onde o usuário saiu, no lugar do primeiro
 * item. O ponto de saída é gravado quando o usuário aciona um item focável
 * (clique/Enter); o item é reencontrado pelo destino do link e, enquanto o
 * conteúdo assíncrono não chega, o foco automático fica suspenso.
 */
export function useAutoFocusMainContent(mainRef: RefObject<HTMLElement | null>) {
    const pathname = usePathname();
    const pathnameRef = useRef(pathname);

    // Records where the user was at the moment they activated something, which
    // is the moment they leave the page. Capture phase on window: it must run
    // before the click navigates and the page unmounts.
    useEffect(() => {
        const handleBackPopstate = () => markBackNavigation();

        const handleActivate = (event: Event) => {
            const main = mainRef.current;
            const target = event.target;
            if (!main || !(target instanceof Element) || !main.contains(target)) return;

            const focusable = target.closest<HTMLElement>('[data-focusable="true"]');
            if (!focusable) return;

            saveViewport(pathnameRef.current, main.scrollTop, getFocusKey(focusable, main));
        };

        window.addEventListener('popstate', handleBackPopstate);
        window.addEventListener('click', handleActivate, true);
        return () => {
            window.removeEventListener('popstate', handleBackPopstate);
            window.removeEventListener('click', handleActivate, true);
        };
    }, [mainRef]);

    useEffect(() => {
        pathnameRef.current = pathname;

        const main = mainRef.current;
        if (!main) return;

        const snapshot = consumeBackNavigation() ? getSnapshot(pathname) : undefined;
        let restoreKey = snapshot?.focusKey ?? null;

        if (!restoreKey && main.contains(document.activeElement)) return;

        let autoFocusedElement: HTMLElement | null = null;
        let userTookOver = false;

        const markUserTookOver = () => {
            userTookOver = true;
        };
        window.addEventListener('keydown', markUserTookOver, { once: true });
        window.addEventListener('pointerdown', markUserTookOver, { once: true });

        const restoreFocus = () => {
            if (!snapshot || !restoreKey) return;

            const target = findByFocusKey(restoreKey, main);
            if (!target) return;

            restoreKey = null;
            main.scrollTop = snapshot.scrollTop;
            target.focus();
            autoFocusedElement = target;
        };

        const focusFirst = () => {
            if (userTookOver) return;
            if (main.querySelector('[data-no-autofocus="true"]')) return;

            // Returning to a page: wait for the item the user left, never
            // steal focus to the first one in the meantime.
            if (restoreKey) {
                restoreFocus();
                return;
            }
            if (autoFocusedElement && snapshot) return;
            // A page can mark its primary action (e.g. "Watch") so it wins over
            // whatever comes first in DOM order (usually a "Back" button).
            const first =
                main.querySelector<HTMLElement>('[data-autofocus="true"][data-focusable="true"]') ??
                main.querySelector<HTMLElement>('[data-focusable="true"]');
            if (first && first !== autoFocusedElement) {
                first.focus();
                autoFocusedElement = first;
            }
        };

        focusFirst();

        // Conteúdo carregado de forma assíncrona (heróis, carrosséis) pode
        // ainda não ter renderizado seus itens focáveis, ou pode montar
        // depois de algo que já estava na tela — observa o DOM em vez de
        // desistir após a primeira tentativa.
        const observer = new MutationObserver(focusFirst);
        observer.observe(main, { childList: true, subtree: true });

        const timeout = setTimeout(() => observer.disconnect(), 5000);

        // The remembered item never showed up (removed, list changed): fall
        // back to the regular first-item focus.
        const restoreDeadline = setTimeout(() => {
            if (!restoreKey) return;
            restoreKey = null;
            focusFirst();
        }, RESTORE_DEADLINE_MS);

        return () => {
            observer.disconnect();
            clearTimeout(timeout);
            clearTimeout(restoreDeadline);
            window.removeEventListener('keydown', markUserTookOver);
            window.removeEventListener('pointerdown', markUserTookOver);
        };
    }, [pathname, mainRef]);
}
