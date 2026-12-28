window.addEventListener('pageshow', function(event) {
    const lastSearchQuery = sessionStorage.getItem('lastSearchQuery');
    const lastPageView = sessionStorage.getItem('lastPageView');

    if (lastPageView === 'searchResults' && lastSearchQuery) {
        document.getElementById('searchInput').value = lastSearchQuery;
        if (event.persisted) {
            openHomeSearch();
            document.getElementById('resultsArea').classList.remove('hidden');
            cancelSearchCandidates();
            const doubanArea = document.getElementById('doubanArea');
            if (doubanArea) doubanArea.classList.add('hidden');
        }
    } else if (event.persisted) {
        document.getElementById('resultsArea').classList.add('hidden');
    }

    // 从缓存恢复页面时刷新观看记录和收藏
    if (event.persisted) {
        hideLoading();
        renderContinueWatching();
        syncMineStats();
        const tab = sessionStorage.getItem('activeTab');
        if (tab === 'history') loadViewingHistory();
        if (tab === 'favorites') renderFavorites();
        if (tab === 'subscribe') renderSubscriptions();
    }
});

function initializeApp() {
    pruneVideoProgress();
    initAPICheckboxes();
    renderCustomAPIsList();
    updateSelectedApiCount();
    renderSearchHistory();

    const yellowFilterToggle = document.getElementById('yellowFilterToggle');
    if (yellowFilterToggle) {
        yellowFilterToggle.checked = localStorage.getItem('yellowFilterEnabled') === 'true';
    }

    const adFilterToggle = document.getElementById('adFilterToggle');
    if (adFilterToggle) {
        adFilterToggle.checked = localStorage.getItem(PLAYER_CONFIG.adFilteringStorage) !== 'false';
    }

    setupEventListeners();
    checkAdultAPIsSelected();

    if (typeof window.justReturnedFromPlayer === 'undefined') {
        window.justReturnedFromPlayer = false;
    }
    initDouban();

    const lastSearchQuery = sessionStorage.getItem('lastSearchQuery');
    const lastPageView = sessionStorage.getItem('lastPageView');
    const currentActiveTab = sessionStorage.getItem('activeTab') || 'home';

    if ((currentActiveTab === 'home' || currentActiveTab === 'search') && lastSearchQuery && lastPageView === 'searchResults') {
        navigateToTab('home');
        openHomeSearch();
        document.getElementById('searchInput').value = lastSearchQuery;
        if (!restoreSavedSearchResults()) search();
    }
    restorePlayerReturnPosition();
}

function whenTauriApiReady(callback) {
    if (tauriConstants.invoke || !isLikelyTauriEnvironment()) {
        callback();
        return;
    }
    let attempts = 0;
    const interval = setInterval(() => {
        attempts++;
        if (tauriConstants.invoke || attempts >= 50) {
            clearInterval(interval);
            callback();
        }
    }, 100);
}

document.addEventListener('DOMContentLoaded', function() {
    whenTauriApiReady(initializeApp);
});
