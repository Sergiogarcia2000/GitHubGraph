import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { GraphApp } from '@/components/GraphApp';
import type { RepoId } from '@/types/git';
import {
  buildGraphTabUrl,
  isGraphTabUrl,
  parseGitHubRepoUrl,
} from '@/utils/github-url';
import '@/styles/graph.css';

const TAB_ITEM_ATTR = 'data-gbg-tab-item';
const TAB_LINK_ID = 'gbg-graph-tab-link';
const MOUNT_ROOT_ID = 'gbg-mount-root';
const HIDDEN_ATTR = 'data-gbg-hidden';

export default defineContentScript({
  matches: ['https://github.com/*/*'],
  runAt: 'document_idle',

  main() {
    let reactRoot: Root | null = null;
    let mountedRepoKey: string | null = null;
    let hiddenElements: Array<{ el: HTMLElement; prevDisplay: string }> = [];
    let isGraphActive = false;
    let lastObservedUrl = window.location.href;

    function getRepoNavList(): HTMLUListElement | null {
      return (
        document.querySelector<HTMLUListElement>(
          'nav[aria-label="Repository"] ul',
        ) ??
        document.querySelector<HTMLUListElement>('nav.js-repo-nav ul') ??
        document.querySelector<HTMLUListElement>(
          '#repository-container-header nav ul',
        )
      );
    }

    function getContentHost(): HTMLElement | null {
      return (
        document.querySelector<HTMLElement>('#repo-content-turbo-frame') ??
        document.querySelector<HTMLElement>('#repo-content-pjax-container') ??
        document.querySelector<HTMLElement>('.repository-content') ??
        document.querySelector<HTMLElement>('main')
      );
    }

    function setTabSelectedState(active: boolean) {
      const navList = getRepoNavList();
      if (!navList) return;

      const ourLink = navList.querySelector<HTMLAnchorElement>(`#${TAB_LINK_ID}`);
      if (!ourLink) return;

      const allNavLinks = Array.from(
        navList.querySelectorAll<HTMLAnchorElement>('a'),
      );

      if (active) {
        for (const link of allNavLinks) {
          if (link.id === TAB_LINK_ID) continue;
          if (link.getAttribute('aria-current') === 'page') {
            link.setAttribute('data-gbg-prev-current', 'page');
            link.removeAttribute('aria-current');
          }
          if (link.classList.contains('selected')) {
            link.setAttribute('data-gbg-prev-selected', 'true');
            link.classList.remove('selected');
          }
        }
        ourLink.setAttribute('aria-current', 'page');
        ourLink.classList.add('selected');
      } else {
        ourLink.removeAttribute('aria-current');
        ourLink.classList.remove('selected');
        for (const link of allNavLinks) {
          if (link.hasAttribute('data-gbg-prev-current')) {
            link.setAttribute('aria-current', 'page');
            link.removeAttribute('data-gbg-prev-current');
          }
          if (link.hasAttribute('data-gbg-prev-selected')) {
            link.classList.add('selected');
            link.removeAttribute('data-gbg-prev-selected');
          }
        }
      }
    }

    function unmountGraphView() {
      if (reactRoot) {
        reactRoot.unmount();
        reactRoot = null;
      }
      mountedRepoKey = null;

      const existingMount = document.getElementById(MOUNT_ROOT_ID);
      if (existingMount) {
        existingMount.remove();
      }

      for (const { el, prevDisplay } of hiddenElements) {
        if (el.isConnected) {
          el.style.display = prevDisplay;
          el.removeAttribute(HIDDEN_ATTR);
        }
      }
      hiddenElements = [];

      if (isGraphActive) {
        isGraphActive = false;
        setTabSelectedState(false);
      }
    }

    function mountGraphView(repo: RepoId) {
      const repoKey = `${repo.owner}/${repo.repo}`;
      const existingMount = document.getElementById(MOUNT_ROOT_ID);

      if (
        isGraphActive &&
        mountedRepoKey === repoKey &&
        existingMount?.isConnected
      ) {
        setTabSelectedState(true);
        return;
      }

      unmountGraphView();

      const host = getContentHost();
      if (!host) return;

      // Hide native repo content children while keeping repo header & nav intact
      const children = Array.from(host.children) as HTMLElement[];
      hiddenElements = [];
      for (const child of children) {
        if (
          child.id === MOUNT_ROOT_ID ||
          child.id === 'repository-container-header' ||
          child.querySelector('nav[aria-label="Repository"]')
        ) {
          continue;
        }
        hiddenElements.push({ el: child, prevDisplay: child.style.display });
        child.style.display = 'none';
        child.setAttribute(HIDDEN_ATTR, 'true');
      }

      const mountEl = document.createElement('div');
      mountEl.id = MOUNT_ROOT_ID;
      mountEl.className = 'gbg-root';
      host.appendChild(mountEl);

      reactRoot = createRoot(mountEl);
      reactRoot.render(
        <React.StrictMode>
          <GraphApp repo={repo} />
        </React.StrictMode>,
      );

      mountedRepoKey = repoKey;
      isGraphActive = true;
      setTabSelectedState(true);
    }

    function activateGraphTab(repo: RepoId) {
      const targetUrl = buildGraphTabUrl(repo);
      if (window.location.href !== targetUrl) {
        window.history.pushState({ gbgGraph: true }, '', targetUrl);
        lastObservedUrl = window.location.href;
      }
      mountGraphView(repo);
    }

    function findTemplateNavItem(
      navList: HTMLUListElement,
    ): { li: HTMLLIElement; a: HTMLAnchorElement } | null {
      for (const child of Array.from(navList.children)) {
        if (!(child instanceof HTMLLIElement)) continue;
        if (child.hasAttribute(TAB_ITEM_ATTR)) continue;
        if (child.getAttribute('role') === 'presentation') continue;
        const anchor = child.querySelector<HTMLAnchorElement>('a[href]');
        if (anchor) {
          return { li: child, a: anchor };
        }
      }
      return null;
    }

    function ensureTabInjected(repo: RepoId) {
      const navList = getRepoNavList();
      if (!navList) return;

      const href = buildGraphTabUrl(repo);
      const existingLi = navList.querySelector<HTMLLIElement>(
        `[${TAB_ITEM_ATTR}]`,
      );
      if (existingLi) {
        const link = existingLi.querySelector<HTMLAnchorElement>(
          `#${TAB_LINK_ID}`,
        );
        if (link && link.getAttribute('href') !== href) {
          link.setAttribute('href', href);
        }
        return;
      }

      const template = findTemplateNavItem(navList);

      const li = document.createElement('li');
      li.setAttribute(TAB_ITEM_ATTR, 'true');
      li.className = template ? template.li.className : 'd-inline-flex';

      const a = document.createElement('a');
      a.id = TAB_LINK_ID;
      a.href = href;
      a.className = template
        ? template.a.className
            .replace(/\bselected\b/g, '')
            .replace(/\bjs-responsive-underlinenav-item\b/g, '')
            .trim()
        : 'UnderlineNav-item no-wrap';
      a.setAttribute('data-tab-item', 'gbg-graph-tab');
      a.setAttribute('data-turbo', 'false');
      a.style.cursor = 'pointer';

      // Match GitHub's Primer React UnderlineNav structure (also works with legacy UnderlineNav)
      const iconSpan = document.createElement('span');
      iconSpan.setAttribute('data-component', 'icon');
      iconSpan.style.display = 'inline-flex';
      iconSpan.style.alignItems = 'center';

      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('data-component', 'Octicon');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      svg.setAttribute('height', '16');
      svg.setAttribute('width', '16');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('class', 'octicon UnderlineNav-octicon');
      svg.setAttribute('fill', 'currentColor');

      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute(
        'd',
        'M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.493 2.493 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Zm-6 0a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Zm8.25-.75a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z',
      );
      svg.appendChild(path);
      iconSpan.appendChild(svg);

      const labelSpan = document.createElement('span');
      labelSpan.setAttribute('data-component', 'text');
      labelSpan.setAttribute('data-content', 'Graph');
      labelSpan.textContent = 'Graph';

      a.appendChild(iconSpan);
      a.appendChild(labelSpan);

      a.addEventListener('click', (e) => {
        // Allow Ctrl/Cmd/Shift/Middle click to open in a new tab normally
        if (
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey ||
          e.button !== 0
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const currentRepo = parseGitHubRepoUrl(window.location.href);
        if (currentRepo) {
          activateGraphTab(currentRepo);
        }
      });

      li.appendChild(a);
      navList.appendChild(li);

      if (isGraphActive) {
        setTabSelectedState(true);
      }
    }

    function syncPage() {
      lastObservedUrl = window.location.href;
      const repo = parseGitHubRepoUrl(window.location.href);
      if (!repo) {
        unmountGraphView();
        return;
      }

      ensureTabInjected(repo);

      if (isGraphTabUrl(window.location.href)) {
        mountGraphView(repo);
      } else if (isGraphActive) {
        unmountGraphView();
      }
    }

    // Intercept clicks on other repo tabs while Graph is active so native content restores smoothly
    document.addEventListener(
      'click',
      (e) => {
        if (!isGraphActive) return;
        const target = e.target as HTMLElement | null;
        const link = target?.closest<HTMLAnchorElement>(
          'nav[aria-label="Repository"] a, #repository-container-header a',
        );
        if (!link || link.id === TAB_LINK_ID) return;
        unmountGraphView();
      },
      true,
    );

    // Handle GitHub Turbo, React Router, and browser history transitions
    window.addEventListener('popstate', syncPage);
    document.addEventListener('turbo:load', syncPage);
    document.addEventListener('turbo:render', syncPage);
    document.addEventListener('pjax:end', syncPage);

    // Lightweight throttled observer for React-rendered nav bars & SPA URL changes
    let rafPending = false;
    const observer = new MutationObserver(() => {
      if (rafPending) return;
      rafPending = true;
      window.requestAnimationFrame(() => {
        rafPending = false;
        if (window.location.href !== lastObservedUrl) {
          syncPage();
          return;
        }
        const repo = parseGitHubRepoUrl(window.location.href);
        if (repo) {
          ensureTabInjected(repo);
          if (
            isGraphTabUrl(window.location.href) &&
            !document.getElementById(MOUNT_ROOT_ID)
          ) {
            mountGraphView(repo);
          }
        }
      });
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    syncPage();
  },
});
