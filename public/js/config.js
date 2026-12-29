// 全局常量配置
const SEARCH_HISTORY_KEY = 'videoSearchHistory';
const MAX_HISTORY_ITEMS = 5;

// 网站信息配置
const SITE_CONFIG = {
    name: '宇宙',
    url: 'https://github.com/liuluanxin/spaceTV',
    description: '免费在线视频搜索与观看平台',
    logo: './image/app-icon.png',
    version: '1.3.5'
};

// API站点配置（unavailable 表示当前不可用，仅保留给旧记录引用）
const API_SITES = {
    dyttzy: {
        api: 'https://caiji.dyttzyapi.com',
        name: '电影天堂资源',
        detail: 'https://caiji.dyttzyapi.com',
    },
    ruyi: {
        api: 'https://cj.rycjapi.com',
        name: '如意资源',
    },
    bfzy: {
        api: 'https://bfzyapi.com',
        name: '暴风资源',
    },
    tyyszy: {
        unavailable: true,
        api: 'https://tyyszy.com',
        name: '天涯资源',
    },
    xiaomaomi: {
        unavailable: true,
        api: 'https://zy.xiaomaomi.cc',
        name: '小猫咪资源',
    },
    ffzy: {
        api: 'https://cj.ffzyapi.com',
        name: '非凡影视',
        detail: 'https://cj.ffzyapi.com',
    },
    heimuer: {
        unavailable: true,
        api: 'https://json.heimuer.xyz',
        name: '黑木耳',
        detail: 'https://heimuer.tv',
    },
    zy360: {
        api: 'https://360zy.com',
        name: '360资源',
    },
    wolong: {
        unavailable: true,
        api: 'https://wolongzyw.com',
        name: '卧龙资源',
    },
    hwba: {
        unavailable: true,
        api: 'https://cjhwba.com',
        name: '华为吧资源',
    },
    jisu: {
        api: 'https://jszyapi.com',
        name: '极速资源',
        detail: 'https://jszyapi.com'
    },
    dbzy: {
        unavailable: true,
        api: 'https://dbzy.com',
        name: '豆瓣资源',
    },
    mozhua: {
        unavailable: true,
        api: 'https://mozhuazy.com',
        name: '魔爪资源',
    },
    mdzy: {
        api: 'https://www.mdzyapi.com',
        name: '魔都资源',
    },
    zuid: {
        api: 'https://api.zuidapi.com',
        name: '最大资源'
    },
    yinghua: {
        api: 'https://yhzy.cc',
        name: '樱花资源'
    },
    baidu: {
        api: 'https://api.apibdzy.com',
        name: '百度云资源'
    },
    wujin: {
        api: 'https://api.wujinapi.com',
        name: '无尽资源'
    },
    wwzy: {
        unavailable: true,
        api: 'https://wwzy.tv',
        name: '旺旺短剧'
    },
    ikun: {
        api: 'https://ikunzyapi.com',
        name: 'iKun资源'
    },
};

// 默认启用的片源
const DEFAULT_SELECTED_APIS = ['bfzy', 'ruyi', 'dyttzy', 'ffzy', 'ikun'];

function isUnavailableApi(sourceCode) {
    const code = String(sourceCode || '');
    if (code.startsWith('custom_')) {
        const index = parseInt(code.slice(7), 10);
        if (isNaN(index)) return true;
        try {
            const list = typeof customAPIs !== 'undefined' ? customAPIs : JSON.parse(localStorage.getItem('customAPIs') || '[]');
            return !list[index];
        } catch (error) {
            return true;
        }
    }
    return !!(API_SITES[code] && API_SITES[code].unavailable);
}

// 添加聚合搜索的配置选项
const AGGREGATED_SEARCH_CONFIG = {
    timeout: 8000             // 单个源超时时间（毫秒）
};

// 抽象API请求配置
const API_CONFIG = {
    search: {
        // 修改搜索接口支持分页参数
        path: '/api.php/provide/vod/?ac=videolist&wd=',
        pagePath: '/api.php/provide/vod/?ac=videolist&wd={query}&pg={page}',
        maxPages: 2, // 最大获取页数
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept': 'application/json'
        }
    },
    detail: {
        // 修改详情接口也使用videolist接口，但是通过ID查询，减少请求次数
        path: '/api.php/provide/vod/?ac=videolist&ids=',
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept': 'application/json'
        }
    }
};

const PLAYER_CONFIG = {
    timeout: 15000,  // 播放器加载超时时间
    adFilteringStorage: 'adFilteringEnabled' // 存储广告过滤设置的键名
};

const SECURITY_CONFIG = {
    maxQueryLength: 100         // 最大搜索长度
};

// 豆瓣排行榜 API 类型 ID 映射
const DOUBAN_CHART_GENRE_IDS = {
    "剧情": 11,
    "喜剧": 24,
    "动作": 5,
    "爱情": 13,
    "科幻": 17,
    "动画": 25,
    "悬疑": 10,
    "惊悚": 19,
    "恐怖": 20,
    "纪录片": 1,
    "短片": 23,
    "情色": 6,
    "同性": 26,
    "音乐": 14,
    "歌舞": 7,
    "家庭": 28,
    "儿童": 8,
    "传记": 2,
    "历史": 4,
    "战争": 22,
    "犯罪": 3,
    "西部": 27,
    "奇幻": 16,
    "冒险": 15,
    "灾难": 12,
    "武侠": 29,
    "古装": 30,
    "运动": 18,
    "黑色电影": 31
    // IDs 9 和 21 似乎不存在
};
