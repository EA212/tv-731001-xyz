/**
 * 机佬演员文案与格式化（纯函数，无副作用）。
 * 枚举释义来自 manifest.json：gender / popTiers / countries / known_for_department。
 */

/** 职业部门（TMDb known_for_department）→ 中文标签。 */
const DEPT_LABELS: Record<string, string> = {
  Acting: '演员',
  Directing: '导演',
  Writing: '编剧',
  Production: '制片',
  Sound: '声音',
  Camera: '摄影',
  Crew: '剧组',
  Editing: '剪辑',
  Art: '美术',
  'Costume & Make-Up': '造型',
  'Visual Effects': '视效',
  Creator: '主创',
  Lighting: '灯光',
  '-': '影人'
}

export function deptLabel(dept: string): string {
  return DEPT_LABELS[dept] ?? (dept || '影人')
}

/** 职业分组（筛选栏四选一）：演员 / 导演 / 编剧 / 其余幕后。 */
export type DeptGroup = '' | 'acting' | 'directing' | 'writing' | 'crew'

export function deptGroupOf(dept: string): Exclude<DeptGroup, ''> {
  if (dept === 'Acting') return 'acting'
  if (dept === 'Directing') return 'directing'
  if (dept === 'Writing') return 'writing'
  return 'crew'
}

const GENDER_LABELS: Record<string, string> = {
  male: '男',
  female: '女',
  non_binary: '非二元',
  not_specified: '未标注'
}

export function genderLabel(gender: string): string {
  return GENDER_LABELS[gender] ?? '未标注'
}

/** 国家英文名 → 中文（数据包 184 个地区全覆盖；未收录原样返回）。 */
const COUNTRY_ZH: Record<string, string> = {
  'Afghanistan': '阿富汗', 'Albania': '阿尔巴尼亚', 'Algeria': '阿尔及利亚',
  'American Samoa': '美属萨摩亚', 'Andorra': '安道尔', 'Angola': '安哥拉',
  'Argentina': '阿根廷', 'Armenia': '亚美尼亚', 'Aruba': '阿鲁巴',
  'Australia': '澳大利亚', 'Austria': '奥地利', 'Azerbaijan': '阿塞拜疆',
  'Bahamas': '巴哈马', 'Bahrain': '巴林', 'Bangladesh': '孟加拉国',
  'Barbados': '巴巴多斯', 'Belarus': '白俄罗斯', 'Belgium': '比利时',
  'Benin': '贝宁', 'Bermuda': '百慕大', 'Bhutan': '不丹',
  'Bolivia': '玻利维亚', 'Bosnia and Herzegovina': '波黑', 'Botswana': '博茨瓦纳',
  'Brazil': '巴西', 'Brunei': '文莱', 'Bulgaria': '保加利亚',
  'Burkina Faso': '布基纳法索', 'Cambodia': '柬埔寨', 'Cameroon': '喀麦隆',
  'Canada': '加拿大', 'Cayman Islands': '开曼群岛', 'Chad': '乍得',
  'Chile': '智利', 'China': '中国', 'Colombia': '哥伦比亚',
  'Congo': '刚果（布）', 'Costa Rica': '哥斯达黎加', 'Croatia': '克罗地亚',
  'Cuba': '古巴', 'Cyprus': '塞浦路斯', 'Czechia': '捷克',
  'DR Congo': '刚果（金）', 'Denmark': '丹麦', 'Dominica': '多米尼克',
  'Dominican Republic': '多米尼加', 'Ecuador': '厄瓜多尔', 'Egypt': '埃及',
  'El Salvador': '萨尔瓦多', 'Eritrea': '厄立特里亚', 'Estonia': '爱沙尼亚',
  'Ethiopia': '埃塞俄比亚', 'Faroe Islands': '法罗群岛', 'Fiji': '斐济',
  'Finland': '芬兰', 'France': '法国', 'French Polynesia': '法属波利尼西亚',
  'Gabon': '加蓬', 'Gambia': '冈比亚', 'Georgia': '格鲁吉亚',
  'Germany': '德国', 'Ghana': '加纳', 'Gibraltar': '直布罗陀',
  'Greece': '希腊', 'Greenland': '格陵兰', 'Grenada': '格林纳达',
  'Guadeloupe': '瓜德罗普', 'Guam': '关岛', 'Guatemala': '危地马拉',
  'Guinea': '几内亚', 'Guinea-Bissau': '几内亚比绍', 'Guyana': '圭亚那',
  'Haiti': '海地', 'Honduras': '洪都拉斯', 'Hong Kong': '中国香港',
  'Hungary': '匈牙利', 'Iceland': '冰岛', 'India': '印度',
  'Indonesia': '印度尼西亚', 'Iran': '伊朗', 'Iraq': '伊拉克',
  'Ireland': '爱尔兰', 'Israel': '以色列', 'Italy': '意大利',
  'Ivory Coast': '科特迪瓦', 'Jamaica': '牙买加', 'Japan': '日本',
  'Jordan': '约旦', 'Kazakhstan': '哈萨克斯坦', 'Kenya': '肯尼亚',
  'Kosovo': '科索沃', 'Kuwait': '科威特', 'Laos': '老挝',
  'Latvia': '拉脱维亚', 'Lebanon': '黎巴嫩', 'Liberia': '利比里亚',
  'Libya': '利比亚', 'Lithuania': '立陶宛', 'Luxembourg': '卢森堡',
  'Macau': '中国澳门', 'Madagascar': '马达加斯加', 'Malawi': '马拉维',
  'Malaysia': '马来西亚', 'Mali': '马里', 'Malta': '马耳他',
  'Marshall Islands': '马绍尔群岛', 'Martinique': '马提尼克', 'Mauritania': '毛里塔尼亚',
  'Mauritius': '毛里求斯', 'Mexico': '墨西哥', 'Moldova': '摩尔多瓦',
  'Monaco': '摩纳哥', 'Mongolia': '蒙古', 'Montenegro': '黑山',
  'Morocco': '摩洛哥', 'Mozambique': '莫桑比克', 'Myanmar': '缅甸',
  'Namibia': '纳米比亚', 'Nepal': '尼泊尔', 'Netherlands': '荷兰',
  'New Guinea': '新几内亚', 'New Zealand': '新西兰', 'Nicaragua': '尼加拉瓜',
  'Nigeria': '尼日利亚', 'North Korea': '朝鲜', 'North Macedonia': '北马其顿',
  'Norway': '挪威', 'Oman': '阿曼', 'Pakistan': '巴基斯坦',
  'Palestine': '巴勒斯坦', 'Panama': '巴拿马', 'Papua New Guinea': '巴布亚新几内亚',
  'Paraguay': '巴拉圭', 'Peru': '秘鲁', 'Philippines': '菲律宾',
  'Poland': '波兰', 'Portugal': '葡萄牙', 'Puerto Rico': '波多黎各',
  'Romania': '罗马尼亚', 'Russia': '俄罗斯', 'Rwanda': '卢旺达',
  'Réunion': '留尼汪', 'Samoa': '萨摩亚', 'Saudi Arabia': '沙特阿拉伯',
  'Senegal': '塞内加尔', 'Serbia': '塞尔维亚', 'Seychelles': '塞舌尔',
  'Sierra Leone': '塞拉利昂', 'Singapore': '新加坡', 'Slovakia': '斯洛伐克',
  'Slovenia': '斯洛文尼亚', 'Somalia': '索马里', 'South Africa': '南非',
  'South Korea': '韩国', 'Spain': '西班牙', 'Sri Lanka': '斯里兰卡',
  'Sudan': '苏丹', 'Suriname': '苏里南', 'Sweden': '瑞典',
  'Switzerland': '瑞士', 'Syria': '叙利亚', 'Taiwan': '中国台湾',
  'Tajikistan': '塔吉克斯坦', 'Tanzania': '坦桑尼亚', 'Thailand': '泰国',
  'Togo': '多哥', 'Tonga': '汤加', 'Trinidad and Tobago': '特立尼达和多巴哥',
  'Tunisia': '突尼斯', 'Turkey': '土耳其', 'Turkmenistan': '土库曼斯坦',
  'UK': '英国', 'US Virgin Islands': '美属维尔京群岛', 'USA': '美国',
  'Uganda': '乌干达', 'Ukraine': '乌克兰', 'United Arab Emirates': '阿联酋',
  'Uruguay': '乌拉圭', 'Uzbekistan': '乌兹别克斯坦', 'Venezuela': '委内瑞拉',
  'Vietnam': '越南', 'Yemen': '也门', 'Zambia': '赞比亚', 'Zimbabwe': '津巴布韦'
}

export function countryLabel(country: string): string {
  return COUNTRY_ZH[country] ?? (country || '')
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/** 卡片副信息：职业 · 生卒 / 生年 / 逝世年 / 生日未收录。 */
export function cardMeta(dept: string, bdYear: number, ddYear: number): string {
  const role = deptLabel(dept)
  if (bdYear && ddYear) return `${role} · ${bdYear}–${ddYear}`
  if (bdYear) return `${role} · ${bdYear} 年生`
  if (ddYear) return `${role} · ${ddYear} 年逝世`
  return `${role} · 生日未收录`
}

/** 档案里的生卒行：完整日期 + 年龄。today 由调用方传入，便于测试。 */
export function lifeLine(
  bd: { y: number; m: number; d: number },
  dd: { y: number; m: number; d: number },
  today: Date
): string {
  const hasBd = bd.y > 0
  const hasDd = dd.y > 0
  if (hasBd && hasDd) {
    let age = dd.y - bd.y
    if (dd.m < bd.m || (dd.m === bd.m && dd.d < bd.d)) age--
    return `${bd.y} 年 ${bd.m} 月 ${bd.d} 日 – ${dd.y} 年 ${dd.m} 月 ${dd.d} 日 · 享年 ${age} 岁`
  }
  if (hasBd) {
    let age = today.getFullYear() - bd.y
    const tm = today.getMonth() + 1
    const td = today.getDate()
    if (tm < bd.m || (tm === bd.m && td < bd.d)) age--
    return `${bd.y} 年 ${bd.m} 月 ${bd.d} 日生 · ${age} 岁`
  }
  if (hasDd) return `${dd.y} 年 ${dd.m} 月 ${dd.d} 日逝世`
  return '生卒日期未收录'
}

/** 今日寿星卡上的小字：今天多少岁 / 诞辰多少周年。 */
export function todayBadge(
  bd: { y: number; m: number; d: number },
  dd: { y: number; m: number; d: number },
  today: Date
): string {
  if (dd.y > 0) return `诞辰 ${today.getFullYear() - bd.y} 周年`
  const age = today.getFullYear() - bd.y
  return `今天 ${pad2(age)} 岁`
}

/** 热度档位 → 5 格条的亮格数（0..5）。 */
export function heatBars(tier: number): number {
  return [0, 1, 1, 2, 2, 3, 4, 5, 5][tier] ?? 0
}

/** 只有「很高 / 超高 / 顶级」三档才配文字，其余只画格子，不造伪精确分数。 */
export function heatLabel(popLabels: string[], tier: number): string {
  return tier >= 6 ? popLabels[tier] ?? '' : ''
}

/** 姓名归一化（搜索索引与查询共用）：NFKD 去组合符 → 小写 → 非字母数字转空格 → 压缩空白。 */
const MARKS = /\p{M}+/gu
const NON_ALNUM = /[^\p{L}\p{N}]+/gu
export function normTerm(value: string): string {
  return value.normalize('NFKD').replace(MARKS, '').toLowerCase().replace(NON_ALNUM, ' ').trim()
}
