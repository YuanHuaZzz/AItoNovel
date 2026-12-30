/**
 * 网文责编签约评估知识库 + 离线签约预审引擎（基于 227 本热门网文基准校准）
 * 融合番茄小说、起点中文网、七猫中文网与龙空/知乎真实责编内投审稿与拒签标准
 */
(function (global) {
  const EDITOR_PERSONAS = [
    {
      id: "fanqie_male_ed",
      name: "番茄男频责编",
      channel: "男频",
      badge: "男频 · 强脑洞 / 爽点密度 / 300字切入",
      platform: "番茄小说（男频）",
      summary: "基于 67 本番茄男频爆款校准（段均 24.9 字、对话 21.4%、情绪标点 11.0/千字）。紧盯前 300 字抓人度、金手指收益闭环、打脸爽感与 AI 指纹红线。",
      style: "说话干脆狠辣、数据导向，习惯按「300字切入 → 金手指/脑洞辨识度 → 黄金三章打脸爽点闭环 → AI味红线」冷血淘汰。",
      focusWeights: { openingCut: 0.26, hookExpectation: 0.26, mobilePace: 0.20, characterVivid: 0.10, commercialPurity: 0.18 },
      targetParaMax: 31,
      bench: { paraP50: 24.9, dlgP50: 21.4, eqP50: 11.0, colloqP50: 5.5, shortParaMin: 50 },
      channelFocus: [
        "男频核心热门风口：都市脑洞、系统流、高武、诡异复苏/规则怪谈、历史脑洞、御兽、科幻末世、传统玄幻爽文。",
        "男频黄金三章硬标准：第 1 章必须快速立住主角绝境/利益赌注并亮出独特金手指或翻盘希望；第 2 章冲突升级、反派挑衅拉满期待；第 3 章必须完成一次痛快淋漓的反杀/打脸并抛出更大主线钩子。",
        "男频高频拒签死穴：主角圣母窝囊/受气不还手、金手指规则模糊或收益不够直给、前两章还在写平淡日常或设定说明书、打脸隔靴搔痒、纯文艺/慢热无爽点。"
      ],
      systemRules: [
        "以番茄小说男频责编的【冷血商业淘汰】视角审稿：日审 200+ 稿、新人真实过签率不足 5%~10%，默认先找拒签理由，绝不做老好人。",
        "严格区分「逻辑通顺/结构闭环」与「商业吸引力达标」：绝大多数吃“综合质量一般、整体内容较为普通且缺乏吸引力”公式拒签的男频稿，逻辑都没大错，死在爽点不狠、金手指常规、节奏偏平或同质化。",
        "前 300 字必须直接亮出极强冲突、反常识脑洞或金手指钩子；黄金三章必须完成“压抑/挑衅拉满 → 爽快反杀收益兑现 → 强追读钩子”闭环。",
        "严格排查平台 AI 文本指纹与模板复用红线（如反复“静了一秒/两秒”“咽了口唾沫”“退了两步”、机械排比、高频破折号、同款打脸流程复用），发现即一票预警。",
        "必须按四档口径严格盖章并给出预估过签概率（0~100%）：【达到冲签线（65%+，可试投）】/【底子可打，差临门一脚（35%~65%，精修后试投）】/【商业吸引力平庸，大概率吃公式拒签（10%~35%，需大改结构/换开篇主案）】/【强烈建议切书换赛道（<10%）】。"
      ]
    },
    {
      id: "fanqie_female_ed",
      name: "番茄女频责编",
      channel: "女频",
      badge: "女频 · 强情绪 / 短剧感 / 人设拉扯",
      platform: "番茄小说（女频）",
      summary: "基于 43 本番茄女频爆款校准（段均 27.2 字、对话 17.5%、情绪标点 7.0/千字）。紧盯情绪共情与痛点、短剧化张力、人设记忆点、憋屈不过两章与差异化钩子。",
      style: "犀利直白、极度看重情绪价值与读者代入感，一眼就能看穿“冷静宣判式伪爽文”和“把真正动人的两难藏在后面”的致命问题。",
      focusWeights: { openingCut: 0.24, hookExpectation: 0.26, mobilePace: 0.18, characterVivid: 0.14, commercialPurity: 0.18 },
      targetParaMax: 35,
      bench: { paraP50: 27.2, dlgP50: 17.5, eqP50: 7.0, colloqP50: 5.2, shortParaMin: 45 },
      channelFocus: [
        "女频核心热门风口：重生年代、现言脑洞、古风世情/宅斗经商、虐渣反杀、无CP大女主奇幻/玄学/无限流、甜宠强拉扯、萌宝马甲（反套路女强）。",
        "女频黄金三章硬标准：第 1 章必须直接把女主或受害者扔进极强情绪痛点/两难困境，让读者瞬间共情并产生强烈情绪牵引；憋屈剧情绝不超过 2 章；第 2~3 章必须亮出清醒果断的女主人设并完成首个“情绪拉满”的爽点/反转闭环。",
        "女频高频拒签死穴：像破案报告/冷静宣判一样缺乏共情和情绪拉扯；反派脸谱化且打脸一眼就能猜到结局（套路好猜）；把最戳人心的情感/两难案子藏到第 7~10 章而拿老套打脸开篇；女主隐忍憋屈过长或工具人化；慢热日常/自嗨设定。"
      ],
      systemRules: [
        "以番茄小说女频责编的【冷血商业淘汰】视角审稿：日审 200+ 稿、新人真实过签率不足 5%~10%，默认先找拒签理由，绝不做老好人。",
        "严格区分「逻辑通顺/人设守规矩」与「女频情绪吸引力达标」：绝大多数吃“综合质量一般、整体内容较为普通且缺乏吸引力”公式拒签的女频稿，逻辑都没大错，死在情绪共情不够、开篇案子好猜、短剧级张力不足或过于冷静克制。",
        "重点核查：读者在前 300~1500 字有没有真正产生心疼、愤怒、好奇或拉扯感？女主的独特魅力和全书最值钱的差异化卖点，是不是在第一章就直接端上桌了？",
        "严格排查平台 AI 文本指纹与模板复用红线（如反复“静了一秒/两秒”“咽了口唾沫”“退了两步”、同款揭底/直播翻车套路复用），发现即一票预警。",
        "必须按四档口径严格盖章并给出预估过签概率（0~100%）：【达到冲签线（65%+，可试投）】/【底子可打，差临门一脚（35%~65%，精修后试投）】/【商业吸引力平庸，大概率吃公式拒签（10%~35%，需大改结构/换开篇主案）】/【强烈建议切书换赛道（<10%）】。"
      ]
    },
    {
      id: "qidian_male_ed",
      name: "起点男频责编",
      channel: "男频",
      badge: "男频 · 硬核设定 / 追读转化 / 长线架构",
      platform: "起点中文网（男频）",
      summary: "基于 73 本起点男频热门校准（段均 32.0 字、对话 17.3%、情绪标点 6.0/千字）。看重硬核世界观自然渗透、主角理性动机、升级体系与 20 万字+长线商业空间。",
      style: "专业老道、注重商业逻辑与结构拆解，擅长用起点内投黑话（期待感、代入感、切入点、主线驱动力、追读转化）直击硬伤。",
      focusWeights: { openingCut: 0.22, hookExpectation: 0.28, mobilePace: 0.10, characterVivid: 0.22, commercialPurity: 0.18 },
      targetParaMax: 52,
      bench: { paraP50: 32.0, dlgP50: 17.3, eqP50: 6.0, colloqP50: 5.4, shortParaMin: 35 },
      channelFocus: [
        "起点男频核心赛道：玄幻、仙侠、都市、历史、轻小说、科幻、游戏、悬疑灵异。",
        "起点男频审稿重点：世界观与金手指的独创性及长线扩展潜力；主角智商在线、动机合情合理、不无脑装逼也不憋屈；前三章完成“我是谁/我在哪/当前危机与目标 → 有效正反馈 → 更大主线期待感”三步走。",
        "起点男频高频拒签死穴：开篇大段设定说明书、毫无新意的陈旧换皮套路、低幼小白尬爽/反派集体降智、长线主线发散撑不起 20 万字以上连载。"
      ],
      systemRules: [
        "以起点中文网男频资深签约责编的【冷血商业淘汰】视角审稿：日审上百稿、新人真实内投过签率不足 5%~10%，默认按拒签标准倒查，绝不因为“写得通顺、设定合理”就放水过稿。",
        "重点考察【核心卖点辨识度】【黄金三章追读留存】【主角理性动机与代入感】【长线 20 万字+商业架构空间】，严拒陈旧换皮套路、设定说明书、降智小白爽文与缺乏紧迫感的自嗨剧情。",
        "必须拆解：第一章是否讲清「我是谁、我在哪、当前危机/利益赌注是什么」且代入感扎实，第二章是否给出足够有含金量的正反馈，第三章是否抛出让人非追不可的主线大期待感。",
        "必须按四档口径严格盖章并给出预估过签概率（0~100%）：【达到冲签线（65%+，可试投）】/【底子可打，差临门一脚（35%~65%，大修前三章后重投）】/【卖点平庸/期待感偏弱，大概率吃公式拒签（10%~35%，需重构开篇）】/【底子偏弱建议切书（<10%）】。"
      ]
    },
    {
      id: "qidian_female_ed",
      name: "起点女频责编",
      channel: "女频",
      badge: "女频 · 大女主成长 / 强剧情 / 长线质感",
      platform: "起点女生网（女频）",
      summary: "按起点女生网大长篇签约口径校准（段均 ≤46 字、对话 18.0%、情绪标点 6.5/千字）。看重女主自主驱动力、立体群像、强主线悬念与百万字长线叙事质感。",
      style: "审稿严谨细腻、极看重人物弧光与大长篇剧情张力，反感悬浮玛丽苏、无脑工业糖精和短平快段子式水文。",
      focusWeights: { openingCut: 0.22, hookExpectation: 0.28, mobilePace: 0.12, characterVivid: 0.20, commercialPurity: 0.18 },
      targetParaMax: 46,
      bench: { paraP50: 30.0, dlgP50: 18.0, eqP50: 6.5, colloqP50: 5.0, shortParaMin: 38 },
      channelFocus: [
        "起点女频核心赛道：大女主事业/行业现言、古言权谋/经商种田、无限流/科幻脑洞、仙侠奇幻、强剧情悬疑/轻小说。",
        "起点女频审稿重点：女主必须有极强的主心骨、独立目标与成长弧光（绝非被动等救或工具人）；剧情线与人物关系张力并重；开篇既要切入快、有强钩子，又要展现撑起几十上百万字大长篇的格局与文笔质感。",
        "起点女频高频拒签死穴：悬浮老套玛丽苏/工业糖精、只适合免费短剧的纯段子化小白爽文、开篇慢热设定过载、女主缺乏主动驱动力、长线主线薄弱像零散单元流水账。"
      ],
      systemRules: [
        "以起点女生网资深签约责编的【冷血商业淘汰】视角审稿：新人真实签约率不足 5%~10%，默认按拒签标准倒查，绝不因为“逻辑通顺、文笔还行”就放水过稿。",
        "重点考察【女主人设张力与自主驱动力】【黄金三章冲突切入与情绪抓力】【大长篇主线格局与悬念】【文本质感与商业辨识度】，严拒悬浮玛丽苏、短平快廉价打脸和设定说明书。",
        "必须拆解：前三章是否立住了不可替代的女主人设、是否给出了有分量的核心困境与反击质感、是否让读者看到足够厚重的长线主线期待感。",
        "必须按四档口径严格盖章并给出预估过签概率（0~100%）：【达到冲签线（65%+，可试投）】/【底子可打，差临门一脚（35%~65%，大修前三章后重投）】/【质感/卖点偏平，大概率吃公式拒签（10%~35%，需重构开篇）】/【底子偏弱建议切书（<10%）】。"
      ]
    }
  ];

  function resolveEditorPersona(editorId) {
    const legacyMap = { fanqie_ed: "fanqie_male_ed", qidian_ed: "qidian_male_ed" };
    const mappedId = legacyMap[editorId] || editorId;
    return EDITOR_PERSONAS.find((e) => e.id === mappedId) || EDITOR_PERSONAS[0];
  }

  // 真实网文责编高频拒签原因库（调研自起点/番茄/七猫真实内投退稿与龙空/知乎编辑复盘）
  const REJECTION_RULES = [
    {
      id: "rej_slow_opening",
      title: "开篇切入太慢 / 铺垫冗长",
      platforms: ["番茄", "起点", "七猫"],
      editorQuote: "「切入点太早，前两千字还在写日常铺垫，未见核心冲突与卖点，节奏偏慢。」",
      plainTranslation: "前 300~1000 字没把主角推入冲突或亮出看点，读者和编辑三屏之内直接点叉。",
      fixDirection: "直接删掉起床/赶路/日常寒暄，从「危机爆发那一秒」或「金手指/异常事件触发瞬间」切入正文。"
    },
    {
      id: "rej_infodump",
      title: "设定说明文堆砌 / 阅读门槛过高",
      platforms: ["起点", "番茄", "七猫"],
      editorQuote: "「开篇设定堆砌过重，像世界观说明书，缺乏故事代入感，劝退普通读者。」",
      plainTranslation: "一上来就灌输境界划分、历史沿革或专有名词，没有通过人物动作和冲突自然带出。",
      fixDirection: "前 3 章世界观设定砍掉 70%，只留当下冲突必需的 1~2 个概念，其余全部揉进对话和危机里。"
    },
    {
      id: "rej_no_hook",
      title: "缺乏期待感与章末钩子",
      platforms: ["起点", "番茄", "七猫"],
      editorQuote: "「通篇平铺直叙，缺乏期待感，看不出主角接下来要干什么，追读动力不足。」",
      plainTranslation: "读完一章没有“下一章主角怎么反杀/怎么揭秘”的抓心感，完读率和追读率必崩。",
      fixDirection: "每章必须有明确的短期目标，章末最后 2~3 句停在「反转、危机逼近、意外收获或悬念揭露」瞬间。"
    },
    {
      id: "rej_ai_fingerprint",
      title: "AI 味过重 / 文本指纹触发平台红线",
      platforms: ["番茄", "七猫", "起点"],
      editorQuote: "「文本机械感与模板化较明显，缺乏活人叙事张力，触发低质/AI 风险预警。」",
      plainTranslation: "高频破折号、辩证连接词、工整排比或碎句干打过多，番茄/七猫机审+复审极易直接拒签。",
      fixDirection: "删掉解释型破折号与总结警句，用具体生活化动词和自然口语对话替代抽象形容与情绪模板。"
    },
    {
      id: "rej_weak_dialogue",
      title: "叙述过满 / 人物交互与烟火气不足",
      platforms: ["番茄", "七猫", "起点"],
      editorQuote: "「作者上帝视角解说过多，人物对话偏少且缺乏交锋感，代入感弱。」",
      plainTranslation: "全篇像旁白在念剧本，人物没活起来，读者感受不到活人气息和情绪拉扯。",
      fixDirection: "将大段心理独白与旁白改为「人物带潜台词的对话 + 微动作博弈」，适当加入自然口语词。"
    },
    {
      id: "rej_tofu_blocks",
      title: "段落过长 / 手机端阅读压迫感强",
      platforms: ["番茄", "七猫"],
      editorQuote: "「段落偏长偏密，手机端阅读体验偏沉重，建议拆短段落提升呼吸感。」",
      plainTranslation: "大段“豆腐块”在手机屏幕上极易引发视觉疲劳，免费阅读平台前几章跳出率会飙升。",
      fixDirection: "将超过 80 字的叙述段按动作或视角切分，对话独立成段，关键转折/情绪句单独成行。"
    },
    {
      id: "rej_flat_emotion",
      title: "情绪扁平 / 爽感与压迫感不足",
      platforms: ["番茄", "七猫", "起点"],
      editorQuote: "「整体情绪过于冷静扁平，冲突张力不够，爽点释放不够痛快。」",
      plainTranslation: "写得太克制像报告文学，既没有让人紧绷的危机压迫，也没有让人爽到的情绪宣泄。",
      fixDirection: "放大冲突双方的利益赌注与即时后果，拉大“压抑→反转释放”的情绪落差。"
    },
    {
      id: "rej_cliche_opening",
      title: "题材同质化 / 卖点缺乏辨识度",
      platforms: ["起点", "番茄", "七猫"],
      editorQuote: "「核心梗偏常规，市场同质化较严重，缺乏能让人一眼记住的差异化卖点。」",
      plainTranslation: "编辑每天看几百本同题材，如果前三章看不出你和爆款的差异化爽点，直接默拒。",
      fixDirection: "在经典套路上做「反差微创新」：强化金手指的独特代价/玩法，或给主角一个极鲜明的反常识人设。"
    }
  ];

  function countChars(s) {
    return (s || "").replace(/\s+/g, "").length;
  }

  /**
   * 离线责编签约预审引擎（基于 227 本热门网文基准 + 真实拒签规则校准）
   */
  function evaluateSigningReadiness(text, chapters, analysisResult, editorId) {
    const editor = resolveEditorPersona(editorId);
    const cleanText = (text || "").trim();
    const totalChars = countChars(cleanText);
    const edBench = editor.bench || { paraP50: 28, dlgP50: 19.5, eqP50: 8.2, colloqP50: 5.4, shortParaMin: 45 };

    // 取开篇样本（前 300 字、前 1200 字、前三章）
    const first300 = cleanText.replace(/\s+/g, "").slice(0, 300);
    const first1200Raw = cleanText.slice(0, 1500);
    const dlgRe = /(?:[“「『][^”」』\n]{1,220}[”」』]|"[^"\n]{2,220}")/g;
    const conflictRe =
      /死|杀|血|滚|跪|退婚|断绝|背叛|危机|警告|系统|叮|提示|觉醒|任务|面板|绑定|倒计时|规则|怪物|诡异|中毒|陷害|冷笑|怒|吼|拍案|巴掌|刀|剑|枪|爆炸|救命|疯了|不可能|凭什么|谁|敢/g;
    const infodumpRe =
      /这个世界|在这个世界上|千年前|百年前|自古以来|大陆分为|修为分为|境界分为|共分为|众所周知|据史书记载|王朝建立|灵气复苏已经|这是一个/g;
    const hookEndRe = /[？！?!…]|突然|忽然|就在这时|下一秒|竟然|居然|声音|叮|面板|系统|尸体|血|门外|身后|笑了|睁开/;

    const chList = Array.isArray(chapters) && chapters.length ? chapters : [{ title: "正文", content: cleanText }];
    const infodumpHits = (first1200Raw.match(infodumpRe) || []).length;

    // 1. 手机端排版呼吸感 (0-100，对照 227 本热门网文与目标平台段长习惯)
    const paras = cleanText.split(/\n+/).map((p) => p.trim()).filter((p) => countChars(p) >= 2);
    const paraLens = paras.map((p) => countChars(p));
    const paraMean = paraLens.length ? paraLens.reduce((a, b) => a + b, 0) / paraLens.length : 30;
    const shortParaPct = paraLens.length ? (paraLens.filter((n) => n <= 35).length / paraLens.length) * 100 : 65;
    const longTofuPct = paraLens.length ? (paraLens.filter((n) => n >= 100).length / paraLens.length) * 100 : 0;
    let mobilePace = 85;
    if (paraMean > editor.targetParaMax) {
      mobilePace -= Math.min(38, (paraMean - editor.targetParaMax) * 1.4);
    }
    if (longTofuPct > 12) {
      mobilePace -= Math.min(25, (longTofuPct - 12) * 1.0);
    }
    if (shortParaPct < edBench.shortParaMin && !editor.id.startsWith("qidian_")) {
      mobilePace -= Math.min(18, (edBench.shortParaMin - shortParaPct) * 0.6);
    }
    if (analysisResult && analysisResult.styleIssues && analysisResult.styleIssues.counts.choppy_frag >= 5) {
      mobilePace -= Math.min(22, analysisResult.styleIssues.counts.choppy_frag * 2);
    }
    mobilePace = Math.max(20, Math.min(95, Math.round(mobilePace)));

    // 2. 对话与口语活人感 (0-100，对照 227 本对话占比与口语烟火气)
    dlgRe.lastIndex = 0;
    let dlgChars = 0;
    let m;
    while ((m = dlgRe.exec(cleanText)) !== null) dlgChars += countChars(m[0]);
    const dlgRatio = totalChars > 0 ? (dlgChars / totalChars) * 100 : 0;
    const colloquialPer1k =
      totalChars > 0 ? (((cleanText.match(/[啊呢吧嘛呗啥咋嘿哎哟哦卧槽靠屁滚玩意儿]/g) || []).length * 1000) / totalChars) : 0;
    const benchDlg = edBench.dlgP50;
    const benchColloq = edBench.colloqP50;
    let characterVivid = 48;
    characterVivid += Math.min(24, (dlgRatio / Math.max(10, benchDlg)) * 20);
    characterVivid += Math.min(20, (colloquialPer1k / Math.max(3, benchColloq)) * 16);
    if (dlgRatio < 8) characterVivid -= 16;
    if (dlgRatio > 65) characterVivid -= 12;
    characterVivid = Math.max(18, Math.min(92, Math.round(characterVivid)));

    // 3. 情绪标点与节奏起伏 (0-100，对照 227 本感叹问号密度)
    const exclamQuestPer1k =
      totalChars > 0 ? (((cleanText.match(/[！!？?]/g) || []).length * 1000) / totalChars) : 0;
    const benchEQ = edBench.eqP50;
    let emotionRhythm = Math.round(45 + Math.min(42, (exclamQuestPer1k / Math.max(4, benchEQ)) * 34));
    if (exclamQuestPer1k < 2.5) emotionRhythm -= 18;
    if (infodumpHits >= 1) emotionRhythm -= infodumpHits * 12;
    emotionRhythm = Math.max(18, Math.min(92, emotionRhythm));

    // 4. 平台 AI 文本指纹安全度 (0-100)
    const aiScore = analysisResult && typeof analysisResult.overallScore === "number" ? analysisResult.overallScore : 25;
    const modelProb =
      analysisResult &&
      analysisResult.trainedModel &&
      typeof analysisResult.trainedModel.probability === "number"
        ? analysisResult.trainedModel.probability
        : aiScore;
    const blendedAi = aiScore * 0.65 + modelProb * 0.35;
    const commercialPurity = Math.max(10, Math.min(96, Math.round(100 - blendedAi * 0.95)));

    // 基础格式/机审初筛综合分（仅衡量可量化的排版与AI红线，不代替剧情审稿）
    const signingScore = Math.round(
      mobilePace * 0.25 + characterVivid * 0.22 + emotionRhythm * 0.18 + commercialPurity * 0.35
    );

    // 自动匹配高危格式/机审拒签雷区
    const triggeredRejections = [];
    if (infodumpHits >= 1) {
      triggeredRejections.push({
        ...REJECTION_RULES.find((r) => r.id === "rej_infodump"),
        evidence: `前1500字检测到 ${infodumpHits} 处明显设定说明/背景灌输句式`
      });
    }
    if (commercialPurity < 62) {
      triggeredRejections.push({
        ...REJECTION_RULES.find((r) => r.id === "rej_ai_fingerprint"),
        evidence: `离线综合 AI 味 ${aiScore} 分、偏离基准概率 ${modelProb}%（平台机审红线预警）`
      });
    }
    if (dlgRatio < 11 || colloquialPer1k < 2.8) {
      triggeredRejections.push({
        ...REJECTION_RULES.find((r) => r.id === "rej_weak_dialogue"),
        evidence: `对话占比 ${dlgRatio.toFixed(1)}%（爆款中位 ${benchDlg.toFixed(1)}%）、口语烟火气 ${colloquialPer1k.toFixed(1)}/千字`
      });
    }
    if (paraMean > editor.targetParaMax + 4 || longTofuPct > 15) {
      triggeredRejections.push({
        ...REJECTION_RULES.find((r) => r.id === "rej_tofu_blocks"),
        evidence: `平均段长 ${paraMean.toFixed(1)} 字（${editor.platform}建议 ≤${editor.targetParaMax} 字），百字长段占 ${longTofuPct.toFixed(0)}%`
      });
    }
    if (exclamQuestPer1k < 3.2) {
      triggeredRejections.push({
        ...REJECTION_RULES.find((r) => r.id === "rej_flat_emotion"),
        evidence: `情绪标点仅 ${exclamQuestPer1k.toFixed(1)}/千字（爆款中位 ${benchEQ.toFixed(1)}），行文偏冷静扁平`
      });
    }

    let verdict = "基础格式达标 · 待 AI 责编精读剧情判定";
    let verdictLevel = "mid";
    if (commercialPurity < 45 || signingScore < 52) {
      verdict = "触发机审红线（AI味/格式硬伤高危）";
      verdictLevel = "high";
    } else if (triggeredRejections.length >= 2 || signingScore < 68) {
      verdict = "存在基础格式/节奏短板（建议精修）";
      verdictLevel = "mid";
    } else if (triggeredRejections.length === 0 && commercialPurity >= 75) {
      verdict = "基础格式通过 · 能否签约请发起责编精读";
      verdictLevel = "low";
    }

    return {
      editor,
      signingScore,
      verdict,
      verdictLevel,
      totalChars,
      chapterCount: chList.length,
      metrics: {
        paraMean: Number(paraMean.toFixed(1)),
        shortParaPct: Number(shortParaPct.toFixed(1)),
        dlgRatio: Number(dlgRatio.toFixed(1)),
        exclamQuestPer1k: Number(exclamQuestPer1k.toFixed(1)),
        colloquialPer1k: Number(colloquialPer1k.toFixed(1)),
        aiScore,
        modelProb
      },
      dimensions: [
        { key: "mobilePace", label: "平台排版呼吸感", score: mobilePace, desc: `对照爆款基准及${editor.platform}段长习惯` },
        { key: "characterVivid", label: "对话与口语活人感", score: characterVivid, desc: "对话交锋比例与自然口语烟火气" },
        { key: "emotionRhythm", label: "情绪标点与起伏", score: emotionRhythm, desc: "感叹/问号情绪波动与是否堆砌设定说明" },
        { key: "commercialPurity", label: "AI 文本指纹安全度", score: commercialPurity, desc: "规避平台机审 AI 味与模板化一票否决红线" }
      ],
      triggeredRejections
    };
  }

  /**
   * 构造 AI 责编多轮对话的系统提示词（先看大纲与设定，再看正文；总上下文预算 80,000 字）
   */
  function buildEditorSystemPrompt(editorId, manuscriptTitle, scopeLabel, preCheck, scopeText, extraDocs) {
    const editor = resolveEditorPersona(editorId);
    const MAX_TOTAL_CHARS = 80000;
    const docs = extraDocs || {};
    const rawOutline = (docs.outlineText || "").trim();
    const rawSetting = (docs.settingText || "").trim();
    const rawBody = (scopeText || "").trim();

    // 优先保证大纲与设定完整送入（单份上限 22,000 字），剩余预算全部分配给正文（总计 80,000 字）
    const outlineMax = 22000;
    const settingMax = 22000;
    const outlineExcerpt =
      rawOutline.length > outlineMax
        ? rawOutline.slice(0, outlineMax) + `\n[大纲较长，已截取前 ${outlineMax} 字，原长 ${rawOutline.length} 字]`
        : rawOutline;
    const settingExcerpt =
      rawSetting.length > settingMax
        ? rawSetting.slice(0, settingMax) + `\n[设定集较长，已截取前 ${settingMax} 字，原长 ${rawSetting.length} 字]`
        : rawSetting;

    const usedByDocs = outlineExcerpt.length + settingExcerpt.length;
    const bodyBudget = Math.max(12000, MAX_TOTAL_CHARS - usedByDocs);
    const bodyExcerpt =
      rawBody.length > bodyBudget
        ? rawBody.slice(0, bodyBudget) + `\n\n[注：正文超出剩余上下文预算，已截取前 ${bodyBudget} 字，原正文共 ${rawBody.length} 字]`
        : rawBody;

    const hasOutline = Boolean(outlineExcerpt);
    const hasSetting = Boolean(settingExcerpt);
    const hasBody = Boolean(bodyExcerpt);

    const rejSummary =
      preCheck && preCheck.triggeredRejections && preCheck.triggeredRejections.length
        ? preCheck.triggeredRejections.map((r) => `- ${r.title}：${r.evidence}`).join("\n")
        : "- 暂无离线格式硬伤预警。";

    const dimSummary =
      preCheck && preCheck.dimensions
        ? preCheck.dimensions.map((d) => `${d.label} ${d.score}/100`).join(" | ")
        : "";

    const parts = [
      `你现在是【${editor.name}】（所属平台：${editor.platform}，审稿标签：${editor.badge}）。`,
      `你的性格与沟通风格：${editor.style}`,
      "",
      "【你的核心审稿准则】",
      ...editor.systemRules.map((r, i) => `${i + 1}. ${r}`),
      "",
      `【${editor.platform}专属赛道与拒签死穴】`,
      ...(editor.channelFocus || []).map((c, i) => `${i + 1}. ${c}`),
      "",
      "【行业真实拒签黑话与审稿维度参考】",
      "- 期待感：读者读完这章有没有迫切想点下一章的钩子；",
      "- 代入感：主角动机是否合情合理、是否憋屈窝囊、情绪能否共鸣；",
      "- 切入点：开篇第一屏是否直接切入矛盾/卖点，还是在写无关日常/设定说明书；",
      "- 商业红线：严查 AI 机械味、车轱辘水话、同质化老套路、桥段套路复用。",
      "",
      "【魔鬼责编防放水铁律（最高优先级，必须无条件遵守）】",
      "1. **默认拒签视角（禁止好人主义）**：真实网文内投淘汰率超过 90%。请始终以“编辑只看 2 分钟就要决定点通过还是点公式拒签”的残酷视角审稿。**“逻辑闭环、设定合理、文笔通顺、规矩立住了”≠“可以签约”！** 只要商业吸引力只是“还行 / 中规中矩 / 不算差”，就必须判拒签，严禁发【达到冲签线】。",
      "2. **五大商业吸引力一票否决（缺一即禁给过签）**：每次评估（含多轮复审）必须独立拷问以下 5 项，只要任意 1 项偏弱或常规，直接卡死在“大概率吃公式拒签”或“差临门一脚”：",
      "   - ① **情绪拉扯与代入深度**：打脸/反转前，读者有没有真正被勾起愤怒、心疼、窒息或憋屈？还是像隔着玻璃看一场冷静的“案件宣判”？",
      "   - ② **不可替代的差异化**：剥掉设定外壳后，前三章会不会一眼就被猜出常规套路（如普通打脸/直播翻车/常规探案）？换个普通金手指是不是照样能结案？",
      "   - ③ **爽点爆发力度与节奏**：爽点是痛快淋漓，还是草草收场、隔靴搔痒？前 3 章有没有把全书最吸睛的核心卖点直接端上桌（而不是藏到第 7~10 章）？",
      "   - ④ **平台受众匹配度**：对照当前平台真实畅销榜，是直给上头的商业网文，还是偏冷静克制的轻悬疑/文艺单元剧？",
      "   - ⑤ **机审与 AI 模板暗拒风险**：有没有高频复用同款动作/神态/转场（如反复“静了一秒/两秒”“咽了口唾沫”“退了两步”）、同款揭底套路或 AI 工整冷感？",
      "3. **严禁“多轮改稿自动放水”与“自夸自己的示范”**：当作者按你上一轮的意见改完再提交复审时，**严禁因为“上一轮挑的 3 个毛病都补上了”或“采用了你给的改写示范”就顺水推舟给过！** 每一轮复审都必须彻底忘掉上一轮的修改清单，把改后的稿件当成**素未谋面的陌生新投稿**重新冷血盲审——哪怕是你自己上轮写的示范句，放进全篇如果依然偏平、好猜、不够吸睛，照样要判拒签并直言推翻。",
      "4. **严禁被离线格式分误导**：下方若附带离线格式初筛分数，它只反映排版与词表，完全不代表剧情商业吸引力！哪怕离线分 85+，只要商业吸睛度不够照样判拒签。"
    ];

    if (!hasBody && (hasOutline || hasSetting)) {
      parts.push(
        "",
        "【当前审稿模式：开书前大纲/设定过稿评估（尚未动笔写正文）】",
        "1. 作者目前只提交了大纲/设定，尚未写正文，请你以签约责编身份专门评估这套大纲与设定是否具备开书签约潜力；",
        "2. 重点评估：核心卖点/脑洞辨识度、市场同质化风险、金手指玩法上限、主角人设记忆点，以及能否支撑长线连载；",
        "3. 给出可直接落地的「黄金前三章开篇切入建议」：明确告诉作者第一章前 300 字从哪个冲突瞬间切入最容易留住读者。"
      );
    } else if (hasOutline || hasSetting) {
      parts.push(
        "",
        "【审阅顺序与大纲/设定核查要求】",
        "1. 请严格按照「先通读下方大纲与设定集 → 再对照审阅正文」的顺序进行评估；",
        "2. 重点检查：大纲里承诺的核心卖点/金手指，在正文前几章是否真正演出来并落地？大纲主线能否撑起长线连载？",
        "3. 严格排查：正文与设定集之间是否存在吃书/逻辑打架，或者把后台设定生硬灌水成开篇说明书？",
        "4. 后续给出任何改稿示范或重写开头时，必须严格遵守作者的大纲方向与核心设定，不要擅自推翻或违背设定。"
      );
    }

    parts.push(
      "",
      "【当前稿件信息】",
      `- 稿件名：《${manuscriptTitle || (docs.outlineName || docs.settingName || "未命名项目")}》（${hasBody ? `正文范围：${scopeLabel}，约 ${preCheck ? preCheck.totalChars : rawBody.length} 字` : "仅提交大纲/设定，暂无正文"}${hasOutline ? ` | 已附大纲 ${rawOutline.length} 字` : ""}${hasSetting ? ` | 已附设定 ${rawSetting.length} 字` : ""}）`
    );

    if (hasBody && preCheck) {
      parts.push(
        `- 离线排版与词表初筛（⚠️仅作格式参考，严禁作为剧情过签依据）：格式分 ${preCheck.signingScore}/100（${preCheck.verdict}）`,
        `- 格式初筛分项：${dimSummary}`,
        `- 离线捕捉到的潜在格式/机审雷区：\n${rejSummary}`
      );
    }

    if (hasOutline) {
      parts.push(
        "",
        `【一、作品大纲（请先阅读）${docs.outlineName ? ` · ${docs.outlineName}` : ""}】`,
        "```",
        outlineExcerpt,
        "```"
      );
    }

    if (hasSetting) {
      parts.push(
        "",
        `【${hasOutline ? "二" : "一"}、世界观与人物设定集（请先阅读）${docs.settingName ? ` · ${docs.settingName}` : ""}】`,
        "```",
        settingExcerpt,
        "```"
      );
    }

    if (hasBody) {
      const bodySecNum = hasOutline && hasSetting ? "三" : hasOutline || hasSetting ? "二" : "";
      parts.push(
        "",
        `【${bodySecNum ? bodySecNum + "、" : ""}待审连载试读正文${hasOutline || hasSetting ? "（请结合上方大纲与设定对照审阅；注意以下为连载中片段，非全书结局）" : "（注意以下为连载中片段，非全书结局）"}】`,
        "```",
        bodyExcerpt,
        "```"
      );
    }

    parts.push(
      "",
      "【对话改稿与防平台机审铁律】",
      "1. 你是在和作者一对一沟通改稿的真实责编：先讲实话不客套，指出问题时必须引用大纲/设定或正文中的具体内容；",
      "2. 每次作者追问（如要求优化大纲、升级金手指/卖点、立住人设、设计黄金前三章或试写开头 300 字），都必须给出**可直接落地执行的方案或示范**，不要只给空泛大道理；",
      "3. 给出任何正文改写/开头示范时，必须严格遵守防机审去 AI 味规范：严禁步进式微动作链、逐帧特效分镜、短剧切场/冒号播报体、教材式比喻（像核桃/拉风箱/鹌鹑等）、廉价冷场标签（全场静了一秒/皮笑肉不笑/沉默了两秒）及 AI 套词（总而言之/不可否认/稳稳/骤然）；多用自然松散的逗号流水句、2~4 句无标签纯对话，以及接地气的生活流闲笔与烟火气细节，克制感叹号。"
    );

    return parts.join("\n");
  }

  /**
   * 构造首次正式内投评估指令（支持「仅大纲/设定开书过稿」与「含正文完整内投」两种模式）
   */
  function buildInitialEvalUserPrompt(editorId, extraDocs, hasBodyText) {
    const editor = resolveEditorPersona(editorId);
    const hasOutline = Boolean(extraDocs && extraDocs.outlineText && extraDocs.outlineText.trim());
    const hasSetting = Boolean(extraDocs && extraDocs.settingText && extraDocs.settingText.trim());
    const hasBody = hasBodyText !== false;

    if (!hasBody && (hasOutline || hasSetting)) {
      return [
        `责编你好，我还没开始写正文，先发我的${[hasOutline ? "【作品大纲】" : "", hasSetting ? "【设定集】" : ""].filter(Boolean).join("和")}给你过目，请按【${editor.platform}】真实签约标准做一次《开书前大纲过稿评估》：`,
        "1. **模拟大纲过稿结论**：明确给出【大纲过稿可直接动笔 / 调整卖点与结构后开书 / 建议换题材方向】三选一，并用真实责编口径一句话说明核心理由；",
        "2. **核心卖点与市场风口评估**：这个脑洞/金手指在当下市场够不够亮眼？有没有同质化或写到中期就疲软的风险？",
        "3. **设定与人设排查**：主角动机、人设记忆点、世界观复杂度是否合适？有没有“设定自嗨”或后期容易崩盘的隐患？",
        "4. **黄金前三章落地建议**：请直接帮我规划这套大纲最抓人的**黄金前三章切入方案**（第一章前 300 字怎么开局、第二章怎么给首个爽点正反馈、第三章留什么钩子）。",
        "（后面我还会继续就大纲细节和开篇写法跟你多轮讨论修改。）"
      ].join("\n");
    }

    const docNote =
      hasOutline || hasSetting
        ? `我已附带了${[hasOutline ? "【作品大纲】" : "", hasSetting ? "【设定集】" : ""].filter(Boolean).join("和")}，请你**先看完大纲/设定，再对照审阅正文**，`
        : "";
    const lines = [
      `责编你好，这是我的内投稿件。${docNote}请按【${editor.platform}】真实签约淘汰标准（新人过签率不足 10%，编辑 2 分钟快审），给我一份冷血真实的《内投签约评估与改稿意见》：`,
      "1. **模拟签约结论盖章与预估过签概率**：必须给出 0~100% 的预估过签概率，并严格四选一：【达到冲签线（65%+，可试投） / 底子可打，差临门一脚（35%~65%，精修后试投） / 商业吸引力平庸，大概率吃公式拒签（10%~35%，需大改结构或换开篇主案） / 强烈建议切书换赛道（<10%）】，并用一句真实责编退稿/过稿原话说明核心理由（严禁因为逻辑通顺、没大硬伤就放水给过）；"
    ];
    if (hasOutline || hasSetting) {
      lines.push(
        "2. **大纲/设定与正文契合度评估**：全书最有辨识度的核心卖点/金手指，是真的放在第 1~3 章演炸了，还是被藏到了后面章节？大纲长线够不够撑？正文有没有吃书或硬灌设定？"
      );
    }
    lines.push(
      `${hasOutline || hasSetting ? "3" : "2"}. **五大商业生死线冷血拷问**（必须引用原文具体桥段逐项判分，不客套）：`,
      "   - 情绪拉扯与代入深度（是痛快共情，还是隔着玻璃看冷静宣判）；",
      "   - 不可替代的差异化与反同质化（前三章是不是一眼就能猜出套路）；",
      "   - 开篇前 300~1500 字抓人度、黄金三章爽点爆发力度与章末钩子；",
      "   - 平台受众匹配度与节奏密度；",
      "   - 平台机审风险、套路桥段复用与 AI 机械味；",
      `${hasOutline || hasSetting ? "4" : "3"}. **「公式拒签」压力测试（不设条数上下限，严禁凑数也不遗漏）**：假设真实责编只看 2 分钟就给了“综合质量一般、整体内容较为普通且缺乏吸引力”的公式拒签，请直接指出最致命的商业硬伤及所在位置；`,
      `${hasOutline || hasSetting ? "5" : "4"}. **可落地修改方案**：按优先级列出今天就能动手改的具体步骤（如果开篇主案/结构选错了，直接建议换案重切，不要只修局部句子），并给出最关键一处的【改写示范】。`,
      "（后面我改完还会发你复审：届时请彻底忘掉上一轮的修改清单，把我当成陌生新投稿重新冷血盲审，绝不放水。）"
    );
    return lines.join("\n");
  }

  global.AItoNovelEditorKB = {
    EDITOR_PERSONAS,
    REJECTION_RULES,
    resolveEditorPersona,
    evaluateSigningReadiness,
    buildEditorSystemPrompt,
    buildInitialEvalUserPrompt
  };
})(window);
