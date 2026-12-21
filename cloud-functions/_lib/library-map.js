/**
 * 机佬片库规范分类表（普适设计，不绑定具体站点）。
 *
 * 采集站随时增删、各站分类 ID 又互不统一（实测：ffzy 动作片 t=6，hhzy t=9，mdzy t=10），
 * 所以这里只定义「规范分类 + 名称别名」，服务端运行时用各站 ac=list 的 class 表
 * 按名称匹配出该站的 t，匹配不到就跳过该站——新站零配置接入，死站自动出局。
 * 实测另一结论：父分类（t=1 电影片）列表恒为空，内容只挂在子分类上，浏览单元即子分类。
 */

/** 分组 → 子分类 id 列表，供筛选栏渲染；latest 为全量最新（不带 t）。 */
export const LIB_GROUPS = [
  { id: 'latest', label: '最新', types: [] },
  { id: 'movie', label: '电影', types: ['movie-action', 'movie-comedy', 'movie-romance', 'movie-scifi', 'movie-horror', 'movie-drama', 'movie-suspense', 'movie-crime', 'movie-war', 'movie-costume', 'movie-history', 'movie-disaster', 'movie-fantasy', 'movie-doc', 'movie-ethic'] },
  { id: 'series', label: '剧集', types: ['series-cn', 'series-hk', 'series-kr', 'series-jp', 'series-us', 'series-tw', 'series-thai', 'series-overseas'] },
  { id: 'show', label: '综艺', types: ['show-cn', 'show-jpkr', 'show-hk', 'show-us'] },
  { id: 'anime', label: '动漫', types: ['anime-cn', 'anime-jpkr', 'anime-us', 'anime-hk'] },
  { id: 'short', label: '短剧', types: ['short-drama'] }
]

/**
 * 规范分类：aliases 按序尝试，命中某站 class 表中名称包含任一别名的第一个分类。
 * 别名覆盖常见命名差异（动作/动作片、国产剧/内地剧/大陆剧、日本动漫/日韩动漫…）。
 */
export const LIB_TYPES = {
  'movie-action': { label: '动作', aliases: ['动作'] },
  'movie-comedy': { label: '喜剧', aliases: ['喜剧'] },
  'movie-romance': { label: '爱情', aliases: ['爱情', '言情'] },
  'movie-scifi': { label: '科幻', aliases: ['科幻'] },
  'movie-horror': { label: '恐怖', aliases: ['恐怖', '惊悚'] },
  'movie-drama': { label: '剧情', aliases: ['剧情'] },
  'movie-suspense': { label: '悬疑', aliases: ['悬疑'] },
  'movie-crime': { label: '犯罪', aliases: ['犯罪'] },
  'movie-war': { label: '战争', aliases: ['战争'] },
  'movie-costume': { label: '古装', aliases: ['古装'] },
  'movie-history': { label: '历史', aliases: ['历史'] },
  'movie-disaster': { label: '灾难', aliases: ['灾难'] },
  'movie-fantasy': { label: '奇幻', aliases: ['奇幻', '魔幻'] },
  'movie-doc': { label: '纪录', aliases: ['纪录'] },
  'movie-ethic': { label: '伦理', aliases: ['伦理', '三级'] },
  'series-cn': { label: '国产剧', aliases: ['国产剧', '内地剧', '大陆剧'] },
  'series-hk': { label: '港剧', aliases: ['港剧', '香港剧', '港澳剧'] },
  'series-kr': { label: '韩剧', aliases: ['韩剧', '韩国剧', '韩国'] },
  'series-jp': { label: '日剧', aliases: ['日剧', '日本剧'] },
  'series-us': { label: '欧美剧', aliases: ['欧美剧', '美剧', '美国剧'] },
  'series-tw': { label: '台剧', aliases: ['台剧', '台湾剧'] },
  'series-thai': { label: '泰剧', aliases: ['泰剧', '泰国剧', '马泰剧'] },
  'series-overseas': { label: '海外剧', aliases: ['海外剧', '其他剧'] },
  'show-cn': { label: '大陆综艺', aliases: ['大陆综艺', '国产综艺', '综艺'] },
  'show-jpkr': { label: '日韩综艺', aliases: ['日韩综艺', '日本综艺', '韩国综艺'] },
  'show-hk': { label: '港台综艺', aliases: ['港台综艺', '香港综艺', '台湾综艺'] },
  'show-us': { label: '欧美综艺', aliases: ['欧美综艺', '海外综艺'] },
  'anime-cn': { label: '国产动漫', aliases: ['国产动漫', '中国动漫', '国漫'] },
  'anime-jpkr': { label: '日韩动漫', aliases: ['日韩动漫', '日本动漫', '日漫'] },
  'anime-us': { label: '欧美动漫', aliases: ['欧美动漫', '美国动漫', '海外动漫'] },
  'anime-hk': { label: '港台动漫', aliases: ['港台动漫', '香港动漫'] },
  'short-drama': { label: '短剧', aliases: ['短剧', '爽文短剧', '女频恋爱'] }
}
