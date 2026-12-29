// 更新播放视频函数，修改为在新标签页中打开播放页面，并保存到历史记录
function playVideo(url, vod_name, sourceCode, episodeIndex = 0) {
    if (!url || (typeof isSafeHttpUrl === 'function' && !isSafeHttpUrl(url))) {
        if (typeof showToast === 'function') showToast('无效的视频链接', 'error'); else console.warn('showToast not defined');
        return;
    }
    
    const sourceName = typeof getDetailSourceName === 'function' ? getDetailSourceName(sourceCode) : '';
    const episodeNames = typeof currentParsedEpisodes !== 'undefined' && currentParsedEpisodes.length === currentEpisodes.length
        ? currentParsedEpisodes.map(ep => ep.name || '')
        : [];
    const sources = (window.currentDetailSources || []).filter(item => item && item.vod_id && item.source_code).map(item => ({
        vodId: String(item.vod_id), sourceCode: item.source_code, sourceName: item.source_name || ''
    }));

    // currentVideoTitle, currentEpisodeIndex, currentEpisodes, episodesReversed from app_globals.js
    const currentVideoTitleForStorage = vod_name || currentVideoTitle;
    localStorage.setItem('currentVideoTitle', currentVideoTitleForStorage);
    localStorage.setItem('currentEpisodeIndex', episodeIndex);
    localStorage.setItem('currentEpisodes', JSON.stringify(currentEpisodes)); // Store the global currentEpisodes
    localStorage.setItem('episodesReversed', episodesReversed);
    localStorage.setItem('currentEpisodeNames', JSON.stringify(episodeNames));
    localStorage.setItem('currentSources', JSON.stringify(sources));
    sessionStorage.removeItem('playerFromHistory');

    const modal = document.getElementById('modal');
    if (modal) {
        modal.classList.add('hidden');
    }
    
    const videoTitleForHistory = vod_name || currentVideoTitle;
    const vodId = window.currentDetailId || '';
    const videoInfo = {
        title: videoTitleForHistory,
        vodId: vodId,
        url: url,
        episodeIndex: episodeIndex,
        sourceName: sourceName,
        sourceCode: sourceCode,
        timestamp: Date.now(),
        directVideoUrl: url,
        episodes: currentEpisodes && currentEpisodes.length > 0 ? [...currentEpisodes] : [], // Use global currentEpisodes
        episodeNames,
        cover: (window.currentDetailInfo && window.currentDetailInfo.cover) || ''
    };
    
    // 必须在写入历史记录之前读取，否则原记录的集数会被覆盖
    const resumePosition = getHistoryResumePosition(videoInfo);

    // addToViewingHistory is assumed to be global or in another module (e.g., history.js)
    if (typeof addToViewingHistory === 'function') {
        addToViewingHistory(videoInfo);
    } else {
        console.warn("addToViewingHistory function not found.");
    }
    
    const positionParam = resumePosition > 10 ? `&position=${Math.floor(resumePosition)}` : '';
    const playerUrl = `player.html?url=${encodeURIComponent(url)}&title=${encodeURIComponent(videoTitleForHistory)}&index=${episodeIndex}${positionParam}&source=${encodeURIComponent(sourceName)}&source_code=${encodeURIComponent(sourceCode)}&id=${encodeURIComponent(vodId)}`;
    showVideoPlayer(playerUrl);
}

// 读取同一部视频同一集的历史播放进度
function getHistoryResumePosition(videoInfo) {
    if (typeof getViewingHistory !== 'function' || typeof findHistoryItemIndex !== 'function') return 0;
    const history = getViewingHistory();
    const index = findHistoryItemIndex(history, videoInfo);
    if (index === -1) return 0;
    const item = history[index];
    if (Number(item.episodeIndex || 0) !== Number(videoInfo.episodeIndex || 0)) return 0;
    const position = Number(item.playbackPosition) || 0;
    const duration = Number(item.duration) || 0;
    if (position <= 10 || (duration > 0 && position >= duration * 0.95)) return 0;
    return position;
}

// 弹出播放器页面 (修改为标准页面导航)
function showVideoPlayer(url) {
    if (typeof savePageStateBeforePlayer === 'function') savePageStateBeforePlayer();
    window.location.href = url;
}
