let currentParsedEpisodes = [];

function getDetailApiUrl(id, sourceCode) {
    let baseDetailUrl;
    if (String(sourceCode).startsWith('custom_')) {
        const customApi = (typeof getCustomApiInfo === 'function') ? getCustomApiInfo(sourceCode.replace('custom_', '')) : null;
        if (!customApi) throw new Error('Custom API not found for detail request');
        baseDetailUrl = customApi.detail || customApi.url;
    } else {
        const apiSite = API_SITES[sourceCode];
        if (!apiSite) throw new Error('API site config not found for detail request');
        baseDetailUrl = apiSite.detail || apiSite.api;
    }
    const url = baseDetailUrl + API_CONFIG.detail.path + encodeURIComponent(id);
    if (!isSafeHttpUrl(url)) throw new Error('详情地址无效');
    return url;
}

async function fetchVideoDetail(id, sourceCode) {
    const data = await executeApiRequest(getDetailApiUrl(id, sourceCode), {
        headers: API_CONFIG.detail.headers,
        timeoutSecs: 15
    });
    return data && data.list && data.list.length > 0 ? data.list[0] : null;
}

function toPlainDetailText(value) {
    if (!value) return '';
    const doc = new DOMParser().parseFromString(String(value), 'text/html');
    let text = doc.body.textContent || '';
    if (/&[a-z#0-9]+;/i.test(text)) text = new DOMParser().parseFromString(text, 'text/html').body.textContent || '';
    return text.replace(/\s+/g, ' ').trim();
}

function getDetailSourceName(sourceCode) {
    if (String(sourceCode).startsWith('custom_')) {
        const customApi = (typeof getCustomApiInfo === 'function') ? getCustomApiInfo(sourceCode.replace('custom_', '')) : null;
        return customApi ? customApi.name : '';
    }
    return API_SITES[sourceCode] ? API_SITES[sourceCode].name : '';
}

function getDetailCoverCandidates(title, videoData, sources) {
    const list = [];
    const preferred = window.preferredDetailCover;
    if (preferred && preferred.cover && normalizeSearchTitle(preferred.title) === normalizeSearchTitle(title)) list.push(preferred.cover);
    if (videoData) list.push(videoData.vod_pic);
    (sources || []).forEach(source => list.push(source.vod_pic));
    return Array.from(new Set(list.filter(url => /^https?:\/\//i.test(String(url || ''))))).slice(0, 4);
}

// 当前海报加载失败时换用其他片源的海报
async function resolveDetailCover(covers) {
    const invoke = typeof getTauriInvoke === 'function' ? getTauriInvoke() : null;
    if (!covers.length) return;
    if (!invoke) {
        const img = document.querySelector('#modalContent .detail-cover');
        if (img) img.src = covers[0];
        return;
    }
    const info = window.currentDetailInfo;
    for (const cover of covers) {
        try {
            const objectUrl = await fetchCoverObjectUrl(cover, invoke);
            if (window.currentDetailInfo !== info) return;
            info.cover = cover;
            const img = document.querySelector('#modalContent .detail-cover');
            if (img) {
                img.setAttribute('data-cover-url', cover);
                img.classList.remove('object-contain');
                img.src = objectUrl;
            }
            return;
        } catch (error) { /* try next */ }
    }
}

function renderDetailOverview(videoData, covers = []) {
    if (!videoData) return '';
    const cover = covers[0] || '';
    const year = /^\d{4}$/.test(String(videoData.vod_year || '')) ? videoData.vod_year : '';
    const meta = [year, videoData.vod_area, videoData.type_name, videoData.vod_remarks].map(toPlainDetailText).filter(Boolean).join(' · ');
    const actors = toPlainDetailText(videoData.vod_actor);
    const synopsis = toPlainDetailText(videoData.vod_content) || toPlainDetailText(videoData.vod_blurb);
    if (!cover && !meta && !synopsis) return '';
    return `
        <div class="detail-overview">
            ${cover ? `<img class="detail-cover" src="image/nomedia.png?v=yuzhou1" data-cover-url="${escapeHtml(cover)}" alt="" referrerpolicy="no-referrer">` : ''}
            <div class="detail-info">
                ${meta ? `<div class="detail-meta">${escapeHtml(meta)}</div>` : ''}
                ${actors && actors !== '未知' && actors !== '内详' ? `<div class="detail-actors">主演：${escapeHtml(actors)}</div>` : ''}
                <p class="detail-synopsis" data-detail-synopsis>${escapeHtml(synopsis || '暂无简介')}</p>
            </div>
        </div>`;
}

function renderDetailSources(sources, sourceCode) {
    if (!sources || sources.length < 2) return '';
    return `<div class="detail-sources">${sources.map(source => `
        <button type="button" class="detail-source${source.source_code === sourceCode ? ' is-on' : ''}"
            data-action="show-details" data-vod-id="${escapeHtml(source.vod_id)}"
            data-vod-name="${escapeHtml(source.vod_name || '')}" data-source-code="${escapeHtml(source.source_code)}">${escapeHtml(source.source_name || source.source_code)}</button>`).join('')}</div>`;
}

function getWatchedEpisodeIndex(title, id, sourceCode) {
    if (typeof getViewingHistory !== 'function' || typeof findHistoryItemIndex !== 'function') return -1;
    const history = getViewingHistory();
    const index = findHistoryItemIndex(history, { title, vodId: String(id), sourceCode });
    return index === -1 ? -1 : Number(history[index].episodeIndex || 0);
}

let detailRequestId = 0;

// 显示详情 - 修改为支持自定义API
async function showDetails(id, vod_name, sourceCode, options = {}) {
    if (!id) {
        if (typeof showToast === 'function') showToast('视频ID无效', 'error'); else console.warn('showToast not defined');
        return;
    }
    const requestId = ++detailRequestId;
    window.currentDetailId = String(id);
    window.currentDetailSourceCode = sourceCode || '';
    
    if (typeof showLoading === 'function') showLoading(); else console.log("Loading details..."); // Assuming showLoading is global

    try {
        const knownSources = options.sources || (typeof getSearchGroupSources === 'function' ? getSearchGroupSources(id, sourceCode) : []);
        let videoData = options.videoData;
        if (!videoData) {
            try {
                videoData = await fetchVideoDetail(id, sourceCode);
            } catch (error) {
                if (options.silent || options.sources || knownSources.length < 2) throw error;
            }
            if (requestId !== detailRequestId) return false;
            // 当前片源不可用时自动换用同组的其他片源
            if (!options.silent && !options.sources && knownSources.length > 1 && !(videoData && parsePlayableEpisodes(videoData.vod_play_url, videoData.vod_play_from).length)) {
                for (const other of knownSources.filter(source => source.source_code !== sourceCode).slice(0, 3)) {
                    const alternative = await fetchVideoDetail(other.vod_id, other.source_code).catch(() => null);
                    if (requestId !== detailRequestId) return false;
                    if (alternative && parsePlayableEpisodes(alternative.vod_play_url, alternative.vod_play_from).length) {
                        videoData = alternative;
                        id = other.vod_id;
                        sourceCode = other.source_code;
                        window.currentDetailId = String(id);
                        window.currentDetailSourceCode = sourceCode;
                        break;
                    }
                }
                if (!videoData) throw new Error('detail unavailable');
            }
        }

        const modal = document.getElementById('modal');
        const modalTitleEl = document.getElementById('modalTitle');
        const modalContent = document.getElementById('modalContent');

        const parsedEpisodes = videoData ? parsePlayableEpisodes(videoData.vod_play_url, videoData.vod_play_from) : [];
        if (!parsedEpisodes.length && options.silent) return false;

        const sourceNameDisplay = (videoData && videoData.source_name) || getDetailSourceName(sourceCode);
        const sourceNameSpan = sourceNameDisplay ? ` <span class="text-sm font-normal text-gray-400">(${escapeHtml(sourceNameDisplay)})</span>` : '';
        const title = vod_name || (videoData ? videoData.vod_name : '未知视频');
        modalTitleEl.innerHTML = `<span class="break-words">${escapeHtml(title)}</span>${sourceNameSpan}`;

        currentVideoTitle = title;
        const sources = knownSources;
        window.currentDetailSources = sources;
        const covers = getDetailCoverCandidates(title, videoData, sources);
        window.currentDetailInfo = {
            title,
            cover: covers[0] || '',
            episodeCount: parsedEpisodes.length,
            remarks: videoData ? toPlainDetailText(videoData.vod_remarks) : ''
        };
        window.currentDetailWatchedIndex = getWatchedEpisodeIndex(title, id, sourceCode);

        const overview = renderDetailOverview(videoData, covers) + renderDetailSources(sources, sourceCode);

        if (parsedEpisodes.length > 0) {
            currentEpisodes = parsedEpisodes.map(ep => ep.url); // currentEpisodes from app_globals.js
            currentParsedEpisodes = parsedEpisodes;
            episodesReversed = localStorage.getItem('episodesReversed') === 'true';
            const watched = parsedEpisodes[window.currentDetailWatchedIndex];
            modalContent.innerHTML = `${overview}
                <div class="detail-toolbar flex flex-wrap justify-end items-center gap-y-2 mb-2">
                    ${watched ? `<span class="detail-watched-hint">上次看到 ${escapeHtml(getEpisodeLabel(watched, watched.index))}</span>` : ''}
                    <button type="button" data-action="toggleEpisodeOrder" data-source="${escapeHtml(sourceCode)}" class="px-4 py-1 bg-[#222] hover:bg-[#333] border border-[#333] rounded-lg transition-colors flex items-center space-x-1">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" style="transform:rotate(${episodesReversed ? 180 : 0}deg)">
                            <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-11a1 1 0 10-2 0v3.586L7.707 9.293a1 1 0 00-1.414 1.414l3 3a1 1 0 001.414 0l3-3a1 1 0 00-1.414-1.414L11 10.586V7z" clip-rule="evenodd" />
                        </svg>
                        <span>${episodesReversed ? '正序排列' : '倒序排列'}</span>
                    </button>
                    <button type="button" title="批量复制播放链接" data-action="copyLinks" class="ml-2 px-2 py-1 bg-[#222] hover:bg-[#333] border border-[#333] text-white rounded-lg transition">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                        </svg>
                    </button>
                </div>
                <div id="episodesGrid" class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
                    ${renderEpisodes(currentVideoTitle, sourceCode, parsedEpisodes)}
                </div>
            `;
        } else {
            modalContent.innerHTML = overview + '<p class="text-center text-gray-400 py-8">没有找到可播放的视频</p>';
        }
        modalContent.scrollTop = 0;
        
        if (modal) modal.classList.remove('hidden');
        window.currentDetailCoverReady = resolveDetailCover(covers);
        if (typeof syncModalFavoriteButton === 'function') {
            syncModalFavoriteButton(vod_name || (videoData ? videoData.vod_name : ''), id, sourceCode);
        }
        return parsedEpisodes.length > 0;
    } catch (error) {
        if (requestId !== detailRequestId) return false;
        console.error('获取详情错误:', error);
        if (options.silent) return false;
        const errorMsg = '获取详情失败，请稍后重试';
        if (typeof showToast === 'function') showToast(errorMsg, 'error'); else console.error(errorMsg);
    } finally {
        if (requestId === detailRequestId && typeof hideLoading === 'function') hideLoading();
    }
}

document.addEventListener('click', function (event) {
    const synopsis = event.target.closest && event.target.closest('[data-detail-synopsis]');
    if (synopsis) synopsis.classList.toggle('is-open');
});

// 辅助函数用于渲染剧集按钮
function renderEpisodes(vodName, sourceCode, parsedEpisodesArray) {
    if (!parsedEpisodesArray || parsedEpisodesArray.length === 0) return '';

    // episodesReversed and currentEpisodes from app_globals.js
    const episodesToRender = episodesReversed ? [...parsedEpisodesArray].reverse() : [...parsedEpisodesArray];
    
    return episodesToRender.map((episodeData, loopIndex) => {
        const originalUrl = episodeData.url;
        let realIndex = Number.isInteger(episodeData.index) ? episodeData.index : currentEpisodes.indexOf(originalUrl);
        if (realIndex === -1) { 
            realIndex = episodesReversed ? (parsedEpisodesArray.length - 1 - loopIndex) : loopIndex;
        }

        const displayEpisodeText = getEpisodeLabel(episodeData, realIndex);
        const tooltipText = escapeHtml(displayEpisodeText);
        
        return `
            <button id="episode-${realIndex}" type="button"
                    data-action="play-episode"
                    data-episode-url="${escapeHtml(episodeData.url || '')}"
                    data-vod-name="${escapeHtml(vodName || '')}"
                    data-source-code="${escapeHtml(sourceCode || '')}"
                    data-episode-index="${realIndex}"
                    class="px-4 py-2 bg-[#222] hover:bg-[#333] border border-[#333] rounded-lg transition-colors text-center episode-btn truncate${realIndex === window.currentDetailWatchedIndex ? ' is-watched' : ''}" title="${tooltipText}">
                ${tooltipText}
            </button>
        `;
    }).join('');
}

// 复制视频链接到剪贴板
function copyLinks() {
    // currentEpisodes and episodesReversed from app_globals.js
    const episodes = episodesReversed ? [...currentEpisodes].reverse() : currentEpisodes;
    const linkList = episodes.join('\r\n');
    navigator.clipboard.writeText(linkList).then(() => {
        if (typeof showToast === 'function') showToast('播放链接已复制', 'success'); else console.log('Links copied.');
    }).catch(err => {
        if (typeof showToast === 'function') showToast('复制失败，请检查浏览器权限', 'error'); else console.error('Copy failed:', err);
    });
}

// 切换排序状态的函数
function toggleEpisodeOrder(sourceCode) {
    episodesReversed = !episodesReversed;
    localStorage.setItem('episodesReversed', episodesReversed);
    const episodesGrid = document.getElementById('episodesGrid');
    if (episodesGrid) {
        const episodesForRender = currentParsedEpisodes.length > 0
            ? currentParsedEpisodes
            : currentEpisodes.map((url, index) => ({ name: `第${index + 1}集`, url: url, index: index }));
        episodesGrid.innerHTML = renderEpisodes(currentVideoTitle, sourceCode, episodesForRender);
    }
    
    const toggleBtn = document.querySelector('button[data-action="toggleEpisodeOrder"]');
    if (toggleBtn) {
        toggleBtn.querySelector('span').textContent = episodesReversed ? '正序排列' : '倒序排列';
        const arrowIcon = toggleBtn.querySelector('svg');
        if (arrowIcon) {
            arrowIcon.style.transform = episodesReversed ? 'rotate(180deg)' : 'rotate(0deg)';
        }
    }
}
