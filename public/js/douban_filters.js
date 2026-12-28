const LIBRARY_DEFAULT_FILTERS = {
    selectedContentType: '电影',
    selectedTheme: '热门',
    selectedRegion: '',
    apiType: 'movie',
    apiTag: '电影',
    sort: 'rank',
    start: 0
};
const LIBRARY_TV_GENRES = ['喜剧', '爱情', '动作', '科幻', '动画', '悬疑', '犯罪', '惊悚', '冒险', '音乐', '历史', '奇幻', '恐怖', '战争', '传记', '歌舞', '武侠', '灾难', '西部', '纪录片'];

window.currentOldApiFilters = { ...LIBRARY_DEFAULT_FILTERS };
window.isLoadingSearchPageFilters = false;
window.noMoreSearchPageFilterItems = false;

function normalizeLibraryFilters(filters) {
    const next = { ...LIBRARY_DEFAULT_FILTERS, ...filters };
    const isTv = next.selectedContentType === '电视剧';
    next.selectedContentType = isTv ? '电视剧' : '电影';
    next.apiType = isTv ? 'tv' : 'movie';
    next.apiTag = isTv ? '热门' : '电影';
    if (!next.selectedTheme || next.selectedTheme === '全部') next.selectedTheme = '热门';
    return next;
}

function initDoubanFilterControls() {
    let saved = null;
    try {
        const state = JSON.parse(sessionStorage.getItem('filterPageState') || 'null');
        if (state && state.mode === 'oldApi' && state.filters) saved = state.filters;
    } catch (e) { /* use defaults */ }
    window.currentOldApiFilters = normalizeLibraryFilters(saved || {});
    if (typeof renderLibraryChrome === 'function') renderLibraryChrome();
}

const SHORT_DRAMA_PAGE_SIZE = 20;
const shortDramaCache = new Map();
let shortDramaSource = null;

function getShortDramaSourceBase(apiId) {
    if (String(apiId).startsWith('custom_')) {
        const custom = typeof getCustomApiInfo === 'function' ? getCustomApiInfo(String(apiId).replace('custom_', '')) : null;
        return custom && !custom.isAdult ? custom.url : '';
    }
    const site = API_SITES[apiId];
    return site && !site.unavailable && !site.adult ? site.api : '';
}

async function findShortDramaCategory(apiId) {
    const base = getShortDramaSourceBase(apiId);
    if (!base || !isSafeHttpUrl(base)) throw new Error('no source');
    const data = await fetchSearchJson(base + '/api.php/provide/vod/?ac=list');
    const classes = (data && data.class) || [];
    const category = classes.find(item => /^(短剧|短剧大全|爽文短剧)$/.test(String(item.type_name || '').trim()));
    if (!category) throw new Error('no short drama category');
    const source = { apiId, base, typeId: category.type_id };
    const first = await fetchShortDramaPage(source, 1, '');
    if (!first.length) throw new Error('empty short drama category');
    shortDramaCache.set(`${apiId}::1`, first);
    return source;
}

async function fetchShortDramaPage(source, page, year) {
    const yearParam = year ? `&year=${encodeURIComponent(year)}` : '';
    const data = await fetchSearchJson(`${source.base}/api.php/provide/vod/?ac=videolist&t=${encodeURIComponent(source.typeId)}&pg=${page}${yearParam}`);
    const list = (data && Array.isArray(data.list)) ? data.list : [];
    const subjects = filterSearchResults(list)
        .filter(item => item && item.vod_id && item.vod_name && item.vod_play_url && !/擦边/.test(String(item.type_name || '')))
        .map(item => ({
            id: `${source.apiId}_${item.vod_id}`,
            title: String(item.vod_name).trim(),
            cover: isSafeHttpUrl(item.vod_pic) ? item.vod_pic : '',
            rate: '',
            meta: String(item.vod_remarks || source.label || '短剧'),
            vodId: String(item.vod_id),
            sourceCode: source.apiId
        }));
    subjects.hasMore = list.length > 0 && page < Number(data.pagecount || 0);
    return subjects;
}

// 短剧直接取自已启用片源的短剧分类
async function fetchShortDramas(start = 0, options = {}) {
    const page = Math.floor(start / SHORT_DRAMA_PAGE_SIZE) + 1;
    const year = options.year || '';
    try {
        if (!shortDramaSource || !selectedAPIs.includes(shortDramaSource.apiId)) {
            const candidates = selectedAPIs.filter(id => getShortDramaSourceBase(id)).slice(0, 3);
            if (!candidates.length) return { subjects: [] };
            shortDramaSource = await Promise.any(candidates.map(findShortDramaCategory));
        }
        const key = `${shortDramaSource.apiId}:${year}:${page}`;
        if (!shortDramaCache.has(key)) shortDramaCache.set(key, await fetchShortDramaPage(shortDramaSource, page, year));
        const subjects = shortDramaCache.get(key);
        return { subjects, hasMore: subjects.hasMore, nextStart: page * SHORT_DRAMA_PAGE_SIZE };
    } catch (error) {
        console.warn('短剧加载失败:', error);
        return { subjects: [], error: { msg: '短剧加载失败' } };
    }
}

const comicDramaCache = new Map();
let comicDramaSource = null;
const COMIC_DRAMA_FALLBACK_APIS = ['bfzy', 'wujin', 'mdzy', 'jisu', 'zuid'];

async function findComicDramaCategory(apiId) {
    const base = getShortDramaSourceBase(apiId);
    if (!base || !isSafeHttpUrl(base)) throw new Error('no source');
    const data = await fetchSearchJson(base + '/api.php/provide/vod/?ac=list');
    const category = ((data && data.class) || []).find(item => /^(AI)?漫剧$/i.test(String(item.type_name || '').trim()));
    if (!category) throw new Error('no comic drama category');
    const source = { apiId, base, typeId: category.type_id, label: '漫剧' };
    const first = await fetchShortDramaPage(source, 1, '');
    if (!first.length) throw new Error('empty comic drama category');
    comicDramaCache.set(`${apiId}::1`, first);
    return source;
}

// 漫剧取自片源的漫剧分类，已启用片源没有时再找其他内置片源
async function fetchComicDramas(start = 0, options = {}) {
    const page = Math.floor(start / SHORT_DRAMA_PAGE_SIZE) + 1;
    const year = options.year || '';
    try {
        const selection = selectedAPIs.join(',');
        if (!comicDramaSource || comicDramaSource.selection !== selection) {
            const selected = selectedAPIs.filter(id => getShortDramaSourceBase(id));
            const fallback = COMIC_DRAMA_FALLBACK_APIS.filter(id => !selected.includes(id) && getShortDramaSourceBase(id));
            const known = COMIC_DRAMA_FALLBACK_APIS.filter(id => selected.includes(id));
            const others = selected.filter(id => !known.includes(id));
            let source = null;
            for (const id of known) {
                source = await findComicDramaCategory(id).catch(() => null);
                if (source) break;
            }
            if (!source && others.length) source = await Promise.any(others.map(findComicDramaCategory)).catch(() => null);
            for (const id of fallback) {
                if (source) break;
                source = await findComicDramaCategory(id).catch(() => null);
            }
            if (!source) return { subjects: [], error: { msg: '漫剧加载失败' } };
            source.selection = selection;
            comicDramaSource = source;
        }
        const key = `${comicDramaSource.apiId}:${year}:${page}`;
        if (!comicDramaCache.has(key)) comicDramaCache.set(key, await fetchShortDramaPage(comicDramaSource, page, year));
        const subjects = comicDramaCache.get(key);
        return { subjects, hasMore: subjects.hasMore, nextStart: page * SHORT_DRAMA_PAGE_SIZE };
    } catch (error) {
        console.warn('漫剧加载失败:', error);
        return { subjects: [], error: { msg: '漫剧加载失败' } };
    }
}

let libraryRequestId = 0;

function applySearchPageFilters(isLoadingMore = false) {
    return applyOldApiFilters(isLoadingMore);
}

function fetchOldApiSubjects(type, tag, sort, limit, start) {
    return fetchDoubanData(`https://movie.douban.com/j/search_subjects?type=${type}&tag=${encodeURIComponent(tag)}&sort=${sort}&page_limit=${limit}&page_start=${start}`);
}

async function fetchLibraryGenreSubjects(type, genre, sort, limit, start) {
    const data = await fetchNewDoubanSearch({
        tags: type,
        genres: genre,
        sort: { recommend: 'T', time: 'R', rank: 'S' }[sort] || 'T',
        start: String(start),
        range: '0,10'
    });
    return { subjects: ((data && data.subjects) || []).slice(0, limit), error: data && data.error };
}

// 旧接口部分电影类型在综合排序下没有结果，改用新接口
function fetchLibraryMovieSubjects(tag, sort, limit, start) {
    if (sort === 'recommend' && ['动作', '喜剧', '爱情', '科幻', '悬疑', '恐怖'].includes(tag)) {
        return fetchLibraryGenreSubjects('电影', tag, sort, limit, start);
    }
    return fetchOldApiSubjects('movie', tag, sort, limit, start);
}

// 旧接口的电视剧只支持少量标签，其余类型改用新接口查询
async function fetchLibraryTvSubjects(tag, sort, limit, start) {
    const tvTags = ['热门', '美剧', '英剧', '韩剧', '日剧', '国产剧', '港剧', '日本动画', '综艺', '纪录片'];
    const tagMap = { '华语': '国产剧', '欧美': '美剧', '韩国': '韩剧', '日本': '日剧', '动画': '日本动画', '最新': '热门', '豆瓣高分': '热门' };
    const mapped = tagMap[tag] || tag;
    if (tvTags.includes(mapped)) {
        const tvSort = sort !== 'recommend' ? sort : tag === '最新' ? 'time' : tag === '豆瓣高分' ? 'rank' : sort;
        return fetchOldApiSubjects('tv', mapped, tvSort, limit, start);
    }
    if (!LIBRARY_TV_GENRES.includes(tag)) return { subjects: [] };
    return fetchLibraryGenreSubjects('电视剧', tag, sort, limit, start);
}

const LIBRARY_GENRES = ['喜剧', '爱情', '动作', '科幻', '悬疑', '剧情', '动画', '犯罪', '惊悚', '恐怖', '奇幻', '冒险', '家庭', '战争', '历史', '古装', '武侠', '传记', '音乐', '歌舞', '运动', '灾难', '纪录片'];
const LIBRARY_SHOW_GENRES = ['真人秀', '脱口秀', '喜剧', '音乐', '歌舞', '运动'];
const LIBRARY_REGIONS = ['中国大陆', '香港', '台湾', '美国', '英国', '日本', '韩国', '法国', '德国', '意大利', '西班牙', '印度', '泰国', '俄罗斯', '加拿大', '澳大利亚'];
const LIBRARY_RATINGS = ['6分以上', '7分以上', '8分以上', '9分以上'];
const LIBRARY_REGION_ALIASES = { '华语': '中国大陆', '欧美': '美国' };

function getLibraryYears() {
    const now = new Date().getFullYear();
    const years = [];
    for (let y = now; y > now - 10; y--) years.push(String(y));
    [2015, 2010, 2005, 2000, 1995, 1990].forEach(function(y) {
        if (!years.includes(String(y))) years.push(String(y));
    });
    return years;
}

function libraryRatingRange(rating) {
    const min = parseInt(rating, 10);
    return min ? min + ',10' : '0,10';
}

// 旧接口一次只能用一个标签，组合筛选改走新接口
function buildLibraryCombinedQuery(filters, libraryType) {
    const typeTags = { '全部': '', '电影': '电影', '电视剧': '电视剧', '综艺': '综艺', '动漫': '动画', '短剧': '短片' };
    const type = typeTags[libraryType] !== undefined ? libraryType : (filters.apiType === 'tv' ? '电视剧' : '电影');
    const baseTag = typeTags[type];
    const theme = filters.selectedTheme || '';
    const region = filters.selectedRegion || '';
    const year = filters.selectedYear || '';
    const rating = filters.selectedRating || '';
    const isBase = !theme || ['热门', '全部', baseTag].includes(theme) || (type === '动漫' && theme === '日本动画');
    const genre = isBase ? '' : theme;
    const active = [genre, region, year, rating].filter(Boolean).length;
    if (!active) return null;

    const country = LIBRARY_REGION_ALIASES[region] || region;
    const genreOk = !genre || LIBRARY_GENRES.includes(genre) || LIBRARY_SHOW_GENRES.includes(genre);
    const regionOk = !region || LIBRARY_REGIONS.includes(country);
    if (!genreOk || !regionOk) {
        if (!year && !rating) return null;
    }

    const needsCombined = year || rating || active > 1 ||
        (region && !['华语', '欧美', '韩国', '日本'].includes(region)) ||
        (genre && !['喜剧', '爱情', '动作', '科幻', '悬疑', '剧情', '动画'].includes(genre)) ||
        (genre && ['综艺', '动漫', '短剧'].includes(type));
    if (!needsCombined) return null;

    const tags = [baseTag, year].filter(Boolean).join(',');
    return {
        tags: tags,
        genres: genreOk ? genre : '',
        countries: region ? (regionOk ? country : '') : (theme === '日本动画' ? '日本' : ''),
        sort: { recommend: 'T', time: 'R', rank: 'S' }[filters.sort] || 'T',
        range: libraryRatingRange(rating)
    };
}

function mixLibrarySubjects(movies, shows) {
    const mixed = [];
    const seen = new Set();
    const push = function(item) {
        if (!item) return;
        const key = String(item.id || item.title);
        if (seen.has(key)) return;
        seen.add(key);
        mixed.push(item);
    };
    const length = Math.max(movies.length, shows.length);
    for (let i = 0; i < length; i++) {
        push(movies[i]);
        push(shows[i]);
    }
    return mixed;
}

const LIBRARY_MULTI_LIMIT = 3;
const LIBRARY_MULTI_STREAMS_PER_PAGE = 4;

function splitLibraryValues(value) {
    return Array.from(new Set(String(value || '').split(',').map(item => item.trim()).filter(Boolean)));
}

function hasLibraryMultiValues(values) {
    return values.some(value => splitLibraryValues(value).length > 1);
}

// 接口一次只能查一个值，把多选拆成多个单选组合
function expandLibraryCombos(regions, genres, years) {
    const list = value => {
        const items = splitLibraryValues(value).slice(0, LIBRARY_MULTI_LIMIT);
        return items.length ? items : [''];
    };
    const r = list(regions), g = list(genres), y = list(years);
    const pending = [];
    r.forEach(region => g.forEach(genre => y.forEach(year => pending.push({ region, genre, year }))));
    // 交错排列，让前几个组合尽量覆盖不同的选项
    const combos = [];
    const used = new Map();
    const cost = combo => ['region', 'genre', 'year'].reduce((sum, key) => sum + (used.get(key + combo[key]) || 0), 0);
    while (pending.length) {
        let best = 0;
        for (let i = 1; i < pending.length; i++) if (cost(pending[i]) < cost(pending[best])) best = i;
        const [combo] = pending.splice(best, 1);
        ['region', 'genre', 'year'].forEach(key => used.set(key + combo[key], (used.get(key + combo[key]) || 0) + 1));
        combos.push(combo);
    }
    return combos;
}

function buildLibraryMultiFetchers(filters, libraryType) {
    if (libraryType === '短剧') {
        const years = splitLibraryValues(filters.selectedYear).slice(0, LIBRARY_MULTI_LIMIT);
        if (years.length < 2) return null;
        return years.map(year => start => fetchShortDramas(start, { year }));
    }

    const typeTags = { '全部': '', '电影': '电影', '电视剧': '电视剧', '综艺': '综艺', '动漫': '动画' };
    const type = typeTags[libraryType] !== undefined ? libraryType : (filters.apiType === 'tv' ? '电视剧' : '电影');
    const baseTag = typeTags[type];
    const theme = filters.selectedTheme || '';
    const isBase = !theme || ['热门', '全部', baseTag].includes(theme) || (type === '动漫' && theme === '日本动画');
    const genre = isBase ? '' : splitLibraryValues(theme).filter(item => LIBRARY_GENRES.includes(item) || LIBRARY_SHOW_GENRES.includes(item)).join(',');
    const region = splitLibraryValues(filters.selectedRegion).map(item => LIBRARY_REGION_ALIASES[item] || item).filter(item => LIBRARY_REGIONS.includes(item)).join(',');
    const year = filters.selectedYear || '';
    const sort = { recommend: 'T', time: 'R', rank: 'S' }[filters.sort] || 'T';
    const range = libraryRatingRange(filters.selectedRating);
    const fallbackCountry = theme === '日本动画' ? '日本' : '';
    if (!hasLibraryMultiValues([region, genre, year])) return null;

    const fetchers = expandLibraryCombos(region, genre, year).map(combo => start => fetchNewDoubanSearch({
        tags: [baseTag, combo.year].filter(Boolean).join(','),
        genres: combo.genre,
        countries: combo.region || fallbackCountry,
        sort,
        range,
        start: String(start)
    }));
    fetchers.sortByRating = sort === 'S';
    return fetchers;
}

async function fetchLibraryMultiPage(filters, fetchers, isLoadingMore, requestId) {
    const pageSize = 20;
    if (!isLoadingMore || !filters.multiState || filters.multiState.offsets.length !== fetchers.length) {
        filters.multiState = { offsets: fetchers.map(() => 0), cursor: 0, seen: [] };
    }
    const state = filters.multiState;
    const seen = new Set(state.seen);
    const result = [];
    let lastError = null;
    let succeeded = false;
    const tried = new Set();

    while (result.length < pageSize) {
        const batch = [];
        for (let step = 0; step < fetchers.length && batch.length < LIBRARY_MULTI_STREAMS_PER_PAGE; step++) {
            const index = (state.cursor + step) % fetchers.length;
            if (state.offsets[index] >= 0 && !tried.has(index)) batch.push(index);
        }
        if (!batch.length) break;
        batch.forEach(index => tried.add(index));

        const pages = new Array(batch.length);
        let next = 0;
        const worker = async () => {
            while (next < batch.length) {
                if (requestId !== libraryRequestId) return;
                const slot = next++;
                const index = batch[slot];
                const pageStart = Math.floor(state.offsets[index] / pageSize) * pageSize;
                try {
                    pages[slot] = { pageStart, data: await fetchers[index](pageStart) };
                } catch (error) {
                    pages[slot] = { pageStart, data: { subjects: [], error } };
                }
            }
        };
        await Promise.all([worker(), worker()]);
        if (requestId !== libraryRequestId) return { subjects: [] };

        const streams = [];
        batch.forEach((index, slot) => {
            const { pageStart, data } = pages[slot];
            const subjects = (data && data.subjects) || [];
            if (data && data.error && !subjects.length) {
                lastError = data.error;
                return;
            }
            succeeded = true;
            const hasNext = data && data.hasMore !== undefined ? data.hasMore : subjects.length >= pageSize;
            streams.push({ index, pageStart, subjects, hasNext, pos: state.offsets[index] - pageStart });
        });

        let progressed = true;
        while (result.length < pageSize && progressed) {
            progressed = false;
            for (const stream of streams) {
                if (result.length >= pageSize) break;
                while (stream.pos < stream.subjects.length) {
                    const item = stream.subjects[stream.pos++];
                    const key = String((item && (item.id || item.title)) || '');
                    if (!item || seen.has(key)) continue;
                    seen.add(key);
                    state.seen.push(key);
                    result.push(item);
                    progressed = true;
                    break;
                }
            }
        }
        streams.forEach(stream => {
            if (stream.pos >= stream.subjects.length) {
                state.offsets[stream.index] = stream.hasNext ? stream.pageStart + pageSize : -1;
                if (stream.hasNext) tried.delete(stream.index);
            } else {
                state.offsets[stream.index] = stream.pageStart + stream.pos;
            }
        });
        if (fetchers.length > LIBRARY_MULTI_STREAMS_PER_PAGE) {
            state.cursor = (batch[batch.length - 1] + 1) % fetchers.length;
        }
        if (result.length >= pageSize / 2) break;
    }

    if (!succeeded && lastError) throw lastError;
    if (fetchers.sortByRating) result.sort((a, b) => (parseFloat(b.rate) || 0) - (parseFloat(a.rate) || 0));
    return {
        subjects: result,
        hasMore: state.offsets.some(offset => offset >= 0),
        nextStart: (Number(filters.start) || 0) + result.length
    };
}

const LIBRARY_CHANNELS_KEY = 'libraryChannels';
const LIBRARY_BASE_CHANNELS = ['全部', '电影', '电视剧', '综艺', '动漫', '短剧'];
const LIBRARY_TV_CHANNELS = { '国产剧': '中国大陆', '韩剧': '韩国', '日剧': '日本', '美剧': '美国', '英剧': '英国', '港剧': '香港' };
const LIBRARY_GENRE_CHANNELS = ['喜剧', '动作', '悬疑', '爱情', '科幻', '古装', '犯罪', '奇幻'];
const LIBRARY_EXTRA_CHANNELS = {
    '纪录片': { kind: 'documentary', pills: ['sort'] },
    '漫剧': { kind: 'comic', pills: ['year'] },
    '少儿': { kind: 'kids', pills: [] }
};
Object.keys(LIBRARY_TV_CHANNELS).forEach(name => {
    LIBRARY_EXTRA_CHANNELS[name] = { kind: 'tv', country: LIBRARY_TV_CHANNELS[name], pills: ['genre', 'year', 'rating', 'sort'] };
});
LIBRARY_GENRE_CHANNELS.forEach(name => {
    LIBRARY_EXTRA_CHANNELS[name] = { kind: 'genre', genre: name, pills: ['region', 'year', 'rating', 'sort'] };
});
const LIBRARY_CHANNEL_GROUPS = [
    { label: '常用', items: LIBRARY_BASE_CHANNELS.concat(['纪录片', '漫剧', '少儿']) },
    { label: '剧集', items: Object.keys(LIBRARY_TV_CHANNELS) },
    { label: '类型', items: LIBRARY_GENRE_CHANNELS }
];
const LIBRARY_CHANNEL_CATALOG = LIBRARY_CHANNEL_GROUPS.flatMap(group => group.items);
const DEFAULT_LIBRARY_CHANNELS = LIBRARY_CHANNEL_GROUPS[0].items;

function getSelectedLibraryChannels() {
    try {
        const saved = JSON.parse(localStorage.getItem(LIBRARY_CHANNELS_KEY) || 'null');
        if (Array.isArray(saved)) {
            const valid = LIBRARY_CHANNEL_CATALOG.filter(name => saved.includes(name));
            if (valid.length) return valid;
        }
    } catch (error) { /* use defaults */ }
    return DEFAULT_LIBRARY_CHANNELS.slice();
}

function saveSelectedLibraryChannels(names) {
    localStorage.setItem(LIBRARY_CHANNELS_KEY, JSON.stringify(names));
    const active = window.libraryActiveType || sessionStorage.getItem('libraryActiveType');
    if (active && !names.includes(active)) window.libraryChannelNeedsReset = true;
}

function fetchLibraryExtraChannel(name, filters, isLoadingMore, requestId) {
    const channel = LIBRARY_EXTRA_CHANNELS[name];
    const start = Number(filters.start) || 0;
    const oldSort = filters.sort || 'recommend';
    const sort = { recommend: 'T', time: 'R', rank: 'S' }[oldSort] || 'T';
    const year = filters.selectedYear || '';
    const rating = filters.selectedRating || '';
    const range = libraryRatingRange(rating);
    const pick = (value, allowed) => splitLibraryValues(value).filter(item => allowed.includes(item)).join(',');

    const run = fetchers => {
        if (fetchers.length > 1) return fetchLibraryMultiPage(filters, fetchers, isLoadingMore, requestId);
        delete filters.multiState;
        return fetchers[0](start);
    };

    if (channel.kind === 'comic') {
        const years = splitLibraryValues(year).slice(0, LIBRARY_MULTI_LIMIT);
        return run((years.length ? years : ['']).map(item => offset => fetchComicDramas(offset, { year: item })));
    }
    if (channel.kind === 'kids') {
        delete filters.multiState;
        return fetchHomeChannelPage('kids', start);
    }
    if (channel.kind === 'documentary') {
        delete filters.multiState;
        return fetchMixedChannelPage(
            (offset, count) => fetchOldApiSubjects('tv', '纪录片', oldSort, count, offset),
            (offset, count) => fetchOldApiSubjects('movie', '纪录片', oldSort, count, offset),
            start
        );
    }

    const isTv = channel.kind === 'tv';
    const genre = isTv ? pick(filters.selectedTheme, LIBRARY_GENRES) : channel.genre;
    const rawRegion = filters.selectedRegion;
    const region = isTv ? channel.country : pick(splitLibraryValues(rawRegion).map(item => LIBRARY_REGION_ALIASES[item] || item).join(','), LIBRARY_REGIONS);
    if (isTv && !genre && !year && !rating) {
        delete filters.multiState;
        return fetchOldApiSubjects('tv', name, oldSort, 20, start);
    }
    const fetchers = expandLibraryCombos(region, genre, year).map(combo => offset => fetchNewDoubanSearch({
        tags: [isTv ? '电视剧' : '', combo.year].filter(Boolean).join(','),
        genres: combo.genre,
        countries: combo.region,
        sort,
        range,
        start: String(offset)
    }));
    fetchers.sortByRating = sort === 'S';
    return run(fetchers);
}

function setLibraryStatus(kind) {
    const status = document.getElementById('library-status');
    if (!status) return;
    const html = {
        loading: '<span class="list-status-spinner"></span>正在加载更多...',
        end: '没有更多内容了',
        error: '加载失败 <button type="button" data-library-retry="more">重试</button>'
    }[kind] || '';
    status.innerHTML = html;
    status.hidden = !html;
}

function showLibraryFailure(resultsDiv, isLoadingMore) {
    window.noMoreSearchPageFilterItems = true;
    if (isLoadingMore) {
        setLibraryStatus('error');
        return;
    }
    setLibraryStatus('');
    resultsDiv.innerHTML = '<div class="col-span-full list-status list-status-empty">加载失败，请检查网络后重试<button type="button" data-library-retry="all">重试</button></div>';
}

document.addEventListener('click', function (event) {
    const retry = event.target.closest && event.target.closest('[data-library-retry]');
    if (!retry) return;
    window.noMoreSearchPageFilterItems = false;
    applyOldApiFilters(retry.dataset.libraryRetry === 'more');
});

async function applyOldApiFilters(isLoadingMore = false) {
    const resultsDiv = document.getElementById('douban-filter-items-grid');
    const countEl = document.getElementById('doubanFilterResultsCount');
    if (!resultsDiv || !countEl) {
        window.isLoadingSearchPageFilters = false;
        return;
    }

    const filters = window.currentOldApiFilters;
    if (!isLoadingMore) {
        filters.start = 0;
        window.noMoreSearchPageFilterItems = false;
        resultsDiv.innerHTML = '<p class="col-span-full text-center text-gray-400 py-8">正在加载筛选结果...</p>';
        countEl.textContent = '0';
        setLibraryStatus('');
    } else if (window.isLoadingSearchPageFilters || window.noMoreSearchPageFilterItems) {
        return;
    } else {
        setLibraryStatus('loading');
    }

    const requestId = ++libraryRequestId;
    window.isLoadingSearchPageFilters = true;

    let finalApiTag = filters.apiTag;
    if (filters.selectedTheme && filters.selectedTheme !== '全部' && filters.selectedTheme !== '热门') {
        finalApiTag = filters.selectedTheme;
    } else if (filters.selectedRegion) {
        finalApiTag = filters.selectedRegion;
    } else if (filters.selectedTheme && filters.selectedTheme !== '全部') {
        finalApiTag = filters.selectedTheme;
    }

    const { sort, start } = filters;
    const itemsPerPage = 20;
    const libraryType = window.libraryActiveType || sessionStorage.getItem('libraryActiveType') || '';
    const combined = buildLibraryCombinedQuery(filters, libraryType);
    const mixAll = libraryType === '全部' && !combined;
    const extraChannel = LIBRARY_EXTRA_CHANNELS[libraryType];
    const multiFetchers = extraChannel ? null : buildLibraryMultiFetchers(filters, libraryType);
    if (!multiFetchers && !extraChannel) delete filters.multiState;

    try {
        let dataPromise;
        if (extraChannel) {
            dataPromise = fetchLibraryExtraChannel(libraryType, filters, isLoadingMore, requestId);
        } else if (multiFetchers) {
            dataPromise = fetchLibraryMultiPage(filters, multiFetchers, isLoadingMore, requestId);
        } else if (libraryType === '短剧') {
            dataPromise = fetchShortDramas(start, { year: filters.selectedYear });
        } else if (combined) {
            dataPromise = fetchNewDoubanSearch({ ...combined, start: String(start) });
        } else if (mixAll) {
            if (!isLoadingMore || !filters.mixOffsets) filters.mixOffsets = { movie: 0, tv: 0 };
            const offsets = filters.mixOffsets;
            const half = itemsPerPage / 2;
            dataPromise = Promise.all([
                offsets.movie < 0 ? { subjects: [] } : fetchLibraryMovieSubjects(finalApiTag, sort, half, offsets.movie),
                offsets.tv < 0 ? { subjects: [] } : fetchLibraryTvSubjects(finalApiTag, sort, half, offsets.tv)
            ]).then(function(results) {
                const movies = (results[0] && results[0].subjects) || [];
                const shows = (results[1] && results[1].subjects) || [];
                const error = (results[0] && results[0].error) || (results[1] && results[1].error);
                if (error && !movies.length && !shows.length) return { subjects: [], error };
                if (!(results[0] && results[0].error)) offsets.movie = movies.length < half ? -1 : offsets.movie + movies.length;
                if (!(results[1] && results[1].error)) offsets.tv = shows.length < half ? -1 : offsets.tv + shows.length;
                return { subjects: mixLibrarySubjects(movies, shows), hasMore: offsets.movie >= 0 || offsets.tv >= 0 };
            });
        } else if (filters.apiType === 'tv') {
            dataPromise = fetchLibraryTvSubjects(finalApiTag, sort, itemsPerPage, start);
        } else {
            dataPromise = fetchLibraryMovieSubjects(finalApiTag, sort, itemsPerPage, start);
        }

        const data = await dataPromise;
        if (requestId !== libraryRequestId) return;
        const subjects = (data && data.subjects) || [];

        if (!subjects.length && data && data.error) {
            showLibraryFailure(resultsDiv, isLoadingMore);
            return;
        }
        if (!isLoadingMore) resultsDiv.innerHTML = '';

        if (subjects.length) {
            renderDoubanSearchResultsGrid(data, resultsDiv);
            filters.start = data.nextStart !== undefined ? data.nextStart : filters.start + subjects.length;
            countEl.textContent = isLoadingMore ? (parseInt(countEl.textContent || '0') + subjects.length) : subjects.length;
            window.noMoreSearchPageFilterItems = data.hasMore !== undefined ? !data.hasMore : subjects.length < itemsPerPage;
            setLibraryStatus(window.noMoreSearchPageFilterItems ? 'end' : '');
        } else {
            if (!isLoadingMore) {
                resultsDiv.innerHTML = '<p class="col-span-full text-center text-gray-500 py-8">没有找到符合条件的内容。</p>';
                countEl.textContent = '0';
            }
            window.noMoreSearchPageFilterItems = true;
            setLibraryStatus(isLoadingMore ? 'end' : '');
        }
    } catch (error) {
        if (requestId !== libraryRequestId) return;
        console.warn('片库加载失败:', error);
        showLibraryFailure(resultsDiv, isLoadingMore);
    } finally {
        if (requestId === libraryRequestId) {
            window.isLoadingSearchPageFilters = false;
            if (typeof saveFilterPageState === 'function') saveFilterPageState();
        }
    }
}

function handleSearchPageScroll() {
    if (window.isLoadingSearchPageFilters || window.noMoreSearchPageFilterItems) return;
    const filterPage = document.getElementById('page-filter');
    if (!filterPage || filterPage.classList.contains('hidden')) return;
    if (!document.querySelector('#douban-filter-items-grid .cinema-poster-card')) return;
    applyOldApiFilters(true);
}
