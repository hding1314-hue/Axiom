// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// 去 AI 味规则库：确定性、可解释、可复现。
// 每条规则 { code, cat, sev, w, title, hint, re, except?, min? } 或密度规则 { density: { per, threshold } }
// sev: high | medium | low。w 为该规则命中一次计入的权重（单条最多计入 cap 次，避免一个词刷满分数）。
// 只做启发式诊断：它标记的是「常见 AI 腔模式」，不是判定作者身份，也不替代人工编辑。

const ZH_RULES = [
  // ── 套话：开场 / 结尾 / 过渡 ─────────────────────────────────────────────
  { code: 'zh.cliche.summary', cat: '套话', sev: 'high', w: 4.5, title: '总结式套话',
    hint: '删掉「总的来说 / 综上所述」，直接给出结论句；已经有结论就不要再加总结标签。',
    re: /(总的来说|综上所述|总而言之|总体而言|归根结底|一言以蔽之|简而言之|概而言之)/g },
  { code: 'zh.cliche.note', cat: '套话', sev: 'high', w: 4.2, title: '提醒式套话',
    hint: '「需要注意的是 / 值得一提的是」多数可整句删除；确实需要提醒时改成「注意：」加具体风险。',
    re: /(需要注意的是|值得注意的是|值得一提的是|需要强调的是|不容忽视的是|不可否认的是|应该看到的是|需要指出的是|必须指出的是|值得一提的是)/g },
  { code: 'zh.cliche.today', cat: '套话', sev: 'high', w: 4.5, title: '宏大时代开场',
    hint: '删掉「在当今…时代 / 随着…不断发展」这类定调开场，第一句直接写具体对象和事实。',
    re: /(在当今[^，。\n]{0,14}(时代|社会|世界)|随着[^，。\n]{0,24}的(不断|快速|飞速|蓬勃|迅猛)发展|在[^，。\n]{0,12}(飞速发展|日新月异)的今天|在数字化[^，。\n]{0,6}时代|在科技[^，。\n]{0,10}的今天)/g },
  { code: 'zh.cliche.letus', cat: '套话', sev: 'medium', w: 3, title: '课堂式引导语',
    hint: '「让我们…」「接下来我们…」「下面将从…」是演讲腔。回答场景可直接进入内容，小标题本身就能导航。',
    re: /(让我们(一起)?(来)?|接下来[，,]?(我们)?(将|来)?(看看|探讨|了解|深入)|下面(我们)?(来)?(看|介绍|分析)|下面将从[^，。\n]{0,12}(几个)?(方面|角度|维度)|本章将|本文将)/g },
  { code: 'zh.cliche.obvious', cat: '套话', sev: 'medium', w: 3, title: '「众所周知」类断言',
    hint: '「众所周知 / 毫无疑问 / 不言而喻」没有信息量；删掉后直接陈述，若读者可能不知道就给出依据。',
    re: /(众所周知|毫无疑问|不言而喻|显而易见的是|毋庸置疑的?是?|毋庸置疑)/g },
  { code: 'zh.cliche.meaning', cat: '空泛评价', sev: 'high', w: 4, title: '「具有重要意义」类评价',
    hint: '「具有重要意义 / 起了重要作用」是空壳评价：改写为具体结果（谁受益、变化了多少、在哪个约束下成立）。',
    re: /(具有[^，。\n]{0,6}(重要|深远|重大|非凡|战略)?的?(意义|价值|作用|影响)|起到[了]?[^，。\n]{0,6}(重要|积极|关键|示范|推动|支撑)?的?作用|发挥[了]?[^，。\n]{0,6}(重要|积极|关键)?的?作用|意义重大|意义深远|影响深远|是[^，。\n]{0,10}的重要组成部分)/g },
  { code: 'zh.cliche.support', cat: '空泛评价', sev: 'high', w: 3.8, title: '「提供有力支撑」类套话',
    hint: '「提供了有力支撑 / 奠定了坚实基础 / 注入了新动能」替换为具体支撑了什么、怎么支撑（数据、接口、试验结论）。',
    re: /(为[^，。\n]{1,22}(提供|奠定|注入)[了]?[^，。\n]{0,6}(有力|坚实|重要|强有力)?的?(支撑|基础|保障|动能|活力|条件)|奠定[了]?[^，。\n]{0,8}基础|注入[了]?[^，。\n]{0,8}(新)?(动能|活力|动力))/g },
  { code: 'zh.cliche.future', cat: '套话', sev: 'high', w: 4.5, title: '升华式展望结尾',
    hint: '「展望未来 / 未来可期 / 必将…新篇章」属于口号。删掉，或改成一句具体的下一步计划。',
    re: /(展望未来|未来可期|相信在[^，。\n]{0,18}(共同)?努力下|必将[^，。\n]{0,14}(续写|谱写|开启|绽放|迎来)|让我们共同|携手共进|砥砺前行|再创辉煌|书写[^，。\n]{0,8}新篇章|开启[^，。\n]{0,8}新篇章|迈向[^，。\n]{0,8}新台阶|更上一层楼|乘势而上)/g },
  { code: 'zh.cliche.hedge', cat: '套话', sev: 'medium', w: 2.6, title: '模糊限定语',
    hint: '「在很大程度上 / 在某种程度上 / 从某种意义上说」要么删掉，要么换成明确的适用范围或置信度。',
    re: /(在很大程度上|在某种程度上|在一定程度上|从某种意义上(来)?说|可以说[，,]|毫不夸张地说|客观(地)?讲|诚然[，,]?|平心而论)/g },
  { code: 'zh.cliche.deep', cat: '空泛评价', sev: 'medium', w: 3, title: '「深入 / 全方位」修饰堆叠',
    hint: '「深入探讨 / 全方位 / 多维度 / 深层次」是副词堆叠；删掉修饰词，或说明具体拆成了哪几项。',
    re: /(深入(探讨|剖析|挖掘|洞察|解读|挖掘)|全方位|多维度|多角度|深层次|系统性地|全面深入地|深刻认识到|立体化)/g },
  { code: 'zh.cliche.boost', cat: '空泛评价', sev: 'medium', w: 2.4, title: '「显著提升」无数据',
    hint: '「极大提升 / 显著提高 / 有效促进」若无数字支撑就删掉；有数据就写成「从 X 到 Y（+Z%）」。',
    re: /(极大(地)?(提升|提高|增强|促进|改善)|显著(地)?(提升|提高|增强|促进|改善|降低)|有效(地)?(提升|促进|推动|保障|解决)|有力(地)?(推动|促进|保障|支撑)|充分(地)?(体现|发挥|展示|反映|说明))/g },
  { code: 'zh.cliche.buzz', cat: '管理黑话', sev: 'high', w: 4, title: '管理黑话 / 口号词',
    hint: '「赋能 / 抓手 / 组合拳 / 护城河 / 底层逻辑 / 顶层设计 / 新篇章」等词指向不清；换成具体动作、对象和指标。',
    re: /(赋能|抓手|组合拳|护城河|打法|颗粒度|底层逻辑|顶层设计|生态圈|生态闭环|价值链|新赛道|新高地|高质量发展|数字化转型|智慧化|颠覆性|革命性|里程碑式|划时代|新范式|新引擎|新动能|新篇章|新台阶|新局面|新格局|生态位|护城河)/g },
  { code: 'zh.cliche.closure', cat: '管理黑话', sev: 'medium', w: 2.2, title: '「闭环」非控制语义',
    hint: '若指管理流程的「闭环」，改成「验证后回填 / 跟踪到关闭」等具体说法；控制论里的闭环不受影响（已排除常见工程搭配）。',
    re: /闭环/g,
    except: /闭环(控制|控制系统|传递|函数|极点|零点|回路|响应|带宽|仿真|测试|验证|校正|调节|跟踪|增益|特性|模型|方程|误差|精度|导航|环路|校核|评审|稳定性|系统辨识|伺服|导引|律)/ },
  { code: 'zh.cliche.slogan', cat: '管理黑话', sev: 'medium', w: 2.6, title: '口号式动词',
    hint: '「护航 / 助力 / 点亮 / 践行 / 擘画 / 书写」是宣传语动词；技术写作里用「支持 / 使 / 实现 / 记录」等中性动词。',
    re: /(护航|助力|点亮|照亮|温暖人心|坚守|践行|书写|绘就|擘画|凝聚|汇聚|激发活力|注入活力|擦亮)/g },
  { code: 'zh.cliche.touch', cat: '套话', sev: 'medium', w: 3, title: '「让…更有温度」类表达',
    hint: '「让技术更有温度 / 让数据说话 / 触手可及」是广告文案；直接写功能与用户可见的结果。',
    re: /(让[^，。\n]{0,10}(更有温度|说话|不再难|变得简单|触手可及|焕发|焕新)|触手可及|焕然一新)/g },

  // ── 对举 / 排比修辞 ──────────────────────────────────────────────────────
  { code: 'zh.rhetoric.notbut', cat: '对举修辞', sev: 'high', w: 4.2, title: '「不是…而是…」对举句',
    hint: '这是最典型的 AI 腔模板。去掉「先否定一个稻草人」的结构，直接写结论或原因。',
    re: /(不是[^。！？\n，；]{1,30}，?\s*而是|并非[^。！？\n，；]{1,30}，?\s*而是|与其说[^。！？\n]{1,26}，?\s*不如说)/g },
  { code: 'zh.rhetoric.notonly', cat: '对举修辞', sev: 'medium', w: 2.4, title: '「不仅…而是 / 不仅…还…」句式',
    hint: '「不仅仅是…更是…」常用来拔高；只保留一个最具体的论点即可。',
    re: /(不仅仅?[^。！？\n]{1,26}，?\s*(更是|而是)|不但[^。！？\n]{1,22}，?\s*(而且|还|也)|不仅[^。！？\n]{1,22}，?\s*(还|而且|也))/g },
  { code: 'zh.rhetoric.metaphor', cat: '对举修辞', sev: 'low', w: 1.4, title: '比喻密集',
    hint: '比喻出现多次会显得浮夸；技术文本里保留一处或全部删掉，改成陈述。',
    re: /(犹如|宛如|好似|如同一?[个个辆座把]?|像一[个个辆座把]?|仿佛|好比)/g },
  { code: 'zh.rhetoric.question', cat: '对举修辞', sev: 'medium', w: 2.8, title: '设问式开场',
    hint: '「你有没有想过…」「想象一下…」可删；直接写问题本身。',
    re: /(你有没有(想过|发现|注意到)|你是否(曾经)?(想过|发现|遇到|思考过)|想象一下|试想一下|如果我说|大家有没有)/g },
  { code: 'zh.structure.ordinal', cat: '结构僵化', sev: 'medium', w: 3, title: '「首先…其次…最后」三段式',
    hint: '机械罗列显模板化；改用真实逻辑连接（因果、先后、而最关键的是），或直接分段不再编号。',
    re: /(首先[，,]?.{0,90}?其次|首先[，,]?.{0,50}?其次[，,]?.{0,50}?(最后|再次|第三)|第一[，、].{0,70}?第二[，、].{0,70}?第三[，、]|一方面.{0,70}?另一方面)/gs },
  { code: 'zh.style.passive', cat: '套话', sev: 'medium', w: 2.6, title: '「被广泛应用」类被动套话',
    hint: '「被广泛应用 / 得到广泛关注」是常见填充；写出在哪个场景、哪个量级上使用或受到关注。',
    re: /(被广泛(应用|采用|使用|认可)|得到[了]?(广泛|普遍|高度)(的)?(应用|关注|认可|重视|好评)|受到[了]?(广泛|高度)(的)?(关注|重视|好评|欢迎))/g },
  { code: 'zh.style.hollow', cat: '空泛评价', sev: 'low', w: 1.5, title: '空洞形容词',
    hint: '「先进的 / 完善的 / 强大的 / 卓越的 / 一流 / 切实可行」用具体参数或事实替代；删掉不影响信息量就删。',
    re: /(先进的|完善的|强大的|卓越的|一流的|领先的|独特的|全新的|多样化的|多元化的|切实可行的|行之有效的|科学合理的|丰富(多彩)?的|显著的?优势)/g },
  { code: 'zh.style.blur', cat: '空泛评价', sev: 'low', w: 1.6, title: '模糊量词',
    hint: '「一些 / 若干 / 诸多 / 一系列」没有信息量；给出数量或直接列举。',
    re: /(一些(建议|想法|思考|启示|问题|措施)|几点(建议|思考|体会|说明)|诸多(优势|便利|好处|问题)|一系列(措施|举措|问题|变化)|众多(领域|方面|应用))/g },

  // ── 句式与句式统计（逐个命中） ───────────────────────────────────────────
  { code: 'zh.style.nominal', cat: '句式', sev: 'medium', w: 2.2, title: '「进行…分析 / 开展…推进」动名词化',
    hint: '「进行深入分析」= 「分析」；去掉「进行 / 开展」和修饰副词，动词直接上场。',
    re: /(进行(了)?(深入|系统|全面|细致|扎实|有效|有力|积极)的?(分析|研究|探讨|优化|部署|建设|推进|梳理|总结|阐述|评估|检查)|开展(了)?(深入|系统|全面|细致|扎实|有效|有力|积极)的?(分析|研究|探讨|优化|部署|建设|推进|梳理|总结|活动))/g },
  { code: 'zh.style.connective', cat: '句式', sev: 'medium', w: 2.2, title: '过渡连接词过密',
    hint: '「此外 / 与此同时 / 另外 / 除此之外 / 更重要的是」出现频率高；中文靠语义衔接即可，删掉一半。',
    re: /(此外|与此同时|另外[，,]|再者|除此之外|不仅如此|更重要的是|在此基础上|同时[，,]|除此之外的)/g,
    density: { per: 1000, threshold: 3.2, countFrom: 2 } },
  { code: 'zh.style.dash', cat: '标点', sev: 'medium', w: 2.4, title: '破折号滥用',
    hint: '破折号「——」频繁出现是 AI 中文的高频特征；改用逗号、冒号或拆句。',
    re: /——|—/g, density: { per: 1000, threshold: 2.5, countFrom: 2 } },
  { code: 'zh.style.exclaim', cat: '标点', sev: 'low', w: 1.5, title: '感叹号过多',
    hint: '技术/说明文本少用感叹号；删掉，靠事实表达语气。',
    re: /[！!]/g, density: { per: 1000, threshold: 1.5, countFrom: 2 } },
  { code: 'zh.style.emoji', cat: '标点', sev: 'medium', w: 2.5, title: '表情符号',
    hint: '除非用户明确要活泼口吻，否则删掉 emoji。',
    re: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu },
  { code: 'zh.style.bold', cat: '格式', sev: 'low', w: 1.4, title: '加粗过多',
    hint: '一行里加粗多处等于没有强调；只保留真正最关键的 1–2 处。',
    re: /\*\*[^*\n]{1,40}\*\*/g, density: { per: 1000, threshold: 5, countFrom: 3 } },
  { code: 'zh.style.triad', cat: '格式', sev: 'low', w: 1.2, title: '顿号三连 / 四连排比',
    hint: '「高效、稳定、可靠、可扩展」式的形容词堆叠像宣传册；只留真正在验收的指标。',
    re: /[\u4e00-\u9fffA-Za-z]{2,6}、[\u4e00-\u9fffA-Za-z]{2,6}、[\u4e00-\u9fffA-Za-z]{2,6}/g, density: { per: 1000, threshold: 1.6, countFrom: 3 } },
  { code: 'zh.style.quote', cat: '标点', sev: 'low', w: 1.2, title: '引号强调过多',
    hint: '给普通词加引号来“强调”是腔调（“打通”“最后一公里”）；删掉引号或换成具体说法。',
    re: /[“"][^“”"\n]{1,8}[”"]/g, density: { per: 1000, threshold: 4, countFrom: 4 } },

  // ── 英文 AI 腔 ──────────────────────────────────────────────────────────
  { code: 'en.cliche.important', cat: '套话', sev: 'high', w: 3.6, title: 'It is important/worth noting…',
    hint: 'Delete the filler frame and state the point directly.',
    re: /\b(it(?:'s| is) (?:important|worth|noteworthy|crucial|essential|necessary|key) (?:to note|noting|to mention|to emphasize|to highlight|to remember))( that)?\b/gi },
  { code: 'en.cliche.landscape', cat: '套话', sev: 'high', w: 4, title: 'In today\'s fast-paced world…',
    hint: 'Remove the era-setting opener; start with the concrete subject and fact.',
    re: /\b(in today'?s (?:fast[- ]paced|rapidly evolving|ever[- ]evolving|modern|digital) (?:world|era|landscape|environment)|in the ever[- ]evolving (?:landscape|world)|in an era of|as we navigate)\b/gi },
  { code: 'en.cliche.delve', cat: '套话', sev: 'medium', w: 3, title: 'delve / deep dive / unpack',
    hint: 'Use "explain", "examine", or just say what you will show.',
    re: /\b(delv(?:e|es|ing|ed)|deep dive|dive deep|dive into|unpack(?:ing)?|explore the intricacies|take a deep dive)\b/gi },
  { code: 'en.cliche.notonly', cat: '对举修辞', sev: 'medium', w: 2.4, title: 'not only … but also',
    hint: 'Often used to inflate a simple point; state the primary claim alone.',
    re: /\bnot only\b[^.!?\n]{0,60}?\bbut also\b/gi },
  { code: 'en.cliche.buzz', cat: '管理黑话', sev: 'high', w: 3.4, title: 'AI-favored buzzwords',
    hint: 'Prefer plain verbs and concrete nouns: "tapestry, testament, beacon, game-changer, cutting-edge, seamless, unlock potential, navigate complexities, pave the way, underscore, stands as a".',
    re: /\b(tapestry|testament|beacon|game[- ]chang(?:er|ers|ing)|cutting[- ]edge|state[- ]of[- ]the[- ]art|revolutioni[sz](?:e|es|ed|ing)|transformative|unlock(?:s|ing)? (?:the )?(?:full )?potential|navigat(?:e|ing) the complexit(?:y|ies)|pave(?:s|d)? the way|shed(?:s|ding)? light on|underscor(?:e|es|ed|ing) (?:the )?(?:importance|significance|need|fact)|stands? as a|at its core|in essence|it is a testament)\b/gi },
  { code: 'en.cliche.connective', cat: '句式', sev: 'medium', w: 2, title: 'Heavy connective openers',
    hint: 'Furthermore / Moreover / Additionally / Overall / In conclusion / Ultimately are overused; let the logic carry the link.',
    re: /\b(furthermore|moreover|additionally|in addition,|consequently|thus,|overall,|ultimately,|in conclusion|in summary|to sum up|first and foremost|last but not least|that said|that being said)\b/gi,
    density: { per: 1000, threshold: 3.5, countFrom: 2 } },
  { code: 'en.cliche.letus', cat: '套话', sev: 'medium', w: 2.4, title: 'Let\'s explore / In this article',
    hint: 'Skip the presenter voice; go straight to the content.',
    re: /\b(let'?s (?:explore|dive|take a look|unpack|break (?:it|this) down)|in this (?:article|section|guide|post),? we)\b/gi },
  { code: 'en.cliche.hedge', cat: '套话', sev: 'low', w: 2, title: 'Needless hedging frames',
    hint: 'Without a doubt / it goes without saying / needless to say add no information.',
    re: /\b(without a doubt|it goes without saying|needless to say|it is worth noting that|one could argue that)\b/gi },
  { code: 'en.style.buzz2', cat: '空泛评价', sev: 'low', w: 1.3, title: 'Vague inflated adjectives',
    hint: 'robust / seamless / comprehensive / holistic / innovative / dynamic / meticulous — replace with measured facts when they appear in clusters.',
    re: /\b(robust|seamless(?:ly)?|comprehensive|holistic|innovative|dynamic|meticulous(?:ly)?|nuanced|synerg(?:y|ies|istic)|empower(?:ing|s|ed)?|streamlin(?:e|ed|ing)|leverage(?:s|d|ing)?|utiliz(?:e|es|ed|ing))\b/gi,
    density: { per: 1000, threshold: 4, countFrom: 3 } },
  { code: 'en.style.deliver', cat: '空泛评价', sev: 'medium', w: 2.6, title: 'Deliver value / enhance experiences',
    hint: '"provides value", "enhances the experience" — say what changed, for whom, by how much.',
    re: /\b(deliver(?:s|ing)? (?:real )?(?:value|results)|enhanc(?:e|es|ing) the (?:user )?experience|provides? a (?:powerful|seamless|robust) (?:solution|way)|meet(?:s)? the (?:needs|demands) of (?:modern|today))\b/gi },
  { code: 'en.style.triad', cat: '格式', sev: 'low', w: 1.4, title: 'Rule-of-three / Oxford lists',
    hint: 'Long lists of "X, Y, and Z" adjectives are a hallmark of generated prose; keep only what is independently verifiable.',
    re: /\b\w+, \w+, and \w+(?:, \w+)+?\b/g, density: { per: 1000, threshold: 2, countFrom: 2 } },
  { code: 'en.style.exclaim', cat: '标点', sev: 'low', w: 1.4, title: 'Exclamation marks',
    hint: 'Trim exclamation marks; let facts carry the tone.',
    re: /!/g, density: { per: 1000, threshold: 1.5, countFrom: 2 } }
];

const ALL_RULES = ZH_RULES;

const SEV_SCALE = { high: 1, medium: 0.85, low: 0.7 };
const CAP = 4;
const MAX_CHARS = 120000;

function maskText(text) {
  const rep = (m) => m.replace(/[^\n]/g, ' ');
  return String(text || '')
    .replace(/```[\s\S]*?```/g, rep)
    .replace(/`[^`\n]*`/g, rep)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, rep)
    .replace(/https?:\/\/[^\s)）\]>]+/g, rep);
}

function snippet(text, index, length, pad = 16) {
  const a = Math.max(0, index - pad), b = Math.min(text.length, index + length + pad);
  const s = text.slice(a, b).replace(/\s+/g, ' ').trim();
  return (a > 0 ? '…' : '') + s + (b < text.length ? '…' : '');
}

function splitSentences(text) {
  return text
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/^\s*\|.*\|\s*$/gm, '\n')
    .split(/(?<=[。！？!?])|\n+|(?<=[.!?])\s+(?=[A-Z0-9"'“(])/)
    .map((s) => s.trim())
    .filter((s) => s.replace(/[\s#>*\-|`]/g, '').length >= 4);
}

function countChars(text) {
  return (text.match(/[^\s]/g) || []).length;
}

function statBlock(text, masked, sentences) {
  const sentLens = sentences.map((s) => s.replace(/\s/g, '').length);
  const n = sentLens.length;
  const avg = n ? sentLens.reduce((a, b) => a + b, 0) / n : 0;
  const sd = n ? Math.sqrt(sentLens.reduce((a, b) => a + (b - avg) ** 2, 0) / n) : 0;
  const lines = text.split(/\r?\n/);
  const contentLines = lines.filter((l) => l.trim());
  const listLines = contentLines.filter((l) => /^\s*(?:[-*+]\s+|\d+[.)、]\s+)/.test(l));
  const dashCount = (masked.match(/——|—/g) || []).length;
  const exclaim = (masked.match(/[！!]/g) || []).length;
  const chars = countChars(masked);
  const deCount = (masked.match(/的/g) || []).length;
  return {
    chars,
    sentences: n,
    avgSentenceLen: Number(avg.toFixed(1)),
    sentenceLenCV: avg ? Number((sd / avg).toFixed(2)) : 0,
    longSentences: sentLens.filter((x) => x >= 85).length,
    listLines: listLines.length,
    contentLines: contentLines.length,
    listRatio: contentLines.length ? Number((listLines.length / contentLines.length).toFixed(2)) : 0,
    headingLines: contentLines.filter((l) => /^#{1,6}\s/.test(l)).length,
    emDashPerK: chars ? Number((dashCount / (chars / 1000)).toFixed(2)) : 0,
    exclaimPerK: chars ? Number((exclaim / (chars / 1000)).toFixed(2)) : 0,
    dePerK: chars ? Number((deCount / (chars / 1000)).toFixed(1)) : 0
  };
}

// 结构类检查（不以正则命中数计，而是按文本统计触发）
function structuralIssues(text, masked, sentences, stats) {
  const out = [];
  const chars = Math.max(stats.chars, 1);
  const perK = (n) => n / (chars / 1000);

  if (stats.sentences >= 10 && stats.sentenceLenCV > 0 && stats.sentenceLenCV < 0.3) {
    out.push({ code: 'struct.uniform', cat: '结构僵化', sev: 'medium', w: 3, title: '句长过于均匀',
      hint: '句子长度几乎一致（变异系数 < 0.3）是生成文本的显著特征；把关键结论压成 8–15 字的短句，背景放在长句。',
      count: 1, weight: 3, examples: [{ match: `句长均值 ${stats.avgSentenceLen}，CV ${stats.sentenceLenCV}`, context: '' }] });
  }
  if (stats.contentLines >= 8 && stats.listRatio >= 0.5) {
    out.push({ code: 'struct.list', cat: '结构僵化', sev: 'medium', w: 2.6, title: '整段列表化（PPT 提纲感）',
      hint: '列表超过一半行数会像提纲。把相互关联的条目合成段落；只有并列的步骤/参数才保留列表。',
      count: 1, weight: 2.6, examples: [{ match: `${stats.listLines}/${stats.contentLines} 行为列表`, context: '' }] });
  }
  if (stats.sentences >= 6) {
    const starts = sentences.map((s) => s.replace(/^[\s#>*\-\d.、]+/, '').slice(0, 2));
    const freq = new Map();
    for (const s of starts) freq.set(s, (freq.get(s) || 0) + 1);
    const repeated = [...freq.entries()].filter(([, c]) => c >= 3);
    if (repeated.length) {
      out.push({ code: 'struct.startRepeat', cat: '结构僵化', sev: 'low', w: 1.8, title: '句首重复',
        hint: '多个句子以相同的两字开头（如「此外…」「我们…」）；换主语或直接删掉连接词。',
        count: repeated.length, weight: 1.8,
        examples: repeated.slice(0, 3).map(([k, c]) => ({ match: `「${k}」×${c}`, context: '' })) });
    }
  }
  const deHeavy = sentences.filter((s) => (s.match(/的/g) || []).length >= 4 && s.length >= 20);
  if (deHeavy.length) {
    out.push({ code: 'struct.deChain', cat: '句式', sev: 'medium', w: 2, title: '「的」字长定语链',
      hint: '一句里 4 个以上「的」会显得黏稠；拆成两句，或把修饰改成从句/子句先后。',
      count: deHeavy.length, weight: 2,
      examples: deHeavy.slice(0, 2).map((s) => ({ match: '的 ×' + (s.match(/的/g) || []).length, context: s.slice(0, 48) })) });
  }
  if (stats.longSentences >= 3 && perK(stats.longSentences) >= 1) {
    out.push({ code: 'struct.long', cat: '句式', sev: 'low', w: 1.6, title: '长句堆叠（≥85 字）',
      hint: '连续长句读起来像翻译腔；每段拆出一两个短句作锚点。',
      count: stats.longSentences, weight: 1.6,
      examples: [{ match: `${stats.longSentences} 个 ≥85 字长句`, context: '' }] });
  }
  return out;
}

export function detectLanguage(text, hint) {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const latinWords = (text.match(/\b[A-Za-z]{2,}\b/g) || []).length;
  if (hint && hint !== 'auto') return hint;
  if (cjk >= 8 && cjk * 6 >= latinWords * 10) return latinWords > cjk ? 'mixed' : 'zh';
  if (latinWords >= 6) return 'en';
  return cjk > 0 ? 'zh' : 'en';
}

export function scanText(text, opts = {}) {
  const raw = String(text || '');
  if (!raw.trim()) throw new Error('text 不能为空');
  const input = raw.length > MAX_CHARS ? raw.slice(0, MAX_CHARS) : raw;
  const language = detectLanguage(input, opts.language || 'auto');
  const masked = maskText(input);
  const sentences = splitSentences(input);
  const stats = statBlock(input, masked, sentences);
  const chars = Math.max(stats.chars, 1);
  const issues = [];
  let totalWeight = 0;

  for (const rule of ALL_RULES) {
    if (language === 'zh' && rule.code.startsWith('en.')) continue;
    if (language === 'en' && rule.code.startsWith('zh.')) continue;
    const re = new RegExp(rule.re.source, rule.re.flags.includes('g') ? rule.re.flags : rule.re.flags + 'g');
    const hits = [];
    let m;
    let guard = 0;
    while ((m = re.exec(masked)) !== null && guard++ < 2000) {
      if (!m[0]) { re.lastIndex++; continue; }
      const idx = m.index;
      if (rule.except) {
        const around = masked.slice(Math.max(0, idx - 10), Math.min(masked.length, idx + m[0].length + 10));
        rule.except.lastIndex = 0;
        if (rule.except.test(around)) continue;
      }
      const start = idx;
      // 原始文本里对应位置（masked 与 input 等长）
      hits.push({ match: input.slice(start, start + m[0].length).replace(/\s+/g, ' '), context: snippet(input, start, m[0].length) });
    }
    if (!hits.length) continue;
    let weight = 0;
    if (rule.density) {
      const perK = hits.length / (chars / 1000);
      if (hits.length < (rule.density.countFrom || 2) || perK < rule.density.threshold) continue;
      weight = rule.w * (1 + Math.min(1, (perK / rule.density.threshold - 1)));
    } else {
      weight = rule.w * Math.min(hits.length, CAP);
    }
    weight *= SEV_SCALE[rule.sev] || 1;
    totalWeight += weight;
    issues.push({
      code: rule.code, category: rule.cat, severity: rule.sev, title: rule.title,
      hint: rule.hint, count: hits.length, weight: Number(weight.toFixed(2)),
      examples: hits.slice(0, 3).map((h) => ({ match: h.match.slice(0, 40), context: h.context.slice(0, 96) }))
    });
  }

  for (const si of structuralIssues(input, masked, sentences, stats)) {
    totalWeight += si.weight;
    issues.push(si);
  }

  // 密度分：每 1000 字符的加权命中量（短文本按 500 字符保底，避免几句套话直接打满），指数饱和映射到 0–100
  const density = totalWeight / (Math.max(chars, 500) / 1000);
  const score = Math.max(0, Math.min(100, Math.round(100 * (1 - Math.exp(-density / 24)))));
  const level = score >= 60 ? '重度 AI 味' : score >= 35 ? '中度 AI 味' : score >= 15 ? '轻度 AI 味' : '自然';

  const order = { high: 0, medium: 1, low: 2 };
  issues.sort((a, b) => (order[a.severity] - order[b.severity]) || (b.weight - a.weight));

  const maxIssues = Math.max(1, Math.min(60, Number(opts.maxIssues) || 18));
  const shown = issues.slice(0, maxIssues);
  const topFixes = [...issues].sort((a, b) => b.weight - a.weight).slice(0, 6).map((i) => ({
    code: i.code, title: i.title, count: i.count, hint: i.hint
  }));

  return {
    tool: 'deai_scan',
    language,
    chars: stats.chars,
    sentences: stats.sentences,
    score,
    level,
    density: Number(density.toFixed(2)),
    stats,
    issueCount: issues.length,
    shown: shown.length,
    issues: shown,
    topFixes,
    notes: [
      'score 0–100：0–14 自然，15–34 轻度，35–59 中度，≥60 重度；按每 1000 字符的加权命中密度指数映射，仅针对本规则库。',
      '代码块、行内代码、URL 与 Markdown 图片语法已屏蔽，不计入命中。',
      '规则是启发式：工程术语（如闭环控制、显著性）已做例外排除；被标出的词若属专业用法可忽略。',
      '扫描只是诊断，不是改写本身；改写后必须用 deai_verify 核对数字、单位、代码与引用未被丢失或改动。'
    ],
    truncated: raw.length > MAX_CHARS
  };
}
