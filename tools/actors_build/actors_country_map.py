# -*- coding: utf-8 -*-
"""
place_of_birth -> 规范国家/地区名。

背景（全量实测）：主包内有出生地的 87,658 行，"最后一个逗号段"的原始值有 1,779 种，
混着多语种国名（Polska / Danmark / Stati Uniti）、历史国名（USSR [now Estonia]）、
美国州名（California / NY）、城市名（Napoli / Praha / 西安）、以及全角逗号脏数据。

策略（按优先级，命中即返回）：
  1. 括号里的 "now X" 提示     -> "Czechoslovakia [now Czech Republic]" => Czechia
  2. 逗号 / " - " / "-" 的末段  -> "Kassel - Germany" => Germany
  3. 整串扫描（词边界）        -> "New York USA" => USA，"Cairo Egypt" => Egypt
  4. 都没命中 -> None（进"未知"桶，详情页仍显示原始城市串）

只做「确定无误」的映射：拿不准的历史国名统一归到现代主体国（USSR->Russia、
Yugoslavia->Serbia、Czechoslovakia->Czechia），并在 stats.json 里单列，方便复核。
"""
import re
import unicodedata

# ---------------------------------------------------------------- 规范名清单
BASE_COUNTRIES = [
    "Afghanistan",
    "Albania",
    "Algeria",
    "Andorra",
    "Angola",
    "Antigua and Barbuda",
    "Argentina",
    "Armenia",
    "Australia",
    "Austria",
    "Azerbaijan",
    "Bahamas",
    "Bahrain",
    "Bangladesh",
    "Barbados",
    "Belarus",
    "Belgium",
    "Belize",
    "Benin",
    "Bhutan",
    "Bolivia",
    "Bosnia and Herzegovina",
    "Botswana",
    "Brazil",
    "Brunei",
    "Bulgaria",
    "Burkina Faso",
    "Burundi",
    "Cambodia",
    "Cameroon",
    "Canada",
    "Cape Verde",
    "Central African Republic",
    "Chad",
    "Chile",
    "China",
    "Colombia",
    "Comoros",
    "Congo",
    "Costa Rica",
    "Croatia",
    "Cuba",
    "Cyprus",
    "Czechia",
    "Denmark",
    "Djibouti",
    "Dominica",
    "Dominican Republic",
    "East Timor",
    "Ecuador",
    "Egypt",
    "El Salvador",
    "Equatorial Guinea",
    "Eritrea",
    "Estonia",
    "Eswatini",
    "Ethiopia",
    "Fiji",
    "Finland",
    "France",
    "Gabon",
    "Gambia",
    "Georgia",
    "Germany",
    "Ghana",
    "Greece",
    "Grenada",
    "Guatemala",
    "Guinea",
    "Guinea-Bissau",
    "Guyana",
    "Haiti",
    "Honduras",
    "Hungary",
    "Iceland",
    "India",
    "Indonesia",
    "Iran",
    "Iraq",
    "Ireland",
    "Israel",
    "Italy",
    "Ivory Coast",
    "Jamaica",
    "Japan",
    "Jordan",
    "Kazakhstan",
    "Kiribati",
    "Kosovo",
    "Kuwait",
    "Kyrgyzstan",
    "Laos",
    "Latvia",
    "Lebanon",
    "Lesotho",
    "Liberia",
    "Libya",
    "Liechtenstein",
    "Lithuania",
    "Luxembourg",
    "Madagascar",
    "Malawi",
    "Malaysia",
    "Maldives",
    "Mali",
    "Malta",
    "Marshall Islands",
    "Mauritania",
    "Mauritius",
    "Mexico",
    "Micronesia",
    "Moldova",
    "Monaco",
    "Mongolia",
    "Montenegro",
    "Morocco",
    "Mozambique",
    "Myanmar",
    "Namibia",
    "Nauru",
    "Nepal",
    "Netherlands",
    "New Zealand",
    "Nicaragua",
    "Niger",
    "Nigeria",
    "North Korea",
    "North Macedonia",
    "Norway",
    "Oman",
    "Pakistan",
    "Palau",
    "Palestine",
    "Panama",
    "Papua New Guinea",
    "Paraguay",
    "Peru",
    "Philippines",
    "Poland",
    "Portugal",
    "Qatar",
    "Romania",
    "Russia",
    "Rwanda",
    "Samoa",
    "San Marino",
    "Saudi Arabia",
    "Senegal",
    "Serbia",
    "Seychelles",
    "Sierra Leone",
    "Singapore",
    "Slovakia",
    "Slovenia",
    "Solomon Islands",
    "Somalia",
    "South Africa",
    "South Korea",
    "South Sudan",
    "Spain",
    "Sri Lanka",
    "St Kitts and Nevis",
    "St Lucia",
    "St Vincent",
    "Sudan",
    "Suriname",
    "Sweden",
    "Switzerland",
    "Syria",
    "Tajikistan",
    "Tanzania",
    "Thailand",
    "Togo",
    "Tonga",
    "Trinidad and Tobago",
    "Tunisia",
    "Turkey",
    "Turkmenistan",
    "Tuvalu",
    "Uganda",
    "Ukraine",
    "United Arab Emirates",
    "UK",
    "USA",
    "Uruguay",
    "Uzbekistan",
    "Vanuatu",
    "Vatican City",
    "Venezuela",
    "Vietnam",
    "Yemen",
    "Zambia",
    "Zimbabwe",
    "Hong Kong",
    "Macau",
    "Taiwan",
    "Puerto Rico",
    "Guam",
    "US Virgin Islands",
    "American Samoa",
    "Curaçao",
    "Aruba",
    "Bermuda",
    "Greenland",
    "Faroe Islands",
    "Gibraltar",
    "New Guinea",
    "Zanzibar",
    "Réunion",
    "French Polynesia",
    "Guadeloupe",
    "Martinique",
    "Mayotte",
    "Cayman Islands",
    "Turks and Caicos",
    "British Virgin Islands",
]

# ---------------------------------------------------------------- 变体 -> 规范名
_GROUPS = {
    "USA": ["usa", "u.s.", "u.s.a.", "u.s.a", "u.s", "us", "us a", "united states",
            "united states of america", "the united states", "america", "stati uniti",
            "etats unis", "estats units", "estado unidos", "estados unidos", "eeuu",
            "americas", "u s a", "united state"],
    "UK": ["uk", "u.k.", "united kingdom", "great britain", "britain", "england",
           "scotland", "wales", "northern ireland", "regno unito", "royaume uni",
           "reino unido", "verenigd koninkrijk", "vereinigtes konigreich"],
    "Russia": ["russia", "russian federation", "советский союз", "ussr", "cccp",
               "ussr russia", "soviet union", "soviet", "russian empire", "rossiya",
               "россия", "rosja", "sfsr", "sssr", "rusia", "rusland", "rusie"],
    "Czechia": ["czechia", "czech republic", "cesko", "csfr", "bohemia",
                "moravia", "czechoslovakia", "czesko", "bohemia and moravia"],
    "Germany": ["germany", "deutschland", "germania", "allemagne", "alemania",
                "Germania", "niemcy", "tedesco", "almanya", "german empire", "west germany",
                "east germany", "german democratic republic", "brd", "ddr"],
    "France": ["france", "francia", "frankreich", "franciaorszag", "lugdunum", "gallia",
               "francia."],
    "Italy": ["italy", "italia", "italie", "italien", "wlochy", "italia."],
    "Spain": ["spain", "espana", "espagne", "spanien", "spagna", "hispania", "espanya",
              "euskal herria", "cataluna", "espana."],
    "Poland": ["poland", "polska", "pologne", "polen", "polonia", "polska ludowa"],
    "Portugal": ["portugal", "portogallo", "porto"],
    "Netherlands": ["netherlands", "the netherlands", "nederland", "holland", "nl"],
    "Belgium": ["belgium", "belgique", "belgie", "belgien", "belgio", "belga"],
    "Switzerland": ["switzerland", "schweiz", "suisse", "svizzera", "zwitserland",
                    "helvetia"],
    "Austria": ["austria", "osterreich", "autriche", "austria hungary", "ostmark"],
    "Hungary": ["hungary", "hongrie", "ungarn", "magyarorszag", "hungary."],
    "Romania": ["romania", "romania", "roumanie", "rumänien", "romanija"],
    "Greece": ["greece", "grecia", "Ελλάδα", "ellas"],
    "Turkey": ["turkey", "turkiye", "turquie", "anatolia",
               "constantinople", "turkiye."],
    "Japan": ["japan", "giappone", "japon", "nippon", "日本", "ri ben"],
    "China": ["china", "cina", "chine", "chna", "中国", "zhongguo", "mainland china",
              "peoples republic of china"],
    "South Korea": ["south korea", "korea", "korea south", "corea del sur",
                    "corea del sud", "korea republic", "seoul", "韩国", "south korean",
                    "korea."],
    "North Korea": ["north korea", "korea north", "dprk", "juche"],
    "India": ["india", "indo", "inde", "british india", "bharat",
              "india."],
    "Brazil": ["brazil", "brasil", "brazi", "bresil", "brasil."],
    "Mexico": ["mexico", "messico", "méxico", "mexique", "nueva espana"],
    "Canada": ["canada", "kanada", "canadi"],
    "Australia": ["australia", "australie", "australien", "australia."],
    "Argentina": ["argentina", "argentien"],
    "Ukraine": ["ukraine", "ukraina", "ukrayna", "русская", "kiev"],
    "Egypt": ["egypt", "egito", "egipto", "aegyptus", "مصر", "egypt."],
    "Iran": ["iran", "persia", "persepolis"],
    "Iraq": ["iraq", "irak", "mesopotamia"],
    "Israel": ["israel", "israele"],
    "Palestine": ["palestine", "west bank", "gaza"],
    "Lebanon": ["lebanon", "liban", "libano"],
    "Syria": ["syria", "siria", "syrie"],
    "Saudi Arabia": ["saudi arabia", "arabia saudita", "arabia"],
    "Yugoslavia→Serbia": ["yugoslavia", "sfr yugoslavia", "serbia yugoslavia"],
    "Serbia": ["serbia", "srbija", "serbien", "servia"],
    "Croatia": ["croatia", "hrvatska", "kroatien", "croazia"],
    "Bosnia and Herzegovina": ["bosnia and herzegovina", "bosnia", "herzegovina",
                               "bosnia and hercegovina"],
    "Slovenia": ["slovenia", "slovenija"],
    "Slovakia": ["slovakia", "slovensko", "slovak republic"],
    "Bulgaria": ["bulgaria", "bulgarija", "bulgarien"],
    "Albania": ["albania", "shqipni", "arnavudluk"],
    "North Macedonia": ["macedonia", "north macedonia", "makedonija", "fyrom"],
    "Montenegro": ["montenegro", "crna gora"],
    "Kosovo": ["kosovo", "kosova"],
    "Georgia": ["georgia", "sakartvelo", "georgian ssr"],
    "Armenia": ["armenia", "hayastan", "armenien"],
    "Azerbaijan": ["azerbaijan", "azerbaidjan", "azərbaycan"],
    "Kazakhstan": ["kazakhstan", "kazakstan"],
    "Uzbekistan": ["uzbekistan", "uzbek ssr"],
    "Belarus": ["belarus", "bielaru", "byelorussia", "belorussia"],
    "Moldova": ["moldova", "moldawien", "bessarabia"],
    "Lithuania": ["lituania", "lietuva", "lithuania."],
    "Latvia": ["latvia", "latvija", "lettland"],
    "Estonia": ["estonia", "eesti", "estland"],
    "Finland": ["finland", "suomi", "finnland", "finlan", "suomi finland"],
    "Sweden": ["sweden", "sverige", "suecia", "suede", "szwedcn"],
    "Norway": ["norway", "norge", "noruega", "norwegen"],
    "Denmark": ["denmark", "danmark", "danimarca"],
    "Iceland": ["iceland", "islande", "island"],
    "Ireland": ["ireland", "eire", "republic of ireland", "irlanda"],
    "New Zealand": ["new zealand", "nuova zelanda", "nz", "aotearoa"],
    "Philippines": ["philippines", "phillipines", "filipinas", "filippine", "pilipinas"],
    "Indonesia": ["indonesia", "indonesie", "indonezia", "dutch east indies",
                  "nederlands indie"],
    "Malaysia": ["malaysia", "malaizia", "malaya", "malaisie"],
    "Singapore": ["singapore", "singapur"],
    "Thailand": ["thailand", "thailande", "siam", "tailandia", "thailund"],
    "Vietnam": ["vietnam", "viet nam", "annam", "north vietnam", "south vietnam"],
    "Cambodia": ["cambodia", "khmer", "kampuchea"],
    "Myanmar": ["myanmar", "burma"],
    "Sri Lanka": ["sri lanka", "ceylon"],
    "Bangladesh": ["bangladesh", "east pakistan", "bengal"],
    "Pakistan": ["pakistan", "west pakistan", "punjab"],
    "Nepal": ["nepal", "gorkha"],
    "Afghanistan": ["afghanistan", "afganistan"],
    "Nigeria": ["nigeria", "niger"],
    "Ghana": ["ghana", "gold coast"],
    "Kenya": ["kenya"],
    "South Africa": ["south africa", "sudafrica", "afrique du sud"],
    "Morocco": ["morocco", "maroc", "marocco"],
    "Algeria": ["algeria", "algerie", "algérie", "french algeria"],
    "Tunisia": ["tunisia", "tunes", "tunisie"],
    "Libya": ["libya", "libia", "tripolitania", "cyrenaica"],
    "Ethiopia": ["ethiopia", "etiopia", "abyssinia"],
    "Eritrea": ["eritrea", "eritria"],
    "Tanzania": ["tanzania", "tanganyika"],
    "Uganda": ["uganda", "buganda"],
    "Zambia": ["zambia", "northern rhodesia"],
    "Zimbabwe": ["zimbabwe", "rhodesia", "southern rhodesia"],
    "Mozambique": ["mozambique", "mocambique"],
    "Angola": ["angola"],
    "Cameroon": ["cameroon", "camerun", "kamerun"],
    "Senegal": ["senegal"],
    "Mali": ["mali"],
    "Madagascar": ["madagascar"],
    "Cuba": ["cuba"],
    "Venezuela": ["venezuela"],
    "Colombia": ["colombia", "nueva granada"],
    "Peru": ["peru", "perú"],
    "Chile": ["chile"],
    "Uruguay": ["uruguay"],
    "Paraguay": ["paraguay"],
    "Bolivia": ["bolivia"],
    "Ecuador": ["ecuador"],
    "Guatemala": ["guatemala"],
    "Honduras": ["honduras"],
    "El Salvador": ["el salvador"],
    "Nicaragua": ["nicaragua"],
    "Costa Rica": ["costa rica"],
    "Panama": ["panama"],
    "Dominican Republic": ["dominican republic", "republica dominicana", "hispaniola"],
    "Haiti": ["haiti"],
    "Jamaica": ["jamaica"],
    "Trinidad and Tobago": ["trinidad and tobago", "trinidad"],
    "Puerto Rico": ["puerto rico"],
    "Hong Kong": ["hong kong", "hongkong", "british hong kong", "中国香港", "香港",
                  "hong kong sar"],
    "Macau": ["macau", "macao", "澳門"],
    "Taiwan": ["taiwan", "台湾", "formosa", "republic of china"],
    "United Arab Emirates": ["united arab emirates", "uae", "emirates"],
    "Jordan": ["jordan", "transjordan"],
    "Kuwait": ["kuwait"],
    "Oman": ["oman"],
    "Qatar": ["qatar"],
    "Bahrain": ["bahrain", "bahrein"],
    "Ivory Coast": ["ivory coast", "cote divoire", "costa davorio"],
    "Congo": ["congo", "rep of the congo", "republic of the congo"],
    "DR Congo": ["dr congo", "democratic republic of the congo", "zaire",
                 "congo kinshasa"],
    "Mongolia": ["mongolia", "outer mongolia"],
}

# 常见"城市当国家用"的写法（只收把握大的）
_CITY = {
    "roma": "Italy", "rome": "Italy", "napoli": "Italy", "milano": "Italy",
    "torino": "Italy", "firenze": "Italy", "palermo": "Italy", "bari": "Italy",
    "treviso": "Italy", "varese": "Italy", "venezia": "Italy", "genova": "Italy",
    "berlin": "Germany", "munchen": "Germany", "munich": "Germany",
    "hamburg": "Germany", "koln": "Germany", "wien": "Austria", "vienna": "Austria",
    "praha": "Czechia", "budapest": "Hungary", "pars": "France", "paris": "France",
    "lyon": "France", "marseille": "France", "london": "UK", "manchester": "UK",
    "amsterdam": "Netherlands", "kobenhavn": "Denmark", "copenhagen": "Denmark",
    "stockholm": "Sweden", "oslo": "Norway", "madrid": "Spain", "barcelona": "Spain",
    "sevilla": "Spain", "bilbao": "Spain", "lisboa": "Portugal", "porto": "Portugal",
    "athina": "Greece", "istanbul": "Turkey", "izmir": "Turkey",
    "tokyo": "Japan", "东京": "Japan", "kyoto": "Japan", "osaka": "Japan",
    "seoul": "South Korea", "首尔": "South Korea", "busan": "South Korea",
    "beijing": "China", "北京": "China", "shanghai": "China", "上海": "China",
    "西安": "China", "重庆": "China", "青岛": "China", "沈阳": "China",
    "杭州": "China", "抚顺": "China", "哈尔滨": "China", "天津": "China",
    "南京": "China", "广州": "China", "武汉": "China", "成都": "China",
    "new york city": "USA", "brooklyn": "USA", "los angeles": "USA",
    "hollywood": "USA", "chicago": "USA", "boston": "USA", "philadelphia": "USA",
    "kinshasa": "DR Congo", "bogor": "Indonesia", "bangalore": "India",
    "buenos aires": "Argentina", "sao paulo": "Brazil", "rio de janeiro": "Brazil",
    "cairo": "Egypt", "moskva": "Russia", "leningrad": "Russia", "kiev": "Ukraine",
    "tel aviv": "Israel", "mumbai": "India", "calcutta": "India", "kolkata": "India",
    "montreal": "Canada", "quebec": "Canada", "toronto": "Canada", "vancouver": "Canada",
    "sydney": "Australia", "melbourne": "Australia",
}

# 美国州名/缩写 -> USA（末段命中州名时判为美国）
_US_STATES = {
    "alabama", "alaska", "arizona", "arkansas", "california", "colorado",
    "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois",
    "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland",
    "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana",
    "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york",
    "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania",
    "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah",
    "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming",
    "district of columbia", "washington d c", "dc",
    "ak", "az", "ar", "ca", "co", "ct", "de", "fl", "ga", "hi", "id", "il", "in",
    "ia", "ks", "ky", "la", "me", "md", "ma", "mi", "mn", "ms", "mo", "mt", "ne",
    "nv", "nh", "nj", "nm", "ny", "nc", "nd", "oh", "ok", "or", "pa", "ri", "sc",
    "sd", "tn", "tx", "ut", "vt", "va", "wa", "wv", "wi", "wy",
}
# 这些州名同时也是别国/歧义词，不能盲猜
_US_STATE_BLOCK = {"georgia", "west virginia", "new york"}

# 加拿大省 -> Canada
_CAN_PROVINCES = {"ontario", "quebec", "british columbia", "alberta", "manitoba",
                  "saskatchewan", "nova scotia", "new brunswick", "newfoundland",
                  "prince edward island", "yukon", "nunavut", "northwest territories"}

_AU_STATES = {"new south wales", "victoria", "queensland", "western australia",
              "south australia", "tasmania", "northern territory"}
_IN_STATES = {"kerala", "karnataka", "tamil nadu", "tamilnadu", "maharashtra",
              "west bengal", "punjab", "uttar pradesh", "gujarat", "telangana",
              "andhra pradesh", "bihar", "rajasthan", "odisha", "assam"}

# 拿不准，直接进未知桶（避免错标）
_STOP = {"", "eu", "u s a", "n/a", "na", "none", "unknown", "world", "planet",
         "earth", "sv", "republic", "empire", "kingdom", "state", "providence"}


_TRANSLIT = {ord(a): b for a, b in [
    ("ø", "o"), ("Ø", "o"), ("æ", "ae"), ("Æ", "ae"), ("œ", "oe"), ("Œ", "oe"),
    ("ß", "ss"), ("ł", "l"), ("Ł", "l"), ("đ", "d"), ("Đ", "d"), ("ı", "i"),
    ("ð", "d"), ("þ", "th"), ("Þ", "th"), ("ŧ", "t"), ("č", "c"), ("ć", "c"),
]}


def norm_key(s):
    """归一化：去重音、小写、只保留字母数字和空格。非拉丁文字（中日韩/西里尔/阿拉伯）原样保留。"""
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.translate(_TRANSLIT)
    out = []
    for ch in s.lower():
        if ch.isalnum():
            out.append(ch)
        elif ch.isspace():
            out.append(" ")
    return " ".join("".join(out).split())


_EXTRA = {
    "Russia": ["ссср", "срср", "россия", "советский союз", "росія", "russie", "russo"],
    "Ukraine": ["україна", "украина", "ukrayina", "ukrainian ssr", "київ"],
    "Belarus": ["беларусь", "беларуская"],
    "Kazakhstan": ["казахстан", "казакстан"],
    "Germany": ["германия", "алемания", "alemania"],
    "Georgia": ["საქართველო"],
    "Greece": ["гречия", "grecia"],
    "USA": ["美国", "아메리카", "у с а"],
    "UK": ["英国", "英格兰", "у к"],
    "France": ["法国", "франция"],
    "Germany ": ["德国"],
    "Italy": ["意大利", "италия"],
    "Spain": ["西班牙", "испания"],
    "Japan": ["日本"],
    "China": ["中国", "中国大陆"],
    "South Korea": ["韩国", "大韩民国"],
    "North Korea": ["朝鲜"],
    "Russia  ": ["俄罗斯"],
    "India": ["印度", "travancore", "bombay", "madras", "pune", "hyderabad",
              "calcutta", "bengal presidency"],
    "Brazil": ["巴西"],
    "Canada": ["加拿大", "Канада"],
    "Australia": ["澳大利亚", "澳洲", "австралия"],
    "Poland": ["波兰", "польша"],
    "Netherlands": ["荷兰", "нидерланды"],
    "Sweden": ["瑞典", "швеция"],
    "Norway": ["挪威", "норвегия"],
    "Denmark": ["丹麦", "датский"],
    "Mexico": ["墨西哥"],
    "Argentina": ["阿根廷"],
    "Egypt": ["مصر", "埃及", "египет"],
    "Turkey": ["土耳其", "османская", "турция", "constantinople", "истанбул"],
    "Iran": ["伊朗", "персия"],
    "Israel": ["以色列"],
    "Philippines": ["菲律宾"],
    "Thailand": ["泰国", "siang mai"],
    "Vietnam": ["越南"],
    "Portugal": ["葡萄牙"],
    "Belgium": ["比利时"],
    "Austria": ["奥地利", "австрия"],
    "Hungary": ["匈牙利", "венгрия"],
    "Czechia": ["捷克", "чехия"],
    "Romania": ["罗马尼亚"],
    "Bulgaria": ["保加利亚"],
    "Serbia": ["塞尔维亚", "югославия"],
    "Croatia": ["克罗地亚"],
    "Colombia": ["哥伦比亚"],
    "Chile": ["智利"],
    "Peru": ["秘鲁"],
    "Venezuela": ["委内瑞拉"],
    "New Zealand": ["新西兰"],
    "Hong Kong": ["香港"],
    "Taiwan": ["台湾"],
    "Macau": ["澳门"],
    "Indonesia": ["印度尼西亚", "印尼"],
    "Malaysia": ["马来西亚"],
    "Singapore": ["新加坡"],
    "Pakistan": ["巴基斯坦"],
    "Bangladesh": ["孟加拉"],
    "Nigeria": ["尼日利亚"],
    "Kenya": ["肯尼亚"],
    "South Africa": ["南非"],
    "Lebanon": ["黎巴嫩"],
    "Syria": ["叙利亚"],
    "Iraq": ["伊拉克"],
    "Saudi Arabia": ["沙特"],
    "Uganda": ["乌干达"],
    "Ghana": ["加纳"],
}

_EXTRA_CITY = {
    "københavn": "Denmark", "prak": "Czechia", "wien": "Austria",
    "moskva": "Russia", "sankt peterburg": "Russia", "leningrad": "Russia",
    "київ": "Ukraine", "bossa": "Brazil", "gene": "Switzerland", "lyon": "France",
    "marseille": "France", "nice": "France", "venetia": "Italy", "mediolanum": "Italy",
    "colonia": "Germany", "frankfut": "Germany", "prague": "Czechia",
    "brno": "Czechia", "krakow": "Poland", "warszawa": "Poland", "gdansk": "Poland",
    "antwerpen": "Belgium", "anvers": "Belgium", "zürich": "Switzerland",
    "gothenburg": "Sweden", "malmo": "Sweden", "bergen": "Norway",
    "haifa": "Israel", "jerusalem": "Israel", "amman": "Jordan", "beirut": "Lebanon",
    "damascus": "Syria", "baghdad": "Iraq", "tehran": "Iran", "riyadh": "Saudi Arabia",
    "lagos": "Nigeria", "accra": "Ghana", "nairobi": "Kenya", "dar es salaam": "Tanzania",
    "salvador": "Brazil", "recife": "Brazil", "curitiba": "Brazil",
    "guadalajara": "Mexico", "monterrey": "Mexico", "mumbai": "India",
    "delhi": "India", "new delhi": "India", "osaka": "Japan", "kyoto": "Japan",
    "yokohama": "Japan", "hiroshima": "Japan", "busan": "South Korea",
    "incheon": "South Korea", "taipei": "Taiwan", "tel aviv": "Israel",
}
for _c, _vs in _EXTRA.items():
    _GROUPS.setdefault(_c.strip(), [])
    _GROUPS[_c.strip()].extend(_vs)
_GROUPS.setdefault("Russia", []).extend(["俄罗斯"])
_GROUPS.pop("Germany ", None)
_GROUPS.pop("Russia  ", None)
_CITY.update(_EXTRA_CITY)

# 预先建表
_ALIAS = {}
for canon, variants in _GROUPS.items():
    c = canon.split("→")[-1]                     # "Yugoslavia→Serbia" 的规范名是 Serbia
    _ALIAS[norm_key(c)] = c
    for v in variants:
        k = norm_key(v)
        if k and k not in _ALIAS:
            _ALIAS[k] = c
for name in BASE_COUNTRIES:
    k = norm_key(name)
    _ALIAS.setdefault(k, name)
for k, v in _CITY.items():
    _ALIAS.setdefault(k, v)
_CANON_SET = set(_ALIAS.values())

# 词边界扫描用的候选（按长度降序，长名优先，避免 "new york" 抢了 "new york city"）
_SCAN_KEYS = sorted([k for k in _ALIAS if len(k) >= 3 and k not in _US_STATES],
                    key=len, reverse=True)
_SCAN_RE = [(k, _ALIAS[k], re.compile(r"(?<![0-9a-z])" + re.escape(k) + r"(?![0-9a-z])"))
            for k in _SCAN_KEYS]


def _candidates(pob):
    """产出若干"可能是国家名"的片段，按可信度排序。"""
    s = pob.strip()
    s = s.replace("，", ",").replace("、", ",").replace("（", "(").replace("）", ")")
    # 1) 括号里的 now X
    for m in re.finditer(r"[\[\(][^\]\)]*?\bnow\s+([^\]\)]+)[\]\)]", s, re.I):
        yield m.group(1)
    for m in re.finditer(r"[\[\(]([^\]\)]+)[\]\)]", s):
        inner = re.sub(r"^\s*now\s+", "", m.group(1), flags=re.I)
        if inner.strip():
            yield inner
    body = re.sub(r"[\[\(][^\]\)]*[\]\)]", " ", s)
    # 2) 末段（逗号 / 破折号 / 竖线）
    for sep in [",", " - ", "–", "|"]:
        if sep in body:
            yield body.rsplit(sep, 1)[-1]
    parts = re.split(r"\s*-\s*", body)
    if len(parts) > 1:
        yield parts[-1]
    # 3) 无分隔符时整串本身（"South Korea" / "西安"）
    yield body


def canon_country(pob):
    """-> 规范国家名 或 None（未知）。"""
    if not pob or not str(pob).strip():
        return None
    for seg in _candidates(pob):
        k = norm_key(seg.strip().strip(".,;:()[]'\" "))
        if not k or k in _STOP:
            continue
        if k in _ALIAS:
            return _ALIAS[k]
        if k in _US_STATES and k not in _US_STATE_BLOCK:
            return "USA"
        if k in _CAN_PROVINCES:
            return "Canada"
        if k in _AU_STATES:
            return "Australia"
        if k in _IN_STATES:
            return "India"
    # 4) 整串扫描兜底："New York USA" / "Cairo Egypt" / "München-Germany"
    full = norm_key(pob)
    if full and full not in _STOP:
        for k, canon, rx in _SCAN_RE:
            if len(k) >= 4 and rx.search(full):
                return canon
        for st in _US_STATES:
            if len(st) >= 3 and re.search(r"(?<![0-9a-z])" + st + r"(?![0-9a-z])", full):
                return "USA"
    return None


GENDER_CODE = {None: 0, "": 0, "not_specified": 0, "male": 1, "female": 2,
               "non_binary": 3}
