// 首次启动的默认设置需要在页面初始化之前写入
if (!localStorage.getItem('hasInitializedDefaults')) {
    localStorage.setItem('selectedAPIs', JSON.stringify(DEFAULT_SELECTED_APIS));
    localStorage.setItem('yellowFilterEnabled', 'true');
    localStorage.setItem(PLAYER_CONFIG.adFilteringStorage, 'true');
    localStorage.setItem('doubanEnabled', 'true');
    localStorage.setItem('hasInitializedDefaults', 'true');
}

function loadCustomAPIs() {
    try {
        const saved = JSON.parse(localStorage.getItem('customAPIs') || '[]');
        return Array.isArray(saved) ? saved : [];
    } catch (error) {
        return [];
    }
}

let customAPIs = loadCustomAPIs(); // 存储自定义API列表

function loadSelectedAPIs() {
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem('selectedAPIs') || 'null');
    } catch (error) {
        saved = null;
    }
    if (!Array.isArray(saved)) return DEFAULT_SELECTED_APIS.slice();

    const available = saved.filter(id => (String(id).startsWith('custom_') ? !!customAPIs[parseInt(String(id).slice(7), 10)] : false) || (API_SITES[id] && !API_SITES[id].unavailable));
    const removedCount = saved.length - available.length;
    if (!removedCount) return available;

    // 用可用片源补上被移除的失效片源
    let replacements = removedCount;
    for (const id of DEFAULT_SELECTED_APIS) {
        if (replacements <= 0) break;
        if (!available.includes(id)) {
            available.push(id);
            replacements--;
        }
    }
    localStorage.setItem('selectedAPIs', JSON.stringify(available));
    return available;
}

// 全局变量
let selectedAPIs = loadSelectedAPIs();

// 添加当前播放的集数索引
let currentEpisodeIndex = 0;
// 添加当前视频的所有集数
let currentEpisodes = [];
// 添加当前视频的标题
let currentVideoTitle = '';
// 全局变量用于倒序状态
let episodesReversed = false;
