const DOUBAN_API_CACHE_DURATION_MS = 10 * 60 * 1000; // 10 minutes cache
const DOUBAN_API_MAX_RETRIES = 2;
const INITIAL_RETRY_DELAY_MS = 1000;
const MAX_SINGLE_RETRY_DELAY_MS = 4000;

// Correct API base URL for the new search subjects endpoint.
const DOUBAN_NEW_SEARCH_API_BASE = 'https://movie.douban.com/j/new_search_subjects';

const USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/121.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36'
];

function getRandomUserAgent() {
    return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

// Fetches data using the new Douban search API structure.
// params can be an object like { sort, range, tags, start, genres, countries }
// OR it can be an object { urlToFetch: 'full_url_to_new_api_endpoint' } if URL is pre-constructed.
async function fetchNewDoubanSearch(params = {}) {
    let urlToFetch;
    if (params.urlToFetch) {
        urlToFetch = params.urlToFetch;
    } else {
        const queryParams = new URLSearchParams();
        if (params.sort) queryParams.append('sort', params.sort);
        if (params.range) queryParams.append('range', params.range);
        if (params.tags) queryParams.append('tags', params.tags);
        if (params.start) queryParams.append('start', params.start);
        if (params.genres) queryParams.append('genres', params.genres);
        if (params.countries) queryParams.append('countries', params.countries);
        // Ensure page_limit and page_start are not accidentally passed if old param names are used
        // The new API uses 'range' and 'start'.
        urlToFetch = `${DOUBAN_NEW_SEARCH_API_BASE}?${queryParams.toString()}`;
    }
    
    return fetchDoubanData(urlToFetch); // Use the common fetchDoubanData for the actual request
}

const doubanInflightRequests = new Map();
const DOUBAN_REXXAR_API_BASE = 'https://m.douban.com/rexxar/api/v2/';
const DOUBAN_COLLECTION_API_BASE = 'https://m.douban.com/rexxar/api/v2/subject_collection/';

function hasDoubanContent(data) {
    if (Array.isArray(data)) return data.length > 0;
    if (!data) return false;
    return (Array.isArray(data.subjects) && data.subjects.length > 0) || (Array.isArray(data.tags) && data.tags.length > 0);
}

function pruneDoubanApiCache() {
    const keys = [];
    for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith('douban_api_cache_')) keys.push(key);
    }
    keys.forEach(key => sessionStorage.removeItem(key));
}

// Common function to fetch data from Douban, used by both old and new API calls.
function fetchDoubanData(url) {
    const cacheKey = `douban_api_cache_${url}`;
    try {
        const cachedItemRaw = sessionStorage.getItem(cacheKey);
        if (cachedItemRaw) {
            const cachedItem = JSON.parse(cachedItemRaw);
            if (cachedItem && cachedItem.timestamp && hasDoubanContent(cachedItem.data) &&
                (Date.now() - cachedItem.timestamp) < DOUBAN_API_CACHE_DURATION_MS) {
                return Promise.resolve(cachedItem.data);
            }
            sessionStorage.removeItem(cacheKey);
        }
    } catch (e) {
        console.warn(`[Douban API Cache] Error reading from cache for ${url}:`, e);
        sessionStorage.removeItem(cacheKey);
    }

    if (doubanInflightRequests.has(url)) return doubanInflightRequests.get(url);
    const request = requestDoubanData(url, cacheKey).finally(() => doubanInflightRequests.delete(url));
    doubanInflightRequests.set(url, request);
    return request;
}

async function requestDoubanData(url, cacheKey) {
    const empty = error => {
        const result = url.includes('search_tags') ? { tags: [] } : { subjects: [] };
        if (error) result.error = error;
        return result;
    };
    const wait = attempt => new Promise(resolve => setTimeout(resolve, Math.min(INITIAL_RETRY_DELAY_MS * Math.pow(2, attempt), MAX_SINGLE_RETRY_DELAY_MS)));
    let lastError = null;

    for (let attempt = 0; attempt <= DOUBAN_API_MAX_RETRIES; attempt++) {
        if (attempt > 0) await wait(attempt - 1);
        if (typeof tauriConstants === 'undefined' || !tauriConstants.invoke) {
            lastError = { msg: 'Tauri API not available' };
            break;
        }
        try {
            const response = await tauriConstants.invoke('make_http_request', {
                options: {
                    url: url, method: "GET",
                    headers: {
                        'User-Agent': getRandomUserAgent(),
                        'Referer': 'https://movie.douban.com/',
                        'Accept': 'application/json, text/plain, */*',
                        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                        'X-Requested-With': 'XMLHttpRequest'
                    },
                    timeout_secs: 12
                }
            });
            if (!(response.status >= 200 && response.status < 300)) {
                lastError = { msg: `HTTP ${response.status}` };
                if (response.status === 404) break;
                continue;
            }
            let jsonData;
            try {
                jsonData = JSON.parse(response.body);
            } catch (parseError) {
                return empty({ msg: 'Invalid JSON' });
            }
            if (url.startsWith(DOUBAN_NEW_SEARCH_API_BASE) && Array.isArray(jsonData.data) && typeof jsonData.subjects === 'undefined') {
                jsonData = { subjects: jsonData.data };
            } else if ((url.startsWith(DOUBAN_COLLECTION_API_BASE) && Array.isArray(jsonData.subject_collection_items)) ||
                (url.startsWith(DOUBAN_REXXAR_API_BASE) && Array.isArray(jsonData.items))) {
                const items = jsonData.subject_collection_items || jsonData.items;
                jsonData = {
                    subjects: items.filter(item => item && item.title && item.id).map(item => ({
                        id: item.id,
                        title: item.title,
                        rate: item.rating && item.rating.value ? String(item.rating.value) : '',
                        cover: (item.pic && (item.pic.large || item.pic.normal)) || ''
                    }))
                };
            }
            if (jsonData.msg && String(jsonData.msg).includes("检测到有异常请求")) {
                lastError = jsonData;
                continue;
            }
            const recognized = Array.isArray(jsonData) || typeof jsonData.subjects !== 'undefined' || typeof jsonData.tags !== 'undefined';
            if (!recognized) return empty({ msg: 'Unexpected response' });
            if (hasDoubanContent(jsonData)) {
                const payload = JSON.stringify({ timestamp: Date.now(), data: jsonData });
                try {
                    sessionStorage.setItem(cacheKey, payload);
                } catch (e) {
                    pruneDoubanApiCache();
                    try { sessionStorage.setItem(cacheKey, payload); } catch (_) { /* ignore */ }
                }
            }
            return jsonData;
        } catch (error) {
            lastError = { msg: String((error && (error.error || error.message)) || error) };
        }
    }
    console.warn(`[Douban API] Request failed for ${url}:`, lastError);
    return empty(lastError || { msg: "All retries failed." });
}

function fetchDoubanCollection(collection, start = 0, count = 20) {
    return fetchDoubanData(`${DOUBAN_COLLECTION_API_BASE}${collection}/items?start=${start}&count=${count}`);
}

function fetchDoubanRecommend(kind, tags, start = 0, count = 20) {
    const params = new URLSearchParams({ refresh: '0', start: String(start), count: String(count), uncollect: 'false', score_range: '0,10', tags });
    return fetchDoubanData(`${DOUBAN_REXXAR_API_BASE}${kind}/recommend?${params.toString()}`);
}
