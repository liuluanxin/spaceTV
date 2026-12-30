let playerSources = [];
let playerSourcesSearched = false;
let playerSourcesLoading = null;

function readStoredList(key) {
    try {
        const list = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
}

function getPlayerSourceSite(sourceCode) {
    const code = String(sourceCode || '');
    if (code.startsWith('custom_')) {
        const custom = readStoredList('customAPIs')[parseInt(code.slice(7), 10)];
        return custom ? { name: custom.name, api: custom.url, detail: custom.detail || custom.url } : null;
    }
    const site = API_SITES[code];
    return site ? { name: site.name, api: site.api, detail: site.detail || site.api } : null;
}

function fetchPlayerSourceJson(url, timeoutSecs = 10) {
    if (!isSafeHttpUrl(url)) return Promise.reject(new Error('片源地址无效'));
    return executeApiRequest(url, { headers: API_CONFIG.search.headers, timeoutSecs });
}

function getCurrentPlayerSource() {
    const params = new URLSearchParams(window.location.search);
    const sourceCode = params.get('source_code') || '';
    const site = getPlayerSourceSite(sourceCode);
    return { sourceCode, vodId: params.get('id') || params.get('vod_id') || '', sourceName: params.get('source') || (site ? site.name : '') };
}

function normalizePlayerTitle(title) {
    return String(title || '').toLowerCase().replace(/[\s·:：,，.。!！?？'"“”‘’\-—_()（）\[\]【】《》]/g, '');
}

function renderPlayerSources() {
    const list = document.getElementById('playerSourceList');
    if (!list) return;
    const current = getCurrentPlayerSource();
    const buttons = playerSources.map((source, index) => {
        const on = source.sourceCode === current.sourceCode && String(source.vodId) === String(current.vodId);
        return `<button type="button" class="detail-source${on ? ' is-on' : ''}" data-player-source="${index}">${escapeHtml(source.sourceName || source.sourceCode)}</button>`;
    }).join('');
    const status = playerSourcesLoading ? '<span class="player-source-status">正在查找其他片源...</span>'
        : playerSources.length < 2 ? '<span class="player-source-status">没有找到其他片源</span>' : '';
    list.innerHTML = buttons + status;
}

function searchPlayerSources() {
    if (playerSourcesSearched || playerSourcesLoading) return playerSourcesLoading;
    let selected = readStoredList('selectedAPIs');
    if (!selected.length) selected = DEFAULT_SELECTED_APIS;
    const target = normalizePlayerTitle(currentVideoTitle);
    const pending = selected.filter(code => !playerSources.some(source => source.sourceCode === code));
    playerSourcesLoading = Promise.all(pending.map(async code => {
        const site = getPlayerSourceSite(code);
        if (!site || isUnavailableApi(code)) return;
        try {
            const data = await fetchPlayerSourceJson(site.api + API_CONFIG.search.path + encodeURIComponent(currentVideoTitle), 8);
            const match = ((data && data.list) || []).find(item => {
                if (normalizePlayerTitle(item.vod_name) !== target) return false;
                const episodes = parsePlayableEpisodes(item.vod_play_url, item.vod_play_from);
                return episodes.length && isHlsEpisodeUrl(episodes[0].url);
            });
            if (match) {
                playerSources.push({ sourceCode: code, vodId: String(match.vod_id), sourceName: site.name });
                renderPlayerSources();
            }
        } catch (e) { /* skip unavailable source */ }
    })).then(() => {
        playerSourcesSearched = true;
        playerSourcesLoading = null;
        localStorage.setItem('currentSources', JSON.stringify(playerSources));
        renderPlayerSources();
    });
    return playerSourcesLoading;
}

function openPlayerSources() {
    const panel = document.getElementById('playerSources');
    if (!panel) return;
    if (typeof window.exitPlaybackFullscreen === 'function' && document.body.classList.contains('dplayer-custom-fullscreen-mode')) {
        window.exitPlaybackFullscreen();
    }
    panel.hidden = false;
    searchPlayerSources();
    renderPlayerSources();
    panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function closePlayerSources() {
    const panel = document.getElementById('playerSources');
    if (!panel || panel.hidden) return false;
    panel.hidden = true;
    return true;
}

function togglePlayerSources() {
    if (!closePlayerSources()) openPlayerSources();
}

let playerSourceSwitching = false;

async function switchPlayerSource(source) {
    const current = getCurrentPlayerSource();
    if (playerSourceSwitching || (source.sourceCode === current.sourceCode && String(source.vodId) === String(current.vodId))) return;
    const site = getPlayerSourceSite(source.sourceCode);
    if (!site) return;
    playerSourceSwitching = true;
    showToast('正在切换到' + site.name, 'info');
    try {
        const data = await fetchPlayerSourceJson(site.detail + API_CONFIG.detail.path + encodeURIComponent(source.vodId), 15);
        const item = data && data.list && data.list[0];
        const episodes = item ? parsePlayableEpisodes(item.vod_play_url, item.vod_play_from) : [];
        if (!episodes.length) throw new Error('no episodes');
        const resumeAt = getResumePosition();
        saveCurrentProgress();
        if (dp && typeof dp.destroy === 'function') { dp.destroy(); dp = null; }
        const index = Math.min(currentEpisodeIndex, episodes.length - 1);
        currentEpisodes = episodes.map(ep => ep.url);
        currentEpisodeNames = episodes.map(ep => ep.name || '');
        localStorage.setItem('currentEpisodes', JSON.stringify(currentEpisodes));
        localStorage.setItem('currentEpisodeNames', JSON.stringify(currentEpisodeNames));
        const url = new URL(window.location.href);
        url.searchParams.set('source_code', source.sourceCode);
        url.searchParams.set('source', site.name);
        url.searchParams.set('id', source.vodId);
        window.history.replaceState(window.history.state, '', url);
        if (typeof syncModalFavoriteButton === 'function') syncModalFavoriteButton(currentVideoTitle, source.vodId, source.sourceCode);
        playEpisode(index, index === currentEpisodeIndex ? resumeAt : 0);
        renderPlayerSources();
    } catch (e) {
        showToast(site.name + '暂时不可用，请换一个片源', 'error');
    } finally {
        playerSourceSwitching = false;
    }
}

// 补取缺失的剧集名，并同步片源上新更新的剧集
async function refreshPlayerEpisodes() {
    const current = getCurrentPlayerSource();
    const site = getPlayerSourceSite(current.sourceCode);
    const fromHistory = sessionStorage.getItem('playerFromHistory') === '1';
    sessionStorage.removeItem('playerFromHistory');
    if (!fromHistory && currentEpisodeNames.length) return;
    if (!currentEpisodes.length || !site || !current.vodId || isUnavailableApi(current.sourceCode)) return;
    try {
        const data = await fetchPlayerSourceJson(site.detail + API_CONFIG.detail.path + encodeURIComponent(current.vodId));
        const item = data && data.list && data.list[0];
        const episodes = item ? parsePlayableEpisodes(item.vod_play_url, item.vod_play_from) : [];
        const latest = getCurrentPlayerSource();
        if (playerSourceSwitching || latest.sourceCode !== current.sourceCode || latest.vodId !== current.vodId) return;
        if (episodes.length < currentEpisodes.length) return;
        const sameTitle = normalizePlayerTitle(item.vod_name) === normalizePlayerTitle(currentVideoTitle);
        if (!sameTitle && !(episodes[currentEpisodeIndex] && episodes[currentEpisodeIndex].url === currentEpisodes[currentEpisodeIndex])) return;
        const added = episodes.length - currentEpisodes.length;
        if (!added && currentEpisodeNames.length) return;
        if (added && !isHlsEpisodeUrl(episodes[0].url) && isHlsEpisodeUrl(currentEpisodes[0])) return;
        if (added) {
            currentEpisodes = episodes.map(ep => ep.url);
            localStorage.setItem('currentEpisodes', JSON.stringify(currentEpisodes));
            updateEpisodeInfo();
            updateButtonStates();
            updateIntroSkipUi();
            showToast('已更新 ' + added + ' 集', 'info');
        }
        currentEpisodeNames = episodes.map(ep => ep.name || '');
        localStorage.setItem('currentEpisodeNames', JSON.stringify(currentEpisodeNames));
        renderEpisodes();
        const history = getViewingHistory();
        const entry = history[findHistoryItemIndex(history, { title: currentVideoTitle, vodId: current.vodId, sourceCode: current.sourceCode })];
        if (entry && historySourceCode(entry) === current.sourceCode && historyVodId(entry) === current.vodId) {
            entry.episodes = [...currentEpisodes];
            entry.episodeNames = [...currentEpisodeNames];
            localStorage.setItem('viewingHistory', JSON.stringify(history));
        }
    } catch (e) { /* keep the saved list */ }
}

function plainPlayerText(value) {
    if (!value) return '';
    const doc = new DOMParser().parseFromString(String(value), 'text/html');
    let text = doc.body.textContent || '';
    if (/&[a-z#0-9]+;/i.test(text)) text = new DOMParser().parseFromString(text, 'text/html').body.textContent || '';
    return text.replace(/\s+/g, ' ').trim();
}

function togglePlayerSynopsis() {
    const text = document.querySelector('#playerSynopsis .detail-synopsis');
    if (text) text.classList.toggle('is-open');
}

async function loadPlayerSynopsis() {
    const box = document.getElementById('playerSynopsis');
    const text = box && box.querySelector('.detail-synopsis');
    if (!box || !text) return;
    const current = getCurrentPlayerSource();
    const site = getPlayerSourceSite(current.sourceCode);
    if (!current.vodId || !site) {
        box.hidden = true;
        return;
    }
    const url = (site.detail || site.api) + API_CONFIG.detail.path + encodeURIComponent(current.vodId);
    try {
        const data = await fetchPlayerSourceJson(url, 15);
        const video = data && data.list && data.list[0];
        const synopsis = plainPlayerText(video && (video.vod_content || video.vod_blurb));
        text.textContent = synopsis || '暂无简介';
        text.classList.remove('is-open');
        box.hidden = false;
    } catch (error) {
        box.hidden = true;
    }
}

function initPlayerSources() {
    const current = getCurrentPlayerSource();
    playerSources = readStoredList('currentSources').filter(source => source && source.vodId && getPlayerSourceSite(source.sourceCode));
    if (current.sourceCode && current.vodId && !playerSources.some(source => source.sourceCode === current.sourceCode)) {
        playerSources.unshift(current);
    }
    const list = document.getElementById('playerSourceList');
    if (list) list.addEventListener('click', event => {
        const button = event.target.closest('[data-player-source]');
        if (button) switchPlayerSource(playerSources[Number(button.dataset.playerSource)]);
    });
    refreshPlayerEpisodes();
}
