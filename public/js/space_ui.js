function closeLibraryFilterSheet() {
    const sheet = document.getElementById('library-filter-sheet');
    if (!sheet) return;
    sheet.classList.add('hidden');
    sheet.hidden = true;
}

function persistLibraryFilterState() {
    if (typeof saveFilterPageState === 'function') saveFilterPageState();
    if (window.libraryActiveType) sessionStorage.setItem('libraryActiveType', window.libraryActiveType);
}

function libraryBaseTheme(typeName) {
    return ({ '综艺': '综艺', '动漫': '动画', '短剧': '短剧' })[typeName] || '热门';
}

function libraryPillLabel(value, fallback) {
    const values = splitLibraryValues(value);
    if (!values.length) return fallback;
    return values.length > 1 ? values[0] + ' +' + (values.length - 1) : values[0];
}

function renderLibraryChrome() {
    const tabs = document.getElementById('library-type-tabs');
    const pills = document.getElementById('library-filter-pills');
    if (!tabs || !pills) return;
    const typeOptions = getSelectedLibraryChannels();
    let activeType = window.libraryActiveType || sessionStorage.getItem('libraryActiveType') || '';
    if (!LIBRARY_CHANNEL_CATALOG.includes(activeType)) {
        activeType = '全部';
        const theme = window.currentOldApiFilters && window.currentOldApiFilters.selectedTheme;
        const content = window.currentOldApiFilters && window.currentOldApiFilters.selectedContentType;
        if (theme === '综艺') activeType = '综艺';
        else if (theme === '动画' || theme === '日本动画') activeType = '动漫';
        else if (theme === '短剧') activeType = '短剧';
        else if (content === '电视剧') activeType = '电视剧';
        else if (content === '电影') activeType = '电影';
    }
    // 从首页跳进来的频道即使没勾选，也临时显示出来
    const visibleTypes = typeOptions.includes(activeType) ? typeOptions : typeOptions.concat(activeType);
    window.libraryActiveType = activeType;
    const scrollLeft = tabs.scrollLeft;
    tabs.innerHTML = visibleTypes.map(function (name) {
        return '<button type="button" role="tab" aria-selected="' + (name === activeType ? 'true' : 'false') + '" class="' + (name === activeType ? 'is-on' : '') + '" data-library-type="' + name + '">' + name + '</button>';
    }).join('');
    tabs.scrollLeft = scrollLeft;
    const activeTab = tabs.querySelector('.is-on');
    if (activeTab && tabs.clientWidth && tabs.scrollWidth > tabs.clientWidth) {
        const left = activeTab.offsetLeft;
        const right = left + activeTab.offsetWidth;
        if (left < tabs.scrollLeft) tabs.scrollLeft = Math.max(0, left - 12);
        else if (right > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = right - tabs.clientWidth + 12;
    }
    if (typeof bindHomeCategoryScroll === 'function') bindHomeCategoryScroll(tabs);

    const old = window.currentOldApiFilters || {};
    const oldGenre = old.selectedTheme && !['热门', libraryBaseTheme(activeType)].includes(old.selectedTheme) ? old.selectedTheme : '';
    const pillDefs = [
        { key: 'region', label: libraryPillLabel(old.selectedRegion, '地区') },
        { key: 'genre', label: libraryPillLabel(oldGenre, '类型') },
        { key: 'year', label: libraryPillLabel(old.selectedYear, '年份') },
        { key: 'rating', label: (old.selectedRating || '评分') },
        { key: 'sort', label: ({ recommend: '排序', time: '最新', rank: '评分最高' }[old.sort] || '排序') }
    ];
    // 短剧来自片源分类，只支持按年份筛选
    const extraChannel = LIBRARY_EXTRA_CHANNELS[activeType];
    const visiblePills = extraChannel
        ? pillDefs.filter(function (pill) { return extraChannel.pills.includes(pill.key); })
        : activeType === '短剧' ? pillDefs.filter(function (pill) { return pill.key === 'year'; }) : pillDefs;
    pills.innerHTML = visiblePills.map(function (pill) {
        const on = !['地区', '类型', '年份', '评分', '排序'].includes(pill.label);
        return '<button type="button" class="' + (on ? 'is-on' : '') + '" data-library-pill="' + pill.key + '">' + pill.label + '</button>';
    }).join('');

    tabs.onclick = function (event) {
        const button = event.target.closest('[data-library-type]');
        if (!button) return;
        closeLibraryFilterSheet();
        applyLibraryType(button.getAttribute('data-library-type'));
    };
    pills.onclick = function (event) {
        const button = event.target.closest('[data-library-pill]');
        if (!button) return;
        openLibraryFilterSheet(button.getAttribute('data-library-pill'));
    };
}

function ensureLibraryChannel() {
    const selected = getSelectedLibraryChannels();
    const active = window.libraryActiveType || sessionStorage.getItem('libraryActiveType') || '全部';
    if (selected.includes(active)) {
        window.libraryChannelNeedsReset = false;
        return;
    }
    if (!window.libraryChannelNeedsReset && window.libraryJumpChannel === active) return;
    window.libraryChannelNeedsReset = false;
    closeLibraryFilterSheet();
    applyLibraryType(selected[0]);
}

function renderLibraryChannelSettings() {
    const box = document.getElementById('libraryChannelSettings');
    if (!box) return;
    const selected = getSelectedLibraryChannels();
    box.innerHTML = LIBRARY_CHANNEL_GROUPS.map(function (group) {
        return '<div class="home-section-group"><div class="home-section-group-title">' + group.label + '</div>' +
            group.items.map(function (name) {
                return '<label class="home-section-option"><span>' + name + '</span>' +
                    '<div class="relative inline-block w-12 align-middle select-none">' +
                    '<input type="checkbox" class="home-section-toggle opacity-0 absolute w-full h-full cursor-pointer z-10" data-library-channel="' + name + '"' + (selected.includes(name) ? ' checked' : '') + '>' +
                    '<div class="toggle-bg bg-[#333] w-12 h-6 rounded-full"></div>' +
                    '<div class="toggle-dot absolute w-5 h-5 bg-white rounded-full top-0.5 left-0.5"></div>' +
                    '</div></label>';
            }).join('') + '</div>';
    }).join('');
    if (box.dataset.bound === '1') return;
    box.dataset.bound = '1';
    box.addEventListener('change', function (event) {
        const input = event.target.closest('[data-library-channel]');
        if (!input) return;
        const names = Array.from(box.querySelectorAll('[data-library-channel]:checked'), function (el) { return el.dataset.libraryChannel; });
        if (!names.length) {
            input.checked = true;
            if (typeof showToast === 'function') showToast('至少保留一个片库频道', 'warning');
            return;
        }
        saveSelectedLibraryChannels(names);
    });
    const reset = document.getElementById('resetLibraryChannels');
    if (reset) reset.addEventListener('click', function () {
        saveSelectedLibraryChannels(DEFAULT_LIBRARY_CHANNELS);
        renderLibraryChannelSettings();
        if (typeof showToast === 'function') showToast('已恢复默认片库频道', 'success');
    });
}

function applyLibraryType(typeName) {
    const nextType = typeName || '全部';
    const changed = (window.libraryActiveType || sessionStorage.getItem('libraryActiveType') || '') !== nextType;
    window.libraryJumpChannel = '';
    window.libraryActiveType = nextType;
    const extraChannel = LIBRARY_EXTRA_CHANNELS[nextType];
    const filters = window.currentOldApiFilters;
    if (nextType === '电视剧' || (extraChannel && extraChannel.kind === 'tv')) {
        filters.selectedContentType = '电视剧';
        filters.selectedTheme = '热门';
    } else {
        filters.selectedContentType = '电影';
        filters.selectedTheme = libraryBaseTheme(nextType);
    }
    if (changed) {
        filters.selectedRegion = '';
        filters.selectedYear = '';
        filters.selectedRating = '';
        filters.sort = (LIBRARY_DEFAULT_FILTERS && LIBRARY_DEFAULT_FILTERS.sort) || 'recommend';
    }
    window.currentOldApiFilters = normalizeLibraryFilters(filters);
    persistLibraryFilterState();
    applyOldApiFilters();
    renderLibraryChrome();
}

function openLibraryFilterSheet(kind) {
    const sheet = document.getElementById('library-filter-sheet');
    const title = document.getElementById('library-filter-sheet-title');
    const opts = document.getElementById('library-filter-sheet-opts');
    if (!sheet || !title || !opts) return;
    let options = [];
    let current = '';
    const old = window.currentOldApiFilters || {};
    if (kind === 'region') {
        title.textContent = '地区';
        options = ['全部'].concat(LIBRARY_REGIONS);
        current = old.selectedRegion || '全部';
        current = splitLibraryValues(current).map(function (item) { return LIBRARY_REGION_ALIASES[item] || item; }).join(',');
    } else if (kind === 'genre') {
        title.textContent = '类型';
        options = ['全部'].concat(window.libraryActiveType === '综艺' ? LIBRARY_SHOW_GENRES : LIBRARY_GENRES);
        current = old.selectedTheme || '全部';
        if (current === '热门' || current === libraryBaseTheme(window.libraryActiveType)) current = '全部';
    } else if (kind === 'year') {
        title.textContent = '年份';
        options = ['全部'].concat(getLibraryYears());
        current = old.selectedYear || '全部';
    } else if (kind === 'rating') {
        title.textContent = '评分';
        options = ['全部'].concat(LIBRARY_RATINGS);
        current = old.selectedRating || '全部';
    } else {
        title.textContent = '排序';
        options = ['综合', '最新', '评分最高'];
        current = ({ recommend: '综合', time: '最新', rank: '评分最高' }[old.sort] || '综合');
    }
    const foot = document.getElementById('library-filter-sheet-foot');
    const multi = ['region', 'genre', 'year'].includes(kind);
    if (foot) {
        foot.hidden = !multi;
        foot.classList.toggle('hidden', !multi);
    }
    if (multi) {
        const initial = splitLibraryValues(current).filter(function (item) { return item !== '全部' && options.includes(item); });
        let draft = initial.slice(0, LIBRARY_MULTI_LIMIT);
        let cleared = false;
        opts.innerHTML = options.map(function (name) {
            return '<button type="button" data-library-opt="' + name + '">' + name + '</button>';
        }).join('');
        const render = function () {
            opts.querySelectorAll('[data-library-opt]').forEach(function (button) {
                const name = button.getAttribute('data-library-opt');
                const on = name === '全部' ? !draft.length : draft.includes(name);
                button.classList.toggle('is-on', on);
                button.setAttribute('aria-pressed', String(on));
            });
        };
        render();
        opts.onclick = function (event) {
            const button = event.target.closest('[data-library-opt]');
            if (!button) return;
            const name = button.getAttribute('data-library-opt');
            if (name === '全部') { draft = []; cleared = true; }
            else if (draft.includes(name)) draft = draft.filter(function (item) { return item !== name; });
            else if (draft.length >= LIBRARY_MULTI_LIMIT) {
                if (typeof showToast === 'function') showToast('最多选择 ' + LIBRARY_MULTI_LIMIT + ' 项', 'warning');
                return;
            } else draft.push(name);
            render();
        };
        const confirm = document.getElementById('library-filter-sheet-confirm');
        if (confirm) confirm.onclick = function () {
            const value = draft.join(',');
            if (value !== initial.join(',') || (cleared && !value && current !== '全部' && !initial.length)) applyLibraryFilter(kind, value || '全部');
            closeLibraryFilterSheet();
        };
    } else {
        opts.innerHTML = options.map(function (name) {
            return '<button type="button" class="' + (name === current ? 'is-on' : '') + '" data-library-opt="' + name + '">' + name + '</button>';
        }).join('');
        opts.onclick = function (event) {
            const button = event.target.closest('[data-library-opt]');
            if (!button) return;
            applyLibraryFilter(kind, button.getAttribute('data-library-opt'));
            closeLibraryFilterSheet();
        };
    }
    sheet.hidden = false;
    sheet.classList.remove('hidden');
}

function applyLibraryFilter(kind, value) {
    const filters = window.currentOldApiFilters;
    const next = value === '全部' ? '' : value;
    if (kind === 'region') filters.selectedRegion = next;
    else if (kind === 'genre') filters.selectedTheme = next || libraryBaseTheme(window.libraryActiveType);
    else if (kind === 'year') filters.selectedYear = next;
    else if (kind === 'rating') filters.selectedRating = next;
    else if (kind === 'sort') filters.sort = value === '最新' ? 'time' : value === '评分最高' ? 'rank' : 'recommend';
    persistLibraryFilterState();
    applyOldApiFilters();
    renderLibraryChrome();
}

function openMineSection(sectionId, title) {
    const home = document.getElementById('mine-home');
    const panel = document.getElementById('mine-panel');
    const titleEl = document.getElementById('mine-panel-title');
    if (!home || !panel) return;
    home.classList.add('hidden');
    panel.classList.remove('hidden');
    if (titleEl) titleEl.textContent = title || '设置';
    document.querySelectorAll('.mine-section').forEach(function (section) {
        section.classList.toggle('is-on', section.id === sectionId);
    });
    window.scrollTo(0, 0);
}

function closeMineSection() {
    const home = document.getElementById('mine-home');
    const panel = document.getElementById('mine-panel');
    if (!home || !panel || panel.classList.contains('hidden')) return false;
    panel.classList.add('hidden');
    home.classList.remove('hidden');
    document.querySelectorAll('.mine-section').forEach(function (section) {
        section.classList.remove('is-on');
    });
    return true;
}

function cleanSubscriptionTitle(item) {
    const title = String(item.title || '').trim();
    const sourceName = typeof getDetailSourceName === 'function' ? getDetailSourceName(item.sourceCode || '') : '';
    const suffix = sourceName ? ' (' + sourceName + ')' : '';
    return suffix && title.endsWith(suffix) ? title.slice(0, -suffix.length).trim() : title;
}

function getSubscriptions() {
    try {
        const items = JSON.parse(localStorage.getItem('videoSubscriptions') || '[]');
        if (!Array.isArray(items)) return [];
        const list = [];
        items.filter(Boolean).forEach(function (item) {
            const entry = Object.assign({}, item, { title: cleanSubscriptionTitle(item) });
            if (!list.some(function (other) { return favoriteItemsMatch(other, entry); })) list.push(entry);
        });
        return list;
    } catch (error) {
        return [];
    }
}

function saveSubscriptions(items) {
    localStorage.setItem('videoSubscriptions', JSON.stringify(items));
    syncSubscriptionBadge(items);
}

function getCurrentSubscribeTarget(title) {
    return {
        title: title || '',
        vodId: window.currentDetailId || '',
        sourceCode: window.currentDetailSourceCode || ''
    };
}

// 同一部片换了片源也算同一条追剧
function subscriptionItemsMatch(left, right) {
    return favoriteItemsMatch(left, right);
}

function isSubscribedItem(target) {
    return getSubscriptions().some(function (item) { return subscriptionItemsMatch(item, target); });
}

function getCurrentDetailTitle() {
    return (window.currentDetailInfo && window.currentDetailInfo.title) || '';
}

function syncModalSubscribeButton(title) {
    const button = document.getElementById('modalSubscribeBtn');
    if (!button) return;
    const target = getCurrentSubscribeTarget(title);
    const active = !!(title && isSubscribedItem(target));
    button.textContent = active ? '已追剧' : '追剧';
    button.classList.toggle('is-active', active);
    button.dataset.title = title || '';
}

function toggleCurrentSubscribe() {
    const title = getCurrentDetailTitle();
    if (!title) return;
    const target = getCurrentSubscribeTarget(title);
    const info = window.currentDetailInfo || {};
    const items = getSubscriptions();
    const index = items.findIndex(function (item) { return subscriptionItemsMatch(item, target); });
    if (index >= 0) {
        items.splice(index, 1);
        if (typeof showToast === 'function') showToast('已取消追剧', 'info');
    } else {
        items.unshift({
            title: title, vodId: target.vodId, sourceCode: target.sourceCode, addedAt: Date.now(),
            cover: info.cover || '', remarks: info.remarks || '',
            episodeCount: info.episodeCount || 0, seenCount: info.episodeCount || 0
        });
        if (typeof showToast === 'function') showToast('已加入追剧', 'success');
    }
    saveSubscriptions(items);
    syncModalSubscribeButton(title);
    renderSubscriptions();
}

function getSubscriptionNewCount(item) {
    const total = Number(item.episodeCount) || 0;
    const seen = Number(item.seenCount) || total;
    return Math.max(0, total - seen);
}

function syncSubscriptionBadge(items) {
    const row = document.querySelector('.mine-row[data-page="subscribe"] span');
    if (!row) return;
    const count = (items || getSubscriptions()).filter(function (item) { return getSubscriptionNewCount(item) > 0; }).length;
    row.innerHTML = '追剧列表' + (count ? '<em class="subscribe-badge">' + count + ' 部有更新</em>' : '');
}

function updateSubscriptionFromDetail(item, detail) {
    const count = parsePlayableEpisodes(detail.vod_play_url, detail.vod_play_from).length;
    if (isSafeHttpUrl(detail.vod_pic)) item.cover = detail.vod_pic;
    item.remarks = toPlainDetailText(detail.vod_remarks);
    if (count) {
        if (!item.seenCount) item.seenCount = item.episodeCount || count;
        item.episodeCount = count;
    }
    item.checkedAt = Date.now();
}

let subscriptionCheckRunning = false;

async function checkSubscriptionUpdates(force) {
    if (subscriptionCheckRunning || typeof fetchVideoDetail !== 'function') return;
    const due = getSubscriptions().filter(function (item) {
        return item.vodId && item.sourceCode && !isUnavailableApi(item.sourceCode) &&
            (force || Date.now() - (Number(item.checkedAt) || 0) > 30 * 60 * 1000);
    });
    if (!due.length) return;
    subscriptionCheckRunning = true;
    try {
        const results = await Promise.all(due.map(function (item) {
            return fetchVideoDetail(item.vodId, item.sourceCode).then(function (detail) { return { item: item, detail: detail }; }).catch(function () { return null; });
        }));
        const items = getSubscriptions();
        results.forEach(function (result) {
            if (!result || !result.detail) return;
            const target = items.find(function (item) { return mediaItemsMatch(item, result.item); });
            if (target) updateSubscriptionFromDetail(target, result.detail);
        });
        saveSubscriptions(items);
        const page = document.getElementById('page-subscribe');
        if (page && !page.classList.contains('hidden')) renderSubscriptions();
    } finally {
        subscriptionCheckRunning = false;
    }
}

function markSubscriptionSeen() {
    const info = window.currentDetailInfo;
    if (!info || !info.episodeCount) return;
    const target = getCurrentSubscribeTarget(info.title);
    const items = getSubscriptions();
    const item = items.find(function (entry) { return subscriptionItemsMatch(entry, target); });
    if (!item) return;
    if (!mediaItemsMatch(item, target)) {
        // 换了片源时沿用原来的追剧片源，只清掉更新提示
        if (!getSubscriptionNewCount(item)) return;
        item.seenCount = item.episodeCount;
        saveSubscriptions(items);
        renderSubscriptions();
        return;
    }
    item.episodeCount = info.episodeCount;
    item.seenCount = info.episodeCount;
    item.remarks = info.remarks || item.remarks || '';
    item.cover = info.cover || item.cover || '';
    item.checkedAt = Date.now();
    saveSubscriptions(items);
    renderSubscriptions();
}

function renderSubscriptions() {
    const listEl = document.getElementById('subscribeList');
    if (!listEl) return;
    const items = getSubscriptions();
    syncSubscriptionBadge(items);
    if (!items.length) {
        listEl.innerHTML = '<div class="text-center text-gray-500 py-8">还没有追剧内容。</div>';
        return;
    }
    const history = typeof getViewingHistory === 'function' ? getViewingHistory() : [];
    items.sort(function (a, b) { return (getSubscriptionNewCount(b) > 0) - (getSubscriptionNewCount(a) > 0); });
    listEl.innerHTML = items.map(function (item) {
        const safeTitle = escapeHtml(item.title || '');
        const attrs = ' data-title="' + safeTitle + '" data-vod-id="' + escapeHtml(item.vodId || '') + '" data-source-code="' + escapeHtml(item.sourceCode || '') + '"';
        const newCount = getSubscriptionNewCount(item);
        const watchedIndex = findHistoryItemIndex(history, item);
        const watched = watchedIndex >= 0 ? '看到' + (getHistoryEpisodeLabel(history[watchedIndex]) || '第1集') : '';
        const status = item.remarks || (item.episodeCount ? '共' + item.episodeCount + '集' : '');
        const meta = [status, watched].filter(Boolean).join(' · ') || '点击继续观看';
        const cover = isSafeHttpUrl(item.cover) ? ' data-cover-url="' + escapeHtml(item.cover) + '"' : '';
        return '<div class="favorite-item subscribe-item" data-action="open-subscribe"' + attrs + '>' +
            '<img class="history-cover" src="image/nomedia.png?v=yuzhou1"' + cover + ' alt="" loading="lazy" referrerpolicy="no-referrer">' +
            '<div class="subscribe-info"><div class="favorite-item-title">' + safeTitle + '</div>' +
            (newCount ? '<em class="subscribe-badge">更新 ' + newCount + ' 集</em>' : '') +
            '<div class="favorite-item-meta">' + escapeHtml(meta) + '</div></div>' +
            '<button type="button" data-action="delete-subscribe"' + attrs + ' class="text-gray-400">取消</button>' +
            '</div>';
    }).join('');
    if (typeof hydrateCoverImages === 'function') hydrateCoverImages(listEl);
}

function bindSubscribeActions() {
    const listEl = document.getElementById('subscribeList');
    if (!listEl || listEl.dataset.bound === 'true') return;
    listEl.dataset.bound = 'true';
    listEl.addEventListener('click', function (event) {
        const deleteBtn = event.target.closest('[data-action="delete-subscribe"]');
        if (deleteBtn) {
            const target = {
                title: deleteBtn.getAttribute('data-title') || '',
                vodId: deleteBtn.getAttribute('data-vod-id') || '',
                sourceCode: deleteBtn.getAttribute('data-source-code') || ''
            };
            saveSubscriptions(getSubscriptions().filter(function (item) {
                return !subscriptionItemsMatch(item, target);
            }));
            renderSubscriptions();
            return;
        }
        const row = event.target.closest('[data-action="open-subscribe"]');
        if (!row) return;
        const vodId = row.getAttribute('data-vod-id') || '';
        const sourceCode = row.getAttribute('data-source-code') || '';
        const title = row.getAttribute('data-title') || '';
        if (vodId && sourceCode && !isUnavailableApi(sourceCode) && typeof showDetails === 'function') {
            showDetails(vodId, title, sourceCode);
        } else if (typeof watchDoubanTitle === 'function') {
            watchDoubanTitle(title);
        }
    });
}

const DISCOVER_ITEM_COUNT = 6;
const DISCOVER_BANNERS = [
    { genre: '科幻', title: '科幻片单', copy: '在星际和未来里换个世界' },
    { genre: '悬疑', title: '悬疑片单', copy: '跟着线索一路猜到最后' },
    { genre: '喜剧', title: '喜剧片单', copy: '挑一部轻松的笑一笑' },
    { genre: '爱情', title: '爱情片单', copy: '看一段心动的故事' },
    { genre: '奇幻', title: '奇幻片单', copy: '走进想象中的奇妙世界' },
    { genre: '动作', title: '动作片单', copy: '来点热血刺激的场面' },
    { genre: '犯罪', title: '犯罪片单', copy: '正邪交锋，步步紧逼' }
];

function getDiscoverDayIndex() {
    return typeof getHomeDayIndex === 'function' ? getHomeDayIndex() : Math.floor(Date.now() / 86400000);
}

function getDiscoverBanner() {
    return DISCOVER_BANNERS[getDiscoverDayIndex() % DISCOVER_BANNERS.length];
}

function getActiveDiscoverTopic() {
    const chip = document.querySelector('#discover-chips button.is-on');
    return chip ? chip.getAttribute('data-topic') : '悬疑';
}

async function loadDiscoverList(type, tag, sort) {
    try {
        const data = await fetchOldApiSubjects(type, tag, sort, 24, 0);
        return { items: (data && data.subjects) || [], error: !!(data && data.error) };
    } catch (error) {
        return { items: [], error: true };
    }
}

async function loadDiscoverGenre(genre) {
    const start = String((getDiscoverDayIndex() % 2) * 20);
    const load = async function (type) {
        try {
            const params = { tags: type, genres: genre, sort: 'T', range: '0,10', start: start };
            let data = await fetchNewDoubanSearch(params);
            if (start !== '0' && !(data && data.subjects && data.subjects.length)) {
                data = await fetchNewDoubanSearch(Object.assign({}, params, { start: '0' }));
            }
            return { items: (data && data.subjects) || [], error: !!(data && data.error) };
        } catch (error) {
            return { items: [], error: true };
        }
    };
    const results = await Promise.all([load('电影'), load('电视剧')]);
    return {
        items: mixDailySubjects(results[0].items, results[1].items, DISCOVER_ITEM_COUNT, 'discover-' + genre),
        error: results[0].error && results[1].error
    };
}

function discoverStatusHtml(message, retryAction) {
    return '<div class="discover-status text-gray-400 p-4">' + message +
        (retryAction ? ' <button type="button" class="mine-action-btn" data-discover-retry="' + retryAction + '">重试</button>' : '') +
        '</div>';
}

function renderDiscoverGrid(container, items, error, retryAction) {
    if (!container) return;
    if (!items.length) {
        container.innerHTML = discoverStatusHtml(error ? '内容加载失败' : '暂时没有内容', error ? retryAction : '');
        return;
    }
    container.innerHTML = '';
    renderDoubanSearchResultsGrid({ subjects: items }, container);
}

function fillDiscoverRank(button, items, fallbackTitle) {
    if (!button) return;
    const cover = button.querySelector('.discover-rank-cover');
    const item = items[0];
    if (!cover) return;
    if (!item) {
        cover.innerHTML = '<span class="discover-rank-badge">' + fallbackTitle + '</span>';
        return;
    }
    const image = typeof normalizeDoubanCoverUrl === 'function' ? normalizeDoubanCoverUrl(item) : '';
    cover.innerHTML = (image ? '<img src="image/nomedia.png?v=yuzhou1" data-cover-url="' + (typeof escapeHtml === 'function' ? escapeHtml(image) : image) + '" alt="">' : '') +
        '<span class="discover-rank-badge">' + fallbackTitle + '</span>';
    if (typeof hydrateCoverImages === 'function') hydrateCoverImages(cover);
}

function renderDiscoverBanner(items) {
    const banner = document.getElementById('discover-topic-banner');
    if (!banner) return;
    const topic = getDiscoverBanner();
    const titleEl = banner.querySelector('.discover-topic-copy b');
    const copyEl = banner.querySelector('.discover-topic-copy em');
    if (titleEl) titleEl.textContent = topic.title;
    if (copyEl) copyEl.textContent = topic.copy;
    const img = banner.querySelector('img');
    const image = items && items[0] ? normalizeDoubanCoverUrl(items[0]) : '';
    if (img && image) {
        img.hidden = false;
        img.setAttribute('data-cover-url', image);
        hydrateCoverImages(banner);
    }
}

function renderDiscoverFromCache(cache) {
    fillDiscoverRank(document.querySelector('[data-discover-rank="hot"]'), cache.hot, '热播');
    fillDiscoverRank(document.querySelector('[data-discover-rank="new"]'), cache.newest, '新片');
    fillDiscoverRank(document.querySelector('[data-discover-rank="rating"]'), cache.rated, '口碑');
    renderDiscoverBanner(cache.banner);
    const watching = document.getElementById('discover-watching');
    if (watching) {
        watching.dataset.loaded = 'true';
        renderDiscoverGrid(watching, cache.watching, cache.error, 'page');
    }
}

async function loadDiscoverTopic() {
    const topicCards = document.getElementById('discover-topic-cards');
    if (!topicCards) return;
    const genre = getActiveDiscoverTopic();
    const token = (window.__discoverTopicToken || 0) + 1;
    window.__discoverTopicToken = token;
    topicCards.innerHTML = '<div class="text-gray-400 p-4">正在加载...</div>';
    const result = await loadDiscoverGenre(genre);
    if (token !== window.__discoverTopicToken) return;
    renderDiscoverGrid(topicCards, result.items, result.error, 'topic');
}

async function initDiscoverPage(forceReload) {
    const cacheTtl = 10 * 60 * 1000;
    const topicCards = document.getElementById('discover-topic-cards');
    if (forceReload || (topicCards && !topicCards.querySelector('.cinema-poster-card'))) loadDiscoverTopic();
    if (!forceReload && window.__discoverCache && (Date.now() - window.__discoverCache.at) < cacheTtl) {
        renderDiscoverFromCache(window.__discoverCache);
        return;
    }
    renderDiscoverBanner(null);
    const watching = document.getElementById('discover-watching');
    if (watching && !watching.dataset.loaded) {
        watching.innerHTML = '<div class="text-gray-400 p-4">正在加载...</div>';
    }
    const results = await Promise.all([
        loadDiscoverList('movie', '热门', 'recommend'),
        loadDiscoverList('tv', '热门', 'recommend'),
        loadDiscoverList('movie', '热门', 'time'),
        loadDiscoverList('movie', '热门', 'rank'),
        loadDiscoverGenre(getDiscoverBanner().genre)
    ]);
    const error = results[0].error && results[1].error;
    const cache = {
        at: Date.now(),
        hot: results[0].items,
        newest: results[2].items,
        rated: results[3].items,
        banner: results[4].items,
        watching: mixDailySubjects(results[0].items, results[1].items, DISCOVER_ITEM_COUNT, 'discover-watching'),
        error: error
    };
    window.__discoverCache = cache.watching.length ? cache : null;
    renderDiscoverFromCache(cache);
}

function bindDiscoverChips() {
    const chips = document.getElementById('discover-chips');
    if (!chips || chips.dataset.bound === 'true') return;
    chips.dataset.bound = 'true';
    chips.addEventListener('click', function (event) {
        const button = event.target.closest('button[data-topic]');
        if (!button) return;
        chips.querySelectorAll('button').forEach(function (item) { item.classList.remove('is-on'); });
        button.classList.add('is-on');
        loadDiscoverTopic();
    });
    const page = document.getElementById('page-discover');
    if (!page) return;
    page.addEventListener('click', function (event) {
        const more = event.target.closest('[data-discover-more]');
        if (!more || typeof openHomeSectionInLibrary !== 'function') return;
        const kind = more.getAttribute('data-discover-more');
        const tag = kind === 'banner' ? getDiscoverBanner().genre : kind === 'topic' ? getActiveDiscoverTopic() : '热门';
        openHomeSectionInLibrary({ title: tag, type: 'movie', apiTag: tag, apiSort: 'recommend', libraryType: '全部' });
    });
}

function bindDiscoverRetry() {
    document.addEventListener('click', function (event) {
        const retryBtn = event.target.closest('[data-discover-retry]');
        if (!retryBtn) return;
        const kind = retryBtn.getAttribute('data-discover-retry');
        if (kind === 'page') {
            window.__discoverCache = null;
            initDiscoverPage(true);
            return;
        }
        const activeChip = document.querySelector('#discover-chips button.is-on');
        if (activeChip) activeChip.click();
    });
}

function bindPlaybackSettings() {
    const select = document.getElementById('defaultPlaybackRate');
    if (!select || select.dataset.bound === 'true') return;
    select.dataset.bound = 'true';
    select.value = localStorage.getItem('defaultPlaybackRate') || '1';
    select.addEventListener('change', function () {
        localStorage.setItem('defaultPlaybackRate', select.value || '1');
        if (typeof showToast === 'function') showToast('默认倍速已保存', 'success');
    });
}

function syncMineStats() {
    const historyEl = document.getElementById('mineHistoryCount');
    const favoriteEl = document.getElementById('mineFavoriteCount');
    if (historyEl && typeof getViewingHistory === 'function') historyEl.textContent = String(getViewingHistory().length);
    if (favoriteEl && typeof getFavorites === 'function') favoriteEl.textContent = String(getFavorites().length);
}

document.addEventListener('DOMContentLoaded', function () {
    syncMineStats();
    const versionEl = document.getElementById('appVersionLabel');
    if (versionEl) {
        const version = window.APP_VERSION || (window.SITE_CONFIG && SITE_CONFIG.version) || '';
        versionEl.textContent = version ? '版本 ' + version : '';
    }
    bindDiscoverChips();
    bindDiscoverRetry();
    bindSubscribeActions();
    syncSubscriptionBadge();
    setTimeout(function () { checkSubscriptionUpdates(false); }, 4000);
    bindPlaybackSettings();
    if (typeof renderLibraryChrome === 'function') renderLibraryChrome();
    renderLibraryChannelSettings();
    const originalShowDetails = window.showDetails;
    if (typeof originalShowDetails === 'function' && !originalShowDetails.__spaceUiWrapped) {
        const wrapped = async function () {
            const result = await originalShowDetails.apply(this, arguments);
            syncModalSubscribeButton(getCurrentDetailTitle());
            if (result) markSubscriptionSeen();
            return result;
        };
        wrapped.__spaceUiWrapped = true;
        window.showDetails = wrapped;
    }
});
