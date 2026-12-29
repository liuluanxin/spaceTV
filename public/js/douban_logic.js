// Fisher-Yates (aka Knuth) Shuffle
function shuffleArray(array, random = Math.random) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

// 首页推荐按本地日期轮换，同一天内保持不变
function getHomeDayIndex(date = new Date()) {
    return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

function createDailyRandom(salt, dayIndex = getHomeDayIndex()) {
    let seed = 2166136261 ^ dayIndex;
    const text = String(salt || '');
    for (let i = 0; i < text.length; i++) {
        seed = Math.imul(seed ^ text.charCodeAt(i), 16777619);
    }
    return function () {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function pickDailySubjects(subjects, count, salt, dayIndex = getHomeDayIndex()) {
    const pool = Array.isArray(subjects) ? subjects.filter(item => item && item.title) : [];
    if (!pool.length || count <= 0) return [];
    const random = createDailyRandom(salt, dayIndex);
    if (pool.length <= count) return shuffleArray(pool.slice(), random);

    const groups = Math.ceil(pool.length / count);
    const start = (dayIndex % groups) * count;
    const picked = [];
    for (let i = 0; i < count; i++) {
        picked.push(pool[(start + i) % pool.length]);
    }
    return shuffleArray(picked, random);
}

function mixDailySubjects(primary, secondary, count, salt, dayIndex = getHomeDayIndex()) {
    const first = Array.isArray(primary) ? primary : [];
    const second = Array.isArray(secondary) ? secondary : [];
    const firstCount = Math.min(first.length, Math.max(Math.ceil(count / 2), count - second.length));
    const secondCount = Math.min(second.length, count - firstCount);
    const a = pickDailySubjects(first, firstCount, salt + ':a', dayIndex);
    const b = pickDailySubjects(second, secondCount, salt + ':b', dayIndex);
    const mixed = [];
    const seen = new Set();
    const order = dayIndex % 2 === 0 ? [a, b] : [b, a];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        order.forEach(list => {
            const item = list[i];
            if (!item) return;
            const key = item.id || item.title;
            if (seen.has(key)) return;
            seen.add(key);
            mixed.push(item);
        });
    }
    return mixed;
}

const OLD_API_MOVIE_GENRES = ['动作', '喜剧', '爱情', '科幻', '悬疑', '恐怖'];
const OLD_API_TV_TAGS = ['热门', '美剧', '英剧', '韩剧', '日剧', '国产剧', '港剧', '日本动画', '综艺', '纪录片'];

// 旧接口不支持的组合改用新接口
async function fetchHomeSectionPool(type, tag, sort, poolSize) {
    const newSort = { recommend: 'T', time: 'R', rank: 'S' }[sort] || 'T';
    const fromNew = (tags, genres) => fetchNewDoubanSearch({ tags, genres, sort: newSort, range: '0,10', start: '0' });
    if (type === 'movie' && sort === 'recommend' && OLD_API_MOVIE_GENRES.includes(tag)) return fromNew('电影', tag);
    if (type === 'tv' && !OLD_API_TV_TAGS.includes(tag)) {
        if (['最新', '豆瓣高分', '电视剧'].includes(tag)) tag = '热门';
        else if (tag === '动画') tag = '日本动画';
        else return fromNew('电视剧', tag);
    }
    const data = await fetchDoubanData(`https://movie.douban.com/j/search_subjects?type=${type}&tag=${encodeURIComponent(tag)}&sort=${sort}&page_limit=${poolSize}&page_start=0`);
    if (data && !data.error && !(data.subjects && data.subjects.length) && typeof DOUBAN_CHART_GENRE_IDS !== 'undefined' && DOUBAN_CHART_GENRE_IDS[tag]) {
        return fromNew(type === 'tv' ? '电视剧' : '电影', tag);
    }
    return data;
}

const HOME_SECTIONS_KEY = 'homeSections';

function homeGenreSection(id, title, type, genre, sort = 'T') {
    const tags = type === 'tv' ? '电视剧' : '电影';
    return { id, title, type, typeForCatView: tags, apiTag: genre, apiSort: sort, useNewApi: true, apiParams: { tags, genres: genre, sort, range: '0,10', start: '0' } };
}

function homeTagSection(id, title, type, tag, sort = 'recommend') {
    return { id, title, type, apiTag: tag, apiSort: sort, useNewApi: false };
}

function homeCollectionSection(id, title, collection, type, tags, apiTag) {
    return { id, title, collection, type, typeForCatView: type, apiTag, apiSort: 'recommend', useNewApi: false, apiParams: { tags, sort: 'T', range: '0,10', start: '0' } };
}

const HOME_SECTION_GROUPS = [
    { label: '综合', items: [
        homeTagSection('hot', '热门推荐', 'movie', '热门'),
        homeTagSection('latest', '最新上线', 'movie', '最新', 'time'),
        homeCollectionSection('tv-hot', '热播剧集', 'tv_hot', 'tv', '电视剧', '热门'),
        homeCollectionSection('show-hot', '热门综艺', 'show_hot', 'tv', '综艺', '综艺'),
        homeCollectionSection('anime-hot', '热门动画', 'tv_animation', 'tv', '动画', '日本动画'),
        { ...homeTagSection('short', '最新短剧', 'tv', '短剧'), shortDrama: true, libraryType: '短剧' }
    ] },
    { label: '电影', items: [
        homeTagSection('movie-top', '高分电影', 'movie', '豆瓣高分', 'rank'),
        homeTagSection('movie-classic', '经典电影', 'movie', '经典'),
        homeTagSection('movie-cn', '华语电影', 'movie', '华语'),
        homeTagSection('movie-west', '欧美电影', 'movie', '欧美'),
        homeGenreSection('movie-action', '动作电影', 'movie', '动作'),
        homeGenreSection('movie-comedy', '喜剧电影', 'movie', '喜剧'),
        homeGenreSection('movie-scifi', '科幻电影', 'movie', '科幻'),
        homeGenreSection('movie-mystery', '悬疑电影', 'movie', '悬疑'),
        homeGenreSection('movie-romance', '爱情电影', 'movie', '爱情'),
        homeGenreSection('movie-horror', '恐怖电影', 'movie', '恐怖'),
        homeTagSection('movie-anime', '动画电影', 'movie', '动画'),
        homeTagSection('movie-doc', '纪录片', 'movie', '纪录片', 'rank')
    ] },
    { label: '剧集', items: [
        homeTagSection('tv-top', '高分剧集', 'tv', '热门', 'rank'),
        homeTagSection('tv-cn', '国产剧', 'tv', '国产剧'),
        homeTagSection('tv-kr', '韩剧', 'tv', '韩剧'),
        homeTagSection('tv-us', '美剧', 'tv', '美剧'),
        homeTagSection('tv-jp', '日剧', 'tv', '日剧'),
        homeTagSection('tv-uk', '英剧', 'tv', '英剧'),
        homeTagSection('tv-hk', '港剧', 'tv', '港剧'),
        homeGenreSection('tv-mystery', '悬疑剧集', 'tv', '悬疑'),
        homeGenreSection('tv-romance', '爱情剧集', 'tv', '爱情'),
        homeGenreSection('tv-costume', '古装剧集', 'tv', '古装')
    ] }
];
const HOME_SECTION_CATALOG = HOME_SECTION_GROUPS.flatMap(group => group.items);
const DEFAULT_HOME_SECTIONS = ['hot', 'latest', 'tv-hot', 'show-hot', 'anime-hot'];

function getSelectedHomeSections() {
    try {
        const saved = JSON.parse(localStorage.getItem(HOME_SECTIONS_KEY) || 'null');
        if (Array.isArray(saved)) {
            const valid = HOME_SECTION_CATALOG.filter(section => saved.includes(section.id)).map(section => section.id);
            if (valid.length) return valid;
        }
    } catch (error) { /* use defaults */ }
    return DEFAULT_HOME_SECTIONS.slice();
}

function saveSelectedHomeSections(ids) {
    localStorage.setItem(HOME_SECTIONS_KEY, JSON.stringify(ids));
    sessionStorage.removeItem('homePageState');
    window.homeFeedApiMode = null;
}

function renderHomeSectionSettings() {
    const box = document.getElementById('homeSectionSettings');
    if (!box) return;
    const selected = getSelectedHomeSections();
    box.innerHTML = HOME_SECTION_GROUPS.map(group => `
        <div class="home-section-group">
            <div class="home-section-group-title">${group.label}</div>
            ${group.items.map(section => `
                <label class="home-section-option">
                    <span>${section.title}</span>
                    <div class="relative inline-block w-12 align-middle select-none">
                        <input type="checkbox" class="home-section-toggle opacity-0 absolute w-full h-full cursor-pointer z-10" data-home-section="${section.id}" ${selected.includes(section.id) ? 'checked' : ''}>
                        <div class="toggle-bg bg-[#333] w-12 h-6 rounded-full"></div>
                        <div class="toggle-dot absolute w-5 h-5 bg-white rounded-full top-0.5 left-0.5"></div>
                    </div>
                </label>`).join('')}
        </div>`).join('');
    if (box.dataset.bound === '1') return;
    box.dataset.bound = '1';
    box.addEventListener('change', function (event) {
        const input = event.target.closest('[data-home-section]');
        if (!input) return;
        const ids = Array.from(box.querySelectorAll('[data-home-section]:checked'), el => el.dataset.homeSection);
        if (!ids.length) {
            input.checked = true;
            if (typeof showToast === 'function') showToast('至少保留一个推荐栏目', 'warning');
            return;
        }
        saveSelectedHomeSections(ids);
    });
    const reset = document.getElementById('resetHomeSections');
    if (reset) reset.addEventListener('click', function () {
        saveSelectedHomeSections(DEFAULT_HOME_SECTIONS);
        renderHomeSectionSettings();
        if (typeof showToast === 'function') showToast('已恢复默认推荐栏目', 'success');
    });
}

document.addEventListener('DOMContentLoaded', renderHomeSectionSettings);

window.doubanMovieTvCurrentSwitch = 'movie'; // This might be primarily for search page filters now
window.doubanCurrentTag = '热门'; // Represents the currently active tag for category view

// New structure for homepage top navigation tags
window.homepageTopNavTags = []; // To be populated in initDouban or a dedicated function

// For Category View
window.currentCategoryViewTag = '';
window.currentCategoryViewType = '';
window.currentCategoryPageStart = 0;
window.categoryItemsPerPage = 20; // Adjusted to 20 as per user observation for better infinite scroll
window.isLoadingCategoryItems = false;
window.noMoreCategoryItems = false;
window.currentCategorySourceConfig = null; // To store source config for category view
window.homeChannelOpen = false;

// For Home Page Waterfall
window.homePageActiveTags = []; 
window.homePageCurrentTagIndex = 0;
window.homePageItemsPerTag = 6; 
window.homePageTagsPerBatch = 2; 
window.isLoadingHomePageItems = false;
window.noMoreHomePageTags = false;

async function loadNextBatchOfHomePageTags() {
    const homePage = document.getElementById('page-home');
    if (!homePage || homePage.classList.contains('hidden')) {
        window.isLoadingHomePageItems = false; 
        return;
    }
    if (window.isLoadingHomePageItems || window.noMoreHomePageTags) return;

    window.isLoadingHomePageItems = true;
    const recommendationsContainer = document.getElementById('douban-recommendations-container');
    if (!recommendationsContainer) {
        window.isLoadingHomePageItems = false; 
        return;
    }

    let bottomSpinner = document.getElementById('home-page-bottom-spinner');
    if (window.homePageCurrentTagIndex > 0 && !window.noMoreHomePageTags) {
        if (!bottomSpinner) {
            bottomSpinner = document.createElement('div');
            bottomSpinner.id = 'home-page-bottom-spinner';
            bottomSpinner.className = 'col-span-full text-center py-4';
            recommendationsContainer.appendChild(bottomSpinner);
        }
        bottomSpinner.innerHTML = '<p class="text-gray-400">正在加载更多推荐...</p>';
        bottomSpinner.style.display = 'block';
    }

    const feedToken = window.homeFeedToken;
    for (let i = 0; i < window.homePageTagsPerBatch; i++) {
        if (window.homePageCurrentTagIndex >= window.homePageActiveTags.length) {
            window.noMoreHomePageTags = true;
            break;
        }

        const tagConfig = window.homePageActiveTags[window.homePageCurrentTagIndex];
        window.homePageCurrentTagIndex++;

        const section = document.createElement('div');
        section.className = 'home-tag-section';
        const titleContainer = document.createElement('div');
        titleContainer.className = 'home-section-head';
        const titleElement = document.createElement('h2');
        titleElement.textContent = tagConfig.title;
        titleContainer.appendChild(titleElement);
        
        const moreButton = document.createElement('button');
        moreButton.type = 'button';
        moreButton.className = 'cinema-more home-more-btn';
        moreButton.setAttribute('aria-label', `查看更多${tagConfig.title}`);
        moreButton.dataset.homeMore = tagConfig.title;
        moreButton.textContent = '更多>';
        titleContainer.appendChild(moreButton);

        section.appendChild(titleContainer);

        const carouselTrack = document.createElement('div');
        carouselTrack.className = 'home-recommend-grid';
        section.appendChild(carouselTrack);
        
        if (bottomSpinner && recommendationsContainer.contains(bottomSpinner)) {
            recommendationsContainer.insertBefore(section, bottomSpinner);
        } else {
            recommendationsContainer.appendChild(section);
        }
        await loadHomeSection(tagConfig, carouselTrack, feedToken);
        if (feedToken !== window.homeFeedToken) return;
    } // End for loop
    if (window.homePageCurrentTagIndex >= window.homePageActiveTags.length) window.noMoreHomePageTags = true;
    
    if (bottomSpinner) { 
        if (window.noMoreHomePageTags) {
            bottomSpinner.innerHTML = '<p class="text-gray-500">已加载全部推荐内容</p>';
        } else {
            bottomSpinner.style.display = 'none';
        }
    }
    if (window.noMoreHomePageTags && !bottomSpinner && recommendationsContainer.querySelector('.home-tag-section')) {
        if (!recommendationsContainer.querySelector('.all-loaded-message')) {
            const endMsg = document.createElement('p');
            endMsg.className = 'text-center text-gray-500 py-8 col-span-full all-loaded-message';
            endMsg.textContent = '已加载全部推荐内容';
            recommendationsContainer.appendChild(endMsg);
        }
    }
    window.isLoadingHomePageItems = false;

    // Check if content is scrollable after loading. If not, and more tags exist, load more.
    // This fixes the issue on large screens where initial content doesn't fill the viewport.
    // Use a timeout to allow the DOM to update before checking the height.
    setTimeout(() => {
        const isScrollable = document.documentElement.scrollHeight > document.documentElement.clientHeight;
        if (!isScrollable && !window.noMoreHomePageTags && !window.isLoadingHomePageItems) {
            loadNextBatchOfHomePageTags();
        }
    }, 100); // 100ms delay should be enough for rendering
}

async function loadHomeSection(tagConfig, carouselTrack, feedToken = window.homeFeedToken) {
    carouselTrack.innerHTML = `<div class="text-gray-400 p-4">正在加载 ${tagConfig.title}...</div>`;
    let data;
    const dayIndex = getHomeDayIndex();
    const itemsPerTag = window.homePageItemsPerTag;

    try {
    if (tagConfig.shortDrama) {
        const pool = await fetchShortDramas(0);
        data = { subjects: pickDailySubjects(pool.subjects, itemsPerTag, tagConfig.title, dayIndex), error: pool.error };
    } else if (tagConfig.collection) {
        let pool = await fetchDoubanCollection(tagConfig.collection, 0, 30);
        if (!(pool && pool.subjects && pool.subjects.length) && tagConfig.apiParams) {
            pool = await fetchNewDoubanSearch({ ...tagConfig.apiParams, start: '0' });
        }
        data = { subjects: pickDailySubjects(pool && pool.subjects, itemsPerTag, tagConfig.title, dayIndex), error: pool && pool.error };
    } else {
        let oldApiType = tagConfig.type;
        let oldApiTag = tagConfig.apiTag;
        let oldApiSort = tagConfig.apiSort;

        if (tagConfig.useNewApi && tagConfig.apiParams) {
            const typeHint = tagConfig.typeForCatView || tagConfig.apiParams.tags;
            oldApiType = ['电视剧', '综艺'].includes(typeHint) ? 'tv' : 'movie';
            oldApiTag = tagConfig.apiParams.genres || tagConfig.apiParams.countries || tagConfig.apiParams.tags || tagConfig.title;
            const sortMap = { 'T': 'recommend', 'R': 'time', 'S': 'rank' };
            const newApiSortParam = tagConfig.apiParams.sort || tagConfig.apiSort;
            oldApiSort = sortMap[newApiSortParam] || (['recommend', 'time', 'rank'].includes(newApiSortParam) ? newApiSortParam : 'recommend');
        }

        if (oldApiType !== 'movie' && oldApiType !== 'tv') oldApiType = ['电视剧', '综艺'].includes(oldApiType) ? 'tv' : 'movie';
        const fetchPool = (type, poolSize) => fetchHomeSectionPool(type, oldApiTag, oldApiSort, poolSize);
        if (tagConfig.title === '热门推荐' || tagConfig.title === '最新上线') {
            const [movies, shows] = await Promise.all([fetchPool('movie', 30), fetchPool('tv', 30)]);
            data = {
                subjects: mixDailySubjects(movies && movies.subjects, shows && shows.subjects, itemsPerTag, tagConfig.title, dayIndex),
                error: (movies && movies.error) || (shows && shows.error)
            };
        } else {
            const poolSize = oldApiSort === 'time' ? 24 : 36;
            data = await fetchPool(oldApiType, poolSize);
            if (data && Array.isArray(data.subjects)) {
                data = { ...data, subjects: pickDailySubjects(data.subjects, itemsPerTag, tagConfig.title, dayIndex) };
            }
        }
    }
    
    } catch (error) {
        data = { subjects: [], error };
    }
    if (feedToken !== window.homeFeedToken) return;
    try {
        if (data && data.subjects && data.subjects.length > 0) {
            renderDoubanCardsAsCarousel(data, carouselTrack);
            const hero = tagConfig.shortDrama ? null : document.getElementById('home-hero');
            if (hero && hero.querySelector('.cinema-hero-placeholder') && typeof renderHomeHeroCarousel === 'function') {
                renderHomeHeroCarousel(data.subjects, tagConfig.title);
            }
        } else {
            carouselTrack.innerHTML = data && data.error
                ? '<div class="col-span-full list-status">加载失败 <button type="button" data-home-retry>重试</button></div>'
                : `<div class="text-gray-400 p-4">${tagConfig.title}: 暂无内容</div>`;
        }
    } catch (error) {
        console.error(`处理豆瓣首页数据失败 (Title: ${tagConfig.title}):`, error);
        carouselTrack.innerHTML = '<div class="col-span-full list-status">加载失败 <button type="button" data-home-retry>重试</button></div>';
    }
}

function openHomeSectionInLibrary(tagConfig) {
    if (!tagConfig || typeof navigateToTab !== 'function') return;
    const params = tagConfig.apiParams || {};
    const typeHint = tagConfig.typeForCatView || tagConfig.type || 'movie';
    const isTv = ['tv', '电视剧', '综艺'].includes(typeHint);
    const sortToOld = { T: 'recommend', R: 'time', S: 'rank' };
    const sortToNew = { recommend: 'T', time: 'R', rank: 'S' };
    const rawSort = params.sort || tagConfig.apiSort || 'recommend';
    const oldSort = sortToOld[rawSort] || (sortToNew[rawSort] ? rawSort : 'recommend');
    let tag = tagConfig.apiTag || '热门';
    if (tagConfig.useNewApi) tag = params.genres || params.countries || params.tags || tag;
    if (tag === '电影' || tag === '电视剧') tag = '热门';

    let libraryType = isTv ? '电视剧' : '电影';
    if (tag === '综艺') libraryType = '综艺';
    else if (tag === '动画' || tag === '日本动画') libraryType = '动漫';
    else if (tagConfig.shortDrama) libraryType = '短剧';
    else if (tagConfig.title === '热门推荐' || tagConfig.title === '最新上线') libraryType = '全部';
    if (tagConfig.libraryType) libraryType = tagConfig.libraryType;

    window.libraryActiveType = libraryType;
    window.libraryJumpChannel = libraryType;
    window.libraryChannelNeedsReset = false;
    sessionStorage.setItem('libraryActiveType', libraryType);

    const tvRegions = { '美剧': '美国', '英剧': '英国', '韩剧': '韩国', '日剧': '日本', '国产剧': '中国大陆', '港剧': '香港' };
    const region = tvRegions[tag] || (['华语', '欧美', '韩国', '日本'].includes(tag) ? tag : '');
    // 最新和高分已由排序表达，避免筛选栏重复显示
    const coveredBySort = (tag === '最新' && oldSort === 'time') || (tag === '豆瓣高分' && oldSort === 'rank');
    const filters = {
        selectedContentType: isTv ? '电视剧' : '电影',
        selectedTheme: region || coveredBySort ? '热门' : tag,
        selectedRegion: region,
        apiType: isTv ? 'tv' : 'movie',
        apiTag: isTv ? '热门' : '电影',
        sort: oldSort,
        start: 0
    };
    window.currentOldApiFilters = filters;
    const state = { mode: 'oldApi', filters };

    sessionStorage.setItem('filterPageState', JSON.stringify({ ...state, scrollTop: 0, resultsHTML: '', resultsCount: '0', noMoreItems: false }));
    if (typeof closeLibraryFilterSheet === 'function') closeLibraryFilterSheet();
    navigateToTab('filter');
    window.scrollTo(0, 0);
    if (typeof applySearchPageFilters === 'function') applySearchPageFilters();
}

document.addEventListener('click', function (event) {
    const retry = event.target.closest && event.target.closest('[data-home-retry]');
    if (retry) {
        const section = retry.closest('.home-tag-section');
        const more = section && section.querySelector('[data-home-more]');
        const track = section && section.querySelector('.home-recommend-grid');
        const tagConfig = more && (window.homePageActiveTags || []).find(tag => tag.title === more.dataset.homeMore);
        if (tagConfig && track) loadHomeSection(tagConfig, track);
        else initHomePageDoubanContent();
        return;
    }
    if (event.target.closest && event.target.closest('[data-channel-retry]')) {
        window.noMoreCategoryItems = false;
        loadMoreCategoryItems(window.currentCategoryPageStart === 0);
        return;
    }
    const moreButton = event.target.closest && event.target.closest('[data-home-more]');
    if (!moreButton) return;
    const tagConfig = (window.homePageActiveTags || []).find(tag => tag.title === moreButton.dataset.homeMore);
    openHomeSectionInLibrary(tagConfig);
});

function initHomePageDoubanContent() {
    const recommendationsContainer = document.getElementById('douban-recommendations-container');
    if (!recommendationsContainer) return;
    recommendationsContainer.innerHTML = '';
    window.homeFeedToken = (window.homeFeedToken || 0) + 1;
    window.homeFeedApiMode = 'ready';
    if (typeof resetHomeHero === 'function') resetHomeHero();
    if (typeof renderContinueWatching === 'function') renderContinueWatching();

    if (localStorage.getItem('doubanEnabled') !== 'true') {
        if (typeof resetHomeHero === 'function') resetHomeHero('豆瓣推荐已关闭');
        recommendationsContainer.innerHTML = '<p class="text-center text-gray-500 py-8">豆瓣推荐已关闭。请在设置中开启。</p>';
        return;
    }

    const selectedSections = getSelectedHomeSections();
    window.homePageActiveTags = HOME_SECTION_CATALOG.filter(section => selectedSections.includes(section.id));

    window.homePageCurrentTagIndex = 0;
    window.noMoreHomePageTags = false;
    window.isLoadingHomePageItems = false;
    
    let existingBottomSpinner = document.getElementById('home-page-bottom-spinner');
    if (existingBottomSpinner) existingBottomSpinner.remove();
    let existingAllLoadedMessage = recommendationsContainer.querySelector('.all-loaded-message');
    if (existingAllLoadedMessage) existingAllLoadedMessage.remove();


    if (window.homePageActiveTags.length === 0) {
        recommendationsContainer.innerHTML = '<p class="text-center text-gray-500 py-8">暂无可推荐的豆瓣内容分类。</p>';
        return;
    }
    if (window.homePageActiveTags.every(section => section.shortDrama) && typeof renderHomeHeroCarousel === 'function') {
        const feedToken = window.homeFeedToken;
        fetchHomeSectionPool('movie', '热门', 'recommend', 30).then(pool => {
            if (feedToken !== window.homeFeedToken) return;
            const subjects = pickDailySubjects(pool && pool.subjects, window.homePageItemsPerTag, '热门推荐', getHomeDayIndex());
            if (subjects && subjects.length) renderHomeHeroCarousel(subjects, '热门推荐');
        }).catch(() => {});
    }
    loadNextBatchOfHomePageTags(); 
}


let doubanToggleListenerBound = false;

function initDouban(options = {}) { 
    
    const initialState = options.initialState || null;
    const isFirstLoadOrForceMain = !sessionStorage.getItem('doubanState') && !initialState || options.forceMainView;

    if (initialState && !options.forceMainView) { // 只有在有 initialState 且不是 forceMainView 时才使用它
        window.doubanMovieTvCurrentSwitch = initialState.doubanType || 'movie';
        window.doubanCurrentTag = initialState.selectedTag || '热门';
    } else {
        const storedDoubanStateStr = sessionStorage.getItem('doubanState');
        if (storedDoubanStateStr && !options.forceMainView) { // 只有在有 storedState 且不是 forceMainView 时才使用它
            try {
                const storedState = JSON.parse(storedDoubanStateStr);
                window.doubanMovieTvCurrentSwitch = storedState.doubanType || 'movie';
                window.doubanCurrentTag = storedState.selectedTag || '热门';
            } catch (e) { 
                window.doubanMovieTvCurrentSwitch = 'movie';
                window.doubanCurrentTag = isFirstLoadOrForceMain ? '__HOME__' : '热门'; // 默认或强制首页时用特殊标记
            }
        } else { // 首次加载，或强制主页，或没有有效 storedState
            window.doubanMovieTvCurrentSwitch = 'movie'; // 保持这个默认，因为 initHomePageDoubanContent 依赖它
            window.doubanCurrentTag = isFirstLoadOrForceMain ? '__HOME__' : '热门'; // 默认或强制首页时用特殊标记
        }
    }

    const doubanToggle = document.getElementById('doubanToggle');
    if (doubanToggle) {
        const isEnabled = localStorage.getItem('doubanEnabled') === 'true';
        doubanToggle.checked = isEnabled;
        const toggleBg = doubanToggle.nextElementSibling;
        const toggleDot = toggleBg ? toggleBg.nextElementSibling : null;
        if (toggleBg && toggleDot) {
            if (isEnabled) { 
                toggleBg.classList.add('bg-pink-600'); 
                toggleDot.classList.add('translate-x-6'); 
            } else {
                toggleBg.classList.remove('bg-pink-600');
                toggleDot.classList.remove('translate-x-6');
            }
            if (!doubanToggleListenerBound) {
            doubanToggleListenerBound = true;
            doubanToggle.addEventListener('change', function(e) {
                const isChecked = e.target.checked;
                localStorage.setItem('doubanEnabled', isChecked);
                if (isChecked) {
                    toggleBg.classList.add('bg-pink-600');
                    toggleDot.classList.add('translate-x-6');
                } else {
                    toggleBg.classList.remove('bg-pink-600');
                    toggleDot.classList.remove('translate-x-6');
                }
                sessionStorage.removeItem('homePageState');
                for (let i = 0; i < sessionStorage.length; i++) {
                    const key = sessionStorage.key(i);
                    if (key && key.startsWith('douban_api_cache_')) {
                        sessionStorage.removeItem(key);
                        i--; 
                    }
                }
                initHomePageDoubanContent(); 
            });
            }
        }
    }

    window.homepageTopNavTags = [
        { title: '首页', home: true },
        { title: '电视剧', typeForCatView: 'tv', apiTag: '热门', apiSort: 'recommend', useNewApi: true, apiParams: { tags: '电视剧', sort: 'T' } },
        { title: '电影', typeForCatView: 'movie', apiTag: '热门', apiSort: 'recommend', useNewApi: true, apiParams: { tags: '电影', sort: 'T' } },
        { title: '综艺', typeForCatView: '综艺', apiTag: '综艺', apiSort: 'recommend', useNewApi: true, apiParams: { tags: '综艺', sort: 'T' } },
        { title: '动漫', typeForCatView: '动画', apiTag: '动画', apiSort: 'recommend', useNewApi: true, apiParams: { tags: '动画', sort: 'T' } },
        { title: '短剧', typeForCatView: '短剧', apiTag: '短剧', apiSort: 'recommend', useNewApi: false, shortDrama: true },
        { title: '纪录片', typeForCatView: '纪录片', apiTag: '纪录片', apiSort: 'recommend', useNewApi: false, channel: 'documentary' },
        { title: '漫剧', typeForCatView: '漫剧', apiTag: '漫剧', apiSort: 'recommend', useNewApi: false, channel: 'comic' },
        { title: '少儿', typeForCatView: '少儿', apiTag: '儿童', apiSort: 'recommend', useNewApi: false, channel: 'kids' }
    ];


    if (typeof renderDoubanTags === 'function') {
        // 传递 isFirstLoadOrForceMain 给 renderDoubanTags
        renderDoubanTags(window.homepageTopNavTags, isFirstLoadOrForceMain); 
    } else {
        console.error('renderDoubanTags not found in initDouban');
    }
    
    if (isFirstLoadOrForceMain) {
        if (typeof showHomeMainFeed === 'function') showHomeMainFeed();
        initHomePageDoubanContent();
    } else if (!document.getElementById('page-home') || document.getElementById('page-home').classList.contains('hidden')) {
        // 当前在其他页面时保持不动，回到首页时再按保存的状态恢复
    } else if (window.doubanCurrentTag && window.doubanCurrentTag !== '__HOME__' && window.doubanCurrentTag !== '首页') {
        const activeTagConfig = (window.homepageTopNavTags || []).find(tag => tag.title === window.doubanCurrentTag);
        if (activeTagConfig && typeof openHomeChannel === 'function') {
            if (!(isHomeChannelVisible() && window.currentCategoryViewTag === activeTagConfig.title)) openHomeChannel(activeTagConfig);
        } else {
            initHomePageDoubanContent();
        }
    } else if (!document.querySelector('#douban-recommendations-container .home-tag-section')) {
        initHomePageDoubanContent();
    }
    
    let tagToSave = isFirstLoadOrForceMain ? '__HOME__' : window.doubanCurrentTag;
    sessionStorage.setItem('doubanState', JSON.stringify({ doubanType: window.doubanMovieTvCurrentSwitch, selectedTag: tagToSave }));
}

function isHomeChannelVisible() {
    const homePage = document.getElementById('page-home');
    const channelFeed = document.getElementById('home-channel-feed');
    return !!(homePage && !homePage.classList.contains('hidden') && channelFeed && !channelFeed.classList.contains('hidden'));
}

function showHomeMainFeed() {
    window.homeChannelOpen = false;
    window.doubanCurrentTag = '__HOME__';
    sessionStorage.setItem('doubanState', JSON.stringify({ doubanType: window.doubanMovieTvCurrentSwitch, selectedTag: '__HOME__' }));
    const mainFeed = document.getElementById('home-main-feed');
    const channelFeed = document.getElementById('home-channel-feed');
    if (mainFeed) mainFeed.classList.remove('hidden');
    if (channelFeed) channelFeed.classList.add('hidden');
}

function openHomeChannel(tagConfig) {
    if (!tagConfig || tagConfig.home) {
        showHomeMainFeed();
        if (typeof initHomePageDoubanContent === 'function') initHomePageDoubanContent();
        return;
    }

    const pageHome = document.getElementById('page-home');
    const categoryViewPage = document.getElementById('page-category-view');
    const mainFeed = document.getElementById('home-main-feed');
    const channelFeed = document.getElementById('home-channel-feed');
    const gridEl = document.getElementById('home-channel-grid');
    const spinner = document.getElementById('home-channel-spinner');

    document.querySelectorAll('.page-content').forEach(page => {
        if (page.id !== 'page-home') page.classList.add('hidden');
    });
    if (pageHome) pageHome.classList.remove('hidden');
    if (categoryViewPage) categoryViewPage.classList.add('hidden');
    if (mainFeed) mainFeed.classList.add('hidden');
    if (channelFeed) channelFeed.classList.remove('hidden');

    document.querySelectorAll('#bottomNav .nav-item').forEach(item => {
        item.classList.remove('active');
        if (item.dataset.page === 'home') item.classList.add('active');
    });
    sessionStorage.setItem('activeTab', 'home');
    sessionStorage.setItem('previousTab', 'home');

    window.homeChannelOpen = true;
    window.categoryLoadToken = (window.categoryLoadToken || 0) + 1;
    window.doubanCurrentTag = tagConfig.title;
    window.currentCategoryViewTag = tagConfig.title;
    window.currentCategoryViewType = tagConfig.typeForCatView;
    window.currentCategorySourceConfig = tagConfig;
    window.currentCategoryPageStart = 0;
    window.isLoadingCategoryItems = false;
    window.noMoreCategoryItems = false;
    if (gridEl) gridEl.innerHTML = '';
    if (spinner) {
        spinner.classList.remove('hidden');
        spinner.innerHTML = '<p>正在加载...</p>';
    }
    sessionStorage.setItem('doubanState', JSON.stringify({
        doubanType: window.doubanMovieTvCurrentSwitch,
        selectedTag: tagConfig.title
    }));
    loadMoreCategoryItems(true);
    window.scrollTo(0, 0);
}

function getActiveCategorySurface() {
    if (isHomeChannelVisible()) {
        return {
            page: document.getElementById('page-home'),
            grid: document.getElementById('home-channel-grid'),
            spinner: document.getElementById('home-channel-spinner')
        };
    }
    const categoryViewPage = document.getElementById('page-category-view');
    if (categoryViewPage && !categoryViewPage.classList.contains('hidden')) {
        return {
            page: categoryViewPage,
            grid: document.getElementById('category-items-grid'),
            spinner: document.getElementById('category-loading-spinner')
        };
    }
    return null;
}

function navigateToCategoryView(categoryName, type, sourceConfig = null) {
    window.homeChannelOpen = false;
    window.categoryLoadToken = (window.categoryLoadToken || 0) + 1;
    document.querySelectorAll('.page-content').forEach(p => {
        if (p.id !== 'page-category-view') { 
            p.classList.add('hidden');
        }
    });

    const categoryViewPage = document.getElementById('page-category-view');
    if (categoryViewPage) {
        categoryViewPage.classList.remove('hidden');
    } else {
        console.error('page-category-view not found!');
        return;
    }
    
    document.querySelectorAll('#bottomNav .nav-item').forEach(item => {
        item.classList.remove('active');
        if (item.dataset.page === 'home') {
            item.classList.add('active');
        }
    });
    sessionStorage.setItem('activeTab', 'home'); 
    sessionStorage.setItem('previousTab', 'home'); 

    window.currentCategoryViewTag = categoryName;
    window.currentCategoryViewType = type;
    window.currentCategorySourceConfig = sourceConfig; 

    window.currentCategoryPageStart = 0;
    window.isLoadingCategoryItems = false;
    window.noMoreCategoryItems = false;

    const titleEl = document.getElementById('category-view-title');
    if (titleEl) titleEl.textContent = categoryName;
    
    const gridEl = document.getElementById('category-items-grid');
    if (gridEl) gridEl.innerHTML = ''; 

    loadMoreCategoryItems(true); 

    window.scrollTo(0, 0); 
}

// 把剧集和电影两路内容交错成一页
async function fetchMixedChannelPage(fetchTv, fetchMovie, start) {
    const half = window.categoryItemsPerPage / 2;
    const [tv, movie] = await Promise.all([fetchTv(start, half), fetchMovie(start, half)]);
    const shows = (tv && tv.subjects) || [];
    const movies = (movie && movie.subjects) || [];
    const error = (tv && tv.error) || (movie && movie.error);
    if (error && !shows.length && !movies.length) return { subjects: [], error };
    return {
        subjects: mixLibrarySubjects(shows, movies),
        hasMore: shows.length >= half || movies.length >= half,
        nextStart: start + half
    };
}

function fetchHomeChannelPage(channel, start) {
    if (channel === 'comic') return fetchComicDramas(start);
    if (channel === 'kids') {
        return fetchMixedChannelPage(
            (offset, count) => fetchDoubanRecommend('tv', '儿童,动画', offset, count),
            (offset, count) => fetchDoubanRecommend('movie', '儿童,动画', offset, count),
            start
        );
    }
    return fetchMixedChannelPage(
        (offset, count) => fetchOldApiSubjects('tv', '纪录片', 'recommend', count, offset),
        (offset, count) => fetchOldApiSubjects('movie', '纪录片', 'recommend', count, offset),
        start
    );
}

async function loadMoreCategoryItems(isInitialLoad = false) {
    const surface = getActiveCategorySurface();
    const sourceTagConfig = window.currentCategorySourceConfig; 

    if (!surface || !surface.page) {
        window.isLoadingCategoryItems = false;
        return;
    }
    if (window.isLoadingCategoryItems || window.noMoreCategoryItems) return;

    window.isLoadingCategoryItems = true;
    const requestToken = window.categoryLoadToken || 0;
    const spinner = surface.spinner;
    if (spinner) spinner.classList.remove('hidden');

    if (spinner) spinner.innerHTML = '<p>正在加载...</p>';

    try {
        let data;
        if (sourceTagConfig && (sourceTagConfig.shortDrama || sourceTagConfig.title === '短剧')) {
            data = await fetchShortDramas(window.currentCategoryPageStart);
        } else if (sourceTagConfig && sourceTagConfig.channel) {
            data = await fetchHomeChannelPage(sourceTagConfig.channel, window.currentCategoryPageStart);
        } else {
            const apiTag = sourceTagConfig ? (sourceTagConfig.apiTag || sourceTagConfig.title) : window.currentCategoryViewTag;
            let type = sourceTagConfig ? sourceTagConfig.typeForCatView : window.currentCategoryViewType;
            if (type !== 'movie' && type !== 'tv') type = type === '综艺' ? 'tv' : 'movie';
            let sort = 'recommend';
            if (sourceTagConfig && sourceTagConfig.useNewApi && sourceTagConfig.apiParams && sourceTagConfig.apiParams.sort) {
                sort = ({ T: 'recommend', R: 'time', S: 'rank' })[sourceTagConfig.apiParams.sort] || 'recommend';
            } else if (sourceTagConfig && !sourceTagConfig.useNewApi && sourceTagConfig.apiSort) {
                sort = sourceTagConfig.apiSort;
            }
            data = await fetchOldApiSubjects(type, apiTag, sort, window.categoryItemsPerPage, window.currentCategoryPageStart);
        }

        if (requestToken !== (window.categoryLoadToken || 0)) {
            return;
        }
        
        if (!data || !data.subjects || !Array.isArray(data.subjects)) {
            console.error("Invalid data structure for category items:", data);
            window.noMoreCategoryItems = true;
            if (spinner) spinner.innerHTML = isInitialLoad ? '<p class="text-gray-500">此分类下暂无内容</p>' : '<p class="text-gray-500">没有更多内容了</p>';
            window.isLoadingCategoryItems = false;
            return;
        }

        if (data.error && !data.subjects.length) throw data.error;

        if (typeof renderCategoryGridCards === 'function') { 
            renderCategoryGridCards(data, surface.grid);
        } else {
            console.error('renderCategoryGridCards function not found');
        }

        if (data.subjects.length === 0 && isInitialLoad) {
             window.noMoreCategoryItems = true;
             if (spinner) spinner.innerHTML = '';
        } else if (data.hasMore !== undefined ? !data.hasMore : data.subjects.length < window.categoryItemsPerPage) {
            window.noMoreCategoryItems = true;
            if (spinner) spinner.innerHTML = '<p class="text-gray-500">没有更多内容了</p>';
        }
        window.currentCategoryPageStart = data.nextStart !== undefined ? data.nextStart : window.currentCategoryPageStart + data.subjects.length;
    } catch (error) {
        if (requestToken !== (window.categoryLoadToken || 0)) {
            return;
        }
        console.error("Error loading category items:", error);
        if (spinner) spinner.innerHTML = '<div class="list-status">加载失败 <button type="button" data-channel-retry>重试</button></div>';
        window.noMoreCategoryItems = true; 
    } finally {
        if (requestToken === (window.categoryLoadToken || 0)) {
            window.isLoadingCategoryItems = false;
            if (!window.noMoreCategoryItems && spinner) {
                spinner.classList.add('hidden');
            }
        }
    }
}

function handleScroll() {
    // Use documentElement for better compatibility across browsers/platforms
    const scrollTop = document.documentElement.scrollTop || document.body.scrollTop;
    const scrollHeight = document.documentElement.scrollHeight;
    const clientHeight = document.documentElement.clientHeight;

    const isNearBottom = scrollTop + clientHeight >= scrollHeight - 300;

    if (!isNearBottom) return;

    const categoryViewPage = document.getElementById('page-category-view');
    const homePage = document.getElementById('page-home');
    const filterPage = document.getElementById('page-filter');

    if ((categoryViewPage && !categoryViewPage.classList.contains('hidden')) || isHomeChannelVisible()) {
        loadMoreCategoryItems(false);
    } else if (homePage && !homePage.classList.contains('hidden') && localStorage.getItem('doubanEnabled') === 'true') {
        if (!window.isLoadingHomePageItems && !window.noMoreHomePageTags) {
            const recommendationsContainer = document.getElementById('douban-recommendations-container');
            if (recommendationsContainer && recommendationsContainer.offsetParent !== null) {
                loadNextBatchOfHomePageTags();
            }
        }
    } else if (filterPage && !filterPage.classList.contains('hidden')) {
        if (typeof handleSearchPageScroll === 'function') {
            handleSearchPageScroll();
        }
    }
}

window.addEventListener('scroll', handleScroll, { passive: true });
