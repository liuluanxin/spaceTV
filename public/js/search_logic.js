const SEARCH_BANNED_TYPES = ['伦理片','福利','里番动漫','门事件','萝莉少女','制服诱惑','国产传媒','cosplay','黑丝诱惑','无码','日本无码','有码','日本有码','SWAG','网红主播', '色情片','同性片','福利视频','福利片'];
let currentSearchRequestId = 0;

function filterSearchResults(results) {
    const yellowFilterEnabled = localStorage.getItem('yellowFilterEnabled') === 'true';
    if (!yellowFilterEnabled) return results;
    return results.filter(item => {
        const typeName = item.type_name || '';
        return !SEARCH_BANNED_TYPES.some(keyword => typeName.includes(keyword));
    });
}

async function fetchSearchJson(apiUrl) {
    const timeoutSecs = Math.floor((AGGREGATED_SEARCH_CONFIG && AGGREGATED_SEARCH_CONFIG.timeout) / 1000) || 8;
    return executeApiRequest(apiUrl, {
        headers: API_CONFIG.search.headers,
        timeoutSecs: timeoutSecs
    });
}

function saveSearchResults(results) {
    const compact = results.map(item => ({
        vod_id: item.vod_id,
        vod_name: item.vod_name,
        vod_pic: item.vod_pic,
        vod_year: item.vod_year,
        vod_remarks: item.vod_remarks,
        type_name: item.type_name,
        source_name: item.source_name,
        source_code: item.source_code,
        playable: isPlayableSearchItem(item)
    }));
    try {
        sessionStorage.setItem('lastSearchResults', JSON.stringify(compact));
    } catch (error) {
        console.warn('保存搜索结果失败:', error);
    }
}

let searchRenderTimer = null;

function scheduleSearchRender(results) {
    clearTimeout(searchRenderTimer);
    searchRenderTimer = setTimeout(function () {
        renderSearchResults(results);
    }, 160);
}

let searchResultGroups = [];

function normalizeSearchTitle(title) {
    return String(title || '').toLowerCase().replace(/[\s·:：,，.。!！?？'"“”‘’\-—_()（）\[\]【】《》]/g, '');
}

function getSearchRelevance(title, query) {
    const name = normalizeSearchTitle(title);
    const target = normalizeSearchTitle(query);
    if (!target || !name) return 0;
    if (name === target) return 1000;
    const coverage = target.length / Math.max(name.length, target.length);
    if (name.startsWith(target)) return 600 + coverage * 100;
    if (name.includes(target)) return 400 + coverage * 100;
    if (target.includes(name)) return 200 + (name.length / target.length) * 100;
    let hits = 0;
    for (const ch of new Set(target)) if (name.includes(ch)) hits++;
    return hits;
}

function isPlayableSearchItem(item) {
    if (item.playable !== undefined) return !!item.playable;
    if (!item.vod_play_url) return false;
    return /\.m3u8/i.test(item.vod_play_url);
}

// 同一部片合并成一条结果，并按匹配程度排序
function groupSearchResults(results, query) {
    const groups = new Map();
    results.forEach((item, order) => {
        const name = normalizeSearchTitle(item.vod_name);
        const year = /^\d{4}$/.test(String(item.vod_year || '')) ? String(item.vod_year) : '';
        let key = name + '|' + year;
        if (!groups.has(key)) {
            const sameName = Array.from(groups.keys()).find(k => k.startsWith(name + '|') && (!year || k === name + '|'));
            if (sameName) key = sameName;
        }
        if (!groups.has(key)) groups.set(key, { order, sources: [], score: getSearchRelevance(item.vod_name, query) });
        const group = groups.get(key);
        if (!group.sources.some(source => source.source_code === item.source_code)) group.sources.push(item);
    });
    return Array.from(groups.values()).map(group => {
        group.sources.sort((a, b) => isPlayableSearchItem(b) - isPlayableSearchItem(a));
        group.item = group.sources[0];
        const covers = Array.from(new Set(group.sources.map(source => source.vod_pic).filter(url => /^https?:\/\//i.test(String(url || '')))));
        group.cover = covers[0] || '';
        group.coverFallbacks = covers.slice(1, 4);
        return group;
    }).sort((a, b) => (b.score - a.score) || (b.sources.length - a.sources.length) || (a.order - b.order));
}

function getSearchGroupSources(vodId, sourceCode) {
    const group = searchResultGroups.find(entry => entry.sources.some(source => String(source.vod_id) === String(vodId) && source.source_code === sourceCode));
    return group ? group.sources : [];
}

function renderSearchResults(results, options) {
    const resultsDiv = document.getElementById('results');
    const searchResultsCount = document.getElementById('searchResultsCount');
    searchResultGroups = groupSearchResults(results, sessionStorage.getItem('lastSearchQuery') || '');
    if (searchResultsCount) searchResultsCount.textContent = String(searchResultGroups.length);
    if (!resultsDiv) return;

    if (!results.length) {
        const failed = options && options.failed;
        resultsDiv.innerHTML = `
            <div class="col-span-full text-center py-16">
                <svg class="mx-auto h-12 w-12 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                          d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <h3 class="mt-2 text-lg font-medium text-gray-400">${failed ? '搜索失败' : '没有找到匹配的结果'}</h3>
                <p class="mt-1 text-sm text-gray-500">${failed ? '片源暂时不可用，请稍后重试或更换数据源' : '请尝试其他关键词或更换数据源'}</p>
                ${failed ? '<button type="button" class="mine-action-btn search-retry-btn" data-action="search">重试</button>' : ''}
            </div>
        `;
        return;
    }

    resultsDiv.innerHTML = searchResultGroups.map(group => {
        const item = group.item;
        const safeId = item.vod_id ? String(item.vod_id).replace(/[^\w-]/g, '') : '';
        const safeName = escapeHtml(item.vod_name || '');
        const sourceCode = escapeHtml(item.source_code || '');
        const sourceLabel = group.sources.length > 1 ? `${item.source_name || ''} 等${group.sources.length}个片源` : (item.source_name || '');
        const sourceInfo = sourceLabel
            ? `<span class="bg-[#222] text-xs px-1.5 py-0.5 rounded-full">${escapeHtml(sourceLabel)}</span>`
            : '';
        const coverUrl = group.cover;
        const hasCover = !!coverUrl;
        return `
            <div class="card-hover bg-[#111] rounded-lg overflow-hidden cursor-pointer transition-all hover:scale-[1.02] h-full shadow-sm hover:shadow-md"
                 data-action="show-details"
                 data-vod-id="${escapeHtml(safeId)}"
                 data-vod-name="${safeName}"
                 data-source-code="${sourceCode}">
                <div class="flex h-full">
                    ${hasCover ? `
                    <div class="relative flex-shrink-0 search-card-img-container">
                        <img src="${(typeof doubanCoverCache !== 'undefined' && doubanCoverCache.get(coverUrl)) || 'image/nomedia.png?v=yuzhou1'}" data-cover-url="${escapeHtml(coverUrl)}"${group.coverFallbacks.length ? ` data-cover-fallbacks="${escapeHtml(JSON.stringify(group.coverFallbacks))}"` : ''} alt="${safeName}"
                             class="h-full w-full object-cover transition-transform hover:scale-110"
                             loading="lazy" referrerpolicy="no-referrer">
                        <div class="absolute inset-0 bg-gradient-to-r from-black/30 to-transparent"></div>
                    </div>` : ''}
                    <div class="p-2 flex flex-col flex-grow">
                        <div class="flex-grow">
                            <h3 class="font-semibold mb-2 break-words line-clamp-2 ${hasCover ? '' : 'text-center'}" title="${safeName}">${safeName}</h3>
                            <div class="flex flex-wrap ${hasCover ? '' : 'justify-center'} gap-1 mb-2">
                                ${item.type_name ? `<span class="text-xs py-0.5 px-1.5 rounded bg-opacity-20 bg-blue-500 text-blue-300">${escapeHtml(item.type_name)}</span>` : ''}
                                ${item.vod_year ? `<span class="text-xs py-0.5 px-1.5 rounded bg-opacity-20 bg-purple-500 text-purple-300">${escapeHtml(item.vod_year)}</span>` : ''}
                            </div>
                            <p class="text-gray-400 line-clamp-2 overflow-hidden ${hasCover ? '' : 'text-center'} mb-2">
                                ${escapeHtml(item.vod_remarks || '暂无介绍')}
                            </p>
                        </div>
                        <div class="flex justify-between items-center mt-1 pt-1 border-t border-gray-800">
                            ${sourceInfo ? `<div>${sourceInfo}</div>` : '<div></div>'}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    if (typeof hydrateCoverImages === 'function') {
        hydrateCoverImages(resultsDiv);
    } else {
        resultsDiv.querySelectorAll('img[data-cover-url]').forEach(img => {
            img.src = img.getAttribute('data-cover-url');
        });
    }
}

async function searchSource(apiId, query, options = {}) {
    let apiName;
    let apiBaseUrl;

    if (apiId.startsWith('custom_')) {
        const customIndex = apiId.replace('custom_', '');
        const customApi = (typeof getCustomApiInfo === 'function') ? getCustomApiInfo(customIndex) : null;
        if (!customApi) return [];
        apiBaseUrl = customApi.url;
        apiName = customApi.name;
    } else {
        if (!API_SITES[apiId]) return [];
        apiBaseUrl = API_SITES[apiId].api;
        apiName = API_SITES[apiId].name;
    }

    if (!isSafeHttpUrl(apiBaseUrl)) return [];

    const apiUrl = apiBaseUrl + API_CONFIG.search.path + encodeURIComponent(query);
    const data = await fetchSearchJson(apiUrl);
    if (!data || !data.list || !Array.isArray(data.list)) return [];

    const results = data.list.map(item => ({
        ...item,
        source_name: apiName,
        source_code: apiId,
        api_url: apiId.startsWith('custom_') ? apiBaseUrl : undefined
    }));

    const maxPages = options.firstPageOnly ? 1 : Math.min(API_CONFIG.search.maxPages || 2, 2);
    const pageCount = data.pagecount || 1;
    const pagesToFetch = Math.min(pageCount - 1, maxPages - 1);
    if (pagesToFetch > 0) {
        const additionalPages = await Promise.all(
            Array.from({ length: pagesToFetch }, (_, index) => index + 2).map(async page => {
                try {
                    const pageUrl = apiBaseUrl + API_CONFIG.search.pagePath
                        .replace('{query}', encodeURIComponent(query))
                        .replace('{page}', page);
                    const pageData = await fetchSearchJson(pageUrl);
                    if (!pageData || !Array.isArray(pageData.list)) return [];
                    return pageData.list.map(item => ({
                        ...item,
                        source_name: apiName,
                        source_code: apiId
                    }));
                } catch (error) {
                    console.warn(`API ${apiId} 第${page}页搜索失败:`, error);
                    return [];
                }
            })
        );
        additionalPages.forEach(pageResults => results.push(...pageResults));
    }

    return results;
}

async function search() {
    const query = document.getElementById('searchInput').value.trim().substring(0, (SECURITY_CONFIG && SECURITY_CONFIG.maxQueryLength) || 100);
    if (!query) {
        if (typeof openHomeSearch === 'function') openHomeSearch({ focus: true });
        if (typeof showToast === 'function') showToast('请输入搜索内容', 'info');
        return;
    }
    if (selectedAPIs.length === 0) {
        if (typeof showToast === 'function') showToast('请至少选择一个API源', 'warning');
        return;
    }

    const requestId = ++currentSearchRequestId;
    if (typeof saveSearchHistory === 'function') saveSearchHistory(query);
    sessionStorage.setItem('lastSearchQuery', query);
    sessionStorage.setItem('lastPageView', 'searchResults');
    sessionStorage.removeItem('lastSearchResults');
    if (typeof openHomeSearch === 'function') openHomeSearch();
    if (typeof showLoading === 'function') showLoading('正在搜索...');

    const resultsAreaEl = document.getElementById('resultsArea');
    if (resultsAreaEl) resultsAreaEl.classList.remove('hidden');
    cancelSearchCandidates();

    let allResults = [];
    let finishedCount = 0;
    let failedCount = 0;
    const resultsDiv = document.getElementById('results');
    if (resultsDiv) resultsDiv.innerHTML = '';
    const countEl = document.getElementById('searchResultsCount');
    if (countEl) countEl.textContent = '0';

    try {
        await Promise.all(selectedAPIs.map(async apiId => {
            try {
                const sourceResults = await searchSource(apiId, query);
                if (requestId !== currentSearchRequestId) return;
                if (sourceResults.length) {
                    allResults = allResults.concat(sourceResults);
                    const visibleResults = filterSearchResults(allResults);
                    scheduleSearchRender(visibleResults);
                    saveSearchResults(visibleResults);
                    if (typeof hideLoading === 'function') hideLoading();
                }
            } catch (error) {
                failedCount += 1;
                console.warn(`API ${apiId} 搜索失败:`, error);
            } finally {
                finishedCount += 1;
                if (requestId === currentSearchRequestId && finishedCount === selectedAPIs.length) {
                    clearTimeout(searchRenderTimer);
                    const visibleResults = filterSearchResults(allResults);
                    renderSearchResults(visibleResults, { failed: !visibleResults.length && failedCount === selectedAPIs.length });
                    saveSearchResults(visibleResults);
                    if (typeof hideLoading === 'function') hideLoading();
                }
            }
        }));
    } catch (error) {
        if (requestId !== currentSearchRequestId) return;
        console.error('搜索错误:', error);
        if (typeof showToast === 'function') showToast('搜索请求失败，请稍后重试', 'error');
        if (typeof hideLoading === 'function') hideLoading();
    }
}

let searchCandidateRequestId = 0;
let searchCandidateTimer = null;

function cancelSearchCandidates() {
    clearTimeout(searchCandidateTimer);
    searchCandidateRequestId++;
    hideSearchCandidates();
    setSearchHotVisible(false);
}

function hideSearchCandidates() {
    const box = document.getElementById('home-search-candidates');
    if (!box) return;
    box.classList.add('hidden');
    box.innerHTML = '';
}

function collectLocalSearchCandidates(query) {
    const normalized = String(query || '').trim().toLowerCase();
    const seen = new Set();
    const items = [];

    function addTitle(title, meta) {
        const safeTitle = String(title || '').trim();
        const key = safeTitle.toLowerCase();
        if (!safeTitle || seen.has(key)) return;
        if (normalized && !key.includes(normalized)) return;
        seen.add(key);
        items.push({ title: safeTitle, meta: meta || '本地记录' });
    }

    if (typeof getSearchHistory === 'function') {
        getSearchHistory().forEach(item => addTitle(item && item.text, '最近搜索'));
    }
    if (typeof getViewingHistory === 'function') {
        getViewingHistory().forEach(item => addTitle(item && item.title, '最近看过'));
    }
    return items;
}

async function fetchRemoteSearchCandidates(query) {
    const apiIds = Array.isArray(selectedAPIs) ? selectedAPIs.slice(0, 3) : [];
    const collected = [];
    await Promise.all(apiIds.map(async function(apiId) {
        try {
            let apiBaseUrl = '';
            let apiName = apiId;
            if (String(apiId).startsWith('custom_')) {
                const customApi = typeof getCustomApiInfo === 'function' ? getCustomApiInfo(String(apiId).replace('custom_', '')) : null;
                if (!customApi) return;
                apiBaseUrl = customApi.url;
                apiName = customApi.name;
            } else if (typeof API_SITES !== 'undefined' && API_SITES[apiId]) {
                apiBaseUrl = API_SITES[apiId].api;
                apiName = API_SITES[apiId].name;
            }
            if (!apiBaseUrl || (typeof isSafeHttpUrl === 'function' && !isSafeHttpUrl(apiBaseUrl))) return;
            const data = await fetchSearchJson(apiBaseUrl + API_CONFIG.search.path + encodeURIComponent(query));
            const list = filterSearchResults(data && Array.isArray(data.list) ? data.list : []);
            list.slice(0, 8).forEach(function(item) {
                if (!item || !item.vod_name) return;
                collected.push({
                    title: String(item.vod_name).trim(),
                    meta: [item.type_name, item.vod_year, apiName].filter(Boolean).join(' · ')
                });
            });
        } catch (error) {
            console.warn('搜索候选加载失败:', apiId, error);
        }
    }));
    return collected;
}

function renderSearchCandidates(items, query) {
    const box = document.getElementById('home-search-candidates');
    if (!box) return;
    if (!query) {
        hideSearchCandidates();
        return;
    }
    box.classList.remove('hidden');
    box.classList.toggle('is-recent', query === 'recent');
    if (!items.length) {
        box.innerHTML = '<div class="home-search-candidate-empty">没有找到相近片名，可以继续输入，或直接点搜索</div>';
        return;
    }
    box.innerHTML = items.map(function(item) {
        const title = typeof escapeHtml === 'function' ? escapeHtml(item.title) : item.title;
        const meta = typeof escapeHtml === 'function' ? escapeHtml(item.meta || '') : (item.meta || '');
        return '<button type="button" class="home-search-candidate" data-candidate-title="' + title + '" title="' + (meta || title) + '">' +
            '<span class="home-search-candidate-title">' + title + '</span>' +
            (meta ? '<span class="home-search-candidate-meta">' + meta + '</span>' : '') +
            '</button>';
    }).join('');
}

function mergeSearchCandidates(localItems, remoteItems) {
    const seen = new Set();
    const merged = [];
    localItems.concat(remoteItems).forEach(function(item) {
        const key = String(item.title || '').trim().toLowerCase();
        if (!key || seen.has(key)) return;
        seen.add(key);
        merged.push(item);
    });
    return merged.slice(0, 12);
}

async function updateSearchCandidates() {
    const input = document.getElementById('searchInput');
    const query = input ? input.value.trim().substring(0, (SECURITY_CONFIG && SECURITY_CONFIG.maxQueryLength) || 100) : '';
    const requestId = ++searchCandidateRequestId;
    setSearchHotVisible(!query);
    if (!query) {
        // 最近搜索已在上方单独显示
        const recentItems = collectLocalSearchCandidates('').filter(function(item) { return item.meta !== '最近搜索'; });
        if (recentItems.length) renderSearchCandidates(recentItems.slice(0, 8), 'recent');
        else hideSearchCandidates();
        return;
    }

    if (typeof openHomeSearch === 'function' && typeof isHomeSearchOpen === 'function' && !isHomeSearchOpen()) {
        openHomeSearch();
    }
    const resultsArea = document.getElementById('resultsArea');
    if (resultsArea && !resultsArea.classList.contains('hidden')) {
        currentSearchRequestId++;
        clearTimeout(searchRenderTimer);
        resultsArea.classList.add('hidden');
    }

    const localItems = collectLocalSearchCandidates(query);
    if (localItems.length) renderSearchCandidates(localItems, query);
    else {
        const box = document.getElementById('home-search-candidates');
        if (box) {
            box.classList.remove('hidden', 'is-recent');
            box.innerHTML = '<div class="home-search-candidate-empty">正在查找相关片名...</div>';
        }
    }
    const remoteItems = await fetchRemoteSearchCandidates(query);
    if (requestId !== searchCandidateRequestId) return;
    renderSearchCandidates(mergeSearchCandidates(localItems, remoteItems), query);
}

function scheduleSearchCandidates() {
    clearTimeout(searchCandidateTimer);
    searchCandidateTimer = setTimeout(function() {
        updateSearchCandidates();
    }, 280);
}

function bindSearchCandidateInput() {
    const input = document.getElementById('searchInput');
    const box = document.getElementById('home-search-candidates');
    if (input && input.dataset.candidateBound !== '1') {
        input.dataset.candidateBound = '1';
        input.addEventListener('input', scheduleSearchCandidates);
    }
    [box, document.getElementById('home-search-hot')].forEach(function(container) {
        if (!container || container.dataset.candidateBound === '1') return;
        container.dataset.candidateBound = '1';
        container.addEventListener('click', function(event) {
            const button = event.target.closest('[data-candidate-title]');
            if (!button) return;
            const title = button.getAttribute('data-candidate-title') || '';
            if (typeof fillAndSearch === 'function') fillAndSearch(title);
            else {
                const inputEl = document.getElementById('searchInput');
                if (inputEl) inputEl.value = title;
                search();
            }
        });
    });
}

const SEARCH_HOT_GROUPS = [
    { label: '电影', collection: 'movie_hot_gaia', tag: '电影', oldType: 'movie', oldTag: '热门' },
    { label: '电视剧', collection: 'tv_hot', tag: '电视剧', oldType: 'tv', oldTag: '热门' },
    { label: '综艺', collection: 'show_hot', tag: '综艺', oldType: 'tv', oldTag: '综艺' },
    { label: '动漫', collection: 'tv_animation', tag: '动画', oldType: 'tv', oldTag: '日本动画' }
];
const SEARCH_HOT_COUNT = 8;
let searchHotLoading = false;
let searchHotLoaded = false;

// 豆瓣近期热门榜
async function fetchRecentHotSubjects(collection) {
    const cacheKey = 'searchRecentHot_' + collection;
    try {
        const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
        if (cached && Date.now() - cached.timestamp < 10 * 60 * 1000) return cached.subjects;
    } catch (error) { /* ignore */ }
    if (typeof tauriConstants === 'undefined' || !tauriConstants.invoke) return [];
    try {
        const response = await tauriConstants.invoke('make_http_request', {
            options: {
                url: 'https://m.douban.com/rexxar/api/v2/subject_collection/' + collection + '/items?start=0&count=16',
                method: 'GET',
                headers: {
                    'User-Agent': typeof getRandomUserAgent === 'function' ? getRandomUserAgent() : navigator.userAgent,
                    'Referer': 'https://movie.douban.com/',
                    'Accept': 'application/json, text/plain, */*'
                },
                timeout_secs: 10
            }
        });
        if (!response || response.status < 200 || response.status >= 300) return [];
        const data = JSON.parse(response.body);
        const subjects = (data.subject_collection_items || [])
            .filter(function(item) { return item && item.title; })
            .map(function(item) { return { title: item.title }; });
        if (subjects.length) {
            sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), subjects: subjects }));
        }
        return subjects;
    } catch (error) {
        console.warn('近期热门加载失败:', collection, error);
        return [];
    }
}

async function fetchSearchHotTitles(group) {
    const titles = [];
    const add = function(data) {
        ((data && data.subjects) || []).forEach(function(item) {
            const title = String((item && item.title) || '').trim();
            if (title && !titles.includes(title)) titles.push(title);
        });
    };
    add({ subjects: await fetchRecentHotSubjects(group.collection) });
    const year = new Date().getFullYear();
    for (const y of [year, year - 1]) {
        if (titles.length >= SEARCH_HOT_COUNT) break;
        add(await fetchNewDoubanSearch({ tags: group.tag + ',' + y, sort: 'T', range: '0,10', start: '0' }));
    }
    if (titles.length < SEARCH_HOT_COUNT) {
        add(await fetchDoubanData('https://movie.douban.com/j/search_subjects?type=' + group.oldType +
            '&tag=' + encodeURIComponent(group.oldTag) + '&sort=recommend&page_limit=12&page_start=0'));
    }
    return titles;
}

async function loadSearchHot() {
    const box = document.getElementById('home-search-hot');
    if (!box || searchHotLoaded || searchHotLoading) return;
    if (typeof fetchNewDoubanSearch !== 'function' || typeof fetchDoubanData !== 'function') return;
    searchHotLoading = true;
    box.innerHTML = '<div class="home-search-candidate-empty">正在加载热门推荐...</div>';
    try {
        const groups = await Promise.all(SEARCH_HOT_GROUPS.map(async function(group) {
            try {
                return { label: group.label, titles: await fetchSearchHotTitles(group) };
            } catch (error) {
                console.warn('热门推荐加载失败:', group.label, error);
                return { label: group.label, titles: [] };
            }
        }));
        const seen = new Set();
        const filled = groups.map(function(group) {
            const titles = group.titles.filter(function(title) { return !seen.has(title); }).slice(0, SEARCH_HOT_COUNT);
            titles.forEach(function(title) { seen.add(title); });
            return { label: group.label, titles: titles };
        }).filter(function(group) { return group.titles.length; });
        box.innerHTML = filled.map(function(group) {
            return '<section class="home-search-hot-group">' +
                '<h3>热门' + group.label + '</h3>' +
                '<div class="home-search-hot-list">' +
                group.titles.map(function(title) {
                    const safe = escapeHtml(title);
                    return '<button type="button" class="home-search-hot-item" data-candidate-title="' + safe + '">' + safe + '</button>';
                }).join('') +
                '</div></section>';
        }).join('');
        searchHotLoaded = filled.length > 0;
    } finally {
        searchHotLoading = false;
    }
}

function setSearchHotVisible(visible) {
    const box = document.getElementById('home-search-hot');
    if (!box) return;
    const show = visible && localStorage.getItem('doubanEnabled') === 'true';
    box.classList.toggle('hidden', !show);
    if (show) loadSearchHot();
}

document.addEventListener('DOMContentLoaded', bindSearchCandidateInput);

function restoreSavedSearchResults() {
    const raw = sessionStorage.getItem('lastSearchResults');
    const query = sessionStorage.getItem('lastSearchQuery');
    if (!raw || !query || sessionStorage.getItem('lastPageView') !== 'searchResults') return false;
    try {
        const results = JSON.parse(raw);
        if (!Array.isArray(results)) return false;
        const input = document.getElementById('searchInput');
        const currentQuery = input ? input.value.trim() : '';
        if (currentQuery && currentQuery !== query) return false;
        if (input) input.value = query;
        cancelSearchCandidates();
        const resultsAreaEl = document.getElementById('resultsArea');
        if (resultsAreaEl) resultsAreaEl.classList.remove('hidden');
        renderSearchResults(results);
        return true;
    } catch (error) {
        return false;
    }
}
