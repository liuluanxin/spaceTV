(function () {
    function callGlobal(name, args) {
        const fn = window[name];
        if (typeof fn === 'function') {
            return fn.apply(window, args || []);
        }
        return undefined;
    }

    function openDiscoverRank(rank) {
        const ranks = {
            hot: { title: '热播榜', apiSort: 'recommend' },
            new: { title: '新片榜', apiSort: 'time' },
            rating: { title: '口碑榜', apiSort: 'rank' }
        };
        const config = ranks[rank];
        if (!config) return;
        callGlobal('openHomeSectionInLibrary', [{
            title: config.title,
            type: 'movie',
            apiTag: '热门',
            apiSort: config.apiSort,
            libraryType: '全部'
        }]);
    }

    function runAction(actionEl, event) {
        const action = actionEl.getAttribute('data-action');
        if (!action) return false;

        if (action === 'brandHome') {
            event.preventDefault();
            if (typeof closeHomeSearch === 'function') closeHomeSearch();
            callGlobal('navigateToTab', ['home']);
            return true;
        }
        if (action === 'navigateToTab') {
            callGlobal('navigateToTab', [actionEl.getAttribute('data-page') || 'home']);
            return true;
        }
        if (action === 'openMineSection') {
            callGlobal('openMineSection', [
                actionEl.getAttribute('data-section'),
                actionEl.getAttribute('data-title') || '设置'
            ]);
            return true;
        }
        if (action === 'openHomeShortcut') {
            callGlobal('openHomeShortcut', [actionEl.getAttribute('data-shortcut') || '']);
            return true;
        }
        if (action === 'openMineListFromHome') {
            callGlobal('openMineListFromHome', [actionEl.getAttribute('data-list') || 'history']);
            return true;
        }
        if (action === 'openDiscoverRank') {
            openDiscoverRank(actionEl.getAttribute('data-rank') || '');
            return true;
        }
        if (action === 'selectAllAPIs') {
            callGlobal('selectAllAPIs', [
                actionEl.getAttribute('data-checked') === 'true',
                actionEl.getAttribute('data-normal') === 'true'
            ]);
            return true;
        }
        if (action === 'navigatePreviousTab') {
            const previous = typeof getValidTabId === 'function'
                ? getValidTabId(sessionStorage.getItem('previousTab') || 'home')
                : 'home';
            callGlobal('navigateToTab', [previous]);
            return true;
        }
        if (action === 'selectEpisodeRange') {
            callGlobal('selectEpisodeRange', [Number(actionEl.getAttribute('data-start') || 1)]);
            return true;
        }
        if (action === 'chooseCastDevice') {
            callGlobal('chooseCastDevice', [actionEl.getAttribute('data-cast-id') || '']);
            return true;
        }
        if (action === 'playEpisode') {
            callGlobal('playEpisode', [Number(actionEl.getAttribute('data-index') || 0)]);
            return true;
        }
        if (action === 'toggleEpisodeOrder') {
            const sourceCode = actionEl.getAttribute('data-source');
            if (sourceCode) callGlobal('toggleEpisodeOrder', [sourceCode]);
            else callGlobal('toggleEpisodeOrder');
            return true;
        }
        if (action === 'editCustomApi' || action === 'removeCustomApi' || action === 'updateCustomApi') {
            callGlobal(action, [Number(actionEl.getAttribute('data-index') || 0)]);
            return true;
        }
        if (action === 'goHomeAndClosePlayer' || action === 'goBack') {
            callGlobal(action, [event]);
            return true;
        }
        if (
            action === 'play-episode' ||
            action === 'show-details' ||
            action === 'douban-watch' ||
            action === 'play-history' ||
            action === 'delete-history' ||
            action === 'delete-favorite' ||
            action === 'open-favorite' ||
            action === 'open-subscribe' ||
            action === 'delete-subscribe'
        ) {
            return false;
        }

        callGlobal(action);
        return true;
    }

    document.addEventListener('click', function (event) {
        const actionEl = event.target.closest('[data-action]');
        if (!actionEl) return;
        runAction(actionEl, event);
    });
})();
