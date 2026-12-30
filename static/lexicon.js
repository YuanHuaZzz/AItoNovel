/**
 * 网文 AI 味词库（基于起点 / 番茄 / 七猫 / 晋江 / 龙空社区 + 72万字 DeepSeek/Gemini 实测语料校准）
 * 支持用户在前端自定义增删，数据持久化于 localStorage
 */
(function (global) {
  const STORAGE_KEY = "aitonovel_custom_lexicon_v1";

  const CATEGORIES = {
    cliche_word: {
      id: "cliche_word",
      label: "高频 AI 口癖/副词",
      color: "#d97706",
      bg: "rgba(245, 158, 11, 0.22)",
      desc: "AI 极高频黏性副词与过渡口癖，过多会削弱力量感与烟火气"
    },
    body_scene: {
      id: "body_scene",
      label: "生理/氛围套话",
      color: "#dc2626",
      bg: "rgba(239, 68, 68, 0.20)",
      desc: "实测网文零频/高危套语（瞳孔骤缩、空气凝固等），建议改写为具体动作与物理细节"
    },
    ai_pattern: {
      id: "ai_pattern",
      label: "辩证/翻译腔句式",
      color: "#7c3aed",
      bg: "rgba(139, 92, 246, 0.20)",
      desc: "议论文对称句、AI 翻译腔、机械总结升华及正文自指章号等高危病征"
    },
    emotion_template: {
      id: "emotion_template",
      label: "情绪/动作模板",
      color: "#0284c7",
      bg: "rgba(14, 165, 233, 0.20)",
      desc: "“闪过一丝XX”“像……一样”等高频微表情、比喻过载与抽象情绪贴标签模板"
    }
  };

  const DEFAULT_LEXICON = [
    // 一、高频 AI 口癖与虚浮副词（结合 72 万字 DeepSeek/Gemini 实测高频项）
    { id: "w_wenwen", term: "稳稳", category: "cliche_word", weight: 2.3, isRegex: false, note: "AI 极高频松弛感副词，改写：直接写动作落点或删掉" },
    { id: "w_xiangshi", term: "像是", category: "cliche_word", weight: 0.6, isRegex: false, note: "高频比喻起手词，单段出现多次时易显 AI 味" },
    { id: "w_wusheng", term: "无声", category: "cliche_word", weight: 0.6, isRegex: false, note: "高频修饰词，高密度出现时建议改写具体细节" },
    { id: "w_jinjiezhe", term: "紧接着", category: "cliche_word", weight: 1.8, isRegex: false, note: "实测高频流水账连接词(1.46/万字)，改写：直接切下一个动作" },
    { id: "w_zhouran", term: "骤然", category: "cliche_word", weight: 2.1, isRegex: false, note: "AI 最爱强转折书面副词，改写：用短句节奏制造突变" },
    { id: "w_douran", term: "陡然", category: "cliche_word", weight: 1.8, isRegex: false, note: "高频书面转折词，改写：直接呈现突变结果" },
    { id: "w_mengran", term: "猛然", category: "cliche_word", weight: 1.5, isRegex: false, note: "高频突兀动作副词" },
    { id: "w_weiwei", term: "微微", category: "cliche_word", weight: 0.9, isRegex: false, note: "高频程度副词，单章密集出现会削弱动作力度" },
    { id: "w_yisi", term: "一丝", category: "cliche_word", weight: 2.1, isRegex: false, note: "实测高频(2.69/万字)，情绪碎片化重灾区" },
    { id: "w_yimo", term: "一抹", category: "cliche_word", weight: 2.0, isRegex: false, note: "实测高频(0.88/万字)，常见于“一抹浅笑/弧度”" },
    { id: "w_buyoude", term: "不由得", category: "cliche_word", weight: 2.0, isRegex: false, note: "AI 心理/反应过渡废词，直接写反应动作" },
    { id: "w_jinbuzhu", term: "禁不住", category: "cliche_word", weight: 1.6, isRegex: false, note: "同“不由得”，容易拖慢节奏" },
    { id: "w_fangfu", term: "仿佛", category: "cliche_word", weight: 0.7, isRegex: false, note: "高频泛化比喻词，控制单章密度" },
    { id: "w_huangruo", term: "恍若", category: "cliche_word", weight: 1.7, isRegex: false, note: "高频书面比喻词" },
    { id: "w_wanru", term: "宛如", category: "cliche_word", weight: 1.7, isRegex: false, note: "AI 高频陈旧比喻词" },
    { id: "w_weibukecha", term: "微不可察", category: "cliche_word", weight: 2.6, isRegex: false, note: "AI 微表情头号偷懒词，改写：眼皮跳了一下/手指停了半拍" },
    { id: "w_huanhuan", term: "缓缓", category: "cliche_word", weight: 0.9, isRegex: false, note: "0.5 倍速慢动作高频词，密集出现时建议删除" },
    { id: "w_qiaoran", term: "悄然", category: "cliche_word", weight: 1.9, isRegex: false, note: "零频套语：悄悄做事的人不需要“悄然”" },
    { id: "w_qiaowushengxi", term: "悄无声息", category: "cliche_word", weight: 1.8, isRegex: false, note: "高频虚浮状态词" },
    { id: "w_jianjian", term: "渐渐", category: "cliche_word", weight: 1.3, isRegex: false, note: "易导致节奏软绵" },
    { id: "w_heran", term: "赫然", category: "cliche_word", weight: 1.8, isRegex: false, note: "AI 揭示画面高频词" },
    { id: "w_moming", term: "莫名", category: "cliche_word", weight: 1.8, isRegex: false, note: "偷懒跳过情绪原因，直接写出具体情绪" },
    { id: "w_mouzhong", term: "某种", category: "cliche_word", weight: 1.9, isRegex: false, note: "AI 翻译腔模糊限定词" },
    { id: "w_jifen", term: "几分", category: "cliche_word", weight: 1.5, isRegex: false, note: "实测高频模糊程度词(1.60/万字)" },
    { id: "w_xiayishi", term: "下意识", category: "cliche_word", weight: 1.8, isRegex: false, note: "动作反应偷懒黏合剂" },
    { id: "w_dunledun", term: "顿了顿", category: "cliche_word", weight: 1.7, isRegex: false, note: "实测高频 AI 对白垫词(0.59/万字)，改用具体动作停顿" },
    { id: "w_huayin", term: "话音未落", category: "cliche_word", weight: 1.7, isRegex: false, note: "高频机械衔接词，易显打脸流水线感" },
    { id: "w_huayin2", term: "话音刚落", category: "cliche_word", weight: 1.6, isRegex: false, note: "同“话音未落”" },
    { id: "w_yinyin", term: "隐隐", category: "cliche_word", weight: 0.6, isRegex: false, note: "模糊感受副词" },
    { id: "w_dandan", term: "淡淡", category: "cliche_word", weight: 1.5, isRegex: false, note: "高冷装逼模板高频词" },
    { id: "w_budongshengse", term: "不动声色", category: "cliche_word", weight: 1.7, isRegex: false, note: "写城府偷懒词，改写具体克制动作" },
    { id: "w_bujinbuman", term: "不紧不慢", category: "cliche_word", weight: 1.6, isRegex: false, note: "高频装逼节奏套词" },
    { id: "w_yiziyidun", term: "一字一顿", category: "cliche_word", weight: 1.8, isRegex: false, note: "AI 放狠话高频台词标签" },
    { id: "w_raoyouxingqu", term: "饶有兴趣", category: "cliche_word", weight: 2.2, isRegex: false, note: "AI 反派/大佬高频神态词" },
    { id: "w_buzhuohenji", term: "不着痕迹", category: "cliche_word", weight: 2.0, isRegex: false, note: "AI 描写城府高频套词" },
    { id: "w_yiweishenchang", term: "意味深长", category: "cliche_word", weight: 2.2, isRegex: false, note: "删掉，让台词本身有潜台词" },
    { id: "w_qiaodao", term: "恰到好处", category: "cliche_word", weight: 1.9, isRegex: false, note: "AI 精准控场高频评价词" },
    { id: "w_kancheng", term: "堪称", category: "cliche_word", weight: 1.9, isRegex: false, note: "空泛拔高评价词，删去无独立内容的赞美" },

    // 二、生理/微表情/氛围套话（含实测零频套语与替换建议）
    { id: "b_tongkong", term: "瞳孔骤缩", category: "body_scene", weight: 3.0, isRegex: false, note: "网文 AI 味头号地标词 → 改写：往后仰了一下/手里东西滑了" },
    { id: "b_tongkong2", term: "瞳孔微缩", category: "body_scene", weight: 2.7, isRegex: false, note: "同“瞳孔骤缩”变体" },
    { id: "b_tongkong3", term: "瞳孔地震", category: "body_scene", weight: 2.5, isRegex: false, note: "零频套语 → 改写：低头盯了三秒才抬眼" },
    { id: "b_kongqi", term: "空气仿佛凝固", category: "body_scene", weight: 3.0, isRegex: false, note: "AI 对峙三件套 → 改写：写一个具体静止的物件或声音" },
    { id: "b_kongjian", term: "空间仿佛凝固", category: "body_scene", weight: 2.8, isRegex: false, note: "空气凝固变体" },
    { id: "b_shijian", term: "时间仿佛静止", category: "body_scene", weight: 2.7, isRegex: false, note: "AI 氛围偷懒句" },
    { id: "b_shijian2", term: "时间仿佛凝固", category: "body_scene", weight: 2.7, isRegex: false, note: "零频套语，删去并写具体停顿" },
    { id: "b_liangqi", term: "倒吸一口凉气", category: "body_scene", weight: 2.6, isRegex: false, note: "龙套震惊三件套，改写为个体化反应" },
    { id: "b_lengqi", term: "倒抽一口冷气", category: "body_scene", weight: 2.4, isRegex: false, note: "同“倒吸一口凉气”" },
    { id: "b_houjie", term: "喉结滚动", category: "body_scene", weight: 2.2, isRegex: false, note: "高频生理紧张模板" },
    { id: "b_zuijiao", term: "嘴角微微上扬", category: "body_scene", weight: 2.6, isRegex: false, note: "高频装逼微表情 → 改写：笑了一下/扯了扯嘴角" },
    { id: "b_qianxiao", term: "一抹浅笑", category: "body_scene", weight: 2.5, isRegex: false, note: "零频套语 → 改写：她笑了一下" },
    { id: "b_kuxiao", term: "一丝苦笑", category: "body_scene", weight: 2.4, isRegex: false, note: "零频套语 → 改写：嘴角往下拉了一下" },
    { id: "b_mouguang", term: "眸光一闪", category: "body_scene", weight: 2.2, isRegex: false, note: "高频眼神套词" },
    { id: "b_meitou", term: "眉头微皱", category: "body_scene", weight: 2.0, isRegex: false, note: "高频皱眉套词" },
    { id: "b_meitou2", term: "眉头微微一皱", category: "body_scene", weight: 2.5, isRegex: false, note: "微微+皱眉叠加态" },
    { id: "b_xintou", term: "心头一震", category: "body_scene", weight: 2.1, isRegex: false, note: "高频震惊心理套词 → 改写生理/动作反应" },
    { id: "b_xintou2", term: "心头一颤", category: "body_scene", weight: 2.1, isRegex: false, note: "零频套语 → 改写：话说到一半停了" },
    { id: "b_xinlin", term: "心中一凛", category: "body_scene", weight: 2.1, isRegex: false, note: "高频警觉心理套词" },
    { id: "b_xinchen", term: "心猛地一沉", category: "body_scene", weight: 2.2, isRegex: false, note: "零频套语 → 改写：胃里一空/手指发凉" },
    { id: "b_yongshang", term: "涌上心口", category: "body_scene", weight: 2.2, isRegex: false, note: "零频套语 → 改写具体生理感：眼眶先热" },
    { id: "b_tuihou", term: "退后了半步", category: "body_scene", weight: 2.0, isRegex: false, note: "AI 高频精准距离套词" },
    { id: "b_shenxi", term: "深吸一口气", category: "body_scene", weight: 0.8, isRegex: false, note: "高频平复情绪动作，注意勿反复复用" },
    { id: "b_zhuoqi", term: "吐出一口浊气", category: "body_scene", weight: 2.0, isRegex: false, note: "玄幻/都市高频 AI 收尾动作" },
    { id: "b_sangyin", term: "嗓音低沉", category: "body_scene", weight: 2.0, isRegex: false, note: "零频套语 → 直接写台词与音量状态" },
    { id: "b_zhijie", term: "指节分明", category: "body_scene", weight: 2.1, isRegex: false, note: "零频套语 → 写手指正在做什么动作" },
    { id: "b_lunkuo", term: "轮廓分明", category: "body_scene", weight: 2.0, isRegex: false, note: "零频套语 → 写具体外貌特征" },
    { id: "b_siji", term: "死一般的寂静", category: "body_scene", weight: 2.5, isRegex: false, note: "高频冷场套话" },
    { id: "b_siji2", term: "死寂", category: "body_scene", weight: 1.6, isRegex: false, note: "实测高频(0.56/万字)，注意控制密度" },
    { id: "b_zhixi", term: "令人窒息", category: "body_scene", weight: 2.1, isRegex: false, note: "高频压迫感套话" },
    { id: "b_wuwei", term: "五味杂陈", category: "body_scene", weight: 2.4, isRegex: false, note: "直接贴情绪标签 → 改写身体反应：筷子放下了" },
    { id: "b_baigan", term: "百感交集", category: "body_scene", weight: 2.4, isRegex: false, note: "删掉，或只留一种最锋利的情绪" },
    { id: "b_nanyi", term: "难以言喻", category: "body_scene", weight: 2.3, isRegex: false, note: "写不出具体感受的偷懒词" },
    { id: "b_yanshenfuza", term: "眼神复杂", category: "body_scene", weight: 2.4, isRegex: false, note: "AI 高频情绪偷懒词，直接写他在看什么、怎么躲" },
    { id: "b_mingyun", term: "命运的齿轮", category: "body_scene", weight: 3.0, isRegex: false, note: "AI 史诗拔高重灾区，建议直接删" },
    { id: "b_yeserumo", term: "夜色如墨", category: "body_scene", weight: 2.3, isRegex: false, note: "AI 开篇八股景物起手式" },
    { id: "b_shensui", term: "深邃", category: "body_scene", weight: 1.7, isRegex: false, note: "AI 形容眼神高频词" },
    { id: "b_jiaozhi", term: "交织", category: "body_scene", weight: 1.8, isRegex: false, note: "情绪/光影高频 AI 动词" },
    { id: "b_miman", term: "弥漫", category: "body_scene", weight: 1.8, isRegex: false, note: "氛围描写高频 AI 动词" },
    { id: "b_bolan", term: "波澜", category: "body_scene", weight: 1.7, isRegex: false, note: "AI 高频心理套词（毫无波澜/泛起波澜）" },
    { id: "b_lianyi", term: "涟漪", category: "body_scene", weight: 1.8, isRegex: false, note: "AI 高频心理套词（泛起一丝涟漪）" },

    // 三、AI 辩证/翻译腔/说明文句式（正则）
    {
      id: "p_bushi_ershi",
      term: "不是……而是……",
      pattern: "不是[^。！？!?\\n]{1,26}而是",
      category: "ai_pattern",
      weight: 3.0,
      isRegex: true,
      note: "大模型头号辩证对比句式，只保留有强信息量的对比，其余直接陈述"
    },
    {
      id: "p_yuqishuo",
      term: "与其说……不如说……",
      pattern: "与其说[^。！？!?\\n]{1,26}不如说",
      category: "ai_pattern",
      weight: 3.0,
      isRegex: true,
      note: "议论文/高考作文式过渡句，极易出戏"
    },
    {
      id: "p_meiyou_zhishi",
      term: "没有……，只是……",
      pattern: "没有[^。！？!?\\n]{1,20}[，,]只是",
      category: "ai_pattern",
      weight: 2.3,
      isRegex: true,
      note: "AI 高频否定转折模板，注意控制频次"
    },
    {
      id: "p_bujin_geng",
      term: "不仅……更/就连……",
      pattern: "不仅[^。！？!?\\n]{1,24}(?:更是?|而且|就连)",
      category: "ai_pattern",
      weight: 2.4,
      isRegex: true,
      note: "工整递进排比，易显说明文腔"
    },
    {
      id: "p_jinxing",
      term: "进行 + 动词（公文/翻译腔）",
      pattern: "进行(?:了)?[\\u4e00-\\u9fa5]{2,4}",
      category: "ai_pattern",
      weight: 2.2,
      isRegex: true,
      note: "典型 AI 公文/翻译腔，换成直接动作描写"
    },
    {
      id: "p_mech_trans",
      term: "机械议论/空泛升华词",
      pattern: "值得一提的是|换句话说|归根结底|说到底|不可否认|毫无疑问|毋庸置疑|某种意义上|令人意想不到的是|然而这一切才刚刚开始|仿佛在诉说着|从这一刻起|一切尽在不言中|构成了一幅|本质上|不言而喻",
      category: "ai_pattern",
      weight: 2.9,
      isRegex: true,
      note: "典型 AI 旁白总结与强行拔高，网文应停在动作/画面上"
    },
    {
      id: "p_chapter_leak",
      term: "正文泄漏章号自指（AI长篇常见Bug）",
      pattern: "(?:第[零一二三四五六七八九十百千万0-9]{1,5}章|[一二三四五六七八九十百千万]{2,5}章)(?:里|中|的|那个|提过|说过)",
      category: "ai_pattern",
      weight: 3.5,
      isRegex: true,
      note: "作者/大纲视角泄漏进正文，成稿必须清除！"
    },
    {
      id: "p_inverted_cond",
      term: "AI 倒装前提/条件起手（前提是，/代价是，……）",
      pattern: "(?:^|[。！？!?\\n])(?:前提是|代价是|问题是|区别在于|坏消息是|好消息是|唯一的问题是)[，,：:]",
      category: "ai_pattern",
      weight: 2.3,
      isRegex: true,
      note: "典型 AI 抖机灵倒装断句起手式，过多会显生硬说书腔，建议融入正常顺叙"
    },
    {
      id: "p_bushi_shi",
      term: "不是……，是…… / 不在……，在……",
      pattern: "(?:不是|不在)[^。！？!?\\n]{1,18}[，,](?:是|在)",
      category: "ai_pattern",
      weight: 2.6,
      isRegex: true,
      note: "AI 经典隐形对比句式（“不是……而是……”的省略变体），过多会显机械端着"
    },
    {
      id: "p_semicolon",
      term: "正文分号「；」（AI工整对偶指纹）",
      pattern: "；",
      category: "ai_pattern",
      weight: 1.5,
      isRegex: true,
      note: "大模型极爱在叙事和对话里用分号做工整排比对偶，网文白话建议改逗号或句号"
    },
    {
      id: "p_emdash",
      term: "句中解释破折号「——」（AI高频指纹）",
      pattern: "[\\u4e00-\\u9fa5]——[\\u4e00-\\u9fa5“「『【]",
      category: "ai_pattern",
      weight: 2.2,
      isRegex: true,
      note: "AI 极爱在句中用“——”做补充解释/点评尾缀（不误伤“叮咚——”拟声词），建议改为逗号、句号或直接断句"
    },
    {
      id: "p_zheyike",
      term: "这一刻，……",
      pattern: "这一刻[，,]",
      category: "ai_pattern",
      weight: 2.0,
      isRegex: true,
      note: "AI 强行拔高情绪的高频起手式"
    },
    {
      id: "p_script_cut",
      term: "短剧分镜切场 / 时间播报（高危防机审）",
      pattern: "(?:画面|镜头)(?:一转|切到|拉近|拉远|给到)|次日(?:上午|下午|清晨|傍晚)[零一二三四五六七八九十0-9]{1,3}点",
      category: "ai_pattern",
      weight: 2.6,
      isRegex: true,
      note: "短剧剧本式切镜与报时极易触发平台机审，建议改为自然生活场景过渡"
    },
    {
      id: "p_step_chain",
      term: "步进式微动作连接（先是……随后……）",
      pattern: "先是[^。！？!?\\n]{2,18}[，,]随后[^。！？!?\\n]{2,18}|随后[^。！？!?\\n]{2,18}[，,]紧接着",
      category: "ai_pattern",
      weight: 2.6,
      isRegex: true,
      note: "实测极易触发 AI 检测标红的步进式动作链，建议打断步骤、直接写结果或用对话带过"
    },

    // 四、情绪/动作模板（正则）
    {
      id: "e_textbook_simile",
      term: "教材式高频比喻（像核桃/拉风箱/苦瓜/鹌鹑等）",
      pattern: "(?:细|小|红|绿|白|哑|亮|抖|软|薄|瘪)得?(?:像|如|似|跟)(?:蚊子|鹌鹑|核桃|苦瓜|灯泡|拉风箱|筛子|薄饼|海绵蛋糕|断了线的风筝)",
      category: "emotion_template",
      weight: 2.7,
      isRegex: true,
      note: "实测大模型最高概率比喻模板，极易拉高机审 AI 率，建议删掉比喻直接白描"
    },
    {
      id: "e_cheap_pause",
      term: "廉价冷场/神态标签（静了一秒/皮笑肉不笑等）",
      pattern: "(?:全场|现场|屋里|门外|直播间)[^。！？!?\\n]{0,6}静了(?:一秒|两秒|一拍|半秒|一瞬)|沉默了(?:一|两|三)秒|动作一顿|皮笑肉不笑|眼皮都(?:没|懒得)抬",
      category: "emotion_template",
      weight: 2.2,
      isRegex: true,
      note: "高频 AI 动作神态标签，建议直接进入无标签纯对话或自然反应"
    },
    {
      id: "e_shanguo",
      term: "闪过/带着一丝+情绪",
      pattern: "(?:闪过|掠过|泛起|流露出|带着|夹杂着|浮现出?)(?:一丝|一抹|几分|些许)[\\u4e00-\\u9fa5]{1,5}",
      category: "emotion_template",
      weight: 2.6,
      isRegex: true,
      note: "实测高频(1.01/万字)微情绪描写流水线模板"
    },
    {
      id: "e_zuijiao_tpl",
      term: "嘴角/唇角勾起弧度模板",
      pattern: "(?:嘴角|唇角)(?:微微|轻轻|缓缓)?(?:上扬|勾起|扬起|扯出)[\\u4e00-\\u9fa5]{0,6}",
      category: "emotion_template",
      weight: 2.4,
      isRegex: true,
      note: "高频微表情动作模板"
    },
    {
      id: "e_kongqi_tpl",
      term: "空气/四周弥漫/陷入模板",
      pattern: "(?:空气中?|四周|周遭|气氛)(?:仿佛|似乎|瞬间|骤然)?(?:弥漫着|充斥着|陷入了?|变得)[\\u4e00-\\u9fa5]{2,8}",
      category: "emotion_template",
      weight: 2.5,
      isRegex: true,
      note: "用抽象氛围词代替具体环境细节"
    },
    {
      id: "e_gandao_tpl",
      term: "感到/觉得一阵+情绪（直接贴标签）",
      pattern: "(?:感到|觉得|意识到)(?:一阵|一股|一种|莫名的?)[\\u4e00-\\u9fa5]{2,6}",
      category: "emotion_template",
      weight: 2.3,
      isRegex: true,
      note: "上帝视角直接告知情绪，建议改写为身体反应"
    },
    {
      id: "e_xiang_yiyang",
      term: "像/仿佛……一样/般（高频比喻模板）",
      pattern: "(?:像|仿佛|宛如|犹如)[^。！？!?\\n，,]{1,12}(?:一样|一般|似的|般)",
      category: "emotion_template",
      weight: 1.7,
      isRegex: true,
      note: "实测高频(1.18/万字)，注意防止单段比喻过载"
    },
    {
      id: "e_muguang_luozai",
      term: "目光/视线落在模板",
      pattern: "(?:目光|视线)(?:缓缓|稳稳|静静|微微|再次)?落在",
      category: "emotion_template",
      weight: 1.9,
      isRegex: true,
      note: "高频镜头移焦套语，改写为角色直接看/盯的动作"
    }
  ];

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.customItems) && Array.isArray(parsed.disabledIds)) {
          return parsed;
        }
      }
    } catch (_) {}
    return { customItems: [], disabledIds: [] };
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function getActiveLexicon() {
    const state = loadState();
    const disabledSet = new Set(state.disabledIds);
    const defaults = DEFAULT_LEXICON.filter((item) => !disabledSet.has(item.id));
    const customs = state.customItems.filter((item) => !disabledSet.has(item.id));
    return [...defaults, ...customs];
  }

  function getAllLexiconWithStatus() {
    const state = loadState();
    const disabledSet = new Set(state.disabledIds);
    return [
      ...DEFAULT_LEXICON.map((item) => ({ ...item, isCustom: false, enabled: !disabledSet.has(item.id) })),
      ...state.customItems.map((item) => ({ ...item, isCustom: true, enabled: !disabledSet.has(item.id) }))
    ];
  }

  function addCustomTerm({ term, category, weight = 2.0, isRegex = false, note = "用户自定义词条" }) {
    const clean = (term || "").trim();
    if (!clean) throw new Error("词条不能为空");
    if (isRegex) {
      new RegExp(clean, "g");
    }
    const state = loadState();
    const id = "custom_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    const item = {
      id,
      term: clean,
      pattern: isRegex ? clean : undefined,
      category: CATEGORIES[category] ? category : "cliche_word",
      weight: Number(weight) || 2.0,
      isRegex: Boolean(isRegex),
      note: (note || "用户自定义词条").trim()
    };
    state.customItems.unshift(item);
    saveState(state);
    return item;
  }

  function toggleTermEnabled(id) {
    const state = loadState();
    const idx = state.disabledIds.indexOf(id);
    if (idx >= 0) {
      state.disabledIds.splice(idx, 1);
    } else {
      state.disabledIds.push(id);
    }
    saveState(state);
  }

  function deleteCustomTerm(id) {
    const state = loadState();
    state.customItems = state.customItems.filter((item) => item.id !== id);
    state.disabledIds = state.disabledIds.filter((d) => d !== id);
    saveState(state);
  }

  function resetLexicon() {
    saveState({ customItems: [], disabledIds: [] });
  }

  global.AItoNovelLexicon = {
    CATEGORIES,
    DEFAULT_LEXICON,
    getActiveLexicon,
    getAllLexiconWithStatus,
    addCustomTerm,
    toggleTermEnabled,
    deleteCustomTerm,
    resetLexicon
  };
})(window);
